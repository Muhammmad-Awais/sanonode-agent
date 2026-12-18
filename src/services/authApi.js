/**
 * authApi.js — sign in, sign out, and the passkey dance.
 * ============================================================================
 * COPY TO:  src/services/authApi.js   (replaces the current file)
 *
 * WHAT CHANGED AGAINST THE CURRENT FILE
 *   1. It no longer keeps its own copy of the refresh logic. The old file had a
 *      `refreshSubscribers` queue whose promises were never rejected when the
 *      refresh failed — those callers waited forever. Refreshing is now
 *      services/tokenRefresh.js, single-flight, one implementation.
 *   2. The refresh call now sends `X-CSRF-TOKEN`. The API protects
 *      cookie-authenticated endpoints with the antiforgery pair, so a refresh
 *      without the header is answered 403 and the user is signed out.
 *   3. Logout sends the bearer token AND the CSRF token, and clears the local
 *      session in a `finally` — the server revokes the refresh session, and if
 *      that call fails the browser still must not stay signed in.
 *   4. No token is written to localStorage. See services/authStorage.js.
 *
 * WHAT IS DELIBERATELY NOT HERE
 *   Any UI. Any navigation. Any wording a component should own. A failed login
 *   is the one place the server's own sentence is useful ("Invalid password",
 *   "Account locked"), so that one message is read — capped at 200 characters —
 *   and nothing else from any body ever is.
 * ============================================================================
 */
import { authStorage } from './authStorage'
import { getApiBase } from './apiConfig'
import { AUTH_ENDPOINTS, ensureCsrfToken, refreshAccessToken } from './tokenRefresh'

/**
 * How long logout may wait for the server before giving up.
 *
 * The local clear must not depend on the network, and the user must not stare at
 * a spinner because the API is slow. Five seconds is long enough for a healthy
 * round trip and short enough to stay invisible.
 */
const LOGOUT_TIMEOUT_MS = 5_000

/* One resolver for the whole app — see services/apiConfig.js. */
function apiBase() {
  return getApiBase()
}

/** One error type for every auth call. Carries the status, never a body. */
export class AuthError extends Error {
  constructor(status, message) {
    super(message || messageFor(status))
    this.name = 'AuthError'
    this.status = status
    this.isNetworkError = status === 0
    this.isUnauthorized = status === 401
  }
}

function messageFor(status) {
  if (status === 0) return "We couldn't reach the server. Check your connection and try again."
  if (status === 401) return 'Your email or password is incorrect.'
  if (status === 403) return "You don't have permission to sign in."
  if (status === 429) return 'Too many attempts. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Unable to sign in. Please try again.'
}

/**
 * The server's own words, for the login screen only, capped so a stray stack
 * trace cannot become a toast. Used by login and nothing else.
 */
async function readLoginMessage(response) {
  try {
    const body = await response.json()
    const message = body?.message || body?.title || body?.error || ''
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 200)
  } catch {
    /* unreadable body — fall through to the generic sentence */
  }
  return ''
}

/* ──────────────────────── password recovery ──────────────────────────────
 * Three unauthenticated POSTs, all keyed on `userName`:
 *
 *   POST /auth/sendOtp              { userName }
 *        → { success, message }            "OTP sent successfully to your registered email."
 *
 *   POST /auth/verifyOtp            { userName, otp }
 *        → { success, message, userName }  "OTP verified successfully."
 *
 *   POST /auth/resetForgotPassword  { userName, currentPassword, newPassword, resetPassword }
 *        → { userName, … }
 *
 * NOTES THE UI DEPENDS ON
 *   · The server remembers, on its side, that this user verified an OTP. The
 *     reset call must NOT resend the code — doing so is answered with
 *     “Invalid OTP code.”, because the code is single-use.
 *   · `currentPassword` is required by the request shape but IGNORED when
 *     `resetPassword: true` — the caller has forgotten it by definition. We
 *     send an empty string.
 *   · The responses above are the only place the server's wording is useful
 *     (“Invalid OTP code.”, “User not found.”), so it is read — capped at 200
 *     characters — and nothing else from the body is trusted.
 */

