import { authStorage } from '../../services/authStorage'

import { reportSessionExpired, withRefreshRetry, ensureTokenReady } from '../../services/apiFetch'
import { ENDPOINTS } from './constants'
import { firstGuid, isGuid, normalizePatientDetail, normalizeProviders, normalizeSearchResults } from './patientsHelpers'
import {
  AUTH_DATE_FIELDS,
  AUTH_PAYLOAD_FIELDS,
  PATIENT_AUTHORIZATION_ENDPOINTS,
  PATIENT_INSURANCE_ENDPOINTS
} from './insuranceConstants'
import { ELIGIBILITY_ENDPOINTS } from './eligibilityConstants'
import { INSURANCE_CARD_IMAGE_KEYS, normalizeCardImageBase64, normalizeInsurancePlans, normalizePatientInsuranceByType } from './insuranceHelpers'
import { currentPracticeId } from './currentPractice'

/* ===== Round 8: notes actions + idempotency helper ===== */
export const newIdempotencyKey = () => {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch {}
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}

/* POST /Patient/{patientId}/notes/{noteId}/{sign|cosign|pin|addendum} */
const noteSignAction = action => (patientId, noteId, payload = {}, signal) =>
  request(`/Patient/${patientId}/notes/${encodeURIComponent(noteId)}/${action}`, {
    method: 'POST',
    body: { idempotencyKey: payload.idempotencyKey || newIdempotencyKey(), ...payload },
    signal
  })

export const signPatientNote = noteSignAction('sign')
export const cosignPatientNote = noteSignAction('cosign')
export const pinPatientNote = noteSignAction('pin')
export const addPatientNoteAddendum = noteSignAction('addendum')


/* Endpoint jo swagger mein maujood nahi — UI ko saaf signal, jhoota success nahi. */
export class MissingEndpointError extends Error {
  constructor(label, hint) {
    super(`${label} is not available on the server.`)
    this.name = 'MissingEndpointError'
    this.status = 0
    this.missing = true
    this.suggestion = hint ? `The backend needs to add the ${hint} endpoint.` : ''
  }
}

function missingEndpointError(label, hint) {
  return new MissingEndpointError(label, hint)
}

export class PatientApiError extends Error {
  constructor(status, correlationId, context = 'Patient') {
    super(messageFor(status, context))
    this.name = 'PatientApiError'
    this.status = status
    this.correlationId = correlationId || ''
  }
}

/* ASP.NET validation / error envelopes se insaan ke liye message nikalo:
   `{ error: { code, message } }`, `{ title, errors: { field: [msgs] } }`,
   ya `{ message }`. Kuch na mile to '' (caller generic text rakhta hai). */
function serverErrorMessageFrom(raw) {
  const text = String(raw || '').trim()
  if (!text) return ''
  let body = null
  try { body = JSON.parse(text) } catch { return text.startsWith('<') ? '' : text.slice(0, 300) }

  const nested = body?.error
  if (nested && typeof nested === 'object' && nested.message) return String(nested.message)
  if (typeof body?.message === 'string' && body.message.trim()) return body.message.trim()

  const errors = body?.errors
  if (errors && typeof errors === 'object') {
    const first = Object.entries(errors)
      .map(([field, list]) => {
        const msg = Array.isArray(list) ? list.join(' ') : String(list || '')
        return msg ? `${field}: ${msg}` : ''
      })
      .filter(Boolean)[0]
    if (first) return first
  }
  if (typeof body?.title === 'string' && body.title.trim()) return body.title.trim()
  return ''
}

function messageFor(status, context) {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return `${context} was not found.`
  if (status === 409) return 'That record already exists.'
  if (status === 400 || status === 422) return 'Some details are invalid. Please check and try again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

const configurationError = (context = 'Patient') => new PatientApiError(503, '', context)

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env?.VITE_PATIENT_API_URL,
  import.meta.env?.VITE_API_URL,
  import.meta.env?.VITE_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_URL,
  import.meta.env?.NEXT_PUBLIC_API
)

function getApiBase() {
  const raw = API_URL
  if (!raw) throw configurationError()

  if (raw.startsWith('/')) {
    if (!import.meta.env?.DEV) throw configurationError()
    const prefix = raw.replace(/\/+$/, '')
    if (prefix && !/^(\/[A-Za-z0-9_-]+)+$/.test(prefix)) throw configurationError()

    const origin = globalThis.location?.origin || ''
    const secure = /^https:\/\/[^\s/?#]+$/.test(origin)
    const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    if (!secure && !loopback) throw configurationError()

    return `${origin}${prefix}`
  }

  let url
  try {
    url = new URL(raw)
  } catch {
    throw configurationError()
  }

  if (url.search || url.hash || url.username || url.password) throw configurationError()

  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) throw configurationError()

  const isLocalDev =
    import.meta.env?.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError()
  }

  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

const runtime = {
  getAccessToken: null,
  getCsrfToken: null,
  invalidateCsrf: null,
  onUnauthorized: null
}

export function configurePatientsApi(options = {}) {
  for (const key of Object.keys(runtime)) {
    if (Object.prototype.hasOwnProperty.call(options, key)) {
      runtime[key] = typeof options[key] === 'function' ? options[key] : null
    }
  }
}

function readAccessToken() {
  try {
    const fromHook = runtime.getAccessToken?.()
    if (fromHook) return String(fromHook)
  } catch {

  }
  try {
    return authStorage?.getAccessToken?.() || ''
  } catch {
    return ''
  }
}

let csrfToken = ''
let csrfMustRefresh = false
let csrfPending = null

function pickCsrfToken(payload) {
  if (!payload) return ''
  if (typeof payload === 'string') return payload
  return payload.token || payload.csrfToken || payload.data?.token || payload.data?.csrfToken || ''
}

export function resetPatientsApiSession() {
  csrfToken = ''
  csrfMustRefresh = false
  csrfPending = null
}

async function fetchCsrf() {

  csrfMustRefresh = false
  try {
    csrfToken = authStorage?.getCsrfToken?.() || ''
  } catch {
    csrfToken = ''
  }
  return csrfToken
}

async function resolveCsrf() {
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) return String(fromHook)
  } catch {

  }

  if (csrfToken && !csrfMustRefresh) return csrfToken

  if (!csrfPending) {
    csrfPending = fetchCsrf().finally(() => {
      csrfPending = null
    })
  }
  return csrfPending
}

function correlationFrom(response) {
  const raw =
    response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
  return /^[A-Za-z0-9._-]{8,128}$/.test(raw) ? raw : ''
}

