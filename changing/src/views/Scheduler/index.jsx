/* ==========================================================================
   FILE: scheduler/index.jsx
   MODULE: Scheduler            (project path: src/views/Scheduler/index.jsx)
   Belongs to: Scheduler — main appointment calendar screen.
   ========================================================================== */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Spinner } from 'react-bootstrap'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import timeGridPlugin from '@fullcalendar/timegrid'
import interactionPlugin from '@fullcalendar/interaction'
import listPlugin from '@fullcalendar/list'
import ReactSelect from 'react-select'
import moment from 'moment'

import Icon from '../../components/sn/Icon'
import AppointmentDialog from './components/AppointmentDialog'
import {
  CALENDAR_PALETTE,
  VIEW_OPTIONS,
  ALL_PROVIDER_OPTION,
  STATUS_OPTIONS,
  SCHEDULER_SETTINGS,
  selectStyles
} from './constants'
import { colorOf, formatTimeRange, safeClientMessage } from './schedulerHelpers'
import { notify } from '../../utils/notifications'
import { shouldShowMessage } from './schedulerHelpers'
import GoogleCalendarModal, { GCAL_DRAG_MIME } from './components/GoogleCalendarModal'
import {
  configureSchedulerApi,
  getSchedulerAuthStatus,
  getSchedulerConfigHint,
  getSchedulerMode,
  schedulerApi
} from './schedulerApi'
import AppointmentTypesTab from './components/AppointmentTypesTab'
import { authStorage } from '../../services/authStorage'

const hasRightFlag = (key, defaultVal = true) => {
  const rights = authStorage?.getRights?.()
  if (!rights || !(key in rights)) return defaultVal
  return Boolean(rights[key])
}

const requireRight = (key, actionLabel = 'perform this action') => {
  if (hasRightFlag(key, false)) return true
  notify?.warning?.(`You do not have permission to ${actionLabel}.`)
  return false
}
import WaitlistTab from './components/WaitlistTab'
import RecurringGroupTab from './components/RecurringGroupTab'
import RemindersTab from './components/RemindersTab'
import OnlineBookingTab from './components/OnlineBookingTab'
import TelehealthTab from './components/TelehealthTab'
import { emptyLoader, useAsyncList, normalizeWaitlist, normalizeBlock } from './components/tabData'
import { useAppointments, useProviderSchedule, useSchedulerProviders } from '../../query/hooks/useScheduler'
import { useUserPractices } from '../../query/hooks/useUsers'
import { useAuth } from '../../context/AuthContext'

import './scheduler.css'

