import moment from 'moment'

export const SYNTHETIC_SCOPE = {
  practiceId: '999001',
  practiceLabel: 'DEMO Practice (synthetic)',
  permittedPracticeIds: [{ value: '999001', label: 'DEMO Practice (synthetic)' }]
}

export const SYNTHETIC_PROVIDERS = [
  { value: '101', label: 'Provider Avery (DEMO)' },
  { value: '102', label: 'Provider Blake (DEMO)' },
  { value: '103', label: 'Provider Casey (DEMO)' },
  { value: '104', label: 'Provider Devon (DEMO)' }
]

export const SYNTHETIC_PATIENTS = {
  101: [
    { value: '201', label: 'DEMO Patient 01' },
    { value: '202', label: 'DEMO Patient 02' },
    { value: '203', label: 'DEMO Patient 03' }
  ],
  102: [
    { value: '204', label: 'DEMO Patient 04' },
    { value: '205', label: 'DEMO Patient 05' }
  ],
  103: [
    { value: '206', label: 'DEMO Patient 06' },
    { value: '207', label: 'DEMO Patient 07' },
    { value: '208', label: 'DEMO Patient 08' }
  ],
  104: [{ value: '209', label: 'DEMO Patient 09' }, { value: '210', label: 'DEMO Patient 10' }]
}

const SCHEDULE = {
  101: { startTime: '09:00:00', endTime: '17:00:00' },
  102: { startTime: '08:00:00', endTime: '16:00:00' },
  103: { startTime: '10:00:00', endTime: '18:00:00' },
  104: { startTime: '07:30:00', endTime: '15:30:00' }
}

const TEMPLATES = [
  { at: 8.5, minutes: 30, provider: 0, patient: 0, telehealth: false },
  { at: 9.25, minutes: 45, provider: 1, patient: 0, telehealth: true },
  { at: 10.5, minutes: 30, provider: 2, patient: 1, telehealth: false },
  { at: 11.25, minutes: 60, provider: 3, patient: 0, telehealth: false },
  { at: 13, minutes: 30, provider: 0, patient: 2, telehealth: true },
  { at: 14, minutes: 45, provider: 1, patient: 1, telehealth: false },
  { at: 15.5, minutes: 30, provider: 2, patient: 2, telehealth: false },
  { at: 16.25, minutes: 30, provider: 3, patient: 0, telehealth: true }
]

const edits = new Map()
const created = []
const deleted = new Set()
let createCounter = 0

export function getSyntheticScope() {
  return { ...SYNTHETIC_SCOPE, permittedPracticeIds: [...SYNTHETIC_SCOPE.permittedPracticeIds] }
}

export function getSyntheticProviders() {
  return SYNTHETIC_PROVIDERS.map(p => ({ ...p }))
}

export function getSyntheticPatients(providerId) {
  const list = SYNTHETIC_PATIENTS[String(providerId)] || []
  return list.map(p => ({ ...p }))
}

export function getSyntheticSchedule(providerId) {
  const s = SCHEDULE[String(providerId)]
  return s ? { ...s } : null
}

