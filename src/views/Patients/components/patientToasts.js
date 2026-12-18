/**
 * patientToasts.js — snackbars that never storm.
 * Path: src/views/Patients/components/patientToasts.js
 * ============================================================================
 * ROUND 8 requirement: "dekho yeh bhi na ho ke ek dam se 10 snackbar aa rahe hon,
 * user disturb ho jaye."
 *
 * Rules (sab yahin, ek jagah):
 *   1. EK WAQT MEIN ZYADA SE ZYADA 3 toast — baqi queue mein, slot khali hone par.
 *   2. DUPLICATE COALESCE — wohi message 3 second ke andar dobara aaya to naya toast
 *      nahi banta; count barhta hai aur window band hone par ek line aati hai
 *      ("Saved ×3").
 *   3. BULK = EK TOAST — 20 rows ka result ho to 20 toast nahi, ek summary:
 *      "12 saved · 2 failed" + hint mein pehli wajah.
 *   4. STATUS-WISE TONE — 400/422 = warning, 401/403 = warning/error, 404 = info,
 *      409 = warning, 429 = warning, 5xx/network = error, MissingEndpoint = info.
 *   5. Session-expired sirf ek baar per 15s (warna 6 parallel calls 6 toast dete hain).
 * ============================================================================
 */

import { notify as appNotify } from '../../../utils/notifications'

const MAX_VISIBLE = 3
const VISIBLE_MS = 4200
const DEDUPE_WINDOW_MS = 3000
const SESSION_WINDOW_MS = 15000

let live = 0
const queue = []
const seen = new Map()
let lastSessionAt = 0

const TONE_FN = {
  success: text => appNotify.success(text),
  error: text => appNotify.error(text),
  warning: text => appNotify.warning(text),
  info: text => appNotify.info(text),
  warn: text => appNotify.warning(text)
}

function emit(tone, text, hint) {
  const send = TONE_FN[tone] || TONE_FN.info
  live += 1
  try {
    send(hint ? `${text}` : text, hint)
  } finally {
    setTimeout(() => {
      live = Math.max(0, live - 1)
      drain()
    }, VISIBLE_MS)
  }
}

function drain() {
  while (live < MAX_VISIBLE && queue.length) {
    const next = queue.shift()
    emit(next.tone, next.text, next.hint)
  }
}

/**
 * Public entry point — har jagah yahi use hota hai.
 * @returns the queued item (ya null jab duplicate coalesce ho gaya)
 */
export function notifyPatient(tone, text, hint) {
  const clean = String(text || '').trim()
  if (!clean) return null

  if (tone === 'error' && /session has expired/i.test(clean)) {
    const now = Date.now()
    if (now - lastSessionAt < SESSION_WINDOW_MS) return null
    lastSessionAt = now
  }

  const key = `${tone}|${clean}`
  const now = Date.now()
  const hit = seen.get(key)

  if (hit && now - hit.at < DEDUPE_WINDOW_MS) {
    hit.count += 1
    hit.at = now
    return null
  }

  const entry = { tone, text: clean, hint, key, count: 1, at: now }
  seen.set(key, entry)

  /* Window band hone par: agar isi message ke duplicates aaye the to ek summary. */
  setTimeout(() => {
    const current = seen.get(key)
    if (!current || current.count < 2) return
    const extra = current.count - 1
    seen.delete(key)
    if (live < MAX_VISIBLE && !queue.length) {
      emit(current.tone, `${clean} ×${extra + 1}`)
    } else {
      queue.push({ tone: current.tone, text: `${clean} ×${extra + 1}` })
      drain()
    }
  }, DEDUPE_WINDOW_MS)

  if (live < MAX_VISIBLE) {
    emit(tone, clean, hint)
  } else {
    queue.push({ tone, text: clean, hint })
  }
  return entry
}

notifyPatient.success = (text, hint) => notifyPatient('success', text, hint)
notifyPatient.error = (text, hint) => notifyPatient('error', text, hint)
notifyPatient.warning = (text, hint) => notifyPatient('warning', text, hint)
notifyPatient.info = (text, hint) => notifyPatient('info', text, hint)