function buildHeaders(csrf, hasBody, isFormData = false) {
  const headers = { Accept: 'application/json' }
  /* FormData par Content-Type kabhi khud set nahi karte: browser boundary ke sath
     khud lagata hai, warna server body parse hi nahi kar sakta. */
  if (hasBody && !isFormData) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-TOKEN'] = csrf

  const accessToken = readAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

const compliance = { requireNoStore: false, noStoreMissing: false }

export function setRequireNoStore(required) {
  compliance.requireNoStore = Boolean(required)
}

export function getComplianceWarnings() {
  return { noStoreMissing: compliance.noStoreMissing }
}

function noteNoStore(response) {
  const header = response?.headers?.get?.('cache-control') || ''
  const ok = /(?:^|,)\s*no-store\s*(?:,|$)/i.test(header)
  if (ok) return
  compliance.noStoreMissing = true
  if (compliance.requireNoStore) throw new PatientApiError(500, '', 'Patient')
}

/* ══════════════════════════════════════════════════════════════════════════
   API LOG (diagnostics) — har request/response/error yahan record hoti hai.
   UI: Results card ke header ka "API Log" button → modal (PatientsApiLog.jsx).
   Baad mein hatana ho: neeche `logStart()` / `logEnd()` calls aur
   `components/PatientsApiLog.jsx` + index.jsx ka button — bas.
   PII: body store NAHI hoti, sirf shape (keys) + size. Exception: paths jinke
   payload se backend ko debug karna hai (contract endpoints) — unka body
   `SENSITIVE_FREE_PATHS` ke through redact ho kar aata hai (sirf ids/short strings).
   ══════════════════════════════════════════════════════════════════════════ */
const LOG_LIMIT = 400
const apiLog = { entries: [], seq: 0, listeners: new Set() }
const logListeners = new Set()

function notifyLog() {
  const snapshot = apiLog.entries
  logListeners.forEach(listener => {
    try { listener(snapshot) } catch { /* listener fail ho to logging na ruke */ }
  })
}

/** Body ka safe shape — PII values nahi, sirf keys aur chhote ids. */
function describeBody(body) {
  if (body == null) return null
  if (typeof body !== 'object') return typeof body
  const describe = value => {
    if (value == null) return 'null'
    if (Array.isArray(value)) return `array(${value.length})`
    if (typeof value === 'object') return `object{${Object.keys(value).slice(0, 8).join(',')}}`
    if (typeof value === 'number') return 'number'
    if (typeof value === 'boolean') return 'boolean'
    const text = String(value)
    return `string(${text.length})`
  }
  return Object.keys(body).slice(0, 14).reduce((acc, key) => {
    acc[key] = describe(body[key])
    return acc
  }, {})
}

/** Contract endpoints (swagger mein nahi) — inka payload backend ko chahiye, is liye
 *  ids/chhote numbers aur khaali strings ke sath show karte hain (naam/address nahi). */
function describeContractBody(path, body) {
  if (!body || typeof body !== 'object') return null
  const keep = {}
  const safeKey = /id$|ids$|version$|versions$|count$|minutes$|code$|state$|tone$|date$|channel$|acknowledged$|purpose$|format$/i
  Object.entries(body).forEach(([key, value]) => {
    if (safeKey.test(key)) keep[key] = value
    else if (key === 'fieldChoices' || key === 'diagnosisCodes' || key === 'addTags' || key === 'removeTags') keep[key] = value
    else if (typeof value === 'string') keep[key] = value.length ? `«${value.length} chars»` : ''
    else if (Array.isArray(value)) keep[key] = `array(${value.length})`
    else if (value && typeof value === 'object') keep[key] = `object{${Object.keys(value).slice(0, 6).join(',')}}`
  })
  return keep
}

function logStart(entry) {
  const id = ++apiLog.seq
  const record = {
    id,
    at: new Date(),
    method: entry.method,
    path: entry.path,
    context: entry.context,
    body: describeBody(entry.body),
    contractBody: entry.contract ? describeContractBody(entry.path, entry.body) : null,
    status: null,
    ok: null,
    ms: null,
    errorCode: '',
    errorMessage: '',
    correlationId: '',
    retried: false,
    done: false
  }
  apiLog.entries = [record, ...apiLog.entries].slice(0, LOG_LIMIT)
  notifyLog()
  return id
}

/** HTTP status ka chhota matlab (modal ke "error" column ke liye). */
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

function logEnd(id, patch) {
  const index = apiLog.entries.findIndex(item => item.id === id)
  if (index < 0) return
  const startedAt = apiLog.entries[index].at
  const ms = patch.ms && patch.ms > 0 ? patch.ms : Math.max(0, Date.now() - startedAt.getTime())
  const next = { ...apiLog.entries[index], ...patch, ms, done: true }
  apiLog.entries = [...apiLog.entries.slice(0, index), next, ...apiLog.entries.slice(index + 1)]
  notifyLog()
}

/** Modal ke liye read-only view — UI isi ko subscribe karta hai. */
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

/** Path → contract endpoint hai ya nahi (payload contract txt §17/§18 mein hai). */
const CONTRACT_PATHS = /^\/(Patient\/(MergePatients|BulkNotify|UpdatePatientTags|AcknowledgeLabResult|PdmpCheck|ImportPbmHistory|SubmitEpa|AiDraftReply|ExportFhir|ExportCcda|ImportFhir|GenerateMrn|SignControlledMedication)|Scheduler\/BulkAppointments)$/

/* Query string builder — sirf primitives (string / number / boolean).
   Khali/undefined/null values chhuptay hain, taake request saaf rahe. */
function buildQueryString(query) {
  if (!query || typeof query !== 'object') return ''
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'boolean') params.set(key, value ? 'true' : 'false')
    else if (typeof value === 'number' && Number.isFinite(value)) params.set(key, String(value))
    else if (typeof value === 'string') params.set(key, value)
    else continue
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

async function request(path, { method = 'POST', body, query, signal, context = 'Patient', retryOnForbidden = true, replayAfterRefresh = true, allowSuccessText = false, noContentAsEmptyList = false } = {}) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[?#\s]/.test(path)) {
    throw configurationError(context)
  }
  /* Handoff: GET routes (documents / appointments) query params lete hain —
     path mein `?` allowed nahi tha, is liye pehle client-side filter karte thay. */
  const queryString = buildQueryString(query)

  /* Diagnostics — har request ka time/status/error record hota hai (modal ke liye). */
  const logId = logStart({ method, path, context, body, contract: CONTRACT_PATHS.test(path) })
  let httpStatus = null

  const base = getApiBase()
  const hasBody = method !== 'GET'
  /* Multipart (card image upload) — JSON body ke sath kabhi mix nahi hota. */
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData

  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = csrf =>
    fetch(`${base}${path}${queryString}`, {
      method,
      mode: 'cors',
      headers: buildHeaders(csrf, hasBody, isFormData),
      ...(hasBody ? { body: isFormData ? body : JSON.stringify(body ?? {}) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })

  let csrf = await resolveCsrf()

  let response
  try {

    let attempted = false
    const notReplayed = Object.assign(new Error('Your session was refreshed. Please save the insurance again.'), {
      name: 'PatientWriteNotReplayedError', status: 0, writeNotRetried: true
    })
    response = await withRefreshRetry(() => {
      if (attempted && !replayAfterRefresh) throw notReplayed
      attempted = true
      return send(csrf)
    }, { signal })
    httpStatus = response?.status ?? null

    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try {
        runtime.invalidateCsrf?.()
      } catch {

      }
      if (retryOnForbidden) {
        const retryToken = await resolveCsrf()
        if (retryToken) {
          csrf = retryToken
          response = await send(csrf)
        }
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      /* Abort = user ne navigate kiya / component unmount — ye error nahi, "cancelled". */
      logEnd(logId, { status: 0, ok: null, cancelled: true, errorCode: 'cancelled', errorMessage: 'Request cancelled (component unmounted or superseded).' })
      throw error
    }
    if (error?.status === 401 || error?.writeNotRetried) {
      logEnd(logId, { status: error.status ?? 0, ok: false, errorCode: 'session', errorMessage: error.message || 'Session problem.' })
      throw error
    }
    const wrapped = new PatientApiError(504, '', context)
    wrapped.cause = error
    logEnd(logId, { status: 504, ok: false, errorCode: 'network', errorMessage: String(error?.message || 'Network error').slice(0, 200) })
    throw wrapped
  }

  if (!response.ok && response.status === 401) {

    const error = new PatientApiError(401, correlationFrom(response), context)
    logEnd(logId, { status: 401, ok: false, errorCode: 'unauthorized', errorMessage: 'Session expired or unauthorized.', correlationId: correlationFrom(response) || '' })
    reportSessionExpired()
    try {
      runtime.onUnauthorized?.(error)
    } catch {

    }
    throw error
  }

  if (!response.ok) {
    const rawText = await response.clone().text().catch(() => '')
    logEnd(logId, {
      status: response.status,
      ok: false,
      errorCode: statusHint(response.status),
      errorMessage: String(rawText || '').slice(0, 300),
      correlationId: correlationFrom(response) || ''
    })
    const error = new PatientApiError(response.status, correlationFrom(response), context)
    /* Handoff §2: errors aksar `{ error: { code, message } }` mein aate hain — UI ko
       asli wajah dikhni chahiye, generic "Some fields are invalid" nahi. */
    const serverMessage = serverErrorMessageFrom(rawText)
    if (serverMessage) {
      error.message = serverMessage
      error.detail = serverMessage
    }
    throw error
  }

  noteNoStore(response)

  logEnd(logId, { status: response.status, ok: true, correlationId: correlationFrom(response) || '' })

  if (response.status === 204) {

    if (noContentAsEmptyList) return []
    return allowSuccessText ? { _insuranceNoContent: true } : null
  }

  if (allowSuccessText) {

    let text
    try {
      text = await response.text()
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      const uncertain = new PatientApiError(502, correlationFrom(response), context)
      uncertain.outcomeUnknown = true
      throw uncertain
    }
    if (!text.trim()) return ''
    try { return JSON.parse(text) } catch { return text }
  }

  try {
    return await response.json()
  } catch {
    return null
  }
}

/* Blob GET — documents download aur insurance card image.
   `request()` JSON expect karta hai; yahan body stream wapas jati hai.
   Wohi auth/CSRF/401 rules, magar response.json() nahi. */
async function requestBlob(path, signal, context = 'File') {
  if (typeof path !== 'string' || !path.startsWith('/') || /[?#\s]/.test(path)) {
    throw configurationError(context)
  }
  const logId = logStart({ method: 'GET', path, context, body: null, contract: false })
  const base = getApiBase()
  await ensureTokenReady(signal, { getToken: readAccessToken })

  let response
  try {
    response = await withRefreshRetry(() => fetch(`${base}${path}`, {
      method: 'GET',
      mode: 'cors',
      headers: buildHeaders('', false),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    }), { signal })
  } catch (error) {
    if (error?.name === 'AbortError') {
      logEnd(logId, { status: 0, ok: null, cancelled: true, errorCode: 'cancelled', errorMessage: 'Request cancelled.' })
      throw error
    }
    const wrapped = new PatientApiError(504, '', context)
    wrapped.cause = error
    logEnd(logId, { status: 504, ok: false, errorCode: 'network', errorMessage: 'Network error.' })
    throw wrapped
  }

  if (!response.ok) {
    const status = response.status
    logEnd(logId, { status, ok: false, errorCode: statusHint(status), errorMessage: '', correlationId: correlationFrom(response) || '' })
    if (status === 401) {
      reportSessionExpired()
      throw new PatientApiError(401, correlationFrom(response), context)
    }
    throw new PatientApiError(status, correlationFrom(response), context)
  }

  noteNoStore(response)
  logEnd(logId, { status: response.status, ok: true, correlationId: correlationFrom(response) || '' })
  return response.blob()
}

export async function searchPatients(criteria = {}, signal) {
  const { id = 0, firstName = '', lastName = '', dateOfBirth = '', providerId = 0, status = 'all' } = criteria

  if (!['all', 'active', 'inactive'].includes(status)) throw configurationError('Search')

  const payload = {
    id: toIdOrZero(id),
    firstName: String(firstName || '').trim().slice(0, 60),
    lastName: String(lastName || '').trim().slice(0, 60),
    dOB: dateOfBirth ? `${dateOfBirth}T00:00:00.000Z` : null,
    providerId: toIdOrZero(providerId)
  }

  const body = {
    ...payload,
    phoneNumber: String(criteria.phoneNumber || '').trim(),
    status: status === 'all' ? null : status,
    allPatients: status === 'all' ? false : false,
    inActive: status === 'inactive',
    pageNumber: Number(criteria.pageNumber || criteria.page || 1),
    pageSize: Number(criteria.pageSize || 10),
    ...(Array.isArray(criteria.filters) && criteria.filters.length > 0
      ? { filters: criteria.filters }
      : {}),
  }
  const response = await request(ENDPOINTS.search, { body, signal, context: 'Search' })

  const needleFirst = firstName.trim().toLowerCase()
  const needleLast = lastName.trim().toLowerCase()

  return normalizeSearchResults(response).filter(row => {
    if (payload.id && row.id !== payload.id) return false
    if (needleFirst && !row.patientFirstName.toLowerCase().includes(needleFirst)) return false
    if (needleLast && !row.patientLastName.toLowerCase().includes(needleLast)) return false
    if (dateOfBirth && row.dateOfBirth !== dateOfBirth) return false
    if (status !== 'all' && row.inActive !== (status === 'inactive')) return false
    return true
  })
}

function checkedPatientSearchPage(response, requestedPage, requestedSize) {
  const rawRows = Array.isArray(response?.items) ? response.items : response?.data
  const number = response?.page ?? response?.pageNumber ?? requestedPage
  const size = response?.pageSize ?? requestedSize
  const totalRecords = response?.total ?? response?.totalRecords ?? 0
  const expectedPages = Math.ceil(totalRecords / requestedSize)
  const totalPages = response?.totalPages ?? Math.max(1, expectedPages)
  const validPage = number === requestedPage || (requestedPage > Math.max(1, totalPages) && number === Math.max(1, totalPages))
  const validTotalPages = totalRecords === 0 ? totalPages === 0 || totalPages === 1 : totalPages === expectedPages
  if (
    !Array.isArray(rawRows) ||
    !Number.isSafeInteger(number) || number < 1 || !validPage ||
    !Number.isSafeInteger(size) || size !== requestedSize ||
    !Number.isSafeInteger(totalRecords) || totalRecords < 0 ||
    !Number.isSafeInteger(totalPages) || totalPages < 0 || !validTotalPages ||
    rawRows.length > requestedSize
  ) throw new PatientApiError(502, '', 'Search')
  return { rawRows, totalRecords, totalPages }
}

export async function searchPatientsPage(criteria = {}, signal) {
  const {
    id = 0, firstName = '', lastName = '', dateOfBirth = '', providerId = 0,
    status = 'all', pageNumber = 1, pageSize = 10
  } = criteria

  if (!['all', 'active', 'inactive'].includes(status)) throw configurationError('Search')
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw configurationError('Search')
  }
  if (!Number.isSafeInteger((pageNumber - 1) * pageSize)) throw configurationError('Search')

  const payload = {
    id: toIdOrZero(id),
    firstName: String(firstName || '').trim().slice(0, 60),
    lastName: String(lastName || '').trim().slice(0, 60),
    dOB: dateOfBirth ? `${dateOfBirth}T00:00:00.000Z` : null,
    providerId: toIdOrZero(providerId),
    phoneNumber: String(criteria.phoneNumber || '').trim(),
    status: status === 'all' ? null : status,
    allPatients: false,
    inActive: status === 'inactive',
    pageNumber,
    pageSize,
    ...(Array.isArray(criteria.filters) && criteria.filters.length > 0
      ? { filters: criteria.filters }
      : {}),
  }
  const body = payload
  const response = await request(ENDPOINTS.search, { body, signal, context: 'Search' })
  const result = checkedPatientSearchPage(response, pageNumber, pageSize)
  const { rawRows, totalRecords, totalPages } = result

  const needleFirst = String(firstName || '').trim().toLowerCase()
  const needleLast = String(lastName || '').trim().toLowerCase()
  const rows = normalizeSearchResults(rawRows).filter(row => {
    if (payload.id && row.id !== payload.id) return false
    if (needleFirst && !row.patientFirstName.toLowerCase().includes(needleFirst)) return false
    if (needleLast && !row.patientLastName.toLowerCase().includes(needleLast)) return false
    if (dateOfBirth && row.dateOfBirth !== dateOfBirth) return false
    if (status !== 'all' && row.inActive !== (status === 'inactive')) return false
    return true
  })
  return { rows, pageNumber, pageSize, totalRecords, totalPages }
}

/* A date the authorization endpoints accept: full ISO timestamp, or null.
   `YYYY-MM-DD` is accepted as input and widened to midnight UTC; an unparseable
   value is dropped rather than sent as a string the server will reject. */
const own = (object, key) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, key)

function isoOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  const text = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T00:00:00.000Z`
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function toIdOrZero(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

export async function deletePatientById(id, { expectedVersion = '', reason = '' } = {}, signal) {
  /* Swagger mein POST /Patient/DeletePatientById nahi hai — soft delete:
     POST /Patient/UpdatePatientRegistration { changes: { status: 'inactive' } }
     Handoff §3: `changes.inActive` **bhejna mana** hai; status hi use hota hai.
     (hard delete chahiye to backend endpoint — patients-api-missing-endpoints.txt §2) */
  const patientId = toIdOrZero(id)
  if (patientId <= 0) throw configurationError('Patient')
  return updatePatientRegistration(
    {
      patientId,
      expectedVersion,
      idempotencyKey: newIdempotencyKey(),
      changes: { status: 'inactive' },
      ...(reason ? { reason } : {})
    },
    signal
  )
}


export async function getPatientById(id, signal) {
  const patientId = toIdOrZero(id)
  if (patientId <= 0) throw configurationError('Patient')

  const raw = await request('/Patient/getPatientById', {
    method: 'POST',
    body: { id: patientId },
    signal
  })
  const unwrapped = raw && typeof raw === 'object' ? (raw.patient ?? raw.data ?? raw) : raw
  return { raw: unwrapped, normalized: normalizePatientDetail(unwrapped) }
}

/* ── Patient Summary (Summary tab) ───────────────────────────────────────────
   POST /Patient/GetPatientSummary — swagger: PatientIdRequest { id: int32 }.
   Body sirf `id` (koi fallback/junk nahi). Response ka shape server decide karta
   hai, is liye seedha wohi return hota hai — koi field invent nahi hoti; UI
   jo mile wohi dikhata hai, na mile to "—". */
export async function getPatientSummary(id, signal) {
  const patientId = toIdOrZero(id)
  if (patientId <= 0) throw configurationError('Patient')

  const raw = await request('/Patient/GetPatientSummary', {
    method: 'POST',
    body: { id: patientId },
    signal
  })
  const unwrapped = raw && typeof raw === 'object' ? (raw.summary ?? raw.data ?? raw) : raw
  return { raw: unwrapped }
}

/* Khaali coordinate = 0 jata hai form se — 0 ko "nahi diya" maante hain, warna
   har save mein addressLatitude: 0 chala jata (Round 54: koi fallback nahi). */
const hasCoordinate = value => {
  const text = String(value ?? '').trim()
  if (!text) return false
  const number = Number(text)
  return Number.isFinite(number) && number !== 0
}

/* Assigned To — Contract §3/§4: payload mein **integer array** jata hai
   (`assignedUserIds: [15, 16]`), rows (`{ userId }`) nahi. Sirf >0 ids, duplicate
   hata kar. Khaali list ka matlab: kuch assign nahi (create par key hi nahi jati,
   update par `[]` = clear). */
function assignmentIds(value) {
  const ids = Array.isArray(value) ? value : []
  return [...new Set(ids.map(item => toIdOrZero(item?.userId ?? item)).filter(id => id > 0))]
}

export async function savePatient(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw configurationError('Patient')
  }

  const idemKey =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `pat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  /* Round 54: khaali/`undefined` value = key payload mein nahi (koi fallback nahi). */
  const text = value => String(value ?? '').trim()

  const dobRaw = payload.dOB || payload.dateOfBirth || ''
  const dob = dobRaw ? String(dobRaw).slice(0, 10) : undefined
  const phoneNum = String(payload.patientPhoneNumber || '').replace(/\D/g, '')
  /* `type` sirf tab jab form ne diya ho — pehle har phone "mobile" ban jata tha. */
  const phones = phoneNum
    ? [{ ...(payload.patientPhoneTypeTouched === true && text(payload.patientPhoneType) ? { type: String(payload.patientPhoneType).toLowerCase() } : {}), number: phoneNum, isPrimary: true }]
    : []

  /* Round 54 (aap ki hidayat): **koi fallback nahi** — jis field ki value hai
     wohi jati hai, warna key payload mein aati hi nahi. Pehle `|| ''` / `|| null`
     se khaali strings aur nulls bhi request mein chale jate the (aur `providerId`,
     `insuranceId` par `null` ja raha tha). */
  const patientFields = {
    legalFirstName: text(payload.patientFirstName),
    ...(text(payload.middleInitial || payload.patientMiddleInitial) ? { legalMiddleName: text(payload.middleInitial || payload.patientMiddleInitial) } : {}),
    legalLastName: text(payload.patientLastName),
    ...(text(payload.preferredName) ? { preferredName: text(payload.preferredName) } : {}),
    ...(text(payload.sexAtBirth) ? { sexAtBirth: text(payload.sexAtBirth) } : {}),
    ...(text(payload.genderIdentity) ? { genderIdentity: text(payload.genderIdentity) } : {}),
    ...(text(payload.pronouns) ? { pronouns: text(payload.pronouns) } : {}),
    ...(dob ? { dateOfBirth: dob } : {}),
    ...(text(payload.race) ? { race: text(payload.race) } : {}),
    ...(text(payload.ethnicity) ? { ethnicity: text(payload.ethnicity) } : {}),
    ...(text(payload.preferredLanguage) ? { preferredLanguage: text(payload.preferredLanguage) } : {}),
    /* Interpreter = haan/na haan — sirf tab jab user ne khud chuna ho
       (`interpreterNeededTouched`); form ka default 'No' apne aap payload mein
       nahi jata (koi fallback nahi). */
    ...(payload.interpreterNeededTouched === true
      ? { interpreterNeeded: String(payload.interpreterNeeded).toLowerCase() === 'true' || payload.interpreterNeeded === true }
      : {}),
    ...(text(payload.patientEmail || payload.email) ? { email: text(payload.patientEmail || payload.email) } : {}),
    /* Round 52: status form ke patientStatus se (deceased bhi), warna inActive */
    status: ['inactive', 'deceased'].includes(String(payload.patientStatus || '').toLowerCase())
      ? String(payload.patientStatus).toLowerCase()
      : (payload.inActive ? 'inactive' : 'active'),
    ...(Number(payload.providerId) > 0 ? { providerId: Number(payload.providerId) } : {}),
    ...(Number(payload.insuranceId) > 0 ? { insuranceId: Number(payload.insuranceId) } : {}),
    /* User ki hidayat: patient form ke jo fields badalte hain, wo create payload
       mein lazmi jayein (backend named ho ya na ho — us ka kaam hai set karna). */
    ...(payload.referringProviderId ? { referringProviderId: Number(payload.referringProviderId) } : {}),
    ...(payload.planName ? { planName: String(payload.planName) } : {}),
    /* phones sirf tab jab number ho (khaali [] bhejna = "clear" — create par bekaar) */
    ...(phones.length ? { phones } : {}),
    ...(payload.ssn || payload.socialSecurity ? { ssn: payload.ssn || payload.socialSecurity } : {}),
    ...(payload.maritalStatus ? { maritalStatus: payload.maritalStatus } : {}),
    ...(payload.sexualOrientation ? { sexualOrientation: payload.sexualOrientation } : {}),
    ...(payload.family ? { family: payload.family } : {}),
    /* Round 52 — demographics ke BAQI fields bhi payload mein: jo field form mein
       bhara gaya hai wohi jata hai (khaali/na-diya hua skip). */
    ...(payload.sdohHousing ? { sdohHousing: payload.sdohHousing } : {}),
    ...(payload.sdohFood ? { sdohFood: payload.sdohFood } : {}),
    ...(payload.sdohTransport ? { sdohTransport: payload.sdohTransport } : {}),
    ...(payload.sdohFinancial ? { sdohFinancial: payload.sdohFinancial } : {}),
    ...(payload.preferredContactMethod ? { preferredContactMethod: payload.preferredContactMethod } : {}),
    ...(payload.consentSms !== null && payload.consentSms !== undefined ? { consentSms: payload.consentSms } : {}),
    ...(payload.consentEmail !== null && payload.consentEmail !== undefined ? { consentEmail: payload.consentEmail } : {}),
    ...(payload.consentVoice !== null && payload.consentVoice !== undefined ? { consentVoice: payload.consentVoice } : {}),
    ...(payload.pcpName ? { pcpName: payload.pcpName } : {}),
    /* Round 52: care team / FHIR text fields — jo bhara gaya ho wohi jata hai */
    ...(String(payload.specialists || '').trim() ? { specialists: String(payload.specialists).trim().slice(0, 200) } : {}),
    ...(String(payload.caregivers || '').trim() ? { caregivers: String(payload.caregivers).trim().slice(0, 200) } : {}),

    ...(payload.privacyRestriction ? { privacyRestriction: payload.privacyRestriction } : {}),
    ...(payload.advanceDirectiveStatus ? { advanceDirectiveStatus: payload.advanceDirectiveStatus } : {}),
    ...(payload.preferredPharmacy || payload.preferredPharmacyExternalId || payload.preferredPharmacyPhone ? {
      preferredPharmacy: typeof payload.preferredPharmacy === 'object'
        ? payload.preferredPharmacy
        : {
            name: String(payload.preferredPharmacy || ''),
            externalId: String(payload.preferredPharmacyExternalId || ''),
            phone: String(payload.preferredPharmacyPhone || '').replace(/\D/g, ''),
          }
    } : {}),
    ...(payload.sexualOrientationOther ? { sexualOrientationOther: payload.sexualOrientationOther } : {}),
    ...(payload.sexAtBirth ? { sexAtBirth: payload.sexAtBirth } : {}),
    ...(payload.ethnicity ? { ethnicity: payload.ethnicity } : {}),
    ...(payload.race ? { race: payload.race } : {}),
    ...(payload.preferredLanguage ? { preferredLanguage: payload.preferredLanguage } : {}),
    ...(payload.pronouns ? { pronouns: payload.pronouns } : {}),
    /* Form default 'America/New_York' — sirf tab jab user ne badla ho. */
    ...(payload.patientTimezoneTouched === true && text(payload.patientTimezone) ? { patientTimezone: text(payload.patientTimezone) } : {}),
    /* Round 52: address extras — form mein hain to payload mein bhi jayen */
    ...(payload.patientAddressTypeTouched === true && text(payload.patientAddressType) ? { addressType: text(payload.patientAddressType) } : {}),
    /* lat/long sirf tab jab waqai value ho — khaali 0 nahi (koi fallback nahi). */
    ...(hasCoordinate(payload.patientAddressLatitude) ? { addressLatitude: Number(payload.patientAddressLatitude) } : {}),
    ...(hasCoordinate(payload.patientAddressLongitude) ? { addressLongitude: Number(payload.patientAddressLongitude) } : {}),
    /* Emergency contact — sirf wohi bhejte hain jo form mein hai (fallback naam /
       relationship nahi). */
    ...(text(payload.emergencyContactNumber) ? {
      emergencyContacts: [{
        ...(text(payload.guardianName) ? { name: text(payload.guardianName) } : {}),
        ...(text(payload.guardianRelationship) ? { relationship: text(payload.guardianRelationship) } : {}),
        phone: String(payload.emergencyContactNumber).replace(/\D/g, '')
      }]
    } : {}),
    /* Handoff §3: guardian entry = { name, relationship, phone }; andar `patientId`
       bhejna mana hai (association outer record se banta hai). Legacy linked
       guardian ka `patientId` bhi strip ho jata hai. */
    /* Guardian — "Guardian" naam ka fallback hata diya (Round 54): entry tabhi
       jab kuch diya ho, aur andar sirf bhari hui keys. */
    ...(text(payload.guardianName) || text(payload.guardianRelationship) || text(payload.guardianPhone) ? {
      guardians: [{
        ...(text(payload.guardianName) ? { name: text(payload.guardianName) } : {}),
        ...(text(payload.guardianRelationship) ? { relationship: text(payload.guardianRelationship) } : {}),
        ...(String(payload.guardianPhone || '').replace(/\D/g, '') ? { phone: String(payload.guardianPhone).replace(/\D/g, '') } : {})
      }]
    } : {}),
    /* address — sirf bhari hui children, aur object bhi tabhi jab kuch ho
       (Round 54: pehle khaali address `{}` chala jata tha, lat/long par 0). */
    ...(() => {
      const address = {
        ...(text(payload.patientAddressLine1 || payload.addressLine1) ? { line1: text(payload.patientAddressLine1 || payload.addressLine1) } : {}),
        ...(text(payload.patientAddressLine2 || payload.addressLine2) ? { line2: text(payload.patientAddressLine2 || payload.addressLine2) } : {}),
        ...(text(payload.patientCity || payload.city) ? { city: text(payload.patientCity || payload.city) } : {}),
        ...(text(payload.patientState || payload.state) ? { state: text(payload.patientState || payload.state) } : {}),
        ...(text(payload.patientZip || payload.zipCode) ? { postalCode: text(payload.patientZip || payload.zipCode) } : {}),
        ...(payload.countryTouched === true && text(payload.country) ? { country: text(payload.country) } : {}),
        ...(hasCoordinate(payload.patientAddressLatitude) ? { latitude: Number(payload.patientAddressLatitude) } : {}),
        ...(hasCoordinate(payload.patientAddressLongitude) ? { longitude: Number(payload.patientAddressLongitude) } : {}),
      }
      return Object.keys(address).length ? { address } : {}
    })(),
  }

  if (Number(payload.id) > 0) {
    /* Handoff §3: "send only fields the user actually changed." Page whitelisted
       `updateChanges` bhejta hai — wohi jata hai. Khaali object par form ka poora
       seed (legacy junk: sequenceID / uuid / faceEmbedding / assigned / diagnoses /
       validUntil / balance …) bhejna **mana** hai, kyunki server
       `VALIDATION_ERROR: Invalid update fields` deta hai. Kuch na badla ho to
       client ko hi rokna chahiye — yahan kuch nahi bhejte. */
    const updateChanges = payload.updateChanges && typeof payload.updateChanges === 'object' ? payload.updateChanges : null
    if (updateChanges && Object.keys(updateChanges).length === 0) {
      const noop = new PatientApiError(400, '', 'Patient')
      noop.message = 'No changes to save.'
      noop.noChanges = true
      throw noop
    }
    const changes = updateChanges || patientFields
    return request('/Patient/UpdatePatientRegistration', {
      body: {
        patientId: Number(payload.id),
        expectedVersion: payload.version || '',
        idempotencyKey: idemKey,
        changes,
      },
      signal,
      context: 'Patient',
    })
  }

  return request(ENDPOINTS.add, {
    body: {
      idempotencyKey: idemKey,
      /* Round 52: pehle yahan `emergencyContacts: []` aur `guardians: []` hardcoded
         the — form mein bhara guardian / emergency contact create par chup-chaap
         gir jata tha. Ab jo patientFields mein bana hai wohi jata hai.
         Round 54 (aap ki hidayat): khaali arrays / `tags: []` / `flags` bhejna
         band — sirf wohi key jo bhari hui ho (koi fallback nahi). */
      patient: {
        ...patientFields,
        ...(Array.isArray(patientFields.emergencyContacts) && patientFields.emergencyContacts.length
          ? { emergencyContacts: patientFields.emergencyContacts } : {}),
        ...(Array.isArray(patientFields.guardians) && patientFields.guardians.length
          ? { guardians: patientFields.guardians } : {}),
        /* Contract §3: `assignedUserIds` = **integer array** (dropdown ki selected
           user ids). Khaali ho to key hi nahi jati (koi [] nahi). */
        ...(assignmentIds(payload.assignedUserIds).length
          ? { assignedUserIds: assignmentIds(payload.assignedUserIds) } : {}),
      },
    },
    signal,
    context: 'Patient',
  })
}

