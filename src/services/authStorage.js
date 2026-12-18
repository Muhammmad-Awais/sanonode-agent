/**
 * authStorage.js — the signed-in session, kept in MEMORY and nowhere else.
 * ============================================================================
 * COPY TO:  src/services/authStorage.js   (replaces the current file)
 *
 * WHAT THIS FILE IS NOW
 *   The storage of record for: the access JWT, the CSRF request token, the
 *   `right` map from login, and the user object the UI displays.
 *
 *   It is a plain module with a module-level variable. A page refresh empties
 *   it, deliberately. Nothing here reads or writes localStorage, sessionStorage
 *   or a cookie — there is no `setItem` anywhere in this file, and the test
 *   suite greps the whole tree to keep it that way.
 *
 * WHY MEMORY AND NOT localStorage
 *   Anything in localStorage is readable by any script on the origin — one XSS
 *   and the attacker is a signed-in clinician until the token expires. In
 *   memory it dies with the tab. The session still survives a refresh, because
 *   the refresh token lives in an HttpOnly cookie that JavaScript cannot read
 *   (see services/tokenRefresh.js): on load we trade that cookie for a new
 *   access token instead of unsealing one we stored.
 *
 * WHAT READS THIS
 *   · the four module transports  — authStorage.getAccessToken()
 *   · services/apiFetch.js        — same
 *   · query/queryClient.js        — subscribe(), to re-arm the 401 latch
 *   · context/AuthContext.jsx     — getSnapshot(), for the React read path
 *
 *   Components must NOT call this file directly. They use useAuth(). A token
 *   that a component can reach is a token that ends up in props, in a Redux
 *   devtools panel, and in a screenshot of the console.
 *
 * THE ONE EXCEPTION TO "NO STORAGE"
 *   purgeLegacyStorage() deletes the old `sanonode_session` key from
 *   localStorage on load. Older builds of this app wrote the JWT there, so
 *   leaving it would keep a usable token on disk for anyone who ran the old
 *   version. Removal is the only localStorage operation in this file, and it
 *   is a delete, never a write.
 * ============================================================================
 */

/** What this store is, so a reviewer can check it without reading the file. */
export const STORAGE_POLICY = 'memory'

/**
 * Keys written by earlier builds. They held a full session — token included —
 * as JSON, and they are the reason this rewrite exists.
 */
const LEGACY_KEYS = [
  'sanonode_session',
  'sanonode_token',
  'sanonode_csrf',
  'sanonode_rights'
]

/** Subscribe list — AuthContext and queryClient. Notified on every change. */
const listeners = new Set()

/** THE session. `null` means signed out. Empty on every page load. */
let session = null

/**
 * Fields on the user object that must never leave this module through state, a
 * snapshot or a prop. The JWT is available to the transports via
 * getAccessToken() and to nobody else.
 */
const SECRET_USER_FIELDS = [
  'token',
  'accessToken',
  'password',
  'signbase64',
  'base64',
  'otpCode',
  'signUrl',
  /* The switch-practice / login body includes the bcrypt hash. It must never
     reach React state or a devtools panel. */
  'passwordHash',
  'otpExpiry'
]

/* ─────────────────────────────── helpers ───────────────────────────────── */

/**
 * The JWT payload, or null. Used only for `exp` — a client must never trust a
 * claim it decoded itself for anything but timing. The server validates the
 * signature on every request; we just want to know when to renew.
 */
function decodeJwtPayload(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return null

    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)

    let json
    if (typeof atob === 'function') {
      json = decodeURIComponent(
        atob(padded)
          .split('')
          .map(character => `%${`00${character.charCodeAt(0).toString(16)}`.slice(-2)}`)
          .join('')
      )
    } else {
      json = globalThis.Buffer?.from(padded, 'base64')?.toString('utf8')
    }

    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * The access token, from any of the shapes this API uses:
 *   login            → { user: { token }, right, csrfToken }
 *   refresh          → { accessToken }            (or the same shape as login)
 *   switch practice  → { Auth: '<jwt>' }
 * Accepting all of them here is what stops the app going to /login after a
 * successful refresh because a field moved.
 */
