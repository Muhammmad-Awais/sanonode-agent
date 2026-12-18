import { useEffect, useRef } from 'react'

import signalRService from './signalRService'

/**
 * useRealtimeEvent(eventName | eventName[], handler)
 * ----------------------------------------------------------------------------
 * Subscribe a component to hub events. The latest `handler` is always called
 * (ref), so callers do not need useCallback, and the subscription is removed
 * on unmount. Works whether or not the connection is up yet.
 *
 *   useRealtimeEvent(APPOINTMENT_EVENTS.CREATED, evt => …)
 *   useRealtimeEvent(Object.values(APPOINTMENT_EVENTS), (payload, name) => …)
 */
export function useRealtimeEvent(eventName, handler) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  const names = Array.isArray(eventName) ? eventName : [eventName]
  const key = names.join('|')

  useEffect(() => {
    const offs = names.map(name => signalRService.subscribe(name, (payload, received) => handlerRef.current?.(payload, received)))
    return () => offs.forEach(off => off())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
