/* ══════════════════════════════════════════════════════════════════════════
   apiLogStore.js — app-wide API call recorder (diagnostics only)

   Design goals
   ────────────
   · ZERO changes to any existing api module. `window.fetch` ko ek dafa wrap
     karta hai, is liye patients, scheduler, provider scheduler, auth, users,
     topnav — jo bhi `fetch` se jata hai, khud record ho jata hai.
   · PII safe: body ki sirf SHAPE (key: type) rakhi jati hai, values kabhi
     nahi. Headers (Authorization / cookie / CSRF) bilkul record nahi hote.
   · Kabhi request ko fail nahi karta: har operation try/catch mein hai.
   · In-memory only (max 400 calls). Reload par khali.

   Use
   ───
     import { installApiLog } from '/src/components/api-log/apiLogStore'
     installApiLog()               // app boot par ek dafa (idempotent)

   Axios use ho raha ho to `installApiLog` kuch nahi karega — us case mein
   axios interceptors se `recordApiCall(...)` manually call karo (niche export
   hai). README mein example hai.
   ══════════════════════════════════════════════════════════════════════════ */

const LOG_LIMIT = 400

/* ── Speed bands (industry-standard API response-time thresholds) ──────────
   Total time = Network tab ka "Time" (TTFB + download).
     fast      < 100 ms     instant feel
     good      100–300 ms   normal CRUD
     slow      300–1000 ms  noticeable, optimize
     slowest   1000–3000 ms poor UX
     critical  >= 3000 ms   user churn / timeout risk
   Target: p95 < 500 ms. ───────────────────────────────────────────────── */
export const SPEED_BANDS = [
  { key: 'fast', label: 'Fast', short: 'Fast', max: 100, hint: 'under 100 ms — instant' },
  { key: 'good', label: 'Good', short: 'Good', max: 300, hint: '100–300 ms — acceptable' },
  { key: 'slow', label: 'Slow', short: 'Slow', max: 1000, hint: '300–1000 ms — optimize' },
  { key: 'slowest', label: 'Slowest', short: 'Slowest', max: 3000, hint: '1–3 s — poor UX' },
  { key: 'critical', label: 'Critical', short: 'Critical', max: Infinity, hint: '3 s+ — timeout risk' }
]

/** ms → band key. `null` jab call abhi khatam nahi hui. */
export function speedBand(ms) {
  const value = Number(ms)
  if (!isFinite(value) || value < 0) return null
  const band = SPEED_BANDS.find((item) => value < item.max)
  return band ? band.key : 'critical'
}

/** Band key → meta (colour class ke liye). */
export function bandMeta(key) {
  return SPEED_BANDS.find((item) => item.key === key) || null
}

/** Nearest-rank percentiles: { p50, p95, p99 }. Khali list → null values. */
export function percentiles(values) {
  const clean = (values || []).map(Number).filter((n) => isFinite(n)).sort((a, b) => a - b)
  if (!clean.length) return { p50: null, p95: null, p99: null, count: 0 }
  const at = (p) => {
    const rank = Math.ceil((p / 100) * clean.length) - 1
    return clean[Math.min(clean.length - 1, Math.max(0, rank))]
  }
  return { p50: at(50), p95: at(95), p99: at(99), count: clean.length }
}

const state = {
  entries: [],
  seq: 0,
  installed: false,
  /* response body sirf tab padhte hain jab log panel khula ho */
  capture: false
}

const listeners = new Set()

/* Notify batching: 40 calls ek saath aayen to 40 re-render na hon — ek hi. */
let emitTimer = null
function emitNow() {
  emitTimer = null
  const snapshot = state.entries
  listeners.forEach((listener) => {
    try {
      listener(snapshot)
    } catch {
      /* logging fail ho to app na ruke */
    }
  })
}

function emit() {
  if (emitTimer != null) return
  emitTimer = window.setTimeout(emitNow, 120)
}

/** Panel khula hai to hi response body padho (warna main thread par load). */
export function setApiLogDetailCapture(flag) {
  state.capture = Boolean(flag)
}

/** Store subscribe — returns unsubscribe. */
export function subscribeApiLog(listener) {
  listeners.add(listener)
  listener(state.entries)
  return () => listeners.delete(listener)
}

/** Current snapshot (newest first). */
export function snapshotApiLog() {
  return state.entries
}

/** Sab kuch clear. */
export function clearApiLog() {
  state.entries = []
  emit()
}

/* ── Shape (values nahi) ──────────────────────────────────────────────── */

const MAX_SHAPE_KEYS = 12

