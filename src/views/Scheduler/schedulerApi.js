import { APPROVED_MEETING_HOSTS, SCHEDULER_SETTINGS } from './constants'
import {
  SafeError,
  configurationError,
  safeCorrelationId,
  isSafePath,
  isOpaqueId,
  normalizeAppointments,
  normalizeAppointmentDetail,
  normalizeGoogleEvents,
  normalizeProviders,
  normalizePatients,
  normalizeSchedule,
  normalizeCalendarTime,
  toAppointmentPayload,
  toSwapPayload
} from './schedulerHelpers'
import * as demo from './syntheticData'

import { authStorage } from '../../services/authStorage'
import { reportSessionExpired, withRefreshRetry, ensureTokenReady, ensureCsrfToken } from '../../services/apiFetch'

export const ENDPOINTS = Object.freeze({
  providers: '/Providers/getProvidersList',
  patients: '/Patient/getPatientByProviderId',
  schedule: '/ProviderScheduler/GetProviderSchedulesByDay',
  search: '/Scheduler/calendar',
  detail: '/Scheduler/calendar',
  save: '/Scheduler/appointments',
  remove: '/Scheduler/appointments',
  swap: '/Scheduler/appointments',
  googleSync: '/GoogleCalendar/SyncAppointments',
  googleEvents: '/GoogleCalendar/GetCalendarEvents',
  googleConnect: '/GoogleCalendar/Connect',
  googleConnections: '/GoogleCalendar/Connections'
})

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env.VITE_API_URL,
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.VITE_SCHEDULER_API_URL,
  import.meta.env.NEXT_PUBLIC_API_BASE_URL,
  import.meta.env.NEXT_PUBLIC_API_URL,
  import.meta.env.NEXT_PUBLIC_API
)

const EXPLICIT_DATA_SOURCE = firstNonEmpty(
  import.meta.env.VITE_SCHEDULER_DATA_SOURCE,
  import.meta.env.NEXT_PUBLIC_SCHEDULER_DATA_SOURCE
).toLowerCase()

const DATA_SOURCE =
  EXPLICIT_DATA_SOURCE === 'api' || EXPLICIT_DATA_SOURCE === 'synthetic'
    ? EXPLICIT_DATA_SOURCE
    : API_URL
      ? 'api'
      : 'synthetic'

export function getSchedulerMode() {
  return DATA_SOURCE === 'api' ? 'API' : 'SYNTHETIC'
}

export function getSchedulerConfigHint() {
  if (getSchedulerMode() === 'API') return ''
  if (EXPLICIT_DATA_SOURCE === 'synthetic') {
    return 'Offline demo is forced by VITE_SCHEDULER_DATA_SOURCE=synthetic. Set it to api (or delete the line), then restart the dev server.'
  }
  return 'No API URL reached the browser. EITHER add VITE_API_URL=... to .env (no Vite config change needed), OR add envPrefix: [\'VITE_\', \'NEXT_PUBLIC_\'] to vite.config.js so NEXT_PUBLIC_API_BASE_URL is exposed. For the same-origin dev proxy use NEXT_PUBLIC_API_BASE_URL=/api together with VITE_DEV_PROXY_TARGET. Then restart the dev server.'
}

const runtime = {
  getAccessToken: null,
  getCsrfToken: null,

  invalidateCsrf: null,
  onUnauthorized: null
}

export function configureSchedulerApi(options = {}) {

  for (const key of Object.keys(runtime)) {
    if (Object.prototype.hasOwnProperty.call(options, key)) {
      runtime[key] = typeof options[key] === 'function' ? options[key] : null
    }
  }
}

export function getSchedulerAuthStatus() {
  const token = readAccessToken()
  return {

    hasAccessToken: Boolean(token),

    hasCsrfToken: Boolean(csrfToken) || Boolean(runtime.getCsrfToken),

    csrfReachable: tokenProbeDone ? tokenProbeFound : null,
    hasUnauthorizedHook: Boolean(runtime.onUnauthorized)
  }
}

function syntheticMode() {
  return DATA_SOURCE === 'synthetic'
}

function assertUsableMode() {

  if (syntheticMode() && import.meta.env.PROD) throw configurationError('Scheduler')
}

function assertOpaque(value) {
  if (!isOpaqueId(value)) throw configurationError('Scheduler')
  return String(value)
}

function delay(ms = 180) {
  return new Promise(resolve => window.setTimeout(resolve, ms))
}

function getApiBase() {
  const raw = API_URL
  if (!raw) throw configurationError('Scheduler')

  if (raw.startsWith('/')) {
    if (!import.meta.env.DEV) throw configurationError('Scheduler')

    const relativePrefix = raw.replace(/\/+$/, '')
    if (relativePrefix && !/^(\/[A-Za-z0-9_-]+)+$/.test(relativePrefix)) {
      throw configurationError('Scheduler')
    }

    const origin = globalThis.location?.origin || ''
    const secureOrigin = /^https:\/\/[^\s/?#]+$/.test(origin)
    const loopbackHttp = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    if (!secureOrigin && !loopbackHttp) throw configurationError('Scheduler')

    return `${origin}${relativePrefix}`
  }

  let url
  try {
    url = new URL(raw)
  } catch {
    throw configurationError('Scheduler')
  }
  if (url.search || url.hash || url.username || url.password) throw configurationError('Scheduler')

  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) {
    throw configurationError('Scheduler')
  }

  const isLocalDev = import.meta.env.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError('Scheduler')
  }
  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

function newRequestId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}

function correlationFrom(response) {
  return safeCorrelationId(
    response.headers.get('X-Correlation-Id') || response.headers.get('X-Request-ID') || ''
  )
}

let csrfToken = ''
let csrfMustRefresh = false

let tokenProbeDone = false
let tokenProbeFound = false

function readAccessToken() {
  try {
    if (runtime.getAccessToken) {
      const viaHook = runtime.getAccessToken()
      if (typeof viaHook === 'string' && viaHook) return viaHook
    }
    if (authStorage && typeof authStorage.getAccessToken === 'function') {
      const token = authStorage.getAccessToken()
      if (typeof token === 'string' && token) return token
    }
  } catch {

  }
  return ''
}

function pickCsrfToken(body) {
  if (typeof body === 'string') return body.trim()
  if (!body || typeof body !== 'object') return ''
  const direct =
    body.token || body.csrfToken || body.csrf_token || body.Token || body.CsrfToken
  if (typeof direct === 'string' && direct.trim()) return direct.trim()
  return body.data && typeof body.data === 'object' ? pickCsrfToken(body.data) : ''
}

async function resolveCsrf(signal) {
  if (runtime.getCsrfToken) {
    try {
      const value = await runtime.getCsrfToken({ signal })
      const token = pickCsrfToken(value)
      if (token) {
        tokenProbeDone = true
        tokenProbeFound = true
      }
      return token
    } catch {
      return ''
    }
  }

  if (csrfToken && !csrfMustRefresh) return csrfToken

  csrfMustRefresh = false
  tokenProbeDone = true
  try {
    csrfToken = (await ensureCsrfToken()) || authStorage?.getCsrfToken?.() || ''
  } catch {
    csrfToken = ''
  }
  tokenProbeFound = Boolean(csrfToken)
  return csrfToken
}

let sendRequestIdHeader = false

export function setRequestIdHeader(enabled) {
  sendRequestIdHeader = Boolean(enabled)
}

