/* ══════════════════════════════════════════════════════════════════════════
   ProviderScheduler API layer

   Swagger (sanonodeapis.devforhealth.com) ke ProviderScheduler controller se
   1:1 mapping — 10 endpoints. Har call ke saath idempotencyKey jata hai aur
   expectedVersion jahan DTO maangta hai (GET se aata hai).

   Endpoint jo swagger mein NAHI hai (e.g. publish-to-online-booking) bhi
   real request bhejta hai (404) — jhoota success nahi.

   Auth: aapke app ka `apiFetch` (Bearer + CSRF + refresh retry) — yahi layer
   real backend ke saath chalegi. Agar `services/apiFetch` ka naam badal jaye
   to sirf niche wala import badalna hai.
   ══════════════════════════════════════════════════════════════════════════ */

import { apiFetch } from '../../services/apiFetch'
import { authStorage } from '../../services/authStorage'
import {
  SafeError,
  configurationError,
  positiveInt,
  isoDate,
  hhmm,
  todayIso,
  addDaysIso,
  newIdempotencyKey,
  normalizeFacilities,
  normalizeProviders,
  normalizeWeeklyTemplate,
  toWeeklyTemplatePayload,
  normalizeTimeOffs,
  toTimeOffPayload,
  normalizeCapacity,
  toCapacityPayload,
  normalizeCoverage,
  normalizeUtilization,
  stripEmpty
} from './providerSchedulerHelpers'

/* ── API Log (diagnostics) — har call yahan record hoti hai ───────────────
   Sirf shape store hoti hai (key: type/length), PII/values nahi.
   Hatana ho: `logStart/logEnd` + `ProviderSchedulerApiLog.jsx` + header ka
   card — baqi code independent hai. */
const LOG_LIMIT = 400
const apiLog = { entries: [], seq: 0 }
const logListeners = new Set()

function notifyLog() {
  const snapshot = apiLog.entries
  logListeners.forEach((listener) => {
    try {
      listener(snapshot)
    } catch {
      /* logging fail ho to request na ruke */
    }
  })
}

function describeBody(body) {
  if (body == null) return null
  if (typeof body !== 'object') return typeof body
  return Object.keys(body)
    .slice(0, 16)
    .reduce((acc, key) => {
      const value = body[key]
      if (value == null) acc[key] = 'null'
      else if (Array.isArray(value)) acc[key] = `array(${value.length})`
      else if (typeof value === 'object') acc[key] = `object{${Object.keys(value).slice(0, 6).join(',')}}`
      else if (typeof value === 'number') acc[key] = 'number'
      else if (typeof value === 'boolean') acc[key] = 'boolean'
      else acc[key] = `string(${String(value).length})`
      return acc
    }, {})
}

export function subscribeApiLog(listener) {
  logListeners.add(listener)
  listener(apiLog.entries)
  return () => logListeners.delete(listener)
}
export function getApiLog() {
  return apiLog.entries
}
export function clearApiLog() {
  apiLog.entries = []
  notifyLog()
}

function logStart({ method, path, context, body }) {
  const id = ++apiLog.seq
  apiLog.entries = [
    {
      id,
      at: new Date(),
      method,
      path,
      context,
      body: describeBody(body),
      status: null,
      ok: null,
      cancelled: false,
      ms: null,
      errorCode: '',
      errorMessage: '',
      correlationId: '',
      done: false
    },
    ...apiLog.entries
  ].slice(0, LOG_LIMIT)
  notifyLog()
  return id
}

function logEnd(id, patch) {
  const index = apiLog.entries.findIndex((item) => item.id === id)
  if (index < 0) return
  const startedAt = apiLog.entries[index].at
  const ms = patch.ms > 0 ? patch.ms : Math.max(0, Date.now() - startedAt.getTime())
  const next = { ...apiLog.entries[index], ...patch, ms, done: true }
  apiLog.entries = [...apiLog.entries.slice(0, index), next, ...apiLog.entries.slice(index + 1)]
  notifyLog()
}

