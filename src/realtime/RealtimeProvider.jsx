import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { useAuth } from '../context/AuthContext'
import signalRService, { ConnectionStatus } from './signalRService'
import { registerAppointmentHandlers } from './handlers/appointmentHandlers'

/**
 * RealtimeProvider — owns the hub connection's LIFETIME.
 * ============================================================================
 *   • signed in   → start() the singleton, register domain handlers
 *   • signed out  → stop() (the token is gone; the server would reject anyway)
 *   • tab hidden/visible, network offline/online → nudge a reconnect
 *
 * Components do not import the service to listen; they use `useRealtimeEvent`
 * (or read `useRealtime().status` for a connection pill).
 *
 * Mount ONCE in App.jsx, inside <AuthProvider> and <QueryClientProvider>.
 * ============================================================================
 */

const RealtimeContext = createContext({ status: ConnectionStatus.DISCONNECTED, service: signalRService })

export function RealtimeProvider({ children }) {
  const { isAuthenticated, user } = useAuth()
  const queryClient = useQueryClient()
  const [status, setStatus] = useState(signalRService.status)

  // status → state (for UI)
  useEffect(() => signalRService.onStatus(setStatus), [])

  // connection lifetime follows the session (and re-joins groups on practice switch)
  const userId = user?.id ?? user?.userId ?? 0
  const practiceId = user?.defaultPracticeId ?? user?.practiceId ?? 0
  useEffect(() => {
    if (!isAuthenticated) {
      void signalRService.stop()
      return undefined
    }
    let cancelled = false
    void signalRService.start().then(() => {
      if (!cancelled && signalRService.isConnected) void signalRService.joinGroups()
    })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, userId, practiceId])

  // stop on unmount (app teardown / HMR)
  useEffect(() => () => void signalRService.stop(), [])

  // domain handlers — one registration per app
  useEffect(() => registerAppointmentHandlers(signalRService, queryClient), [queryClient])

  // wake-ups: back online / tab visible → make sure we are connected
  useEffect(() => {
    if (!isAuthenticated) return undefined
    const nudge = () => {
      if (document.visibilityState === 'hidden') return
      if (!signalRService.isConnected) void signalRService.start()
    }
    window.addEventListener('online', nudge)
    document.addEventListener('visibilitychange', nudge)
    return () => {
      window.removeEventListener('online', nudge)
      document.removeEventListener('visibilitychange', nudge)
    }
  }, [isAuthenticated])

  const value = useMemo(() => ({ status, service: signalRService }), [status])
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}

export const useRealtime = () => useContext(RealtimeContext)
