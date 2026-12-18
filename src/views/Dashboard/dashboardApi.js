import { authStorage } from '../../services/authStorage'
import { reportSessionExpired, withRefreshRetry, ensureTokenReady, ensureCsrfToken } from '../../services/apiFetch'
import { buildOverviewQuery, normalizeOverview } from './dashboardHelpers'

const ENDPOINT = '/Dashboard/overview'

export class DashboardApiError extends Error {
  constructor(status, correlationId) {
    super(messageFor(status))
    this.name = 'DashboardApiError'
    this.status = status
    this.correlationId = correlationId || ''
  }
}

function messageFor(status) {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to view the dashboard."
  if (status === 404) return 'The dashboard endpoint was not found.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'The dashboard could not be loaded. Please try again.'
}

const configurationError = () => new DashboardApiError(503, '')

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env?.VITE_DASHBOARD_API_URL,
  import.meta.env?.VITE_API_URL,
  import.meta.env?.VITE_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_URL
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
  onUnauthorized: null
}

export function configureDashboardApi(options = {}) {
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


async function fetchCsrf() {

  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) {
      csrfToken = String(fromHook)
      return csrfToken
    }
  } catch {

  }

  try {
    csrfToken = (await ensureCsrfToken()) || authStorage?.getCsrfToken?.() || ''
  } catch {
    csrfToken = ''
  }
  return csrfToken
}

export function resetDashboardApiSession() {
  csrfToken = ''
}

const correlationFrom = response => {
  const raw =
    response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
  return /^[A-Za-z0-9._-]{8,128}$/.test(raw) ? raw : ''
}

function buildHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra }
  const accessToken = readAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

function noteNoStore(response) {
  const header = response?.headers?.get?.('cache-control') || ''

  if (/(?:^|,)\s*no-store\s*(?:,|$)/i.test(header)) return
  compliance.noStoreMissing = true
}

const compliance = { noStoreMissing: false }

export function getComplianceWarnings() {
  return { noStoreMissing: compliance.noStoreMissing }
}

async function get(path, signal) {
  const base = getApiBase()

  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = async csrf => {
    const headers = buildHeaders(csrf ? { 'X-CSRF-TOKEN': csrf } : {})
    return fetch(`${base}${path}`, {
      method: 'GET',
      mode: 'cors',
      headers,
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })
  }

  let response
  try {

    response = await withRefreshRetry(() => send(''), { signal })
    if (response.status === 403) {
      const retryToken = await fetchCsrf()
      if (retryToken) response = await send(retryToken)
    }
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new DashboardApiError(504, '')
  }

  if (!response.ok && response.status === 401) {

    const error = new DashboardApiError(401, correlationFrom(response))
    reportSessionExpired()

    try {
      runtime.onUnauthorized?.(error)
    } catch {

    }
    throw error
  }

  if (!response.ok) {
    throw new DashboardApiError(response.status, correlationFrom(response))
  }

  noteNoStore(response)

  try {
    return await response.json()
  } catch {

    throw new DashboardApiError(502, correlationFrom(response))
  }
}

export async function getOverview(range, signal) {
  const query = buildOverviewQuery(range || {})
  if (!query) throw new DashboardApiError(422, '')

  const raw = await get(`${ENDPOINT}${query}`, signal)
  return normalizeOverview(raw)
}

export const dashboardApi = {
  getOverview,
  configure: configureDashboardApi,
  resetSession: resetDashboardApiSession,
  getComplianceWarnings,
  endpoint: ENDPOINT
}

export default dashboardApi