/* POST /api/Providers/getProviders  { practiceId }
 *
 *  Same endpoint and payload the insurance form has always used — the path just
 *  now says so. Read from ENDPOINTS.providers so there is still one definition. */
export async function getProviders(practiceId = 0, signal) {
  /* `{ practiceId: 0 }` asks the API for no practice and comes back empty, which
     is what the filter dropdown was showing. The signed-in practice is the only
     sensible default, and it is resolved here so no caller can send 0 again. */
  const owner = toIdOrZero(practiceId) || currentPracticeId()
  const raw = await request(ENDPOINTS.providers, {
    body: { practiceId: owner },
    signal,
    context: 'Providers'
  })
  return normalizeProviders(raw)
}

/* Contract §2 — POST /Users/patientAssignmentUsers
   Body: { name, username, pageNumber, pageSize } — sab optional (`{}` = page 1, size 50).
   Response: { items: [{ id, name, username, email }], totalRecords, pageNumber, pageSize }.
   Dropdown ke liye saare pages le aate hain (pageSize max 100, bounded). */
const ASSIGNMENT_PAGE_SIZE = 100
const ASSIGNMENT_MAX_PAGES = 10

export async function getPatientAssignmentUsers({ name = '', username = '' } = {}, signal) {
  const baseBody = {}
  const nameFilter = String(name || '').trim().slice(0, 120)
  const usernameFilter = String(username || '').trim().slice(0, 120)
  if (nameFilter) baseBody.name = nameFilter
  if (usernameFilter) baseBody.username = usernameFilter

  const fetchPage = pageNumber =>
    request('/Users/patientAssignmentUsers', {
      body: { ...baseBody, pageNumber, pageSize: ASSIGNMENT_PAGE_SIZE },
      signal,
      context: 'Users'
    })

  const first = await fetchPage(1)
  const items = Array.isArray(first?.items) ? [...first.items]
    : Array.isArray(first) ? [...first] : []
  const totalRecords = Number(first?.totalRecords) || items.length
  const pages = Math.min(
    Math.max(1, Math.ceil(totalRecords / ASSIGNMENT_PAGE_SIZE)),
    ASSIGNMENT_MAX_PAGES
  )
  if (pages > 1) {
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) => fetchPage(index + 2))
    )
    for (const page of rest) {
      if (Array.isArray(page?.items)) items.push(...page.items)
      else if (Array.isArray(page)) items.push(...page)
    }
  }

  /* Row shape: { id, name, username, email } — jo field na ho wo khaali. */
  const byId = new Map()
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const id = toIdOrZero(raw.id)
    if (!id || byId.has(id)) continue
    byId.set(id, {
      id,
      name: String(raw.name || '').slice(0, 200),
      userName: String(raw.username || '').slice(0, 120),
      email: String(raw.email || '').slice(0, 160)
    })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* POST /Users/getUsers — note author dropdown (Add Note dialog).
   Body: GetUsersRequest { inActive, fullName, practiceName, userName, pageNumber, pageSize }.
   Response: { data: [...], totalRecords, pageNumber, pageSize, totalPages }.
   Pehle ye `normalizeProviders` se guzarta tha jo `fullName` nahi pehchanta (wo
   displayName/providerName/name dekhta hai) — is liye list khaali aati thi. Ab
   user rows ka apna normalizer hai, aur `pageSize` bhi bhejte hain (server ka
   default 10 hai, to 10 se zyada users chhup jate the).
   Sirf id/name/userName/userType rakhte hain — response mein email, contactNo,
   token, password bhi aate hain, wo UI state mein nahi jaate. */
/* Signed-in user ka id — profile se (authStorage), token se nahi. */
function signedInUserId() {
  try {
    const user = authStorage?.getUser?.()
    return toIdOrZero(user?.id ?? user?.userId)
  } catch {
    return 0
  }
}

/* GET /auth/me -> UserResponse { id, fullName, email, userType, userName,
 * defaultPracticeId, roleId, ... }. Session ki asli values yahin se aati hain —
 * `Users/getUsers` aur `UserPractices/getUserPractices` ko user ki zaroorat hoti
 * hai, aur app ke authStorage mein wo hamesha mojood na ho to dono call chup
 * chaap khaali ho jati thin. Yahi wo gap tha. */
export async function getSignedInProfile(signal) {
  const raw = await request(ENDPOINTS.me, { method: 'GET', signal, context: 'Session' })
  const row = Array.isArray(raw?.data) ? raw.data[0] : (raw?.data ?? raw)
  if (!row || typeof row !== 'object') return null
  const id = toIdOrZero(row.id ?? row.userId)
  if (!id) return null
  /* Sirf woh fields jo UI ko chahiye — email/theme/reset flags state mein nahi. */
  return {
    id,
    fullName: String(row.fullName || '').slice(0, 200),
    userName: String(row.userName || '').slice(0, 120),
    userType: String(row.userType || '').slice(0, 60),
    defaultPracticeId: toIdOrZero(row.defaultPracticeId ?? row.practiceId),
    roleId: toIdOrZero(row.roleId)
  }
}

const USER_PAGE_SIZE = 100
const USER_MAX_PAGES = 20

