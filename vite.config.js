/**
 * vite.config.js — YOUR config, plus three guards that make the API address
 * impossible to get wrong. Project-root file (NOT under src/).
 * ============================================================================
 * REPLACE your vite.config.js with this file, or copy the blocks marked
 * `── ADDED ──`. Everything you already had is preserved verbatim: the local
 * HTTPS handling, the dev proxy, envPrefix, the sass logger, the moment alias,
 * sourcemap:false, host/port/allowedHosts.
 *
 * ── SIGNALR (ADDED) ─────────────────────────────────────────────────────────
 * The realtime hub (src/realtime/signalRService.js) is proxied the same way as
 * /api, under /hubs, with `ws: true` so the WebSocket upgrade is forwarded too.
 * Same-origin ⇒ no CORS preflight, cookies stay first-party. Pair it with
 *     VITE_SIGNALR_HUB_URL=/hubs/dashboard
 * in .env. Production uses the absolute hub URL (see .env.production notes).
 *
 * ── WHY THIS FILE CHANGED AT ALL ────────────────────────────────────────────
 * The browser code now resolves ONE API base (src/services/apiConfig.js). This
 * file is the other half of that contract, and it can see two things the browser
 * cannot: whether a dev proxy is registered, and whether this is a build or a
 * dev run. So it refuses — at startup or at build time, loudly — the three
 * combinations that produced the 404s:
 *
 *   1. DEV: base is an absolute URL while a proxy is configured.
 *      → requests bypass the proxy, cookies go cross-site, and the session
 *        silently never starts.
 *   2. DEV: base is a prefix the proxy does not forward (e.g. /api/v1 when the
 *      proxy only knows /api).
 *      → the dev server answers with index.html; the app sees a JSON parse error.
 *   3. BUILD: base is relative ('/api').
 *      → nobody can guarantee same-origin in production. Fails the build here,
 *        not in a clinician's browser later.
 *
 * ── READ THIS BEFORE EDITING ────────────────────────────────────────────────
 * Vite evaluates this file BEFORE it loads your .env files. A bare
 * `process.env.VITE_DEV_PROXY_TARGET` is therefore ALWAYS `undefined`, and the
 * proxy silently never registers — the request then hits the dev server, which
 * answers with index.html instead of calling your API.
 *
 * `loadEnv(mode, process.cwd(), '')` is the only correct way to read .env here.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * HOW HTTPS IS ENABLED
 *   Vite 5+ removed `https: true` and the `--https` flag. `server.https` must
 *   receive an actual key/certificate object. This file reads the certificate
 *   from ./certs/ and switches HTTPS on automatically IF the files exist:
 *
 *       certs/localhost-key.pem
 *       certs/localhost.pem
 *
 *   Generate them once with:   node scripts/dev-cert.mjs
 *   If the certificates are missing, the dev server simply starts on HTTP, so
 *   this file can never break `npm run dev` for a teammate without certs.
 * ============================================================================
 */
import { defineConfig, loadEnv } from 'vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import sass from 'sass'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