function buildHeaders(csrf, hasBody) {
  const headers = { Accept: 'application/json' }
  if (hasBody) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-TOKEN'] = csrf
  if (sendRequestIdHeader) headers['X-Request-ID'] = newRequestId()

  const accessToken = readAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

/* ══════════════════════════════════════════════════════════════════════════
   API LOG (diagnostics) — har call yahan record hoti hai (max 400, newest first).
   UI: sidebar ka "API Log" card → modal (components/SchedulerApiLog.jsx).
   Hatana ho: `logStart/logEnd` calls + modal + card hatao. Baqi code independent hai.
   PII: body ki values store NAHI hoti — sirf shape (key: type/length).
   ══════════════════════════════════════════════════════════════════════════ */
const LOG_LIMIT = 400
const apiLog = { entries: [], seq: 0 }
const logListeners = new Set()

function notifyLog() {
  const snapshot = apiLog.entries
  logListeners.forEach(listener => {
    try { listener(snapshot) } catch { /* listener fail ho to logging na ruke */ }
  })
}

function describeBody(body) {
  if (body == null) return null
  if (typeof body !== 'object') return typeof body
  return Object.keys(body).slice(0, 16).reduce((acc, key) => {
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

function logStart({ method, path, context, body }) {
  const id = ++apiLog.seq
  const record = {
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
  }
  apiLog.entries = [record, ...apiLog.entries].slice(0, LOG_LIMIT)
  notifyLog()
  return id
}

function logEnd(id, patch) {
  const index = apiLog.entries.findIndex(item => item.id === id)
  if (index < 0) return
  const startedAt = apiLog.entries[index].at
  const ms = patch.ms > 0 ? patch.ms : Math.max(0, Date.now() - startedAt.getTime())
  const next = { ...apiLog.entries[index], ...patch, ms, done: true }
  apiLog.entries = [...apiLog.entries.slice(0, index), next, ...apiLog.entries.slice(index + 1)]
  notifyLog()
}

export function subscribeApiLog(listener) {
  logListeners.add(listener)
  listener(apiLog.entries)
  return () => logListeners.delete(listener)
}

export function getApiLog() { return apiLog.entries }
export function clearApiLog() {
  apiLog.entries = []
  notifyLog()
}

/** Server ka asli message nikalna (ProblemDetails / { message } / text) — safe trim. */
/* ASP.NET model-binding errors ProblemDetails shape mein aate hain — `errors` array ya
   { field: [messages] } object. Dono se ek saaf English line banate hain. */
function errorsText(errors) {
  if (!errors) return ''
  if (Array.isArray(errors)) return errors.map(item => String(item || '').trim()).filter(Boolean).join('; ')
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

async function readServerMessage(response) {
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

async function request(path, opts = {}) {
  const { body = {}, signal, context = 'Scheduler', method = 'POST' } = opts
  if (!isSafePath(String(path).split('?')[0])) throw configurationError(context)
  const base = getApiBase()

  const logId = logStart({ method, path, context, body })

  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = csrf => {
    const headers = buildHeaders(csrf, method !== 'GET')
    if (method === 'GET') {
      return fetch(`${base}${path}`, {
        method,
        mode: 'cors',
        headers,
        credentials: 'include',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal
      })
    }
    const cleanBody = (val) => {
      if (Array.isArray(val)) return val.map(cleanBody).filter((v) => v !== null && v !== undefined && v !== '')
      if (val && typeof val === 'object') {
        const out = {}
        Object.keys(val).forEach((k) => {
          const v = cleanBody(val[k])
          if (v !== null && v !== undefined && v !== '') out[k] = v
        })
        return out
      }
      return val
    }
    return fetch(`${base}${path}`, {
      method,
      mode: 'cors',
      headers,
      body: body !== undefined ? JSON.stringify(cleanBody(body)) : undefined,
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })
  }

  let csrf = await resolveCsrf(signal)

  let response
  try {

    response = await withRefreshRetry(() => send(csrf), { signal })

    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try {
        runtime.invalidateCsrf?.()
      } catch {

      }
      const retryToken = await resolveCsrf(signal)

      if (retryToken) {
        csrf = retryToken
        response = await send(csrf)
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      logEnd(logId, { status: 0, ok: null, cancelled: true, errorCode: 'cancelled', errorMessage: 'Request cancelled (view changed or unmounted).' })
      throw error
    }
    logEnd(logId, { status: 504, ok: false, errorCode: 'network', errorMessage: String(error?.message || 'Network error').slice(0, 200) })
    throw new SafeError(504, '', context)
  }

  if (!response.ok && response.status === 401) {

    const error = new SafeError(401, correlationFrom(response), context)
    logEnd(logId, { status: 401, ok: false, errorCode: 'unauthorized', errorMessage: 'Session expired or unauthorized.', correlationId: correlationFrom(response) || '' })

    reportSessionExpired()
    try {
      runtime.onUnauthorized?.(error)
    } catch {

    }
    throw error
  }

  if (!response.ok) {
    const serverMessage = await readServerMessage(response)
    const correlationId = correlationFrom(response) || ''
    logEnd(logId, { status: response.status, ok: false, errorCode: statusHint(response.status), errorMessage: serverMessage, correlationId })
    /* Server ka apna message UI tak jata hai — client fabricate nahi karta. */
    throw new SafeError(response.status, correlationId, context, serverMessage)
  }

  logEnd(logId, { status: response.status, ok: true, correlationId: correlationFrom(response) || '' })
  if (response.status === 204) return null
  return response.json().catch(() => null)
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
  const raw = payload?.practiceId ?? payload?.PracticeId
  const text = String(raw ?? '').trim()
  if (!/^\d+$/.test(text) || Number(text) <= 0) throw configurationError('Loading providers')
  return text
}

export async function listProviders({ practiceId } = {}, signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay()
    return demo.getSyntheticProviders()
  }
  /* Sirf { practiceId } jata hai, aur woh bhi JWT se. Caller ka practiceId
     (selected practice / "0") yahan istemal nahi hota — JWT hi source hai. */
  const data = await request(ENDPOINTS.providers, {
    body: { practiceId: assertOpaque(practiceIdFromJwt()) },
    signal,
    context: 'Loading providers'
  })
  return normalizeProviders(data)
}

export async function listFacilities({ pageNumber = 1, pageSize = 50 } = {}, signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(100)
    return []
  }
  const data = await request('/Facilities/getFacilities', {
    method: 'POST',
    body: {
      pageNumber: Math.max(1, Number(pageNumber) || 1),
      pageSize: Math.min(200, Math.max(1, Number(pageSize) || 50))
    },
    signal,
    context: 'Loading facilities'
  })
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.data?.items)
          ? data.data.items
          : []
  return rows
    .map(r => {
      const id = positiveInt(r?.facilityId ?? r?.locationId ?? r?.id)
      const label = String(r?.name ?? r?.facilityName ?? r?.locationName ?? '').trim().slice(0, 120)
      return id && label ? { value: String(id), label } : null
    })
    .filter(Boolean)
}

export async function listPatients({ providerId } = {}, signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay()
    return demo.getSyntheticPatients(providerId)
  }
  const data = await request(ENDPOINTS.patients, {
    body: { providerId: assertOpaque(providerId) },
    signal,
    context: 'Loading patients'
  })
  return normalizePatients(data)
}

export async function getProviderSchedule({ providerId } = {}) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(100)
    return normalizeSchedule(demo.getSyntheticSchedule(providerId))
  }
  /* Legacy /ProviderScheduler/GetProviderSchedulesByDay removed — working hours now come from GET /Scheduler/calendar-time. */
  return null
}

export async function searchAppointments({ practiceId, providerId, startDate, endDate } = {}, signal) {
  assertUsableMode()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '')) {
    return []
  }
  if (syntheticMode()) {
    await delay(220)
    return normalizeAppointments(
      demo.getSyntheticAppointments({ startDate, endDate, providerId }),
      APPROVED_MEETING_HOSTS
    )
  }

  const body = {
    practiceId: assertOpaque(practiceId),
    startDate,
    endDate,
    maxRows: 1000
  }
  if (providerId && String(providerId) !== '-1' && isOpaqueId(providerId)) {
    body.providerId = String(providerId)
  }

  const qs = new URLSearchParams()
  const todayIso = new Date().toISOString().slice(0, 10)
  const fromVal = isoDate(body.fromDate || body.dateFrom || body.startDate) || todayIso
  const toVal = isoDate(body.toDate || body.dateTo || body.endDate) || fromVal
  qs.set('fromDate', fromVal)
  qs.set('toDate', toVal >= fromVal ? toVal : fromVal)
  if (positiveInt(body.providerId)) qs.set('providerId', String(positiveInt(body.providerId)))
  if (positiveInt(body.page)) qs.set('page', String(positiveInt(body.page)))
  if (positiveInt(body.pageSize)) qs.set('pageSize', String(positiveInt(body.pageSize)))
  const data = await request(`${ENDPOINTS.search}?${qs.toString()}`, { method: 'GET', signal, context: 'Loading appointments' })
  return normalizeAppointments(data, APPROVED_MEETING_HOSTS).slice(0, SCHEDULER_SETTINGS.dayMaxEvents * 200)
}