function normalizeUserRows(rows) {
  const byId = new Map()
  for (const raw of Array.isArray(rows) ? rows : []) {
    if (!raw || typeof raw !== 'object') continue
    const id = Number(raw.id)
    if (!Number.isFinite(id) || id <= 0) continue
    const name = String(
      raw.fullName ||
      raw.displayName ||
      raw.name ||
      [raw.firstName, raw.lastName].filter(Boolean).join(' ') ||
      raw.userName ||
      ''
    ).trim()
    if (byId.has(id)) continue
    /* Assigned To ki list `POST /Users/getUsers` se aati hai (practice NAAM se
       filter — session practice). Yahan sirf wohi fields rakhi jati hain jo row
       waqai deti hai; jo na ho wo khaali rehti hai (koi guess nahi). id hamesha
       USER ki id hoti hai — `UserPractices/getUserPractices` ki row id
       (membership id) yahan istemal NAHI hoti, warna patient par ghalat user
       assign ho jata. */
    byId.set(id, {
      id,
      name: name || `User #${id}`,
      userName: String(raw.userName || ''),
      userType: String(raw.userType || raw.roleName || ''),
      roleName: String(raw.roleName || ''),
      providerName: String(raw.providerName || ''),
      email: String(raw.userEmail || raw.email || '')
    })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* Round 49 (user ki hidayat): Assigned To ki list ka source `POST
   /UserPractices/getUserPractices` ka wohi response hai — us se options banti hain.
   `getUsers` (POST /Users/getUsers) fallback ke tor par rehta hai: sirf tab jab
   practices response mein user ki `userName` na ho. */
export function userOptionsFromPractices(rows) {
  const byId = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = toIdOrZero(row?.id)
    if (!id || byId.has(id)) continue
    byId.set(id, {
      id,
      name: String(row.userName || `User #${id}`).slice(0, 120),
      userName: String(row.userName || ''),
      userType: String(row.roleName || ''),
      roleName: String(row.roleName || ''),
      providerName: String(row.providerName || ''),
      email: String(row.email || '')
    })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function getUsers(signal, { practiceName = '', userId = 0, practiceIds = [], debug = null, practiceRows = null } = {}) {
  try {
    /* `userId` request body ka hissa nahi (swagger: GetUsersRequest) — endpoint
       session se khud le leta hai. Parameter sirf is liye ke hook tab call kare
       jab session user maloom ho (warna 401/empty). */
    /* Round 47: pehle request SIRF tab jati thi jab session practice ka NAAM mil
       jaye. Naam late aata hai / khaali reh jata hai to list kabhi nahi aati thi
       aur dropdown "No user matches" dikhata tha. Ab:
         1) practiceName ke sath
         2) naam na mile to sirf session ke sath (server khud scoped karta hai)
         3) user ke practices se practiceId bhi bhej kar (jo mile)
       Jo body swagger (GetUsersRequest) mein nahi hai wo nahi jata; `practiceId`
       optional hai — server na samjhe to same rows.
       Wohi user kai practices mein ho to EK row (provider name practice ka).
       Response envelope kai shapes mein aa sakta hai (`data` / `items` / array) —
       sab pehle sirf `data` dekhte thay, is liye list khaali lagti thi. */
    /* 1) practices response mein userName hai → wohi se options (koi request nahi) */
    const fromPractices = userOptionsFromPractices(practiceRows)
    if (fromPractices.length) {
      if (debug && typeof debug === 'object') {
        debug.source = '/UserPractices/getUserPractices'
        debug.attempts = []
        debug.rows = fromPractices.length
      }
      return fromPractices
    }
    const filterPracticeName = String(practiceName || '').slice(0, 120)
    const ownerIds = (Array.isArray(practiceIds) ? practiceIds : [])
      .map(value => Number(value))
      .filter(value => Number.isFinite(value) && value > 0)
      .slice(0, 20)
    const baseBody = { inActive: false, fullName: '', userName: '' }
    const bodies = [{ ...baseBody, practiceName: filterPracticeName }]
    const fetchPage = (body, pageNumber) =>
      request(ENDPOINTS.users, {
        /* `practiceId` optional (swagger) — sirf tab jab naam na mila ho, tab bhi
           sirf pehli practice id (user usi ka member hai). */
        body: {
          ...body,
          ...(filterPracticeName ? {} : (ownerIds.length ? { practiceId: ownerIds[0] } : {})),
          pageNumber,
          pageSize: USER_PAGE_SIZE
        },
        signal,
        context: 'Users'
      })
    const listOf = payload => (Array.isArray(payload) ? payload
      : Array.isArray(payload?.data) ? payload.data
        : Array.isArray(payload?.items) ? payload.items
          : Array.isArray(payload?.result) ? payload.result
            : Array.isArray(payload?.users) ? payload.users
              : Array.isArray(payload?.data?.items) ? payload.data.items : [])
    const rows = []
    /* `debug` (agar diya ho) mein har attempt ka nateeja rakhte hain — dropdown ke
       main text se pata chalta hai ke API ne kya kaha (guessing nahi). */
    const attempts = []
    for (const body of bodies) {
      const sent = {
        ...body,
        ...(filterPracticeName ? {} : (ownerIds.length ? { practiceId: ownerIds[0] } : {})),
        pageSize: USER_PAGE_SIZE
      }
      let first = null
      try {
        first = await fetchPage(body, 1)
      } catch (error) {
        attempts.push({ body: sent, error: String(error?.status || error?.message || 'error') })
        throw error
      }
      const page = listOf(first)
      attempts.push({
        body: sent,
        totalRecords: Number(first?.totalRecords) || page.length,
        rows: page.length
      })
      rows.push(...page)
      /* Server pageSize cap kar sakta hai — baqi pages (bounded) bhi le aate hain. */
      const totalPages = Math.min(Number(first?.totalPages) || 1, USER_MAX_PAGES)
      if (totalPages > 1) {
        const rest = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) => fetchPage(body, index + 2))
        )
        for (const page of rest) rows.push(...listOf(page))
      }
    }
    const normalized = normalizeUserRows(rows)
    if (debug && typeof debug === 'object') {
      debug.source = '/Users/getUsers'
      debug.attempts = attempts
      debug.rows = normalized.length
    }
    return normalized
  } catch {
    return []
  }
}

/* POST /Goals/GetWorkspace — patient ke goals (GoalsWorkspaceRequest { patientId }).
   Response: { goals, templates, progress, templateGroups, templateGroupsRevision }.
   Note ke goal picker ke liye: id, title, category, target/unit, baseline, deadline,
   problem, intervention, responsible, tasks, status, rowVersion. Server jo na de,
   woh khaali string rehti hai — koi value invent nahi hoti. */
export async function getGoalsWorkspace(patientId, signal) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Goals')
  const response = await request(ENDPOINTS.goalsWorkspace, {
    body: { patientId: id },
    signal,
    context: 'Goals'
  })

  /* Patient ke apne goals. */
  const rawGoals = Array.isArray(response?.goals) ? response.goals : Array.isArray(response) ? response : []
  const goals = rawGoals
    .filter(goal => goal && typeof goal === 'object' && (goal.id || goal.title))
    .map(goal => ({
      id: String(goal.id || ''),
      title: String(goal.title || ''),
      category: String(goal.category || ''),
      description: String(goal.description || ''),
      measure: String(goal.measure || ''),
      comparator: String(goal.comparator || ''),
      target: String(goal.target ?? ''),
      unit: String(goal.unit || ''),
      baseline: String(goal.baseline ?? ''),
      deadline: String(goal.deadline || '').slice(0, 10),
      problem: String(goal.problem || ''),
      intervention: String(goal.intervention || ''),
      responsible: String(goal.responsible || ''),
      patientTask: String(goal.patientTask || ''),
      caregiverTask: String(goal.caregiverTask || ''),
      status: String(goal.status || ''),
      rowVersion: String(goal.rowVersion || ''),
      fromTemplate: false
    }))

  /* Patient ke koi goal na hon to template groups se pick karte hain:
     templateGroups[] = { id(groupId), title(groupTitle), goals[{ id(statementId), title }] }.
     Tab bhi goal ka poora form milta hai — values khud bharte hain. */
  const groups = Array.isArray(response?.templateGroups) ? response.templateGroups : []
  const templateGoals = []
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue
    const groupId = String(group.id || '')
    /* Round 55: title na ho to khaali — invent nahi karte. */
    const groupTitle = String(group.title || '').trim()
    for (const statement of Array.isArray(group.goals) ? group.goals : []) {
      if (!statement || typeof statement !== 'object') continue
      const statementId = String(statement.id || '')
      const title = String(statement.title || '')
      if (!statementId || !title) continue
      templateGoals.push({
        id: statementId,
        title,
        category: '',
        description: '',
        measure: '',
        comparator: '',
        target: '',
        unit: '',
        baseline: '',
        deadline: '',
        problem: '',
        intervention: '',
        responsible: '',
        patientTask: '',
        caregiverTask: '',
        status: 'planned',
        rowVersion: '',
        groupId,
        groupTitle,
        fromTemplate: true
      })
    }
  }

  return { goals, templateGoals }
}

/* GET /Diagnosis/GetDiagnosisbypatientId?patientId={id} — patient ke ICD-10 diagnoses.
   Asli response (verified):
     [{ id: 0, code: 'E11.9', description: null, shortDescription: null,
        name: 'Type 2 diabetes mellitus', inActive: false, patientId: null, … }]
   Is liye dhyan do:
     - **naam `name` mein hota hai**, `description` null rehti hai
     - `id` 0 aa sakta hai → identity code hoti hai (0 ko key nahi banate)
     - `inActive: true` ko dropdown se hata dete hain (naye note mein lagana galat
       hoga); jo pehle se note mein lagi hai woh tag ke tor par dikhti rehti hai.
   Array seedha / `items` / `data` / `diagnoses` — sab chalta hai. */
export async function getPatientDiagnoses(patientId, signal) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Diagnoses')
  const response = await request(ENDPOINTS.patientDiagnoses, {
    method: 'GET',
    query: { patientId: id },
    signal,
    context: 'Diagnoses'
  })
  const rows = Array.isArray(response)
    ? response
    : response?.items || response?.data || response?.diagnoses || []
  return (Array.isArray(rows) ? rows : [])
    .filter(row => row && typeof row === 'object')
    .map(row => {
      const code = String(
        row.code || row.icd10Code || row.icdCode || row.diagnosisCode || row.icd10 || row.Code || ''
      ).trim()
      /* Naam: `name` pehle (verified), phir description / shortDescription. */
      const description = String(
        row.name || row.description || row.shortDescription || row.icd10Description || row.title || row.Description || ''
      ).trim()
      const numericId = Number(row.id ?? row.diagnosisId ?? row.patientDiagnosisId)
      return {
        /* id 0 / missing ho to code hi identity hai (0 key kabhi nahi). */
        id: numericId > 0 ? String(numericId) : code,
        code,
        description,
        shortDescription: String(row.shortDescription || '').trim(),
        /* "E11.9 — Type 2 diabetes mellitus" — tag/pill ke liye ek line. */
        /* Round 55: code/description na hon to khaali label (pehle "Diagnosis" chipakta tha). */
        label: [code, description].filter(Boolean).join(' — '),
        inActive: row.inActive === true,
        status: String(row.status || row.clinicalStatus || ''),
        diagnosedOn: String(row.diagnosedOn || row.diagnosedDate || row.onsetDate || '').slice(0, 10)
      }
    })
    .filter(diagnosis => diagnosis.code || diagnosis.description)
}

export async function getInsurancePlans(signal) {
  /* POST, like every other list endpoint here: the filters travel in the body
     instead of the query string. `inActive: false` is deliberate — the plan
     dropdown in the patient's Insurance tab must only ever offer active plans
     that can be attached to a patient. */
  const raw = await request(PATIENT_INSURANCE_ENDPOINTS.plans, {
    body: { planName: '', payerName: '', inActive: false },
    signal,
    context: 'Insurance plans'
  })
  return normalizeInsurancePlans(raw)
}

export async function getPatientInsuranceByType(patientId, type, signal) {
  const owner = toIdOrZero(patientId)
  const coverageType = String(type ?? '').trim()
  if (!owner || !['Primary', 'Secondary', 'Other'].includes(coverageType)) throw configurationError('Patient insurance')
  const raw = await request(PATIENT_INSURANCE_ENDPOINTS.byPatientAndType, {
    body: { patientId: owner, type: coverageType.toLowerCase() }, signal, context: 'Patient insurance', noContentAsEmptyList: true
  })
  return normalizePatientInsuranceByType(raw, owner, coverageType)
}

/* POST /UserPractices/getUserPractices  { userId }  ->  [ { practiceId, practiceName, ... } ]
   Assigned To aur referring providers practice scoped hain, magar JWT claim aur
   profile ka defaultPracticeId kabhi khaali ho sakta hai. Tab ye list fallback hai:
   pehla active practice le lete hain, warna request 0 par jati hai aur server khaali
   list deta hai (dropdown khali reh jata hai). */
export async function getUserPractices(signal, userIdOverride = 0) {
  /* Pehle profile (authStorage), warna /auth/me se — guess nahi, sirf session. */
  const userId = toIdOrZero(userIdOverride) || signedInUserId()
  if (!userId) return []
  try {
    const raw = await request('/UserPractices/getUserPractices', {
      body: { userId }, signal, context: 'User practices', noContentAsEmptyList: true
    })
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.data) ? raw.data : [])
    return list
      .filter(row => row && typeof row === 'object')
      .map(row => ({
        practiceId: toIdOrZero(row.practiceId),
        practiceName: String(row.practiceName || '').slice(0, 120),
        roleId: toIdOrZero(row.roleId),
        /* Round 49 — wohi row jo API deti hai: user ki id, userName, roleName,
           providerName, email, providerId. Jo field na ho wo khaali rehti hai. */
        id: toIdOrZero(row.id),
        userName: String(row.userName || '').slice(0, 120),
        roleName: String(row.roleName || '').slice(0, 80),
        providerId: toIdOrZero(row.providerId),
        providerName: String(row.providerName || '').slice(0, 160),
        email: String(row.userEmail || row.email || '').slice(0, 160)
      }))
      .filter(row => row.practiceId > 0)
  } catch {
    return []
  }
}

/* POST /Providers/getReferringProvidersList
 *  Body: GetReferringProvidersListRequest { practiceId, firstName, lastName,
 *  licenseType, status, pageNumber, pageSize, id, npi }.
 *  Sirf id + naam rakhte hain (response mein NPI, tax id, ssn, addresses bhi aate
 *  hain — UI ko un ki zaroorat nahi, state mein nahi jate). */