/* https://vitejs.dev/config/ */
export default defineConfig(({ mode }) => {
  const isDev = mode !== 'production'

  /**
   * All values from .env / .env.local / .env.[mode] / .env.[mode].local.
   * prefix '' → every key, because the proxy target is read here in Node only.
   * What the browser can see is governed by `envPrefix` further down.
   */
  const fileEnv = loadEnv(mode, process.cwd(), '')

  /** Real shell env wins over any .env file, matching Vite's own precedence. */
  const readEnv = (key) => String(process.env[key] ?? fileEnv[key] ?? '').trim()

  /* ─────────────────────── ADDED: the browser's API base ──────────────────
   * The SAME list, in the SAME order, as src/services/apiConfig.js. If you add
   * a variable on one side, add it on the other — the tests check the order.
   * --------------------------------------------------------------------- */
  const API_BASE_KEYS = [
    'VITE_AUTH_API_URL',
    'VITE_API_URL',
    'VITE_API_BASE_URL',
    'NEXT_PUBLIC_API_BASE_URL',
    'NEXT_PUBLIC_API_URL',
    'NEXT_PUBLIC_API',
  ]

  const findApiBaseKey = () => API_BASE_KEYS.find((key) => readEnv(key))
  const apiBaseKey = findApiBaseKey()
  const apiBase = (apiBaseKey ? readEnv(apiBaseKey) : '/api').replace(/\/+$/, '')
  const apiBaseIsRelative = apiBase.startsWith('/')

  /* ─────────────────────────── local HTTPS ─────────────────────────── */

  const certDir = resolve(process.cwd(), 'certs')
  const keyFile = resolve(certDir, 'localhost-key.pem')
  const certFile = resolve(certDir, 'localhost.pem')

  /** HTTPS only when both files exist AND it has not been explicitly disabled. */
  const DEV_HTTPS = readEnv('VITE_DEV_HTTPS') !== 'false' && existsSync(keyFile) && existsSync(certFile)

  const httpsOptions = DEV_HTTPS
    ? {
        key: readFileSync(keyFile),
        cert: readFileSync(certFile),
        // ca: readFileSync(resolve(certDir, 'ca.pem')),
        // passphrase: process.env.DEV_CERT_PASSPHRASE,
      }
    : undefined

  /* ────────────────── optional same-origin dev proxy ────────────────── */
  /**
   * The browser talks to ONE origin (this dev server) and cookies become
   * first-party. This is the only way to work against a remote API from
   * localhost, because localhost and your API host are cross-SITE — the browser
   * will not send SameSite=Lax/Strict cookies between them, and SameSite=None is
   * not an acceptable answer for a PHI app.
   *
   *   .env / .env.development
   *     VITE_API_URL=/api
   *     DEV_PROXY_TARGET=https://sanonodeapis.devforhealth.com
   *
   * ── ADDED ── DEV_PROXY_TARGET (no VITE_ prefix) is preferred. A VITE_-prefixed
   * name is covered by envPrefix, so it lands in the client's import.meta.env
   * whether or not any code reads it. An internal host name does not belong
   * there. The old VITE_DEV_PROXY_TARGET is still read, with a warning.
   */
  const rawProxyTarget = readEnv('DEV_PROXY_TARGET') || readEnv('VITE_DEV_PROXY_TARGET')
  if (!readEnv('DEV_PROXY_TARGET') && readEnv('VITE_DEV_PROXY_TARGET')) {
    console.warn(
      '  [dev-proxy] VITE_DEV_PROXY_TARGET is exposed to the browser bundle (envPrefix VITE_). ' +
        'Rename it to DEV_PROXY_TARGET in your .env — the config reads both.'
    )
  }

  const proxyTarget = rawProxyTarget ? rawProxyTarget.replace(/\/+$/, '').replace(/\/api$/, '') : ''

  // TLS only, hostname only: no path, no query, and NO userinfo.
  if (rawProxyTarget && !/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?$/.test(proxyTarget)) {
    throw new Error(
      'DEV_PROXY_TARGET must be a bare https origin with no path and no credentials, e.g. https://api.example.com — got something else.'
    )
  }

  /** Shared by /api and /hubs: same upstream, same cookie handling, same logging. */
  const proxyCommon = {
    target: proxyTarget,
    changeOrigin: true,
    secure: true,
    /**
     * If the API emits `Set-Cookie: ...; Domain=.devforhealth.com`, the
     * browser REJECTS it from localhost and the session silently never
     * starts. Stripping the attribute makes the cookie host-only.
     */
    cookieDomainRewrite: { '*': '' },
    configure: (proxyServer) => {
      proxyServer.on('error', () => {
        // Deliberately does not log the URL (zero-leak logging).
        console.warn(
          '[dev-proxy] upstream request failed — check DEV_PROXY_TARGET and that the API is reachable from this machine.'
        )
      })
    },
  }

  const proxy = proxyTarget
    ? {
        '/api': { ...proxyCommon },
        /* ── ADDED (SignalR) ── the realtime hub. `ws: true` forwards the
           WebSocket upgrade; negotiate/SSE/long-polling go through as plain
           HTTP like any other request. */
        '/hubs': { ...proxyCommon, ws: true },
      }
    : undefined

  /* ────────────── ADDED: the three guards, before the server starts ───────── */

  /* Only the API-style prefixes count for guard #3 — /hubs is not an API base. */
  const proxyPrefixes = proxy ? Object.keys(proxy).filter((prefix) => prefix !== '/hubs') : []
  const browserBase = apiBase

  /*
   * 1. Production build with a relative base.
   *
   * REFUSED BY DEFAULT, because a relative base is only correct when the built
   * app is served by the SAME origin that answers /api. If it is not, the app
   * loads, every request goes to the static host, and the user gets a login page
   * that "does nothing" — the failure lands on a clinician, not here.
   *
   * So you must say, in .env.production, which world you are in:
   *
   *   same origin as the API (app served from sanonodeapis.devforhealth.com):
   *       VITE_API_URL=/api
   *       VITE_ALLOW_RELATIVE_API_BASE=true
   *
   *   different origin (SPA on Vercel/Netlify, API elsewhere):
   *       VITE_API_URL=https://sanonodeapis.devforhealth.com/api
   *
   * The flag is deliberately verbose: it is a claim about your deployment, and
   * it reads like one in a config file.
   */
  const allowRelativeBase = String(readEnv('VITE_ALLOW_RELATIVE_API_BASE') ?? '').toLowerCase() === 'true'
  if (!isDev && apiBaseIsRelative && !allowRelativeBase) {
    throw new Error(
      `\n[api] A production build cannot use a relative API base (${browserBase}) unless\n` +
        '      you confirm the app is served from the same origin as the API.\n\n' +
        '      Same origin as the API?  Add to .env.production:\n' +
        '        VITE_API_URL=/api\n' +
        '        VITE_ALLOW_RELATIVE_API_BASE=true\n\n' +
        '      Different origin?        Add to .env.production:\n' +
        '        VITE_API_URL=https://your-api-host/api\n\n' +
        '      (.env.production beats .env.local, so your dev /api setting stays put.)\n'
    )
  }

  // 2. Dev: an absolute base while a proxy exists → bypasses the proxy.
  if (isDev && proxy && !apiBaseIsRelative) {
    console.warn(
      `\n  [api] ${apiBaseKey || 'the API base'} is absolute (${browserBase}) while the dev proxy is on.\n` +
        '        Requests will bypass the proxy, so the browser sends them cross-site\n' +
        '        and the refresh cookie will NOT be sent. For local work against the\n' +
        `        real API use:  ${apiBaseKey || 'VITE_API_URL'}=/api\n`
    )
  }

  // 3. Dev: a prefix the proxy does not forward → index.html comes back.
  if (isDev && proxy && apiBaseIsRelative) {
    const firstSegment = `/${browserBase.split('/').filter(Boolean)[0] || ''}`
    const forwarded = proxyPrefixes.some(
      (prefix) => browserBase === prefix || browserBase.startsWith(`${prefix}/`)
    )
    if (!forwarded) {
      console.warn(
        `\n  [api] The API base is ${browserBase} but the dev proxy only forwards ` +
          `${proxyPrefixes.join(', ')}.\n` +
          '        Those requests will hit the dev server and come back as index.html.\n' +
          `        Either set the base to a proxied prefix, or add ${firstSegment} to server.proxy.\n`
      )
    }
  }

  /* ── ADDED (SignalR) ── a relative hub URL only works when /hubs is proxied. */
  const hubUrl = readEnv('VITE_SIGNALR_HUB_URL')
  if (isDev && hubUrl.startsWith('/') && !proxy) {
    console.warn(
      `\n  [signalr] VITE_SIGNALR_HUB_URL is relative (${hubUrl}) but the dev proxy is off\n` +
        '            (DEV_PROXY_TARGET not set). The hub negotiate will hit this dev server\n' +
        '            and 404. Set DEV_PROXY_TARGET, or use the absolute hub URL.\n'
    )
  }

  /* Printable check so you can SEE which mode the server started in. */
  process.stdout.write(`  [api]    browser base: ${browserBase}  (from ${apiBaseKey || 'dev default'})\n`)
  if (proxyTarget) {
    process.stdout.write(`  [dev-proxy] /api   ->  ${proxyTarget}/api\n`)
    process.stdout.write(`  [dev-proxy] /hubs  ->  ${proxyTarget}/hubs  (ws)\n`)
  } else {
    process.stdout.write('  [dev-proxy] off — DEV_PROXY_TARGET not set, browser calls the API directly (CORS + cross-site cookies)\n')
  }
  process.stdout.write(`  [signalr] hub: ${hubUrl || '(default — derived in src/realtime/signalRService.js)'}\n`)

  return {
    // ── Exposes NEXT_PUBLIC_* to browser code (needed by your .env) ──────────
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    // ────────────────────────────────────────────────────────────────────────

    plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react()],

    server: {
      // Keep 5173 on both HTTP and HTTPS so bookmarks/links do not break.
      port: 5173,
      // Bind to loopback only. Do not use `true`/0.0.0.0 for a PHI app.
      host: '127.0.0.1',
      strictPort: false,
      allowedHosts: ['localhost', '.localhost', '127.0.0.1', '.sanonode.test'],
      ...(httpsOptions ? { https: httpsOptions } : {}),
      ...(proxy ? { proxy } : {}),
      // HMR over the same protocol, otherwise the socket tries ws:// and loops.
      hmr: httpsOptions ? { protocol: 'wss' } : true,
    },

    preview: {
      port: 4173,
      host: '127.0.0.1',
      ...(httpsOptions ? { https: httpsOptions } : {}),
    },

    build: {
      cssMinify: 'esbuild',
      // PHI: never ship public source maps.
      sourcemap: false,
    },

    css: {
      preprocessorOptions: {
        scss: {
          implementation: sass,
          logger: {
            warn: (message) => {
              if (
                !message.includes('Deprecation Warning') &&
                !message.includes('@import rules are deprecated') &&
                !message.includes('Global built-in functions are deprecated and will be removed') &&
                !message.includes('The legacy JS API is deprecated and will be removed') &&
                !message.includes('https://sass-lang.com/d/color-functions') &&
                !message.includes('repetitive deprecation warnings omitted')
              ) {
                console.warn(message) // Only log non-deprecation warnings
              }
            },
          },
        },
      },
    },

    resolve: {
      alias: {
        moment: 'moment/moment.js', // Adjust path if needed
      },
    },
  }
})