/** The server's own sentence for a recovery step, capped so it cannot wreck a layout. */
function readRecoveryMessage(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const message = payload.message ?? payload.title ?? payload.detail ?? payload.error ?? ''
  return typeof message === 'string' ? message.trim().slice(0, 200) : ''
}

function recoveryMessageFor(status) {
  if (status === 0) return "We couldn't reach the server. Check your connection and try again."
  if (status === 400 || status === 401) return 'That did not work. Please check the details and try again.'
  if (status === 403) return "You don't have permission to reset this password."
  if (status === 404) return 'We could not find an account with those details.'
  if (status === 429) return 'Too many attempts. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

/**
 * One POST for a recovery step. Same transport rules as login: no bearer
 * token, cookies allowed (the API may keep the verification flag in one),
 * no store, no referrer. A body of `{ success: false }` with a 200 is still a
 * failure — it becomes an AuthError carrying the server's message.
 */
async function postRecovery(path, body) {
  const base = apiBase()
  if (!base) throw new AuthError(0)

  let response
  try {
    response = await fetch(`${base}${path}`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body ?? {})
    })
  } catch {
    throw new AuthError(0)
  }

  const payload = await response.json().catch(() => null)

  /* A bare string body is this API's other way of saying "no": see the note in
     postSignedIn. The sentence wins; the flow surfaces it verbatim. */
  const stringBody = typeof payload === 'string' ? payload.trim().slice(0, 200) : ''
  const serverSays = stringBody || readRecoveryMessage(payload)

  if (!response.ok) {
    throw new AuthError(response.status, serverSays || recoveryMessageFor(response.status))
  }
  if (payload && payload.success === false) {
    throw new AuthError(response.status === 200 ? 400 : response.status, serverSays || recoveryMessageFor(400))
  }

  /* An empty 200 is only a success if the server said so; anything else is a
     response we cannot read, and the screen should say so rather than pretend. */
  if (stringBody) throw new AuthError(400, stringBody)
  if (!payload || typeof payload !== 'object') {
    throw new AuthError(response.status, 'The server sent an unreadable response. Please try again.')
  }

  return payload
}

/** Step 1 — ask the server to email a one-time code. */
async function sendOtp({ userName } = {}) {
  const cleanUserName = typeof userName === 'string' ? userName.trim() : ''
  if (!cleanUserName) throw new AuthError(400, 'Enter your username first.')
  return postRecovery(AUTH_ENDPOINTS.sendOtp, { userName: cleanUserName })
}

/** Step 2 — check the code. The server keeps the “verified” flag it sets here. */
async function verifyOtp({ userName, otp } = {}) {
  const cleanUserName = typeof userName === 'string' ? userName.trim() : ''
  const cleanOtp = typeof otp === 'string' ? otp.replace(/\D/g, '').slice(0, 6) : ''
  if (!cleanUserName) throw new AuthError(400, 'Enter your username first.')
  if (cleanOtp.length !== 6) throw new AuthError(400, 'Enter the 6-digit code from your email.')
  return postRecovery(AUTH_ENDPOINTS.verifyOtp, { userName: cleanUserName, otp: cleanOtp })
}

/**
 * Step 3 — set the new password. The verified OTP is NOT resent.
 * `resetPassword: true` tells the API this is the forgot-password flow, which
 * is why `currentPassword` can be empty.
 */
async function resetForgotPassword({ userName, newPassword } = {}) {
  const cleanUserName = typeof userName === 'string' ? userName.trim() : ''
  const password = typeof newPassword === 'string' ? newPassword : ''
  if (!cleanUserName) throw new AuthError(400, 'Enter your username first.')
  if (!password) throw new AuthError(400, 'Enter a new password.')

  return postRecovery(AUTH_ENDPOINTS.resetForgotPassword, {
    userName: cleanUserName,
    /* Ignored by the server while `resetPassword` is true — the caller has
       forgotten the old password, which is the whole point of this flow. */
    currentPassword: '',
    newPassword: password,
    resetPassword: true
  })
}