export function shapeOf(value, depth = 0) {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (Array.isArray(value)) {
    return value.length ? `array(${value.length}) of ${shapeOf(value[0], depth + 1)}` : 'array(0)'
  }
  const type = typeof value
  if (type !== 'object') return type
  if (value instanceof FormData) {
    const keys = []
    value.forEach((_v, k) => keys.push(k))
    return `FormData { ${keys.slice(0, MAX_SHAPE_KEYS).join(', ')} }`
  }
  if (value instanceof URLSearchParams) {
    return `URLSearchParams { ${[...value.keys()].slice(0, MAX_SHAPE_KEYS).join(', ')} }`
  }
  if (value instanceof Blob) return `Blob(${value.type || 'unknown'}${value.size ? `, ${value.size}B` : ''})`
  if (depth >= 2) return '{…}'
  const keys = Object.keys(value)
  if (!keys.length) return '{}'
  const head = keys
    .slice(0, MAX_SHAPE_KEYS)
    .map((key) => `${key}: ${shapeOf(value[key], depth + 1)}`)
  return `{ ${head.join(', ')}${keys.length > MAX_SHAPE_KEYS ? ', …' : ''} }`
}

function shapeOfBody(body) {
  if (body == null) return null
  if (typeof body !== 'object') return typeof body
  if (typeof body === 'string') {
    const text = body.trim()
    if (!text) return 'empty string'
    if (/^[[{]/.test(text)) {
      try {
        return shapeOf(JSON.parse(text))
      } catch {
        return `string(${text.length} chars)`
      }
    }
    return `string(${text.length} chars)`
  }
  return shapeOf(body)
}

/* ── Path helpers ─────────────────────────────────────────────────────── */

function pathOf(input) {
  let raw = ''
  if (typeof input === 'string') raw = input
  else if (input && typeof input === 'object' && typeof input.url === 'string') raw = input.url
  if (!raw) return ''
  let out = raw
  try {
    const url = new URL(raw, window.location.origin)
    out = `${url.pathname}${url.search}`
  } catch {
    /* relative hi rehne do */
  }
  if (window.location.origin && out.startsWith(window.location.origin)) {
    out = out.slice(window.location.origin.length) || '/'
  }
  return out.length > 320 ? `${out.slice(0, 320)}…` : out
}

function methodOf(input, init) {
  const fromInit = init && init.method
  if (fromInit) return String(fromInit).toUpperCase()
  if (input && typeof input === 'object' && input.method) return String(input.method).toUpperCase()
  return 'GET'
}

function cleanMethod(method) {
  return ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method) ? method : 'OTHER'
}

function correlationOf(response) {
  try {
    return (
      response.headers.get('x-correlation-id') ||
      response.headers.get('x-request-id') ||
      response.headers.get('correlation-id') ||
      ''
    )
  } catch {
    return ''
  }
}

function messageFromPayload(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const direct = payload.message || payload.title || payload.detail || payload.error || ''
  if (direct) return String(direct).slice(0, 300)
  if (payload.errors && typeof payload.errors === 'object') {
    const first = Object.keys(payload.errors)[0]
    const value = payload.errors[first]
    const text = Array.isArray(value) ? value[0] : value
    if (text) return `${first}: ${String(text).slice(0, 220)}`
  }
  return ''
}

/* ── Network timings (TTFB alag, download alag) ───────────────────────────
   `fetch` khud TTFB nahi deta, magar browser ka Resource Timing API deta hai.
   Cross-origin entries par ye tabhi milta hai jab server `Timing-Allow-Origin`
   bheje — na mile to sirf total time rehta hai (UI '—' dikhata hai). */
function resourceTiming(fullUrl, startedPerf) {
  try {
    if (typeof performance === 'undefined' || !performance.getEntriesByName) return null
    const list = performance.getEntriesByName(fullUrl)
    if (!list || !list.length) return null
    let best = null
    list.forEach((entry) => {
      if (!(entry.responseStart > 0)) return
      if (!best || Math.abs(entry.startTime - startedPerf) < Math.abs(best.startTime - startedPerf)) best = entry
    })
    if (!best) return null
    const ttfb = Math.round(best.responseStart - best.requestStart)
    const download = Math.round(best.responseEnd - best.responseStart)
    return {
      ttfbMs: ttfb >= 0 ? ttfb : null,
      downloadMs: download >= 0 ? download : null,
      transferSize: Number(best.transferSize) || 0,
      protocol: best.nextHopProtocol || ''
    }
  } catch {
    return null
  }
}

function fullUrlOf(input) {
  try {
    const raw = typeof input === 'string' ? input : input && input.url
    if (!raw) return ''
    return new URL(raw, window.location.origin).href
  } catch {
    return ''
  }
}

/* ── Recording ────────────────────────────────────────────────────────── */

function pushEntry(base) {
  const entry = {
    ...base,
    id: `${Date.now()}-${(state.seq += 1)}`,
    category: base.done ? speedBand(base.ms) : null
  }
  state.entries = [entry, ...state.entries].slice(0, LOG_LIMIT)
  emit()
  return entry
}

function patchEntry(id, patch) {
  let touched = null
  state.entries = state.entries.map((entry) => {
    if (entry.id !== id) return entry
    touched = { ...entry, ...patch }
    touched.category = touched.done && !touched.cancelled ? speedBand(touched.ms) : null
    return touched
  })
  if (touched) emit()
  return touched
}

/**
 * Manual recorder — axios / custom client ke liye.
 * recordApiCall({ method, path, status, ms, body, response, error })
 */
export function recordApiCall({ method = 'GET', path = '', status = 0, ms = 0, body, response, error } = {}) {
  try {
    return pushEntry({
      at: Date.now(),
      method: cleanMethod(String(method).toUpperCase()),
      path: String(path).slice(0, 320),
      status: Number(status) || 0,
      ms: Math.max(0, Math.round(Number(ms) || 0)),
      done: true,
      cancelled: false,
      requestShape: shapeOfBody(body),
      responseShape: response ? shapeOf(response) : null,
      errorMessage: error ? String(error).slice(0, 300) : '',
      correlationId: '',
      source: 'manual'
    })
  } catch {
    return null
  }
}

/* ── fetch patch ──────────────────────────────────────────────────────── */

async function readResponseShape(response) {
  try {
    const type = response.headers.get('content-type') || ''
    const length = Number(response.headers.get('content-length') || 0)
    if (length > 200000) return 'large body (not read)'
    if (!/json|text/i.test(type)) return type ? `binary (${type})` : 'no body'
    const text = await response.clone().text()
    if (!text) return 'empty'
    if (/json/i.test(type)) {
      try {
        return shapeOf(JSON.parse(text))
      } catch {
        return `unparsed json(${text.length} chars)`
      }
    }
    return `text(${text.length} chars)`
  } catch {
    return 'unreadable'
  }
}

async function readErrorMessage(response) {
  try {
    const type = response.headers.get('content-type') || ''
    if (!/json|text/i.test(type)) return ''
    const text = await response.clone().text()
    if (!text) return ''
    if (/json/i.test(type)) {
      try {
        return messageFromPayload(JSON.parse(text))
      } catch {
        return text.slice(0, 200)
      }
    }
    return text.slice(0, 200)
  } catch {
    return ''
  }
}

export function installApiLog() {
  if (typeof window === 'undefined' || state.installed) return false
  const original = window.fetch
  if (typeof original !== 'function') return false
  state.installed = true

  window.fetch = function loggedFetch(input, init) {
    const startedAt = Date.now()
    const startedPerf = typeof performance !== 'undefined' ? performance.now() : 0
    const requestedUrl = fullUrlOf(input)
    let entryId = null
    try {
      entryId = pushEntry({
        at: startedAt,
        method: cleanMethod(methodOf(input, init)),
        path: pathOf(input),
        status: 0,
        ms: 0,
        done: false,
        cancelled: false,
        requestShape: shapeOfBody(init && init.body),
        responseShape: null,
        errorMessage: '',
        correlationId: '',
        source: 'fetch'
      }).id
    } catch {
      entryId = null
    }

    const settle = (patch) => {
      if (!entryId) return
      try {
        patchEntry(entryId, { ...patch, ms: Date.now() - startedAt, done: true })
      } catch {
        /* ignore */
      }
    }

    let promise
    try {
      promise = original.call(window, input, init)
    } catch (error) {
      settle({ status: 0, cancelled: false, errorMessage: String((error && error.message) || error).slice(0, 300) })
      throw error
    }

    return promise.then(
      async (response) => {
        const cancelled = response && response.type === 'opaqueredirect'
        let responseShape = null
        let errorMessage = ''
        const failed = response && response.status >= 400
        /* Body sirf tab padho jab zaroorat ho: failure (error message ke liye)
           ya panel khula ho. Warna har response ko clone+parse karna app par
           be-zaroori load daalta hai. */
        if (failed) {
          errorMessage = await readErrorMessage(response)
          if (state.capture) responseShape = await readResponseShape(response)
        } else if (response && state.capture) {
          responseShape = await readResponseShape(response)
        }
        const timing = requestedUrl ? resourceTiming(requestedUrl, startedPerf) : null
        settle({
          status: response ? response.status : 0,
          cancelled,
          responseShape,
          errorMessage,
          correlationId: response ? correlationOf(response) : '',
          ttfbMs: timing ? timing.ttfbMs : null,
          downloadMs: timing ? timing.downloadMs : null,
          transferSize: timing ? timing.transferSize : 0,
          protocol: timing ? timing.protocol : ''
        })
        return response
      },
      (error) => {
        const aborted = Boolean(error && (error.name === 'AbortError' || error.code === 20))
        settle({
          status: 0,
          cancelled: aborted,
          errorMessage: aborted ? 'Request cancelled' : String((error && error.message) || error).slice(0, 300)
        })
        throw error
      }
    )
  }

  return true
}

/** App ke boot par ek dafa — dobara call karna safe hai. */
if (typeof window !== 'undefined') {
  try {
    installApiLog()
  } catch {
    /* kabhi app na ruke */
  }
}
