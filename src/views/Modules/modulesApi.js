/**
 * modulesApi.js — network surface for Modules / Roles / Rights
 * ============================================================================
 * Same calling convention as the scheduler, which is the one your API already
 * accepts:
 *
 *   Authorization: Bearer <token>     ← from the host's existing authStorage
 *   X-CSRF-TOKEN: <token>             ← from the host hook, or GET /auth/csrf-token
 *   credentials: 'include'            ← cookies travel too
 *   cache: 'no-store'                 ← never cache an auth/authorization response
 *   referrerPolicy: 'no-referrer'
 *
 * This file is a FEATURE module, not an auth module. It implements no login,
 * logout, refresh or session logic — it only reads an existing token, exactly
 * like your `userApi.js` does. No new auth file is created, and no auth file is
 * modified.
 *
 * FAIL-CLOSED BY DEFAULT
 *   - No base URL          → throws a generic error (never falls back to the
 *                            static host, which is how a build starts calling
 *                            itself instead of the API).
 *   - No token             → request still goes out cookie-only; the API decides.
 *   - Non-https base       → throws, except loopback in dev.
 *   - Relative base        → allowed in DEV only (same-origin dev proxy).
 * ============================================================================
 */
import { authStorage } from '../../services/authStorage'
import { reportSessionExpired, withRefreshRetry, ensureTokenReady } from '../../services/apiFetch'
import { ENDPOINTS } from './constants'
/* ─────────────────────────────── errors ────────────────────────────────── */

/**
 * One error type for the whole feature. It carries a status and a NON-PHI
 * correlation ID and nothing else — no URL, no header, no server body.
 */
export class SafeError extends Error {
  constructor(status, correlationId, context = 'Modules') {
    super(messageFor(status, context))
    this.name = 'SafeError'
    this.status = status
    this.correlationId = correlationId || ''
  }
}