export async function getAppointment(id, signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(120)
    const hit = demo.findSyntheticAppointment(id)
    return hit ? normalizeAppointmentDetail(hit, APPROVED_MEETING_HOSTS) : null
  }
  /* Swagger mein single-appointment GET nahi hai. Calendar row ka `date` milta hai,
     is liye usi din ka calendar call karke appointment nikalte hain — PHI sirf
     usi din ke response se aati hai. */
  const hint = typeof signal === 'string' ? signal : ''
  const day = isoDate(hint) || new Date().toISOString().slice(0, 10)
  const qs = new URLSearchParams()
  qs.set('fromDate', day)
  qs.set('toDate', day)
  const data = await request(`${ENDPOINTS.detail}?${qs.toString()}`, { method: 'GET', context: 'Loading appointment' })
  const rows = normalizeAppointments(data, APPROVED_MEETING_HOSTS)
  const hit = rows.find(row => String(row.id) === String(id))
  return hit ? normalizeAppointmentDetail(hit, APPROVED_MEETING_HOSTS) : null
}

export async function getGoogleSyncStatus(appointmentId, signal) {
  assertUsableMode()
  if (syntheticMode()) { await delay(80); return null }
  const id = positiveInt(appointmentId)
  if (!id) return null
  try {
    const data = await request(`/Scheduler/appointments/${id}/google-sync-status`, {
      method: 'GET', signal, context: 'Loading Google sync status'
    })
    return data
  } catch (e) {
    // 404/401 follow existing session flow; others shown as null (temporary failure ≠ sync failure)
    if (e?.status === 401 || e?.status === 404) throw e
    return null
  }
}

export async function saveAppointment(draft) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(200)
    return demo.saveSyntheticAppointment(toAppointmentPayload(draft))
  }
  if (!draft?.id && draft?.isRecurring) {
    return createRecurringAppointments({
      patientId: draft.patientId,
      providerId: draft.providerId,
      startDate: draft.appointmentDate,
      startTime: draft.sTime,
      endTime: draft.eTime,
      visitType: draft.visitType || (draft.telehealth ? 'Telehealth' : 'In-Person'),
      reason: draft.reason || '',
      appointmentTypeId: draft.appointmentTypeId || null,
      frequency: String(draft.frequency || 'weekly').toLowerCase(),
      sessions: Number(draft.rcNumber),
      isSync: draft.isSync === true
    })
  }
  // Per contract: don't invoke recurring operation on edit — only on create
  return bookSchedulerAppointment(draft)
}

/* Swagger mein appointment DELETE endpoint NAHI hai — sirf cancel:
   POST /Scheduler/patients/{patientId}/appointments/{appointmentId}/cancel
   Body: { expectedVersion, idempotencyKey, reason }
   Pehle hum { id, deleted, scope } POST /Scheduler/appointments par bhejte the — wo 400 deta hai. */
const APPOINTMENT_REMOVE_REASON = 'Removed from Scheduler'

const cancelAppointmentById = (patientIdValue, appointmentIdValue, expectedVersion) => {
  const pid = positiveInt(patientIdValue)
  const aid = positiveInt(appointmentIdValue)
  if (!pid || !aid) throw new Error('The appointment details could not be loaded. Please refresh and try again.')
  const body = {
    idempotencyKey: newIdempotencyKey('appt-cancel'),
    reason: APPOINTMENT_REMOVE_REASON
  }
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request(`/Scheduler/patients/${pid}/appointments/${aid}/cancel`, {
    body,
    context: 'Deleting appointment'
  })
}

/* Ek hi series ke baqi appointments (same patient + same start time) — calendar se. */
const findSeriesAppointments = async ({ providerId: providerIdValue, fromDate, toDate, patientId: patientIdValue, startTime, excludeId }) => {
  const pid = positiveInt(providerIdValue)
  if (!pid) return []
  const qs = new URLSearchParams()
  qs.set('fromDate', fromDate)
  qs.set('toDate', toDate)
  qs.set('providerId', String(pid))
  const data = await request(`${ENDPOINTS.search}?${qs.toString()}`, {
    method: 'GET',
    context: 'Loading recurring appointments'
  })
  const skipStatus = ['cancelled', 'canceled', 'no-show', 'noshow', 'no_show']
  return normalizeAppointments(data, APPROVED_MEETING_HOSTS).filter((row) => {
    if (String(row.id) === String(excludeId)) return false
    if (String(row.patientId) !== String(patientIdValue)) return false
    if (startTime && row.start.slice(11, 16) !== startTime) return false
    return !skipStatus.includes(String(row.status || '').toLowerCase())
  })
}

/**
 * Appointment "delete" = backend cancel (soft delete).
 * mode: 'single' | 'future' | 'all' — future/all par series ke baqi appointments bhi cancel hote hain.
 * patientId / expectedVersion na mile to appointment detail se liye jate hain.
 */
export async function deleteAppointment({
  id,
  mode = 'single',
  patientId = null,
  expectedVersion = '',
  appointmentDate = '',
  providerId: providerIdValue = null
} = {}) {
  assertUsableMode()
  const appointmentId = positiveInt(id)
  const scope = ['single', 'future', 'all'].includes(mode) ? mode : 'single'
  if (!appointmentId) throw new Error('Invalid appointment.')
  if (syntheticMode()) {
    await delay(160)
    demo.deleteSyntheticAppointment(String(appointmentId))
    return { cancelled: 1, failed: 0 }
  }

  let pid = positiveInt(patientId)
  let version = String(expectedVersion || '').trim()
  let date = isoDate(appointmentDate)
  let provider = positiveInt(providerIdValue)

  /* Cancel endpoint ko patientId + version chahiye — detail se poora kar lete hain. */
  let detail = null
  if (!pid || !version || !date || !provider) {
    detail = await getAppointment(String(appointmentId), date || undefined)
    if (!detail) throw new Error('This appointment could not be found. Please refresh the calendar and try again.')
    pid = pid || positiveInt(detail.patientId)
    version = version || detail.version
    date = date || detail.appointmentDate
    provider = provider || positiveInt(detail.providerId)
  }
  if (!pid) throw new Error('The patient for this appointment could not be loaded. Please refresh and try again.')

  await cancelAppointmentById(pid, appointmentId, version)
  const result = { cancelled: 1, failed: 0 }
  if (scope === 'single') return result

  /* Series ke baqi appointments (agla ~90 din; calendar API ki max range). */
  if (!detail) detail = await getAppointment(String(appointmentId), date || undefined).catch(() => null)
  const startTime = String(detail?.sTime || '').slice(0, 5)
  const from = date || new Date().toISOString().slice(0, 10)
  const toDate = new Date(`${from}T00:00:00`)
  toDate.setDate(toDate.getDate() + 90)
  const to = toDate.toISOString().slice(0, 10)

  let siblings = []
  try {
    siblings = await findSeriesAppointments({
      providerId: provider,
      fromDate: from,
      toDate: to,
      patientId: pid,
      startTime,
      excludeId: appointmentId
    })
  } catch {
    siblings = []
  }

  for (const row of siblings) {
    try {
      await cancelAppointmentById(pid, row.id, row.version)
      result.cancelled += 1
    } catch {
      result.failed += 1
    }
  }
  return result
}

