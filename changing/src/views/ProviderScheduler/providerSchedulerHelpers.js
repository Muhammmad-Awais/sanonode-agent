/* ══════════════════════════════════════════════════════════════════════════
   ProviderScheduler — helpers (English messages, status-aware tones, DTO maps)

   Har error ka message/tone ek hi jagah se decide hota hai, taake har button par
   sahi snackbar aaye aur same error 4s mein dobara na aaye.
   ══════════════════════════════════════════════════════════════════════════ */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const OPAQUE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const CORRELATION_ID_RE = /^[A-Za-z0-9._-]{8,128}$/

/* Swagger (MD §1–§7) ke hisaab se status → English message. Server ka apna
   message ho to wohi dikhta hai; client apna message fabricate nahi karta. */
export const MESSAGES = {
  400: 'Invalid request. Please check the information you entered.',
  401: 'Your session has expired. Please sign in again.',
  403: "You don't have permission to do this action.",
  404: 'This feature is not available on the server yet.',
  405: 'The server does not allow this action (405).',
  409: 'This record conflicts with another change. Please refresh and try again.',
  422: 'Some information is invalid. Please check and try again.',
  428: 'This record was changed elsewhere. Please refresh and try again.',
  429: 'Too many requests. Please slow down and try again.',
  500: 'The service is unavailable. Please try again later.',
  501: 'This feature is not available on the server yet.',
  502: 'The service is unavailable. Please try again later.',
  503: 'The service is unavailable. Please try again later.',
  504: 'The request timed out. Please try again.',
  default: 'Something went wrong. Please try again.'
}

/** Snackbar tone: critical errors red, permission/validation amber, "not available yet" blue. */
export function errorTone(status) {
  const code = Number(status) || 0
  if (code === 401) return 'error'
  if (code === 403) return 'warning'
  if (code === 404 || code === 405 || code === 501) return 'info'
  if (code === 400 || code === 409 || code === 422 || code === 428 || code === 429) return 'warning'
  return 'error'
}

export function safeErrorMessage(status, correlationId = '', context = '', detail = '') {
  const prefix = typeof context === 'string' && context.length <= 48 ? `${context}: ` : ''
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
    /* 404/501 = backend par endpoint nahi — UI "not available yet" dikhata hai. */
    this.missing = this.status === 404 || this.status === 501
  }
}

export function configurationError(context = 'Provider Scheduler') {
  return new SafeError(503, '', context)
}

/** String ya Error dono se ek English line. */
export function safeClientMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (typeof error === 'string') return error.trim().slice(0, 200)
  if (error instanceof SafeError) return error.message
  if (error?.name === 'AbortError' || error?.name === 'ERR_CANCELED') return ''
  const serverText = String(error?.detail || error?.serverMessage || '').trim()
  if (serverText) return serverText.slice(0, 200)
  const status = Number(error?.status) || 0
  if (status && MESSAGES[status]) return MESSAGES[status]
  return fallback
}

/* Snackbar dedupe: same message 4s ke andar dobara nahi (user disturb na ho). */
const recent = new Map()
export function shouldShowMessage(message, windowMs = 4000) {
  const key = String(message || '').trim()
  if (!key) return false
  const now = Date.now()
  const last = recent.get(key) || 0
  if (now - last < windowMs) return false
  recent.set(key, now)
  if (recent.size > 120) {
    for (const [k, at] of recent) if (now - at > windowMs * 4) recent.delete(k)
  }
  return true
}

/* ── chhote validators / formatters ─────────────────────────────────────── */