/* ────────────────── signed-in password change (resetPassword) ────────────
 * POST /auth/resetPassword
 *
 *     { userName, currentPassword, newPassword, resetPassword }
 *  →  { success: true, message: "Current Password verified successfully" }
 *
 * THE FLAG. The API contract for this call is `resetPassword: true`, and the
 * server still answers "Current Password verified successfully" — so on this
 * endpoint `true` does NOT mean "ignore the old password". It marks the request
 * as a password-reset operation; the real current password is sent alongside it
 * and is checked. The forgot-password path sends the same value to the same
 * endpoint (with an empty currentPassword) and reaches the same handler.
 *
 *     resetPassword: true    a password reset; currentPassword is verified when
 *                            one is supplied
 *
 * If a future backend flips that meaning, the constant below is the only place
 * to change — the body builder reads it, nothing else in the app hard-codes it.
 *
 * UNLIKE the recovery calls, this one is AUTHENTICATED: bearer token, CSRF
 * request token, cookies. A 403 is treated as a stale CSRF pair and retried
 * once, exactly as logout does, because an antiforgery mismatch would otherwise
 * reach the user as "wrong current password".
 */

/** true = the documented contract for this endpoint. See the note above. */
const RESET_PASSWORD_FLAG = true

/** Long enough for a slow round trip, short enough that a hung API is visible. */
const CHANGE_PASSWORD_TIMEOUT_MS = 20_000