/** Generic, PHI-free copy. Never contains endpoint, id, name or server text. */
function messageFor(status, context) {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return `${context} was not found.`
  if (status === 409) return 'That already exists. Please choose a different name.'
  if (status === 422 || status === 400) return 'Some details are invalid. Please check and try again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

const configurationError = (context = 'Modules') =>
  new SafeError(503, '', context)

/* ─────────────────────────── build-time config ─────────────────────────── */

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

/**
 * Same resolution order as the scheduler, so one .env drives the whole app.
 * Static dotted keys are required for Vite's build-time replacement — never
 * `env[key]`.
 */
const API_URL = firstNonEmpty(
  import.meta.env?.VITE_API_URL,
  import.meta.env?.VITE_API_BASE_URL,
  import.meta.env?.VITE_MODULES_API_URL,
  import.meta.env?.NEXT_PUBLIC_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_URL,
  import.meta.env?.NEXT_PUBLIC_API
)

/**
 * Two accepted shapes, identical to the scheduler:
 *
 *   1. absolute  https://api.example.com/api      → always allowed (prod + dev)
 *   2. relative  /api                             → DEV ONLY, for the Vite proxy
 *
 * Shape 2 is what makes cookies first-party on localhost. A production build
 * rejects it, because a relative value would silently resolve to the static
 * host instead of the API.
 */
function getApiBase() {
  const raw = API_URL
  if (!raw) throw configurationError('Modules')

  if (raw.startsWith('/')) {
    if (!import.meta.env?.DEV) throw configurationError('Modules')

    const prefix = raw.replace(/\/+$/, '')
    if (prefix && !/^(\/[A-Za-z0-9_-]+)+$/.test(prefix)) throw configurationError('Modules')

    const origin = globalThis.location?.origin || ''
    const secure = /^https:\/\/[^\s/?#]+$/.test(origin)
    const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    if (!secure && !loopback) throw configurationError('Modules')

    return `${origin}${prefix}`
  }

  let url
  try {
    url = new URL(raw)
  } catch {
    throw configurationError('Modules')
  }

  /* A query/hash/userinfo in the base URL is always a configuration mistake. */
  if (url.search || url.hash || url.username || url.password) throw configurationError('Modules')

  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) {
    throw configurationError('Modules')
  }

  const isLocalDev =
    import.meta.env?.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')

  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError('Modules')
  }

  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

/* ─────────────────────── optional host integration ─────────────────────── */
/**
 * Hooks the HOST may install. None of them implement auth: they only tell this
 * feature where to read an existing token and who to notify. Every hook is
 * wrapped in try/catch so a broken host callback can never break fail-closed
 * behaviour.
 *
 * NOTE on `canSeeAllPractices`: the source project read
 * `localStorage.getItem('userType') === 'super_admin'`. That is client-side
 * authorization and is trivially forged, so it is NOT used here. The hook
 * defaults to DENY. The server must enforce practice scoping regardless — the
 * browser is not a security boundary.
 */
const runtime = {
  getAccessToken: null,
  getCsrfToken: null,
  invalidateCsrf: null,
  onUnauthorized: null,
  canSeeAllPractices: null
}

export function configureModulesApi(options = {}) {
  for (const key of Object.keys(runtime)) {
    if (Object.prototype.hasOwnProperty.call(options, key)) {
      runtime[key] = typeof options[key] === 'function' ? options[key] : null
    }
  }
}

/** Deny by default: a missing hook means "only your own practice". */
export function canSeeAllPractices() {
  try {
    return runtime.canSeeAllPractices?.() === true
  } catch {
    return false
  }
}

/** Reads the host's existing session. Never writes, never refreshes. */
function readAccessToken() {
  try {
    const fromHook = runtime.getAccessToken?.()
    if (fromHook) return String(fromHook)
  } catch {
    /* fall through to authStorage */
  }
  try {
    return authStorage?.getAccessToken?.() || ''
  } catch {
    return ''
  }
}

/* ──────────────────────────────── CSRF ─────────────────────────────────── */

let csrfToken = ''
let csrfMustRefresh = false

function pickCsrfToken(payload) {
  if (!payload) return ''
  if (typeof payload === 'string') return payload
  return payload.token || payload.csrfToken || payload.data?.token || payload.data?.csrfToken || ''
}

/**
 * Hook first, then `GET {base}/auth/csrf-token`. Cached in memory only — never
 * in localStorage/sessionStorage, and never written to a cookie by this file.
 */
async function resolveCsrf(signal) {
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) return String(fromHook)
  } catch {
    /* fall through to the endpoint */
  }

  if (csrfToken && !csrfMustRefresh) return csrfToken

  const base = getApiBase()
  let response
  try {
    response = await fetch(`${base}/auth/csrf-token`, {
      method: 'GET',
      mode: 'cors',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })
  } catch {
    // Cookie-only auth still works if this call cannot be made at all.
    return ''
  }

  if (!response.ok) return ''

  csrfMustRefresh = false
  try {
    csrfToken = pickCsrfToken(await response.json())
  } catch {
    csrfToken = ''
  }
  return csrfToken
}

/* ─────────────────────────────── helpers ───────────────────────────────── */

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

/**
 * Only a well-formed correlation ID is surfaced. The server's value is treated
 * as untrusted text: it is never rendered as HTML, and a malformed value is
 * dropped rather than passed through to the UI.
 */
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

/**
 * Positive integer IDs only. Used for `?roleId=` / `practiceId`. This is the one
 * place a value reaches a URL, so it is validated to digits and nothing else —
 * no way to smuggle a path, a query, or a second parameter.
 */
