/**
 * apiFetch.js — the one place that talks to the API.
 * ============================================================================
 * COPY TO:  src/services/apiFetch.js
 *
 * Every module (Insurance, Patients, Scheduler, Users…) ends up calling this.
 * Three things happen here that used to be copy-pasted into every api file:
 *
 *   1. The bearer token and `credentials: 'include'` are added, so no screen
 *      has to think about auth headers.
 *   2. A 401 is answered by ONE refresh (services/tokenRefresh.js), then the
 *      request is retried once with the new token.
 *   3. If that refresh does not work, the session is reported ended — once —
 *      and the React side deals with it (see query/queryClient.js).
 *
 * So the order for any request is: send → 401 → refresh → send again → 401
 * again? then the session really is over. A screen never checks for 401 and
 * never refreshes anything.
 *
 * WHAT WE DO NOT DO
 *   We never read the server's error body and we never put the URL, the body
 *   or anything from it in a thrown message or a console line. Status codes
 *   only. That keeps PHI out of logs, Sentry, and toast text.
 * ============================================================================
 */
import { authStorage } from './authStorage'
import { getApiBase } from './apiConfig'
import { ensureCsrfToken, ensureFreshAccessToken, refreshCsrfToken, withRefreshRetry } from './tokenRefresh'

/*
 * The base URL is resolved lazily, per request, through services/apiConfig.js.
 * It used to be a module-level constant read straight out of import.meta.env,
 * which meant a missing variable produced requests to a bare path — and no
 * single place to explain why.
 */

/**
 * Transport errors. `status` is the HTTP code (0 when the network died).
 * `isUnauthorized` exists so callers read like English instead of `=== 401`.
 */
export class ApiError extends Error {
  constructor(status, fields, serverMessage, fieldErrors) {
    super(messageFor(status, fields))
    this.name = 'ApiError'
    this.status = status
    this.isUnauthorized = status === 401
    /** Field names the server rejected (from a 400 ProblemDetails `errors` map), e.g. ['startTime']. Never server text. */
    this.fields = Array.isArray(fields) ? fields : []
    /**
     * The API's own one-line reason, e.g. { message: "Email Already Exists" }.
     * Only a short, plain business sentence is kept (see readServerMessage);
     * anything that looks like a stack trace, a URL, an e-mail or an id is dropped.
     */
    this.serverMessage = serverMessage || ''
    /**
     * ProblemDetails `errors` map, one sanitised sentence per field, keyed by
     * camelCase field name — e.g. { email: 'The Email field is required.' }.
     * Lets forms show the server's validation text under the right box.
     */
    this.fieldErrors = fieldErrors && typeof fieldErrors === 'object' ? fieldErrors : {}
  }
}

/** "Email" / "$.Email" / "user.Email" → "email" (matches our form field names). */
const toFieldKey = key => {
  const last = String(key).replace(/^\$\.?/, '').split(/[.[]/).filter(Boolean).pop() || ''
  const clean = last.trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(clean)) return ''
  return clean.charAt(0).toLowerCase() + clean.slice(1)
}

/**
 * Reads the ProblemDetails `errors` map and keeps the first sentence per field
 * — only when it is a short, plain validation sentence (ASP.NET's
 * "The Email field is required." style). Anything else is dropped.
 */
async function readFieldErrors(response) {
  try {
    const body = await response.clone().json()
    const errors = body && typeof body === 'object' ? body.errors || body.Errors : null
    if (!errors || typeof errors !== 'object') return {}
    const out = {}
    for (const [key, value] of Object.entries(errors)) {
      const field = toFieldKey(key)
      if (!field || out[field]) continue
      const first = (Array.isArray(value) ? value : [value]).find(item => typeof item === 'string' && item.trim())
      if (!first) continue
      const text = first.replace(/\s+/g, ' ').trim()
      if (text.length > 160 || /https?:\/\/|\bat\s+\w+\.\w+|exception|stack|sql|\.cs:|@|\d{4,}|<\/?[a-z]+>|JSON value/i.test(text)) continue
      out[field] = /[.!?]$/.test(text) ? text : `${text}.`
    }
    return out
  } catch {
    return {}
  }
}

/**
 * Reads `{ message: "…" }` (or `{ Message }`, `{ error }`, `{ title }`) from a
 * failed response and returns it ONLY when it is a short, plain business
 * sentence. Everything else returns '' so the status-based copy is used.
 */