function signedInMessageFor(status) {
  if (status === 0) return "We couldn't reach the server. Check your connection and try again."
  if (status === 400) return 'Your current password is incorrect.'
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to change this password."
  if (status === 404) return 'We could not find that account.'
  if (status === 409) return 'That password cannot be used. Choose a different one.'
  if (status === 429) return 'Too many attempts. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

/**
 * One authenticated JSON POST. Same body-reading rules as the recovery calls:
 * the server's own sentence wins (capped at 200 characters), `{ success: false }`
 * with a 200 is a failure, and an unreadable body is reported rather than
 * treated as success.
 */
async function postSignedIn(path, body) {
  const base = apiBase()
  if (!base) throw new AuthError(0)

  const token = authStorage.getAccessToken()
  if (!token) throw new AuthError(401, 'Your session has expired. Please sign in again.')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHANGE_PASSWORD_TIMEOUT_MS)

  const send = requestToken =>
    fetch(`${base}${path}`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(requestToken ? { 'X-CSRF-TOKEN': requestToken } : {})
      },
      body: JSON.stringify(body ?? {})
    }).catch(() => null)

  try {
    let requestToken = authStorage.getCsrfToken() || ''
    let response = await send(requestToken)
    if (!response) throw new AuthError(0)

    /* 403 on a JSON POST is the antiforgery pair, not the payload. Mint a fresh
       one and try exactly once. */
    if (response.status === 403) {
      const fresh = await ensureCsrfToken(undefined, { force: true }).catch(() => '')
      if (fresh && fresh !== requestToken) {
        requestToken = fresh
        const retried = await send(fresh)
        if (retried) response = retried
      }
    }

    const payload = await response.json().catch(() => null)

    /*
     * A BARE STRING BODY.
     *
     * This API answers some failures with a JSON string rather than an object:
     *
     *     HTTP 200
     *     "UserName is not correct"
     *
     * The documented success shape is { success, message }, so a bare string is
     * never a success — it is the server's complaint, and the user must see it
     * as written instead of "The server sent an unreadable response."
     *
     * Observed on 2026-11-12: POST /auth/resetPassword with the account's EMAIL
     * in `userName` → 200 “UserName is not correct”. The endpoint wants the
     * login name (e.g. `john123`), not the email address.
     */
    const stringBody = typeof payload === 'string' ? payload.trim().slice(0, 200) : ''
    const serverSays = stringBody || readRecoveryMessage(payload)

    if (!response.ok) {
      throw new AuthError(response.status, serverSays || signedInMessageFor(response.status))
    }
    if (payload && payload.success === false) {
      throw new AuthError(response.status === 200 ? 400 : response.status, serverSays || signedInMessageFor(400))
    }
    if (stringBody) {
      throw new AuthError(400, stringBody)
    }
    if (!payload || typeof payload !== 'object') {
      throw new AuthError(response.status, 'The server sent an unreadable response. Please try again.')
    }

    return payload
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Change the password of the signed-in user.
 *
 * The session is NOT touched: the access token stays valid, and if the server
 * decides a password change ends other sessions, the first 401 that comes back
 * goes through the app's normal sign-out path.
 *
 * @param {{ userName: string, currentPassword: string, newPassword: string }} args
 * @returns the server body, e.g. { success: true, message: '…' }
 */
async function resetPassword({ userName, currentPassword, newPassword } = {}) {
  const cleanUserName = typeof userName === 'string' ? userName.trim() : ''
  const current = typeof currentPassword === 'string' ? currentPassword : ''
  const next = typeof newPassword === 'string' ? newPassword : ''

  /* Guards throw before any request — no half-filled call ever leaves the tab. */
  if (!cleanUserName) throw new AuthError(400, 'Enter your username first.')
  if (!current) throw new AuthError(400, 'Enter your current password.')
  if (!next) throw new AuthError(400, 'Choose a new password.')
  if (next === current) {
    throw new AuthError(400, 'Choose a password that is different from your current one.')
  }

  return postSignedIn(AUTH_ENDPOINTS.resetPassword, {
    userName: cleanUserName,
    currentPassword: current,
    newPassword: next,
    /* the documented value for this endpoint — see RESET_PASSWORD_FLAG above */
    resetPassword: RESET_PASSWORD_FLAG
  })
}

/* ─────────────────────────────── login ─────────────────────────────────── */

/**
 * Password sign-in. ONE request: the CSRF pre-call the old service made was
 * only needed because login used to demand a token it had not been given yet.
 * The response now carries the request token itself.
 *
 * @param {{ email: string, password: string }} credentials
 * @returns the public snapshot — user + rights. It contains no token.
 */
async function login({ email, password } = {}) {
  const base = apiBase()
  if (!base) throw new AuthError(0)

  const cleanEmail = typeof email === 'string' ? email.trim() : ''

  let response
  try {
    response = await fetch(`${base}${AUTH_ENDPOINTS.login}`, {
      method: 'POST',
      /* The refresh cookie is set by this response, so the browser must be
         allowed to store and resend cookies from here on. */
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ userName: cleanEmail, password: String(password || '') })
    })
  } catch {
    throw new AuthError(0)
  }

  if (!response.ok) {
    throw new AuthError(response.status, (await readLoginMessage(response)) || messageFor(response.status))
  }

  const payload = await response.json().catch(() => null)
  const saved = authStorage.saveSession(payload)

  /* No token, or a body we could not read: fail here rather than sending the
     user to a dashboard that will 401 on every request. */
  if (!saved) throw new AuthError(500, 'The login response could not be read.')

  /*
   * RE-ARM THE CSRF REQUEST TOKEN.
   *
   * The login body carries a `csrfToken` and the same response sets the
   * SanoNodeApis-Csrf cookie — but in the deployment we traced, that body token
   * did NOT validate against that cookie: the refresh endpoint answered
   * `400 invalid csrf token`, while a token minted by the antiforgery GET (one
   * call: body token + Set-Cookie together) was accepted every time.
   *
   * The antiforgery pair only validates when both halves come from the SAME
   * server call, so this is where we mint a correct one. It costs one anonymous
   * GET at sign-in and removes an entire class of "invalid csrf token" on the
   * first refresh or logout after it.
   *
   * `fallback` keeps the old behaviour for a build that does not expose the
   * endpoint: the body token is used, and whatever the API answers is the
   * answer. Nothing is invented.
   */
  await ensureCsrfToken(undefined, {
    force: true,
    fallback: authStorage.getCsrfToken()
  }).catch(() => '')

  return authStorage.getSnapshot()
}

/* ────────────────────────────── logout ─────────────────────────────────── */

/**
 * Sign out: revoke the refresh session on the server, then clear everything
 * locally — always, even when the request fails.
 *
 * The access JWT stays valid on the server until it expires (15 minutes): the
 * backend does not blacklist it. That is a known, accepted limitation and it is
 * why clearing local state matters more than the server call succeeding.
 */
