import { authStorage } from '../../services/authStorage'
import {
  reportSessionExpired,
  withRefreshRetry,
  ensureTokenReady,
  ensureCsrfToken,
} from '../../services/apiFetch'

/* ── endpoints ─────────────────────────────────────────────────────────── */

const ENDPOINTS = {
  list: '/Facilities/getFacilities',
  byId: '/Facilities/getFacilitiesById',
  save: '/Facilities/AddEditFacilities',
  remove: '/Facilities/deleteFacility',
  practices: '/Practice/getPracticeList', 
}

/* ── error class ───────────────────────────────────────────────────────── */

export class FacilityApiError extends Error {
  constructor(status, correlationId, context = 'Facility') {
    super(messageFor(status, context))
    this.name = 'FacilityApiError'
    this.status = status
    this.correlationId = correlationId || ''
  }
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

const configurationError = (context = 'Facility') => new FacilityApiError(503, '', context)

/* ── API base URL resolution ───────────────────────────────────────────── */

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env?.VITE_FACILITY_API_URL,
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
  try { url = new URL(raw) } catch { throw configurationError() }

  if (url.search || url.hash || url.username || url.password) throw configurationError()
  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) throw configurationError()

  const isLocalDev = import.meta.env?.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError()
  }

  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

/* ── runtime hooks ─────────────────────────────────────────────────────── */

const runtime = {
  getAccessToken: null,
  getCsrfToken: null,
  invalidateCsrf: null,
  onUnauthorized: null,
}

export function configureFacilitiesApi(options = {}) {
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
  } catch {}
  try { return authStorage?.getAccessToken?.() || '' } catch { return '' }
}

/* ── CSRF single-flight ────────────────────────────────────────────────── */

let csrfToken = ''
let csrfMustRefresh = false
let csrfPending = null

export function resetFacilitiesApiSession() {
  csrfToken = ''
  csrfMustRefresh = false
  csrfPending = null
}

async function fetchCsrf() {
  csrfMustRefresh = false
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) {
      csrfToken = String(fromHook)
      return csrfToken
    }
  } catch {}
  try {
    csrfToken = (await ensureCsrfToken()) || authStorage?.getCsrfToken?.() || ''
  } catch { csrfToken = '' }
  return csrfToken
}

async function resolveCsrf() {
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) return String(fromHook)
  } catch {}
  if (csrfToken && !csrfMustRefresh) return csrfToken
  if (!csrfPending) {
    csrfPending = fetchCsrf().finally(() => { csrfPending = null })
  }
  return csrfPending
}

function correlationFrom(response) {
  const raw = response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
  return /^[A-Za-z0-9._-]{8,128}$/.test(raw) ? raw : ''
}

