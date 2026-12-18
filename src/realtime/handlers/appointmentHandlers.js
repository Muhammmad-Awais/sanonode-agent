import { queryKeys } from '../../query/queryKeys'
import { notify } from '../../utils/notifications'
import { APPOINTMENT_EVENTS, normalizeAppointmentEvent } from '../events'
import { notificationStore } from '../notificationStore'

/**
 * appointmentHandlers — what the app DOES when an appointment event arrives.
 * ============================================================================
 * One handler per event, all registered by `registerAppointmentHandlers()`.
 * Each handler does three things, in this order:
 *   1. keep data fresh  → invalidate the Scheduler (and Dashboard) queries so
 *                         every open screen refetches — no local cache surgery
 *   2. tell the user    → a toast (short) …
 *   3. keep a record    → … and an entry in the bell (notificationStore)
 *
 * Events raised by THIS browser (the user just saved the appointment) are not
 * toasted twice: the Scheduler marks its own saves with `markOwnChange(id)`.
 *
 * HIPAA: toasts and bell items show first name + time only, never DOB / MRN /
 * reason text. The full record is on the Scheduler behind auth.
 * ============================================================================
 */

const OWN_CHANGE_TTL_MS = 15_000
const ownChanges = new Map() // appointmentId -> timestamp

/** Scheduler calls this right after its own create/update/cancel succeeds. */
export function markOwnChange(appointmentId) {
  const id = Number(appointmentId) || 0
  if (!id) return
  ownChanges.set(id, Date.now())
  // prune
  for (const [key, at] of ownChanges) if (Date.now() - at > OWN_CHANGE_TTL_MS) ownChanges.delete(key)
}

const isOwnChange = appointmentId => {
  const at = ownChanges.get(Number(appointmentId) || 0)
  return Boolean(at) && Date.now() - at < OWN_CHANGE_TTL_MS
}

const firstName = full => String(full || '').trim().split(/\s+/)[0] || 'A patient'

const when = iso => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const COPY = {
  [APPOINTMENT_EVENTS.CREATED]: { kind: 'success', title: 'New appointment', verb: 'booked' },
  [APPOINTMENT_EVENTS.UPDATED]: { kind: 'info', title: 'Appointment updated', verb: 'changed' },
  [APPOINTMENT_EVENTS.CANCELLED]: { kind: 'warning', title: 'Appointment cancelled', verb: 'cancelled' }
}

function describe(evt) {
  const copy = COPY[evt.event] || COPY[APPOINTMENT_EVENTS.UPDATED]
  const who = evt.patientName ? firstName(evt.patientName) : 'An appointment'
  const at = evt.startTime ? ` for ${when(evt.startTime)}` : ''
  const by = evt.actorName ? ` by ${evt.actorName}` : ''
  const message =
    evt.event === APPOINTMENT_EVENTS.CREATED
      ? `${who}${evt.patientName ? "'s appointment" : ''}${at} was booked${by}.`
      : evt.event === APPOINTMENT_EVENTS.CANCELLED
        ? `${who}${evt.patientName ? "'s appointment" : ''}${at} was cancelled${by}.`
        : `${who}${evt.patientName ? "'s appointment" : ''}${at} was changed${by}.`
  return { ...copy, message }
}

/** Refetch everything that shows appointments. */
function refreshAppointmentData(queryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.scheduler.all })
  queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all })
}

function handleAppointmentEvent(queryClient, raw, eventName) {
  const evt = normalizeAppointmentEvent(raw, eventName)

  /* Always-on trace (not DEV-only) so you can confirm end-to-end delivery:
     hub → service → this handler. Shows the raw payload and what we parsed. */
  console.group(`%c[Realtime] 📅 ${eventName} captured`, 'color:#0a7;font-weight:bold')
  console.log('raw payload   :', raw)
  console.log('normalised    :', evt)
  console.log('appointment id:', evt.id, '| own change:', isOwnChange(evt.id))
  console.groupEnd()

  refreshAppointmentData(queryClient)
  console.log('[Realtime] scheduler + dashboard queries invalidated → refetching')

  if (isOwnChange(evt.id)) {
    console.log('[Realtime] skipped toast/bell — this appointment was changed by the current user')
    return
  }

  const { kind, title, message } = describe(evt)
  const toastFn = notify[kind] || notify.info
  toastFn(message, { toastId: `appt-${evt.event}-${evt.id || evt.occurredAt}` })

  notificationStore.push({
    id: evt.id ? `appt-${evt.id}-${evt.event}-${evt.occurredAt}` : undefined,
    kind,
    title,
    message,
    at: evt.occurredAt,
    href: evt.id ? `/scheduler?appointment=${evt.id}` : '/scheduler',
    meta: { appointmentId: evt.id, providerId: evt.providerId, practiceId: evt.practiceId, event: evt.event }
  })
  console.log(`[Realtime] toast + bell item added: "${title}" — ${message}`)
}

/**
 * Wire the handlers onto the service. Returns an unsubscribe for all of them.
 * @param {import('../signalRService').default} service
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 */
export function registerAppointmentHandlers(service, queryClient) {
  const offs = Object.values(APPOINTMENT_EVENTS).map(event =>
    service.subscribe(event, (payload, name) => handleAppointmentEvent(queryClient, payload, name))
  )
  // Aliases some hubs use
  offs.push(service.subscribe('AppointmentCanceled', (p, n) => handleAppointmentEvent(queryClient, p, n)))
  offs.push(service.subscribe('ReceiveAppointment', (p, n) => handleAppointmentEvent(queryClient, p, n)))
  // After a reconnect we may have missed events — refetch once, silently.
  offs.push(service.subscribe('__reconnected', () => refreshAppointmentData(queryClient)))
  return () => offs.forEach(off => off())
}