function buildBase(startDate, endDate) {
  const start = moment(startDate, 'YYYY-MM-DD', true)
  const end = moment(endDate, 'YYYY-MM-DD', true)
  if (!start.isValid() || !end.isValid()) return []
  const days = Math.min(end.diff(start, 'days'), 62)
  if (days < 0) return []

  const out = []
  for (let dayNo = 0; dayNo < days; dayNo += 1) {
    const day = start.clone().add(dayNo, 'days')
    if (day.day() === 0 || day.day() === 6) continue

    TEMPLATES.forEach((t, i) => {
      if ((dayNo + i) % 3 === 0) return
      const provider = SYNTHETIC_PROVIDERS[t.provider % SYNTHETIC_PROVIDERS.length]
      const patientList = SYNTHETIC_PATIENTS[provider.value] || []
      const patient = patientList[t.patient % Math.max(patientList.length, 1)]
      if (!patient) return

      const s = day.clone().hour(Math.floor(t.at)).minute(Math.round((t.at % 1) * 60)).second(0)
      const e = s.clone().add(t.minutes, 'minutes')
      const id = `demo-${day.format('YYYYMMDD')}-${i}`
      out.push({
        id,
        providerId: provider.value,
        providerName: provider.label,
        patientId: patient.value,
        patientName: patient.label,
        startTime: s.format('YYYY-MM-DDTHH:mm:ss'),
        endTime: e.format('YYYY-MM-DDTHH:mm:ss'),
        telehealth: t.telehealth,
        isRecurring: false,
        frequency: '',
        rcNumber: 0,
        meetingUrl: ''
      })
    })
  }
  return out
}

export function getSyntheticAppointments({ startDate, endDate, providerId }) {
  const base = buildBase(startDate, endDate).map(row => ({ ...row, ...(edits.get(row.id) || {}) }))
  const all = [...base, ...created.map(row => ({ ...row, ...(edits.get(row.id) || {}) }))]
  return all.filter(row => {
    if (deleted.has(row.id)) return false
    if (providerId && String(providerId) !== '-1' && String(row.providerId) !== String(providerId)) return false
    const date = String(row.startTime || '').slice(0, 10)
    return date >= String(startDate) && date < String(endDate)
  })
}

export function findSyntheticAppointment(id) {
  const key = String(id)
  if (deleted.has(key)) return null
  const match = /^demo-(\d{8})-\d+$/.exec(key)
  let base = []
  if (match) {
    const day = moment(match[1], 'YYYYMMDD', true)
    if (day.isValid()) {
      base = buildBase(day.format('YYYY-MM-DD'), day.clone().add(1, 'days').format('YYYY-MM-DD'))
    }
  }
  const candidates = [...base, ...created].map(row => ({ ...row, ...(edits.get(String(row.id)) || {}) }))
  const hit = candidates.find(row => String(row.id) === key)
  return hit ? { ...hit } : null
}

function labelOf(list, id) {
  const hit = list.find(x => String(x.value) === String(id))
  return hit ? hit.label : ''
}

export function saveSyntheticAppointment(payload) {
  const providerName = labelOf(SYNTHETIC_PROVIDERS, payload.providerId) || 'Provider (DEMO)'
  const allPatients = Object.values(SYNTHETIC_PATIENTS).flat()
  const patientName = labelOf(allPatients, payload.patientId) || 'DEMO Patient'

  if (payload.id) {
    edits.set(String(payload.id), {
      providerId: payload.providerId,
      providerName,
      patientId: payload.patientId,
      patientName,
      startTime: payload.startTime,
      endTime: payload.endTime,
      telehealth: payload.telehealth,
      isRecurring: payload.rcNumber > 0,
      frequency: payload.frequency,
      rcNumber: payload.rcNumber
    })
    return String(payload.id)
  }

  createCounter += 1
  const id = `demo-new-${createCounter}`
  created.push({
    id,
    providerId: payload.providerId,
    providerName,
    patientId: payload.patientId,
    patientName,
    startTime: payload.startTime,
    endTime: payload.endTime,
    telehealth: payload.telehealth,
    isRecurring: payload.rcNumber > 0,
    frequency: payload.frequency,
    rcNumber: payload.rcNumber,
    meetingUrl: ''
  })
  return id
}

export function deleteSyntheticAppointment(id) {
  deleted.add(String(id))
}

export function swapSyntheticAppointment(payload) {
  const providerName = labelOf(SYNTHETIC_PROVIDERS, payload.providerId) || 'Provider (DEMO)'
  edits.set(String(payload.id), {
    providerId: payload.providerId,
    providerName,
    startTime: payload.startTime,
    endTime: payload.endTime
  })
}
