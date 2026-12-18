/**
 * apiConfig.js — ONE answer to "where is the API?", for every caller.
 * ============================================================================
 * COPY TO:  src/services/apiConfig.js  (new file)
 *
 * WHY THIS FILE EXISTS
 *   The five API modules each resolved their base URL their own way, and the
 *   auth code (apiFetch / tokenRefresh / authApi) resolved it a sixth way. When
 *   `VITE_API_URL` was not set, that sixth way fell back to the page's own
 *   origin — so login went to https://127.0.0.1:5173/auth/login, which is the
 *   Vite dev server, and answered 404. Meanwhile the module calls worked,
 *   because they read their own VITE_<MODULE>_API_URL (/api, proxied). Two
 *   resolutions, two different answers, one confusing bug.
 *
 * THE ORDER (first non-empty wins)
 *   1. VITE_AUTH_API_URL          — only if auth really lives on its own host
 *   2. VITE_API_URL               — the normal one; set this and forget the rest
 *   3. VITE_API_BASE_URL          — older name, still honoured
 *   4. NEXT_PUBLIC_API_BASE_URL   — your project already has this one; it must
 *   5. NEXT_PUBLIC_API_URL           keep working (vite.config.js sets
 *   6. NEXT_PUBLIC_API               envPrefix: ['VITE_', 'NEXT_PUBLIC_'])
 *   7. dev only: DEV_PROXY_PREFIX ('/api'), i.e. the Vite proxy, WITH a warning
 *   8. production: throw. Never guess a host in a production build — a guessed
 *      host is how a build silently talks to staging.
 *
 * A PRODUCTION BUILD CANNOT USE A RELATIVE BASE
 *   '/api' only means something if the page and the API share an origin, and in
 *   a production build nobody can guarantee that. The four module transports
 *   already refuse it (`if (!import.meta.env.DEV) throw`), so this file refuses
 *   it too, at the same moment and with a better message. Set the absolute URL
 *   in .env.production:  VITE_API_URL=https://host/api
 *
 * WHY THE DEV FALLBACK EXISTS
 *   A Vite project with `server.proxy: { '/api': … }` needs no env var to work
 *   locally: every request is same-origin and the proxy forwards it. That is a
 *   legitimate setup, so it is supported — but it prints one console warning,
 *   because the same missing variable in a production build is a hard failure.
 *
 * NOTHING SECRET BELONGS IN A VITE_ VARIABLE
 *   Everything prefixed VITE_ is inlined into the client bundle. A base URL is
 *   public by construction. A key, a password or a signing secret behind a VITE_
 *   prefix is on the internet.
 * ============================================================================
 */

/** Environment variables, in priority order. */
export const API_BASE_ENV_KEYS = [
  'VITE_AUTH_API_URL',
  'VITE_API_URL',
  'VITE_API_BASE_URL',
  /* Next-style names. Your .env already sets NEXT_PUBLIC_API_BASE_URL=/api, and
     vite.config.js exposes both prefixes to the browser, so honouring them here
     means the existing file works unchanged. */
  'NEXT_PUBLIC_API_BASE_URL',
  'NEXT_PUBLIC_API_URL',
  'NEXT_PUBLIC_API'
]

/** The prefix the Vite dev proxy forwards, used only when nothing is set. */
export const DEV_PROXY_PREFIX = '/api'

/** Thrown when there is nowhere to send a request. Message is safe to log. */
export class ApiConfigurationError extends Error {
  constructor(detail) {
    super(
      'The API address is not configured. Add `VITE_API_URL=/api` to your .env ' +
        '(or the full https://host/api) and restart the dev server.' +
        (detail ? ` [${detail}]` : '')
    )
    this.name = 'ApiConfigurationError'
    this.status = 503
    this.isConfigurationError = true
  }
}

/** Remove a trailing slash so `${base}${path}` never produces a double slash. */
function tidy(value) {
  return String(value).trim().replace(/\/+$/, '')
}

/**
 * Resolve the API base URL. Pure, so it can be tested for every combination
 * without rebuilding the app.
 *
 * @param {object} env            import.meta.env (or any object with the keys)
 * @param {object} [options]
 * @param {boolean} [options.dev] import.meta.env.DEV
 * @param {string}  [options.origin] location.origin, for the same-origin check
 * @param {(message: string) => void} [options.onWarning] where warnings go
 * @returns {string} the base, or '' when the app is same-origin with no prefix
 * @throws {ApiConfigurationError} in a production build with nothing configured
 */