export async function swapAppointment(draft) {
  assertUsableMode()
  if (syntheticMode()) {
    const payload = toSwapPayload(draft)
    await delay(180)
    demo.swapSyntheticAppointment(payload)
    return null
  }
  const appointmentId = positiveInt(draft?.appointmentId ?? draft?.id)
  const patientId = positiveInt(draft?.patientId)
  const providerId = positiveInt(draft?.providerId)
  const date = isoDate(draft?.date ?? draft?.appointmentDate)
  const startTime = hhmm(draft?.startTime ?? draft?.sTime)
  const endTime = hhmm(draft?.endTime ?? draft?.eTime)
  if (!appointmentId || !patientId || !providerId || !date || !startTime || !endTime) {
    throw new Error('Missing required move details (patient, provider, date, or slot).')
  }
  const body = {
    patientId,
    appointmentId,
    idempotencyKey: draft?.idempotencyKey || newIdempotencyKey('move'),
    providerId,
    date,
    startTime,
    endTime
  }
  const ver = draft?.expectedVersion ?? draft?.version
  if (ver != null && String(ver).trim() !== '') {
    body.expectedVersion = String(ver).trim()
  }
  const typeId = positiveInt(draft?.appointmentTypeId)
  if (typeId) {
    body.appointmentTypeId = typeId
  }
  return request(ENDPOINTS.swap, { body, context: 'Moving appointment' })
}

/* ══════════════════════════════════════════════════════════════════════════
   Scheduler API — swagger (SanoNodeApis v1) ke exactly mutabiq.
   DTO shapes: SchedulerBookingRequest · SchedulerTypeRequest · SchedulerTypeDeleteRequest ·
   SchedulerRecurringRequest · SchedulerWaitlistCreateRequest · SchedulerWaitlistWithdrawRequest ·
   PatientAppointmentActionRequest · SchedulerWorkflowRequest · ProviderTimeOff*
   Detail: Scheduler_backend_changes.md
   ══════════════════════════════════════════════════════════════════════════ */