async function logout() {
  /* A dead or missing access token must not cancel the logout. apiBase() throws
     when the API address is misconfigured; in that case there is no request to
     make and the local clear below is all that can happen. */
  let base = ''
  try {
    base = apiBase()
  } catch {
    base = ''
  }

  const token = authStorage.getAccessToken()

  /*
   * The request token, re-armed if this tab does not hold one (a reload wipes
   * memory, and the header must carry a request token — never the cookie's
   * value). Best effort: if the endpoint is unavailable we still send the
   * logout, because the cookie alone may be enough to revoke the session.
   */
  const csrf = authStorage.getCsrfToken() || (await ensureCsrfToken().catch(() => ''))

  /**
   * ONE POST /auth/logout, and what it carries:
   *
   *   credentials: 'include'   → the browser attaches SanoNodeApis-Refresh and
   *                              SanoNodeApis-Csrf. We never touch those values;
   *                              the cookie is the credential.
   *   Authorization: Bearer …  → the access JWT, when we still hold a live one.
   *   X-CSRF-TOKEN             → the request token login gave us, when we still
   *                              hold it (memory-only, so not after a reload).
   *
   * The server validates the CSRF pair, revokes the refresh session and clears
   * both cookies. That last part is why this call matters: clearing local state
   * alone would leave a valid refresh cookie in the browser, and the next page
   * load would silently sign the user straight back in.
   */
  const send = (withBearer, signal, requestToken = csrf) =>
    fetch(`${base}${AUTH_ENDPOINTS.logout}`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
      headers: {
        Accept: 'application/json',
        ...(withBearer && token ? { Authorization: `Bearer ${token}` } : {}),
        ...(requestToken ? { 'X-CSRF-TOKEN': requestToken } : {})
      }
    })

  try {
    if (base) {
      /* A logout that hangs must not hold the screen hostage. */
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS)
      try {
        let response = await send(true, controller.signal)

        /*
         * 401 means the access JWT had already expired. The refresh session is
         * still alive and is identified by the COOKIE, not by the bearer token,
         * so try once more with the cookie alone — that is the request that
         * actually revokes it. Exactly one retry, and only on 401.
         */
        if (response.status === 401) {
          response = await send(false, controller.signal).catch(() => response)
        }

        /*
         * 400 / 403 on a bodyless POST is the CSRF pair, not our payload — the
         * token we were holding was minted for a cookie the server no longer
         * has. Mint a fresh one and try once more, so a sign-out actually
         * revokes the refresh session instead of leaving a live cookie behind
         * that would sign the user straight back in on the next reload.
         */
        if (response.status === 400 || response.status === 403) {
          const fresh = await ensureCsrfToken(undefined, { force: true }).catch(() => '')
          if (fresh && fresh !== csrf) {
            response = await send(true, controller.signal, fresh).catch(() => response)
          }
        }

        if (!response.ok && import.meta.env?.DEV) {
          console.warn(
            `[auth] Logout returned ${response.status}. Local state is cleared, but the ` +
              'refresh session may still be alive on the server — the next reload could ' +
              'sign this user back in. Check the CSRF token and the refresh cookie path.'
          )
        }
      } finally {
        clearTimeout(timer)
      }
    }
  } catch {
    /* Network failure, timeout, or a misconfigured base. The local clear below is
       what actually signs the user out; never let it be skipped. */
  } finally {
    authStorage.clearSession()
  }

  return true
}

/* ────────────────────────────── refresh ────────────────────────────────── */

/**
 * Ask for a new access token. Delegates to the shared single-flight refresh, so
 * calling this from two places at once still produces one request.
 *
 * @returns {Promise<string>} the new token, or '' when the session is over
 */
function refresh() {
  return refreshAccessToken()
}

/* ────────────────────────────── CSRF ───────────────────────────────────── */

/*
 * The CSRF request token lives in memory and only in memory. It arrives in the
 * login (and passkey) response, it is sent back in `X-CSRF-TOKEN` on refresh and
 * logout, and it is gone when the tab is. Nothing fetches it.
 */

/** The CSRF request token we were given at login, or ''. Never a request. */
function getCsrfToken() {
  return authStorage.getCsrfToken() || ''
}