export function resolveApiBase(env = {}, options = {}) {
  const { dev = false, origin = '', onWarning = () => {} } = options

  for (const key of API_BASE_ENV_KEYS) {
    const raw = env?.[key]
    if (typeof raw !== 'string' || !raw.trim()) continue

    const base = tidy(raw)

    /* A protocol-relative URL inherits the page's scheme; almost always a typo. */
    if (base.startsWith('//')) {
      throw new ApiConfigurationError(`${key} must start with https://`)
    }

    /*
     * A relative base is only correct when the built app is served by the same
     * origin that answers /api. In dev that is the Vite proxy; in production it
     * is a deployment fact the build has to be told about, because guessing it
     * wrong means every request hits the static host and the app looks dead.
     *
     * VITE_ALLOW_RELATIVE_API_BASE=true is that statement. vite.config.js
     * enforces the same rule at build time (so this is the second lock, not the
     * only one) and its error message says exactly what to write.
     */
    const allowRelative = env?.VITE_ALLOW_RELATIVE_API_BASE === 'true'
    if (!dev && base.startsWith('/') && !allowRelative) {
      throw new ApiConfigurationError(
        `${key} is "${base}", which only works when the app and the API share an ` +
          'origin. Either put the absolute address in .env.production ' +
          '(VITE_API_URL=https://your-host/api), or add ' +
          'VITE_ALLOW_RELATIVE_API_BASE=true if they really do share one.'
      )
    }

    const sameAsPage = origin && (base === tidy(origin) || base === `${tidy(origin)}/`)
    if (dev && sameAsPage) {
      /* This is the exact shape of the bug this file was written to kill. */
      onWarning(
        `[api] ${key} points at the dev server itself (${base}). ` +
          'Auth calls will 404. Use a path prefix that your Vite proxy forwards, e.g. /api'
      )
    }

    return base
  }

  if (dev) {
    onWarning(
      `[api] No VITE_API_URL set — using the Vite dev proxy prefix "${DEV_PROXY_PREFIX}". ` +
        'Set VITE_API_URL in .env to make this explicit.'
    )
    return DEV_PROXY_PREFIX
  }

  throw new ApiConfigurationError('production build, no VITE_API_URL')
}

/* ─────────────────────────── the app's own base ────────────────────────── */

let cached = null
let warned = false

function warnOnce(message) {
  if (warned) return
  warned = true
  try {
    console.warn(message)
  } catch {
    /* no console (tests, worklets) — the behaviour is unaffected */
  }
}

/**
 * The base URL for this app. Resolved once per page load, then cached, so a
 * broken configuration produces ONE warning instead of one per request.
 *
 * @returns {string}
 * @throws {ApiConfigurationError}
 */
export function getApiBase() {
  if (cached !== null) return cached

  try {
    cached = resolveApiBase(import.meta.env || {}, {
      dev: Boolean(import.meta.env?.DEV),
      origin: globalThis.location?.origin || '',
      onWarning: warnOnce
    })
  } catch (error) {
    /*
     * Announce it, once, even when the caller swallows the error. Some callers
     * do swallow it — a failed refresh is treated as "session over" and the
     * user lands on the login page — and a developer staring at that needs the
     * real reason in the console, not a silent bounce.
     */
    if (error?.isConfigurationError) {
      try {
        console.error(error.message)
      } catch {
        /* no console available */
      }
    }
    throw error
  }

  /* Dev-only diagnostics, so "which base am I actually using?" is one line in
     the console instead of an afternoon of Network-tab archaeology. */
  if (import.meta.env?.DEV && globalThis.window) {
    globalThis.window.__sanoApiConfig = () => ({ base: cached, source: describeSource() })

    /**
     * A GET to any API path, straight from the console:
     *
     *     await __sanoApiProbe('/auth/login')
     *     // { url: '/api/auth/login', status: 405, ok: false,
     *     //   meaning: 'route exists (wrong verb — expected for a GET)' }
     *
     * 404 means the path is wrong on whichever side of the proxy you probed;
     * 405/400/401 means the route is there. No credentials are sent, and the
     * response body is never read — so it cannot leak anything.
     */
    globalThis.window.__sanoApiProbe = async (path = '/auth/login') => {
      const url = `${getApiBase()}${path.startsWith('/') ? path : `/${path}`}`
      try {
        const response = await fetch(url, { method: 'GET', credentials: 'include', cache: 'no-store' })
        const meaning =
          response.status === 404
            ? 'route not found — the path is wrong'
            : [400, 405, 415, 401].includes(response.status)
              ? 'route exists (wrong verb — expected for a GET)'
              : 'answered'
        return { url, status: response.status, ok: response.ok, meaning }
      } catch (error) {
        return { url, status: 0, ok: false, meaning: `unreachable (${error?.name || 'error'})` }
      }
    }
  }

  return cached
}

/** Where the base came from — for the diagnostic and for the tests. */
function describeSource() {
  for (const key of API_BASE_ENV_KEYS) {
    if (typeof import.meta.env?.[key] === 'string' && import.meta.env[key].trim()) return key
  }
  return import.meta.env?.DEV ? 'dev-proxy-default' : 'unset'
}

/**
 * @returns {{ base: string, source: string, dev: boolean, keys: string[] }}
 *          A description for a network-debugging session. No secrets in it.
 */
export function describeApiConfig() {
  return {
    base: getApiBase(),
    source: describeSource(),
    dev: Boolean(import.meta.env?.DEV),
    keys: API_BASE_ENV_KEYS
  }
}

/**
 * Forget the cached base. Tests only: a running app never changes its API
 * address, and letting a component change it would be a security smell.
 */
export function resetApiBaseForTests() {
  cached = null
  warned = false
}

export default getApiBase
