import moment from 'moment'
import { CALENDAR_PALETTE, SCHEDULER_SETTINGS, FREQUENCY_OPTIONS, APPROVED_MEETING_HOSTS } from './constants'

const OPAQUE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const CORRELATION_ID_RE = /^[A-Za-z0-9._-]{8,128}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const SAFE_PATH_RE = /^\/[A-Za-z0-9/_-]+$/
const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

/* Status ke hisaab se English messages. Server ka apna message ho to wohi dikhta hai
   (error.detail) — client kabhi apna message fabricate nahi karta. */
const MESSAGES = {
  400: 'Invalid request. Please check the information you entered.',
  401: 'Your session has expired. Please sign in again.',
  403: "You don't have permission to do this action.",
  404: 'This feature is not available on the server yet.',
  405: 'The server does not allow this action (405).',
  409: 'This record conflicts with another change. Please refresh and try again.',
  422: 'Some information is invalid. Please check and try again.',
  423: 'This account is temporarily locked. Please contact your administrator.',
  428: 'This record was changed elsewhere. Please refresh and try again.',
  429: 'Too many requests. Please slow down and try again.',
  500: 'The service is unavailable. Please try again later.',
  501: 'This feature is not available on the server yet.',
  502: 'The service is unavailable. Please try again later.',
  503: 'The service is unavailable. Please try again later.',
  504: 'The request timed out. Please try again.',
  default: 'Something went wrong. Please try again.'
}

/** Snackbar tone (notify.success/error/warning/info) — status se. */
export function errorTone(status) {
  const code = Number(status) || 0
  if (code === 401) return 'error'
  if (code === 403) return 'warning'
  if (code === 404 || code === 501 || code === 405) return 'info'
  if (code === 409 || code === 428 || code === 429 || code === 422 || code === 400) return 'warning'
  return 'error'
}

export function safeErrorMessage(status, correlationId = '', context = '', detail = '') {
  const prefix = typeof context === 'string' && context.length <= 40 ? `${context}: ` : ''
  const serverText = String(detail || '').trim().slice(0, 200)
  const base = serverText || MESSAGES[Number(status)] || MESSAGES.default
  const id = CORRELATION_ID_RE.test(String(correlationId || '')) ? correlationId : ''
  return `${prefix}${base}${id ? ` (Ref: ${id})` : ''}`
}

export class SafeError extends Error {
  constructor(status, correlationId = '', context = '', detail = '') {
    super(safeErrorMessage(status, correlationId, context, detail))
    this.name = 'SafeError'
    this.status = Number(status) || 0
    this.correlationId = correlationId || ''
    this.detail = String(detail || '').slice(0, 300)
    /* 404/501 = backend par endpoint nahi — UI "not available" info dikhata hai. */
    this.missing = this.status === 404 || this.status === 501
  }
}

export function safeClientMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.name === 'AbortError' || error?.name === 'ERR_CANCELED') return ''
  let raw = error instanceof SafeError ? error.message : (typeof error === 'string' ? error : '')
  if (!raw) return fallback
  // Strip technical "(Ref: ...)" correlation IDs and "Action: " prefixes for non-technical users.
  let clean = String(raw)
    .replace(/\s*\(Ref:\s*[^)]+\)\s*/gi, ' ')
    .replace(/^(Booking appointment|Updating appointment|Loading appointment|Loading appointments|Moving appointment|Deleting appointment|Saving [^:]+|Loading [^:]+):\s*/i, '')
    .trim()
  const lower = clean.toLowerCase()
  if (lower.includes('provider slot is unavailable') || lower.includes('slot is unavailable')) {
    return 'This time slot is not available for the selected provider. Please choose another time.'
  }
  if (lower.includes('invalid date range') || lower.includes('invalid paging')) {
    return 'Please check the selected date and provider, then try again.'
  }
  if (lower.includes('idempotency') || lower.includes('expectedversion') || lower.includes('stale version')) {
    return 'This appointment was just updated by someone else. Please refresh and try again.'
  }
  if (lower.includes('overlap')) {
    return 'This time overlaps with another appointment or break. Please pick a different time.'
  }
  if (lower.includes('past')) {
    return 'You cannot book an appointment in the past. Please choose a future date and time.'
  }
  return clean || fallback
}

