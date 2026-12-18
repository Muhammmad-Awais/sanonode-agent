/**
 * events.js — the realtime event registry.
 * ============================================================================
 * Every server→client event the hub can send is named HERE and nowhere else.
 * Adding a feature (claims, messages, payments…) = add a block below and a
 * handler in realtime/handlers. The service registers HUB_EVENTS once.
 * ============================================================================
 */

export const APPOINTMENT_EVENTS = Object.freeze({
  CREATED: 'AppointmentCreated',
  UPDATED: 'AppointmentUpdated',
  CANCELLED: 'AppointmentCancelled'
})

export const DASHBOARD_EVENTS = Object.freeze({
  UPDATED: 'DashboardUpdated'
})

/** Messages / Support chat (server pushes these on the same hub). */
export const MESSAGE_EVENTS = Object.freeze({
  RECEIVED: 'ReceiveMessage',
  READ: 'MessagesRead',
  DELETED: 'MessageDeleted'
})

/** Alternate spellings some hubs emit; they are mapped onto the canonical names. */
const ALIASES = Object.freeze({
  appointmentcanceled: APPOINTMENT_EVENTS.CANCELLED,
  receiveappointment: APPOINTMENT_EVENTS.CREATED
})

/** Canonical name for whatever casing/alias the hub used. */
export function canonicalEvent(name) {
  const key = String(name || '').toLowerCase()
  if (ALIASES[key]) return ALIASES[key]
  const all = [...Object.values(APPOINTMENT_EVENTS), ...Object.values(DASHBOARD_EVENTS)]
  return all.find(candidate => candidate.toLowerCase() === key) || name
}

/** Everything the service must register `.on(...)` for (canonical + variants). */
export const HUB_EVENTS = Object.freeze(
  [
    ...Object.values(APPOINTMENT_EVENTS),
    ...Object.values(DASHBOARD_EVENTS),
    ...Object.values(MESSAGE_EVENTS),
    'AppointmentCanceled',
    'ReceiveAppointment'
  ].flatMap(name => [name, name.charAt(0).toLowerCase() + name.slice(1)])
)

/* ── payload normalisation ───────────────────────────────────────────────── */

const num = value => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * The hub may send the full appointment row, only ids, or a wrapper
 * `{ data: … }` / `{ appointment: … }`. Normalise to one shape; anything
 * missing stays 0/'' and the UI refetches instead of guessing.
 */
export function normalizeAppointmentEvent(raw, eventName) {
  const body = raw?.appointment ?? raw?.data ?? raw ?? {}
  const o = typeof body === 'object' && body ? body : {}
  return {
    event: canonicalEvent(eventName),
    id: num(o.appointmentId ?? o.AppointmentId ?? o.id ?? o.Id),
    practiceId: num(o.practiceId ?? o.PracticeId),
    providerId: num(o.providerId ?? o.ProviderId),
    patientId: num(o.patientId ?? o.PatientId),
    patientName: String(o.patientName ?? o.PatientName ?? o.patient?.fullName ?? '').trim(),
    providerName: String(o.providerName ?? o.ProviderName ?? '').trim(),
    startTime: String(o.startTime ?? o.StartTime ?? o.appointmentDate ?? o.AppointmentDate ?? ''),
    endTime: String(o.endTime ?? o.EndTime ?? ''),
    status: String(o.status ?? o.Status ?? '').trim(),
    reason: String(o.reason ?? o.Reason ?? o.visitReason ?? '').trim(),
    actorName: String(raw?.actorName ?? raw?.updatedBy ?? o.updatedBy ?? o.createdBy ?? '').trim(),
    occurredAt: String(raw?.occurredAt ?? raw?.timestamp ?? o.updatedDate ?? o.createdDate ?? new Date().toISOString()),
    raw
  }
}