/** Idempotency key — har naye logical write par nayi, retry par wahi. */
export function newIdempotencyKey(prefix = 'sched') {
  const rand = () => Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now().toString(36)}-${rand()}`
}

const isoDate = value => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '')
const hhmm = value => (/^\d{2}:\d{2}$/.test(String(value || '')) ? String(value) : '')
const positiveInt = value => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

/* ── Provider scheduling (GET) ────────────────────────────────────────────── */

/*
 * Weekly template — BULK routes (Swagger):
 *   READ : POST /ProviderScheduler/weekly-template/bulk/read   body { providerIds: [id], locationId? }
 *   WRITE: PUT  /ProviderScheduler/weekly-template/bulk        body { providerIds, locationId, slotDuration, expectedVersion, idempotencyKey, days }
 * Purana single-provider GET/PUT (/ProviderScheduler/{id}/weekly-template) backend
 * par 404 deta hai. Response top-level { locationId, version, providers: [{ providerId, slotDuration, version, days }] } hota hai.
 */

/** Normalize a bulk entry → { providerId, slotDuration, days }. */
function normalizeWeeklyEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const pid = positiveInt(entry.providerId)
  if (!pid) return null
  const days = Array.isArray(entry.days) ? entry.days : []
  const slotDuration = positiveInt(entry.slotDuration) || null
  return { providerId: pid, slotDuration, version: entry.version || '', days }
}

export const getProviderWeeklyTemplate = async (providerId, locationId = null) => {
  const id = positiveInt(providerId)
  if (!id) return null
  const body = { providerIds: [id] }
  const locId = positiveInt(locationId)
  if (locId) body.locationId = locId
  const data = await request('/ProviderScheduler/weekly-template/bulk/read', {
    method: 'POST',
    body,
    context: 'Loading provider weekly template'
  })
  const entries = Array.isArray(data?.providers) ? data.providers : []
  const hit = entries.map(normalizeWeeklyEntry).find((e) => e?.providerId === id)
  if (!hit) return null
  return { providerId: hit.providerId, slotDuration: hit.slotDuration, version: data?.version || hit.version, days: hit.days }
}

/** PUT /ProviderScheduler/weekly-template/bulk — single provider bulk write. */
export const saveProviderWeeklyTemplate = (providerId, { locationId = null, slotDuration = null, expectedVersion = '', days = [] } = {}) => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Saving weekly template')
  const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const byKey = new Map()
  ;(days || []).forEach(day => {
    const key = String(day.dayKey || day.key || '').toLowerCase().slice(0, 3)
    if (DAY_KEYS.includes(key)) byKey.set(key, day)
  })
  const body = {
    providerIds: [id],
    idempotencyKey: newIdempotencyKey('weekly-template'),
    days: DAY_KEYS.map(key => {
      const day = byKey.get(key)
      const working = Boolean(day && (day.working ?? day.enabled))
      const entry = {
        dayKey: key,
        working,
        start: working ? hhmm(day.start) : undefined,
        end: working ? hhmm(day.end) : undefined,
        types: working && Array.isArray(day?.types)
          ? [...new Set(day.types.map(positiveInt).filter(Boolean))].slice(0, 100)
          : []
      }
      if (Array.isArray(day?.breaks)) {
        entry.breaks = working
          ? day.breaks
              .map(b => ({ start: hhmm(b?.start), end: hhmm(b?.end) }))
              .filter(b => b.start && b.end)
              .slice(0, 20)
          : []
      }
      return entry
    })
  }
  const locId = positiveInt(locationId)
  if (locId) body.locationId = locId
  const slotDur = positiveInt(slotDuration)
  if (slotDur) body.slotDuration = Math.min(240, Math.max(5, slotDur))
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request('/ProviderScheduler/weekly-template/bulk', { method: 'PUT', body, context: 'Saving weekly template' })
}

/** GET /ProviderScheduler/{providerId}/time-off — full-day blocks list. */
export const getProviderTimeOffs = (providerId, { fromDate = '', toDate = '', page = 1, pageSize = 100 } = {}) => {
  const id = positiveInt(providerId)
  if (!id) return Promise.resolve([])
  const qs = new URLSearchParams()
  if (isoDate(fromDate)) qs.set('fromDate', isoDate(fromDate))
  if (isoDate(toDate)) qs.set('toDate', isoDate(toDate))
  qs.set('page', String(Math.max(1, Number(page) || 1)))
  qs.set('pageSize', String(Math.min(100, Math.max(1, Number(pageSize) || 100))))
  return request(`/ProviderScheduler/${id}/time-off?${qs.toString()}`, {
    method: 'GET',
    context: 'Loading provider time-off'
  })
}

/** POST /ProviderScheduler/{providerId}/time-off — ProviderTimeOffRequest (MD §6).
 *  Full-day only; `allLocations: true` par locationId null hona chahiye. */
export const createProviderTimeOff = (providerId, payload = {}) => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Blocking time')
  const allLocations = payload.allLocations !== false
  const body = {
    idempotencyKey: newIdempotencyKey('timeoff'),
    allLocations,
    offType: String(payload.offType || 'Blocked').trim().slice(0, 100),
    startDate: isoDate(payload.startDate),
    endDate: isoDate(payload.endDate || payload.startDate),
    note: String(payload.note || '').trim().slice(0, 500)
  }
  /* locationId sirf tab jab koi specific location chuni gayi ho (null kabhi nahi bhejte) */
  const locId = positiveInt(payload.locationId)
  if (!allLocations && locId) body.locationId = locId
  if (!body.startDate || !body.endDate) throw new Error('A valid date is required.')
  return request(`/ProviderScheduler/${id}/time-off`, { method: 'POST', body, context: 'Blocking time' })
}

/** DELETE /ProviderScheduler/{providerId}/time-off/{id} */
export const deleteProviderTimeOff = (providerId, timeOffId, expectedVersion = '') => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Removing blocked time')
  const body = { idempotencyKey: newIdempotencyKey('timeoff-del') }
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request(`/ProviderScheduler/${id}/time-off/${positiveInt(timeOffId)}`, {
    method: 'DELETE',
    body,
    context: 'Removing blocked time'
  })
}

/** GET /ProviderScheduler/{providerId}/capacity */
export const getProviderCapacity = (providerId) => {
  const id = positiveInt(providerId)
  if (!id) return Promise.resolve(null)
  return request(`/ProviderScheduler/${id}/capacity`, {
    method: 'GET',
    context: 'Loading provider capacity'
  })
}

/** PUT /ProviderScheduler/{providerId}/capacity — ProviderCapacityRequest (MD §5).
 *  NOTE: UI ke slotsPerDay/telehealthPct/overbookingLimit etc. backend save NAHI karta;
 *  unhe bhejte nahi (unknown properties reject hoti hain). */
export const saveProviderCapacity = (providerId, payload = {}) => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Saving provider capacity')
  const body = {
    newPatientPercent: Math.min(100, Math.max(0, Number(payload.newPatientPercent ?? payload.newPatientPct) || 0)),
    dailyMax: payload.dailyMax == null ? undefined : Math.min(500, Math.max(1, Number(payload.dailyMax) || 0)),
    bufferMinutes: Math.min(240, Math.max(0, Number(payload.bufferMinutes) || 0)),
    idempotencyKey: newIdempotencyKey('capacity')
  }
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  return request(`/ProviderScheduler/${id}/capacity`, { method: 'PUT', body, context: 'Saving provider capacity' })
}

/** GET /ProviderScheduler/{providerId}/utilization — max 31 din (MD §1). */
export const getProviderUtilization = (providerId, { fromDate = '', toDate = '' } = {}) => {
  const id = positiveInt(providerId)
  if (!id) return Promise.resolve(null)
  const qs = new URLSearchParams()
  if (isoDate(fromDate)) qs.set('fromDate', isoDate(fromDate))
  if (isoDate(toDate)) qs.set('toDate', isoDate(toDate))
  return request(`/ProviderScheduler/${id}/utilization${qs.toString() ? `?${qs}` : ''}`, {
    method: 'GET',
    context: 'Loading provider utilization'
  })
}

/** GET /ProviderScheduler/{providerId}/coverage — source + covering roles ka list. */
export const getProviderCoverage = (providerId, { page = 1, pageSize = 25 } = {}) => {
  const id = positiveInt(providerId)
  if (!id) return Promise.resolve([])
  return request(`/ProviderScheduler/${id}/coverage?page=${Math.max(1, Number(page) || 1)}&pageSize=${Math.min(100, Math.max(1, Number(pageSize) || 25))}`, {
    method: 'GET',
    context: 'Loading provider coverage'
  })
}

/** POST /ProviderScheduler/{providerId}/coverage — ProviderCoverageCreateRequest (MD §3).
 *  providerId = SOURCE provider ka numeric id (object bhejne se route 404 hota hai). */
export const createProviderCoverage = (providerId, payload = {}) => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Requesting coverage')
  const body = {
    coverProviderId: positiveInt(payload.coverProviderId),
    startDate: isoDate(payload.startDate),
    endDate: isoDate(payload.endDate || payload.startDate),
    note: String(payload.note || '').trim().slice(0, 500),
    notifyPatients: Boolean(payload.notifyPatients),
    idempotencyKey: newIdempotencyKey('coverage')
  }
  if (!body.coverProviderId) throw new Error('Please select a covering provider.')
  if (!body.startDate || !body.endDate) throw new Error('A valid date range is required.')
  return request(`/ProviderScheduler/${id}/coverage`, { method: 'POST', body, context: 'Requesting coverage' })
}

/** POST /ProviderScheduler/{providerId}/coverage/{id}/action — action: accept | reject | cancel */
export const actOnProviderCoverage = (providerId, coverageId, action, expectedVersion = '') => {
  const id = positiveInt(providerId)
  if (!id) throw configurationError('Updating coverage request')
  const rawAction = String(action || '').trim().toLowerCase()
  const mappedAction =
    rawAction === 'approve' ? 'accept'
      : rawAction === 'decline' ? 'reject'
        : rawAction
  if (!['accept', 'reject', 'cancel'].includes(mappedAction)) {
    throw new Error('Invalid coverage action. Use accept, reject, or cancel.')
  }
  const body = {
    action: mappedAction,
    idempotencyKey: newIdempotencyKey('coverage-action')
  }
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request(`/ProviderScheduler/${id}/coverage/${positiveInt(coverageId)}/action`, {
    method: 'POST',
    body,
    context: 'Updating coverage request'
  })
}

/* ── Appointment types (SchedulerTypeRequest / DeleteRequest) ─────────────── */

export const getAppointmentTypes = () =>
  request('/Scheduler/appointment-types', { method: 'GET', context: 'Loading appointment types' })

export const saveAppointmentType = (payload = {}) => {
  const rawMode = String(payload.visitMode || 'in_person').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const visitMode = rawMode === 'telehealth' ? 'telehealth' : 'in_person'
  const rawPatient = String(payload.patientType || 'both').trim().toLowerCase()
  const patientType = ['new', 'established', 'both'].includes(rawPatient) ? rawPatient : 'both'
  const optText = (v, max) => {
    const s = Array.isArray(v) ? v.join(', ').trim() : String(v || '').trim()
    return s ? s.slice(0, max) : null
  }
  const body = {
    idempotencyKey: newIdempotencyKey('appt-type'),
    name: String(payload.name || '').trim().slice(0, 100),
    durationMinutes: (() => {
      const mins = Number(payload.durationMinutes ?? payload.duration)
      return Number.isFinite(mins) && mins > 0 ? Math.min(480, Math.max(5, mins)) : undefined
    })(),
    bufferBeforeMinutes: Math.min(240, Math.max(0, Number(payload.bufferBeforeMinutes ?? payload.bufferBefore) || 0)),
    bufferAfterMinutes: Math.min(240, Math.max(0, Number(payload.bufferAfterMinutes ?? payload.bufferAfter) || 0)),
    visitMode,
    patientType,
    defaultCpt: optText(payload.defaultCpt, 30),
    resources: optText(payload.resources, 500),
    requiredForms: optText(payload.requiredForms, 500),
    prepInstructions: optText(payload.prepInstructions, 1000),
    color: /^#[0-9a-fA-F]{6}$/.test(String(payload.color || '')) ? String(payload.color) : '#2563eb'
  }
  const typeId = positiveInt(payload.id)
  if (typeId) body.id = typeId
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  if (!body.name) throw new Error('A name is required.')
  return request('/Scheduler/appointment-types', { body, context: 'Saving appointment type' })
}

export const deleteAppointmentType = (id, expectedVersion = '') => {
  const body = { idempotencyKey: newIdempotencyKey('appt-type-del') }
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request(`/Scheduler/appointment-types/${positiveInt(id)}`, { method: 'DELETE', body, context: 'Deleting appointment type' })
}

/* ── Waitlist (Create / Withdraw) ─────────────────────────────────────────── */

/** GET /Scheduler/waitlist?providerId&status&page&pageSize */
export const getWaitlist = ({ providerId = null, status = '', page = 1, pageSize = 100 } = {}) => {
  const qs = new URLSearchParams()
  if (positiveInt(providerId)) qs.set('providerId', String(positiveInt(providerId)))
  if (status) qs.set('status', String(status).slice(0, 40))
  qs.set('page', String(Math.max(1, Number(page) || 1)))
  qs.set('pageSize', String(Math.min(100, Math.max(1, Number(pageSize) || 100))))
  return request(`/Scheduler/waitlist?${qs.toString()}`, { method: 'GET', context: 'Loading waitlist' })
}

/** POST /Scheduler/waitlist — SchedulerWaitlistCreateRequest */
export const addWaitlistEntry = (payload = {}) => {
  const rawPriority = String(payload.priority || 'normal').trim().toLowerCase()
  const priority = ['high', 'normal', 'low'].includes(rawPriority) ? rawPriority : 'normal'
  const body = {
    patientId: positiveInt(payload.patientId),
    providerId: positiveInt(payload.providerId),
    priority,
    preferredWindow: String(payload.preferredWindow || '').trim().slice(0, 300),
    note: String(payload.note || '').trim().slice(0, 500),
    idempotencyKey: newIdempotencyKey('waitlist')
  }
  if (!body.patientId) throw new Error('Please select a patient.')
  if (!body.providerId) throw new Error('Please select a provider.')
  return request('/Scheduler/waitlist', { body, context: 'Adding waitlist entry' })
}

/** POST /Scheduler/waitlist/{id}/withdraw — SchedulerWaitlistWithdrawRequest.
 *  "Offer"/"Accept" ka alag endpoint swagger mein NAHI hai — dono withdraw par map
 *  karte hain (backend ko slot offer/accept ka koi endpoint chahiye: MD §17). */
export const withdrawWaitlist = (id, expectedVersion = '') => {
  const body = { idempotencyKey: newIdempotencyKey('waitlist-withdraw') }
  if (expectedVersion) body.expectedVersion = expectedVersion
  return request(`/Scheduler/waitlist/${positiveInt(id)}/withdraw`, { body, context: 'Withdrawing waitlist entry' })
}

/* ── Recurring (POST only) ────────────────────────────────────────────────── */

/** POST /Scheduler/recurring-appointments — SchedulerRecurringRequest.
 *  GET ka endpoint swagger mein NAHI hai (series list backend se aati nahi). */
export const createRecurringAppointments = (payload = {}) => {
  const rawFreq = String(payload.frequency || 'weekly').trim().toLowerCase().replace(/[^a-z]/g, '')
  const frequency = ['weekly', 'biweekly', 'monthly'].includes(rawFreq) ? rawFreq : 'weekly'

  const patientId = positiveInt(payload.patientId)
  const providerId = positiveInt(payload.providerId)
  const startDate = isoDate(payload.startDate)
  const startTime = hhmm(payload.startTime)
  const endTime = hhmm(payload.endTime)

  if (!patientId) throw new Error('Select a patient for the series, then try again.')
  if (!providerId) throw new Error('Select a provider for the series, then try again.')
  if (!startDate || !startTime || !endTime) throw new Error('A date and time range are required.')

  const body = {
    patientId,
    providerId,
    startDate,
    startTime,
    endTime,
    frequency,
    sessions: Number(payload.sessions ?? payload.occurrences),
    visitType: String(payload.visitType || payload.kind || '').trim().slice(0, 200),
    reason: String(payload.reason || payload.title || '').trim().slice(0, 1000),
    idempotencyKey: newIdempotencyKey('recurring'),
    syncAdminCalendar: payload.syncAdminCalendar === true
  }
  const typeId = positiveInt(payload.appointmentTypeId)
  if (typeId) body.appointmentTypeId = typeId
  return request('/Scheduler/recurring-appointments', { body, context: 'Creating recurring appointments' })
}

/* ── Booked-write endpoints (swagger DTOs) ────────────────────────────────── */

/** POST /Scheduler/appointments — SchedulerBookingRequest (MD §9) */
export const bookSchedulerAppointment = (payload = {}) => {
  const patientId = positiveInt(payload.patientId)
  const providerId = positiveInt(payload.providerId)
  const date = isoDate(payload.date ?? payload.appointmentDate)
  const startTime = hhmm(payload.startTime ?? payload.sTime)
  const endTime = hhmm(payload.endTime ?? payload.eTime)

  if (!patientId) throw new Error('Please select a patient.')
  if (!providerId) throw new Error('Please select a provider.')
  if (!date || !startTime || !endTime) throw new Error('A valid date and time range are required.')

  const body = {
    patientId,
    idempotencyKey: newIdempotencyKey('booking'),
    providerId,
    date,
    startTime,
    endTime,
    visitType: String(payload.visitType || (payload.telehealth ? 'Telehealth' : 'In-Person')).slice(0, 40),
    reason: String(payload.reason || payload.appointmentReason || '').slice(0, 200),
    isSync: payload.isSync === true,
    syncAdminCalendar: payload.syncAdminCalendar === true
  }
  // Per contract: include status in update when changed; omit when not being changed
  if (typeof payload.status === 'string' && payload.status.trim() !== '') {
    body.status = payload.status.trim().slice(0, 100)
  }
  const apptId = positiveInt(payload.appointmentId ?? payload.id)
  if (apptId) body.appointmentId = apptId
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  const apptTypeId = positiveInt(payload.appointmentTypeId)
  if (apptTypeId) body.appointmentTypeId = apptTypeId
  const wlId = positiveInt(payload.waitlistId)
  if (wlId) body.waitlistId = wlId
  if (payload.waitlistExpectedVersion) body.waitlistExpectedVersion = payload.waitlistExpectedVersion
  if (typeof payload.sendReminder === 'boolean') {
    body.sendReminder = payload.sendReminder
    if (payload.sendReminder && Array.isArray(payload.reminderChannels) && payload.reminderChannels.length > 0) {
      body.reminderChannels = payload.reminderChannels
    }
  }
  return request('/Scheduler/appointments', { body, context: body.appointmentId ? 'Updating appointment' : 'Booking appointment' })
}

/** Cancel & No-Show require reason (<=1000) and must NOT send `collected`. */
export const cancelSchedulerAppointment = (patientId, appointmentId, payload = {}) => {
  const reason = String(payload.reason || '').trim().slice(0, 1000)
  if (!reason) throw new Error('A cancellation reason is required.')
  const body = {
    idempotencyKey: newIdempotencyKey('appt-cancel'),
    reason
  }
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  return request(
    `/Scheduler/patients/${positiveInt(patientId)}/appointments/${positiveInt(appointmentId)}/cancel`,
    { body, context: 'Cancelling appointment' }
  )
}

export const noShowSchedulerAppointment = (patientId, appointmentId, payload = {}) => {
  const reason = String(payload.reason || '').trim().slice(0, 1000)
  if (!reason) throw new Error('A no-show reason is required.')
  const body = {
    idempotencyKey: newIdempotencyKey('appt-noshow'),
    reason
  }
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  return request(
    `/Scheduler/patients/${positiveInt(patientId)}/appointments/${positiveInt(appointmentId)}/no-show`,
    { body, context: 'Marking no-show' }
  )
}

/** Copay requires boolean `collected` and must NOT send `reason`. */
export const copaySchedulerAppointment = (patientId, appointmentId, payload = {}) => {
  const body = {
    idempotencyKey: newIdempotencyKey('appt-copay'),
    collected: Boolean(payload.collected)
  }
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  return request(
    `/Scheduler/patients/${positiveInt(patientId)}/appointments/${positiveInt(appointmentId)}/copay`,
    { body, context: 'Recording copay' }
  )
}

/** SchedulerWorkflowRequest */
export const workflowSchedulerAppointment = (patientId, appointmentId, payload = {}) => {
  const body = {
    action: String(payload.action || '').slice(0, 40),
    idempotencyKey: newIdempotencyKey('appt-workflow')
  }
  if (payload.expectedVersion) body.expectedVersion = payload.expectedVersion
  if (!body.action) throw new Error('An action is required.')
  return request(`/Scheduler/patients/${positiveInt(patientId)}/appointments/${positiveInt(appointmentId)}/workflow`, {
    body,
    context: 'Updating check-in workflow'
  })
}

/* ── Calendar / slots ─────────────────────────────────────────────────────── */

export const getSchedulerCalendar = ({ fromDate, startDate, toDate, endDate, providerId = null } = {}) => {
  const qs = new URLSearchParams()
  const todayIso = new Date().toISOString().slice(0, 10)
  const fromVal = isoDate(fromDate || startDate) || todayIso
  const toVal = isoDate(toDate || endDate) || fromVal
  qs.set('fromDate', fromVal)
  qs.set('toDate', toVal >= fromVal ? toVal : fromVal)
  if (positiveInt(providerId)) qs.set('providerId', String(positiveInt(providerId)))
  return request(`/Scheduler/calendar?${qs.toString()}`, { method: 'GET', context: 'Loading scheduler calendar' })
}

export const getAvailableSlots = ({ providerId, startDate, endDate, appointmentTypeId = null, appointmentId = null } = {}) => {
  const qs = new URLSearchParams()
  if (positiveInt(providerId)) qs.set('providerId', String(positiveInt(providerId)))
  if (isoDate(startDate)) qs.set('startDate', isoDate(startDate))
  if (isoDate(endDate)) qs.set('endDate', isoDate(endDate))
  if (positiveInt(appointmentTypeId)) qs.set('appointmentTypeId', String(positiveInt(appointmentTypeId)))
  if (positiveInt(appointmentId)) qs.set('appointmentId', String(positiveInt(appointmentId)))
  return request(`/Scheduler/available-slots?${qs.toString()}`, { method: 'GET', context: 'Loading available slots' })
}

/* ── Assigned by the backend team (contract ready, endpoints pending) ─────── */
/* Ye teen features backend par maujood nahi hain (MD §17). Request phir bhi jati hai
   taake Network tab se payload mil jaye; 404/501 par English snackbar aata hai. */

export const getReminderRules = () =>
  request('/Scheduler/reminders/rules', { method: 'GET', context: 'Loading reminder rules' })

export const saveReminderRules = (payload) =>
  request('/Scheduler/reminders/rules', { method: 'PUT', body: payload, context: 'Saving reminder rules' })

export const getOnlineBookingRules = () =>
  request('/Scheduler/online-booking/rules', { method: 'GET', context: 'Loading online booking rules' })

export const saveOnlineBookingRules = (payload) =>
  request('/Scheduler/online-booking/rules', { method: 'PUT', body: payload, context: 'Saving online booking rules' })

export const getTelehealthRooms = () =>
  request('/Scheduler/telehealth/rooms', { method: 'GET', context: 'Loading telehealth rooms' })

export const createTelehealthRoom = (appointmentId) =>
  request('/Scheduler/telehealth/rooms', { body: { appointmentId: positiveInt(appointmentId) }, context: 'Creating telehealth room' })

export const saveWaitlistRules = ({ rankingRule, autoOfferSms } = {}) =>
  request('/Scheduler/waitlist/rules', {
    method: 'PUT',
    body: {
      rankingRule: String(rankingRule || 'clinical_urgency_wait_time'),
      autoOfferSms: Boolean(autoOfferSms)
    },
    context: 'Saving waitlist rules'
  })

/* Provider Scheduler ke time-off (full-day) rows ko UI shape mein normalize karte hain. */
export function normalizeProviderTimeOffs(data) {
  const list =
    (Array.isArray(data) && data) ||
    (Array.isArray(data?.items) && data.items) ||
    (Array.isArray(data?.rows) && data.rows) ||
    (Array.isArray(data?.data) && data.data) ||
    (Array.isArray(data?.data?.items) && data.data.items) ||
    []
  return list
    .map((row) => {
      const startDate = isoDate(row?.startDate ?? row?.start ?? row?.fromDate)
      const endDate = isoDate(row?.endDate ?? row?.end ?? row?.toDate) || startDate
      if (!startDate) return null
      return {
        id: String(row?.timeOffId ?? row?.id ?? `${startDate}-${endDate}`),
        type: String(row?.offType ?? row?.type ?? 'Time off').slice(0, 60),
        startDate,
        endDate,
        reason: String(row?.note ?? row?.reason ?? '').slice(0, 200),
        allLocations: Boolean(row?.allLocations)
      }
    })
    .filter(Boolean)
}

/* Swagger: POST /Scheduler/blocked-times/bulk — body = { providerId, idempotencyKey, blocks } */
export const saveBlockedTimesBulk = ({ providerId, blocks = [] } = {}) => {
  const rows = (Array.isArray(blocks) ? blocks : [])
    .map((x) => ({
      date: isoDate(x?.date),
      startTime: hhmm(x?.startTime),
      endTime: hhmm(x?.endTime),
      reason: String(x?.reason ?? '').trim().slice(0, 200)
    }))
    .filter((x) => x.date && x.startTime && x.endTime)
  if (!rows.length) return Promise.reject(new Error('Add a blocked time first.'))

  return request('/Scheduler/blocked-times/bulk', {
    method: 'POST',
    body: {
      providerId: positiveInt(providerId),
      idempotencyKey: newIdempotencyKey('blocked-times'),
      blocks: rows
    },
    context: 'Saving blocked times'
  })
}

export const deleteBlockedTime = (id) =>
  request(`/Scheduler/blocked-times/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    context: 'Deleting blocked time'
  })

export function isApprovedGoogleAuthUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false
  try {
    const u = new URL(value)
    if (u.username || u.password || u.port) return false
    const host = u.hostname.toLowerCase()
    return host === 'accounts.google.com'
  } catch {
    return false
  }
}

export async function connectGoogleCalendar(signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(180)
    return { url: '', message: 'Demo mode: Google OAuth connection requires live API.' }
  }
  const data = await request(ENDPOINTS.googleConnect, {
    method: 'GET',
    signal,
    context: 'Connecting Google Calendar'
  })
  const rawUrl =
    typeof data === 'string'
      ? data.trim()
      : String(data?.url || data?.authUrl || data?.redirectUrl || data?.authorizationUrl || data?.data?.url || '').trim()
  const safeUrl = isApprovedGoogleAuthUrl(rawUrl) ? rawUrl : ''
  const connId = data?.googleCalendarConnectionId ?? data?.connectionId ?? data?.id ?? data?.data?.googleCalendarConnectionId ?? data?.data?.connectionId ?? null
  if (connId != null && connId !== '') {
    try { localStorage.setItem('sano_gcal_connection_id', String(connId)); sessionStorage.setItem('sano_gcal_connection_id', String(connId)) } catch { /* ignore */ }
  }
  return {
    url: safeUrl,
    connected: Boolean(data?.connected ?? data?.isConnected),
    email: typeof data?.email === 'string' ? data.email.trim().slice(0, 120) : '',
    googleCalendarConnectionId: connId != null && connId !== '' ? (positiveInt(connId) || String(connId)) : null,
    message: typeof data?.message === 'string' ? data.message.trim().slice(0, 200) : ''
  }
}

