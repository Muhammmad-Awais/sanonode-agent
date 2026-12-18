import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { useAuth } from '../context/AuthContext'
import { parseThemeRow, themeApi } from './themeApi'
import { DEFAULT_THEME, applyTheme, clearTheme, sanitizeTheme } from './themeTokens'

/**
 * ThemeProvider — owns "which theme is on the page right now".
 *
 *   saved     the user's stored theme (null until loaded / if never customised)
 *   preview   a draft being tried out; while set, IT is what the page shows
 *   active    preview ?? saved ?? DEFAULT_THEME  (what is applied to <html>)
 *
 * On sign-in the user's theme is fetched and applied; on sign-out the page
 * falls back to the stylesheet defaults. Preview never touches storage — it is
 * purely `applyTheme(draft)`, so "stop preview" is instant and lossless.
 */
const ThemeContext = createContext(null)

export function ThemeProvider({ children }) {
  const { user, isAuthenticated } = useAuth()
  const userId = user?.id ?? null

  const [saved, setSaved] = useState(null)
  const [source, setSource] = useState('none') // 'server' | 'local' | 'none'
  const loading = false // nothing to fetch: the theme arrives with the login
  const [preview, setPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  /* The theme comes with the login response (`user.themeJson`). No request,
     no local storage: sign-in paints it, sign-out clears it. */
  const [rowId, setRowId] = useState(0)
  useEffect(() => {
    setPreview(null)
    if (!isAuthenticated || !userId) {
      setSaved(null)
      setRowId(0)
      setSource('none')
      return
    }
    /* Login response first; if this session no longer carries themeJson
       (reload after a practice switch), fall back to the cached copy. */
    const fromLogin = parseThemeRow(user?.themeJson ?? user?.theme ?? null)
    const parsed = fromLogin || themeApi.readCachedTheme(userId)
    setSaved(parsed?.theme || null)
    setRowId(parsed?.rowId || 0)
    setSource(fromLogin ? 'server' : parsed ? 'local' : 'none')
    if (fromLogin) themeApi.cacheTheme(userId, fromLogin.theme, fromLogin.rowId)
  }, [isAuthenticated, userId, user?.themeJson, user?.theme])

  const active = preview || saved || DEFAULT_THEME

  /* apply whatever is active */
  useEffect(() => {
    if (!isAuthenticated) {
      /* Signed-out screens (login) keep the last theme that was on screen so
         the brand colours do not snap back to the defaults; none → defaults. */
      const last = themeApi.readLastTheme()
      if (last) applyTheme(last)
      else clearTheme()
      return
    }
    applyTheme(active)
    if (!preview) themeApi.rememberLastTheme(active)
  }, [active, preview, isAuthenticated])

  const startPreview = useCallback(draft => setPreview(sanitizeTheme(draft)), [])
  const stopPreview = useCallback(() => setPreview(null), [])

  const save = useCallback(
    async draft => {
      if (!userId) throw new Error('Sign in to save a theme.')
      setSaving(true)
      try {
        const result = await themeApi.saveUserTheme(userId, sanitizeTheme(draft), { rowId })
        if (alive.current) {
          setSaved(result.theme) // what the server answered
          setRowId(result.rowId || rowId)
          setSource('server')
          setPreview(null)
        }
        return result
      } finally {
        if (alive.current) setSaving(false)
      }
    },
    [userId, rowId]
  )

  const resetToDefault = useCallback(() => save(DEFAULT_THEME), [save])

  /**
   * Called by the Users dialog after it saved a theme for `forUserId`. If that
   * is the signed-in user the live app adopts it; other users' themes are
   * simply left where they were stored and picked up when THEY sign in.
   */
  const themeSavedFor = useCallback(
    (forUserId, theme, savedRowId = 0) => {
      if (Number(forUserId) !== Number(userId)) return
      setSaved(sanitizeTheme(theme))
      if (savedRowId) setRowId(savedRowId)
      setSource('server')
    },
    [userId]
  )

  const value = useMemo(
    () => ({ userId, rowId, saved, active, preview, isPreviewing: Boolean(preview), source, loading, saving, startPreview, stopPreview, save, resetToDefault, themeSavedFor }),
    [userId, rowId, saved, active, preview, source, loading, saving, startPreview, stopPreview, save, resetToDefault, themeSavedFor]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>')
  return context
}

export default ThemeProvider