export async function getReferringProviders(practiceId = 0, { name = '', npi = '' } = {}, signal) {
  /* Contract §1 — POST /Providers/getReferringProviderList
     body: { name, npi } (dono optional; filter na ho to `{}`).
     **Practice ID UI se nahi jata** — server session/current practice se khud scoped
     karta hai. Response seedha array: [{ id, practiceId, name, npi, isReferringProvider }].
     (Pehla `practiceId` argument sirf purane callers ke liye hai — bheja nahi jata.) */
  const body = {}
  const nameFilter = String(name || '').trim().slice(0, 120)
  const npiFilter = String(npi || '').trim().slice(0, 20)
  if (nameFilter) body.name = nameFilter
  if (npiFilter) body.npi = npiFilter

  const raw = await request('/Providers/getReferringProviderList', {
    body,
    signal,
    context: 'Referring providers'
  })
  const list = Array.isArray(raw) ? raw
    : Array.isArray(raw?.data) ? raw.data
      : Array.isArray(raw?.items) ? raw.items : []
  const byId = new Map()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const id = toIdOrZero(item.id)
    if (!id || byId.has(id)) continue
    const name = String(item.name || '').trim()
    byId.set(id, {
      id,
      name: name.slice(0, 200),
      npi: String(item.npi || '').slice(0, 20),
      practiceId: toIdOrZero(item.practiceId),
      isReferringProvider: item.isReferringProvider === true
    })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* GET /PatientInsurance/getPatientInsuranceList — practice ki saari patient
   insurance rows ek call mein (koi body/param swagger mein nahi). Patient ke
   teen tabs (Primary/Secondary/Other) ke liye ab teen calls ki zaroorat nahi:
   client side par patientId se filter hota hai. */
export async function getPatientInsuranceList(signal) {
  const raw = await request('/PatientInsurance/getPatientInsuranceList', {
    method: 'GET', signal, context: 'Patient insurance', noContentAsEmptyList: true
  })
  const list = Array.isArray(raw) ? raw
    : Array.isArray(raw?.items) ? raw.items
      : Array.isArray(raw?.data) ? raw.data
        : Array.isArray(raw?.result) ? raw.result : []
  return list.filter(item => item && typeof item === 'object')
}

export async function savePatientInsurance(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !toIdOrZero(payload.patientId)) {
    throw configurationError('Patient insurance')
  }

  const coverageType = String(payload.type ?? '').trim().toLowerCase()
  if (!['primary', 'secondary', 'other'].includes(coverageType)) throw configurationError('Patient insurance')
  /* Round 56 — card images ka contract (aap ka faisla):
       · image upload hui ho to base64 payload mein `insurancecardfront` /
         `insurancecardback` ke saath jaye
       · image na ho to ye field **payload mein aaye hi na** (khaali '' / null
         bhejna server par purani image clear kar sakta hai — is liye nahi bhejte)
     Base64 ko yahan bhi normalize karte hain, taake caller data-URL bhej de to bhi
     saaf base64 jaye. */
  const body = { ...payload, type: coverageType }
  for (const key of INSURANCE_CARD_IMAGE_KEYS) {
    const base64 = normalizeCardImageBase64(payload?.[key])
    if (base64) body[key] = base64
    else delete body[key]
  }
  const result = await request(PATIENT_INSURANCE_ENDPOINTS.add, {
    body, signal, context: 'Patient insurance',
    replayAfterRefresh: false, retryOnForbidden: false, allowSuccessText: true
  })

  const objects = [result, result?.data, result?.result].filter(item => item && typeof item === 'object' && !Array.isArray(item))
  const messageObject = objects.find(item => item.message || item.Message || item.msg)
  const message = typeof result === 'string' ? result : String(messageObject?.message ?? messageObject?.Message ?? messageObject?.msg ?? '')
  if (/already\s+has.*insurance|already\s+exists|duplicate/i.test(message)) throw new PatientApiError(409, '', 'Patient insurance')
  if (result === false || objects.some(item => item.success === false || item.isSuccess === false || item.status === false) ||
      /\b(?:failed|failure|error|unsuccessful|unable|cannot|invalid|not|never)\b|could\s+not/i.test(message)) {
    throw new PatientApiError(422, '', 'Patient insurance')
  }
  const accepted = result === true || result?._insuranceNoContent === true ||
    (typeof result === 'number' && result > 0) ||
    objects.some(item => toIdOrZero(item.id) > 0 || item.success === true || item.isSuccess === true) ||
    (!/^\s*</.test(message) && /\b(?:saved|created|updated|added|success(?:fully)?)\b/i.test(message))
  if (!accepted) {
    const uncertain = new PatientApiError(502, '', 'Patient insurance')
    uncertain.outcomeUnknown = true
    throw uncertain
  }
  return result
}


/* ── Round 34 · task 5 — authorizations have their own endpoint ───────────── */

/* AddUpdatePatientAuthorization's record shape, filled in every time.
   Every documented key is present in the body — a strict binder rejects the whole
   request when one is missing, which looks like "the endpoint doesn't work". */
export function buildAuthorizationPayload(values = {}, patientInsuranceId, extra = {}) {
  const owner = toIdOrZero(patientInsuranceId ?? values?.patientInsuranceId)
  /* Round 55 (koi fallback nahi): khaali keys body mein nahi jati. Pehle `0` / `''`
     / `inactive:false` har request mein bhare jate the — authorization ka record
     is tarah "zero visits / inactive" save ho sakta tha. */
  const body = {}
  for (const key of AUTH_PAYLOAD_FIELDS) {
    if (key === 'id') {
      if (toIdOrZero(values?.id)) body.id = toIdOrZero(values?.id)
      continue
    }
    if (key === 'patientInsuranceId') { body.patientInsuranceId = owner; continue }
    if (AUTH_DATE_FIELDS.includes(key)) {
      const date = isoOrNull(values?.[key])
      if (date) body[key] = date
      continue
    }
    if (key === 'status') {
      /* Sirf tab jab caller ne status/inactive diya ho. */
      if (values?.status !== undefined || values?.inactive !== undefined) {
        body.status = values?.status !== false && values?.inactive !== true
      }
      continue
    }
    if (key === 'inactive') {
      if (values?.inactive === true) body.inactive = true
      continue
    }
    if (['noOfAuthorizations', 'totalVisits', 'remainingVisits', 'code', 'practiceId'].includes(key)) {
      /* `0` = "nahi diya" — authorization ke liye 0 visits bhejna record ko zero
         kar deta hai, is liye sirf positive number jata hai. */
      const number = Number(values?.[key])
      if (has(values?.[key]) && Number.isFinite(number) && number > 0) body[key] = number
      continue
    }
    if (has(values?.[key])) body[key] = values[key]
  }
  if (extra.createdDate && !body.createdDate) body.createdDate = extra.createdDate
  if (extra.updatedDate && !body.updatedDate) body.updatedDate = extra.updatedDate
  return body
}

/** POST /PatientInsurance/AddUpdatePatientAuthorization */
export async function savePatientAuthorization(values, patientInsuranceId, signal) {
  const owner = toIdOrZero(patientInsuranceId ?? values?.patientInsuranceId)
  if (!owner) throw configurationError('Patient authorization')
  const body = buildAuthorizationPayload(values, owner)
  return request(PATIENT_AUTHORIZATION_ENDPOINTS.addUpdate, {
    body, signal, context: 'Patient authorization', replayAfterRefresh: false, retryOnForbidden: false
  })
}

/** POST /PatientInsurance/GetPatientAuthorizationById  { id }
 *
 *  Sends exactly `{ id }` — a positive integer. The id has to come from the loaded
 *  insurance record (an existing authorization), because the endpoint is a read by
 *  primary key, not by patient: it has nothing to look up for a new row, and
 *  `id: 0` is rejected as a configuration error before the request is sent. */
export async function getPatientAuthorizationById(id, signal) {
  const authorizationId = toIdOrZero(id)
  if (!authorizationId) throw configurationError('Patient authorization')
  const raw = await request(PATIENT_AUTHORIZATION_ENDPOINTS.byId, {
    body: { id: authorizationId }, signal, context: 'Patient authorization', noContentAsEmptyList: true
  })
  return raw
}

/** POST /PatientInsurance/GetPatientAuthorizationListByPatientInsuranceId
 *  { patientInsuranceId } → every authorization that belongs to that insurance.
 *
 *  This is where the authorization ids come from: the insurance record's own id is
 *  always known, so no id ever has to be guessed or remembered. */
export async function getPatientAuthorizationsByInsuranceId(patientInsuranceId, signal) {
  const owner = toIdOrZero(patientInsuranceId)
  if (!owner) throw configurationError('Patient authorization')
  const raw = await request(PATIENT_AUTHORIZATION_ENDPOINTS.list, {
    body: { patientInsuranceId: owner },
    signal,
    context: 'Patient authorization',
    noContentAsEmptyList: true,
    replayAfterRefresh: false,
    retryOnForbidden: false
  })
  return raw
}

/** POST /PatientInsurance/DeletePatientAuthorizationById  { id }
 *
 *  Sends exactly `{ id }` — the authorization's own primary key. The row has to
 *  exist on the server, so a row that was never saved cannot be deleted; it is
 *  simply dropped from the editor. */
export async function deletePatientAuthorization(id, signal) {
  const authorizationId = toIdOrZero(id)
  if (!authorizationId) throw configurationError('Patient authorization')
  const raw = await request(PATIENT_AUTHORIZATION_ENDPOINTS.remove, {
    method: 'POST',
    body: { id: authorizationId },
    signal,
    context: 'Patient authorization',
    replayAfterRefresh: false,
    retryOnForbidden: false
  })
  return raw
}

/* ── round 34 · task 6 — eligibility ─────────────────────────────────────── */
/*  The eligibility service is two calls:
 *    GetEligibilitybyId { pId }                  → the patient's eligibility list
 *    getEligibilityAndBenefitsById { patientEligibilityId } → one record + benefits
 *  Both are POST, both return JSON. Nothing here writes to the insurance record.
 */

/** POST /Eligibility/sendRequest  — the payer check. Body is the full RequestEligDto. */
export async function sendEligibilityRequest(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw configurationError('Patient eligibility')
  }
  const raw = await request(ELIGIBILITY_ENDPOINTS.send, {
    body: payload, signal, context: 'Patient eligibility',
    replayAfterRefresh: false, retryOnForbidden: false
  })
  /* The service answers with a control number, an error, or a whole record; hand
     the caller whatever came back and let the panel read the fields it knows. */
  let value = raw
  for (let depth = 0; depth < 3; depth += 1) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) break
    if (own(value, 'controlNumber') || own(value, 'error') || own(value, 'status')) break
    if (own(value, 'data')) value = value.data
    else if (own(value, 'result')) value = value.result
    else break
  }
  return value ?? raw
}

/** POST /Eligibility/GetEligibilitybyId   { pId } → [ records ] */
export async function getPatientEligibility(patientId, signal) {
  const pId = toIdOrZero(patientId)
  if (!pId) throw configurationError('Patient eligibility')
  const raw = await request(ELIGIBILITY_ENDPOINTS.byPatient, {
    body: { pId }, signal, context: 'Patient eligibility', noContentAsEmptyList: true,
    replayAfterRefresh: false, retryOnForbidden: false
  })
  /* unwrap { success, data } / { result } the same way the other reads do */
  let value = raw
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value) || !value || typeof value !== 'object') break
    if (own(value, 'data')) value = value.data
    else if (own(value, 'result')) value = value.result
    else break
  }
  return Array.isArray(value) ? value.filter(row => row && typeof row === 'object') : []
}

/** POST /Eligibility/getEligibilityAndBenefitsById   { patientEligibilityId } */
export async function getEligibilityAndBenefits(patientEligibilityId, signal) {
  const id = toIdOrZero(patientEligibilityId)
  if (!id) throw configurationError('Patient eligibility')
  const raw = await request(ELIGIBILITY_ENDPOINTS.byId, {
    body: { patientEligibilityId: id }, signal, context: 'Patient eligibility',
    replayAfterRefresh: false, retryOnForbidden: false
  })
  let value = raw
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value) && value.length === 1) { value = value[0]; continue }
    if (!value || typeof value !== 'object' || Array.isArray(value)) break
    if (own(value, 'id')) break
    if (own(value, 'data')) value = value.data
    else if (own(value, 'result')) value = value.result
    else break
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

/* ════════════════════════════════════════════════════════════════════════════
   ROUND 8 — yahan pehle `requestJson(...)` aur undefined variable
   (`patientId`, `patient`, ...) thay: wo helpers file mein define hi nahi thay,
   is liye in par click karne se ReferenceError aata tha aur `/api/` bhi
   hardcoded tha. Ab sab kuch module ke apne `request()` se jata hai:
     · base env se aata hai (VITE_API_URL), code usme `/api` nahi likhta
     · idempotencyKey auto
     · jo endpoint swagger mein nahi hai, wo saaf error deta hai (jhoota success nahi)
   ════════════════════════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════════════════════════
   ROUND 55 — koi fallback nahi (professional healthcare module).

   Healthcare payload/doc mein ek bhi invent ki hui value patient safety aur
   audit ka masla hai. Is liye har request body **sirf wohi** keys leti hai jo
   caller ne di hon; khaali / undefined / null value par key jati hi nahi.
   Pehle yahan `channel || 'portal'`, `tone || 'concise'`, `durationMinutes || 30`,
   `sessions || 4`, `purpose || 'clinical'`, `priority || 'routine'` jaise defaults
   silently chale jate the — ab nahi.

   Do cheezein jaan boojh kar baaqi hain:
     · **Idempotency key** — asli value nahi, request ko duplicate hone se bachane
       wali unique id (server isi se retry pehchanta hai). Har request ka apna.
     · **Pagination** (page/pageSize) — transport parameter; record ka data nahi.
   ══════════════════════════════════════════════════════════════════════════════ */
const has = value => value !== undefined && value !== null && String(value).trim() !== ''

/* Body builder: sirf di hui (non-empty) values. `undefined`/`null`/'' → key nahi. */
const only = entries => {
  const body = {}
  for (const [key, value] of Object.entries(entries || {})) {
    if (value === undefined || value === null) continue
    if (typeof value === 'string' && !value.trim()) continue
    body[key] = value
  }
  return body
}

const idem = key => key || newIdempotencyKey()

/* POST /Patient/CheckDuplicates { legalFirstName, legalLastName, dateOfBirth } */
export async function checkDuplicatePatients(payload = {}, signal) {
  return request('/Patient/CheckDuplicates', { method: 'POST', body: payload, signal })
}

/* Merge ka contract neeche BACKEND CONTRACT block mein hai (LIVE flag). */

/* ══════════════════════════════════════════════════════════════════════════
   BACKEND CONTRACT — wo features jinke endpoints swagger mein NAHI hain.
   Ye sab frontend se *live* lage hue hain: button dabate hi asli request jati hai,
   taake backend team Network tab se URL + payload + response le sake.
   Request hamesha `request()` se jati hai → base URL env se, CSRF + Idempotency-Key
   automatically, PII logs mein nahi.
   Contract detail (naam, payload, expected response): patients-api-missing-endpoints.txt §17
   ══════════════════════════════════════════════════════════════════════════════ */