/* GET /api/GoogleCalendar/Connections
   Normalizes the connected Google calendars (id, email, display name) into one shape
   for the UI. Returns [] when nothing is connected. */
function normalizeGoogleConnections(data) {
  const raw =
    (Array.isArray(data) && data) ||
    (Array.isArray(data?.items) && data.items) ||
    (Array.isArray(data?.connections) && data.connections) ||
    (Array.isArray(data?.data) && data.data) ||
    (Array.isArray(data?.data?.items) && data.data.items) ||
    (Array.isArray(data?.result) && data.result) ||
    []

  return raw
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const rawId = item.googleCalendarConnectionId ?? item.connectionId ?? item.id ?? item.value
      const id = positiveInt(rawId) || (rawId != null && String(rawId).trim() ? String(rawId).trim() : 0)
      if (!id) return null
      const email = firstNonEmpty(item.email, item.googleEmail, item.accountEmail, item.calendarEmail).slice(0, 120)
      const displayName = firstNonEmpty(item.displayName, item.name, item.calendarName, item.summary).slice(0, 120)
      const connected = item.isConnected ?? item.connected ?? item.isActive ?? item.active
      return {
        id,
        email: email || displayName,
        displayName: displayName || email,
        calendarId: firstNonEmpty(item.calendarId, item.googleCalendarId),
        connected: connected === undefined ? true : Boolean(connected),
        connectedAt: firstNonEmpty(item.connectedAt, item.createdAt, item.createdDate),
        raw: item
      }
    })
    .filter(Boolean)
}

export async function getGoogleCalendarConnections(signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(120)
    return []
  }
  const data = await request(ENDPOINTS.googleConnections, {
    method: 'GET',
    signal,
    context: 'Loading connected Google calendars'
  })
  return normalizeGoogleConnections(data)
}

export async function syncGoogleCalendar(payloadOrSignal, maybeSignal) {
  assertUsableMode()
  const isAbortSignal = payloadOrSignal && typeof payloadOrSignal === 'object' && 'aborted' in payloadOrSignal
  const opts = isAbortSignal ? {} : (payloadOrSignal || {})
  const signal = isAbortSignal ? payloadOrSignal : maybeSignal

  let connId = opts?.googleCalendarConnectionId ?? opts?.connectionId ?? null
  if (connId == null || connId === '') {
    try {
      const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
      const fromUrl = urlParams?.get('googleCalendarConnectionId') || urlParams?.get('connectionId')
      if (fromUrl) {
        sessionStorage.setItem('sano_gcal_connection_id', String(fromUrl))
        connId = fromUrl
      } else {
        connId = localStorage.getItem('sano_gcal_connection_id') || sessionStorage.getItem('sano_gcal_connection_id')
      }
    } catch { /* ignore */ }
  }

  if (syntheticMode()) {
    await delay(200)
    return { syncedCount: 0, skippedCount: 0, message: 'Demo mode: Google Calendar sync simulated.' }
  }

  /* Body: { googleCalendarConnectionId, providerId, fromDate, toDate } — all 4 fields required.
     Provider select na ho to request bhejte hi nahi (0 fallback nahi).
     Dates in yyyy-MM-dd format; toDate must not be before fromDate; max 366 days difference. */
  const providerIdValue = positiveInt(opts?.providerId)
  if (!providerIdValue) {
    throw new Error('Select a provider first, then sync appointments.')
  }

  const fromDate = isoDate(opts?.fromDate)
  const toDate = isoDate(opts?.toDate)
  if (!fromDate || !toDate) {
    throw new Error('Valid connection, provider and date range are required.')
  }
  if (toDate < fromDate) {
    throw new Error('End date must be on or after start date.')
  }
  const diffDays = (new Date(toDate) - new Date(fromDate)) / (1000 * 60 * 60 * 24)
  if (diffDays > 366) {
    throw new Error('Date range cannot exceed 366 days.')
  }

  const body = {
    googleCalendarConnectionId: positiveInt(connId) || 0,
    providerId: providerIdValue,
    fromDate,
    toDate
  }

  return request(ENDPOINTS.googleSync, {
    method: 'POST',
    body,
    signal,
    context: 'Syncing Google Calendar'
  })
}