function readTokenFrom(value) {
  if (!value || typeof value !== 'object') return ''

  const candidates = [
    value.accessToken,
    value.token,
    value.Auth,
    value.auth?.accessToken,
    value.auth?.token,
    value.data?.accessToken,
    value.data?.token,
    value.user?.accessToken,
    value.user?.token
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return ''
}

/** The user object with every secret field removed. Safe for React state.
 *  Automatically extracts ProviderId / providerId from JWT payload if missing on user object. */
function publicUser(user, accessToken) {
  if (!user && !accessToken) return null
  const clean = user && typeof user === 'object' ? { ...user } : {}
  for (const field of SECRET_USER_FIELDS) delete clean[field]

  if (!clean.providerId && accessToken) {
    const payload = decodeJwtPayload(accessToken)
    const jwtProviderId = payload?.ProviderId ?? payload?.providerId ?? payload?.['http://schemas.microsoft.com/ws/2008/06/identity/claims/providerid']
    if (jwtProviderId) {
      clean.providerId = jwtProviderId
    }
  }
  return clean
}

/**
 * When this session ends: the server's own value when it sends one, otherwise
 * the JWT's `exp`. Zero clock skew here would be wrong — the browser and the
 * API disagree by seconds — so the transport refreshes a minute early instead
 * (see tokenRefresh.REFRESH_MARGIN_MS).
 */
function resolveExpiresAt(candidate, accessToken) {
  if (candidate) {
    const parsed = new Date(candidate)
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString()
  }

  const payload = decodeJwtPayload(accessToken)
  if (payload?.exp) {
    const parsed = new Date(Number(payload.exp) * 1000)
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString()
  }

  return null
}

/**
 * Turn a response body into the pieces we keep.
 *
 * THIS IS THE SHAPE THE API ACTUALLY RETURNS (confirmed against Swagger and a
 * live 200 from POST /api/auth/login):
 *
 *   {
 *     "user": {
 *       "accessToken": "eyJ…",                  ← the JWT, one level down
 *       "expiresAt": "2026-11-02T11:35:11.45Z", ← the server's own expiry
 *       "user": { "id": 1, "fullName": "Faisal", "email": "…",
 *                 "isActive": true, "defaultPracticeId": 1 }
 *     },
 *     "csrfToken": "CfDJ8…",                    ← top level
 *     "right": { "dashboard_view": true, … }    ← top level
 *   }
 *
 * Note the two levels: `user.accessToken` for the token, and `user.user` for the
 * profile. Reading `payload.user` as the profile would store an object whose
 * only meaningful fields are the token and the expiry, and every component that
 * reads `user.fullName` would render nothing.
 *
 * Other payloads this accepts, because they are what a refresh or a practice
 * switch returns: `{ accessToken }`, `{ user: { token } }`, `{ Auth: "…" }`.
 *
 * Returns null only when there is nothing usable at all — a partial payload is
 * fine, because a refresh legitimately contains no user and no rights.
 */
function normaliseIncoming(value) {
  if (!value || typeof value !== 'object') return null

  const accessToken = readTokenFrom(value)

  /* `value.user` is a wrapper here, and `value.user.user` is the profile. When a
     payload is flat (`{ user: { id, name } }`) the wrapper IS the profile. */
  const wrapper = value.user && typeof value.user === 'object' ? value.user : null
  const candidate = wrapper?.user && typeof wrapper.user === 'object' ? wrapper.user : wrapper

  /*
   * A refresh returns `{ user: { accessToken } }`: the wrapper with NO profile
   * inside it. Treating that as the profile would replace the signed-in user's
   * name, email and practice with an object holding nothing but a token — so a
   * profile is only a profile when it has at least one non-secret field.
   */
  const NON_PROFILE_FIELDS = [...SECRET_USER_FIELDS, 'expiresAt']
  const profile =
    candidate && Object.keys(candidate).some(key => !NON_PROFILE_FIELDS.includes(key))
      ? candidate
      : null

  const rights = value.right || value.Right || value.rights || value.data?.right || null
  const csrfToken = findCsrfToken(value)

  /* The server's expiry, wherever this build puts it. */
  /* switch-practice puts it at `auth.expiresAt`. */
  const expiresAt =
    value.expiresAt || wrapper?.expiresAt || value.auth?.expiresAt || value.data?.expiresAt || null

  /*
   * A payload carrying only a rights map is legitimate. Nothing in this client
   * sends one today, but a refresh response that adds `right` (§7 of
   * docs/REFRESH-TOKENS.md) would look exactly like this, and it must not be
   * rejected for having no token — saveSession() merges it over what it has.
   */
  const hasRights = Boolean(rights && typeof rights === 'object' && Object.keys(rights).length)
  if (!accessToken && !profile && !hasRights) return null

  return {
    accessToken,
    user: profile ? { ...profile } : null,
    right: rights && typeof rights === 'object' ? { ...rights } : null,
    csrfToken: typeof csrfToken === 'string' ? csrfToken : '',
    expiresAt: typeof expiresAt === 'string' ? expiresAt : null
  }
}

function notify() {
  const snapshot = authStorage.getSnapshot()
  for (const listener of listeners) {
    try {
      listener(snapshot)
    } catch {
      /* a broken listener must never break sign-in or sign-out */
    }
  }
}

/* ──────────────────────── legacy cleanup, once ─────────────────────────── */

/**
 * Delete anything an older build left behind. Called on module load.
 *
 * `sessionStorage` is swept too: a token in a second storage area is still a
 * token on disk, and a half-migrated app is worse than either design.
 *
 * @returns {string[]} the keys that were actually removed (used by the tests)
 */
export function purgeLegacyStorage() {
  const removed = []

  for (const area of ['localStorage', 'sessionStorage']) {
    let storage
    try {
      storage = globalThis[area]
      if (!storage) continue
    } catch {
      continue
    }

    for (const key of LEGACY_KEYS) {
      try {
        if (storage.getItem(key) == null) continue
        storage.removeItem(key)
        removed.push(`${area}:${key}`)
      } catch {
        /* private mode / disabled storage — nothing to clean */
      }
    }
  }

  return removed
}

/* Sweep on load: an old tab that is still running gets cleaned on next boot. */
purgeLegacyStorage()

/* ──────────────────────────────── the API ──────────────────────────────── */

/**
 * The CSRF request token, held outside the session.
 *
 * It has to live here rather than only inside `session` because of one ordering
 * fact: after a reload the token is obtained (from `GET /auth/csrf-token`) BEFORE
 * the refresh produces a session. A token stored "inside a session that does not
 * exist yet" would be silently dropped, and the refresh that follows would go out
 * without the header — the exact 403 this code exists to prevent.
 */
let csrfTokenMemory = ''

/**
 * The CSRF request token — the value the API returned in the LOGIN RESPONSE.
 *
 * It is deliberately NOT read from the `SanoNodeApis-Csrf` cookie, and that is
 * worth being precise about, because the two look interchangeable and are not:
 *
 *     cookie:  CfDJ8IVbtNMqQU1JlRJna9DL8UB_d6v6JpbGd-RGk4ZaBZHEotPjnZBrxzc_
 *     header:  CfDJ8IVbtNMqQU1JlRJna9DL8UDR_T6DzKLwRST7TyRhn7nostD2T3zk21sM
 *
 * Same encrypted key prefix, different payload. ASP.NET Core antiforgery keeps
 * two tokens — a cookie token and a request token — and validates the PAIR. The
 * cookie token is never a valid request token, so echoing the cookie in
 * `X-CSRF-TOKEN` fails validation by design. (Measured against the live API; the
 * backend team confirmed the two are checked separately.)
 *
 * So there is exactly one place this value may come from: the response body of
 * login (or of `GET /auth/csrf-token`, which issues a fresh pair). Both are
 * handled in services/tokenRefresh.js.
 */

/**
 * Pull the CSRF request token out of an auth payload, wherever a build puts it.
 *
 * Seen in the wild: `{ csrfToken }`, `{ csrf: { token } }`, `{ data: { csrfToken } }`.
 * Matching is by key name (`/csrf/i`) at up to three levels, so a shape change on
 * the server does not silently produce an empty header — the failure mode that
 * presents as a mystery 403 on refresh.
 */
function findCsrfToken(payload, depth = 0) {
  if (!payload || typeof payload !== 'object' || depth > 3) return ''

  for (const [key, value] of Object.entries(payload)) {
    if (typeof value === 'string' && value && /csrf/i.test(key) && key !== 'csrfCookie') {
      return value
    }
  }

  /* `{ csrf: { token: '…' } }` and `{ csrfToken: { token: '…' } }` */
  for (const [key, value] of Object.entries(payload)) {
    if (typeof value === 'string' || !value || !/csrf/i.test(key)) continue
    const nested = value.token || value.requestToken || value.value
    if (typeof nested === 'string' && nested) return nested
  }

  /* Deeper: data / Auth / result wrappers. */
  for (const key of ['data', 'auth', 'Auth', 'result', 'authentication', 'Authentication']) {
    const found = findCsrfToken(payload[key], depth + 1)
    if (found) return found
  }

  return ''
}

export const authStorage = {
  /* ── writing ─────────────────────────────────────────────────────────── */

  /**
   * Save what login / refresh / switch-practice returned, merged over what we
   * already have.
   *
   * Merging matters: a refresh response carries a new token and nothing else.
   * Overwriting the session with it would delete the user's rights and their
   * CSRF token, and the next save would 403.
   *
   * @param {object} value the response body
   * @param {{ replaceRights?: boolean }} [options]
   *        replaceRights: the payload's `right` map REPLACES the old one, and a
   *        payload with no rights clears it instead of keeping the old map.
   *        Use it for switch-practice: rights belong to the practice, so
   *        carrying the previous practice's rights over is a security bug, not
   *        a convenience.
   * @returns the stored session, or null when the payload is unusable.
   */
  saveSession(value, options = {}) {
    const incoming = normaliseIncoming(value)
    if (!incoming) return null

    const previous = session
    const user = incoming.user || previous?.user || null
    const accessToken = incoming.accessToken || previous?.accessToken || ''
    if (!accessToken) return null

    session = {
      user,
      accessToken,
      /* Never let a payload with no rights blank the rights we already have —
         except on a practice switch, where stale rights are the bug. */
      right: options.replaceRights ? incoming.right || {} : incoming.right || previous?.right || {},
      csrfToken: incoming.csrfToken || previous?.csrfToken || csrfTokenMemory || '',
      /* The server's `expiresAt` wins when it sends one: it is the authority,
         and it is immune to a browser clock that is a minute out. The JWT's
         `exp` claim is the fallback. */
      expiresAt: resolveExpiresAt(incoming.expiresAt, accessToken)
    }

    csrfTokenMemory = session.csrfToken || ''
    notify()
    return session
  },

  /**
   * Replace just the access token. Used after a refresh.
   *
   * NOT for switch-practice: that response carries a different `right` map for
   * the new practice, and this method keeps the old one. Use
   * applyPracticeSwitch() instead.
   *
   * @param {string} token    the new JWT
   * @param {{ csrfToken?: string }} [options] rotate the CSRF token too, if the
   *        response carried one
   */
  updateAccessToken(token, options = {}) {
    const next = typeof token === 'string' ? token.trim() : ''
    if (!next) return null

    session = {
      user: session?.user || null,
      accessToken: next,
      right: session?.right || {},
      csrfToken: typeof options.csrfToken === 'string' && options.csrfToken ? options.csrfToken : session?.csrfToken || '',
      expiresAt: resolveExpiresAt(null, next)
    }

    csrfTokenMemory = session.csrfToken || ''
    notify()
    return session
  },

  /**
   * Apply a switch-practice response: new JWT, new user profile AND the new
   * practice's rights, all in one write — so subscribers (the sidebar) are
   * notified once, with a consistent session.
   *
   * @returns the stored session, or null when the payload carried no token.
   */
  applyPracticeSwitch(payload) {
    return this.saveSession(payload, { replaceRights: true })
  },

  /**
   * Store a CSRF request token that arrived BEFORE any session exists — the
   * `GET /auth/csrf-token` call a reloaded tab makes. Safe to call at any time;
   * `saveSession()` adopts the value when the session is created.
   */
  saveCsrfToken(token) {
    const next = typeof token === 'string' ? token : ''
    if (!next) return csrfTokenMemory
    csrfTokenMemory = next
    if (session) {
      session = { ...session, csrfToken: next }
      notify()
    }
    return next
  },

  /**
   * Store a CSRF request token. The login response carries one; the refresh
   * response may carry a rotated one. A token that arrives from anywhere else
   * must go through here too, so there is still one source.
   */
  setCsrfToken(token) {
    if (typeof token !== 'string') return this.getCsrfToken()

    /*
     * MEMORY IS THE SOURCE, not a fallback beside it.
     *
     * This used to write only `session.csrfToken`, while `getCsrfToken()` falls
     * back to `csrfTokenMemory`. Clearing the token therefore did nothing: the
     * session said '' and the read returned the old value from memory, so a
     * request that had just been told its token was invalid was retried with
     * exactly that token. Both fields are written here, always.
     *
     * An empty string is a real instruction — clear it — and it happens when the
     * API rejects the pair and we are about to mint a new one.
     */
    csrfTokenMemory = token
    if (session) {
      session = { ...session, csrfToken: token }
      notify()
    }
    return token
  },

  /** Drop the token, the user, the rights AND the CSRF token. */
  clearSession() {
    csrfTokenMemory = ''
    if (!session) return
    session = null
    notify()
  },

  /* ── reading ─────────────────────────────────────────────────────────── */

  /** The whole session, token included. For transports and tests only. */
  getSession() {
    return session ? { ...session } : null
  },

  /** The user as the API sent it, minus every secret field. */
  getUser() {
    return publicUser(session?.user)
  },

  /** The bearer token, or null. This is the only way the JWT leaves the module. */
  getAccessToken() {
    return session?.accessToken || null
  },

  /**
   * The CSRF REQUEST token, from memory only. Never from the network, and NEVER
   * from the `SanoNodeApis-Csrf` cookie.
   *
   * The two are different halves of one antiforgery pair: the cookie token is
   * what the browser stores, the request token is what the server hands back in
   * a response body. Sending the cookie's own value in `X-CSRF-TOKEN` fails
   * validation — they are not interchangeable, and this module must not appear
   * to offer that shortcut. (An earlier version of this comment described a
   * cookie read that never existed in the code; it has been removed before
   * somebody implemented it.)
   *
   * Nothing is stored on disk and no request is made; this is a read.
   */
  getCsrfToken() {
    return session?.csrfToken || csrfTokenMemory || ''
  },

  /** The `right` map from login: { Patient_view: true, add_patient: true, … }. */
  getRights() {
    return session?.right ? { ...session.right } : {}
  },

  /**
   * Rights are flat booleans keyed by the API's own spelling, which is
   * inconsistent (`Patient_view`, `add_patient`, `Delete-insurance1`, `"1"`).
   * Exact match first, then case-insensitive. Never throws, never fetches.
   */
  hasRight(key) {
    const name = typeof key === 'string' ? key.trim() : ''
    if (!name || !session?.right) return false

    if (Object.prototype.hasOwnProperty.call(session.right, name)) {
      return session.right[name] === true
    }

    const lowered = name.toLowerCase()
    for (const [storedKey, value] of Object.entries(session.right)) {
      if (storedKey.toLowerCase() === lowered) return value === true
    }
    return false
  },

  /** Milliseconds until the access token expires. 0 when there is none. */
  getTokenTtlMs() {
    const expiresAt = session?.expiresAt
    if (!expiresAt) return 0
    const remaining = new Date(expiresAt).getTime() - Date.now()
    return remaining > 0 ? remaining : 0
  },

  /**
   * True when the token expires within `withinMs`. The transport uses this to
   * renew *before* sending, which saves a 401 round trip on every request that
   * lands in the last minute of a token's life.
   */
  isAccessTokenExpiring(withinMs = 60_000) {
    if (!session?.accessToken) return true
    const ttl = this.getTokenTtlMs()
    /* No readable `exp` — do not guess. The 401 path will cover it. */
    if (!ttl) return false
    return ttl <= withinMs
  },

  isSessionValid() {
    if (!session?.accessToken) return false
    const expiresAt = session?.expiresAt
    if (!expiresAt) return true
    return new Date(expiresAt).getTime() > Date.now()
  },

  getExpiresAt() {
    return session?.expiresAt || null
  },

  /** True when the signed-in user must change their password before entering the app. */
  mustResetPassword() {
    return mustResetPassword(session?.user)
  },

  /* ── subscription ────────────────────────────────────────────────────── */

  /** Subscribe to sign-in / sign-out. Returns an unsubscribe function. */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /**
   * A copy that is safe to hand to React state and to Context.
   * It contains no token — see SECRET_USER_FIELDS.
   */
  getSnapshot() {
    return {
      user: publicUser(session?.user, session?.accessToken),
      rights: session?.right ? { ...session.right } : {},
      isAuthenticated: Boolean(session?.accessToken),
      mustResetPassword: mustResetPassword(session?.user),
      expiresAt: session?.expiresAt || null
    }
  }
}

/**
 * True when the server requires this account to change its password before
 * accessing protected screens. Checks both `resetPassord` (the live API's
 * current spelling) and `resetPassword` (plus PascalCase variants).
 */
export function mustResetPassword(user) {
  if (!user || typeof user !== 'object') return false
  const isFlagTrue = value =>
    value === true || value === 1 || (typeof value === 'string' && value.trim().toLowerCase() === 'true')
  return (
    isFlagTrue(user.resetPassord) ||
    isFlagTrue(user.resetPassword) ||
    isFlagTrue(user.ResetPassord) ||
    isFlagTrue(user.ResetPassword)
  )
}

export default authStorage