function statusHint(status) {
  if (status === 400 || status === 422) return 'validation'
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not-found'
  if (status === 405) return 'method-not-allowed'
  if (status === 409) return 'conflict'
  if (status === 428) return 'version-required'
  if (status === 429) return 'rate-limited'
  if (status === 501) return 'not-implemented'
  if (status >= 500) return 'server-error'
  return `http-${status}`
}

/* ASP.NET model-binding errors: `errors` array ya { field: [messages] }. */
function errorsText(errors) {
  if (!errors) return ''
  if (Array.isArray(errors)) return errors.map((e) => String(e || '').trim()).filter(Boolean).join('; ')
  if (typeof errors === 'object') {
    return Object.entries(errors)
      .map(([field, list]) => {
        const text = Array.isArray(list) ? list.join(' ') : String(list || '')
        return text ? `${field}: ${text}`.trim() : ''
      })
      .filter(Boolean)
      .join('; ')
  }
  return ''
}

async function readMessage(response) {
  try {
    const text = (await response.clone().text()).slice(0, 600)
    if (!text) return ''
    try {
      const parsed = JSON.parse(text)
      return String(
        parsed?.error?.message ||
        parsed?.message ||
        parsed?.Message ||
        parsed?.detail ||
        parsed?.title ||
        errorsText(parsed?.errors) ||
        ''
      ).slice(0, 300)
    } catch {
      return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    }
  } catch {
    return ''
  }
}

function correlationOf(response) {
  try {
    return String(response.headers.get('X-Correlation-Id') || response.headers.get('X-Request-ID') || '')
  } catch {
    return ''
  }
}

/**
 * Ek request: logging + status → SafeError + JSON parse.
 * `apiFetch` ka exact return shape app par depend karta hai, is liye dono
 * handle hote hain: native `Response` aur parsed `{ ok, status, data }`.
 */
async function call(method, path, { body, context = 'Provider Scheduler', signal, query } = {}) {
  if (typeof path !== 'string' || !/^\/[A-Za-z0-9/_{}.-]+$/.test(path.split('?')[0])) {
    throw configurationError(context)
  }
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== '' && v != null)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&')
    : ''
  /* Relative path — base URL /api prefix aapka `apiFetch` env se lagata hai.
     Yahan base jodna double-prefix (/api/api/…) bana deta hai. */
  const url = qs ? `${path}?${qs}` : path

  const logId = logStart({ method, path: url, context, body })
  const startedAt = Date.now()

  let raw
  try {
    raw = await apiFetch(url, {
      method,
      signal,
      headers: { Accept: 'application/json' },
      body: body == null ? undefined : JSON.stringify(stripEmpty(body))
    })
  } catch (error) {
    if (error?.name === 'AbortError') {
      logEnd(logId, { status: 0, ok: null, cancelled: true, errorCode: 'cancelled', errorMessage: 'Request cancelled.' })
      throw error
    }
    if (error instanceof SafeError) {
      logEnd(logId, { status: error.status, ok: false, errorCode: statusHint(error.status), errorMessage: error.detail })
      throw error
    }
    /* apiFetch throws ApiError on 4xx/5xx — keep its real status + server message
       (e.g. "Invalid blocked times request.") instead of blindly making it 504. */
    if (error?.serverMessage || (error?.status != null && error.status !== 0)) {
      const status = Number(error.status) || 0
      logEnd(logId, {
        status,
        ok: false,
        errorCode: statusHint(status),
        errorMessage: error.serverMessage || error.message || ''
      })
      throw new SafeError(status, error.correlationId || '', context, error.serverMessage || error.message)
    }
    /* Network / offline / timeout failures */
    logEnd(logId, {
      status: 504,
      ok: false,
      errorCode: 'network',
      errorMessage: String(error?.message || 'Network error').slice(0, 200)
    })
    throw new SafeError(504, '', context)
  }

  /* Native Response */
  if (raw && typeof raw.status === 'number' && typeof raw.clone === 'function') {
    const correlationId = correlationOf(raw)
    if (!raw.ok) {
      const serverMessage = await readMessage(raw)
      logEnd(logId, {
        status: raw.status,
        ok: false,
        errorCode: statusHint(raw.status),
        errorMessage: serverMessage,
        correlationId
      })
      throw new SafeError(raw.status, correlationId, context, serverMessage)
    }
    logEnd(logId, { status: raw.status, ok: true, correlationId, ms: Date.now() - startedAt })
    if (raw.status === 204) return null
    return raw.json().catch(() => null)
  }

  /* Parsed shape `{ ok, status, data }` / `{ ok, status, error }` */
  if (raw && typeof raw === 'object') {
    const status = Number(raw.status) || 200
    const okFlag = raw.ok !== undefined ? Boolean(raw.ok) : status < 400
    if (!okFlag || status >= 400) {
      const serverMessage = String(raw.message || raw.error || errorsText(raw.errors) || '').slice(0, 300)
      logEnd(logId, { status, ok: false, errorCode: statusHint(status), errorMessage: serverMessage })
      throw new SafeError(status, raw.correlationId || '', context, serverMessage)
    }
    logEnd(logId, { status, ok: true, ms: Date.now() - startedAt })
    return raw.data !== undefined ? raw.data : raw
  }

  logEnd(logId, { status: 200, ok: true, ms: Date.now() - startedAt })
  return raw ?? null
}