export async function getGoogleCalendarEvents({ fromDate = '', toDate = '' } = {}, signal) {
  assertUsableMode()
  if (syntheticMode()) {
    await delay(160)
    return []
  }
  const qs = new URLSearchParams()
  const connId = localStorage.getItem('sano_gcal_connection_id') || sessionStorage.getItem('sano_gcal_connection_id')
  if (connId) qs.set('googleCalendarConnectionId', connId)
  else {
      // Fallback: If not in sessionStorage, check URL params
      const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
      const fromUrl = urlParams?.get('googleCalendarConnectionId') || urlParams?.get('connectionId')
      if (fromUrl) {
          sessionStorage.setItem('sano_gcal_connection_id', String(fromUrl))
          qs.set('googleCalendarConnectionId', fromUrl)
      }
  }

  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const data = await request(`${ENDPOINTS.googleEvents}${suffix}`, {
    method: 'GET',
    signal,
    context: 'Loading Google Calendar events'
  })
  return normalizeGoogleEvents(data)
}

export const syncExternalCalendar = () => syncGoogleCalendar()

/* Legacy aliases — purane call sites (index.jsx / dialog) na tootein. */
export const getBlockTimes = (providerId) => {
  const id = positiveInt(providerId)
  if (!id) throw new Error('Provider ID is required for blocked times.')
  return getProviderTimeOffs(id)
}
export const saveBlockTime = payload => {
  const id = positiveInt(payload?.providerId)
  if (!id) throw new Error('Provider ID is required.')
  return createProviderTimeOff(id, payload)
}
export const offerWaitlistSlot = (entry, payload = {}) =>
  withdrawWaitlist(entry?.id, entry?.version ?? payload.expectedVersion)
export const acceptWaitlistSlot = (entry, payload = {}) =>
  withdrawWaitlist(entry?.id, entry?.version ?? payload.expectedVersion)
/* Recurring form ka data (`title`, `kind`, `capacity`) DTO mein nahi hai — is liye
   POST /Scheduler/recurring-appointments par wohi bhejte hain jo UI se milta hai;
   jo DTO mein nahi, wo backend reject karta hai ya ignore karta hai (MD §9). */
export const createRecurringSeries = payload => {
  const row = payload || {}
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  const today = new Date()
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const startDate = isoDate(row.startDate) || todayIso
  const startTime = clock.test(String(row.startTime || '')) ? row.startTime : ''
  let endTime = clock.test(String(row.endTime || '')) ? row.endTime : ''
  if (!endTime && startTime) {
    const [hh, mm] = startTime.split(':').map(Number)
    const total = hh * 60 + mm + 30
    endTime = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }
  if (!startTime || !endTime) throw new Error('Start time and end time are required.')

  const patientId = positiveInt(row.patientId)
  const providerId = positiveInt(row.providerId)
  const appointmentTypeId = positiveInt(row.appointmentTypeId)

  if (!providerId) throw new Error('Provider ID is required.')

  return createRecurringAppointments({
    patientId: patientId || undefined,
    providerId,
    appointmentTypeId: appointmentTypeId || undefined,
    startDate,
    startTime,
    endTime,
    frequency: String(row.frequency || 'Weekly').toLowerCase().slice(0, 20),
    sessions: Math.max(1, Math.min(104, Number(row.sessions) || 1)),
    visitType: String(row.visitType || '').slice(0, 40),
    reason: String(row.title || row.reason || '').slice(0, 200)
  })
}
export const saveReminders = payload => saveReminderRules(payload)
export const sendTestReminder = payload =>
  request('/Scheduler/reminders/test', { body: payload, context: 'Sending test reminder' })
export const blockTime = payload => {
  const id = positiveInt(payload?.providerId)
  if (!id) throw new Error('Provider ID is required.')
  return createProviderTimeOff(id, payload)
}

/**
 * POST /Scheduler/calendar-time — ek ya multiple providers ka calendar display envelope.
 * Body: { providerIds:[…], startDate, endDate }  (1–100 distinct active ids, max 31 din)
 * Legacy GET (providerId query string) backend se replace ho gaya hai — revert na karein.
 */
export const getCalendarTime = async ({ providerId, providerIds, startDate, endDate } = {}) => {
  const ids = [...new Set([...(Array.isArray(providerIds) ? providerIds : []), providerId].map((x) => positiveInt(x)).filter(Boolean))].slice(0, 100)
  if (!ids.length) return { providerIds: [], days: [] }
  const from = isoDate(startDate)
  const to = isoDate(endDate) || from
  if (!from || !to) throw new Error('A valid date range is required.')
  const body = {
    providerIds: ids,
    startDate: from,
    endDate: to >= from ? to : from
  }
  const data = await request('/Scheduler/calendar-time', {
    method: 'POST',
    body,
    context: 'Loading calendar working time'
  })
  return normalizeCalendarTime(data, ids)
}

export const schedulerApi = {
  /* reads */
  listProviders,
  listFacilities,
  getCalendarTime,
  listPatients,
  getProviderSchedule,
  searchAppointments,
  getAppointment,
  getSchedulerCalendar,
  getAvailableSlots,
  getAppointmentTypes,
  getWaitlist,
  getProviderWeeklyTemplate,
  getProviderTimeOffs,
  getProviderCapacity,
  getProviderUtilization,
  getProviderCoverage,
  getBlockTimes,
  getReminderRules,
  getOnlineBookingRules,
  getTelehealthRooms,
  getGoogleCalendarEvents,
  getGoogleCalendarConnections,

  /* writes (swagger DTOs) */
  saveAppointment,
  bookSchedulerAppointment,
  deleteAppointment,
  swapAppointment,
  cancelSchedulerAppointment,
  noShowSchedulerAppointment,
  copaySchedulerAppointment,
  workflowSchedulerAppointment,
  saveAppointmentType,
  deleteAppointmentType,
  addWaitlistEntry,
  withdrawWaitlist,
  offerWaitlistSlot,
  acceptWaitlistSlot,
  createRecurringAppointments,
  createRecurringSeries,
  createProviderTimeOff,
  deleteProviderTimeOff,
  saveBlockTime,
  blockTime,
  saveProviderWeeklyTemplate,
  saveProviderCapacity,
  createProviderCoverage,
  actOnProviderCoverage,
  saveReminderRules,
  saveReminders,
  sendTestReminder,
  saveOnlineBookingRules,
  createTelehealthRoom,
  saveWaitlistRules,
  normalizeProviderTimeOffs,
  saveBlockedTimesBulk,
  deleteBlockedTime,
  connectGoogleCalendar,
  syncGoogleCalendar,
  syncExternalCalendar,

  /* utilities */
  newIdempotencyKey,
  subscribeApiLog,
  getApiLog,
  clearApiLog,
  getMode: getSchedulerMode,
  getConfigHint: getSchedulerConfigHint,
  getAuthStatus: getSchedulerAuthStatus,
  configure: configureSchedulerApi,
  setRequestIdHeader,
  endpoints: ENDPOINTS
}