function buildHeaders(csrf, hasBody) {
  const headers = { Accept: 'application/json' }
  if (hasBody) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-TOKEN'] = csrf
  const accessToken = readAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

const compliance = { requireNoStore: false, noStoreMissing: false }

export function setRequireNoStore(required) { compliance.requireNoStore = Boolean(required) }
export function getComplianceWarnings() { return { noStoreMissing: compliance.noStoreMissing } }

function noteNoStore(response) {
  const header = response?.headers?.get?.('cache-control') || ''
  const ok = /(?:^|,)\s*no-store\s*(?:,|$)/i.test(header)
  if (ok) return
  compliance.noStoreMissing = true
  if (compliance.requireNoStore) throw new FacilityApiError(500, '', 'Facility')
}

/* ── the API's own error envelope ────────────────────────────────────────
   The backend answers failures as

     { "error": { "code": "OPERATION_CONFLICT",
                  "message": "…the real reason…",
                  "correlationId": "…" } }

   That message names the actual fault ("The required column 'isdeleted' was not
   present in the results of a 'FromSql' operation."), while `messageFor()` can
   only guess from the status code — a 409 is not always a duplicate record.
   So the server's words win when it bothers to send them. */

async function readErrorDetail(response) {
  try {
    const text = await response.clone().text()
    if (!text) return {}
    try {
      const json = JSON.parse(text)
      const body = json?.error ?? json
      return {
        code: String(body?.code ?? ''),
        message: String(body?.message ?? '').trim(),
        correlationId: String(body?.correlationId ?? ''),
      }
    } catch {
      return { code: '', message: text.slice(0, 300).trim(), correlationId: '' }
    }
  } catch {
    return {}
  }
}

/* ── the request ───────────────────────────────────────────────────────── */

async function request(path, { method = 'POST', body, query = '', signal, context = 'Facility' } = {}) {
  if (typeof path !== 'string' || !path.startsWith('/') || /\s/.test(path)) {
    throw configurationError(context)
  }
  /* A query string may only arrive through URLSearchParams below — never as
     string concatenation — so it cannot smuggle a second path or a fragment. */
  if (query && !/^\?[A-Za-z0-9%+=&._-]*$/.test(query)) throw configurationError(context)

  const base = getApiBase()
  const hasBody = method !== 'GET'
  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = (csrf) =>
    fetch(`${base}${path}${query}`, {
      method,
      mode: 'cors',
      headers: {
        ...buildHeaders(csrf, hasBody),
        'Cache-Control': 'no-cache, no-store, must-revalidate', // FIX: Cache bypass
        'Pragma': 'no-cache',
      },
      ...(hasBody ? { body: JSON.stringify(body ?? {}) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    })

  let csrf = await resolveCsrf()
  let response
  try {
    response = await withRefreshRetry(() => send(csrf), { signal })
    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try { runtime.invalidateCsrf?.() } catch {}
      const retryToken = await resolveCsrf()
      if (retryToken) {
        csrf = retryToken
        response = await send(csrf)
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.status === 401) throw error
    const wrapped = new FacilityApiError(504, '', context)
    wrapped.cause = error
    throw wrapped
  }

  if (!response.ok && response.status === 401) {
    const error = new FacilityApiError(401, correlationFrom(response), context)
    reportSessionExpired()
    try { runtime.onUnauthorized?.(error) } catch {}
    throw error
  }

  if (!response.ok) {
    const error = new FacilityApiError(response.status, correlationFrom(response), context)
    const detail = await readErrorDetail(response)
    if (detail.code) error.code = detail.code
    if (detail.message) {
      error.serverMessage = detail.message
      error.message = detail.message
    }
    try {
      console.error(
        `[facility] ${method} ${path} → ${response.status}`,
        detail.code || '', detail.message || '',
        `correlationId=${detail.correlationId || error.correlationId || 'n/a'}`
      )
    } catch {}
    throw error
  }

  noteNoStore(response)
  if (response.status === 204) return null
  try { return await response.json() } catch { return null }
}

/* ── Helpers ───────────────────────────────────────────────────────────── */

function toIdOrZero(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

function unwrapList(res) {
  if (!res) return []
  if (Array.isArray(res)) return res
  if (Array.isArray(res.data)) return res.data
  if (Array.isArray(res.result)) return res.result
  if (Array.isArray(res.results)) return res.results
  if (Array.isArray(res.items)) return res.items
  if (Array.isArray(res.practices)) return res.practices
  if (res.data && Array.isArray(res.data.data)) return res.data.data
  if (res.data && Array.isArray(res.data.result)) return res.data.result
  if (res.data && Array.isArray(res.data.items)) return res.data.items
  return []
}

function normalizeFacility(data = {}) {
  return {
    id: data.id ?? data.Id ?? 0,
    practiceId: data.practiceId ?? data.PracticeId ?? 0,
    name: data.name ?? data.Name ?? '',
    shortName: data.shortName ?? data.ShortName ?? '',
    type: data.type ?? data.Type ?? '',
    phoneNo: data.phoneNo ?? data.PhoneNo ?? '',
    fax: data.fax ?? data.Fax ?? '',
    emailAddress: data.emailAddress ?? data.EmailAddress ?? '',
    address: data.address ?? data.Address ?? '',
    city: data.city ?? data.City ?? '',
    state: data.state ?? data.State ?? '',
    zipCode: data.zipCode ?? data.ZipCode ?? '',
    inActive: Boolean(data.inActive ?? data.InActive ?? false),
    defaultPOS: data.defaultPOS ?? data.DefaultPOS ?? '',
    defaultFacility: data.defaultFacility ?? data.DefaultFacility ?? '',
    npi: data.npi ?? data.NPI ?? data.Npi ?? '',
  }
}

/* ── public endpoint functions ─────────────────────────────────────────── */

/** The page sizes the footer offers; anything else falls back to 10. */
export const FACILITY_PAGE_SIZES = [10, 50, 100]
export const DEFAULT_FACILITY_PAGE_SIZE = 10

function toPageNumber(value) {
  const number = Math.trunc(Number(value) || 1)
  return Math.max(1, Math.min(number, 1_000_000))
}

function toPageSize(value) {
  const number = Number(value)
  return FACILITY_PAGE_SIZES.includes(number) ? number : DEFAULT_FACILITY_PAGE_SIZE
}

/**
 * The list is a GET with QUERY parameters — the only endpoint on the page that
 * is not a POST body:
 *
 *   GET /Facilities/getFacilities?pageNumber=1&pageSize=10
 *
 * The API answers an envelope, so the page's counts come from the server:
 *   { totalRecords, pageNumber, pageSize, totalPages,
 *     hasPreviousPage, hasNextPage, data: [] }
 *
 * The guards: `totalPages` can come back as 0 for an empty result, and a bare
 * array (the previous contract, which returned every facility) still has to
 * render as a single page instead of throwing.
 */
export function normalizeFacilityPage(payload) {
  const envelope = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const rows = unwrapList(payload).map(normalizeFacility)

  const requestedSize = Number(envelope.pageSize)
  const pageSize = Number.isSafeInteger(requestedSize) && requestedSize > 0
    ? Math.min(requestedSize, 1000)
    : Math.max(rows.length, 1)

  const requestedPage = Number(envelope.pageNumber)
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1

  /* `inActive`/`isdeleted` spellings differ per record; the counts do not. */
  const totalValue = Number(envelope.totalRecords ?? envelope.TotalRecords ?? envelope.totalCount)
  const totalRecords = Number.isFinite(totalValue) && totalValue >= 0 ? Math.trunc(totalValue) : rows.length

  const pagesValue = Number(envelope.totalPages ?? envelope.TotalPages)
  const totalPages = Number.isFinite(pagesValue) && pagesValue > 0
    ? Math.ceil(pagesValue)
    : Math.max(1, Math.ceil(totalRecords / pageSize))

  const from = rows.length && totalRecords ? (pageNumber - 1) * pageSize + 1 : 0
  const to = from ? Math.min(totalRecords, from + rows.length - 1) : 0

  const hasPreviousPage = typeof envelope.hasPreviousPage === 'boolean'
    ? envelope.hasPreviousPage
    : pageNumber > 1
  const hasNextPage = typeof envelope.hasNextPage === 'boolean'
    ? envelope.hasNextPage
    : pageNumber < totalPages

  return { rows, pageNumber, pageSize, totalRecords, totalPages, hasPreviousPage, hasNextPage, from, to }
}

/**
 * One page of facilities.
 *
 * `filters` carries pageNumber / pageSize. The four search fields are NOT sent
 * yet: this endpoint declares only pageNumber and pageSize, and an undeclared
 * query parameter is silently ignored — which would make a name search look
 * empty instead of wrong. The filter row is hidden until the API takes them.
 */
export async function getFacilitiesList(filters = {}, signal) {
  // Tolerate the previous call shape getFacilitiesList(signal).
  if (filters && typeof filters.aborted === 'boolean' && signal === undefined) {
    signal = filters
    filters = {}
  }
  const source = filters && typeof filters === 'object' ? filters : {}

  const params = new URLSearchParams({
    pageNumber: String(toPageNumber(source.pageNumber)),
    pageSize: String(toPageSize(source.pageSize)),
  })

  const raw = await request(ENDPOINTS.list, {
    method: 'GET',
    query: `?${params.toString()}`,
    signal,
    context: 'FacilityList',
  })
  return normalizeFacilityPage(raw)
}

export async function getFacilityById(id, signal) {
  const facilityId = toIdOrZero(id)
  if (facilityId <= 0) throw configurationError('Facility')

  /* POST with the id in the body, the same convention the Providers endpoints
     use (`getProvidersById` takes `{ id }` too) — not `?id=` in the query. */
  const raw = await request(ENDPOINTS.byId, {
    method: 'POST',
    body: { id: facilityId },
    signal,
    context: 'Facility',
  })
  
  const unwrapped = raw && typeof raw === 'object' && raw.data ? raw.data : raw
  return { raw: unwrapped, normalized: normalizeFacility(unwrapped) }
}

export async function saveFacility(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw configurationError('Facility')
  }
  return request(ENDPOINTS.save, { method: 'POST', body: payload, signal, context: 'Facility' })
}

/**
 * Delete a facility.
 *
 *   POST /Facilities/deleteFacility     { id }
 *
 * The body carries the id ONLY — this endpoint takes no other field. `toIdOrZero`
 * runs first so a bad id is refused locally instead of becoming `{ id: 0 }`,
 * which the server would answer with its own error.
 */
export async function deleteFacility(id, signal) {
  const facilityId = toIdOrZero(id)
  if (facilityId <= 0) throw configurationError('Facility')

  return request(ENDPOINTS.remove, {
    method: 'POST',
    body: { id: facilityId },
    signal,
    context: 'Facility',
  })
}

export async function getPracticeList(signal) {
  let raw
  try {
    raw = await request(ENDPOINTS.practices, { method: 'POST', body: { name: '' }, signal, context: 'Practice' })
  } catch {
    raw = await request(ENDPOINTS.practices, { method: 'POST', body: { inactive: false, name: '' }, signal, context: 'Practice' })
  }
  return unwrapList(raw)
}

/* ── exported API object ───────────────────────────────────────────────── */

export const facilitiesApi = {
  getFacilitiesList,
  normalizeFacilityPage,
  getFacilityById,
  saveFacility,
  deleteFacility,
  getPracticeList,
  configure: configureFacilitiesApi,
  resetSession: resetFacilitiesApiSession,
  setRequireNoStore,
  getComplianceWarnings,
  endpoints: ENDPOINTS,
}

export default facilitiesApi