const providerId = (value, context) => {
  const id = positiveInt(value)
  if (!id) throw configurationError(context)
  return id
}

/* ══════════════════════════════════════════════════════════════════════════
   Reads
   ══════════════════════════════════════════════════════════════════════════ */

/** POST /Facilities/getFacilities — dropdown ke liye id + name dono. */
export const getFacilities = async ({ pageNumber = 1, pageSize = 50 } = {}) => {
  const page = Math.max(1, Number(pageNumber) || 1)
  const size = Math.min(200, Math.max(1, Number(pageSize) || 50))
  const data = await call('POST', '/Facilities/getFacilities', {
    context: 'Loading facilities',
    body: { pageNumber: page, pageSize: size }
  })
  return {
    items: normalizeFacilities(data),
    hasNextPage: Boolean(data?.hasNextPage ?? data?.data?.hasNextPage ?? false),
    page
  }
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const json = typeof atob === 'function' ? atob(padded) : ''
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/** Practice JWT ke practiceId/PracticeId claim se — koi fallback nahi.
 *  Claim na ho ya 0 ho to throw (request nahi jati). Healthcare project:
 *  galat/guessed practiceId kabhi nahi bhejna. */
function practiceIdFromJwt() {
  const payload = decodeJwtPayload(authStorage?.getAccessToken?.())
  const id = positiveInt(payload?.practiceId ?? payload?.PracticeId)
  if (!id) throw configurationError('Loading providers')
  return String(id)
}

/** POST /Providers/getProvidersList — sirf { practiceId }, aur woh bhi JWT se. */
export const getProviderList = async (payload = {}, signal) => {
  const body = { practiceId: practiceIdFromJwt() }
  const data = await call('POST', '/Providers/GetProvidersList', {
    body,
    signal,
    context: 'Loading providers'
  })
  return normalizeProviders(data)
}

/** GET /ProviderScheduler/{providerId}/weekly-template?locationId= */
/* ── BULK weekly template (backend ne purane single-provider routes hata diye hain) ──
   READ : POST /ProviderScheduler/weekly-template/bulk/read   body { providerIds:[…], locationId? }
   WRITE: PUT  /ProviderScheduler/weekly-template/bulk        body { providerIds, expectedVersion, idempotencyKey, days }
   Read response ka TOP-LEVEL `version` hi PUT mein jaata hai (provider-level version nahi). */

const uniqueProviderIds = (list) =>
  [...new Set((Array.isArray(list) ? list : [list]).map((x) => positiveInt(x)).filter(Boolean))]

export const getWeeklyTemplateBulk = async (providerIds = [], locationId = null, signal) => {
  const ids = uniqueProviderIds(providerIds)
  if (!ids.length) throw new Error('Select at least one provider.')

  /* Corrected contract: read ab POST hai (provider ids URL mein nahi, JSON body mein) */
  const body = { providerIds: ids }
  const loc = positiveInt(locationId)
  if (loc) body.locationId = loc

  const data = await call('POST', '/ProviderScheduler/weekly-template/bulk/read', {
    body,
    context: 'Loading weekly template',
    signal
  })

  const providers = (Array.isArray(data?.providers) ? data.providers : []).map((entry) => ({
    providerId: positiveInt(entry?.providerId),
    locationId: entry?.locationId ?? null,
    slotDuration: entry?.slotDuration ?? null,
    version: entry?.version || '',
    days: (normalizeWeeklyTemplate(entry) || {}).days || []
  }))

  return {
    locationId: data?.locationId ?? null,
    version: data?.version || '',
    providers
  }
}

/* Single provider ke liye bhi bulk route hi use hota hai */
export const getWeeklyTemplate = async (id, locationId = null, signal) => {
  const pid = providerId(id, 'Loading weekly template')
  const bulk = await getWeeklyTemplateBulk([pid], locationId, signal)
  const entry = bulk.providers.find((p) => p.providerId === pid) || bulk.providers[0]
  return {
    days: entry?.days || [],
    version: bulk.version,
    providerVersion: entry?.version || ''
  }
}

export const saveWeeklyTemplateBulk = async ({
  providerIds = [],
  days = [],
  locationId = null,
  slotDuration = null,
  expectedVersion = '',
  idempotencyKey = ''
} = {}) => {
  const ids = uniqueProviderIds(providerIds)
  if (!ids.length) throw new Error('Select at least one provider.')

  const body = toWeeklyTemplatePayload({ days, locationId, slotDuration, expectedVersion, idempotencyKey })
  /* Payload key hamesha chahiye — bulk route isi se providers pehchanta hai */
  body.providerIds = ids
  if (body.days.length !== 7) throw new Error('A weekly template needs all seven days.')

  return call('PUT', '/ProviderScheduler/weekly-template/bulk', {
    body,
    context: 'Saving weekly template'
  })
}

/* Purana signature (id, payload) — andar se bulk route par jata hai */
export const saveWeeklyTemplate = async (id, payload = {}) => {
  const pid = providerId(id, 'Saving weekly template')
  const ids = uniqueProviderIds(payload?.providerIds?.length ? payload.providerIds : [pid])
  return saveWeeklyTemplateBulk({
    providerIds: ids,
    days: payload?.days || [],
    locationId: payload?.locationId ?? null,
    slotDuration: payload?.slotDuration ?? null,
    expectedVersion: payload?.expectedVersion || '',
    idempotencyKey: payload?.idempotencyKey || ''
  })
}

/** GET /ProviderScheduler/{providerId}/time-off */
export const getTimeOffs = async (id, { fromDate, toDate, page = 1, pageSize = 100 } = {}, signal) => {
  const pid = providerId(id, 'Loading time off')
  const data = await call('GET', `/ProviderScheduler/${pid}/time-off`, {
    context: 'Loading time off',
    signal,
    query: {
      fromDate: isoDate(fromDate),
      toDate: isoDate(toDate),
      page,
      pageSize
    }
  })
  return normalizeTimeOffs(data)
}

/** POST /ProviderScheduler/{providerId}/time-off — ProviderTimeOffRequest */
export const addTimeOff = async (id, payload = {}) => {
  const pid = providerId(id, 'Adding time off')
  const body = toTimeOffPayload(payload)
  if (!body.offType) throw new Error('Choose a time-off type.')
  if (!body.startDate) throw new Error('Pick a start date.')
  if (body.endDate < body.startDate) throw new Error('The end date is before the start date.')
  if (body.allLocations && body.locationId) throw new Error('Choose either all locations or one location.')
  return call('POST', `/ProviderScheduler/${pid}/time-off`, { body, context: 'Adding time off' })
}

/** DELETE /ProviderScheduler/{providerId}/time-off/{id} — ProviderTimeOffDeleteRequest */
export const deleteTimeOff = async (providerIdValue, timeOffId, { expectedVersion } = {}) => {
  const pid = providerId(providerIdValue, 'Removing time off')
  const tid = providerId(timeOffId, 'Removing time off')
  const body = { idempotencyKey: newIdempotencyKey('time-off-del'), expectedVersion: expectedVersion || null }
  return call('DELETE', `/ProviderScheduler/${pid}/time-off/${tid}`, { body, context: 'Removing time off' })
}

/** GET /ProviderScheduler/{providerId}/capacity */
export const getCapacity = async (id, signal) => {
  const pid = providerId(id, 'Loading capacity')
  const data = await call('GET', `/ProviderScheduler/${pid}/capacity`, { context: 'Loading capacity', signal })
  return normalizeCapacity(data)
}

/** PUT /ProviderScheduler/{providerId}/capacity — ProviderCapacityRequest
 *  Body: { newPatientPercent, dailyMax, bufferMinutes, idempotencyKey, expectedVersion }
 *  providerIds NAHI jata; expectedVersion = GET /capacity ka latest version (naya plan => null). */
export const saveCapacity = async (id, state = {}, expectedVersion = '') => {
  const pid = providerId(id, 'Saving capacity')
  const body = toCapacityPayload(state, expectedVersion, '')
  if (!body.dailyMax) throw new Error('Slots per day must be at least 1.')
  return call('PUT', `/ProviderScheduler/${pid}/capacity`, { body, context: 'Saving capacity' })
}

/** GET /ProviderScheduler/{providerId}/coverage */
export const getCoverageRequests = async (id, { page = 1, pageSize = 50 } = {}, signal) => {
  const pid = providerId(id, 'Loading coverage requests')
  const data = await call('GET', `/ProviderScheduler/${pid}/coverage`, {
    context: 'Loading coverage requests',
    signal,
    query: { page, pageSize }
  })
  return normalizeCoverage(data)
}

/**
 * Appointments ko doosre provider par transfer karna (booked appointments shift).
 * NOTE: Ye endpoint abhi Swagger mein NAHI hai — request phir bhi jati hai (404 dekhein),
 * backend jab ready karega to same contract par kaam karega:
 *   POST /api/Scheduler/appointments/reassign
 *   { fromProviderId, toProviderId, fromDate, toDate, notifyPatients, idempotencyKey }
 */
export const transferAppointments = async ({
  fromProviderId,
  toProviderId,
  fromDate,
  toDate,
  notifyPatients = true,
  appointmentIds = []
} = {}) => {
  const from = providerId(fromProviderId, 'Transferring appointments')
  const to = positiveInt(toProviderId)
  if (!to) throw new Error('Choose the provider who will take these appointments.')
  if (to === from) throw new Error('Choose a different provider.')
  const startDate = isoDate(fromDate)
  if (!startDate) throw new Error('Pick the first date to transfer.')

  const ids = (Array.isArray(appointmentIds) ? appointmentIds : []).map((x) => positiveInt(x)).filter(Boolean)
  const body = {
    fromProviderId: from,
    toProviderId: to,
    fromDate: startDate,
    toDate: isoDate(toDate) || startDate,
    notifyPatients: Boolean(notifyPatients),
    idempotencyKey: newIdempotencyKey('reassign')
  }
  if (ids.length) body.appointmentIds = ids

  return call('POST', '/Scheduler/appointments/reassign', {
    body,
    context: 'Transferring appointments'
  })
}

/** POST /ProviderScheduler/{providerId}/coverage — ProviderCoverageCreateRequest
 *  providerId = SOURCE provider (path), coverProviderId = covering provider (body). */
export const requestCoverage = async ({ sourceProviderId, coverProviderId, startDate, endDate, note, notifyPatients } = {}) => {
  const pid = providerId(sourceProviderId, 'Requesting coverage')
  const cover = positiveInt(coverProviderId)
  if (!cover) throw new Error('Choose the provider who will cover.')
  if (cover === pid) throw new Error('The covering provider must be a different provider.')
  const body = {
    coverProviderId: cover,
    startDate: isoDate(startDate),
    endDate: isoDate(endDate) || isoDate(startDate),
    note: String(note || '').trim().slice(0, 500),
    notifyPatients: Boolean(notifyPatients),
    idempotencyKey: newIdempotencyKey('coverage')
  }
  if (!body.startDate) throw new Error('Pick the first day to cover.')
  if (body.endDate < body.startDate) throw new Error('The end date is before the start date.')
  return call('POST', `/ProviderScheduler/${pid}/coverage`, { body, context: 'Requesting coverage' })
}

/** POST /ProviderScheduler/{providerId}/coverage/{id}/action — action: "accept" | "reject" | "cancel" */
export const actOnCoverage = async (providerIdValue, coverageId, action, { expectedVersion } = {}) => {
  const pid = providerId(providerIdValue, 'Updating coverage')
  const cid = providerId(coverageId, 'Updating coverage')
  const raw = String(action || '').trim().toLowerCase()
  const verb = raw === 'approve' ? 'accept' : raw === 'decline' ? 'reject' : raw
  if (!['accept', 'reject', 'cancel'].includes(verb)) throw configurationError('Updating coverage')
  const body = {
    action: verb,
    expectedVersion: expectedVersion || null,
    idempotencyKey: newIdempotencyKey(`coverage-${verb}`)
  }
  return call('POST', `/ProviderScheduler/${pid}/coverage/${cid}/action`, { body, context: `Coverage ${verb}` })
}

/** GET /ProviderScheduler/{providerId}/utilization?fromDate=&toDate= (max 31 days) */
export const getUtilization = async (id, { fromDate, toDate } = {}, signal) => {
  const pid = providerId(id, 'Loading utilization')
  const data = await call('GET', `/ProviderScheduler/${pid}/utilization`, {
    context: 'Loading utilization',
    signal,
    query: { fromDate: isoDate(fromDate), toDate: isoDate(toDate) }
  })
  return normalizeUtilization(data)
}

/* ══════════════════════════════════════════════════════════════════════════
   Swagger mein NAHI — phir bhi real request jati hai
   (backend team Network tab se payload utha kar endpoint bana sakti hai).
   404 par "This feature is not available on the server yet." info snackbar.
   ══════════════════════════════════════════════════════════════════════════ */

/** Publish / unpublish the whole schedule for online booking. */
export const toggleOnlineBooking = async (id, published) => {
  const pid = positiveInt(id)
  if (!pid) throw new Error('Select a provider first.')
  return call('POST', `/ProviderScheduler/${pid}/online-booking`, {
    body: {
      published: Boolean(published),
      idempotencyKey: newIdempotencyKey('online-booking')
    },
    context: published ? 'Publishing to online booking' : 'Unpublishing from online booking'
  })
}

/** GET — provider ki current online-booking publication state. */
export const getOnlineBookingState = async (id) => {
  const pid = positiveInt(id)
  if (!pid) throw new Error('Select a provider first.')
  return call('GET', `/ProviderScheduler/${pid}/online-booking`, { context: 'Loading online booking state' })
}

/* ── Scheduler ke "Blocked Times" (partial-day) ──
   Swagger mein alag GET nahi hai, magar GET /Scheduler/available-slots ke response mein
   `blockedTimes[]` (server ids ke saath) aata hai — wahi asli source hai. */

export const getBlockedTimes = async (id, signal) => {
  const pid = providerId(id, 'Loading blocked times')
  const startDate = todayIso()
  const endDate = addDaysIso(startDate, 365)
  const data = await call(
    'GET',
    `/Scheduler/available-slots?providerId=${pid}&startDate=${startDate}&endDate=${endDate}`,
    { context: 'Loading blocked times', signal }
  )
  const list =
    (Array.isArray(data?.blockedTimes) && data.blockedTimes) ||
    (Array.isArray(data?.data?.blockedTimes) && data.data.blockedTimes) ||
    (Array.isArray(data?.slots?.blockedTimes) && data.slots.blockedTimes) ||
    []
  return list
    .map((row) => {
      const date = isoDate(row?.date ?? row?.blockDate ?? row?.startDate)
      const startTime = hhmm(row?.startTime ?? row?.from)
      const endTime = hhmm(row?.endTime ?? row?.to)
      const blockId = row?.id ?? row?.blockedTimeId ?? row?.blockId
      if (!date || !startTime || !endTime) return null
      return {
        id: blockId != null ? String(blockId) : '',
        date,
        startTime,
        endTime,
        reason: String(row?.reason ?? row?.note ?? '').slice(0, 200)
      }
    })
    .filter(Boolean)
}

export const saveBlockedTimesBulk = async ({ providerId: pid, blocks = [], providerIds = [] } = {}) => {
  const id = providerId(pid, 'Saving blocked times')
  const pids = [
    ...new Set((Array.isArray(providerIds) ? providerIds : []).map((x) => positiveInt(x)).filter(Boolean))
  ]
  const rows = (Array.isArray(blocks) ? blocks : [])
    .map((b) => ({
      date: isoDate(b?.date),
      startTime: hhmm(b?.startTime),
      endTime: hhmm(b?.endTime),
      reason: String(b?.reason ?? '').trim().slice(0, 200)
    }))
    .filter((b) => b.date && b.startTime && b.endTime)
  if (!rows.length) throw new Error('Pick a date, start time and end time.')

  /* Swagger: SchedulerBlockedTimesBulkRequest = { providerId, idempotencyKey, blocks } */
  const body = {
    providerId: positiveInt(id),
    idempotencyKey: newIdempotencyKey('blocked-times'),
    blocks: rows
  }
  /* Multi-select: saare selected provider ids (Swagger mein optional extra field) */
  if (pids.length) body.providerIds = pids

  return call('POST', '/Scheduler/blocked-times/bulk', {
    body,
    context: 'Saving blocked times'
  })
}

export const deleteBlockedTime = async (blockId) => {
  const id = String(blockId ?? '').trim()
  if (!id) throw new Error('Blocked time not found.')
  return call('DELETE', `/Scheduler/blocked-times/${encodeURIComponent(id)}`, {
    context: 'Deleting blocked time'
  })
}

/** POST — weekly template ko kisi doosre provider par copy karein. */
export const copyWeeklyTemplate = async ({ fromProviderId, toProviderId, locationId, days, slotDuration, idempotencyKey } = {}) => {
  const from = providerId(fromProviderId, 'Copying the weekly template')
  const to = providerId(toProviderId, 'Copying the weekly template')
  if (from === to) throw new Error('Choose a different provider to copy the template to.')
  const body = {
    fromProviderId: from,
    toProviderId: to,
    locationId: positiveInt(locationId) || null,
    /* Template-level duration sirf tab jab real value di gayi ho (koi fallback nahi). */
    slotDuration: positiveInt(slotDuration) ? Math.min(240, Math.max(5, positiveInt(slotDuration))) : null,
    /* Per-day slot length: WeeklyScheduleDay allows additional properties, so this is
       safe to send and is applied once the server supports per-day durations. */
    days: (Array.isArray(days) ? days : []).map((day) => {
      const working = Boolean(day?.enabled ?? day?.working)
      const daySlot = positiveInt(day?.slotMinutes ?? day?.slotDuration)
      return {
        dayKey: String(day?.dayKey || day?.day || '').toLowerCase().slice(0, 3),
        working,
        start: working ? hhmm(day?.start) : null,
        end: working ? hhmm(day?.end) : null,
        types: working ? (Array.isArray(day?.types) ? day.types : []) : [],
        breaks: working
          ? (Array.isArray(day?.breaks) ? day.breaks : [])
              .map((b) => ({ start: hhmm(b?.start), end: hhmm(b?.end) }))
              .filter((b) => b.start && b.end)
          : [],
        slotDuration: working ? daySlot : null
      }
    }),
    idempotencyKey: idempotencyKey || newIdempotencyKey('weekly-copy')
  }
  return call('POST', `/ProviderScheduler/${from}/weekly-template/copy`, { body, context: 'Copying the weekly template' })
}

/** POST — per-day appointment type rules (swagger ke WeeklyScheduleDay.types ke liye alag endpoint). */
export const saveDayTypes = async (id, { locationId, dayKey, types, expectedVersion, idempotencyKey } = {}) => {
  const pid = providerId(id, 'Saving day types')
  const key = String(dayKey || '').toLowerCase().slice(0, 3)
  if (!['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(key)) {
    throw new Error('Choose a day first.')
  }
  const body = {
    locationId: positiveInt(locationId) || null,
    dayKey: key,
    types: (Array.isArray(types) ? types : []).map((t) => positiveInt(t)).filter(Boolean).slice(0, 100),
    expectedVersion: expectedVersion || null,
    idempotencyKey: idempotencyKey || newIdempotencyKey('day-types')
  }
  return call('POST', `/ProviderScheduler/${pid}/weekly-template/types`, { body, context: 'Saving day types' })
}

/** GET — published schedule ka public preview link (online booking portal ke liye). */
export const getOnlineBookingLink = async (id) => {
  const pid = providerId(id, 'Loading the booking link')
  return call('GET', `/ProviderScheduler/${pid}/online-booking/link`, { context: 'Loading the booking link' })
}

/** POST — utilization export (CSV) — { fromDate, toDate } → text/csv. */
export const exportUtilization = async (id, { fromDate, toDate } = {}) => {
  const pid = providerId(id, 'Exporting utilization')
  const body = {
    fromDate: isoDate(fromDate),
    toDate: isoDate(toDate)
  }
  return call('POST', `/ProviderScheduler/${pid}/utilization/export`, { body, context: 'Exporting utilization' })
}

/** POST — capacity planning read-only simulation. */
export const previewCapacity = async (id, state = {}) => {
  const pid = providerId(id, 'Previewing capacity')
  const body = {
    fromDate: isoDate(state.fromDate),
    toDate: isoDate(state.toDate),
    appointmentTypeId: positiveInt(state.appointmentTypeId) || null,
    newPatientPercent: Math.min(100, Math.max(0, Number(state.newPatientPercent ?? state.newPatientPct) || 0)),
    dailyMax: Math.min(500, Math.max(1, positiveInt(state.dailyMax ?? state.slotsPerDay) || 1)),
    bufferMinutes: Math.min(240, Math.max(0, Number(state.bufferMinutes) || 0))
  }
  return call('POST', `/ProviderScheduler/${pid}/capacity/preview`, {
    body,
    context: 'Previewing capacity'
  })
}

/** GET — time-off conflicts preview (?fromDate=&toDate=). */
export const getTimeOffConflicts = async (id, { fromDate, startDate, toDate, endDate } = {}) => {
  const pid = providerId(id, 'Checking time-off conflicts')
  return call('GET', `/ProviderScheduler/${pid}/time-off/conflicts`, {
    context: 'Checking time-off conflicts',
    query: { fromDate: isoDate(fromDate || startDate), toDate: isoDate(toDate || endDate) }
  })
}

export const providerSchedulerApi = {
  getFacilities,
  getProviderList,
  getWeeklyTemplate,
  getWeeklyTemplateBulk,
  saveWeeklyTemplate,
  saveWeeklyTemplateBulk,
  getTimeOffs,
  addTimeOff,
  deleteTimeOff,
  getCapacity,
  saveCapacity,
  getCoverageRequests,
  requestCoverage,
  transferAppointments,
  actOnCoverage,
  getUtilization,
  toggleOnlineBooking,
  getOnlineBookingState,
  copyWeeklyTemplate,
  saveDayTypes,
  getOnlineBookingLink,
  exportUtilization,
  previewCapacity,
  getTimeOffConflicts,
  getBlockedTimes,
  saveBlockedTimesBulk,
  deleteBlockedTime
}
