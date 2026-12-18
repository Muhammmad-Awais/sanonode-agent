import { useCallback, useEffect, useRef, useState } from 'react'
import { isOpaqueId, rowsOf } from '../schedulerHelpers'
import { schedulerApi } from '../schedulerApi'

export const emptyLoader = async () => []

const text = (v, max = 300) =>
  typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : ''

const num = (v, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

export const toList = v => {
  if (Array.isArray(v)) {
    return v
      .map(x => text(x && typeof x === 'object' ? x.name ?? x.label : x, 80))
      .filter(Boolean)
      .slice(0, 50)
  }
  if (typeof v === 'string') {
    return v
      .split(',')
      .map(s => s.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 50)
  }
  return []
}

const idOf = raw => {
  const v = raw?.id ?? raw?.publicId
  return isOpaqueId(v) ? String(v) : ''
}

/* Loads a list from the API. Starts empty, never shows placeholder rows. */
export function useAsyncList(loader, normalize, onError) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const alive = useRef(true)
  const loaderRef = useRef(loader)
  const normalizeRef = useRef(normalize)
  const onErrorRef = useRef(onError)
  useEffect(() => {
    loaderRef.current = loader
    normalizeRef.current = normalize
    onErrorRef.current = onError
  }, [loader, normalize, onError])

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const data = await loaderRef.current()
      if (alive.current) setRows(rowsOf(data).map(normalizeRef.current).filter(Boolean).slice(0, 500))
    } catch (error) {
      /* List khaali dikhti hai, aur status ke hisaab se ek hi English snackbar jati hai
         (dedupe + tone reportError karta hai). */
      if (alive.current) setRows([])
      if (alive.current) onErrorRef.current?.(error)
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    alive.current = true
    reload()
    return () => {
      alive.current = false
    }
  }, [reload])

  return { rows, loading, reload }
}

export function normalizeType(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = idOf(raw)
  const name = text(raw.name ?? raw.typeName, 120)
  if (!id || !name) return null
  return {
    id,
    name,
    duration: num(raw.duration ?? raw.durationMinutes, 30),
    bufferBefore: num(raw.bufferBefore ?? raw.bufferBeforeMinutes),
    bufferAfter: num(raw.bufferAfter ?? raw.bufferAfterMinutes),
    visitMode: text(raw.visitMode ?? raw.visitType, 40),
    patientType: text(raw.patientType, 40),
    defaultCpt: text(raw.defaultCpt ?? raw.cptCode, 20),
    resources: toList(raw.resources),
    requiredForms: toList(raw.requiredForms),
    prepInstructions: text(raw.prepInstructions, 1000),
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#2563eb',
    version: text(raw.version ?? raw.expectedVersion ?? raw.rowVersion, 128)
  }
}

export function normalizeWaitlist(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = idOf({ id: raw.waitlistId ?? raw.id ?? raw.publicId })
  const patient = text(raw.patient ?? raw.patientName ?? raw.patientDisplayName, 120)
  if (!id || !patient) return null
  return {
    id,
    patient,
    patientId: raw.patientId,
    providerId: raw.providerId,
    phone: text(raw.phone ?? raw.smsPhone, 40),
    provider: text(raw.provider ?? raw.providerName ?? raw.providerDisplayName, 120),
    type: text(raw.type ?? raw.appointmentType, 120),
    priority: text(raw.priority, 20) || 'Normal',
    preferredWindow: text(raw.preferredWindow, 80),
    status: text(raw.status, 80) || 'Waiting',
    /* Optimistic-concurrency version — withdraw/offer/accept isi ke saath jate hain. */
    version: text(raw.version ?? raw.expectedVersion ?? raw.rowVersion, 80)
  }
}

export function normalizeSeries(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = idOf(raw)
  const title = text(raw.title ?? raw.name, 160)
  if (!id || !title) return null
  return {
    id,
    title,
    kind: text(raw.kind ?? raw.type, 40),
    frequency: text(raw.frequency ?? raw.recurrence, 80),
    sessions: num(raw.sessions ?? raw.totalSessions),
    enrolled: num(raw.enrolled),
    capacity: num(raw.capacity, 1)
  }
}