export default function Scheduler({
  practiceId = '',
  practiceLabel = 'My Practice',
  permittedPractices = [],
  onSessionExpired,
  getAccessToken,
  getCsrfToken,
  invalidateCsrf
}) {

  const effectivePracticeId = String(
    practiceId || import.meta.env.VITE_PRACTICE_ID || import.meta.env.NEXT_PUBLIC_PRACTICE_ID || '0'
  )
  const effectivePracticeLabel = practiceLabel || 'My Practice'
  const defaultPracticeId = effectivePracticeId

  /* The signed-in user's practices — POST /UserPractices/getUserPractices
     { userId } — exactly as returned. The default practice is pre-selected;
     the chosen practiceId travels with every appointment the dialog saves.
     `permittedPractices` (prop) is the fallback while the list loads. */
  const { user } = useAuth()
  const loggedInProviderId = user?.providerId ? String(user.providerId) : null
  const practiceListQuery = useUserPractices(user?.id)
  const practiceOptions = useMemo(() => {
    const seen = new Set()
    const rows = (practiceListQuery.links || []).filter(link => {
      const id = Number(link?.practiceId)
      if (!(id > 0) || seen.has(id)) return false
      seen.add(id)
      return true
    })
    if (!rows.length) return permittedPractices || []
    return rows.map(link => ({ value: String(link.practiceId), label: String(link.practiceName || `Practice ${link.practiceId}`) }))
  }, [practiceListQuery.links, permittedPractices])

  const calendarRef = useRef(null)
  const keyHandlers = useRef(new WeakMap())

  const [selectedPractice, setSelectedPractice] = useState({
    value: effectivePracticeId,
    label: effectivePracticeLabel
  })
  const [selectedProviderIds, setSelectedProviderIds] = useState([])
  const [providerSearch, setProviderSearch] = useState('')
  const [appointmentTypes, setAppointmentTypes] = useState([])
  const [selectedTypeIds, setSelectedTypeIds] = useState([])
  const [typeSearch, setTypeSearch] = useState('')
  const [calendarTimeDays, setCalendarTimeDays] = useState([])
  const [statusFilter, setStatusFilter] = useState('')
  const [facilities, setFacilities] = useState([])
  const [facilitiesLoading, setFacilitiesLoading] = useState(false)
  const [selectedFacility, setSelectedFacility] = useState(null)
  const [dateRange, setDateRange] = useState({ start: '', end: '' })
  const [currentView, setCurrentView] = useState(SCHEDULER_SETTINGS.defaultView)
  const [calendarTitle, setCalendarTitle] = useState('')
  const [dialog, setDialog] = useState(null)
  const [showGoogleEvents, setShowGoogleEvents] = useState(false)
  const [googleEvents, setGoogleEvents] = useState([])
  const [googleEventsLoading, setGoogleEventsLoading] = useState(false)
  const [googleModalOpen, setGoogleModalOpen] = useState(false)
  const [googleConnected, setGoogleConnected] = useState(null)
  const [googleAccountEmail, setGoogleAccountEmail] = useState('')
  const [googleConnectionCount, setGoogleConnectionCount] = useState(0)
  const [calendarDropActive, setCalendarDropActive] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [blockedTimeEvents, setBlockedTimeEvents] = useState([])
  const showMessage = useCallback((message, severity = 'info') => {
    if (!message) return
    const text = String(message).slice(0, 200)
    if (!shouldShowMessage(text)) return
    if (severity === 'error') notify.error(text)
    else if (severity === 'warn' || severity === 'warning') notify.warning(text)
    else if (severity === 'success') notify.success(text)
    else notify.info(text)
  }, [])

  /* Server error → status ke hisaab se tone + English message. Same message 4s mein
     dobara nahi aata (snackbar storm nahi). Server ka apna message ho to wohi dikhta hai. */
  const reportError = useCallback(error => {
    if (!error || error?.name === 'AbortError') return
    /* Do shakal aa sakti hain: SafeError (status ke saath) ya plain string (client-side
       validation / permission text). Dono ka message + tone yahin se decide hota hai. */
    const isText = typeof error === 'string'
    const text = isText
      ? error.trim().slice(0, 200)
      : safeClientMessage(error, 'Something went wrong. Please try again.')
    if (!text) return
    if (!shouldShowMessage(text)) return
    const status = isText ? 0 : Number(error?.status) || 0
    if (status === 401) notify.error(text)
    else if (status === 403) notify.warning(text)
    else if (status === 404 || status === 501 || status === 405) notify.info(text)
    else if (status === 409 || status === 428 || status === 429 || status === 400 || status === 422) notify.warning(text)
    else notify.error(text)
  }, [])

  configureSchedulerApi({
    getAccessToken,
    getCsrfToken,
    invalidateCsrf,

    onUnauthorized: () => {
      setDialog(null)
      onSessionExpired?.()
    }
  })

 useEffect(() => {
        document.title = 'Scheduler - SanoNode Healthcare';
      }, [])

  /* Connection state comes from GET /api/GoogleCalendar/Connections — the server is
     the single source of truth. localStorage only caches the connection id; if the
     request fails we keep the last known state instead of flipping the UI. */
  const refreshGoogleConnection = useCallback(async () => {
    try {
      const list = await schedulerApi.getGoogleCalendarConnections()
      if (!Array.isArray(list)) return undefined
      setGoogleConnectionCount(list.length)
      const primary = list.find(c => c.connected) || list[0] || null
      if (primary) {
        try {
          localStorage.setItem('sano_gcal_connection_id', String(primary.id))
          localStorage.setItem('sano_gcal_connected', 'true')
          sessionStorage.setItem('sano_gcal_connection_id', String(primary.id))
        } catch { /* ignore */ }
        setGoogleAccountEmail(primary.email || '')
        setGoogleConnected(true)
        return primary
      }
      setGoogleAccountEmail('')
      return null
    } catch {
      return undefined
    }
  }, [])

  /* After Google OAuth redirect / page load: connection state restore */
  useEffect(() => {
    let alive = true
    const loadConnection = async () => {
      try {
        const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
        const connectedParam = urlParams?.get('googleCalendar') === 'connected'
        const urlConnId = urlParams?.get('googleCalendarConnectionId') || urlParams?.get('connectionId') || ''
        if (urlConnId) {
          try {
            localStorage.setItem('sano_gcal_connection_id', String(urlConnId))
            sessionStorage.setItem('sano_gcal_connection_id', String(urlConnId))
          } catch { /* ignore */ }
        }

        const primary = await refreshGoogleConnection()
        if (!alive) return

        const announce = () => {
          setGoogleModalOpen(true)
        }

        if (primary) {
          /* Server ke mutabiq connection maujood hai */
          if (connectedParam) {
            try { localStorage.setItem('sano_gcal_connected', 'true') } catch { /* ignore */ }
            announce()
          }
          return
        }

        if (primary === undefined) {
          /* Connections API fail — cached state se kaam chalao, UI ko galat "Connect" par mat girao */
          const cached =
            urlConnId ||
            localStorage.getItem('sano_gcal_connection_id') ||
            sessionStorage.getItem('sano_gcal_connection_id')
          if (connectedParam || cached || localStorage.getItem('sano_gcal_connected') === 'true') {
            setGoogleConnected(true)
            if (connectedParam) announce()
          } else if (googleConnected === null) {
            setGoogleConnected(false)
          }
          return
        }

        /* Server saaf keh raha hai ke koi connection nahi hai */
        if (connectedParam) {
          /* Abhi callback se aaye hain — backend persist karte waqt list khaali mil sakti hai */
          setGoogleConnected(true)
          announce()
          return
        }
        try {
          localStorage.removeItem('sano_gcal_connected')
          localStorage.removeItem('sano_gcal_connection_id')
          sessionStorage.removeItem('sano_gcal_connection_id')
        } catch { /* ignore */ }
        setGoogleConnected(false)
      } catch {
        if (alive && googleConnected === null) setGoogleConnected(false)
      }
    }
    loadConnection()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* Manual refresh / drawer band hone par connection dobara verify karo */
  useEffect(() => {
    if (googleModalOpen) return
    refreshGoogleConnection()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  useEffect(() => {
    if (practiceOptions.length) return
    setSelectedPractice(prev =>
      prev.value === effectivePracticeId && prev.label === effectivePracticeLabel
        ? prev
        : { value: effectivePracticeId, label: effectivePracticeLabel }
    )
  }, [effectivePracticeId, effectivePracticeLabel, practiceOptions.length])

  /* Once the practice list is here, make sure the selection is one of them:
     keep the user's pick, else their default practice, else the first. */
  useEffect(() => {
    if (!practiceOptions.length) return
    setSelectedPractice(prev => {
      const current = practiceOptions.find(o => o.value === String(prev?.value ?? ''))
      if (current) return current.label === prev.label ? prev : current
      return practiceOptions.find(o => o.value === defaultPracticeId) || practiceOptions[0]
    })
    // NOTE: provider reset yahan nahi hota. Practice change par onPracticeChange reset karta hai.
  }, [practiceOptions, defaultPracticeId])

  const providerQuery = useSchedulerProviders(selectedPractice?.value)
  const providers = providerQuery.providers

  const providerOptions = useMemo(
    () =>
      (providers || [])
        .map(p => ({ value: String(p.value ?? p.id ?? ''), label: String(p.label ?? p.name ?? '') }))
        .filter(o => o.value && o.label),
    [providers]
  )

  /* Auto-select the logged-in user's provider when scheduler opens and providers load.
   Uses exact JWT ProviderId match first, then name match, then falls back to trying
   numeric cast matching (in case JWT has number and API has string or vice versa).
   No fallback to first provider. */
  useEffect(() => {
    if (providerOptions.length > 0 && selectedProviderIds.length === 0 && loggedInProviderId) {
      let match = null

      // 1. Exact string match: JWT providerId vs provider option value
      match = providerOptions.find(p => String(p.value) === String(loggedInProviderId))
      if (!match) {
        // 2. Name match: user's fullName/userName vs provider label
        const userName = String(user?.fullName || user?.userName || '').trim().toLowerCase()
        if (userName) {
          match = providerOptions.find(p => String(p.label || '').trim().toLowerCase() === userName)
        }
      }
      if (!match) {
        // 3. Numeric cast match: try parsing both as numbers for comparison
        const jwtNum = Number(loggedInProviderId)
        if (!isNaN(jwtNum)) {
          match = providerOptions.find(p => {
            const pNum = Number(String(p.value || '').replace(/[^0-9.-]/g, ''))
            return !isNaN(pNum) && pNum === jwtNum
          })
        }
      }

      if (match) {
        setSelectedProviderIds([String(match.value)])
      }
    }
  }, [loggedInProviderId, user?.fullName, user?.userName, providerOptions, selectedProviderIds.length])

  const selectedProviderOptions = useMemo(
    () => selectedProviderIds.map(id => providerOptions.find(o => o.value === id)).filter(Boolean),
    [selectedProviderIds, providerOptions]
  )
  /* Exactly one provider -> server-side filter + working hours. 0 or 2+ -> all providers,
     then 2+ are narrowed on the client. */
  const selectedProvider = useMemo(
    () => (selectedProviderOptions.length === 1 ? selectedProviderOptions[0] : ALL_PROVIDER_OPTION),
    [selectedProviderOptions]
  )
  // A provider-specific filter is valid only when exactly one provider is selected.
  // Otherwise fall back to the JWT providerId (logged-in user's default provider).
  const providerIdNumber = selectedProviderOptions.length === 1 ? Number(selectedProvider.value) : (Number(loggedInProviderId) || 0)
  const effectiveProviderIdForTabs = Number.isFinite(providerIdNumber) && providerIdNumber > 0 ? providerIdNumber : 0
  const effectiveTabProviderId = effectiveProviderIdForTabs

  const visibleProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase()
    return q ? providerOptions.filter(o => o.label.toLowerCase().includes(q)) : providerOptions
  }, [providerOptions, providerSearch])

  const toggleProvider = useCallback(id => {
    setSelectedProviderIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }, [])

  const canWaitlist = hasRightFlag('scheduler_waitlist_view', false)
  const canBlocks = hasRightFlag('scheduler_rooms_view', false)
  const waitlistData = useAsyncList(
    canWaitlist ? schedulerApi.getWaitlist : emptyLoader,
    normalizeWaitlist,
    reportError
  )
  const blockData = useAsyncList(canBlocks ? schedulerApi.getBlockTimes : emptyLoader, normalizeBlock, reportError)

  const appointmentFilters = {
    practiceId: selectedPractice?.value,
    providerId: effectiveProviderIdForTabs > 0 ? String(effectiveProviderIdForTabs) : '-1',
    startDate: dateRange.start,
    endDate: dateRange.end
  }
  const appointmentQuery = useAppointments(appointmentFilters)

  useEffect(() => {
    let alive = true
    schedulerApi.getAppointmentTypes({ includeInactive: false })
      .then((res) => {
        if (!alive) return
        const raw = Array.isArray(res) ? res : (res?.items || res?.data || res?.results || [])
        const mapped = raw
          .filter((t) => t && t.isActive !== false)
          .map((t) => ({
            value: String(t.id ?? t.appointmentTypeId ?? ''),
            label: t.name || t.title || `Type #${t.id}`,
            color: t.color || t.colorHex || '#6366f1',
            duration: t.durationMinutes || t.duration || 30
          }))
          .filter((t) => t.value)
        setAppointmentTypes(mapped)
      })
      .catch(() => { if (alive) setAppointmentTypes([]) })
    return () => { alive = false }
  }, [effectivePracticeId])

  const toggleType = useCallback((id) => {
    const key = String(id)
    setSelectedTypeIds((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]))
  }, [])

  const visibleTypes = useMemo(() => {
    const q = typeSearch.trim().toLowerCase()
    if (!q) return appointmentTypes
    return appointmentTypes.filter((t) => t.label.toLowerCase().includes(q))
  }, [appointmentTypes, typeSearch])

  const forbidden = appointmentQuery.error?.status === 403
  /* Provider + Appointment Type filtered rows (before the status filter), used for the status counts. */
  const baseAppointments = useMemo(() => {
    if (appointmentQuery.error) return []
    let rows = appointmentQuery.appointments || []
    if (selectedProviderIds.length >= 2) {
      const wanted = new Set(selectedProviderIds)
      rows = rows.filter(a => [a.providerId, a.originalProviderId, a.coveringProviderId]
        .some(id => id != null && wanted.has(String(id))))
    }
    if (selectedTypeIds.length > 0) {
      const wantedTypes = new Set(selectedTypeIds)
      const wantedLabels = new Set(
        appointmentTypes.filter(t => wantedTypes.has(t.value)).map(t => t.label.toLowerCase())
      )
      rows = rows.filter(a => (
        (a.appointmentTypeId != null && wantedTypes.has(String(a.appointmentTypeId))) ||
        (a.visitType && wantedLabels.has(String(a.visitType).toLowerCase()))
      ))
    }
    return [...new Map(rows.map(row => [row.id, row])).values()]
  }, [appointmentQuery.error, appointmentQuery.appointments, selectedProviderIds, selectedTypeIds, appointmentTypes])

  const statusCounts = useMemo(() => {
    const counts = {}
    for (const a of baseAppointments) if (a.status) counts[a.status] = (counts[a.status] || 0) + 1
    return counts
  }, [baseAppointments])
  const hasStatusData = Object.keys(statusCounts).length > 0

  const appointments = useMemo(
    () => (statusFilter ? baseAppointments.filter(a => a.status === statusFilter) : baseAppointments),
    [baseAppointments, statusFilter]
  )
  const loading = appointmentQuery.isFetching

  const dayOfWeek = dateRange.start ? moment(dateRange.start, 'YYYY-MM-DD').format('dddd') : ''
  const scheduleQuery = useProviderSchedule(effectiveTabProviderId, dayOfWeek)
  const providerSchedule = scheduleQuery.schedule
  const scheduleLoading = scheduleQuery.isLoading

  useEffect(() => {
    if (!appointmentQuery.error || forbidden) return
    reportError(appointmentQuery.error)
  }, [appointmentQuery.error, forbidden, reportError])

  useEffect(() => {
    if (!providerQuery.error) return
    reportError(providerQuery.error)
  }, [providerQuery.error, reportError])

  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    setFacilitiesLoading(true)
    schedulerApi
      .listFacilities({ pageNumber: 1, pageSize: 50 }, controller.signal)
      .then(list => {
        if (alive) setFacilities(list)
      })
      .catch(error => {
        if (alive && error?.name !== 'AbortError') reportError(error)
      })
      .finally(() => {
        if (alive) setFacilitiesLoading(false)
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [reportError])

  const loadGoogleEvents = useCallback(
    async (opts = {}) => {
      const isSignal = opts && typeof opts.aborted === 'boolean'
      const signal = isSignal ? opts : opts?.signal
      const silent = Boolean(!isSignal && opts?.silent)
      /* The endpoint has no date filter: we always fetch the full calendar and only
         filter client-side when the user supplies Start/End dates. */
      const fromDate = (!isSignal && opts?.fromDate) || ''
      const toDate = (!isSignal && opts?.toDate) || ''
      setGoogleEventsLoading(true)
      try {
        const list = await schedulerApi.getGoogleCalendarEvents({}, signal)
        const ranged =
          fromDate || toDate
            ? (Array.isArray(list) ? list : []).filter(ev => {
                const day = String(ev?.start || '').slice(0, 10)
                if (!day) return false
                if (fromDate && day < fromDate) return false
                if (toDate && day > toDate) return false
                return true
              })
            : list
        if (!signal?.aborted) {
          setGoogleEvents(Array.isArray(ranged) ? ranged : [])
          setGoogleConnected(true)
        }
      } catch (error) {
        if (error?.name !== 'AbortError') {
          setGoogleEvents([])
          if (!silent) reportError(error)
        }
      } finally {
        if (!signal?.aborted) setGoogleEventsLoading(false)
      }
    },
    [dateRange.start, dateRange.end, reportError]
  )

  useEffect(() => {
    if (!showGoogleEvents) {
      setGoogleEvents([])
      setGoogleEventsLoading(false)
      return undefined
    }
    const controller = new AbortController()
    loadGoogleEvents(controller.signal)
    return () => controller.abort()
  }, [showGoogleEvents, loadGoogleEvents])

  const events = useMemo(() => {
    const sanoEvents = appointments.map(a => ({
      id: a.id,
      title: a.patientDisplayName,
      start: a.start,
      end: a.end,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      classNames: a.status ? [`sched-ev--${a.status}`] : [],
      extendedProps: {
        source: 'sanonode',
        status: a.status,
        statusLabel: STATUS_OPTIONS.find(o => o.value === a.status)?.label || '',
        patientDisplayName: a.patientDisplayName,
        providerDisplayName: a.providerDisplayName,
        coverage: [a.coverageStatus, [a.originalProviderName, a.coveringProviderName].filter(Boolean).join(' → ')].filter(Boolean).join(' · '),
        telehealth: a.telehealth,
        palette: CALENDAR_PALETTE[Math.abs(Number(a.id) || 0) % CALENDAR_PALETTE.length],
        timeRange: formatTimeRange(a.start, a.end)
      }
    }))
    if (!showGoogleEvents || !googleEvents.length) return sanoEvents
    const gcalEvents = googleEvents.map(g => ({
      id: g.id,
      title: g.title,
      start: g.start,
      end: g.end,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      classNames: ['sched-ev--google'],
      extendedProps: {
        source: 'google',
        readOnly: true,
        patientDisplayName: g.title,
        providerDisplayName: 'Google Calendar',
        telehealth: false,
        palette: CALENDAR_PALETTE[5],
        timeRange: formatTimeRange(g.start, g.end)
      }
    }))
    return [...sanoEvents, ...gcalEvents]
  }, [appointments, showGoogleEvents, googleEvents])

  const renderEventContent = useCallback(info => {
    if (info.event?.display === 'background' || String(info.event?.id || '').startsWith('caltime-')) {
      return null
    }
    const p = info.event.extendedProps
    if (p?.isBlockedTime) {
      const timeRange =
        info.event.start && info.event.end
          ? `${moment(info.event.start).format('h:mm A')} – ${moment(info.event.end).format('h:mm A')}`
          : ''
      return (
        <div
          className='sched-event'
          style={{
            background: '#fef2f2',
            border: '1.5px dashed #ef4444',
            color: '#991b1b',
            borderRadius: 8,
            padding: '6px 10px',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            textAlign: 'center',
            gap: 6,
            overflow: 'visible'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                background: '#dc2626',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.05em',
                padding: '2px 8px',
                borderRadius: 6,
                textTransform: 'uppercase'
              }}
            >
              BLOCKED TIME
            </span>
            {timeRange && (
              <span style={{ fontSize: 13, fontWeight: 600, color: '#b91c1c' }}>{timeRange}</span>
            )}
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#7f1d1d' }}>
            {p.reason || 'Provider Unavailable'}
          </div>
          {p.providerName && (
            <div style={{ fontSize: 13, color: '#991b1b', opacity: 0.9 }}>
              Provider: {p.providerName}
            </div>
          )}
        </div>
      )
    }
    const palette = p.palette || CALENDAR_PALETTE[0]
    const isGoogle = p.source === 'google'
    const isCompact = info.view?.type === 'timeGridWeek' || info.view?.type === 'dayGridMonth'
    const visitType = p.visitType || p.appointmentTypeName || ''
    const statusText = p.statusLabel || (p.status ? String(p.status).charAt(0).toUpperCase() + String(p.status).slice(1) : '')

    if (isCompact) {
      return (
        <div
          className='sched-event'
          style={{
            '--ev-main': palette.light,
            '--ev-dark': palette.dark,
            '--ev-soft': palette.light,
            background: palette.light,
            border: `1.5px solid ${palette.main}`,
            color: palette.dark,
            borderRadius: 8,
            overflow: 'hidden',
            gap: 1,
            padding: '3px 6px',
            height: '100%'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flexWrap: 'wrap' }}>
            {p.coverage && <small>{p.coverage}</small>}
            {p.telehealth && <Icon icon='video' size={10} />}
            <span style={{ fontWeight: 700, fontSize: 11, color: palette.dark, lineHeight: 1.15, overflowWrap: 'break-word', whiteSpace: 'pre-wrap' }}>
              {p.patientDisplayName}
            </span>
            {statusText && (
              <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 999, background: 'rgba(255,255,255,0.75)', color: palette.dark, border: `1px solid ${palette.main}`, flexShrink: 0 }}>
                {statusText}
              </span>
            )}
          </div>
        </div>
      )
    }

    return (
      <div
        className='sched-event'
        style={{
          '--ev-main': palette.light,
          '--ev-dark': palette.dark,
          '--ev-soft': palette.light,
          background: palette.light,
          border: `1.5px solid ${palette.main}`,
          color: palette.dark,
          borderRadius: 8,
          padding: '4px 6px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          height: '100%',
          overflow: 'hidden'
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 11, color: palette.dark, lineHeight: 1.1, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {p.patientDisplayName}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, fontWeight: 700, flexWrap: 'wrap', opacity: 0.9 }}>
          {p.timeRange && <span style={{ whiteSpace: 'pre-wrap' }}>{p.timeRange}</span>}
          {p.coverage && <span>{p.coverage}</span>}
          {p.providerDisplayName && <span style={{ whiteSpace: 'pre-wrap' }}>• {p.providerDisplayName}</span>}
          {!isGoogle && statusText && (
            <span style={{ padding: '0px 4px', borderRadius: 4, background: 'rgba(255,255,255,0.7)', border: `1px solid ${palette.main}` }}>
              {statusText}
            </span>
          )}
        </div>
      </div>
    )
  }, [])

  const handleEventDidMount = useCallback(info => {
    const el = info.el
    // Defense in depth: never leave PHI in a `title` attribute.
    el.removeAttribute('title')
    el.querySelectorAll('[title]').forEach(node => node.removeAttribute('title'))
    el.setAttribute('tabindex', '0')
    el.setAttribute('role', 'button')
    const onKey = event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        el.click()
      }
    }
    el.addEventListener('keydown', onKey)
    keyHandlers.current.set(el, onKey)
  }, [])

  const handleEventWillUnmount = useCallback(info => {
    const handler = keyHandlers.current.get(info.el)
    if (handler) {
      info.el.removeEventListener('keydown', handler)
      keyHandlers.current.delete(info.el)
    }
  }, [])

  /* Only an opaque ID is put into dialog props; the dialog re-fetches the PHI. */
  const handleEventClick = useCallback(info => {
    if (info.event?.display === 'background' || String(info.event?.id || '').startsWith('caltime-')) {
      return
    }
    if (info.event?.extendedProps?.isBlockedTime) {
      const reason = info.event?.extendedProps?.reason
      showMessage(reason ? `Blocked Time: ${reason}` : 'This time slot is blocked.', 'info')
      return
    }
    if (info.event?.extendedProps?.source === 'google') {
      showMessage('Google Calendar event (read-only).', 'info')
      return
    }
    if (!hasRightFlag('scheduler_calendar_edit', false)) {
      notify.warning('You do not have permission to edit appointments.')
      return
    }
    if (!info.event?.id) return
    const appointmentDate = info.event?.startStr ? String(info.event.startStr).slice(0, 10) : ''
    setDialog({ mode: 'edit', draft: { id: String(info.event.id), appointmentDate } })
  }, [showMessage])

  const handleCalendarDragOver = useCallback(event => {
    if (!event.dataTransfer?.types?.includes(GCAL_DRAG_MIME)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setCalendarDropActive(true)
  }, [])

  const handleCalendarDragLeave = useCallback(event => {
    if (event.currentTarget.contains(event.relatedTarget)) return
    setCalendarDropActive(false)
  }, [])

  const handleCalendarDrop = useCallback(
    event => {
      setCalendarDropActive(false)
      const raw = event.dataTransfer?.getData(GCAL_DRAG_MIME)
      if (!raw) return
      event.preventDefault()
      if (!hasRightFlag('scheduler_calendar_add', false)) {
        notify.warning('You do not have permission to add appointments.')
        return
      }
      let ev
      try {
        ev = JSON.parse(raw)
      } catch {
        return
      }
      const start = moment(ev?.start, 'YYYY-MM-DDTHH:mm:ss', true)
      const end = moment(ev?.end, 'YYYY-MM-DDTHH:mm:ss', true)
      const date = start.isValid() ? start.format('YYYY-MM-DD') : moment().format('YYYY-MM-DD')
      const sTime = start.isValid() && !ev?.isAllDay ? start.format('HH:mm') : '09:00'
      const eTime =
        end.isValid() && !ev?.isAllDay && end.diff(start, 'minutes') >= SCHEDULER_SETTINGS.minAppointmentMinutes
          ? end.format('HH:mm')
          : moment(sTime, 'HH:mm', true).add(SCHEDULER_SETTINGS.defaultAppointmentMinutes, 'minutes').format('HH:mm')
      setDialog({
        mode: 'create',
        draft: {
          appointmentDate: date,
          sTime,
          eTime,
          providerId: effectiveTabProviderId > 0 ? String(effectiveTabProviderId) : ''
        }
      })
    },
    [selectedProvider, effectiveTabProviderId, calendarTimeDays]
  )

  const handleDateSelect = useCallback(
    info => {
      if (!hasRightFlag('scheduler_calendar_add', false)) {
        notify.warning('You do not have permission to add appointments.')
        return
      }
      const start = moment(info.startStr)
      const end = moment(info.endStr)
      if (!start.isValid()) return
      const d = start.format('YYYY-MM-DD')
      const hmStart = start.format('HH:mm')
      const eTime =
        end.isValid() && end.diff(start, 'minutes') > 0
          ? end.format('HH:mm')
          : start.clone().add(SCHEDULER_SETTINGS.defaultAppointmentMinutes, 'minutes').format('HH:mm')
      setDialog({
        mode: 'create',
        draft: {
          appointmentDate: d,
          sTime: hmStart,
          eTime,
          providerId: effectiveTabProviderId > 0 ? String(effectiveTabProviderId) : ''
        }
      })
    },
    [selectedProvider, effectiveTabProviderId]
  )

  const handleDates = useCallback(info => {
    const start = moment(info.startStr).format('YYYY-MM-DD')
    const rawEnd = moment(info.endStr).subtract(1, 'day')
    const end = rawEnd.isBefore(moment(start, 'YYYY-MM-DD')) ? start : rawEnd.format('YYYY-MM-DD')
    setDateRange(prev => (prev.start === start && prev.end === end ? prev : { start, end }))
    setCalendarTitle(calendarRef.current?.getApi()?.view?.title || '')
  }, [])

  const onProviderChange = useCallback(values => {
    setSelectedProviderIds((values || []).map(v => String(v.value)))
  }, [])

  const onPracticeChange = useCallback(value => {
    if (!value) return
    setSelectedPractice(value)
    setSelectedProviderIds([])
    setProviderSearch('')
  }, [])

  /* Used by the appointment dialog after a save, and by nothing else. */
  const refreshAppointments = appointmentQuery.refetch
  const refresh = useCallback(() => {
    return refreshAppointments()
  }, [refreshAppointments])

  const go = action => {
    const calendar = calendarRef.current?.getApi()
    if (!calendar) return
    if (action === 'prev') calendar.prev()
    else if (action === 'next') calendar.next()
    else calendar.today()
    setCalendarTitle(calendar.view.title)
  }

  const changeView = view => {
    const calendar = calendarRef.current?.getApi()
    calendar?.changeView(view)
    setCurrentView(view)
    setCalendarTitle(calendar?.view?.title || '')
  }

  const openCreate = (defaults = {}) => {
    if (!hasRightFlag('scheduler_calendar_add', false)) return
    setActivePage('calendar')
    const start = moment().add(15, 'minutes').startOf('minute')
    const end = start.clone().add(SCHEDULER_SETTINGS.defaultAppointmentMinutes, 'minutes')
    const date = start.format('YYYY-MM-DD')
    setDialog({
      mode: 'create',
      draft: {
        appointmentDate: date,
        sTime: start.format('HH:mm'),
        eTime: end.format('YYYY-MM-DD') === date ? end.format('HH:mm') : '23:45',
        providerId: effectiveTabProviderId > 0 ? String(effectiveTabProviderId) : '',
        ...defaults
      }
    })
  }

  const subtitleParts = [
    `${appointments.length} appointment${appointments.length === 1 ? '' : 's'}`,
    showGoogleEvents && googleEvents.length
      ? `${googleEvents.length} Google event${googleEvents.length === 1 ? '' : 's'}`
      : '',
    selectedPractice?.label,
    selectedProviderOptions.length > 1
      ? `${selectedProviderOptions.length} providers`
      : selectedProviderOptions[0]?.label || ALL_PROVIDER_OPTION.label
  ].filter(Boolean)

  const [activePage, setActivePage] = useState('calendar')
  const [showInfo, setShowInfo] = useState(false)
  const [providerBusinessHours, setProviderBusinessHours] = useState(null)

  useEffect(() => {
    let alive = true
    /* Ek ya zyada providers — grid ka time range sab selected providers ka envelope hota hai. */
    const ids = (selectedProviderIds.length ? selectedProviderIds : [effectiveTabProviderId])
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x) && x > 0)
    if (ids.length === 0 || !dateRange?.start || !dateRange?.end) {
      setCalendarTimeDays([])
      return () => { alive = false }
    }
    const startIso = String(dateRange.start).slice(0, 10)
    let endIso = String(dateRange.end).slice(0, 10)
    if (currentView === 'timeGridDay') {
      endIso = startIso
    } else if (endIso > startIso) {
      const dt = new Date(`${endIso}T00:00:00`)
      if (!Number.isNaN(dt.getTime())) {
        dt.setDate(dt.getDate() - 1)
        endIso = dt.toISOString().slice(0, 10)
      }
    }
    schedulerApi.getCalendarTime({
      providerIds: ids,
      startDate: startIso,
      endDate: endIso
    })
      .then((res) => {
        if (!alive) return
        const days = Array.isArray(res?.days) ? res.days : (Array.isArray(res?.data?.days) ? res.data.days : [])
        setCalendarTimeDays(days)
      })
      .catch(() => { if (alive) setCalendarTimeDays([]) })
    return () => { alive = false }
  }, [effectiveTabProviderId, selectedProviderIds.join(','), dateRange?.start, dateRange?.end, currentView])

  /* ---------- Grid ke slot rows: selected providers ke slotDuration mein se SAB SE CHHOTA ----------
     Misal: 15 min => 1 ghante mein 4 rows, 30 min => 2 rows, 60 min => 1 row.
     Source: GET /ProviderScheduler/{providerId}/weekly-template ka `slotDuration`. */
  const defaultSlotMinutes = useMemo(() => {
    const [h, m] = String(SCHEDULER_SETTINGS.slotDuration || '00:15:00').split(':').map(Number)
    const total = (Number(h) || 0) * 60 + (Number(m) || 0)
    return total > 0 ? total : null
  }, [])
  const [gridSlotMinutes, setGridSlotMinutes] = useState(defaultSlotMinutes)

  useEffect(() => {
    let alive = true
    const ids = (selectedProviderIds.length ? selectedProviderIds : [effectiveTabProviderId])
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x) && x > 0)
    if (ids.length === 0) {
      setGridSlotMinutes(defaultSlotMinutes)
      return () => { alive = false }
    }
    /* Grid ka slot duration sirf API se — koi fake fallback nahi. */
    Promise.allSettled(ids.slice(0, 20).map((pid) => schedulerApi.getProviderWeeklyTemplate(pid)))
      .then((results) => {
        if (!alive) return
        const durations = results
          .filter((r) => r.status === 'fulfilled' && r.value)
          .map((r) => Number(r.value?.slotDuration ?? r.value?.data?.slotDuration ?? r.value?.slotDuration))
          .filter((n) => Number.isFinite(n) && n >= 5 && n <= 240)
        setGridSlotMinutes(durations.length ? Math.min(...durations) : defaultSlotMinutes)
      })
      .catch(() => { if (alive) setGridSlotMinutes(defaultSlotMinutes) })
    return () => { alive = false }
  }, [selectedProviderIds.join(','), effectiveTabProviderId, defaultSlotMinutes])

  const gridSlotDuration = useMemo(() => {
    const minutes = gridSlotMinutes ?? defaultSlotMinutes
    if (!minutes) return ''
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
  }, [gridSlotMinutes, defaultSlotMinutes])

  const calendarTimeMeta = useMemo(() => {
    const bg = []
    let minStart = null
    let maxEnd = null
    let hasWorkingDay = false
    const nonWorkingDates = []

    for (const day of calendarTimeDays) {
      const d = String(day?.date || '').slice(0, 10)
      if (!d) continue
      /* Envelope sab se pehle — days[].startTime/endTime = sab selected providers ka
         earliest start .. latest end. Grid ka range yahi se banta hai (06:00 → 21:53). */
      const envStart = String(day.startTime || '').slice(0, 5)
      const envEnd = String(day.endTime || '').slice(0, 5)
      if (envStart && (!minStart || envStart < minStart)) minStart = envStart
      if (envEnd && (!maxEnd || envEnd > maxEnd)) maxEnd = envEnd
      if (day.timeOff) {
        nonWorkingDates.push(`${d} (Time Off)`)
        bg.push({
          id: `caltime-off-${d}`,
          start: `${d}T00:00:00`,
          end: `${d}T23:59:59`,
          display: 'background',
          backgroundColor: 'rgba(148, 163, 184, 0.28)',
          title: 'Time Off'
        })
        continue
      }
      const blocks = Array.isArray(day.workingBlocks) ? day.workingBlocks : []
      if (!day.working || day.invalidSchedule || blocks.length === 0) {
        nonWorkingDates.push(d)
        bg.push({
          id: `caltime-unassigned-${d}`,
          start: `${d}T00:00:00`,
          end: `${d}T23:59:59`,
          display: 'background',
          backgroundColor: 'rgba(148, 163, 184, 0.18)',
          title: 'Day not assigned'
        })
        continue
      }
      hasWorkingDay = true
      /* Fallback: agar backend envelope na de to working blocks se hi range nikal lete hain. */
      blocks.forEach((b) => {
        if (b?.start && b?.end) {
          if (!minStart || b.start < minStart) minStart = b.start
          if (!maxEnd || b.end > maxEnd) maxEnd = b.end
        }
      })
      if (currentView !== 'timeGridDay' && Array.isArray(day.breaks)) {
        day.breaks.forEach((b, i) => {
          if (b?.start && b?.end) {
            bg.push({
              id: `caltime-brk-${d}-${i}`,
              start: `${d}T${b.start}:00`,
              end: `${d}T${b.end}:00`,
              display: 'background',
              backgroundColor: '#e2e8f0'
            })
          }
        })
      }
    }

    /* Guard: range valid honi chahiye (start < end), warna defaults. */
    const hasRange = Boolean(minStart && maxEnd && String(minStart) < String(maxEnd))

    /* Grid 15-min slots par chalta hai. Envelope ka end (jaise 21:53) kisi slot line par
       nahi girta, FullCalendar aakhri adhoora row kaat deta hai — is liye end ko agle slot
       boundary tak round UP karte hain taake 21:53 ka waqt bhi grid ke andar aaye.
       Start ko neeche (floor) karte hain taake 06:00 se pehle kuch na chhoote. */
    const slotMinutes = Math.min(240, Math.max(5, Number(gridSlotMinutes) || defaultSlotMinutes))
    const toMinutes = (hm) => {
      const [h, m] = String(hm || '').split(':').map(Number)
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN
    }
    const toHm = (mins) => {
      const capped = Math.min(24 * 60, Math.max(0, mins))
      return `${String(Math.floor(capped / 60)).padStart(2, '0')}:${String(capped % 60).padStart(2, '0')}`
    }
    const gridStart = hasRange ? toHm(Math.floor(toMinutes(minStart) / slotMinutes) * slotMinutes) : ''
    const rawEnd = hasRange ? toMinutes(maxEnd) : NaN
    const gridEnd = hasRange
      ? toHm(Math.min(24 * 60, Math.ceil((rawEnd - 1) / slotMinutes) * slotMinutes || rawEnd))
      : ''

    return {
      bgEvents: bg,
      slotMinTime: hasRange ? `${gridStart}:00` : SCHEDULER_SETTINGS.slotMinTime,
      slotMaxTime: hasRange ? `${gridEnd}:00` : SCHEDULER_SETTINGS.slotMaxTime,
      hasWorkingDay,
      allUnassigned: calendarTimeDays.length > 0 && !hasWorkingDay,
      nonWorkingDates
    }
  }, [calendarTimeDays, gridSlotMinutes, defaultSlotMinutes])

  const calendarTimeEvents = calendarTimeMeta.bgEvents


  useEffect(() => {
    if (!dateRange?.start || !dateRange?.end || selectedProviderIds.length === 0) {
      setBlockedTimeEvents([])
      return undefined
    }
    let alive = true
    /* Blocked slots come from the availability endpoint per selected provider and are
       rendered as read-only events so staff can see them at a glance. */
    const loadBlocked = async () => {
      try {
        const results = await Promise.allSettled(
          selectedProviderIds.map((pid) =>
            schedulerApi.getAvailableSlots({
              providerId: pid,
              startDate: dateRange.start,
              endDate: dateRange.end
            })
          )
        )
        if (!alive) return
        const next = []
        results.forEach((r, idx) => {
          if (r.status !== 'fulfilled') return
          const pid = selectedProviderIds[idx]
          const provLabel = providerOptions.find((o) => String(o.value) === String(pid))?.label || ''
          const list = Array.isArray(r.value?.blockedTimes) ? r.value.blockedTimes : []
          list.forEach((b, i) => {
            const d = String(b.date || '').slice(0, 10)
            const s = String(b.startTime || '').slice(0, 5)
            const e = String(b.endTime || '').slice(0, 5)
            if (!d || !s || !e) return
            const reason = String(b.reason || '').trim()
            next.push({
              id: `blocked-${pid}-${d}-${s}-${e}-${i}`,
              title: reason ? `Blocked: ${reason}` : 'Blocked Time',
              start: `${d}T${s}:00`,
              end: `${d}T${e}:00`,
              backgroundColor: '#fef2f2',
              borderColor: '#ef4444',
              textColor: '#991b1b',
              extendedProps: {
                isBlockedTime: true,
                providerId: pid,
                providerName: provLabel,
                reason
              }
            })
          })
        })
        setBlockedTimeEvents(next)
      } catch {
        if (alive) setBlockedTimeEvents([])
      }
    }
    loadBlocked()
    return () => { alive = false }
  }, [selectedProviderIds, dateRange?.start, dateRange?.end, refreshKey, providerOptions])

  /* In single-day view (timeGridDay), hide break slot rows so 10am jumps directly to 12pm. */
  const breakHideCss = useMemo(() => {
    if (currentView !== 'timeGridDay' || calendarTimeDays.length !== 1) return ''
    const day = calendarTimeDays[0]
    const breaks = Array.isArray(day?.breaks) ? day.breaks : []
    if (!breaks.length) return ''
    const selectors = []
    const toM = (hm) => {
      const [h, m] = String(hm || '').split(':').map(Number)
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN
    }
    for (const b of breaks) {
      const s = toM(b?.start)
      const e = toM(b?.end)
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue
      for (let m = s; m < e; m += 15) {
        const hh = String(Math.floor(m / 60)).padStart(2, '0')
        const mm = String(m % 60).padStart(2, '0')
        selectors.push(`.fc-timegrid-slots tr:has(td[data-time="${hh}:${mm}:00"]), .fc-timegrid-slots tr[data-time="${hh}:${mm}:00"]`)
      }
    }
    return selectors.length ? `${selectors.join(', ')} { display: none !important; }` : ''
  }, [currentView, calendarTimeDays])

  const isSlotAllowed = useCallback((selectInfo) => {
    const startStr = selectInfo?.startStr || ''
    if (startStr) {
      const startDateObj = new Date(startStr)
      if (!Number.isNaN(startDateObj.getTime()) && startDateObj.getTime() < Date.now()) {
        return false
      }
    }
    if (!calendarTimeDays.length) return true
    const d = startStr.slice(0, 10)
    const day = calendarTimeDays.find((x) => String(x?.date || '').slice(0, 10) === d)
    if (!day) return true
    if (!day.working || day.timeOff || day.invalidSchedule) return false
    const hmStart = startStr.slice(11, 16)
    const hmEnd = (selectInfo?.endStr || '').slice(11, 16)
    if (!hmStart || !hmEnd) return true
    const inBreak = (day.breaks || []).some((b) => b?.start && b?.end && hmStart < b.end && b.start < hmEnd)
    if (inBreak) return false
    const inWork = (day.workingBlocks || []).some((b) => b?.start && b?.end && hmStart >= b.start && hmEnd <= b.end)
    return inWork
  }, [calendarTimeDays])
  const DEFAULT_SIDEBAR_ORDER = [
    'nav',
    'quickJump',
    'providers',
    'appointmentTypes',
    'summary',
    'waitlist',
    'resources',
    'smart',
  ]
  const DEFAULT_SIDEBAR_OPEN = {
    nav: true,
    quickJump: false,
    providers: false,
    appointmentTypes: false,
    summary: false,
    waitlist: false,
    resources: false,
    smart: false,
  }
  const sidebarUserKey = useMemo(() => {
    try {
      const u = authStorage?.getUser?.() || JSON.parse(localStorage.getItem('userData') || localStorage.getItem('user') || 'null')
      const uid = u?.id ?? u?.userId ?? u?.email ?? u?.userName ?? u?.username ?? 'default'
      return String(uid).replace(/[^a-zA-Z0-9_-]/g, '_')
    } catch {
      return 'default'
    }
  }, [])

  const [sidebarOrder, setSidebarOrder] = useState(() => {
    try {
      const raw = localStorage.getItem(`sano_sched_sidebar_order_${sidebarUserKey}`)
      const parsed = raw ? JSON.parse(raw) : null
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter((k) => DEFAULT_SIDEBAR_ORDER.includes(k))
        const missing = DEFAULT_SIDEBAR_ORDER.filter((k) => !valid.includes(k))
        return [...valid, ...missing]
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_ORDER
  })
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    /* Sab cards by default closed hain (naya requirement). LocalStorage sirf user
       ki last manually set hui preferences ke liye hai — naya user ke liye
       hamesha DEFAULT_SIDEBAR_OPEN (sab false except nav) use hota hai.
       Agar localStorage mein purani saved values hain (true), to usko override
       karke sab false kar dein taake naya behavior turant apply ho. */
    try {
      const raw = localStorage.getItem(`sano_sched_sidebar_open_${sidebarUserKey}`)
      const parsed = raw ? JSON.parse(raw) : null
      if (parsed && typeof parsed === 'object') {
        /* Purani saved order ko clear kar ke DEFAULT use karein — taake rehearse
           closed-by-default behavior hamesha first load pe dikhe. */
        return DEFAULT_SIDEBAR_OPEN
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_OPEN
  })
  const [draggedCard, setDraggedCard] = useState(null)

  useEffect(() => {
    try {
      localStorage.setItem(`sano_sched_sidebar_order_${sidebarUserKey}`, JSON.stringify(sidebarOrder))
    } catch {
      // ignore
    }
  }, [sidebarOrder, sidebarUserKey])

  /* User ke manual toggle ko localStorage mein save karna hai, lekin
     sidebarOpen hamesha DEFAULT_SIDEBAR_OPEN se initialize hota hai taake
     Scheduler khulne par sab cards closed rahen. */
  useEffect(() => {
    try {
      localStorage.setItem(`sano_sched_sidebar_open_${sidebarUserKey}`, JSON.stringify(sidebarOpen))
    } catch {
      // ignore
    }
  }, [sidebarOpen, sidebarUserKey])

  const toggleSideCard = (key) => setSidebarOpen((prev) => ({ ...prev, [key]: !prev[key] }))

  /* Jab ek se zyada provider select hon to "Facility & Providers" list khud khul jaye,
     taake user ko dobara providers add/remove karne ke liye card kholna na pare. */
  useEffect(() => {
    if (selectedProviderIds.length > 1) {
      setSidebarOpen((prev) => (prev.providers === false ? { ...prev, providers: true } : prev))
    }
  }, [selectedProviderIds.length])

  const handleCardDrop = (targetKey) => {
    if (!draggedCard || draggedCard === targetKey) return
    setSidebarOrder((prev) => {
      const next = [...prev]
      const from = next.indexOf(draggedCard)
      const to = next.indexOf(targetKey)
      if (from === -1 || to === -1) return prev
      next.splice(from, 1)
      next.splice(to, 0, draggedCard)
      return next
    })
    setDraggedCard(null)
  }

  return (
    <div className='scheduler'>
      <div className='sched-cal-layout'>
        <aside className='sched-cal-sidebar'>
          {sidebarOrder.map((cardKey) => {
            if (cardKey !== 'nav' && activePage !== 'calendar') return null
            /* 2+ providers selected ho to ye card lock ho kar hamesha khula rehta hai. */
            const providersLockedOpen = cardKey === 'providers' && selectedProviderIds.length > 1
            const isOpen = providersLockedOpen ? true : sidebarOpen[cardKey] !== false

            const wrapProps = {
              draggable: true,
              onDragStart: () => setDraggedCard(cardKey),
              onDragOver: (e) => e.preventDefault(),
              onDrop: () => handleCardDrop(cardKey),
              onDragEnd: () => setDraggedCard(null),
              className: `sched-side-card ${cardKey === 'smart' ? 'sched-side-card--accent' : ''} ${draggedCard === cardKey ? 'is-dragging' : ''}`,
            }

            if (cardKey === 'nav') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('nav')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Scheduler</span>
                    <span className='d-flex align-items-center gap-1' onClick={(e) => e.stopPropagation()}>
                      {hasRightFlag('scheduler_calendar_add', false) && (
                        <button
                          type='button'
                          title='Add Appointment'
                          aria-label='Add Appointment'
                          onClick={() => openCreate()}
                          style={{
                            width: 24,
                            height: 24,
                            padding: 0,
                            borderRadius: '50%',
                            border: 'none',
                            background: '#c84b1a',
                            color: '#ffffff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                        >
                          <Icon icon='plus' size={13} />
                        </button>
                      )}
                      <button
                        type='button'
                        title='Refresh Calendar'
                        aria-label='Refresh Calendar'
                        onClick={() => { setRefreshKey(k => k + 1); refresh() }}
                        style={{
                          width: 24,
                          height: 24,
                          padding: 0,
                          borderRadius: '50%',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#334155',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer'
                        }}
                      >
                        <Icon icon='refresh' size={12} />
                      </button>
                      <span
                        className='position-relative d-inline-flex'
                        onMouseEnter={() => setShowInfo(true)}
                        onMouseLeave={() => setShowInfo(false)}
                      >
                        <button
                          type='button'
                          title='Scheduler Guide'
                          aria-label='Scheduler Guide'
                          style={{
                            width: 24,
                            height: 24,
                            padding: 0,
                            borderRadius: '50%',
                            border: '1px solid #ddd6fe',
                            background: '#f5f3ff',
                            color: '#6d28d9',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                        >
                          <Icon icon='info' size={12} />
                        </button>
                        {showInfo && (
                          <div
                            className='card shadow-sm p-3 position-absolute start-0'
                            style={{ top: '100%', marginTop: 6, width: 300, zIndex: 9999, borderRadius: 12, fontSize: 12, lineHeight: 1.5, textAlign: 'left', fontWeight: 400 }}
                          >
                            <div className='fw-semibold mb-2' style={{ color: '#6d28d9' }}>How Scheduler Works</div>
                            <div><strong>Calendar:</strong> View &amp; book appointments by Day, Week, Month, or List.</div>
                            <div><strong>Appointment Types:</strong> Configure visit durations, buffers &amp; colors.</div>
                            <div><strong>Waitlist:</strong> Track waiting patients &amp; book them into open slots.</div>
                            <div><strong>Recurring &amp; Group:</strong> Schedule repeating series for patients.</div>
                            <div><strong>Reminders:</strong> Manage automated appointment reminders.</div>
                            <div><strong>Online Booking Rules:</strong> Control how patients book slots online.</div>
                            <div><strong>Telehealth:</strong> Configure virtual video visit settings.</div>
                          </div>
                        )}
                      </span>
                      <span style={{ marginLeft: 2, cursor: 'pointer' }} onClick={() => toggleSideCard('nav')}>
                        {isOpen ? '▾' : '▸'}
                      </span>
                    </span>
                  </div>
                  {isOpen && (
                    <div className='sched-side-nav' role='tablist' aria-label='Scheduler sections'>
                      {[
                        { id: 'calendar', label: 'Calendar' },
                        { id: 'waitlist', label: 'Waitlist', rightKey: 'scheduler_waitlist_view' },
                        { id: 'recurring', label: 'Recurring & Group', rightKey: 'scheduler_recurring_view' },
                        { id: 'telehealth', label: 'Telehealth', rightKey: 'scheduler_telehealth_view' },
                      ].filter((tab) => !tab.rightKey || hasRightFlag(tab.rightKey, false)).map((tab) => (
                        <button
                          key={tab.id}
                          type='button'
                          role='tab'
                          aria-selected={activePage === tab.id}
                          className={`sched-side-nav__btn ${activePage === tab.id ? 'is-active' : ''}`}
                          onClick={() => setActivePage(tab.id)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'quickJump') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('quickJump')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Quick Jump</span>
                    <span className='d-flex align-items-center gap-2'>
                      <button
                        type='button'
                        className='btn btn-link btn-sm p-0 text-decoration-none'
                        onClick={(e) => {
                          e.stopPropagation()
                          calendarRef.current?.getApi()?.today()
                        }}
                      >
                        Today
                      </button>
                      <span>{isOpen ? '▾' : '▸'}</span>
                    </span>
                  </div>
                  {isOpen && (
                    <input
                      type='date'
                      className='form-control form-control-sm'
                      onChange={(e) => {
                        if (e.target.value) calendarRef.current?.getApi()?.gotoDate(e.target.value)
                      }}
                    />
                  )}
                </div>
              )
            }

            if (cardKey === 'providers') {
              const filteredProviders = providerOptions.filter((p) => {
                const q = String(providerSearch || '').trim().toLowerCase()
                return !q || String(p.label || '').toLowerCase().includes(q)
              })
              return (
                <div key={cardKey} {...wrapProps}>
                  <div
                    className='sched-side-card__head sched-side-card__head--clickable'
                    onClick={() => { if (!providersLockedOpen) toggleSideCard('providers') }}
                    title={providersLockedOpen ? 'Multiple providers selected — list stays open' : undefined}
                  >
                    <span><span className='sched-drag-handle'>⋮⋮</span> Facility &amp; Providers</span>
                    <span className='d-flex align-items-center gap-2'>
                      <span className='sched-pill-count'>
                        {selectedProviderIds.length}/{providerOptions.length}
                      </span>
                      <span aria-hidden='true'>{providersLockedOpen ? '▾' : (isOpen ? '▾' : '▸')}</span>
                    </span>
                  </div>
                  {isOpen && (
                    <div className='d-flex flex-column gap-2'>
                      <ReactSelect
                        aria-label='Facility'
                        isSearchable
                        openMenuOnFocus
                        openMenuOnClick
                        isLoading={facilitiesLoading}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{ ...selectStyles, menuPortal: (b) => ({ ...b, zIndex: 3000 }) }}
                        placeholder='All Facilities'
                        options={facilities}
                        value={selectedFacility}
                        onChange={opt => setSelectedFacility(opt || null)}
                        isClearable
                        filterOption={(option, input) =>
                          !input || String(option?.label || '').toLowerCase().includes(String(input).trim().toLowerCase())
                        }
                        noOptionsMessage={({ inputValue }) =>
                          facilitiesLoading
                            ? 'Loading facilities…'
                            : inputValue
                              ? `No facility matches "${inputValue}"`
                              : 'No facilities available'
                        }
                        getOptionValue={o => String(o?.value ?? '')}
                        getOptionLabel={o => String(o?.label ?? '')}
                      />
                      <input
                        type='text'
                        className='form-control form-control-sm'
                        placeholder='Search providers…'
                        value={providerSearch}
                        onChange={(e) => setProviderSearch(e.target.value)}
                      />
                      <div className='d-flex align-items-center justify-content-between small text-muted'>
                        <span>
                          {selectedProviderIds.length > 0
                            ? `${selectedProviderIds.length} selected`
                            : 'Select providers'}
                        </span>
                        <span className='d-flex align-items-center gap-2'>
                          {selectedProviderIds.length < providerOptions.length && (
                            <button
                              type='button'
                              className='btn btn-link btn-sm p-0 text-decoration-none'
                              onClick={() => setSelectedProviderIds(providerOptions.map((o) => String(o.value)))}
                            >
                              All
                            </button>
                          )}
                          {selectedProviderIds.length > 0 && (
                            <button
                              type='button'
                              className='btn btn-link btn-sm p-0 text-decoration-none'
                              style={{ color: '#c84b1a' }}
                              onClick={() => setSelectedProviderIds([])}
                            >
                              Clear
                            </button>
                          )}
                        </span>
                      </div>
                      <div className='sched-side-list' style={{ maxHeight: 360, overflowY: 'auto', padding: '2px 2px' }}>
                        {filteredProviders.map((p) => {
                          const idStr = String(p.value)
                          const active = selectedProviderIds.includes(idStr)
                          return (
                            <button
                              key={idStr}
                              type='button'
                              className={`sched-side-chip ${active ? 'is-selected' : ''}`}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '6px 10px',
                                borderRadius: 8,
                                border: active ? '1px solid #7c3aed' : '1px solid #e2e8f0',
                                background: active ? '#f5f3ff' : '#ffffff',
                                color: active ? '#5b21b6' : '#1e293b',
                                fontWeight: active ? 600 : 500,
                                fontSize: 12.5,
                                cursor: 'pointer'
                              }}
                              onClick={() => {
                                setSelectedProviderIds((prev) =>
                                  prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
                                )
                              }}
                            >
                              {active && <span>✓</span>}
                              <span
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: '50%',
                                  background: active ? '#3b82f6' : '#94a3b8',
                                  flexShrink: 0
                                }}
                              />
                              <span className='text-truncate'>{p.label}</span>
                            </button>
                          )
                        })}
                        {filteredProviders.length === 0 && (
                          <div className='small text-muted'>No providers found.</div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'appointmentTypes') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('appointmentTypes')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Appointment Types</span>
                    <span className='d-flex align-items-center gap-2'>
                      <span className='badge bg-light text-dark'>
                        {selectedTypeIds.length ? `${selectedTypeIds.length}/` : ''}
                        {appointmentTypes.length}
                      </span>
                      <span>{isOpen ? '▾' : '▸'}</span>
                    </span>
                  </div>
                  {isOpen && (
                    <>
                      <input
                        type='search'
                        className='form-control form-control-sm mb-2'
                        placeholder='Search appointment types…'
                        aria-label='Search appointment types'
                        value={typeSearch}
                        onChange={e => setTypeSearch(e.target.value)}
                        autoComplete='off'
                      />
                      <div className='d-flex justify-content-between align-items-center mb-1'>
                        <span className='small text-muted'>
                          {selectedTypeIds.length
                            ? `${selectedTypeIds.length} selected`
                            : 'All types'}
                        </span>
                        {selectedTypeIds.length > 0 && (
                          <button
                            type='button'
                            className='btn btn-link btn-sm p-0 text-decoration-none'
                            onClick={() => setSelectedTypeIds([])}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div
                        className='sched-side-list sched-provider-scroll'
                        role='listbox'
                        aria-multiselectable='true'
                        aria-label='Appointment Types'
                      >
                        {visibleTypes.map(t => {
                          const active = selectedTypeIds.includes(t.value)
                          return (
                            <button
                              key={t.value}
                              type='button'
                              role='option'
                              aria-selected={active}
                              className={`sched-provider-item ${active ? 'is-active' : ''}`}
                              onClick={() => toggleType(t.value)}
                            >
                              <span className={`sched-provider-check ${active ? 'is-checked' : ''}`} aria-hidden='true'>
                                {active ? '✓' : ''}
                              </span>
                              <span
                                className='sched-provider-dot'
                                style={{ backgroundColor: t.color || '#6366f1' }}
                                aria-hidden='true'
                              />
                              <span className='sched-provider-name'>{t.label}</span>
                            </button>
                          )
                        })}
                        {visibleTypes.length === 0 && (
                          <div className='small text-muted px-1 py-2'>
                            {typeSearch ? 'No matching types' : 'No appointment types found'}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            }

            if (cardKey === 'summary') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('summary')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Summary (this view)</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div
                      className='sched-kpi-row'
                      style={{
                        gridTemplateColumns: (() => {
                          const nonZero = STATUS_OPTIONS.filter((opt) => (statusCounts[opt.value] || 0) > 0)
                          return nonZero.length <= 1 ? '1fr' : nonZero.length === 2 ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)'
                        })()
                      }}
                    >
                      {(() => {
                        const nonZeroStatuses = STATUS_OPTIONS.filter((opt) => (statusCounts[opt.value] || 0) > 0)
                        const toMatchingListView = () => {
                          if (currentView === 'timeGridDay' || currentView === 'listDay') return 'listDay'
                          if (currentView === 'dayGridMonth' || currentView === 'listMonth') return 'listMonth'
                          return 'listWeek'
                        }
                        const toMatchingGridView = () => {
                          if (currentView === 'listDay') return 'timeGridDay'
                          if (currentView === 'listMonth') return 'dayGridMonth'
                          return 'timeGridWeek'
                        }
                        const activeStyle = {
                          cursor: 'pointer',
                          borderColor: '#c84b1a',
                          background: '#fff7ed',
                          boxShadow: '0 0 0 2px rgba(200, 75, 26, 0.16)'
                        }
                        if (nonZeroStatuses.length === 0) {
                          return (
                            <div className='small text-muted' style={{ padding: '4px 2px' }}>
                              No appointments in this view.
                            </div>
                          )
                        }
                        return nonZeroStatuses.map((opt) => {
                          const count = statusCounts[opt.value] || 0
                          const isActive = statusFilter === opt.value
                          return (
                            <div
                              key={opt.value}
                              className={`sched-kpi-box ${isActive ? 'is-active' : ''}`}
                              role='button'
                              tabIndex={0}
                              aria-pressed={isActive}
                              style={isActive ? activeStyle : { cursor: 'pointer' }}
                              onClick={() => {
                                setActivePage('calendar')
                                if (isActive) {
                                  setStatusFilter('')
                                  changeView(toMatchingGridView())
                                  return
                                }
                                if (selectedProviderIds.length === 0 && providerOptions.length > 0) {
                                  setSelectedProviderIds(providerOptions.map((o) => String(o.value)))
                                }
                                setStatusFilter(opt.value)
                                changeView(toMatchingListView())
                              }}
                            >
                              <strong style={isActive ? { color: '#c84b1a' } : undefined}>{count}</strong>
                              <span style={isActive ? { color: '#c84b1a', fontWeight: 700 } : undefined}>{opt.label}</span>
                            </div>
                          )
                        })
                      })()}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'waitlist' && canWaitlist) {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('waitlist')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Waitlist</span>
                    <span className='d-flex align-items-center gap-2'>
                      <span className='badge bg-light text-dark'>{waitlistData.rows.length}</span>
                      <span>{isOpen ? '▾' : '▸'}</span>
                    </span>
                  </div>
                  {isOpen && (
                    <div className='sched-side-list'>
                      {waitlistData.rows.slice(0, 5).map(w => (
                        <div key={w.id} className='sched-provider-item'>
                          <div className='flex-grow-1'>
                            <div className='sched-provider-name'>{w.patient}</div>
                            <div className='small text-muted' style={{ fontSize: 11 }}>
                              {[w.preferredWindow, w.priority].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          <button
                            type='button'
                            className='btn btn-outline-primary btn-sm py-0 px-2'
                            onClick={() => setActivePage('waitlist')}
                          >
                            +
                          </button>
                        </div>
                      ))}
                      {waitlistData.rows.length === 0 && (
                        <div className='small text-muted'>
                          {waitlistData.loading ? 'Loading…' : 'The waitlist is empty.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'resources' && canBlocks) {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('resources')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Blocked Times</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div className='sched-side-list'>
                      {blockData.rows.slice(0, 8).map(b => (
                        <div key={b.id} className='small text-muted'>
                          {b.title}
                          {b.start && b.end ? ` · ${formatTimeRange(b.start, b.end) || ''}` : ''}
                        </div>
                      ))}
                      {blockData.rows.length === 0 && (
                        <div className='small text-muted'>
                          {blockData.loading ? 'Loading…' : 'No blocked times.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'smart') {
              if (!canWaitlist) return null
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className='sched-side-card__head sched-side-card__head--clickable' onClick={() => toggleSideCard('smart')}>
                    <span><span className='sched-drag-handle'>⋮⋮</span> Quick Actions</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div className='d-flex gap-2 flex-wrap'>
                      <button
                        type='button'
                        className='btn btn-primary btn-sm'
                        onClick={() => setActivePage('waitlist')}
                      >
                        Review Waitlist
                      </button>
                    </div>
                  )}
                </div>
              )
            }

            return null
          })}
        </aside>

        <div className='sched-cal-main'>
          {activePage === 'types' && hasRightFlag('scheduler_types_view', false) && (
            <AppointmentTypesTab
              canAdd={hasRightFlag('scheduler_types_add', false)}
              canEdit={hasRightFlag('scheduler_types_edit', false)}
              canDelete={hasRightFlag('scheduler_types_delete', false)}
              showFhir={hasRightFlag('fhir_view', false)}
              showCareTeam={hasRightFlag('careTeam_view', false)}
              onNotify={(msg) => showMessage(msg, 'success')}
              onError={reportError}
            />
          )}
          {activePage === 'waitlist' && hasRightFlag('scheduler_waitlist_view', false) && (
            <WaitlistTab
              providers={providerOptions}
              selectedProviderId={effectiveProviderIdForTabs}
              onBook={hasRightFlag('scheduler_calendar_add', false) ? entry => openCreate({
                patientId: entry.patientId, patientLabel: entry.patient, providerId: entry.providerId,
                waitlistId: entry.id, waitlistExpectedVersion: entry.version
              }) : null}
              onChanged={waitlistData.reload}
              canAdd={hasRightFlag('scheduler_waitlist_add', false)}
              canEdit={hasRightFlag('scheduler_waitlist_edit', false)}
              canDelete={hasRightFlag('scheduler_waitlist_delete', false)}
              onNotify={(msg) => showMessage(msg, 'success')}
              onError={reportError}
            />
          )}
          {activePage === 'recurring' && hasRightFlag('scheduler_recurring_view', false) && (
            <RecurringGroupTab
              onCreate={hasRightFlag('scheduler_recurring_add', false) && hasRightFlag('scheduler_calendar_add', false)
                ? () => openCreate({ isRecurring: true }) : null}
            />
          )}
          {activePage === 'reminders' && hasRightFlag('scheduler_reminders_view', false) && (
            <RemindersTab
              selectedProviderId={effectiveProviderIdForTabs}
              canAdd={hasRightFlag('scheduler_reminders_add', false)}
              canEdit={hasRightFlag('scheduler_reminders_edit', false)}
              canDelete={hasRightFlag('scheduler_reminders_delete', false)}
              onNotify={(msg) => showMessage(msg, 'success')}
              onError={reportError}
            />
          )}
          {activePage === 'online' && hasRightFlag('scheduler_online_booking_view', false) && (
            <OnlineBookingTab
              selectedProviderId={effectiveProviderIdForTabs}
              canAdd={hasRightFlag('scheduler_online_booking_add', false)}
              canEdit={hasRightFlag('scheduler_online_booking_edit', false)}
              canDelete={hasRightFlag('scheduler_online_booking_delete', false)}
              onNotify={(msg) => showMessage(msg, 'success')}
              onError={reportError}
            />
          )}
          {activePage === 'telehealth' && hasRightFlag('scheduler_telehealth_view', false) && (
            <TelehealthTab
              canAdd={hasRightFlag('scheduler_telehealth_add', false)}
              canEdit={hasRightFlag('scheduler_telehealth_edit', false)}
              canDelete={hasRightFlag('scheduler_telehealth_delete', false)}
              onNotify={(msg) => showMessage(msg, 'success')}
              onError={reportError}
            />
          )}

          {activePage === 'calendar' && (<>

      <section className='sched-card sched-header' style={{ padding: '10px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div className='sched-nav' style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className='sched-nav__group'>
              <button type='button' className='sched-icon-btn' aria-label='Previous period' onClick={() => go('prev')}>
                <Icon icon='chevronLeft' size={17} />
              </button>
              <span className='sched-nav__sep' />
              <button type='button' className='sched-icon-btn' aria-label='Next period' onClick={() => go('next')}>
                <Icon icon='chevronRight' size={17} />
              </button>
            </div>
            <button type='button' className='sched-btn sched-btn--ghost' onClick={() => go('today')}>
              Today
            </button>
            <strong className='sched-nav__title'>
              {currentView === 'timeGridDay' && dateRange?.start
                ? moment(dateRange.start, 'YYYY-MM-DD').format('dddd, MMMM D, YYYY')
                : calendarTitle}
            </strong>
            <span className='sched-sub' style={{ margin: 0, fontSize: 12 }}>
              ({subtitleParts[0]})
            </span>
          </div>

          <div className='sched-toolbar-right' style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ width: 170 }}>
              <ReactSelect
                aria-label='Status'
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                styles={selectStyles}
                placeholder='All Statuses'
                options={STATUS_OPTIONS.map(o => ({
                  ...o,
                  label: hasStatusData ? `${o.label} (${statusCounts[o.value] || 0})` : o.label
                }))}
                value={
                  statusFilter
                    ? {
                        value: statusFilter,
                        label: STATUS_OPTIONS.find(o => o.value === statusFilter)?.label || statusFilter
                      }
                    : null
                }
                onChange={opt => setStatusFilter(opt?.value || '')}
                isClearable
                getOptionValue={o => String(o?.value ?? '')}
                getOptionLabel={o => String(o?.label ?? '')}
              />
            </div>

            <div className='sched-views' role='group' aria-label='Calendar view'>
              {VIEW_OPTIONS.map(view => (
                <button
                  key={view.key}
                  type='button'
                  title={view.label}
                  aria-label={view.label}
                  aria-pressed={currentView === view.key}
                  onClick={() => changeView(view.key)}
                  className={`sched-view-btn${currentView === view.key ? ' is-active' : ''}`}
                >
                  <Icon icon={view.icon} size={17} />
                </button>
              ))}
            </div>

            <button
              type='button'
              className='sched-btn sched-btn--ghost'
              onClick={() => setGoogleModalOpen(true)}
              title='Settings'
              aria-label='Open Scheduler Settings & Google Sync'
              style={{ width: 38, height: 38, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon icon='settings' size={17} />
            </button>
          </div>
        </div>
      </section>

      <section
        className={`sched-card sched-calendar${calendarDropActive ? ' sched-calendar--drop-active' : ''}`}
        onDragOver={handleCalendarDragOver}
        onDragLeave={handleCalendarDragLeave}
        onDrop={handleCalendarDrop}
      >
        {loading && (
          <div className='sched-loading'>
            <Spinner animation='border' role='status' aria-label='Loading appointments' />
            <span>Loading appointments…</span>
          </div>
        )}

        {forbidden ? (
          <div className='sched-no-access'>
            <div className='sched-no-access__icon'><Icon icon='shield' size={26} /></div>
            <h2>No access</h2>
            <p>You don't have permission to view this schedule.</p>
          </div>
        ) : selectedProviderIds.length === 0 ? (
          <div
            style={{
              padding: '56px 24px',
              textAlign: 'center',
              borderRadius: 14,
              border: '1px dashed #cbd5e1',
              background: '#f8fafc',
              color: '#475569',
              marginTop: 8
            }}
          >
            <Icon icon='calendar' size={30} />
            <div style={{ fontSize: 16, fontWeight: 600, color: '#0f172a', marginTop: 10, marginBottom: 6 }}>
              Select a provider first
            </div>
            <div style={{ fontSize: 13 }}>
              Choose a provider from the <strong>Provider</strong> dropdown above to load their working hours, breaks, and appointments.
            </div>
          </div>
        ) : (
          <div style={{ position: 'relative' }}>
            <style>{`.fc-timegrid-slot { height: 2.1em !important; } ${breakHideCss}`}</style>
            <FullCalendar
              businessHours={providerBusinessHours || true}
              ref={calendarRef}
              plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]}
              headerToolbar={false}
              initialView={currentView}
              selectable
              editable={false}
              events={[...calendarTimeEvents, ...blockedTimeEvents, ...events]}
              select={handleDateSelect}
              eventClick={handleEventClick}
              datesSet={handleDates}
              eventContent={renderEventContent}
              eventDidMount={handleEventDidMount}
              eventWillUnmount={handleEventWillUnmount}
              height='auto'
              dayMaxEvents={SCHEDULER_SETTINGS.dayMaxEvents}
              eventDisplay='block'
              allDaySlot={false}
              slotMinTime={calendarTimeMeta.slotMinTime}
              slotMaxTime={calendarTimeMeta.slotMaxTime}
              scrollTime={calendarTimeMeta.slotMinTime}
              scrollTimeReset={false}
              slotDuration={gridSlotDuration}
              slotLabelInterval={SCHEDULER_SETTINGS.slotLabelInterval}
              expandRows
              nowIndicator
              displayEventTime={false}
            />
            {calendarTimeMeta.allUnassigned ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  textAlign: 'center',
                  padding: '52px 24px 32px',
                  borderRadius: 12,
                  border: '1px dashed #f59e0b',
                  background: 'rgba(255, 251, 235, 0.97)',
                  color: '#92400e'
                }}
              >
                <Icon icon='calendar' size={32} />
                {(calendarTitle || dateRange?.start) && (
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#78350f', marginTop: 10 }}>
                    {currentView === 'timeGridDay' && dateRange?.start
                      ? new Date(`${String(dateRange.start).slice(0, 10)}T00:00:00`).toLocaleDateString('en-US', {
                          weekday: 'long',
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric'
                        })
                      : calendarTitle}
                  </div>
                )}
                <div style={{ fontSize: 16, fontWeight: 600, marginTop: 6, marginBottom: 6 }}>
                  Day not assigned for this provider
                </div>
                <div style={{ fontSize: 13, maxWidth: 460 }}>
                  No working schedule is assigned for this date/period (or the provider is on Time Off). Use <strong>&lt;</strong> / <strong>&gt;</strong> above to check another day, or configure hours in <strong>Provider Scheduler</strong>.
                </div>
              </div>
            ) : events.length === 0 && !loading && (
              <div
                className='sched-empty'
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  background: 'rgba(255, 255, 255, 0.96)',
                  pointerEvents: 'none'
                }}
              >
                <Icon icon='calendar' size={28} />
                <h3 style={{ marginTop: 10 }}>No appointments found</h3>
                <p className='text-muted small mb-0'>
                  {statusFilter
                    ? 'No appointments match this status in this period.'
                    : 'There are no appointments scheduled for this period.'}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

<GoogleCalendarModal
        open={googleModalOpen}
        onClose={() => setGoogleModalOpen(false)}
        dateRange={dateRange}
        selectedProviderId={effectiveProviderIdForTabs}
        providers={providerOptions}
        rights={{
          canSync: hasRightFlag('scheduler_calendar_edit', false),
          typesView: hasRightFlag('scheduler_types_view', false),
          typesAdd: hasRightFlag('scheduler_types_add', false),
          typesEdit: hasRightFlag('scheduler_types_edit', false),
          typesDelete: hasRightFlag('scheduler_types_delete', false),
          showFhir: hasRightFlag('fhir_view', false),
          showCareTeam: hasRightFlag('careTeam_view', false),
          remindersView: hasRightFlag('scheduler_reminders_view', false),
          remindersAdd: hasRightFlag('scheduler_reminders_add', false),
          remindersEdit: hasRightFlag('scheduler_reminders_edit', false),
          remindersDelete: hasRightFlag('scheduler_reminders_delete', false),
          onlineView: hasRightFlag('scheduler_online_booking_view', false),
          onlineAdd: hasRightFlag('scheduler_online_booking_add', false),
          onlineEdit: hasRightFlag('scheduler_online_booking_edit', false),
          onlineDelete: hasRightFlag('scheduler_online_booking_delete', false)
        }}
        googleConnected={googleConnected}
        googleAccountEmail={googleAccountEmail}
        googleConnectionCount={googleConnectionCount}
        onRefreshConnection={refreshGoogleConnection}
        showGoogleEvents={showGoogleEvents}
        onToggleGoogleEvents={setShowGoogleEvents}
        googleEvents={googleEvents}
        googleEventsLoading={googleEventsLoading}
        onRefreshEvents={loadGoogleEvents}
        onNotify={showMessage}
        onError={reportError}
      />

      {dialog && (
        <AppointmentDialog
          open
          onClose={() => { setDialog(null); refresh(); }}
          canWaitlist={canWaitlist && hasRightFlag('scheduler_waitlist_add', false)}
          canCreateSeries={hasRightFlag('scheduler_recurring_add', false) && hasRightFlag('scheduler_calendar_add', false)}
          selection={dialog}
          practiceId={selectedPractice?.value || effectivePracticeId}
          onSaved={() => { if (canWaitlist) waitlistData.reload() }}
          notify={showMessage}
          onSessionExpired={onSessionExpired}
        />
      )}
      </>)}
        </div>
      </div>

    </div>
  )
}