async function readServerMessage(response) {
  /* Accept only a short, plain business sentence — never a trace, URL, id… */
  const sanitize = raw => {
    if (typeof raw !== 'string') return ''
    const text = raw.replace(/\s+/g, ' ').trim().replace(/^"|"$/g, '')
    if (!text || text.length > 160) return ''
    if (/https?:\/\/|\bat\s+\w+\.\w+|exception|stack|sql|\.cs:|@|\d{4,}|<\/?[a-z]+>/i.test(text)) return ''
    return text
  }
  try {
    const rawBody = await response.clone().text()
    if (!rawBody) return ''
    /* 1. JSON: { message } / { Message } / { error } / { title } */
    try {
      const body = JSON.parse(rawBody)
      if (typeof body === 'string') return sanitize(body)
      if (!body || typeof body !== 'object') return ''
      return sanitize(body.message ?? body.Message ?? body.error ?? body.title)
    } catch {
      /* 2. Plain text: some endpoints answer e.g. "Same Diagnosis already exists." */
      return sanitize(rawBody)
    }
  } catch {
    return ''
  }
}

/**
 * ASP.NET answers a bad body with RFC 9110 ProblemDetails:
 *   { errors: { "$.startTime": ["The JSON value could not be converted…"] } }
 * We keep ONLY the field names (safe identifiers from the JSON path), never
 * the server's sentences, so the form can point at the right boxes.
 */
async function readRejectedFields(response) {
  try {
    const body = await response.clone().json()
    const errors = body && typeof body === 'object' ? body.errors : null
    if (!errors || typeof errors !== 'object') return []
    return [...new Set(Object.keys(errors).map(key => key.replace(/^\$\.?/, '').split(/[.[]/)[0].trim()).filter(key => /^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(key)))]
  } catch {
    return []
  }
}

/** A short, safe sentence per status. No server text is ever used here. */
function messageFor(status, fields) {
  if ((status === 400 || status === 422) && Array.isArray(fields) && fields.length) {
    return fields.length === 1 ? 'One field was rejected by the server. Please check it and try again.' : `${fields.length} fields were rejected by the server. Please check them and try again.`
  }
  if (status === 0) return "We couldn't reach the server. Check your connection and try again."
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return "We couldn't find that record."
  if (status === 409) return 'That record already exists.'
  if (status >= 500) return 'The server had a problem. Please try again.'
  return 'Something went wrong. Please try again.'
}

/* ─────────────────────────── the "session died" signal ──────────────────── */

/** Things that want to know when a session ended. The React app is one of them. */
const expiryListeners = new Set()

/** How long we wait for the redirect to finish before clearing anyway. */
const EXPIRY_REDIRECT_TIMEOUT_MS = 3000

/** One expiry at a time: five requests failing together must redirect once. */
let expiring = null

/**
 * Called when the session is over — after a 401 that a refresh could not fix.
 *
 * ORDER MATTERS: LOGIN FIRST, THEN CLEAR.
 * clearSession() empties the rights map. If that happens while a protected page
 * is on screen, the page sees "no rights" and the permission guard sends the
 * user to the no-permission page instead of the login page. So:
 *   1. tell the listeners (the app shell navigates to /auth/login) and wait for
 *      them to finish,
 *   2. only then clear the stored session — user, token, rights, CSRF token —
 *      so the next user never inherits the previous one's permissions.
 *
 * Single-flight, and safe to await. Always resolves.
 *
 * Exported so any transport with its own fetch (Insurance does) raises the same
 * event instead of inventing a second redirect.
 */
export function reportSessionExpired() {
  if (expiring) return expiring

  expiring = (async () => {
    let clearNow = true
    try {
      const pending = []
      for (const listener of expiryListeners) {
        try {
          pending.push(Promise.resolve(listener()))
        } catch {
          /* a broken listener must not break the redirect for the others */
        }
      }

      if (pending.length) {
        await Promise.race([
          Promise.allSettled(pending),
          new Promise(resolve => setTimeout(resolve, EXPIRY_REDIRECT_TIMEOUT_MS))
        ])
        /* let React commit the login screen and unmount the protected layout */
        await new Promise(resolve => setTimeout(resolve, 0))
      } else if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/auth/')) {
        /* Nobody is subscribed (the shell is not mounted). Hard-navigate; the
           page unload drops the in-memory session, so do not clear it first —
           that is exactly what would flash the no-permission page. */
        window.location.replace('/auth/login')
        clearNow = false
      }
    } finally {
      if (clearNow) authStorage.clearSession()
      expiring = null
    }
  })()

  return expiring
}

/**
 * Subscribe to "the session ended". Returns an unsubscribe function.
 * Only the app shell should need this — screens get the redirect for free.
 */