export const isOpaqueId = (value) => OPAQUE_ID_RE.test(String(value ?? ''))
export const positiveInt = (value) => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : 0
}
export const isoDate = (value) => (DATE_RE.test(String(value || '')) ? String(value) : '')
export const hhmm = (value) => {
  const text = String(value || '')
  if (TIME_RE.test(text)) return text
  const match = /^(\d{2}):(\d{2})/.exec(text)
  return match && TIME_RE.test(`${match[1]}:${match[2]}`) ? `${match[1]}:${match[2]}` : ''
}
export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const addDaysIso = (iso, days) => {
  const base = isoDate(iso) ? new Date(`${iso}T00:00:00`) : new Date()
  base.setDate(base.getDate() + Number(days || 0))
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`
}
export const newIdempotencyKey = (prefix = 'ps') => {
  const rand = () => Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now().toString(36)}-${rand()}`
}
export const toMins = (value) => {
  const [h, m] = String(value || '00:00').split(':').map(Number)
  return h * 60 + (m || 0)
}
export const hoursLabel = (start, end) => {
  const diff = toMins(end) - toMins(start)
  if (diff <= 0) return ''
  const h = Math.floor(diff / 60)
  const m = diff % 60
  return m ? `${h}h ${m}m` : `${h}h`
}
export const initials = (name = '') =>
  String(name)
    .replace(/^(dr\.?|np|pa)\s+/i, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?'

export const daysBetween = (a, b) => {
  if (!a || !b) return 1
  const diff = Math.round((new Date(b) - new Date(a)) / 86400000) + 1
  return diff > 0 ? diff : 1
}

export const fmtDate = (d) => {
  if (!d) return ''
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return String(d)
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

/* ── day keys (swagger: exactly 7 lowercase keys) ───────────────────────── */

export const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export const keyOfDay = (label) => {
  const idx = DAY_LABELS.findIndex((d) => d.toLowerCase() === String(label || '').toLowerCase())
  if (idx >= 0) return DAY_KEYS[idx]
  const short = String(label || '').toLowerCase().slice(0, 3)
  return DAY_KEYS.includes(short) ? short : ''
}
export const labelOfKey = (key) => {
  const idx = DAY_KEYS.indexOf(String(key || '').toLowerCase().slice(0, 3))
  return idx >= 0 ? DAY_LABELS[idx] : ''
}

/** 7 dinon ka default template — off days par null times (swagger requirement).
 *  Working days get empty start/end so the API remains authoritative.
 *  UI shows empty until the API returns actual working hours. */
export function makeWeek() {
  return DAY_LABELS.map((day, idx) => {
    const working = idx < 5
    return {
      day,
      dayKey: DAY_KEYS[idx],
      enabled: working,
      start: '',
      end: '',
      slotMinutes: 30,
      /* Same time par kitni appointments (overbooking) — default 1 */
      maxConcurrent: 1,
      types: [],
      breaks: []
    }
  })
}

/* ── response normalizers (swagger responses documented nahi hain) ──────── */

const unwrap = (raw) => (raw && typeof raw === 'object' && raw.data != null ? raw.data : raw)
const asArray = (raw) => {
  if (Array.isArray(raw)) return raw
  const body = unwrap(raw)
  if (Array.isArray(body)) return body
  if (Array.isArray(body?.items)) return body.items
  if (Array.isArray(body?.rows)) return body.rows
  if (Array.isArray(body?.results)) return body.results
  return []
}

export function normalizeFacilities(raw) {
  return asArray(raw)
    .map((row) => {
      const id = positiveInt(row?.locationId ?? row?.facilityId ?? row?.id)
      const name = String(row?.name ?? row?.facilityName ?? row?.locationName ?? '').trim()
      return id && name ? { id, name } : null
    })
    .filter(Boolean)
}

export function normalizeProviders(raw) {
  return asArray(raw)
    .map((row) => {
      const id = positiveInt(row?.id ?? row?.providerId)
      const name =
        `${row?.firstName || ''} ${row?.lastName || ''}`.trim() ||
        String(row?.name || row?.displayName || '').trim() ||
        (id ? `Provider #${id}` : '')
      const specialty = String(
        row?.typeOfLicense || row?.positionTitle || row?.specialty || row?.specialization || ''
      ).slice(0, 80)
      return id && name ? { id, name, specialty } : null
    })
    .filter(Boolean)
}

/** GET weekly-template → internal day rows (7, hamesha complete). */
export function normalizeWeeklyTemplate(raw) {
  const outer = raw || {}
  const body = unwrap(raw) || {}
  const rows = Array.isArray(body.days) ? body.days : Array.isArray(body) ? body : []
  const slotDuration = positiveInt(body.slotDuration)
  const base = makeWeek()
  const days = base.map((day) => {
    const hit = rows.find(
      (row) => keyOfDay(row?.dayKey ?? row?.day ?? row?.key) === day.dayKey
    )
    if (!hit) return day
    const working = Boolean(hit.working ?? hit.enabled ?? hit.isWorking)
    return {
      day: day.day,
      dayKey: day.dayKey,
      enabled: working,
      start: working ? hhmm(hit.start ?? hit.startTime) : '',
      end: working ? hhmm(hit.end ?? hit.endTime) : '',
      slotMinutes: working ? positiveInt(hit.slotMinutes ?? hit.slotDuration) : null,
      maxConcurrent: working ? Math.min(20, Math.max(1, positiveInt(hit.maxConcurrent ?? hit.concurrentSlots ?? hit.parallelSlots))) : null,
      types: Array.isArray(hit.types)
        ? hit.types.map((t) => positiveInt(t)).filter(Boolean).slice(0, 100)
        : [],
      breaks: Array.isArray(hit.breaks)
        ? hit.breaks
            .map((b) => ({ start: hhmm(b?.start), end: hhmm(b?.end) }))
            .filter((b) => b.start && b.end)
            .slice(0, 20)
        : []
    }
  })
  return {
    days,
    slotDuration,
    locationId: positiveInt(body.locationId) || null,
    /* version top-level ya capacity object ke andar — dono shapes handle karte hain. */
    version: String(body.version ?? body.expectedVersion ?? outer.version ?? outer.expectedVersion ?? '') || ''
  }
}

/** Internal days → PUT /weekly-template body (WeeklyScheduleRequest). */
/* Null / undefined / empty-string keys payload se hata dete hain — server ko sirf
   wohi fields jati hain jin ki real value hai (koi fallback/null nahi). */
export function stripEmpty(value) {
  if (Array.isArray(value)) return value.map((item) => stripEmpty(item))
  if (value && typeof value === 'object') {
    return Object.entries(value).reduce((acc, [key, inner]) => {
      const cleaned = stripEmpty(inner)
      if (cleaned === null || cleaned === undefined || cleaned === '') return acc
      acc[key] = cleaned
      return acc
    }, {})
  }
  return value
}

export function toWeeklyTemplatePayload({ days = [], locationId = null, slotDuration = null, expectedVersion = '', idempotencyKey = '', providerIds = [] } = {}) {
  const byKey = new Map()
  days.forEach((day) => {
    const key = day?.dayKey || keyOfDay(day?.day)
    if (key) byKey.set(key, day)
  })

  /* Template-level duration sirf tab bhejte hain jab caller ne real value di ho.
     Sab dinon ki apni value ho to yeh field chali jati hai (fallback nahi). */
  const templateSlot = positiveInt(slotDuration)
    ? Math.min(240, Math.max(5, positiveInt(slotDuration)))
    : null

  /* Multi-select: saare selected provider ids (duplicate aur invalid hata kar) */
  const pids = [
    ...new Set((Array.isArray(providerIds) ? providerIds : []).map((x) => positiveInt(x)).filter(Boolean))
  ]

  const body = {
    locationId: positiveInt(locationId) || null,
    slotDuration: templateSlot,
    expectedVersion: expectedVersion || null,
    idempotencyKey: idempotencyKey || newIdempotencyKey('weekly-template'),
    days: DAY_KEYS.map((key) => {
      const day = byKey.get(key) || {}
      const working = Boolean(day.enabled ?? day.working)
      /* Off day: koi time / duration / types nahi bhejte — sirf working:false. */
      if (!working) {
        return { dayKey: key, working: false }
      }
      const daySlot = positiveInt(day.slotMinutes ?? day.slotDuration)
      const types = [
        ...new Set((Array.isArray(day.types) ? day.types : []).map((t) => positiveInt(t)).filter(Boolean))
      ].slice(0, 100)
      return {
        dayKey: key,
        working: true,
        start: hhmm(day.start),
        end: hhmm(day.end),
        /* Agar duration select na ho to default 15 min slot — backend duration ke bina kaam nahi karta. */
        slotDuration: Math.min(240, Math.max(5, daySlot || 15)),
        /* Same-time bookings: working day par hamesha bhejte hain (1 = ek appointment) */
        maxConcurrent: positiveInt(day.maxConcurrent) ? Math.min(20, Math.max(1, positiveInt(day.maxConcurrent))) : null,
        types: types.length ? types : null,
        /* Breaks ka [] clear karta hai aur omit preserve — is liye empty array bhejte hain. */
        breaks: (Array.isArray(day.breaks) ? day.breaks : [])
          .map((b) => ({ start: hhmm(b?.start), end: hhmm(b?.end) }))
          .filter((b) => b.start && b.end)
          .slice(0, 20)
      }
    })
  }

  if (pids.length) body.providerIds = pids

  return stripEmpty(body)
}

export function normalizeTimeOffs(raw) {
  return asArray(raw)
    .map((row) => {
      const id = positiveInt(row?.id ?? row?.timeOffId)
      if (!id) return null
      const start = isoDate(row?.startDate ?? row?.start ?? row?.fromDate)
      const end = isoDate(row?.endDate ?? row?.end ?? row?.toDate) || start
      const allLocations = Boolean(row?.allLocations)
      const locationId = positiveInt(row?.locationId)
      return {
        id,
        type: String(row?.offType ?? row?.type ?? 'Time off').slice(0, 40),
        start,
        end,
        allLocations,
        locationId,
        location: allLocations
          ? 'All Locations'
          : String(row?.locationName ?? '') || (locationId ? `Location #${locationId}` : '—'),
        note: String(row?.note ?? '').slice(0, 200) || '—',
        version: String(row?.version ?? row?.expectedVersion ?? '') || ''
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
}

/* POST /ProviderScheduler/{providerId}/time-off — ProviderTimeOffRequest.
 * Provider-specific endpoint: body mein `providerIds` NAHI jata. */
export function toTimeOffPayload({ offType, startDate, endDate, note, locationId, allLocations, idempotencyKey }) {
  const body = {
    idempotencyKey: idempotencyKey || newIdempotencyKey('time-off'),
    allLocations: Boolean(allLocations),
    offType: String(offType || 'Vacation').trim().slice(0, 100),
    startDate: isoDate(startDate),
    endDate: isoDate(endDate) || isoDate(startDate),
    note: String(note || '').trim().slice(0, 500)
  }

  /* locationId sirf tab jab specific location chuni ho (null kabhi nahi) */
  const locId = positiveInt(locationId)
  if (!body.allLocations && locId) body.locationId = locId

  /* providerIds is endpoint par allowed nahi — kabhi na bhejein. */
  return body
}

export function normalizeCapacity(raw) {
  const outer = unwrap(raw) || {}
  const body = outer.capacity && typeof outer.capacity === 'object' ? outer.capacity : outer
  const has = (key) => body[key] != null
  return {
    slotsPerDay: positiveInt(body.dailyMax) || (has('slotsPerDay') ? positiveInt(body.slotsPerDay) : 0),
    newPatientPct: Math.min(100, Math.max(0, Number(body.newPatientPercent ?? body.newPatientPct ?? 0) || 0)),
    telehealthPct: Math.min(100, Math.max(0, Number(body.telehealthPct ?? body.telehealthPercent ?? 0) || 0)),
    overbookingLimit: Math.max(0, Number(body.overbookingLimit ?? 0) || 0),
    requireSupervision: Boolean(body.requireSupervision),
    supervisor: String(body.supervisor ?? body.supervisorName ?? '').slice(0, 120),
    resources: Array.isArray(body.resources) ? body.resources.map((r) => String(r).slice(0, 60)).slice(0, 20) : [],
    bufferMinutes: Math.min(240, Math.max(0, Number(body.bufferMinutes) || 0)),
    version: String(body.version ?? body.expectedVersion ?? '') || ''
  }
}

/** PUT /capacity body — strict contract keys only (unknown UI keys are rejected by backend).
 *  providerIds allowed nahi. expectedVersion = GET /capacity ka latest version; naya plan => null. */
export function toCapacityPayload(state = {}, expectedVersion = '', idempotencyKey = '') {
  const slots = Math.min(500, Math.max(1, positiveInt(state.slotsPerDay ?? state.dailyMax) || 1))
  const newPct = Math.min(100, Math.max(0, Number(state.newPatientPct ?? state.newPatientPercent) || 0))
  const body = {
    newPatientPercent: newPct,
    dailyMax: slots,
    bufferMinutes: Math.min(240, Math.max(0, Number(state.bufferMinutes) || 0)),
    idempotencyKey: idempotencyKey || newIdempotencyKey('capacity')
  }
  /* Server se version mila ho to wahi, warna naya plan = null. */
  body.expectedVersion = String(expectedVersion || '').trim() || null
  return body
}

export function normalizeCoverage(raw) {
  return asArray(raw)
    .map((row) => {
      const id = positiveInt(row?.id ?? row?.coverageRequestId)
      if (!id) return null
      const start = isoDate(row?.startDate ?? row?.start)
      const end = isoDate(row?.endDate ?? row?.end) || start
      const source = String(row?.sourceProviderName ?? row?.fromProviderName ?? row?.from ?? '').slice(0, 120)
      const cover = String(row?.coverProviderName ?? row?.toProviderName ?? row?.to ?? '').slice(0, 120)
      const details = Array.isArray(row.appointments) ? row.appointments : row.affectedAppointments
      const appointments = Array.isArray(details) ? details.filter(a => a && typeof a === 'object').map(a => ({
        patient: String(a.patientDisplayName ?? a.patientName ?? '—').slice(0, 120),
        date: isoDate(a.appointmentDate ?? a.date),
        time: hhmm(a.startTime ?? a.sTime)
      })) : []
      const rawStatus = String(row?.status ?? 'Pending').slice(0, 40)
      const status = /approv|accept/i.test(rawStatus)
        ? 'Approved'
        : /declin|reject|cancel/i.test(rawStatus)
          ? 'Declined'
          : 'Pending'
      return {
        id,
        from: source || '—',
        to: cover || '—',
        start,
        end,
        dates: start ? (start === end ? fmtDate(start) : `${fmtDate(start)} to ${fmtDate(end)}`) : '',
        appointments,
        affected: Number(row.affectedCount ?? (Array.isArray(row.affectedAppointments) ? appointments.length : row.affectedAppointments) ?? row.affected) || appointments.length,
        status,
        noticeSent: Boolean(row?.noticeSent ?? row?.patientsNotified),
        reassigned: Boolean(row?.reassigned ?? row?.appointmentsReassigned),
        version: String(row?.version ?? row?.expectedVersion ?? '') || ''
      }
    })
    .filter(Boolean)
}

export function normalizeUtilization(raw) {
  const body = unwrap(raw)
  const rows = Array.isArray(body?.providers) ? body.providers : body?.providerName ? [body] : asArray(raw)
  return rows.map((row) => {
      const provider = String(row?.provider ?? row?.providerName ?? row?.providerDisplayName ?? '').slice(0, 120)
      if (!provider) return null
      return {
        provider,
        booked: Number(row?.booked ?? row?.bookedSlots ?? 0) || 0,
        available: Number(row.totalSlots ?? row.totalAvailableSlots ?? row.available ?? row.availableSlots) || 0,
        free: row.freeSlots ?? row.remainingSlots,
        idleMinutes: row.idleMinutes ?? row.idleTimeMinutes,
        slotMinutes: positiveInt(row.slotMinutes ?? row.slotDuration),
        overbooked: Number(row?.overbooked ?? row?.overbookedSlots ?? 0) || 0
      }
    })
    .filter(Boolean)
}

/* ══════════════════════════════════════════════════════════════════════════
   Breaks — same time do breaks nahi, overlap nahi, working hours ke andar.
   Har break ke saath ek error string aati hai (index ke hisaab se), taake modal
   usi row ke niche laal line dikha sake — design change ke baghair.
   ══════════════════════════════════════════════════════════════════════════ */

export const BREAK_RULES_TEXT =
  'Breaks must sit inside the working hours, and no two breaks can share or overlap a time.'

export function breakErrors(breaks = [], day = {}) {
  const rows = Array.isArray(breaks) ? breaks : []
  const dayStart = toMins(hhmm(day.start) || '00:00')
  const dayEnd = toMins(hhmm(day.end) || '00:00')
  const working = Boolean(day.enabled)

  return rows.map((brk, idx) => {
    const start = hhmm(brk?.start)
    const end = hhmm(brk?.end)
    if (!start || !end) return 'Pick a start and end time.'
    const s = toMins(start)
    const e = toMins(end)
    if (e <= s) return 'The break end must be after its start.'
    if (working && (s < dayStart || e > dayEnd)) {
      return `The break must stay between ${hhmm(day.start)} and ${hhmm(day.end)}.`
    }
    const clash = rows.findIndex((other, oIdx) => {
      if (oIdx >= idx) return false
      const oStart = hhmm(other?.start)
      const oEnd = hhmm(other?.end)
      if (!oStart || !oEnd) return false
      /* overlap: s < oEnd && oStart < e  (same time included) */
      return s < toMins(oEnd) && toMins(oStart) < e
    })
    if (clash >= 0) {
      const other = rows[clash]
      return `This overlaps break ${clash + 1} (${hhmm(other?.start)}–${hhmm(other?.end)}). Two breaks cannot share a time.`
    }
    return ''
  })
}

export const hasBreakErrors = (breaks, day) => breakErrors(breaks, day).some(Boolean)