/* ── status → tone + text ────────────────────────────────────────────────── */
export function describeApiOutcome(error, { successText = 'Saved.', action = 'action' } = {}) {
  if (!error) return { tone: 'success', text: successText }

  if (error.name === 'MissingEndpointError') {
    /* Ab har feature ka endpoint live call hota hai; ye sirf tab aata hai jab koi
       function jaan boojh kar bina endpoint ke reh gaya ho (e.g. generateMrn placeholder).
       Fabricated text nahi — jo message server/client ne diya wohi. */
    return { tone: 'info', text: error.message, hint: error.suggestion }
  }

  const status = Number(error.status) || 0
  const detail = String(error.detail || '').trim()
  const suffix = detail ? ` (${detail})` : ''

  if (status === 401) return { tone: 'error', text: 'Your session has expired — please sign in again.' }
  if (status === 403) return { tone: 'warning', text: `You do not have permission for ${action}.` }
  if (status === 404) return { tone: 'info', text: `Record not found (404)${suffix}.` }
  if (status === 405) return { tone: 'warning', text: `The server does not allow this ${action} (405).` }
  if (status === 409) return { tone: 'warning', text: `The record already exists or someone changed it first (409)${suffix}.` }
  if (status === 422 || status === 400) {
    /* Client/ server ka asli message pehle — generic text sirf tab jab kuch na ho. */
    const actual = String(error.message || '').trim()
    const generic = !actual || /^Some details are invalid/i.test(actual)
    return { tone: 'warning', text: generic ? `Some fields are invalid (${status})${suffix}.` : `${actual}${suffix}` }
  }
  if (status === 428) return { tone: 'warning', text: 'The record version is missing — reload and try again.' }
  if (status === 429) return { tone: 'warning', text: 'Too many requests (429) — try again in a moment.' }
  if (status === 501) return { tone: 'info', text: error.message || 'This feature is not available on the server yet.' }
  if (status === 502 || status === 504 || status === 0) {
    return { tone: 'error', text: 'No response from the network or server — please try again.' }
  }
  if (status >= 500) return { tone: 'error', text: `Service unavailable (${status}) — try again in a moment.` }
  return { tone: 'error', text: error.message || 'Something went wrong.' }
}

/** Ek action → theek ek toast (success ho ya error). */
export async function runAction(action, promiseFactory, options = {}) {
  try {
    const value = await promiseFactory()
    if (options.silent !== true) {
      notifyPatient(
        'success',
        typeof options.successText === 'function' ? options.successText(value) : options.successText || 'Saved.'
      )
    }
    return { ok: true, value }
  } catch (error) {
    if (error?.name === 'AbortError') return { ok: false, error, cancelled: true }
    const outcome = describeApiOutcome(error, options)
    notifyPatient(outcome.tone, outcome.text, outcome.hint)
    return { ok: false, error }
  }
}

/**
 * Bulk/loop ke liye — kitne bhi items hon, EK toast.
 * @param items      array (ya count)
 * @param worker     async (item, index) => value
 */
export async function runBatch(items, worker, { label = 'records', successVerb = 'saved' } = {}) {
  const list = Array.isArray(items) ? items : Array.from({ length: Number(items) || 0 }, (_, i) => i)
  if (!list.length) return { ok: 0, failed: [] }

  const failures = []
  let ok = 0
  for (const [index, item] of list.entries()) {
    try {
      await worker(item, index)
      ok += 1
    } catch (error) {
      failures.push({ item, error })
    }
  }

  if (!failures.length) {
    notifyPatient('success', `${ok} ${label} ${successVerb}.`)
  } else {
    const first = failures[0].error
    const outcome = describeApiOutcome(first, { action: 'action' })
    notifyPatient(
      ok ? 'warning' : outcome.tone,
      ok
        ? `${ok} ${label} ${successVerb} · ${failures.length} failed.`
        : `${failures.length} of ${list.length} ${label} failed.`,
      failures.length === 1 ? outcome.text : `${failures.length} rows fail huin — pehli wajah: ${outcome.text}`
    )
  }
  return { ok, failed: failures }
}

export const patientNotify = notifyPatient
export default notifyPatient
