import { authStorage } from './authStorage'
import { getApiBase } from './apiConfig'

function apiBase() {
  return getApiBase()
}

export const AUTH_ENDPOINTS = Object.freeze({
  login: '/auth/login',
  refresh: '/auth/refresh',
  logout: '/auth/logout',

  csrf: '/auth/csrf-token',

  /* Password recovery — three unauthenticated POSTs that all take
     `userName` (the account's login name, not its email address). */
  sendOtp: '/auth/sendOtp',
  verifyOtp: '/auth/verifyOtp',
  resetForgotPassword: '/auth/resetForgotPassword',

  /* Password change for a SIGNED-IN user — same endpoint family, but this
     one carries the current password and is sent with the bearer token. */
  resetPassword: '/auth/resetPassword'
})

export const REFRESH_MARGIN_MS = 120_000

const MIN_REFRESH_INTERVAL_MS = 2_000

let inFlight = null

let lastRefreshAt = 0

let timer = null

export async function getCsrfToken() {
  return authStorage.getCsrfToken() || ''
}

let csrfInFlight = null

export async function ensureCsrfToken(signal, options = {}) {
  const force = options.force === true
  const fallback = typeof options.fallback === 'string' ? options.fallback : ''

  if (!force) {
    const existing = authStorage.getCsrfToken()
    if (existing) return existing
  }

  let base = ''
  try {
    base = apiBase()
  } catch {
    return fallback
  }
  if (!base) return fallback

  if (csrfInFlight) return csrfInFlight

  csrfInFlight = (async () => {
    try {
      const response = await fetch(`${base}${AUTH_ENDPOINTS.csrf}`, {
        method: 'GET',

        credentials: 'include',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {})
      })

      if (!response.ok) return fallback

      const body = await response.json().catch(() => null)
      const token =
        (typeof body?.token === 'string' && body.token) ||
        (typeof body?.csrfToken === 'string' && body.csrfToken) ||
        ''

      if (!token) return fallback

      authStorage.saveCsrfToken(token)
      return token
    } catch {

      return fallback
    } finally {
      csrfInFlight = null
    }
  })()

  return csrfInFlight
}

export function refreshCsrfToken() {
  return ensureCsrfToken(undefined, { force: true }).catch(() => '')
}

async function sendRefresh(csrfToken) {
  let base
  try {
    base = apiBase()
  } catch {

    return null
  }
  if (!base) return null

  return fetch(`${base}${AUTH_ENDPOINTS.refresh}`, {
    method: 'POST',

    credentials: 'include',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: {
      Accept: 'application/json',
      ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {})
    }
  })
}

export function refreshAccessToken() {

  if (inFlight) return inFlight

  const startedAt = Date.now()
  if (lastRefreshAt && startedAt - lastRefreshAt < MIN_REFRESH_INTERVAL_MS) {

    return Promise.resolve(authStorage.getAccessToken() || '')
  }

  inFlight = runRefresh()
    .then(token => {
      if (token) lastRefreshAt = Date.now()
      return token
    })
    .finally(() => {
      inFlight = null
    })

  return inFlight
}

async function runRefresh() {

  const csrf = await ensureCsrfToken()

  let response
  try {
    response = await sendRefresh(csrf)
    if (!response) return ''

    if (response.status === 400 || response.status === 403) {
      const fresh = await refreshCsrfToken()
      if (fresh && fresh !== csrf) response = await sendRefresh(fresh)
    }
  } catch (error) {

    throw Object.assign(new Error('refresh failed: network'), { isNetworkError: true, cause: error })
  }

  if (response.status === 400 || response.status === 403) {

    authStorage.setCsrfToken('')
    return ''
  }

  if (!response.ok) return ''

  const body = await response.json().catch(() => null)

  const saved = authStorage.saveSession(body)
  if (!saved) return ''

  return authStorage.getAccessToken() || ''
}

function abortError() {
  const error = new Error('The request was cancelled.')
  error.name = 'AbortError'
  return error
}

function warnNoToken() {
  /* Diagnostics are silent on purpose: no console output ships with the app. */
}

export async function ensureTokenReady(signal, options = {}) {
  if (signal?.aborted) throw abortError()

  const readToken = typeof options.getToken === 'function' ? options.getToken : () => authStorage.getAccessToken()

  let token = ''
  try {
    token = readToken() || ''
  } catch {
    token = ''
  }

  if (token) {

    const fromStore = token === authStorage.getAccessToken()
    if (!fromStore || !authStorage.isAccessTokenExpiring(REFRESH_MARGIN_MS)) return token
    const renewed = await refreshAccessToken().catch(() => '')
    if (signal?.aborted) throw abortError()
    return renewed || authStorage.getAccessToken() || ''
  }

  try {
    if (inFlight) {
      const joined = await inFlight.catch(() => '')
      if (signal?.aborted) throw abortError()
      if (joined) return joined
    } else {
      const started = await refreshAccessToken()
      if (signal?.aborted) throw abortError()
      if (started) return started
    }
  } catch {

  }

  warnNoToken()
  return ''
}

export async function ensureFreshAccessToken() {
  const token = authStorage.getAccessToken()
  if (!token) return ''

  if (!authStorage.isAccessTokenExpiring(REFRESH_MARGIN_MS)) return token

  const renewed = await refreshAccessToken().catch(() => '')
  return renewed || authStorage.getAccessToken() || ''
}

export async function withRefreshRetry(doFetch, options = {}) {
  const { signal } = options

  const aborted = () => {
    const error = new Error('The request was cancelled.')
    error.name = 'AbortError'
    return error
  }

  if (signal?.aborted) throw aborted()

  const first = await doFetch()

  if (first.status !== 401) return first
  if (options.allowRefresh === false) return first

  if (!authStorage.getAccessToken()) return first

  if (signal?.aborted) throw aborted()

  const renewed = await refreshAccessToken().catch(() => '')

  if (!renewed) return first

  if (signal?.aborted) throw aborted()

  const second = await doFetch()
  if (second.status === 401) {
    // If we still get a 401 after a successful refresh, something is wrong with the session.
    // Clear the session to force a fresh login and break the loop.
    authStorage.clearSession()
  }
  return second
}

export function startProactiveRefresh() {
  stopProactiveRefresh()
  if (typeof setTimeout !== 'function') return

  const expiresAt = authStorage.getExpiresAt()
  if (!expiresAt) return

  const delay = Math.max(1_000, new Date(expiresAt).getTime() - Date.now() - REFRESH_MARGIN_MS)

  timer = setTimeout(async () => {
    timer = null
    const renewed = await refreshAccessToken().catch(() => '')

    if (!renewed) return
  }, delay)

  if (timer && typeof timer.unref === 'function') timer.unref()
}

export function stopProactiveRefresh() {
  if (timer && typeof clearTimeout === 'function') clearTimeout(timer)
  timer = null
}

export function isRefreshing() {
  return Boolean(inFlight)
}

export function resetRefreshState() {
  stopProactiveRefresh()
  inFlight = null
  lastRefreshAt = 0
}

export default {
  AUTH_ENDPOINTS,
  REFRESH_MARGIN_MS,
  refreshAccessToken,
  ensureFreshAccessToken,
  ensureTokenReady,
  withRefreshRetry,
  getCsrfToken,
  startProactiveRefresh,
  stopProactiveRefresh,
  isRefreshing,
  resetRefreshState
}
