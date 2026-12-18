/**
 * themeApi.js — save one user's theme (no local storage, no caching).
 * ----------------------------------------------------------------------------
 * BACKEND CONTRACT (swagger, confirmed):
 *
 *   POST /api/Users/saveUserTheme
 *        body     { version: 1, colors: { id?, userId, primary, … textMuted } }
 *        response the saved Colors row:
 *                 { id, userId, practiceId, primary, primaryHover, secondary,
 *                   accent, sidebar, sidebarText, sidebarHover, page, card,
 *                   border, text, textMuted, createdBy, updatedBy, inActive, … }
 *
 *   Login response  user.user.themeJson — the same row (string or object),
 *                   null when the user never customised anything.
 *
 * Where a theme comes from, in order:
 *   1. the login response            → ThemeProvider applies it on sign-in
 *   2. the saveUserTheme RESPONSE    → applied the moment the save succeeds
 *   3. localStorage `sn.theme.user.<id>` — a copy of 1/2, used ONLY when the
 *      session no longer carries `themeJson` (page reload after a practice
 *      switch, whose response does not include the theme yet). Colours only.
 */
import { apiFetch } from '../services/apiFetch'
import { TOKEN_KEYS, sanitizeTheme } from './themeTokens'

const ENDPOINTS = Object.freeze({
  save: '/Users/saveUserTheme'
})

const storageKey = userId => `sn.theme.user.${userId}`
const storage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

const positiveId = value => {
  const id = Number(String(value ?? '').trim())
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

/**
 * A server row / login `themeJson` (string or object; `{version, colors}` or
 * the flat Colors row) → { theme, rowId } — or null when there is no theme.
 */
export function parseThemeRow(raw) {
  if (raw == null || raw === '') return null
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  const row = value.colors && typeof value.colors === 'object' ? value.colors : value
  if (!TOKEN_KEYS.some(key => typeof row?.[key] === 'string' && row[key])) return null
  return { theme: sanitizeTheme(row), rowId: positiveId(row.id) }
}

/** Cached copy for the reload case. */
export function readCachedTheme(userId) {
  try {
    const raw = storage()?.getItem(storageKey(positiveId(userId)))
    return raw ? parseThemeRow(raw) : null
  } catch {
    return null
  }
}
export function cacheTheme(userId, theme, rowId = 0) {
  try {
    const id = positiveId(userId)
    if (!id) return
    const clean = sanitizeTheme(theme)
    storage()?.setItem(storageKey(id), JSON.stringify({ id: positiveId(rowId) || undefined, userId: id, ...clean.colors }))
  } catch {
    /* storage disabled — the session copy still applies */
  }
}
/** The last theme that was on screen — used by the login page before anyone
    is signed in, so the brand colours do not snap back to the defaults. */
const LAST_KEY = 'sn.theme.last'
export function readLastTheme() {
  try {
    const raw = storage()?.getItem(LAST_KEY)
    return raw ? parseThemeRow(raw)?.theme || null : null
  } catch {
    return null
  }
}
export function rememberLastTheme(theme) {
  try {
    storage()?.setItem(LAST_KEY, JSON.stringify(sanitizeTheme(theme).colors))
  } catch {
    /* ignore */
  }
}

export function forgetCachedTheme(userId) {
  try {
    storage()?.removeItem(storageKey(positiveId(userId)))
  } catch {
    /* ignore */
  }
}

/** Login helper kept for the provider: just the theme. */
export const themeFromLogin = raw => parseThemeRow(raw)?.theme || null

/** Body for POST saveUserTheme — the server's Colors row, userId inside. */
export function buildSaveThemeBody(userId, theme, rowId = 0) {
  const clean = sanitizeTheme(theme)
  const colors = { userId: positiveId(userId) }
  if (positiveId(rowId)) colors.id = positiveId(rowId)
  for (const key of TOKEN_KEYS) colors[key] = clean.colors[key]
  return { version: clean.version || 1, colors }
}

/**
 * Save and return what the SERVER now holds (parsed from its response).
 * @returns {{ theme: object, rowId: number, source: 'server' }}
 */
export async function saveUserTheme(userId, theme, { rowId = 0, signal } = {}) {
  const id = positiveId(userId)
  if (!id) throw new Error('No user to save the theme for.')
  const response = await apiFetch(ENDPOINTS.save, {
    method: 'POST',
    body: JSON.stringify(buildSaveThemeBody(id, theme, rowId)),
    signal
  })
  /* Apply what the server answered; if the body is empty, what we sent. */
  const parsed = parseThemeRow(response?.data ?? response) || { theme: sanitizeTheme(theme), rowId: positiveId(rowId) }
  cacheTheme(id, parsed.theme, parsed.rowId)
  return { ...parsed, source: 'server' }
}

export const themeApi = { saveUserTheme, buildSaveThemeBody, parseThemeRow, themeFromLogin, readCachedTheme, cacheTheme, forgetCachedTheme, readLastTheme, rememberLastTheme }