export function normalizeRoom(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = isOpaqueId(raw.roomId ?? raw.id) ? String(raw.roomId ?? raw.id) : ''
  if (!id) return null
  return {
    id,
    patient: text(raw.patient ?? raw.patientName ?? raw.patientDisplayName, 120),
    provider: text(raw.provider ?? raw.providerName ?? raw.providerDisplayName, 120),
    time: text(raw.time ?? raw.startTime, 40),
    waitingRoom: text(raw.waitingRoom ?? raw.status, 80) || 'Scheduled',
    link: text(raw.link ?? raw.meetingUrl, 500)
  }
}

export function normalizeBlock(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = idOf(raw)
  if (!id) return null
  return {
    id,
    title: text(raw.title ?? raw.reason ?? raw.name, 120) || 'Blocked',
    start: text(raw.start ?? raw.startTime, 40),
    end: text(raw.end ?? raw.endTime, 40)
  }
}

/* ── Form hydration (backend ke read-only rule endpoints se) ─────────────────
   Backend par reminder/online-booking rules ka endpoint nahi hai. UI apne form
   values in read-only sources se pehle se bhar leta hai — taake user ko khaali
   form na dikhe, aur save par asli payload jaye:
     · Appointment types  → GET /Scheduler/appointment-types (bookableIds)
     · Weekly template    → GET /ProviderScheduler/{id}/weekly-template (open days)
     · Time-off           → GET /ProviderScheduler/{id}/time-off (blocked days)
     · Capacity           → GET /ProviderScheduler/{id}/capacity (slot length)  */

export const hydrateOnlineBooking = async (providerId = null, onError) => {
  /* Failures call-site tak jati hain (ek English snackbar ke liye); hydrate khud chalti rehti hai. */
  const [types, template] = await Promise.all([
    schedulerApi.getAppointmentTypes().catch((error) => {
      onError?.(error)
      return []
    }),
    providerId
      ? schedulerApi.getProviderWeeklyTemplate(providerId).catch((error) => {
          onError?.(error)
          return null
        })
      : Promise.resolve(null)
  ])
  const bookableIds = (rowsOf(types) || [])
    .map(row => String(row?.id ?? row?.appointmentTypeId ?? ''))
    .filter(Boolean)
    .slice(0, 50)
  const days = Array.isArray(template?.days) ? template.days : []
  const openDays = days
    .filter(day => day && (day.working ?? day.enabled))
    .map(day => text(day.dayKey ?? day.key ?? '', 4).toLowerCase())
    .filter(Boolean)
  return {
    bookableIds,
    leadTimeHours: 0,
    cancelWindowHours: 0,
    intakeGating: false,
    cancellationFee: 0,
    slotDuration: num(template?.slotDuration, 30),
    openDays,
    hasWeekend: openDays.includes('sat') || openDays.includes('sun')
  }
}

export const hydrateReminders = async (providerId = null, onError) => {
  const [template, capacity] = await Promise.all([
    providerId
      ? schedulerApi.getProviderWeeklyTemplate(providerId).catch((error) => {
          onError?.(error)
          return null
        })
      : Promise.resolve(null),
    providerId
      ? schedulerApi.getProviderCapacity(providerId).catch((error) => {
          onError?.(error)
          return null
        })
      : Promise.resolve(null)
  ])
  const days = Array.isArray(template?.days) ? template.days : []
  const openDays = days.filter(day => day && (day.working ?? day.enabled)).length
  return {
    channels: { email: true, sms: false, voice: false, push: false },
    twoWay: true,
    language: 'en',
    openDays,
    slotDuration: num(template?.slotDuration ?? capacity?.slotMinutes, 30),
    bufferMinutes: num(capacity?.bufferMinutes, 0)
  }
}