export function toPositiveInt(value) {
  if (value === '' || value === null || value === undefined) return 0
  const text = String(value).trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

/* ─────────────────────────────── transport ─────────────────────────────── */

/**
 * @param {string} path    a value from ENDPOINTS — never user input
 * @param {object} options { method, body, query, signal, context }
 */
async function request(path, options = {}) {
  const { method = 'POST', body, query, signal, context = 'Modules' } = options

  if (typeof path !== 'string' || !path.startsWith('/') || /[?#\s]/.test(path)) {
    throw configurationError(context)
  }

  const base = getApiBase()

  /* Query string is built only from validated integers. */
  const search = query
    ? Object.entries(query)
        .map(([key, value]) => [key, toPositiveInt(value)])
        .filter(([key, value]) => /^[A-Za-z][A-Za-z0-9]*$/.test(key) && value > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('&')
    : ''

  const url = `${base}${path}${search ? `?${search}` : ''}`
  const hasBody = body !== undefined && method !== 'GET'

  const send = csrf =>
    fetch(url, {
      method,
      mode: 'cors',
      headers: buildHeaders(csrf, hasBody),
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })

  let csrf = await resolveCsrf(signal)

  let response
  try {
    /*
     * Send, and if the answer is 401 ask for one new access token and send
     * again. withRefreshRetry is the app's single-flight refresh: two module
     * requests 401-ing at the same moment produce ONE POST /auth/refresh, not
     * two (the backend revokes the old refresh token on every rotation).
     */
    response = await withRefreshRetry(() => send(csrf), { signal })

    /* A stale CSRF token → refresh once and retry. Bounded to a single retry. */
    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try {
        runtime.invalidateCsrf?.()
      } catch {
        /* a host hook must never break fail-closed behaviour */
      }
      const retryToken = await resolveCsrf(signal)
      if (retryToken) {
        csrf = retryToken
        response = await send(csrf)
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.status === 401) throw error
    /* A CORS rejection or a network failure surfaces here as a TypeError. */
    throw new SafeError(504, '', context)
  }

  /*
   * 401 — same decision as the Patients screen.
   *
   * One refresh already happened inside withRefreshRetry. A second 401 means
   * the refresh session is over too. reportSessionExpired clears the stored
   * session and tells the app to redirect to /login with the cache emptied.
   */
  if (!response.ok && response.status === 401) {
    const error = new SafeError(401, correlationFrom(response), context)
    reportSessionExpired()
    try {
      runtime.onUnauthorized?.(error)
    } catch {
      /* never let the host hook mask the thrown error */
    }
    throw error
  }

  if (!response.ok) {
    /* Deliberately does NOT read response.text()/json() on an error. */
    throw new SafeError(response.status, correlationFrom(response), context)
  }
  if (response.status === 204) return null

  try {
    return await response.json()
  } catch {
    /* An empty or non-JSON success body is not an error for these endpoints. */
    return null
  }
}

/* ─────────────────────────────── operations ────────────────────────────── */

/* Modules ------------------------------------------------------------------ */

/** GET /Module/GetModules → raw module tree (normalised by modulesSafe.js). */
export const getModules = signal =>
  request(ENDPOINTS.modules, { method: 'GET', signal, context: 'Modules' })

/** GET /Module/GetModulesbyid?id= — the tree omits `value`; this returns the full record. */
export const getModuleById = (id, signal) =>
  request(ENDPOINTS.moduleById, { method: 'GET', query: { id }, signal, context: 'Modules' })

/**
 * POST /Module/AddModules — the API expects an ARRAY, even for one item.
 * `id: 0` means create; an existing id means update. Same as the source.
 */
export const saveModules = (items, signal) =>
  request(ENDPOINTS.addModules, { method: 'POST', body: items, signal, context: 'Module' })

/* Roles -------------------------------------------------------------------- */
export const deleteModule = (id, signal) =>
  request(ENDPOINTS.deleteModule, {
    method: 'POST',
    query: { Id: id },
    signal,
    context: 'Module'
  })
/** POST /Module/Roles { practiceId } — practiceId 0 means "all". */
export const getRoles = (practiceId, signal) =>
  request(ENDPOINTS.roles, {
    method: 'POST',
    body: { practiceId: toPositiveInt(practiceId) },
    signal,
    context: 'Roles'
  })

/**
 * POST /Module/AddRoles — one endpoint for create, update AND delete.
 * Delete is a soft delete: the same record is resent with `inactive: true`.
 * Payload shape is exactly the source project's.
 */
export const saveRole = (role, signal) =>
  request(ENDPOINTS.addRoles, {
    method: 'POST',
    body: {
      id: toPositiveInt(role?.id),
      name: String(role?.name ?? '').trim(),
      description: String(role?.description ?? '').trim(),
      practiceId: toPositiveInt(role?.practiceId),
      inactive: Boolean(role?.inactive)
    },
    signal,
    context: 'Role'
  })

/** GET /Module/getRolesModules?roleId= — module rights for one role. */
export const getRoleModules = (roleId, signal) =>
  request(ENDPOINTS.rolesModules, {
    method: 'GET',
    query: { roleId },
    signal,
    context: 'Permissions'
  })

/** POST /Module/AddRolesModules { roleId, moduleIds } */
export const saveRoleModules = (roleId, moduleIds, signal) =>
  request(ENDPOINTS.addRolesModules, {
    method: 'POST',
    body: { roleId: toPositiveInt(roleId), moduleIds: toIdList(moduleIds) },
    signal,
    context: 'Permissions'
  })

/* Practices ---------------------------------------------------------------- */

/** Page size for the Practice dropdown — the next page is fetched when the menu is scrolled to the bottom. */
export const PRACTICE_PAGE_SIZE = 25

/**
 * POST /Practice/getPracticeList { inactive, name, pageNumber, pageSize }
 * → { totalRecords, pageNumber, pageSize, totalPages, hasNextPage, data: [...] }
 */
export const getPractices = ({ inactive = false, name = '', pageNumber = 1, pageSize = PRACTICE_PAGE_SIZE } = {}, signal) =>
  request(ENDPOINTS.practices, {
    method: 'POST',
    body: { inactive: Boolean(inactive), name: String(name || '').trim(), pageNumber: Math.max(1, Number(pageNumber) || 1), pageSize: Math.max(1, Number(pageSize) || PRACTICE_PAGE_SIZE) },
    signal,
    context: 'Practices'
  })

/* Rights ------------------------------------------------------------------- */

/**
 * POST /Rights/getRights { roleId, practiceId } -> bare array of nested rights nodes.
 * `roleId` is the selected role; `practiceId` is the practice selected in the
 * Practice dropdown (0 when "All practices").
 */
export const getRights = (roleId, practiceId, signal) =>
  request(ENDPOINTS.rights, {
    method: 'POST',
    body: { roleId: toPositiveInt(roleId), practiceId: toPositiveInt(practiceId) },
    signal,
    context: 'Rights'
  })

/**
 * POST /Rights/AddRights -> array of Rights DTOs.
 * Keep DTOs intact: moduleIds and recursive children are object-valued DTOs,
 * not a flat list of module IDs. The exact DTO content is assembled by caller.
 */
export const saveRights = (rightsDtos, signal) => {
  if (!Array.isArray(rightsDtos) || rightsDtos.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
    throw new TypeError('saveRights expects an array of Rights DTO objects.')
  }

  return request(ENDPOINTS.addRights, {
    method: 'POST',
    body: rightsDtos,
    signal,
    context: 'Rights'
  })
}

/**
 * Any id list arriving from a component is reduced to positive integers, capped,
 * and de-duplicated. The server never receives an unexpected type.
 */
function toIdList(ids) {
  const list = Array.isArray(ids) ? ids : []
  const cleaned = []
  const seen = new Set()
  for (const value of list) {
    const id = toPositiveInt(value)
    if (id > 0 && !seen.has(id)) {
      seen.add(id)
      cleaned.push(id)
    }
    if (cleaned.length >= 5000) break
  }
  return cleaned
}

/* ─────────────────────── object export (userApi style) ─────────────────── */

export const modulesApi = {
  getModules,
  getModuleById,
  saveModules,
  deleteModule,
  getRoles,
  saveRole,
  getRoleModules,
  saveRoleModules,
  getPractices,
  getRights,
  saveRights,
  canSeeAllPractices,
  configure: configureModulesApi,
  endpoints: ENDPOINTS
}

export default modulesApi