/** Merge. Payload: { sourcePatientId, targetPatientId, sourceVersion, targetVersion,
 *  fieldChoices: { [group]: 'target' } (sirf 5 known groups), idempotencyKey } */
export function normalizeMergePayload(payload = {}) {
  /* Handoff §8: known keys sirf `demographics`, `insurance`, `notes`, `medications`,
     `appointments` — aur allowed value sirf `'target'` (koi bhi `'source'` reject
     hota hai kyunki source-field copying implement nahi). Unknown keys bhejna
     bhi bekar hai, is liye unhein yahin drop kar dete hain. */
  const MERGE_KEYS = ['demographics', 'insurance', 'notes', 'medications', 'appointments']
  const incoming = payload.fieldChoices && typeof payload.fieldChoices === 'object' ? payload.fieldChoices : {}
  const fieldChoices = Object.fromEntries(
    Object.entries(incoming)
      .filter(([key, value]) => MERGE_KEYS.includes(key) && value === 'target')
      .map(([key]) => [key, 'target'])
  )
  return {
    sourcePatientId: toIdOrZero(payload.sourcePatientId),
    targetPatientId: toIdOrZero(payload.targetPatientId),
    sourceVersion: payload.sourceVersion || payload.version || '',
    targetVersion: payload.targetVersion || '',
    fieldChoices,
    idempotencyKey: payload.idempotencyKey || newIdempotencyKey('merge')
  }
}

export async function mergePatients(payload = {}, signal) {
  const body = normalizeMergePayload(payload)
  return request('/Patient/MergePatients', { method: 'POST', body, signal, context: 'Patient merge' })
}

/** Bulk notification. Payload: { patientIds:number[], channel:'email'|'sms'|'portal',
 *  subject, message, templateKey?, idempotencyKey } */
export async function notifyPatients(payload = {}, signal) {
  /* Round 55: channel ka koi default nahi — caller jo de wohi jata hai. */
  const body = only({
    patientIds: (payload.patientIds || []).map(toIdOrZero).filter(Boolean),
    channel: payload.channel,
    subject: payload.subject,
    message: payload.message,
    templateKey: payload.templateKey,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/BulkNotify', { method: 'POST', body, signal, context: 'Patient notification' })
}

/** Tags. Payload: { patientIds:number[], addTags:string[], removeTags:string[],
 *  versions?:{[id]:string}, idempotencyKey } */
export async function updatePatientTags(payload = {}, signal) {
  /* addTags/removeTags/versions khaali ho to key hi nahi jati (server "no change" par
     apna validation nahi chalata). */
  const body = only({
    patientIds: (payload.patientIds || []).map(toIdOrZero).filter(Boolean),
    addTags: Array.isArray(payload.addTags) && payload.addTags.length ? payload.addTags : undefined,
    removeTags: Array.isArray(payload.removeTags) && payload.removeTags.length ? payload.removeTags : undefined,
    versions: payload.versions && Object.keys(payload.versions).length ? payload.versions : undefined,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/UpdatePatientTags', { method: 'POST', body, signal, context: 'Patient tags' })
}

/** Lab acknowledge. Payload: { patientId, labResultId, acknowledged:true, note?, idempotencyKey } */
export async function acknowledgeLabResult(payload = {}, signal) {
  /* `acknowledged` caller ka faisla — default true invent nahi karte (clinical action). */
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    labResultId: payload.labResultId,
    acknowledged: payload.acknowledged,
    note: payload.note,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/AcknowledgeLabResult', { method: 'POST', body, signal, context: 'Lab acknowledge' })
}

/** PDMP. Payload: { patientId, state, fromDate, toDate, purpose } */
export async function checkPdmp(payload = {}, signal) {
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    state: payload.state,
    fromDate: payload.fromDate,
    toDate: payload.toDate,
    purpose: payload.purpose
  })
  return request('/Patient/PdmpCheck', { method: 'POST', body, signal, context: 'PDMP check' })
}

/** PBM history import. Payload: { patientId, pharmacyNcpdpId?, fromDate, toDate, idempotencyKey } */
export async function importPbmHistory(payload = {}, signal) {
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    pharmacyNcpdpId: payload.pharmacyNcpdpId,
    fromDate: payload.fromDate,
    toDate: payload.toDate,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/ImportPbmHistory', { method: 'POST', body, signal, context: 'PBM history' })
}

/** Prior authorization (ePA). Payload: { patientId, medicationId, payerId, diagnosisCodes[], justification } */
export async function submitEpa(payload = {}, signal) {
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    medicationId: payload.medicationId,
    payerId: payload.payerId,
    diagnosisCodes: Array.isArray(payload.diagnosisCodes) && payload.diagnosisCodes.length ? payload.diagnosisCodes : undefined,
    justification: payload.justification,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/SubmitEpa', { method: 'POST', body, signal, context: 'ePA' })
}

/** AI draft reply. Payload: { patientId, threadId, tone, lastMessages[] } */
export async function aiDraftReply(payload = {}, signal) {
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    threadId: payload.threadId,
    tone: payload.tone,
    lastMessages: Array.isArray(payload.lastMessages) && payload.lastMessages.length ? payload.lastMessages.slice(-5) : undefined
  })
  return request('/Patient/AiDraftReply', { method: 'POST', body, signal, context: 'AI draft' })
}