export function configurationError(context = 'Scheduler') {
  return new SafeError(503, '', context)
}

/** Snackbar dedupe: same message 4s ke andar dobara na aaye (user disturb na ho). */
const recentMessages = new Map()
export function shouldShowMessage(message, windowMs = 4000) {
  const key = String(message || '').trim()
  if (!key) return false
  const now = Date.now()
  const last = recentMessages.get(key) || 0
  if (now - last < windowMs) return false
  recentMessages.set(key, now)
  if (recentMessages.size > 40) {
    for (const [k, ts] of recentMessages) if (now - ts > windowMs) recentMessages.delete(k)
  }
  return true
}

export function safeCorrelationId(value) {
  if (typeof value !== 'string') return ''
  const v = value.trim()
  return CORRELATION_ID_RE.test(v) ? v.slice(0, 128) : ''
}

export const isOpaqueId = v =>
  (typeof v === 'string' || typeof v === 'number') && OPAQUE_ID_RE.test(String(v))

export function toSafeInt(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,15}$/.test(text)) return 0
  const n = Number(text)
  return Number.isSafeInteger(n) ? n : 0
}

export const isSafePath = p => typeof p === 'string' && SAFE_PATH_RE.test(p)

export function colorOf(key) {
  const s = String(key ?? '')
  let h = 0
  for (let i = 0; i < s.length; i += 1) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return CALENDAR_PALETTE[Math.abs(h) % CALENDAR_PALETTE.length]
}

export function toDisplayText(value, fallback = '') {
  if (typeof value !== 'string') return fallback
  const v = value.trim()
  return v ? v.slice(0, 120) : fallback
}

function toIso(value) {
  if (value == null) return ''
  if (value instanceof Date) {
    const d = moment(value)
    return d.isValid() ? d.format('YYYY-MM-DDTHH:mm:ss') : ''
  }
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const m = moment(
    value,
    [moment.ISO_8601, 'YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD HH:mm', 'YYYY-MM-DDTHH:mm'],
    true
  )
  return m.isValid() ? m.format('YYYY-MM-DDTHH:mm:ss') : ''
}

export function isApprovedMeetingUrl(value, approvedHosts = APPROVED_MEETING_HOSTS) {
  if (!Array.isArray(approvedHosts) || approvedHosts.length === 0) return false
  if (typeof value !== 'string' || !value.startsWith('https://')) return false
  try {
    const u = new URL(value)
    if (u.username || u.password || u.port || u.search || u.hash) return false
    const host = u.hostname.toLowerCase()
    if (!HOST_RE.test(host)) return false
    return approvedHosts.some(h => host === h || host.endsWith(`.${h}`))
  } catch {
    return false
  }
}

export function formatScheduleTime(t) {
  if (!t) return ''
  const m =
    typeof t === 'string' && t.includes('T')
      ? moment(t, moment.ISO_8601, true)
      : moment(t, ['HH:mm:ss', 'HH:mm'], true)
  return m.isValid() ? m.format('hh:mm A') : ''
}

export function formatTimeRange(start, end) {
  const a = moment(start, 'YYYY-MM-DDTHH:mm:ss', true)
  const b = moment(end, 'YYYY-MM-DDTHH:mm:ss', true)
  if (!a.isValid() || !b.isValid()) return ''
  return `${a.format('h:mm A')} - ${b.format('h:mm A')}`
}

export function rowsOf(data) {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    for (const key of ['items', 'events', 'calendarEvents', 'data', 'rows', 'result', 'results']) {
      if (Array.isArray(data[key])) return data[key]
      if (data[key] && typeof data[key] === 'object') {
        for (const inner of ['events', 'items', 'rows']) {
          if (Array.isArray(data[key][inner])) return data[key][inner]
        }
      }
    }
  }
  return []
}

export function normalizeProvider(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = raw.providerId ?? raw.id ?? raw.userId ?? raw.publicId
  if (!isOpaqueId(id)) return null
  const label = toDisplayText(
    raw.displayName ?? raw.providerName ?? raw.name ?? `${raw.firstName ?? ''} ${raw.lastName ?? ''}`.trim()
  )
  return label ? { value: String(id), label } : null
}

export function normalizeProviders(data) {
  return rowsOf(data).map(normalizeProvider).filter(Boolean).slice(0, 500)
}