export function onSessionExpired(listener) {
  if (typeof listener !== 'function') return () => {}
  expiryListeners.add(listener)
  return () => expiryListeners.delete(listener)
}

/* ─────────────────────────────── the request ────────────────────────────── */

/**
 * @param {string} path    e.g. '/Insurance/GetInsuranceList' (leading slash optional)
 * @param {object} options fetch options — method, body, headers…
 * @returns {Promise<any>} parsed JSON, or null for an empty 204
 */
export async function apiFetch(path, options = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`

  /* Renew first if the token is inside its last minute. No network cost when it
     is healthy; it just saves the 401 round trip when it is not. */
  await ensureFreshAccessToken().catch(() => '')

  /* A write needs the request token. After a reload memory is empty, so this is
     the call that re-arms it (one GET, cached for the life of the page). */
  const method = String(options.method || 'GET').toUpperCase()
  const isWrite = method !== 'GET' && method !== 'HEAD'
  if (isWrite && !authStorage.getCsrfToken()) {
    await ensureCsrfToken().catch(() => '')
  }

  /*
   * `send` reads the token on every call, so the retry after a refresh goes out
   * with the NEW token. If it captured the token outside, the retry would
   * repeat the dead one and the refresh would look like it had failed.
   */
  const send = () => {
    const token = authStorage.getAccessToken()
    /*
     * The CSRF request token, on WRITES ONLY — and only ever read here for a
     * write, so a GET never ships a token it does not need.
     *
     * The server validates it against the SanoNodeApis-Csrf cookie, and the two
     * are DIFFERENT values — the cookie token is never a valid header. So this
     * comes from memory (minted by /auth/csrf-token at sign-in and on recovery)
     * and, after a reload, from the API's own antiforgery endpoint, fetched by
     * ensureCsrfToken() before we get here.
     */
    const csrf = isWrite ? authStorage.getCsrfToken() : ''
    return fetch(`${getApiBase()}${cleanPath}`, {
      ...options,
      // Cookies carry the refresh token, so they must always be sent.
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}),
        ...(options.headers || {})
      }
    })
  }

  let response
  try {
    response = await withRefreshRetry(send)
    if (isWrite && response.status === 403) {
      /*
       * A 403 on a WRITE is the CSRF pair, not a permission problem: the server
       * refused the request token, which is what it does when the token no
       * longer matches the cookie it holds (a rotated cookie, or a token that
       * never paired — see the note in tokenRefresh.ensureCsrfToken).
       *
       * Mint a fresh one and replay once. The retry is bounded: it happens only
       * if the mint actually produced a different token, so a server that
       * refuses every token gets one retry and then a real 403 error.
       */
      const before = authStorage.getCsrfToken()
      const fresh = await refreshCsrfToken()
      if (fresh && fresh !== before) response = await withRefreshRetry(send)
    }
  } catch (error) {
    /*
     * A missing API address is a build problem, not a network problem, and it
     * has an actionable message. Hand it up as itself so it is not buried as
     * "we couldn't reach the server".
     */
    if (error?.isConfigurationError) throw error
    // Offline, DNS failure, CORS — or a refresh that never reached the server.
    // Nothing to leak, nothing to log, and the session is NOT cleared: being
    // offline is not being signed out.
    throw new ApiError(0)
  }

  if (response.status === 401) {
    /* One refresh already happened inside withRefreshRetry. A second 401 means
       the refresh session is over too. */
    await reportSessionExpired()
    throw new ApiError(401)
  }

  if (!response.ok) {
    const fields = response.status === 400 || response.status === 422 ? await readRejectedFields(response) : []
    const serverMessage = response.status >= 500 ? '' : await readServerMessage(response)
    const fieldErrors = fields.length ? await readFieldErrors(response) : {}
    throw new ApiError(response.status, fields, serverMessage, fieldErrors)
  }

  // A 204 means "done, nothing to say". Reading it as JSON would throw.
  if (response.status === 204) return null

  try {
    return await response.json()
  } catch {
    return null
  }
}

/** Shorthand helpers, so api files read like a list of endpoints. */
export const apiGet = (path) => apiFetch(path, { method: 'GET' })

export const apiPost = (path, body) =>
  apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}) })

/*
 * Re-exported so a module transport has ONE import to add:
 *
 *     import { reportSessionExpired, withRefreshRetry } from '../../services/apiFetch'
 *
 * The refresh itself still lives in tokenRefresh.js. This is a doorway, not a
 * second implementation.
 */
export { withRefreshRetry, ensureFreshAccessToken, ensureTokenReady, ensureCsrfToken } from './tokenRefresh'

export default apiFetch