/** FHIR import. Payload: { bundle:object, patientId?:number, idempotencyKey } */
export async function importFhir(payload = {}, signal) {
  const body = only({
    patientId: payload.patientId ? toIdOrZero(payload.patientId) : undefined,
    bundle: payload.bundle,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/ImportFhir', { method: 'POST', body, signal, context: 'FHIR import' })
}

/** Bulk appointment. Payload: { patientIds:number[], appointmentTypeId, startDate, durationMinutes,
 *  providerId?, notes?, idempotencyKey } */
export async function bulkScheduleAppointments(payload = {}, signal) {
  /* durationMinutes: caller na de to 30 invent nahi hota. */
  const body = only({
    patientIds: (payload.patientIds || []).map(toIdOrZero).filter(Boolean),
    appointmentTypeId: payload.appointmentTypeId,
    startDate: payload.startDate,
    durationMinutes: has(payload.durationMinutes) ? Number(payload.durationMinutes) : undefined,
    providerId: payload.providerId,
    notes: payload.notes,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Scheduler/BulkAppointments', { method: 'POST', body, signal, context: 'Bulk appointment' })
}

/** EPCS (controlled substance). Payload: { patientId, medication:{...}, twoFactorCode, idempotencyKey }
 *  NOTE: real EPCS ko hard token / DEA 2FA chahiye — ye sirf payload contract hai. */
export async function signControlledMedication(payload = {}, signal) {
  const body = only({
    patientId: toIdOrZero(payload.patientId),
    medication: payload.medication && Object.keys(payload.medication).length ? payload.medication : undefined,
    twoFactorCode: payload.twoFactorCode,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/Patient/SignControlledMedication', { method: 'POST', body, signal, context: 'EPCS sign' })
}

/** FHIR / C-CDA export. Payload: { patientIds:number[], format:'fhir'|'ccda' } */
export async function exportPatientRecords(payload = {}, signal) {
  const format = payload.format === 'ccda' ? 'ccda' : 'fhir'
  const body = { patientIds: (payload.patientIds || []).map(toIdOrZero).filter(Boolean) }
  return request(`/Patient/Export${format === 'ccda' ? 'Ccda' : 'Fhir'}`, { method: 'POST', body, signal, context: 'Record export' })
}

/* Swagger mein is naam se MRN endpoint nahi (MRN normally addPatient ke response se aata
   hai). UI ka button phir bhi asli request bhejta hai taake backend payload dekh sake. */
export async function generateMrn(payload = {}, signal) {
  return request('/Patient/GenerateMrn', {
    method: 'POST',
    body: only({ practiceId: payload.practiceId, prefix: payload.prefix, idempotencyKey: idem(payload.idempotencyKey) }),
    signal,
    context: 'Generate MRN'
  })
}

/* POST /Patient/UploadPatientImage — base64 JSON (swagger ka PatientImageUploadRequest) */
export async function uploadPatientPhoto(patientId, payload, signal) {
  return uploadPatientImage({ patientId, ...(payload || {}) }, signal)
}

export async function uploadPatientImage(
  { patientId, expectedVersion = '', idempotencyKey, role = 'photo', imageBase64 } = {},
  signal
) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Patient')
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new PatientApiError(400, 'Image data is missing.', 'Patient')
  }
  return request('/Patient/UploadPatientImage', {
    method: 'POST',
    body: { patientId: id, expectedVersion, idempotencyKey: idem(idempotencyKey), role, imageBase64 },
    signal
  })
}

/* GET /Patient/{patientId}/audit-history (singular — swagger ke mutabiq) */
export async function getPatientAuditHistory(patientId, signal) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Patient')
  return request(`/Patient/${id}/audit-history`, { method: 'GET', signal })
}

/* POST /Patient/SearchPatients — criteria UI se aata hai (aap ki file jaisa hi) */
export async function searchPatientsV2(criteria = {}, signal) {
  return searchPatients(criteria, signal)
}

/* Merge Tool ka search — ek hi box se poora naam ya practice number dhoondta hai.
   `searchPatients` sirf firstName/lastName alag alag leta hai (aur "sha" ko first
   name samajhta hai), is liye yahan:
     - ek lafz      → firstName AND lastName dono tarah se poochte hain
     - do lafz      → "First Last" aur "Last First" dono tarah
     - number       → practicePatientNo (rows par local match, page se)
   Natije id par unique kiye jate hain. Har call fail ho to khaali list (UI
   "no matches" dikhata hai, crash nahi). */
export async function searchPatientsForMerge(term, { pageSize = 20 } = {}, signal) {
  const text = String(term || '').trim()
  if (text.length < 2) return []

  const safe = []
  const run = async criteria => {
    try {
      const rows = await searchPatients({ ...criteria, status: 'all', pageNumber: 1, pageSize }, signal)
      if (Array.isArray(rows)) safe.push(...rows)
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      /* ek variant fail ho to doosra chal jaye — poora search na mare. */
    }
  }

  const words = text.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    const [first, ...rest] = words
    const last = rest.join(' ')
    await run({ firstName: first, lastName: last })
    await run({ firstName: last, lastName: first })
  } else {
    await run({ firstName: text })
    await run({ lastName: text })
    /* Practice number (1299) se bhi mil jaye. */
    const digits = text.replace(/[^0-9]/g, '')
    if (digits) {
      try {
        const rows = await searchPatients({ status: 'all', pageNumber: 1, pageSize }, signal)
        safe.push(...(Array.isArray(rows) ? rows : []).filter(row => String(row?.practicePatientNo ?? '').includes(digits)))
      } catch (error) {
        if (error?.name === 'AbortError') throw error
      }
    }
  }

  const seen = new Set()
  return safe.filter(row => {
    const id = String(row?.id ?? '')
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export async function checkPatientDuplicates({ legalFirstName = '', legalLastName = '', dateOfBirth = '' } = {}, signal) {
  return checkDuplicatePatients({ legalFirstName, legalLastName, dateOfBirth }, signal)
}

/* POST /Patient/addPatient — multipart (patient + optional photo / ID images) */
export async function addPatientRegistration(
  { patient, idempotencyKey, photo, identityFront, identityBack } = {},
  signal
) {
  const formData = new FormData()
  formData.append('patient', JSON.stringify(patient ?? {}))
  formData.append('idempotencyKey', idem(idempotencyKey))
  if (photo) formData.append('photo', photo)
  if (identityFront) formData.append('identityFront', identityFront)
  if (identityBack) formData.append('identityBack', identityBack)
  return request('/Patient/addPatient', { method: 'POST', body: formData, signal })
}

/* POST /Patient/UpdatePatientRegistration { patientId, expectedVersion, idempotencyKey, changes } */
export async function updatePatientRegistration(
  { patientId, expectedVersion = '', idempotencyKey, changes = {}, reason } = {},
  signal
) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Patient')
  /* Handoff §3: body = { patientId, expectedVersion, idempotencyKey, changes }.
     `reason` sirf soft-delete ka local note hai — server body mein nahi jata. */
  void reason
  return request('/Patient/UpdatePatientRegistration', {
    method: 'POST',
    body: { patientId: id, expectedVersion, idempotencyKey: idem(idempotencyKey), changes },
    signal
  })
}

/* POST /Patient/BulkUpdate { idempotencyKey, patients: [{ patientId, expectedVersion }], changes } */
export async function bulkUpdatePatients({ idempotencyKey, patients = [], changes = {} } = {}, signal) {
  return request('/Patient/BulkUpdate', {
    method: 'POST',
    body: { idempotencyKey: idem(idempotencyKey), patients, changes },
    signal
  })
}

/* File URL — base env se, `/api` hardcoded nahi */
export function getPatientFileUrl(fileId) {
  const base = getApiBase()
  return `${base}/Patient/Files/${encodeURIComponent(fileId)}`
}

/* ===== Clinical note save (swagger: FormBuilder/SaveDraft + UpdateClinicalNote) =====
   SaveDraft          body = SaveFormRequest { formId(uuid|null), versionId(uuid|null),
                                  expectedRowVersion, idempotencyKey, form }
   UpdateClinicalNote body = UpdateClinicalNoteRequest { responseId(uuid), expectedRevision(int),
                                  answers, formDate, signature, changeReason, idempotencyKey }
   SubmitResponse     body = SubmitFormResponseRequest { formId(uuid), versionId(uuid), patientId, answers, … }

   HANDOFF §7: `formId` / `versionId` nullable **GUID** hain — numeric string ("873627")
   bhejne par server 400 `The JSON value could not be converted … SaveFormRequest`
   deta hai. Is liye yahan strict GUID guard hai: GUID na ho to request **nahi**
   jati, saaf error aata hai. */
const NOTE_FORM_ID = '/FormBuilder/SaveDraft'

export async function saveClinicalNoteDraft(payload = {}, signal) {
  const formId = isGuid(payload.formId) ? String(payload.formId).trim() : null
  const versionId = isGuid(payload.versionId) ? String(payload.versionId).trim() : null
  const form = payload.form && typeof payload.form === 'object' ? payload.form : {}
  const patientId = toIdOrZero(form.patientId)
  if (patientId <= 0) {
    const error = new PatientApiError(400, '', 'Clinical note')
    error.message = 'Save the patient before adding a clinical note.'
    throw error
  }
  if (!formId) {
    /* Naya note kisi form template se linked nahi — backend ko formId chahiye.
       Jhoota draft save dikhane se behtar hai saaf message (handoff §12: no dummy success). */
    const error = new PatientApiError(400, '', 'Clinical note')
    error.message = 'Select a form template first — a draft cannot be saved without a form.'
    error.needsFormTemplate = true
    throw error
  }
  const body = {
    formId,
    versionId,
    ...(has(payload.expectedRowVersion) ? { expectedRowVersion: String(payload.expectedRowVersion) } : {}),
    idempotencyKey: payload.idempotencyKey || newIdempotencyKey(),
    form: { ...form, patientId }
  }
  return request(NOTE_FORM_ID, { method: 'POST', body, signal, context: 'Clinical note' })
}

export async function updateClinicalNote(payload = {}, signal) {
  /* responseId GUID; expectedRevision integer (int32). */
  if (!isGuid(payload.responseId)) {
    const error = new PatientApiError(400, '', 'Clinical note')
    error.message = 'This note has no valid server record — reload it from the server.'
    throw error
  }
  const revision = Number(payload.expectedRevision)
  /* Round 55: koi fallback nahi — revision caller ka, answers khaali ho to key nahi,
     formDate invent nahi, changeReason/ signature tabhi jab diye hon. */
  const body = only({
    responseId: String(payload.responseId).trim(),
    expectedRevision: Number.isSafeInteger(revision) && revision >= 0 ? revision : undefined,
    answers: payload.answers && typeof payload.answers === 'object' && Object.keys(payload.answers).length ? payload.answers : undefined,
    formDate: payload.formDate,
    signature: payload.signature,
    changeReason: payload.changeReason,
    idempotencyKey: idem(payload.idempotencyKey)
  })
  return request('/FormBuilder/UpdateClinicalNote', { method: 'POST', body, signal, context: 'Clinical note' })
}

/* POST /FormBuilder/GetForms — available note forms (template picker ke liye).
   FormListRequest { status, search, tag, page, pageSize }

   Live server: status **case-sensitive** hai — `"Published"` chalta hai,
   `"published"` par list khaali aati hai. Response item ka GUID `publicId`
   ke andar aata hai (formId/id NAHI), aur `version` field "1.0" jaisi string
   hoti hai (GUID nahi) — is liye usay versionId ki tarah nahi bhejte. */
const FORM_PUBLISHED = 'Published'

export async function getClinicalNoteForms({ status = FORM_PUBLISHED, search = '', page = 1, pageSize = 50 } = {}, signal) {
  const response = await request('/FormBuilder/GetForms', {
    method: 'POST',
    body: { status, search, tag: '', page, pageSize },
    signal,
    context: 'Clinical note'
  })
  const items = Array.isArray(response) ? response : response?.items || response?.data || response?.forms || []
  return (items || []).map(item => ({
    /* `publicId` = asli GUID (uuid format) — SaveDraft ka formId yahi hai. */
    id: firstGuid(item?.publicId, item?.formId, item?.id, item?.FormId, item?.Id),
    versionId: firstGuid(item?.versionId, item?.currentVersionId, item?.formVersionId, item?.VersionId),
    /* Round 55: naam na ho to khaali — "Form" jaise invented naam nahi. */
    name: String(item?.name || item?.formName || item?.title || item?.formKey || item?.Name || ''),
    noteType: String(item?.noteType || item?.type || item?.category || ''),
    status: String(item?.status || ''),
    version: String(item?.version || ''),
    updatedAtUtc: String(item?.updatedAtUtc || '')
  })).filter(form => Boolean(form.id))
}

/* POST /FormBuilder/SubmitResponse — note ko form version ke saath submit (GUIDs lazmi). */
export async function submitClinicalNoteResponse(payload = {}, signal) {
  const formId = firstGuid(payload.formId)
  const versionId = firstGuid(payload.versionId)
  if (!formId || !versionId) {
    const error = new PatientApiError(400, '', 'Clinical note')
    error.message = 'A form and its version are required to submit this note.'
    throw error
  }
  return request('/FormBuilder/SubmitResponse', {
    method: 'POST',
    body: only({
      formId,
      versionId,
      patientId: toIdOrZero(payload.patientId),
      answers: payload.answers && typeof payload.answers === 'object' && Object.keys(payload.answers).length ? payload.answers : undefined,
      formDate: payload.formDate,
      noteType: payload.noteType,
      idempotencyKey: idem(payload.idempotencyKey)
    }),
    signal,
    context: 'Clinical note'
  })
}

/* Swagger: GET /FormBuilder/GetClinicalNoteRevisions?responseId=... — path mein query
   allowed nahi (request() '?' reject karta hai), is liye responseId path param ke
   baghair call: server saare revisions deta hai (txt §0C dekhein). */
export async function getClinicalNoteRevisions(_responseId, signal) {
  return request('/FormBuilder/GetClinicalNoteRevisions', { method: 'GET', signal, context: 'Clinical note' })
}


export const patientsApi = {
  searchPatients,
  searchPatientsPage,
  searchPatientsV2,
  searchPatientsForMerge,
  deletePatientById,
  getPatientById,
  getPatientSummary,
  getPatientList,
  getPatientByProviderId,
  getPatientDisplayFields,
  savePatient,
  checkPatientDuplicates,
  bulkUpdatePatients,
  bulkUpdatePatientRegistration,
  getPatientFileUrl,
  getProviders,
  getUsers,
  getSignedInProfile,
  getGoalsWorkspace,
  getPatientDiagnoses,
  getInsurancePlans,
  getUserPractices,
  getPatientInsuranceByType,
  getPatientInsuranceList,
  getReferringProviders,
  getPatientAssignmentUsers,
  getInsuranceCoverage,
  saveInsuranceCoverage,
  uploadInsuranceCardImages,
  getInsuranceCardImage,
  cancelInsuranceCardUpload,
  savePatientInsurance,
  savePatientAuthorization,
  getPatientAuthorizationById,
  getPatientAuthorizationsByInsuranceId,
  deletePatientAuthorization,
  buildAuthorizationPayload,
  getPatientEligibility,
  getEligibilityAndBenefits,
  sendEligibilityRequest,

  /* BACKEND CONTRACT — missing endpoints (LIVE flags upar) */
  mergePatients,
  normalizeMergePayload,
  notifyPatients,
  updatePatientTags,
  acknowledgeLabResult,
  checkPdmp,
  importPbmHistory,
  submitEpa,
  aiDraftReply,
  exportPatientRecords,
  importFhir,
  bulkScheduleAppointments,
  signControlledMedication,

  /* round 8 — tabs (Notes / Documents / Appointments / Messages / Medications / Clinical) */
  getPatientClinicalNotes,
  getClinicalNote,
  /* Naye do functions object mein add nahi thay — hooks `patientsApi.xxx`
     se call karte hain, is liye runtime par "is not a function" aata tha aur
     preview GetForm tak pohanch hi nahi sakta tha. */
  getPatientClinicalNoteDetail,
  getClinicalNoteFormDetail,
  saveClinicalNoteDraft,
  updateClinicalNote,
  getClinicalNoteForms,
  submitClinicalNoteResponse,
  getClinicalNoteRevisions,
  signPatientNote,
  cosignPatientNote,
  pinPatientNote,
  addPatientNoteAddendum,
  getPatientDocuments,
  uploadPatientDocument,
  downloadPatientDocument,
  esignPatientDocument,
  sharePatientDocument,
  deletePatientDocument,
  getDocumentAnnotations,
  saveDocumentAnnotations,
  getPatientAppointments,
  bookPatientAppointment,
  cancelPatientAppointment,
  noShowPatientAppointment,
  copayPatientAppointment,
  getAppointmentTypes,
  createRecurringAppointments,
  addToWaitlist,
  getPatientMessages,
  sendPatientMessage,
  getPatientMedications,
  savePatientMedication,
  discontinuePatientMedication,
  reconcilePatientMedications,
  getPatientAllergies,
  savePatientAllergy,
  getPatientProblems,
  savePatientProblem,
  getPatientVitals,
  savePatientVital,
  getPatientImmunizations,
  savePatientImmunization,
  getPatientTimeline,
  getPatientClaims,
  getPatientConsents,
  savePatientConsents,
  getPatientAuditHistory,
  uploadPatientImage,
  inviteToPortal,
  newIdempotencyKey,

  configure: configurePatientsApi,
  resetSession: resetPatientsApiSession,
  setRequireNoStore,
  getComplianceWarnings,
  endpoints: ENDPOINTS
}

export default patientsApi

/* ---------------- Consolidated Contract Endpoints (2.1 - 2.9 & Portal) ---------------- */
export async function getPatientDisplayFields(signal) {
  return request('/Patient/GetPatientDisplayFields', { method: 'GET', signal, context: 'Loading display fields' })
}

export async function savePatientDisplayFields(selectedFields = [], signal) {
  return request('/Patient/SavePatientDisplayFields', {
    method: 'POST',
    body: { selectedFields },
    signal,
  })
}

/* Swagger: POST /Patient/{patientId}/demographics (GET nahi) */
export async function getPatientDemographics(patientId, payload = {}, signal) {
  return request(`/Patient/${patientId}/demographics`, { method: 'POST', body: payload, signal })
}

export async function savePatientDemographics(patientId, payload, signal) {
  return request(`/Patient/${patientId}/demographics`, { method: 'POST', body: payload, signal })
}

export async function getPatientConsents(patientId, signal) {
  return request(`/Patient/${patientId}/consents`, { method: 'GET', signal })
}

export async function savePatientConsents(patientId, payload, signal) {
  return request(`/Patient/${patientId}/consents`, { method: 'PUT', body: payload, signal })
}

export async function inviteToPortal(patientId, signal) {
  return request(`/Patient/${patientId}/portal/invite`, { method: 'POST', signal })
}

export async function portalLogin(payload, signal) {
  return request('/PatientPortal/login', { method: 'POST', body: payload, signal })
}

export async function portalLogout(signal) {
  return request('/PatientPortal/logout', { method: 'POST', signal })
}

/* ---------------- Documents (2.5) ---------------- */
/* NOTE: query string path me nahi bheji ja sakti (request() '?' reject karta hai).
   Paging/filters backend ke default par — UI apni filtering client par karti hai.
   Backend query support chahta hai to request() ko params option dena hoga
   (dekhein: patients-api-missing-endpoints.txt → query params). */
/* Handoff §5 — DOCUMENT ID **integer** hai (GUID nahi). patientId, document `id`,
   `replaceDocumentId` aur route ka `{documentId}` — sab integer. Writes ka
   `expectedVersion` = document ka **`rowVersion`** (display `version` jaise "v1.0" NAHI). */
const documentPath = (patientId, documentId, suffix = '') => {
  const pid = toIdOrZero(patientId)
  const did = toIdOrZero(documentId)
  if (pid <= 0) throw configurationError('Document')
  if (documentId !== undefined && documentId !== null && did <= 0) throw configurationError('Document')
  return `/Patient/${pid}/documents${did ? `/${did}` : ''}${suffix}`
}

export async function getPatientDocuments(patientId, { category = 'all', includeHistory = false, page = 1, pageSize = 25 } = {}, signal) {
  /* Handoff: GET /Patient/{id}/documents?category&includeHistory&page&pageSize —
     ab ye params server ko jate hain (pehle client-side filter hota tha). */
  return request(documentPath(patientId), {
    method: 'GET',
    query: {
      category: category && category !== 'all' ? String(category) : '',
      includeHistory: Boolean(includeHistory),
      page: Number.isSafeInteger(Number(page)) && Number(page) >= 1 ? Number(page) : 1,
      pageSize: Number.isSafeInteger(Number(pageSize)) && Number(pageSize) >= 1 ? Number(pageSize) : 25
    },
    signal,
    context: 'Documents'
  })
}

export async function uploadPatientDocument(patientId, formData, signal) {
  /* multipart: field name exactly `file`; metadata category/folder/linkedTo/
     expiryDate/replaceDocumentId/expectedVersion/idempotencyKey. */
  return request(documentPath(patientId), { method: 'POST', body: formData, signal, context: 'Documents' })
}

export async function esignPatientDocument(patientId, documentId, payload, signal) {
  /* body: { expectedVersion: ROW_VERSION, idempotencyKey } */
  return request(documentPath(patientId, documentId, '/esign'), { method: 'POST', body: payload, signal, context: 'Documents' })
}

export async function sharePatientDocument(patientId, documentId, payload, signal) {
  /* body: { expectedVersion: ROW_VERSION, expiresInHours: 24 | 168 | 720 } — koi idempotencyKey nahi */
  const hours = [24, 168, 720].includes(Number(payload?.expiresInHours)) ? Number(payload.expiresInHours) : 24
  return request(documentPath(patientId, documentId, '/share'), {
    method: 'POST',
    body: { expectedVersion: String(payload?.expectedVersion ?? ''), expiresInHours: hours },
    signal,
    context: 'Documents'
  })
}

export async function deletePatientDocument(patientId, documentId, payload, signal) {
  /* body: { expectedVersion: ROW_VERSION, idempotencyKey } — soft/history-preserving */
  return request(documentPath(patientId, documentId), { method: 'DELETE', body: payload, signal, context: 'Documents' })
}

export async function cancelPatientDocumentUpload(patientId, payload, signal) {
  return request(`${documentPath(patientId)}/cancel-upload`, { method: 'POST', body: payload, signal, context: 'Documents' })
}

export async function getDocumentAnnotations(patientId, documentId, signal) {
  return request(documentPath(patientId, documentId, '/annotations'), { method: 'GET', signal, context: 'Documents' })
}

export async function saveDocumentAnnotations(patientId, documentId, payload, signal) {
  /* body: { expectedVersion, idempotencyKey, annotations: [] } — koi base64/data URL nahi */
  return request(documentPath(patientId, documentId, '/annotations'), { method: 'POST', body: payload, signal, context: 'Documents' })
}

/* ---------------- Appointments (2.6) ---------------- */
export async function getPatientAppointments(patientId, { status = 'all', page = 1, pageSize = 25 } = {}, signal) {
  /* Handoff: GET /Patient/{id}/appointments?status&page&pageSize */
  return request(`/Patient/${patientId}/appointments`, {
    method: 'GET',
    query: {
      status: status && status !== 'all' ? String(status) : '',
      page: Number.isSafeInteger(Number(page)) && Number(page) >= 1 ? Number(page) : 1,
      pageSize: Number.isSafeInteger(Number(pageSize)) && Number(pageSize) >= 1 ? Number(pageSize) : 25
    },
    signal
  })
}

export async function bookPatientAppointment(patientId, payload, signal) {
  return request(`/Patient/${patientId}/appointments`, { method: 'POST', body: payload, signal })
}

export async function cancelPatientAppointment(patientId, appointmentId, payload, signal) {
  return request(`/Patient/${patientId}/appointments/${appointmentId}/cancel`, { method: 'POST', body: payload, signal })
}

export async function noShowPatientAppointment(patientId, appointmentId, payload, signal) {
  return request(`/Patient/${patientId}/appointments/${appointmentId}/no-show`, { method: 'POST', body: payload, signal })
}

export async function copayPatientAppointment(patientId, appointmentId, payload, signal) {
  return request(`/Patient/${patientId}/appointments/${appointmentId}/copay`, { method: 'POST', body: payload, signal })
}

/* ---------------- Messages (2.7) ---------------- */
export async function getPatientMessages(patientId, { page = 1, pageSize = 25 } = {}, signal) {
  return request(`/Patient/${patientId}/messages`, { method: 'GET', signal })
}

export async function sendPatientMessage(patientId, payload, signal) {
  return request(`/Patient/${patientId}/messages`, { method: 'POST', body: payload, signal })
}

/* ---------------- Medications & Allergies (2.8) ---------------- */
export async function getPatientMedications(patientId, { status = 'all', page = 1, pageSize = 25 } = {}, signal) {
  return request(`/Patient/${patientId}/medications`, { method: 'GET', signal })
}

export async function savePatientMedication(patientId, payload, signal) {
  return request(`/Patient/${patientId}/medications`, { method: 'POST', body: payload, signal })
}

export async function discontinuePatientMedication(patientId, medId, payload, signal) {
  return request(`/Patient/${patientId}/medications/${medId}/discontinue`, { method: 'POST', body: payload, signal })
}

export async function reconcilePatientMedications(patientId, payload, signal) {
  return request(`/Patient/${patientId}/medications/reconcile`, { method: 'POST', body: payload, signal })
}

export async function getPatientAllergies(patientId, signal) {
  return request(`/Patient/${patientId}/allergies`, { method: 'GET', signal })
}

export async function savePatientAllergy(patientId, payload, signal) {
  return request(`/Patient/${patientId}/allergies`, { method: 'POST', body: payload, signal })
}

/* ---------------- Problems, Vitals, Immunizations, Timeline (2.9) ---------------- */
export async function getPatientProblems(patientId, { page = 1, pageSize = 25 } = {}, signal) {
  return request(`/Patient/${patientId}/problems`, { method: 'GET', signal })
}

export async function savePatientProblem(patientId, payload, signal) {
  return request(`/Patient/${patientId}/problems`, { method: 'POST', body: payload, signal })
}

export async function getPatientVitals(patientId, { page = 1, pageSize = 25 } = {}, signal) {
  return request(`/Patient/${patientId}/vitals`, { method: 'GET', signal })
}

export async function savePatientVital(patientId, payload, signal) {
  return request(`/Patient/${patientId}/vitals`, { method: 'POST', body: payload, signal })
}

export async function getPatientImmunizations(patientId, { page = 1, pageSize = 25 } = {}, signal) {
  return request(`/Patient/${patientId}/immunizations`, { method: 'GET', signal })
}

export async function savePatientImmunization(patientId, payload, signal) {
  return request(`/Patient/${patientId}/immunizations`, { method: 'POST', body: payload, signal })
}

export async function getPatientTimeline(patientId, signal) {
  return request(`/Patient/${patientId}/timeline`, { method: 'GET', signal })
}


/* ============ Round 8 — endpoints jo module API mein missing thay ============ */

export async function getPatientClinicalNotes(patientId, { noteType = '', formId = null, page = 1, pageSize = 50 } = {}, signal) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Notes')
  const response = await request('/FormBuilder/GetPatientClinicalNotes', {
    body: { patientId: id, formId: formId || null, page, pageSize, noteType: noteType || '' },
    signal,
    context: 'Notes'
  })
  return Array.isArray(response) ? response : response?.items || response?.data || response?.notes || []
}

export async function getClinicalNote(responseId, signal) {
  if (!responseId) throw configurationError('Note')
  return request('/FormBuilder/GetClinicalNote', { body: { responseId }, signal, context: 'Note' })
}

/* POST /FormBuilder/GetClinicalNote — read-only preview ke liye.
   Server kabhi note ko `{ note } / { clinicalNote } / { response }` mein wrap
   karta hai, kabhi seedha bhejta hai. Teeno khol kar wohi record dete hain;
   warna `null` (jhoota khaali note nahi). */
export async function getPatientClinicalNoteDetail(responseId, signal) {
  if (!isGuid(responseId)) throw configurationError('Clinical note')
  const response = await request('/FormBuilder/GetClinicalNote', { body: { responseId: String(responseId).trim() }, signal, context: 'Clinical note' })
  const envelope = response && typeof response === 'object' && response.data !== undefined ? response.data : response
  if (!envelope || typeof envelope !== 'object') return null
  const record = envelope.note ?? envelope.clinicalNote ?? envelope.response ?? envelope
  return record && typeof record === 'object' ? record : null
}

/* POST /FormBuilder/GetForm — note jis form + version par likha gaya tha uski
   definition. PreviewModal isi se fields/labels banata hai.

   `versionId` GUID ho to wohi bhejte hain; warna sirf formId. Documented body
   (aap ke run se verified): { formId, versionId } — dono GUIDs notes list se
   aate hain. Response `{ form: {...}, formId, versionId, … }` hota hai, is liye
   `form` envelope khol kar wohi form dete hain; versionId top-level se liya
   jata hai agar `form` ke andar na ho. */
export async function getClinicalNoteFormDetail(formId, versionId, signal) {
  const publicId = firstGuid(formId) || (typeof formId === 'string' ? formId.trim() : '')
  if (!publicId) throw configurationError('Clinical form')
  /* Documented body (verified 2026-11-30): sirf { formId, versionId } — extra
     `publicId` bhejna server par strict validation ka risk hai. */
  const body = { formId: publicId }
  if (isGuid(versionId)) body.versionId = String(versionId).trim()
  const response = await request('/FormBuilder/GetForm', { body, signal, context: 'Clinical form' })
  const envelope = response && typeof response === 'object' && response.data !== undefined ? response.data : response
  const document = envelope && typeof envelope === 'object' ? (envelope.form ?? envelope.document ?? envelope) : null
  if (!document || typeof document !== 'object') return null
  const fields = Array.isArray(document.fields) ? document.fields : []
  const documentVersionId =
    firstGuid(document.versionId, envelope.formId ? envelope.versionId : null, versionId) ||
    firstGuid(envelope.versionId, versionId) ||
    null
  return {
    ...document,
    id: document.id ?? publicId,
    formId: firstGuid(document.formId, envelope.formId, publicId) || publicId,
    versionId: documentVersionId,
    name: String(document.name ?? document.title ?? 'Clinical form'),
    version: String(document.version ?? document.versionLabel ?? '1.0'),
    fields
  }
}

const noteAction = action => async (patientId, noteId, payload = {}, signal) =>
  request(`/Patient/${toIdOrZero(patientId)}/notes/${encodeURIComponent(noteId)}/${action}`, {
    body: {
      idempotencyKey: payload.idempotencyKey || newIdempotencyKey(),
      expectedRevision: Number(payload.expectedRevision ?? payload.revision) || 0,
      expectedResponseHash: payload.expectedResponseHash || '',
      pinned: Boolean(payload.pinned),
      text: payload.text || ''
    },
    signal,
    context: 'Note'
  })

export async function downloadPatientDocument(patientId, documentId, signal) {
  /* Handoff §5: document id integer — GUID file ids sirf /Patient/Files/{fileId} ke liye. */
  return requestBlob(`${documentPath(patientId, documentId, '/download')}`, signal, 'Document')
}

/** GET .../documents/{documentId}/shared/{token} */

export async function getPatientClaims(patientId, signal) {
  const id = toIdOrZero(patientId)
  if (id <= 0) throw configurationError('Claims')
  const response = await request('/Claims/getPatientClaims', {
    method: 'GET',
    query: { patientId: id },
    signal,
    context: 'Claims'
  })
  return listOf(response)
}

export async function getAppointmentTypes(signal) {
  const response = await request('/Scheduler/appointment-types', { method: 'GET', signal, context: 'Appointment types' })
  return listOf(response)
}

export async function createRecurringAppointments(payload = {}, signal) {
  return request('/Scheduler/recurring-appointments', {
    body: {
      patientId: toIdOrZero(payload.patientId),
      providerId: toIdOrZero(payload.providerId),
      ...(toIdOrZero(payload.appointmentTypeId) ? { appointmentTypeId: toIdOrZero(payload.appointmentTypeId) } : {}),
      ...(only({ startDate: payload.startDate || payload.date }).startDate ? { startDate: payload.startDate || payload.date } : {}),
      ...(only({ startTime: payload.startTime || payload.time }).startTime ? { startTime: payload.startTime || payload.time } : {}),
      ...(has(payload.endTime) ? { endTime: payload.endTime } : {}),
      ...(has(payload.frequency) ? { frequency: payload.frequency } : {}),
      ...(has(payload.sessions) ? { sessions: Number(payload.sessions) } : {}),
      ...(has(payload.visitType) ? { visitType: payload.visitType } : {}),
      ...(has(payload.reason) ? { reason: payload.reason } : {}),
      idempotencyKey: idem(payload.idempotencyKey)
    },
    signal,
    context: 'Recurring appointments'
  })
}

export async function addToWaitlist(payload = {}, signal) {
  return request('/Scheduler/waitlist', {
    body: {
      patientId: toIdOrZero(payload.patientId),
      providerId: toIdOrZero(payload.providerId),
      ...(has(payload.priority) ? { priority: payload.priority } : {}),
      ...(has(payload.preferredWindow) ? { preferredWindow: payload.preferredWindow } : {}),
      ...(has(payload.note) ? { note: payload.note } : {}),
      idempotencyKey: idem(payload.idempotencyKey)
    },
    signal,
    context: 'Waitlist'
  })
}

export async function getPatientList({ firstName = '', lastName = '', staffId = 0 } = {}, signal) {
  const response = await request('/Patient/GetPatientList', {
    method: 'GET',
    query: { firstName, lastName, staffId: staffId || undefined },
    signal,
    context: 'Patient list'
  })
  return normalizeSearchResults(listOf(response))
}

/** POST /Patient/getPatientByProviderId */

export async function getPatientByProviderId(providerId, signal) {
  const id = toIdOrZero(providerId)
  if (!id) throw configurationError('Provider')
  const response = await request('/Patient/getPatientByProviderId', {
    body: { providerId: id },
    signal,
    context: 'Provider patients'
  })
  return normalizeSearchResults(listOf(response))
}

/** POST /Patient/CheckDuplicates — {legalFirstName, legalLastName, dateOfBirth} */

export async function bulkUpdatePatientRegistration(payload = {}, signal) {
  const ids = Array.isArray(payload.ids) ? payload.ids : []
  const patients =
    payload.patients ||
    ids.map(id => ({ patientId: toIdOrZero(id), expectedVersion: payload.versions?.[id] || payload.version || '' }))
  return bulkUpdatePatients({ idempotencyKey: payload.idempotencyKey, patients, changes: payload.changes }, signal)
}

/** Merge — swagger mein maujood nahi. UI isay "not available" dikhata hai. */





/* ── Insurance Coverage & Cards (swagger: PatientInsurance) ──────────────────
 *  GET  /PatientInsurance/{patientInsuranceId}/coverage        → record + version
 *  POST /PatientInsurance/save                                  → {patientInsuranceId,
 *        expectedVersion, idempotencyKey, changes}
 *  POST /PatientInsurance/{patientInsuranceId}/card-images      → multipart front/back
 *  GET  /PatientInsurance/card-images/{cardId}                  → image (uuid)
 *  POST /PatientInsurance/{patientInsuranceId}/card-images/cancel → {idempotencyKey}
 *
 *  `changes` ka schema swagger mein khali hai, is liye keys UI ke field names hi
 *  hain (coverageProfile, cob, medicaidId, workersCompClaimNumber, mspCompleted).
 *  Server jo accept na kare, wo `PatientApiError` ke saath UI par saaf dikhta hai.
 */

/** Coverage record / version — read. */
export async function getInsuranceCoverage(patientInsuranceId, signal) {
  const owner = toIdOrZero(patientInsuranceId)
  if (!owner) throw configurationError('Insurance coverage')
  return request(`/PatientInsurance/${owner}/coverage`, {
    method: 'GET', signal, context: 'Insurance coverage'
  })
}

/** Coverage save — versioned + idempotent. */
export async function saveInsuranceCoverage(patientInsuranceId, changes, options = {}, signal) {
  const owner = toIdOrZero(patientInsuranceId ?? options?.patientInsuranceId)
  if (!owner) throw configurationError('Insurance coverage')
  const body = {
    patientInsuranceId: owner,
    expectedVersion: options?.expectedVersion != null ? String(options.expectedVersion) : '',
    idempotencyKey: options?.idempotencyKey || newIdempotencyKey(),
    changes: changes && typeof changes === 'object' && !Array.isArray(changes) ? changes : {}
  }
  return request('/PatientInsurance/save', {
    body, signal, context: 'Insurance coverage', allowSuccessText: true
  })
}

/** Card images — multipart. `files` = { front?: File, back?: File }. */
export async function uploadInsuranceCardImages(patientInsuranceId, files = {}, options = {}, signal) {
  const owner = toIdOrZero(patientInsuranceId ?? options?.patientInsuranceId)
  if (!owner) throw configurationError('Insurance card images')
  const form = new FormData()
  if (files?.front) form.append('front', files.front)
  if (files?.back) form.append('back', files.back)
  if (options?.expectedVersion != null && String(options.expectedVersion) !== '') {
    form.append('expectedVersion', String(options.expectedVersion))
  }
  if (!files?.front && !files?.back) throw configurationError('Insurance card images')
  return request(`/PatientInsurance/${owner}/card-images`, {
    body: form, signal, context: 'Insurance card images', allowSuccessText: true
  })
}

/** Ek card image — uuid. Blob return karta hai (JSON nahi). */
export async function getInsuranceCardImage(cardId, signal) {
  const id = String(cardId || '').trim()
  /* uuid shape — warna path mein injection/reject. */
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    throw configurationError('Insurance card image')
  }
  const response = await requestBlob(`/PatientInsurance/card-images/${id}`, signal, 'Insurance card image')
  return response
}

/** Card upload cancel / rollback. */
export async function cancelInsuranceCardUpload(patientInsuranceId, payload = {}, signal) {
  const owner = toIdOrZero(patientInsuranceId ?? payload?.patientInsuranceId)
  if (!owner) throw configurationError('Insurance card images')
  return request(`/PatientInsurance/${owner}/card-images/cancel`, {
    body: { idempotencyKey: payload?.idempotencyKey || newIdempotencyKey() },
    signal, context: 'Insurance card images', allowSuccessText: true
  })
}