export function formatAgeYMD(dobValue) {
  if (!dobValue) return ''
  const dob = moment(
    dobValue,
    [moment.ISO_8601, 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD HH:mm:ss'],
    true
  )
  if (!dob.isValid() || dob.isAfter(moment(), 'day')) return ''
  const now = moment().startOf('day')
  const start = dob.clone().startOf('day')
  const years = now.diff(start, 'years')
  start.add(years, 'years')
  const months = now.diff(start, 'months')
  start.add(months, 'months')
  const days = now.diff(start, 'days')
  const parts = []
  if (years > 0) parts.push(`${years}Y`)
  if (months > 0) parts.push(`${months}M`)
  if (days > 0 || parts.length === 0) parts.push(`${days}D`)
  return parts.join(' ')
}

function formatGenderCode(value) {
  const s = String(value ?? '').trim().toLowerCase()
  if (!s) return ''
  if (s === 'm' || s.startsWith('male')) return 'M'
  if (s === 'f' || s.startsWith('female')) return 'F'
  if (s === 'o' || s.startsWith('other')) return 'O'
  return s.slice(0, 1).toUpperCase()
}

export function normalizePatient(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = raw.id ?? raw.patientId ?? raw.publicId
  if (!isOpaqueId(id)) return null
  const label = toDisplayText(
    raw.displayName ??
      raw.patientName ??
      `${raw.lastName ?? raw.patientLastName ?? ''}, ${raw.firstName ?? raw.patientFirstName ?? ''}`.trim()
  )
  if (!label) return null
  const rawDob = raw.dOB ?? raw.dob ?? raw.dateOfBirth ?? raw.birthDate ?? raw.patientDob ?? ''
  const dobMoment = rawDob
    ? moment(rawDob, [moment.ISO_8601, 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD HH:mm:ss'], true)
    : null
  const dobText = dobMoment && dobMoment.isValid() ? dobMoment.format('MM/DD/YYYY') : ''
  const ageText = dobMoment && dobMoment.isValid() ? formatAgeYMD(dobMoment) : ''
  const genderCode = formatGenderCode(raw.genderIdentity ?? raw.gender ?? raw.sex ?? raw.patientGender)
  const phone = toDisplayText(
    raw.patientPhoneNumber ?? raw.phone ?? raw.phoneNumber ?? raw.mobilePhone ?? raw.cellPhone ?? raw.homePhone ?? raw.primaryPhone,
    ''
  ).slice(0, 32)
  return {
    value: String(id),
    label,
    ageText,
    genderCode,
    dobText,
    phone
  }
}

export function normalizePatients(data) {
  return rowsOf(data).map(normalizePatient).filter(Boolean).slice(0, 500)
}

export function normalizeSchedule(data) {
  const obj = Array.isArray(data) ? data[0] : data
  if (!obj || typeof obj !== 'object') return null
  const start = formatScheduleTime(obj.startTime ?? obj.start)
  const end = formatScheduleTime(obj.endTime ?? obj.end)
  if (!start || !end) return null
  return { startTime: start, endTime: end }
}

const STATUS_MAP = {
  scheduled: 'scheduled', booked: 'scheduled', pending: 'scheduled', open: 'scheduled', upcoming: 'scheduled',
  confirmed: 'confirmed',
  checkedin: 'checked_in', arrived: 'checked_in', inprogress: 'checked_in', roomed: 'checked_in', inroom: 'checked_in',
  completed: 'completed', complete: 'completed', done: 'completed', checkedout: 'completed', finished: 'completed',
  cancelled: 'cancelled', canceled: 'cancelled', cancel: 'cancelled', latecancel: 'cancelled',
  noshow: 'no_show', missed: 'no_show'
}

const isTrue = v => v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true'

/* Maps the API's status text or flags to scheduler keys. Unknown or numeric codes -> ''. */
export function normalizeStatus(raw) {
  if (!raw || typeof raw !== 'object') return ''
  if (['isCancelled', 'cancelled', 'isCanceled', 'canceled'].some(k => isTrue(raw[k]))) return 'cancelled'
  if (['isNoShow', 'noShow'].some(k => isTrue(raw[k]))) return 'no_show'
  const text = raw.status ?? raw.appointmentStatus ?? raw.visitStatus
  const key = typeof text === 'string' ? text.toLowerCase().replace(/[^a-z]/g, '') : ''
  if (key && STATUS_MAP[key]) return STATUS_MAP[key]
  if (['isCompleted', 'completed'].some(k => isTrue(raw[k]))) return 'completed'
  if (['isCheckedIn', 'checkedIn'].some(k => isTrue(raw[k]))) return 'checked_in'
  return ''
}

export function normalizeAppointment(raw, approvedHosts = APPROVED_MEETING_HOSTS) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = raw.id ?? raw.appointmentId ?? raw.publicId
  const rawDate = typeof raw.date === 'string' && DATE_RE.test(raw.date.trim()) ? raw.date.trim() : ''
  const rawStart = raw.startTime ?? raw.start ?? raw.startDateTime
  const rawEnd = raw.endTime ?? raw.end ?? raw.endDateTime
  const start =
    toIso(rawStart) ||
    (rawDate && typeof rawStart === 'string' && TIME_RE.test(rawStart.trim())
      ? `${rawDate}T${rawStart.trim()}:00`
      : '')
  const end =
    toIso(rawEnd) ||
    (rawDate && typeof rawEnd === 'string' && TIME_RE.test(rawEnd.trim())
      ? `${rawDate}T${rawEnd.trim()}:00`
      : '')
  if (!isOpaqueId(id) || !start || !end) return null

  return {
    id: String(id),
    patientDisplayName: toDisplayText(raw.patientDisplayName ?? raw.patientName, 'Appointment'),
    providerDisplayName: toDisplayText(raw.providerDisplayName ?? raw.providerName),
    originalProviderId: raw.originalProviderId ?? raw.sourceProviderId,
    coveringProviderId: raw.coveringProviderId ?? raw.coverProviderId,
    originalProviderName: toDisplayText(raw.originalProviderName ?? raw.sourceProviderName),
    coveringProviderName: toDisplayText(raw.coveringProviderName ?? raw.coverProviderName),
    coverageStatus: toDisplayText(raw.coverageStatus),
    visitType: toDisplayText(raw.visitType),
    providerId: isOpaqueId(raw.providerId) ? String(raw.providerId) : '',
    patientId: isOpaqueId(raw.patientId) ? String(raw.patientId) : '',
    start,
    end,
    telehealth: Boolean(raw.telehealth ?? raw.isTelehealth ?? /telehealth/i.test(raw.visitType || '')),
    reason: String(raw.reason ?? raw.appointmentReason ?? '').slice(0, 200),
    sendReminder: typeof raw.sendReminder === 'boolean' ? raw.sendReminder : undefined,
    reminderChannels: Array.isArray(raw.reminderChannels)
      ? raw.reminderChannels.map(ch => String(ch).toLowerCase()).filter(ch => ['email', 'sms'].includes(ch)) : [],
    isRecurring: Boolean(raw.isRecurring ?? Number(raw.rcNumber ?? raw.occurrenceCount ?? 0) > 0),
    frequency: toDisplayText(raw.frequency),

    rcNumber: toSafeInt(raw.rcNumber ?? raw.occurrenceCount) || 0,
    meetingUrl: isApprovedMeetingUrl(raw.meetingUrl, approvedHosts) ? raw.meetingUrl : '',
    status: normalizeStatus(raw),
    appointmentTypeId: toSafeInt(raw.appointmentTypeId) || null,
    version: typeof (raw.version ?? raw.expectedVersion) === 'string'
      ? String(raw.version ?? raw.expectedVersion).trim().slice(0, 128)
      : '',
    isSync: Boolean(raw.isSync),
    syncAdminCalendar: Boolean(raw.syncAdminCalendar),
    palette: colorOf(raw.providerId ?? raw.patientId ?? id)
  }
}

export function normalizeAppointments(data, approvedHosts = APPROVED_MEETING_HOSTS) {
  return rowsOf(data)
    .map(r => normalizeAppointment(r, approvedHosts))
    .filter(Boolean)
    .slice(0, 1000)
}

export function normalizeAppointmentDetail(raw, approvedHosts = APPROVED_MEETING_HOSTS) {
  const base = normalizeAppointment(raw, approvedHosts)
  if (!base) return null
  return {
    ...base,
    appointmentDate: base.start.slice(0, 10),
    sTime: base.start.slice(11, 16),
    eTime: base.end.slice(11, 16)
  }
}

function googleDateValue(v) {
  if (v && typeof v === 'object') return v.dateTime ?? v.date ?? v.iso ?? ''
  return v ?? ''
}

export function normalizeGoogleEvent(raw, index = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rawId = raw.id ?? raw.eventId ?? raw.googleEventId ?? `gcal-${index}`
  const id = isOpaqueId(rawId) ? `gcal-${String(rawId)}` : `gcal-${index}`
  const startRaw = googleDateValue(raw.start ?? raw.startTime ?? raw.startDateTime)
  const endRaw = googleDateValue(raw.end ?? raw.endTime ?? raw.endDateTime)
  const isAllDay = Boolean(
    raw.isAllDay ??
    raw.allDay ??
    (typeof startRaw === 'string' && DATE_RE.test(startRaw.trim()))
  )

  let start = toIso(startRaw)
  let end = toIso(endRaw)
  if (!start && typeof startRaw === 'string' && DATE_RE.test(startRaw.trim())) {
    start = `${startRaw.trim()}T00:00:00`
  }
  if (!end && start) {
    end = moment(start, 'YYYY-MM-DDTHH:mm:ss', true).add(30, 'minutes').format('YYYY-MM-DDTHH:mm:ss')
  }
  if (!start || !end) return null
  /* Google sometimes returns zero-length or inverted ranges — widen them to a
     30 minute window so the event can still be rendered. */
  if (!moment(end, 'YYYY-MM-DDTHH:mm:ss', true).isAfter(moment(start, 'YYYY-MM-DDTHH:mm:ss', true))) {
    end = moment(start, 'YYYY-MM-DDTHH:mm:ss', true).add(30, 'minutes').format('YYYY-MM-DDTHH:mm:ss')
  }

  return {
    id,
    title: toDisplayText(raw.summary ?? raw.title ?? raw.subject, 'Google Calendar Event'),
    start,
    end,
    isAllDay,
    source: 'google',
    readOnly: true
  }
}

export function normalizeGoogleEvents(data) {
  return rowsOf(data)
    .map((r, i) => normalizeGoogleEvent(r, i))
    .filter(Boolean)
    .slice(0, 500)
}

// Only report delivery outcomes explicitly returned by the server, not booking success.
export function notificationSummary(response) {
  const data = response?.data ?? response
  return ['email', 'sms'].flatMap(channel => {
    const value = data?.[`${channel}Status`] ?? data?.notifications?.[channel]?.status
    const status = String(value ?? '').toLowerCase()
    if (!['failed', 'undelivered', 'bounced', 'queued', 'pending', 'sent', 'delivered'].includes(status)) return []
    return [`${channel === 'sms' ? 'SMS' : 'Email'}: ${status}`]
  }).join(' · ')
}

export function validateDraft(d) {
  const e = {}
  if (!isOpaqueId(d.providerId) || String(d.providerId) === '0') e.providerId = 'Please select a provider.'
  if (!isOpaqueId(d.patientId) || String(d.patientId) === '0') e.patientId = 'Please select a patient.'

  if (!DATE_RE.test(String(d.appointmentDate || '')) || !moment(d.appointmentDate, 'YYYY-MM-DD', true).isValid()) {
    e.appointmentDate = 'Please enter a valid date.'
  } else if (moment(d.appointmentDate, 'YYYY-MM-DD').isBefore(moment(), 'day')) {
    e.appointmentDate = 'Past dates are not allowed.'
  }

  if (!TIME_RE.test(String(d.sTime || ''))) e.sTime = 'Start time is required.'
  if (!TIME_RE.test(String(d.eTime || ''))) e.eTime = 'End time is required.'

  if (!e.sTime && !e.eTime) {
    const diff = moment(d.eTime, 'HH:mm', true).diff(moment(d.sTime, 'HH:mm', true), 'minutes')
    if (diff < SCHEDULER_SETTINGS.minAppointmentMinutes) {
      e.eTime = `Appointment must be at least ${SCHEDULER_SETTINGS.minAppointmentMinutes} minutes long and end after it starts.`
    }
  }

  if (!e.appointmentDate && !e.sTime && d.appointmentDate === moment().format('YYYY-MM-DD')) {
    const startDT = moment(`${d.appointmentDate} ${d.sTime}`, 'YYYY-MM-DD HH:mm', true)
    if (startDT.isValid() && startDT.isBefore(moment())) e.sTime = 'Start time cannot be in the past.'
  }

  if (!d.id && d.isRecurring) {
    if (!FREQUENCY_OPTIONS.some(f => f.value === d.frequency)) e.frequency = 'Please select a frequency.'
    const n = Number(d.rcNumber)
    if (!Number.isInteger(n) || n < 2 || n > SCHEDULER_SETTINGS.maxOccurrenceCount) {
      e.rcNumber = `Enter between 2 and ${SCHEDULER_SETTINGS.maxOccurrenceCount} appointments.`
    }
  }
  return e
}

function safeTimeZone() {
  return 'UTC'
}

export function toAppointmentPayload(d) {
  if (Object.keys(validateDraft(d)).length > 0) throw new Error('Invalid appointment.')

  const start = moment(`${d.appointmentDate} ${d.sTime}`, 'YYYY-MM-DD HH:mm', true)
  const end = moment(`${d.appointmentDate} ${d.eTime}`, 'YYYY-MM-DD HH:mm', true)
  if (!start.isValid() || !end.isValid()) throw new Error('Invalid appointment.')

  const startIso = start.format('YYYY-MM-DDTHH:mm:ss')
  const endIso = end.format('YYYY-MM-DDTHH:mm:ss')

  return {
    id: toSafeInt(d.id),
    providerId: toSafeInt(d.providerId),
    patientId: toSafeInt(d.patientId),
    staffId: 0,
    userId: 0,
    telehealth: Boolean(d.telehealth),
    patientJoin: Boolean(d.patientJoin),
    appointmentDate: startIso,
    startTime: startIso,
    endTime: endIso,
    comments: '',
    insuranceId: 0,
    appointmentType: '',
    appointmentStatus: String(d.status || d.appointmentStatus || ''),
    appointmentReason: '',
    cptCode: '',
    duration: end.diff(start, 'minutes'),
    meetingUrl: isApprovedMeetingUrl(d.meetingUrl) ? String(d.meetingUrl) : '',
    frequency: d.isRecurring ? String(d.frequency) : '',
    rcNumber: d.isRecurring ? Number(d.rcNumber) : 0,
    deleted: false,

    patientName: toDisplayText(d.patientLabel),
    employeeName: toDisplayText(d.providerLabel),
    status: String(d.status || d.appointmentStatus || ''),
    practiceId: toSafeInt(d.practiceId)
  }
}

export function toDeletePayload({ id, mode }) {
  if (!isOpaqueId(id)) throw new Error('Invalid appointment.')
  if (!['single', 'future', 'all'].includes(mode)) throw new Error('Invalid scope.')
  return { id: String(id), deleted: true, scope: mode }
}

export function toSwapPayload(d) {
  if (!isOpaqueId(d.id) || !isOpaqueId(d.providerId)) throw new Error('Invalid appointment.')
  if (!DATE_RE.test(d.appointmentDate) || !TIME_RE.test(d.sTime) || !TIME_RE.test(d.eTime)) {
    throw new Error('Invalid appointment.')
  }
  const start = moment(`${d.appointmentDate} ${d.sTime}`, 'YYYY-MM-DD HH:mm', true)
  const end = moment(`${d.appointmentDate} ${d.eTime}`, 'YYYY-MM-DD HH:mm', true)
  if (!start.isValid() || !end.isValid() || end.diff(start, 'minutes') < SCHEDULER_SETTINGS.minAppointmentMinutes) {
    throw new Error('Invalid appointment.')
  }
  return {
    id: String(d.id),
    providerId: String(d.providerId),
    appointmentDate: start.format('YYYY-MM-DD'),
    startTime: start.format('YYYY-MM-DDTHH:mm:ss'),
    endTime: end.format('YYYY-MM-DDTHH:mm:ss')
  }
}
/* ---------------- Calendar time (POST /Scheduler/calendar-time, multi-provider) ----------------
   Response: days[] = { date, dayKey, startTime, endTime, invalidSchedule, providers:[{providerId,
   working, timeOff, invalidSchedule, workingBlocks, breaks}] }.
   Yahan har day ko flatten kar dete hain taake grid aur purana single-provider code dono chalein:
   - startTime/endTime = server ka display envelope (sab selected providers ka earliest start .. latest end)
   - workingBlocks/breaks = selected providers ka merged union
   - single provider ho to wahi provider ka apna schedule (validation ke liye)
*/

function calHm(value) {
  const s = String(value ?? '').slice(0, 5)
  return TIME_RE.test(s) ? s : ''
}

function calBlocks(list) {
  return (Array.isArray(list) ? list : [])
    .map((row) => ({ start: calHm(row?.start ?? row?.startTime), end: calHm(row?.end ?? row?.endTime) }))
    .filter((row) => row.start && row.end && row.end > row.start)
    .sort((a, b) => a.start.localeCompare(b.start))
}

function calInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function calMinutes(hm) {
  const [h, m] = String(hm).split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN
}

/** Overlapping/adjacent ranges ko merge karta hai (union of time windows). */
export function mergeTimeRanges(list = []) {
  const out = []
  calBlocks(list).forEach((row) => {
    const last = out[out.length - 1]
    if (last && calMinutes(row.start) <= calMinutes(last.end)) {
      if (calMinutes(row.end) > calMinutes(last.end)) last.end = row.end
    } else {
      out.push({ ...row })
    }
  })
  return out
}

export function normalizeCalendarTime(raw, requestedIds = []) {
  const outer = raw && typeof raw === 'object' ? (raw.data && typeof raw.data === 'object' ? raw.data : raw) : {}
  const daysRaw = Array.isArray(outer.days) ? outer.days : []
  const wanted = [...new Set((Array.isArray(requestedIds) ? requestedIds : []).map((x) => calInt(x)).filter(Boolean))]
  const single = wanted.length === 1

  const days = daysRaw.map((day) => {
    const date = String(day?.date || '').slice(0, 10)
    let providers = (Array.isArray(day?.providers) ? day.providers : [])
      .map((row) => ({
        providerId: calInt(row?.providerId),
        working: Boolean(row?.working),
        timeOff: Boolean(row?.timeOff),
        invalidSchedule: Boolean(row?.invalidSchedule),
        workingBlocks: calBlocks(row?.workingBlocks),
        breaks: calBlocks(row?.breaks)
      }))
      .filter((row) => row.providerId)
      .sort((a, b) => a.providerId - b.providerId)

    /* Backward compatibility: agar backend purana flat shape de (providers[] ke baghair),
       to usi day ke fields se ek provider row bana lete hain. */
    if (providers.length === 0) {
      const flatBlocks = calBlocks(day?.workingBlocks)
      const flatBreaks = calBlocks(day?.breaks)
      if (day?.working || day?.timeOff || flatBlocks.length) {
        providers = [{
          providerId: wanted[0] || 0,
          working: Boolean(day?.working),
          timeOff: Boolean(day?.timeOff),
          invalidSchedule: Boolean(day?.invalidSchedule),
          workingBlocks: flatBlocks,
          breaks: flatBreaks
        }]
      }
    }

    /* Single provider: sirf usi ka data (booking validation isi par chalti hai).
       Multiple: sab selected providers ka union. */
    const scoped = single ? providers.filter((row) => row.providerId === wanted[0]) : providers
    const rows = scoped
    const active = rows.filter((row) => row.working && !row.timeOff && !row.invalidSchedule)

    return {
      date,
      dayKey: String(day?.dayKey || '').slice(0, 10),
      startTime: calHm(day?.startTime) || null,
      endTime: calHm(day?.endTime) || null,
      invalidSchedule: Boolean(day?.invalidSchedule) || rows.some((row) => row.invalidSchedule),
      providers,
      working: rows.some((row) => row.working),
      timeOff: rows.length > 0 && rows.every((row) => row.timeOff),
      workingBlocks: mergeTimeRanges(active.flatMap((row) => row.workingBlocks)),
      breaks: mergeTimeRanges(rows.flatMap((row) => row.breaks))
    }
  })

  return {
    ...outer,
    providerIds: wanted,
    days: days.filter((day) => day.date)
  }
}
