import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { authStorage, mustResetPassword } from '../services/authStorage'
import { authService } from '../services/authService'
import { ensureFreshAccessToken, refreshAccessToken, stopProactiveRefresh } from '../services/tokenRefresh'

const AuthContext = createContext(null)

const BOOTSTRAPPING = 'bootstrapping'
const AUTHENTICATED = 'authenticated'
const ANONYMOUS = 'anonymous'

/** HIPAA §4.4 — strict 15-minute maximum inactivity timeout. */
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const ACTIVITY_THROTTLE_MS = 1_000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'pointermove', 'scroll', 'touchstart']

export function AuthProvider({
  children,
  storage = authStorage,
  autoBootstrap = true,
  gate = true,
  bootTimeoutMs = 10_000,
  bootFallback = null
}) {
  const [snapshot, setSnapshot] = useState(() => storage.getSnapshot())
  const [status, setStatus] = useState(() =>
    storage.getSnapshot().isAuthenticated ? AUTHENTICATED : BOOTSTRAPPING
  )

  const [bootSettled, setBootSettled] = useState(
    () => !autoBootstrap || storage.getSnapshot().isAuthenticated
  )

  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    const unsubscribe = storage.subscribe(next => {
      if (!alive.current) return
      setSnapshot(next)
      setStatus(next.isAuthenticated ? AUTHENTICATED : ANONYMOUS)
    })
    return unsubscribe
  }, [storage])

  useEffect(() => {
    if (!autoBootstrap) {
      setStatus(storage.getSnapshot().isAuthenticated ? AUTHENTICATED : ANONYMOUS)
      return
    }

    let cancelled = false

    const timer = setTimeout(() => {
      if (!cancelled) setBootSettled(true)
    }, bootTimeoutMs)
    if (timer && typeof timer.unref === 'function') timer.unref()

    const settle = () => {
      if (cancelled) return
      setStatus(storage.getSnapshot().isAuthenticated ? AUTHENTICATED : ANONYMOUS)
      setBootSettled(true)
    }

    const boot = async () => {
      if (storage.getAccessToken && storage.getAccessToken()) {
        settle()
        return
      }

      try {
        await refreshAccessToken()
      } catch {
        settle()
        return
      }

      settle()
    }

    boot()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [storage, autoBootstrap, bootTimeoutMs])

  /*
   * HIPAA §4.4 — 15-minute inactivity timeout + activity-gated token renewal.
   * Never runs background keep-alive pings while the workstation is idle.
   * At expiry, requests server logout via authService.logout() and clears
   * client state (which also wipes queryClient and redirects /_app to login).
   */
  useEffect(() => {
    stopProactiveRefresh()

    if (status !== AUTHENTICATED || !IDLE_TIMEOUT_MS || IDLE_TIMEOUT_MS <= 0 || typeof window === 'undefined') {
      return undefined
    }

    let ended = false
    let lastActivityAt = Date.now()
    let lastRecordedAt = lastActivityAt
    let idleTimer = null

    const expireIdleSession = () => {
      if (ended) return
      ended = true
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer)
        idleTimer = null
      }
      authService.logout().catch(() => {
        storage.clearSession?.()
      })
    }

    const scheduleIdleCheck = () => {
      if (ended) return
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      const elapsed = Date.now() - lastActivityAt
      if (elapsed >= IDLE_TIMEOUT_MS) {
        expireIdleSession()
        return
      }
      idleTimer = window.setTimeout(scheduleIdleCheck, IDLE_TIMEOUT_MS - elapsed)
    }

    const onActivity = event => {
      if (ended || !event.isTrusted) return
      const now = Date.now()
      if (now - lastActivityAt >= IDLE_TIMEOUT_MS) {
        expireIdleSession()
        return
      }
      if (now - lastRecordedAt < ACTIVITY_THROTTLE_MS) return
      lastRecordedAt = now
      lastActivityAt = now
      scheduleIdleCheck()

      /* Renew ONLY on real user activity when the access token is near expiry. */
      if (storage === authStorage && storage.isAccessTokenExpiring?.(60_000)) {
        ensureFreshAccessToken().catch(() => '')
      }
    }

    const onVisibilityOrFocus = () => {
      if (ended) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) {
        expireIdleSession()
      } else {
        scheduleIdleCheck()
      }
    }

    scheduleIdleCheck()
    ACTIVITY_EVENTS.forEach(eventName => {
      window.addEventListener(eventName, onActivity, { passive: true })
    })
    window.addEventListener('focus', onVisibilityOrFocus)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityOrFocus)
    }

    return () => {
      ended = true
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      ACTIVITY_EVENTS.forEach(eventName => {
        window.removeEventListener(eventName, onActivity)
      })
      window.removeEventListener('focus', onVisibilityOrFocus)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityOrFocus)
      }
    }
  }, [status, storage])

  const hasRight = useCallback(key => storage.hasRight(key), [storage])

  /* Deny-by-default: empty key list returns false rather than [].every() === true. */
  const can = useCallback(
    (...keys) => {
      const list = keys.flat().filter(Boolean)
      return list.length > 0 && list.every(key => storage.hasRight(key))
    },
    [storage]
  )

  const canAny = useCallback(
    (...keys) => keys.flat().filter(Boolean).some(key => storage.hasRight(key)),
    [storage]
  )

  const signIn = useCallback(credentials => authService.login(credentials), [])
  const signOut = useCallback(() => authService.logout(), [])
  const refresh = useCallback(() => authService.refresh(), [])

  const passwordResetRequired = Boolean(
    snapshot.mustResetPassword ?? mustResetPassword(snapshot.user)
  )

  const value = useMemo(
    () => ({
      user: snapshot.user,
      rights: snapshot.rights,
      isAuthenticated: status === AUTHENTICATED,
      mustResetPassword: passwordResetRequired,
      isBootstrapping: status === BOOTSTRAPPING,
      expiresAt: snapshot.expiresAt,
      hasRight,
      can,
      canAny,
      signIn,
      signOut,
      refresh
    }),
    [snapshot, status, passwordResetRequired, hasRight, can, canAny, signIn, signOut, refresh]
  )

  if (gate && !bootSettled && status === BOOTSTRAPPING) {
    return (
      <AuthContext.Provider value={value}>
        {bootFallback || (
          <div className="preloader-it" role="status" aria-live="polite">
            <div className="loader-pendulums" />
            <span className="visually-hidden">Restoring your session…</span>
          </div>
        )}
      </AuthContext.Provider>
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

function useAuthContext() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth/useRights must be used inside <AuthProvider>.')
  }
  return context
}

export function useAuth() {
  return useAuthContext()
}

export function useRights() {
  return useAuthContext().hasRight
}

export { AuthContext, AUTHENTICATED, ANONYMOUS, BOOTSTRAPPING }
export default AuthProvider