/* ───────────────────────────── passkeys ────────────────────────────────── */

/*
 * The WebAuthn calls are unchanged in substance: options → browser prompt →
 * verify. What changed is that both entry points now save through the same
 * authStorage, so a passkey sign-in produces exactly the same session as a
 * password sign-in — including the CSRF token the doc says must come back from
 * passkey login too. If a build omits it, refresh and logout go without the
 * header; nothing here fetches one.
 */
async function webauthnJson(path, body) {
  const base = apiBase()
  if (!base) throw new AuthError(0)

  const csrf = authStorage.getCsrfToken() || ''
  const token = authStorage.getAccessToken()

  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  }).catch(() => null)

  if (!response) throw new AuthError(0)
  if (!response.ok) throw new AuthError(response.status)
  return response.json().catch(() => null)
}

async function registerPasskey({ email, displayName } = {}) {
  const optionsResponse = await webauthnJson('/auth/passkeys/registration/options', {
    email,
    Email: email
  })

  const options = optionsResponse?.options || optionsResponse
  const credential = await startRegistration({ optionsJSON: options })
  if (!credential) throw new AuthError(400, 'Passkey registration was cancelled or failed.')

  return webauthnJson('/auth/passkeys/registration/verify', {
    email,
    displayName: displayName || email,
    DisplayName: displayName || email,
    credentialJson: JSON.stringify(credential),
    CredentialJson: JSON.stringify(credential)
  })
}

async function loginWithPasskey({ email } = {}) {
  const optionsResponse = await webauthnJson('/auth/passkeys/login/options', { email, Email: email })

  const options = optionsResponse?.options || optionsResponse
  const credential = await startAuthentication({ optionsJSON: options })
  if (!credential) throw new AuthError(400, 'Passkey authentication was cancelled or failed.')

  const payload = await webauthnJson('/auth/passkeys/login/verify', {
    email,
    Email: email,
    credentialJson: JSON.stringify(credential),
    CredentialJson: JSON.stringify(credential)
  })

  const saved = authStorage.saveSession(payload)
  if (!saved) throw new AuthError(500, 'The passkey response could not be read.')

  return authStorage.getSnapshot()
}

/**
 * Call this with the body of a successful SwitchPractice response.
 * The API returns a NEW access token in `Auth` because the practice claims
 * (practiceId, Provider_id, roleId) are baked into the JWT — keeping the old one
 * would leave the client reading another practice's data.
 *
 * @param {object} payload the switch response
 * @returns true when a new token was stored
 */
function applyPracticeSwitchToken(payload) {
  /* ── TEAM LEAD'S CHANGE, KEPT ─────────────────────────────────────────────
   * The response is { right, user, auth: { accessToken, expiresAt } }.
   * Rights are REPLACED, not merged: they belong to the practice just chosen,
   * and a merge would leave the sidebar showing the previous practice's menu.
   *
   * `applyPracticeSwitch` is the storage method added for exactly this. The
   * fallback keeps this file working against an authStorage that does not have
   * it yet — the two files can land in either order — and produces the previous
   * behaviour instead of throwing at runtime.
   */
  const saved =
    typeof authStorage.applyPracticeSwitch === 'function'
      ? authStorage.applyPracticeSwitch(payload)
      : authStorage.saveSession(payload)
  return Boolean(saved && authStorage.getAccessToken())
}

/* WebAuthn helpers are imported lazily so a password-only build does not pull
   the library into the login chunk until a passkey button is used. */
async function startRegistration(args) {
  const { startRegistration } = await import('@simplewebauthn/browser')
  return startRegistration(args)
}

async function startAuthentication(args) {
  const { startAuthentication } = await import('@simplewebauthn/browser')
  return startAuthentication(args)
}

export const authApi = {
  login,
  logout,
  refresh,
  getCsrfToken,
  registerPasskey,
  loginWithPasskey,
  applyPracticeSwitchToken,

  /* password recovery */
  sendOtp,
  verifyOtp,
  resetForgotPassword,

  /* password change while signed in */
  resetPassword,

  endpoints: AUTH_ENDPOINTS
}

export default authApi
