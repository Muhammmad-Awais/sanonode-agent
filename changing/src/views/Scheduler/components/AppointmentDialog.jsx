import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Modal, Button, Form, Spinner, Dropdown } from 'react-bootstrap'
import ReactSelect from 'react-select'
import moment from 'moment'
import { authStorage } from '../../../services/authStorage'
import Icon from '../../../components/sn/Icon'
import AppointmentSwapDialog from './AppointmentSwapDialog'
import { getBlockedTimesForDate } from './BlockedTimesTab'
import {
  DANGER,
  DELETE_MODES,
  FREQUENCY_OPTIONS,
  STATUS_OPTIONS,
  SCHEDULER_SETTINGS,
  APPROVED_MEETING_HOSTS,
  selectStyles
} from '../constants'
import {
  notificationSummary,
  validateDraft,
  isApprovedMeetingUrl,
  isOpaqueId,
  rowsOf,
  safeClientMessage
} from '../schedulerHelpers'
import {
  addWaitlistEntry,
  listProviders,
  listPatients,
  getAppointmentTypes,
  getCalendarTime,
  getAvailableSlots,
  getAppointment,
  getGoogleSyncStatus,
  saveAppointment,
  deleteAppointment,
  cancelSchedulerAppointment,
  noShowSchedulerAppointment,
  workflowSchedulerAppointment
} from '../schedulerApi'

const waitPriorities = ['High', 'Normal', 'Low'].map(label => ({ label, value: label.toLowerCase() }))

function highlightMatch(text, query) {
  const str = String(text || '')
  const q = String(query || '').trim()
  if (!q || !str) return str
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = str.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.map((part, i) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={i}
        style={{
          background: '#fef08a',
          color: '#9a3412',
          fontWeight: 700,
          padding: '0 2px',
          borderRadius: 3
        }}
      >
        {part}
      </mark>
    ) : (
      part
    )
  )
}

const blankDraft = () => ({
  id: null,
  providerId: null,
  patientId: null,
  appointmentTypeId: null,
  status: 'scheduled',
  initialStatus: 'scheduled',
  initialDate: '',
  initialSTime: '',
  initialETime: '',
  expectedVersion: '',
  appointmentDate: moment().format('YYYY-MM-DD'),
  sTime: '',
  eTime: '',
  telehealth: false,
  sendReminder: false,
  reminderChannels: ['sms', 'email'],
  isRecurring: false,
  frequency: 'Weekly',
  rcNumber: '4',
  meetingUrl: '',
  providerLabel: '',
  patientLabel: '',
  isSync: false,
  syncAdminCalendar: false
})

export default function AppointmentDialog({
  open,
  onClose,
  selection,
  canWaitlist,
  canCreateSeries,
  practiceId,
  onSaved,
  notify,
  onSessionExpired
}) {
  const [draft, setDraft] = useState(blankDraft)
  const [errors, setErrors] = useState({})
  const [providers, setProviders] = useState([])
  const [patients, setPatients] = useState([])
  const [patientSearch, setPatientSearch] = useState('')
  const [patientSearchBy, setPatientSearchBy] = useState('all')
  const [appointmentTypes, setAppointmentTypes] = useState([])
  const [busy, setBusy] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [confirmMode, setConfirmMode] = useState('')
  const [swapOpen, setSwapOpen] = useState(false)
  const [gcalSync, setGcalSync] = useState(null)
  const [gcalLoading, setGcalLoading] = useState(false)
  /* Suggested Slots accordion — opens by default, user can collapse it. */
  const [slotsOpen, setSlotsOpen] = useState(false)

  const onCloseRef = useRef(onClose)
  const onSessionExpiredRef = useRef(onSessionExpired)
  useEffect(() => {
    onCloseRef.current = onClose
    onSessionExpiredRef.current = onSessionExpired
  }, [onClose, onSessionExpired])

  const isEdit = Boolean(draft.id)

  /* Status ke hisaab se English snackbar (aur same message dobara na aaye). */
  const reportError = useCallback(
    (error, fallback) => {
      const text = safeClientMessage(error, fallback)
      if (!text) return
      const status = Number(error?.status) || 0
      const tone = status === 403 ? 'warning' : status === 404 || status === 405 || status === 501 ? 'info' : 'error'
      notify(text, tone)
      if (status === 401) {
        onCloseRef.current?.()
        onSessionExpiredRef.current?.()
      }
    },
    [notify]
  )

  const update = useCallback((key, value) => {
    setDraft(prev => ({ ...prev, [key]: value }))
    setErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev))
  }, [])

  useEffect(() => {
    if (!open) return undefined
    let alive = true
    setSlotsOpen(Boolean(selection?.draft?.waitlistId))
    setErrors({})
    setConfirmMode('')
    setSwapOpen(false)

    listProviders({ practiceId })
      .then(list => {
        if (alive) setProviders(list)
      })
      .catch(error => {
        if (alive) reportError(error, 'Unable to load providers.')
      })

    getAppointmentTypes()
      .then(raw => {
        if (!alive) return
        const list = rowsOf(raw)
          .map(t => {
            const id = t?.id ?? t?.appointmentTypeId
            const name = String(t?.name ?? t?.typeName ?? '').trim()
            if (!id || !name) return null
            const duration = Number(t?.durationMinutes ?? t?.duration) || 30
            const visitMode = String(t?.visitMode ?? t?.visitType ?? '').toLowerCase()
            return { value: String(id), label: `${name} (${duration} min)`, name, duration, visitMode }
          })
          .filter(Boolean)
        setAppointmentTypes(list)
      })
      .catch(error => {
        if (alive) reportError(error, 'Unable to load appointment types.')
      })

    if (selection?.mode === 'edit' && selection?.draft?.id) {
      setDetailLoading(true)
      setGcalLoading(true)
      getGoogleSyncStatus(selection.draft.id)
        .then(res => { if (alive) setGcalSync(res) })
        .catch(console.error)
        .finally(() => { if (alive) setGcalLoading(false) })

      getAppointment(selection.draft.id, selection.draft.appointmentDate)
        .then(detail => {
          if (!alive) return
          if (!detail) {
            notify('The appointment could not be found for that date. Refresh the calendar and try again.', 'warning')
            onCloseRef.current?.()
            return
          }
          setDraft({
            id: detail.id,
            providerId: detail.providerId,
            patientId: detail.patientId,
            appointmentTypeId: detail.appointmentTypeId ? String(detail.appointmentTypeId) : null,
            status: String(detail.status || 'scheduled').toLowerCase(),
            initialStatus: String(detail.status || 'scheduled').toLowerCase(),
            initialDate: detail.appointmentDate,
            initialSTime: detail.sTime,
            initialETime: detail.eTime,
            expectedVersion: detail.version || '',
            appointmentDate: detail.appointmentDate,
            sTime: detail.sTime,
            eTime: detail.eTime,
            telehealth: detail.telehealth,
            reason: detail.reason,
            sendReminder: detail.sendReminder,
            reminderChannels: detail.reminderChannels,
            isRecurring: detail.isRecurring,
            frequency: detail.frequency || 'Weekly',
            rcNumber: String(detail.rcNumber || 1),
            meetingUrl: detail.meetingUrl || '',
            providerLabel: detail.providerDisplayName,
            patientLabel: detail.patientDisplayName,
            isSync: Boolean(detail.isSync),
            syncAdminCalendar: Boolean(detail.syncAdminCalendar)
          })
        })
        .catch(error => {
          if (alive) reportError(error, 'Unable to load the appointment.')
        })
        .finally(() => {
          if (alive) setDetailLoading(false)
        })
    } else {
      const picked = selection?.draft || {}
      const start = picked.sTime || '09:00'
      const end =
        picked.eTime || moment(start, 'HH:mm', true).add(SCHEDULER_SETTINGS.defaultAppointmentMinutes, 'minutes').format('HH:mm')
      /* JWT se logged-in user ka providerId — agar scheduler se na aaye to default hisaab se set karo
         taake jabhi dialog khule provider pehle se select ho. */
      const jwtUser = authStorage?.getSnapshot?.().user
      const defaultProviderId = String(jwtUser?.providerId || '')
      setDraft({
        ...blankDraft(),
        isRecurring: Boolean(picked.isRecurring && canCreateSeries),
        patientId: picked.patientId ? String(picked.patientId) : '',
        patientLabel: picked.patientLabel,
        waitlistId: picked.waitlistId,
        waitlistExpectedVersion: picked.waitlistExpectedVersion,
        appointmentDate: picked.appointmentDate || moment().format('YYYY-MM-DD'),
        sTime: start,
        eTime: end,
        providerId: picked.providerId ? String(picked.providerId) : defaultProviderId || null
      })
    }

    return () => {
      alive = false
    }
  }, [open, selection, practiceId, notify, reportError, canCreateSeries])

  useEffect(() => {
    if (!open || !draft.providerId) {
      setPatients([])
      return undefined
    }
    let alive = true
    listPatients({ providerId: draft.providerId })
      .then(list => {
        if (alive) setPatients(list)
      })
      .catch(error => {
        if (alive) reportError(error, 'Unable to load patients.')
      })
    return () => {
      alive = false
    }
  }, [open, draft.providerId, notify, reportError])

  const duration = useMemo(() => {
    const s = moment(draft.sTime, 'HH:mm', true)
    const e = moment(draft.eTime, 'HH:mm', true)
    if (!s.isValid() || !e.isValid()) return 0
    const mins = e.diff(s, 'minutes')
    return mins > 0 ? mins : 0
  }, [draft.sTime, draft.eTime])

  const providerValue = useMemo(() => {
    const hit = providers.find(p => String(p.value) === String(draft.providerId))
    if (hit) return hit
    return draft.providerId && isOpaqueId(draft.providerId)
      ? { value: String(draft.providerId), label: draft.providerLabel || 'Assigned provider' }
      : null
  }, [providers, draft.providerId, draft.providerLabel])

  const patientValue = useMemo(() => {
    const hit = patients.find(p => String(p.value) === String(draft.patientId))
    if (hit) return hit
    return draft.patientId && isOpaqueId(draft.patientId)
      ? { value: String(draft.patientId), label: draft.patientLabel || 'Assigned patient' }
      : null
  }, [patients, draft.patientId, draft.patientLabel])

  const [daySchedule, setDaySchedule] = useState(null)
  const [availableSlots, setAvailableSlots] = useState([])
  const [serverBlockedTimes, setServerBlockedTimes] = useState([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [slotsRefreshTick, setSlotsRefreshTick] = useState(0)

  useEffect(() => {
    let alive = true
    const pid = Number(draft.providerId)
    const dt = String(draft.appointmentDate || '').slice(0, 10)
    if (!open || !Number.isFinite(pid) || pid <= 0 || !dt) {
      setDaySchedule(null)
      return () => { alive = false }
    }
    getCalendarTime({ providerId: pid, startDate: dt, endDate: dt })
      .then((res) => {
        if (!alive) return
        const days = Array.isArray(res?.days) ? res.days : (Array.isArray(res?.data?.days) ? res.data.days : [])
        setDaySchedule(days[0] || null)
      })
      .catch(() => { if (alive) setDaySchedule(null) })
    return () => { alive = false }
  }, [open, draft.providerId, draft.appointmentDate])

  useEffect(() => {
    let alive = true
    const pid = Number(draft.providerId)
    const dt = String(draft.appointmentDate || '').slice(0, 10)
    const typeId = Number(draft.appointmentTypeId)
    const apptId = Number(draft.id)
    if (!open || !Number.isFinite(pid) || pid <= 0 || !dt) {
      setAvailableSlots([])
      setServerBlockedTimes([])
      setSlotsLoading(false)
      return () => { alive = false }
    }
    setSlotsLoading(true)
    getAvailableSlots({
      providerId: pid,
      startDate: dt,
      endDate: dt,
      appointmentTypeId: Number.isFinite(typeId) && typeId > 0 ? typeId : null,
      appointmentId: Number.isFinite(apptId) && apptId > 0 ? apptId : null
    })
      .then((res) => {
        if (!alive) return
        const list = Array.isArray(res?.items) ? res.items : (Array.isArray(res?.data?.items) ? res.data.items : [])
        const normalized = list
          .map((item) => ({
            startTime: String(item?.startTime || '').slice(0, 5),
            endTime: String(item?.endTime || '').slice(0, 5)
          }))
          .filter((item) => item.startTime && item.endTime)
        const blkList = Array.isArray(res?.blockedTimes) ? res.blockedTimes : (Array.isArray(res?.data?.blockedTimes) ? res.data.blockedTimes : [])
        setServerBlockedTimes(
          blkList
            .map((b) => ({
              id: b.id,
              startTime: String(b?.startTime || '').slice(0, 5),
              endTime: String(b?.endTime || '').slice(0, 5),
              reason: String(b?.reason || '').trim()
            }))
            .filter((b) => b.startTime && b.endTime)
        )
        setAvailableSlots(normalized)
        /* Suggested slots sirf suggestions hain — user ka chuna hua time kabhi override nahi karte.
           Is liye same time par multiple appointments book kiye ja sakte hain. */
      })
      .catch(() => { if (alive) { setAvailableSlots([]); setServerBlockedTimes([]) } })
      .finally(() => { if (alive) setSlotsLoading(false) })
    return () => { alive = false }
  }, [open, draft.providerId, draft.appointmentDate, draft.appointmentTypeId, draft.id, slotsRefreshTick])

  const scheduleConflictError = useMemo(() => {
    const dt = String(draft.appointmentDate || '').slice(0, 10)
    const s = String(draft.sTime || '').slice(0, 5)
    const e = String(draft.eTime || '').slice(0, 5)
    if (!draft.id && dt && s) {
      const startMoment = moment(`${dt} ${s}`, 'YYYY-MM-DD HH:mm', true)
      if (startMoment.isValid() && startMoment.isBefore(moment())) {
        return 'Cannot book an appointment in the past. Please choose a future date and time.'
      }
    }
    if (draft.providerId && dt && s && e && e > s) {
      const blocked = getBlockedTimesForDate(draft.providerId, dt)
      const hitBlock = blocked.find((b) => b?.startTime && b?.endTime && s < b.endTime && b.startTime < e)
      if (hitBlock) {
        const range = `${moment(hitBlock.startTime, 'HH:mm').format('h:mm A')} – ${moment(hitBlock.endTime, 'HH:mm').format('h:mm A')}`
        return `Provider is unavailable (${range}): ${hitBlock.reason}`
      }
    }
    if (!daySchedule) return ''
    if (daySchedule.timeOff) return 'Provider is on Time Off on this date.'
    const blocks = Array.isArray(daySchedule.workingBlocks) ? daySchedule.workingBlocks : []
    if (!daySchedule.working || daySchedule.invalidSchedule || blocks.length === 0) {
      return 'Provider has no working schedule assigned on this date.'
    }
    if (!s || !e || e <= s) return ''
    const breaks = Array.isArray(daySchedule.breaks) ? daySchedule.breaks : []
    const hitBreak = breaks.find((b) => b?.start && b?.end && s < b.end && b.start < e)
    if (hitBreak) {
      return `Selected time overlaps provider break (${hitBreak.start} – ${hitBreak.end}). Please choose another time.`
    }
    const fitsWork = blocks.some((b) => b?.start && b?.end && s >= b.start && e <= b.end)
    if (!fitsWork) {
      return 'Selected time is outside the provider’s working hours for this date.'
    }
    return ''
  }, [daySchedule, draft.id, draft.providerId, draft.appointmentDate, draft.sTime, draft.eTime])

  const scheduleTouched =
    !draft.id ||
    draft.appointmentDate !== draft.initialDate ||
    draft.sTime !== draft.initialSTime ||
    draft.eTime !== draft.initialETime

  const joinWaitlist = async () => {
    if (!canWaitlist || busy || !draft.providerId || !draft.patientId) return
    setBusy(true)
    try {
      await addWaitlistEntry({ patientId: draft.patientId, providerId: draft.providerId,
        priority: draft.priority || 'normal', preferredWindow: draft.appointmentDate })
      notify('Patient added to waitlist.', 'success')
      onSaved?.()
      onClose?.()
    } catch (error) {
      reportError(error, 'Unable to add to the waitlist.')
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    if (busy) return
    if (draft.sendReminder && !draft.reminderChannels?.length) {
      notify('Select SMS or email for reminders.', 'warning')
      return
    }
    if (draft.seriesParentDate && draft.appointmentDate <= draft.seriesParentDate) {
      notify('Choose a first visit after the original appointment.', 'warning')
      return
    }
    if (draft.waitlistId && (slotsLoading || !availableSlots.some(slot => slot.startTime === draft.sTime && slot.endTime === draft.eTime))) {
      notify('Select an available slot to book this waitlist entry.', 'warning')
      setSlotsOpen(true)
      return
    }
    const nextErrors = validateDraft(draft)
    if (!scheduleTouched) {
      delete nextErrors.appointmentDate
      delete nextErrors.sTime
      delete nextErrors.eTime
    } else if (scheduleConflictError) {
      nextErrors.sTime = scheduleConflictError
    }
    setErrors(nextErrors)
    const first = Object.values(nextErrors)[0]
    if (first) {
      notify(first, 'error')
      return
    }
    setBusy(true)
    try {
      /* SchedulerBookingRequest — provider name/practiceId backend nahi leta (practice auth
         context se aata hai, MD §Common rules). */
      if (draft.id && draft.status && draft.status !== draft.initialStatus) {
        const pid = Number(draft.patientId)
        const aid = Number(draft.id)
        if (draft.status === 'cancelled') {
          await cancelSchedulerAppointment(pid, aid, {
            expectedVersion: draft.expectedVersion || null,
            reason: 'Cancelled by staff'
          })
          notify('Appointment cancelled.', 'success')
          onSaved?.()
          onClose?.()
          return
        }
        if (draft.status === 'no_show') {
          await noShowSchedulerAppointment(pid, aid, {
            expectedVersion: draft.expectedVersion || null,
            reason: 'Patient did not attend'
          })
          notify('Appointment marked as No Show.', 'success')
          onSaved?.()
          onClose?.()
          return
        }
        const actionMap = {
          checked_in: 'check-in',
          in_room: 'in-room',
          completed: 'checkout'
        }
        if (actionMap[draft.status]) {
          await workflowSchedulerAppointment(pid, aid, {
            expectedVersion: draft.expectedVersion || null,
            action: actionMap[draft.status]
          })
          notify('Appointment status updated.', 'success')
          onSaved?.()
          onClose?.()
          return
        }
      }
      const isActiveType = appointmentTypes.some((t) => String(t.value) === String(draft.appointmentTypeId))
      // Per contract: include status in update body when explicitly changed; omit when not changing
      const statusToSend = draft.id && draft.status && draft.status !== draft.initialStatus ? draft.status : undefined
      const appointmentTypeIdValue = isActiveType ? Number(draft.appointmentTypeId) : undefined
      const expectedVersionValue = draft.id ? (draft.expectedVersion || undefined) : undefined
      const result = await saveAppointment({
        ...draft,
        expectedVersion: expectedVersionValue,
        visitType: draft.visitType || (draft.telehealth ? 'Telehealth' : 'In-Person'),
        reason: draft.reason || '',
        appointmentTypeId: appointmentTypeIdValue,
        status: statusToSend
      })
      notify(draft.id ? 'Appointment updated.' : 'Appointment booked.', 'success')
      const delivery = notificationSummary(result)
      if (delivery) notify(delivery, /failed|undelivered|bounced/.test(delivery) ? 'warning' : 'info')
      onSaved?.()
      onClose?.()
    } catch (error) {
      reportError(error, 'Unable to save the appointment.')
      setSlotsRefreshTick((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  const confirmDelete = async () => {
    const mode = confirmMode
    setConfirmMode('')
    setBusy(true)
    try {
      /* Backend par appointment delete nahi, cancel hota hai — patientId/version
         yahan se jate hain taake extra lookup na ho. */
      const result = await deleteAppointment({
        id: draft.id,
        mode,
        patientId: draft.patientId,
        expectedVersion: draft.expectedVersion || undefined,
        appointmentDate: draft.initialDate
      })
      const cancelled = Number(result?.cancelled) || 1
      const failed = Number(result?.failed) || 0
      if (failed > 0) {
        notify(`Appointment deleted. ${failed} series appointment${failed === 1 ? '' : 's'} could not be updated.`, 'warning')
      } else if (cancelled > 1) {
        notify(`${cancelled} appointments in the series were cancelled.`, 'success')
      } else {
        notify('Appointment deleted.', 'success')
      }
      onSaved?.()
      onClose?.()
    } catch (error) {
      reportError(error, 'Unable to delete the appointment.')
    } finally {
      setBusy(false)
    }
  }

  const openMeeting = () => {
    if (!isApprovedMeetingUrl(draft.meetingUrl, APPROVED_MEETING_HOSTS)) return

    const win = window.open(draft.meetingUrl, '_blank', 'noopener,noreferrer')
    if (win) win.opener = null
  }

  const deleteDescription = 'Only this appointment will be cancelled.'

  return (
    <>
      <Modal
        show={!!open && !swapOpen && !confirmMode}
        onHide={() => !busy && onClose?.()}
        centered
        size='lg'
        enforceFocus={false}
        dialogClassName='sched-dialog'
        aria-labelledby='sched-appointment-title'
      >
        <div className='sched-dialog__head'>
          <div className='sched-dialog__head-icon'>
            <Icon icon={isEdit ? 'edit' : 'calendar'} size={19} />
          </div>
          <div>
            <div className='sched-dialog__title' id='sched-appointment-title'>
              {isEdit ? 'Edit Appointment' : 'New Appointment'}
            </div>
            <div className='sched-dialog__sub'>
              {isEdit ? 'Update scheduling details' : 'Book a new appointment'}
            </div>
          </div>
          <button type='button' className='sched-icon-btn sched-icon-btn--light' onClick={() => !busy && onClose?.()}>
            <Icon icon='x' size={19} />
          </button>
        </div>

        <Modal.Body className='sched-dialog__body'>
          {detailLoading && (
            <div className='sched-inline-loading'>
              <Spinner size='sm' animation='border' /> <span>Loading appointment…</span>
            </div>
          )}

          <div className='sched-section-title'>Provider &amp; Patient</div>
          <div className='sched-form-grid'>
            <div className='sched-field'>
              <label className='sched-label' htmlFor='appt-provider'>Provider *</label>
              <ReactSelect
                inputId='appt-provider'
                aria-label='Provider'
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                styles={selectStyles}
                options={providers}
                value={providerValue}
                onChange={opt => {
                  update('providerId', opt?.value ? String(opt.value) : '')
                  update('providerLabel', opt?.label || '')
                  if (!isEdit) update('patientId', '')
                }}
                placeholder='Select Provider'
                hasError={!!errors.providerId}
                isDisabled={detailLoading || busy || !!draft.waitlistId}
                getOptionValue={o => String(o?.value ?? '')}
                getOptionLabel={o => String(o?.label ?? '')}
              />
              {errors.providerId && <div className='sched-error'>{errors.providerId}</div>}
            </div>

            <div className='sched-field'>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
                <label className='sched-label' htmlFor='appt-patient' style={{ marginBottom: 0 }}>Patient *</label>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'name', label: 'Name' },
                    { key: 'id', label: 'ID' },
                    { key: 'dob', label: 'DOB' },
                    { key: 'phone', label: 'Phone' }
                  ].map((f) => {
                    const active = patientSearchBy === f.key
                    return (
                      <button
                        key={f.key}
                        type='button'
                        onClick={() => {
                          setPatientSearchBy(f.key)
                          const el = document.getElementById('appt-patient')
                          if (el) el.focus()
                        }}
                        style={{
                          border: active ? '1px solid #c84b1a' : '1px solid #cbd5e1',
                          background: active ? '#fff7ed' : '#ffffff',
                          color: active ? '#c84b1a' : '#64748b',
                          fontSize: 10,
                          fontWeight: active ? 700 : 600,
                          padding: '1px 6px',
                          borderRadius: 999,
                          cursor: 'pointer',
                          lineHeight: 1.4
                        }}
                      >
                        {f.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <ReactSelect
                inputId='appt-patient'
                aria-label='Patient'
                isClearable
                components={
                  patientValue
                    ? { DropdownIndicator: () => null, IndicatorSeparator: () => null }
                    : undefined
                }
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                styles={selectStyles}
                options={patients}
                value={patientValue}
                inputValue={patientSearch}
                onInputChange={(val, meta) => {
                  if (meta.action === 'input-change') setPatientSearch(val)
                  else if (meta.action === 'menu-close' || meta.action === 'input-blur') setPatientSearch('')
                }}
                openMenuOnClick={false}
                openMenuOnFocus={false}
                menuIsOpen={patientSearch.trim().length > 0}
                onChange={opt => {
                  update('patientId', opt?.value ? String(opt.value) : '')
                  update('patientLabel', opt?.label || '')
                  setPatientSearch('')
                }}
                placeholder={
                  !draft.providerId
                    ? 'Select Provider first'
                    : patientSearchBy === 'all'
                      ? 'Type to search patient…'
                      : `Type patient ${patientSearchBy.toUpperCase()} to search…`
                }
                hasError={!!errors.patientId}
                isDisabled={!draft.providerId || detailLoading || busy || !!draft.waitlistId || isEdit}
                getOptionValue={o => String(o?.value ?? '')}
                getOptionLabel={o => String(o?.label ?? '')}
                filterOption={(option, input) => {
                  if (!input) return true
                  const q = String(input).trim().toLowerCase()
                  const d = option?.data || {}
                  if (patientSearchBy === 'name') return String(d.label || '').toLowerCase().includes(q)
                  if (patientSearchBy === 'id') return String(d.value || '').toLowerCase().includes(q)
                  if (patientSearchBy === 'dob') return String(d.dobText || '').toLowerCase().includes(q)
                  if (patientSearchBy === 'phone') return String(d.phone || '').toLowerCase().includes(q)
                  return `${d.label || ''} ${d.value || ''} ${d.dobText || ''} ${d.phone || ''}`
                    .toLowerCase()
                    .includes(q)
                }}
                formatOptionLabel={(opt, { context }) => {
                  const ageGender = [opt?.ageText, opt?.genderCode].filter(Boolean).join(', ')
                  if (context === 'value') {
                    const extra =
                      patientSearchBy === 'phone'
                        ? (opt?.phone ? ` · ${opt.phone}` : ' · No phone')
                        : patientSearchBy === 'dob'
                          ? (opt?.dobText ? ` · DOB: ${opt.dobText}` : ' · No DOB')
                          : patientSearchBy === 'id'
                            ? (opt?.value ? ` · ID: ${opt.value}` : '')
                            : ''
                    const base = ageGender ? `${opt.label} (${ageGender})` : opt.label
                    return (
                      <span style={{ color: patientSearchBy !== 'all' ? '#64748b' : 'inherit' }}>
                        {base}{extra}
                      </span>
                    )
                  }
                  const meta = [
                    opt?.dobText ? `DOB: ${opt.dobText}` : '',
                    opt?.value ? `ID: ${opt.value}` : '',
                    opt?.phone || ''
                  ].filter(Boolean).join(' · ')
                  return (
                    <div style={{ lineHeight: 1.3 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600 }}>{highlightMatch(opt.label, patientSearch)}</span>
                        {ageGender && (
                          <span style={{ fontSize: '0.75rem', opacity: 0.85 }}>{ageGender}</span>
                        )}
                      </div>
                      {meta && (
                        <div style={{ fontSize: '0.72rem', opacity: 0.8, marginTop: 2 }}>
                          {highlightMatch(meta, patientSearch)}
                        </div>
                      )}
                    </div>
                  )
                }}
              />
              {errors.patientId && <div className='sched-error'>{errors.patientId}</div>}
              {!draft.providerId && (
                <div className='sched-hint'><Icon icon='info' size={12} /> Select a provider to see assigned patients.</div>
              )}
            </div>
          </div>

          <div className='sched-form-grid' style={{ marginTop: 10 }}>
            <div className='sched-field'>
              <label className='sched-label' htmlFor='appt-type'>Appointment Type</label>
              <ReactSelect
                inputId='appt-type'
                aria-label='Appointment Type'
                isClearable
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                styles={selectStyles}
                options={appointmentTypes}
                value={(() => {
                  if (!draft.appointmentTypeId) return null
                  const active = appointmentTypes.find(t => String(t.value) === String(draft.appointmentTypeId))
                  if (active) return active
                  const fallbackName =
                    draft.visitType && !['In-Person', 'Telehealth'].includes(String(draft.visitType))
                      ? draft.visitType
                      : `Type #${draft.appointmentTypeId}`
                  return { value: String(draft.appointmentTypeId), label: `${fallbackName} (Inactive)` }
                })()}
                onChange={opt => {
                  update('appointmentTypeId', opt?.value ? String(opt.value) : '')
                  if (opt?.visitMode) {
                    update('telehealth', opt.visitMode.includes('telehealth'))
                  }
                }}
                placeholder='Select Appointment Type'
                isDisabled={detailLoading || busy}
                getOptionValue={o => String(o?.value ?? '')}
                getOptionLabel={o => String(o?.label ?? '')}
              />
            </div>
            <div className='sched-field'>
              <label className='sched-label' htmlFor='appt-status'>Status</label>
              <ReactSelect
                inputId='appt-status'
                aria-label='Status'
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                maxMenuHeight={360}
                styles={{
                  ...selectStyles,
                  menuList: (base) => ({ ...base, maxHeight: 360 })
                }}
                options={STATUS_OPTIONS}
                value={STATUS_OPTIONS.find(o => o.value === (draft.status || 'scheduled')) || STATUS_OPTIONS[0]}
                isDisabled={detailLoading || busy || !isEdit}
                onChange={opt => {
                  const val = opt?.value || 'scheduled'
                  if (val === 'rescheduled' && isEdit) setSwapOpen(true)
                  else update('status', val)
                }}
              />
            </div>
          </div>

          <div className='sched-section-title'>Schedule</div>
          <div className='sched-form-grid sched-form-grid--4'>
            <div className='sched-field'>
              <label className='sched-label' htmlFor='appt-date'>Date *</label>
              <Form.Control
                id='appt-date'
                type='date'
                size='sm'
                value={draft.appointmentDate}
                min={moment().format('YYYY-MM-DD')}
                onChange={e => update('appointmentDate', e.target.value)}
                isInvalid={!!errors.appointmentDate}
                disabled={detailLoading || busy}
              />
              {errors.appointmentDate && <div className='sched-error'>{errors.appointmentDate}</div>}
            </div>
            <div className='sched-field' style={{ gridColumn: 'span 2' }}>
              <span className='sched-label'>Time *</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Form.Control
                  type='time'
                  size='sm'
                  aria-label='Start time'
                  value={draft.sTime}
                  onChange={e => update('sTime', e.target.value)}
                  isInvalid={!!(errors.sTime || errors.eTime)}
                  disabled={detailLoading || busy}
                  style={{ maxWidth: 132 }}
                />
                <span style={{ color: '#64748b' }}>–</span>
                <Form.Control
                  type='time'
                  size='sm'
                  aria-label='End time'
                  value={draft.eTime}
                  onChange={e => update('eTime', e.target.value)}
                  isInvalid={!!(errors.sTime || errors.eTime)}
                  disabled={detailLoading || busy}
                  style={{ maxWidth: 132 }}
                />
                {duration > 0 && (
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#dcfce7', color: '#166534' }}>
                    {duration} min
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                Any time can be entered — more than one appointment can be booked at the same time.
              </div>
              {(errors.sTime || errors.eTime) && <div className='sched-error'>{errors.sTime || errors.eTime}</div>}
            </div>
          </div>

          {daySchedule && (
            <div
              style={{
                marginTop: 8,
                padding: '8px 12px',
                borderRadius: 8,
                fontSize: 12,
                background: scheduleConflictError ? '#fef2f2' : '#f8fafc',
                border: `1px solid ${scheduleConflictError ? '#fca5a5' : '#e2e8f0'}`,
                color: scheduleConflictError ? '#b91c1c' : '#334155',
                display: 'flex',
                flexDirection: 'column',
                gap: 4
              }}
            >
              {Array.isArray(daySchedule.workingBlocks) && daySchedule.workingBlocks.length > 0 && (
                <div>
                  <strong>Working Hours:</strong>{' '}
                  {daySchedule.workingBlocks
                    .map((b) => `${moment(b.start, 'HH:mm').format('h:mm A')} – ${moment(b.end, 'HH:mm').format('h:mm A')}`)
                    .join(', ')}
                </div>
              )}
              {Array.isArray(daySchedule.breaks) && daySchedule.breaks.length > 0 && (
                <div style={{ color: '#b45309' }}>
                  <strong>Breaks (Unavailable):</strong>{' '}
                  {daySchedule.breaks
                    .map((b) => `${moment(b.start, 'HH:mm').format('h:mm A')} – ${moment(b.end, 'HH:mm').format('h:mm A')}`)
                    .join(', ')}
                </div>
              )}
              {serverBlockedTimes.length > 0 && (
                <div style={{ color: '#991b1b' }}>
                  <strong>Blocked Times:</strong>{' '}
                  {serverBlockedTimes
                    .map((b) => {
                      const range = `${moment(b.startTime, 'HH:mm').format('h:mm A')}–${moment(b.endTime, 'HH:mm').format('h:mm A')}`
                      return b.reason ? `${range} (${b.reason})` : range
                    })
                    .join(', ')}
                </div>
              )}
              {scheduleConflictError && (
                <div style={{ fontWeight: 600, color: '#b91c1c' }}>
                  ⚠ {scheduleConflictError}
                </div>
              )}
            </div>
          )}

          {Number(draft.providerId) > 0 && draft.appointmentDate && (
            <div
              style={{
                marginTop: 10,
                borderRadius: 8,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                overflow: 'hidden'
              }}
            >
              {/* Accordion Header (always visible) */}
              <div
                role="button"
                tabIndex={0}
                aria-expanded={slotsOpen}
                onClick={() => setSlotsOpen((v) => !v)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSlotsOpen((v) => !v) } }}
                style={{
                  padding: '10px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  cursor: 'pointer',
                  userSelect: 'none'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Suggested Slots
                  </span>
                  {slotsLoading ? (
                    <Spinner animation='border' size='sm' />
                  ) : availableSlots.length > 0 ? (
                    <span className="badge bg-light text-dark border" style={{ fontSize: 11, fontWeight: 600 }}>
                      {availableSlots.length} available
                    </span>
                  ) : null}
                </span>
                <span style={{ color: '#64748b', fontSize: 18, fontWeight: 700, flexShrink: 0, padding: '2px 8px', borderRadius: 6, background: '#f1f5f9' }} aria-hidden="true">
                  {slotsOpen ? '−' : '+'}
                </span>
              </div>

              {/* Accordion Body (shown when expanded) */}
              {slotsOpen && (
                <div style={{ padding: '0 12px 10px' }}>
              {slotsLoading ? (
                <div style={{ fontSize: 12, color: '#64748b' }}>Loading available slots...</div>
              ) : availableSlots.length === 0 ? (
                <div style={{ fontSize: 12, color: '#b45309', fontWeight: 500, lineHeight: 1.45 }}>
                  {(() => {
                    const selType = appointmentTypes.find((t) => String(t.value) === String(draft.appointmentTypeId))
                    const blocks = Array.isArray(daySchedule?.workingBlocks) ? daySchedule.workingBlocks : []
                    const maxBlockMin = blocks.reduce((max, b) => {
                      const s = moment(b?.start, 'HH:mm', true)
                      const e = moment(b?.end, 'HH:mm', true)
                      const diff = s.isValid() && e.isValid() ? e.diff(s, 'minutes') : 0
                      return Math.max(max, diff)
                    }, 0)
                    if (selType) {
                      const windowNote = maxBlockMin > 0 ? ` Provider’s longest continuous working window on this date is ${maxBlockMin} min.` : ''
                      return `No available slots for "${selType.label}" on this date.${windowNote} The required duration (including buffers) does not fit within the remaining open time. Try a shorter appointment type or another date.`
                    }
                    return 'No suggested slots for this provider on this date. You can still enter a time above and book it.'
                  })()}
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {availableSlots.map((slot) => {
                    const active = draft.sTime === slot.startTime && draft.eTime === slot.endTime
                    const label = `${moment(slot.startTime, 'HH:mm').format('h:mm A')} – ${moment(slot.endTime, 'HH:mm').format('h:mm A')}`
                    return (
                      <button
                        key={`${slot.startTime}-${slot.endTime}`}
                        type='button'
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, sTime: slot.startTime, eTime: slot.endTime }))
                          setErrors((prev) => ({ ...prev, sTime: '', eTime: '' }))
                        }}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          border: active ? '1.5px solid #0f5132' : '1px solid #cbd5e1',
                          background: active ? '#0f5132' : '#ffffff',
                          color: active ? '#ffffff' : '#1e293b',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}
              </div>
              )}
            </div>
          )}

          <div className='sched-section-title'>Options</div>
          <div className='sched-options'>
            <Form.Check
              type='checkbox'
              id='appt-telehealth'
              checked={draft.telehealth}
              onChange={e => update('telehealth', e.target.checked)}
              label={<span className='sched-check-label'><Icon icon='video' size={15} /> Telehealth</span>}
              disabled={detailLoading || busy}
            />
            {draft.telehealth && isApprovedMeetingUrl(draft.meetingUrl, APPROVED_MEETING_HOSTS) && (
              <Button variant='outline-success' size='sm' className='sched-btn' onClick={openMeeting}>
                <Icon icon='external' size={14} /> <span>Join Meeting</span>
              </Button>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <Form.Check
                type='checkbox'
                id='appt-send-reminder'
                checked={!!draft.sendReminder}
                onChange={e => update('sendReminder', e.target.checked)}
                label={<span className='sched-check-label'><Icon icon='bell' size={15} /> Send Reminder</span>}
                disabled={detailLoading || busy}
              />
              {draft.sendReminder && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '2px 10px', borderRadius: 999, background: '#f1f5f9', fontSize: 12 }}>
                  {['sms', 'email'].map((ch) => {
                    const list = Array.isArray(draft.reminderChannels) ? draft.reminderChannels : []
                    const checked = list.includes(ch)
                    return (
                      <Form.Check
                        key={ch}
                        type='checkbox'
                        id={`appt-rem-${ch}`}
                        checked={checked}
                        disabled={detailLoading || busy}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...list, ch]))
                            : list.filter((x) => x !== ch)
                          update('reminderChannels', next)
                        }}
                        label={ch.toUpperCase()}
                      />
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          <Form.Check
            type='checkbox'
            id='appt-is-sync'
            checked={draft.isSync}
            label={<span className='sched-check-label'><Icon icon='calendar' size={15} /> Sync to provider's Google Calendar</span>}
            disabled={detailLoading || busy}
            onChange={e => {
              const checked = e.target.checked
              update('isSync', checked)
              if (!checked) update('syncAdminCalendar', false)
            }}
          />

          {/* Admin calendar sync requires isSync (provider Google Calendar) to also be on. */}
          <Form.Check
            type='checkbox'
            id='appt-sync-admin-calendar'
            checked={draft.syncAdminCalendar}
            onChange={e => update('syncAdminCalendar', e.target.checked)}
            label={<span className='sched-check-label'><Icon icon='calendar' size={15} /> Sync to Admin Calendar</span>}
            disabled={detailLoading || busy || !draft.isSync}
            title={!draft.isSync ? 'Turn on "Sync to provider\'s Google Calendar" first.' : undefined}
          />

          {isEdit && !gcalLoading && gcalSync?.syncStatus && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                padding: '10px 12px',
                borderRadius: 8,
                fontSize: 12,
                background:
                  gcalSync.syncStatus === 'retrying' || gcalSync.syncStatus === 'failed'
                    ? '#fffbeb'
                    : gcalSync.syncStatus === 'pending' || gcalSync.syncStatus === 'processing'
                      ? '#eff6ff'
                      : gcalSync.syncStatus === 'not_queued'
                        ? '#f1f5f9'
                        : '#f8fafc',
                border: `1px solid ${
                  gcalSync.syncStatus === 'retrying' || gcalSync.syncStatus === 'failed'
                    ? '#fde68a'
                    : gcalSync.syncStatus === 'pending' || gcalSync.syncStatus === 'processing'
                      ? '#bfdbfe'
                      : gcalSync.syncStatus === 'not_queued'
                        ? '#cbd5e1'
                        : '#e2e8f0'
                }`
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <Icon icon='calendar' size={14} />
                <span>
                  {gcalSync.syncStatus === 'not_queued'
                    ? 'No sync job recorded'
                    : gcalSync.syncStatus === 'retrying'
                      ? 'Calendar update is delayed. The system will retry.'
                      : gcalSync.syncStatus === 'failed'
                        ? 'Sync needs attention'
                        : gcalSync.syncStatus === 'pending'
                          ? 'Sync pending'
                          : gcalSync.syncStatus === 'processing'
                            ? 'Sync in progress'
                            : gcalSync.syncStatus === 'processed'
                              ? 'Sync job processed'
                              : gcalSync.syncStatus}
                </span>
              </div>
              {gcalSync.nextRetryAtUtc && (
                <span style={{ opacity: 0.85, marginLeft: 20 }}>
                  Next retry: {moment.utc(gcalSync.nextRetryAtUtc).local().format('MMM D, h:mm A')}
                </span>
              )}
              {gcalSync.errorCode && (
                <span style={{ opacity: 0.7, marginLeft: 20, fontSize: 11 }}>
                  Code: {gcalSync.errorCode}
                </span>
              )}
              {gcalSync.appointmentStatus && (
                <span style={{ opacity: 0.7, marginLeft: 20, fontSize: 11 }}>
                  Appt: {gcalSync.appointmentStatus}
                </span>
              )}
              {gcalSync.hasActiveMapping !== undefined && (
                <span style={{ opacity: 0.7, marginLeft: 20, fontSize: 11 }}>
                  Mapping: {gcalSync.hasActiveMapping ? 'Active' : 'None'}
                </span>
              )}
              <span style={{ opacity: 0.7, marginLeft: 20, fontSize: 11 }}>
                Note: A successful local save does not guarantee Google Calendar was updated. Status is an async snapshot.
              </span>
            </div>
          )}

          {!isEdit && !draft.waitlistId && !draft.seriesParentDate && canWaitlist && (
            <div className='d-flex flex-wrap align-items-center gap-2 my-3 p-2 rounded-3'
              style={{ border: '1px solid var(--sch-border, #e5ded4)', background: 'var(--sch-tertiary, #faf8f5)' }}>
              <label className='sched-label mb-0 me-1' htmlFor='wait-priority'>Waitlist priority</label>
              <div style={{ minWidth: 128, flex: '1 0 128px', maxWidth: 190 }}>
                <ReactSelect inputId='wait-priority' styles={selectStyles} options={waitPriorities}
                  isSearchable={false} isDisabled={busy} menuPlacement='auto'
                  menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                  value={waitPriorities.find(option => option.value === (draft.priority || 'normal'))}
                  onChange={option => update('priority', option.value)} />
              </div>
              <Button type='button' size='sm' className='sched-btn sched-btn--primary ms-auto'
                disabled={busy || !draft.patientId || !draft.providerId} onClick={joinWaitlist}>
                Add to waitlist
              </Button>
            </div>
          )}
          {isEdit && draft.isRecurring && <p>Changes apply to this appointment only.</p>}
          {isEdit && !draft.isRecurring && canCreateSeries && (
            <Button size='sm' variant='outline-primary' disabled={detailLoading || busy} onClick={() => {
              setErrors({})
              setDraft(prev => ({ ...prev, id: undefined, expectedVersion: undefined, status: 'scheduled',
                seriesParentDate: prev.initialDate, appointmentDate: '', isRecurring: true,
                meetingUrl: '', frequency: 'Weekly', rcNumber: '4' }))
            }}>Schedule recurring follow-ups</Button>
          )}
          {draft.seriesParentDate && <p>Original appointment unchanged. Choose the first follow-up after {draft.seriesParentDate}. The count excludes the original visit.</p>}
          {!isEdit && !draft.waitlistId && !draft.seriesParentDate && canCreateSeries && (
            <Form.Check type='checkbox' id='appt-recurring' checked={draft.isRecurring}
              onChange={e => update('isRecurring', e.target.checked)}
              label='Recurring Schedule' disabled={detailLoading || busy} />
          )}
          {!isEdit && draft.isRecurring && (
            <div className='sched-form-grid'>
              <div className='sched-field'>
                <label className='sched-label' htmlFor='appt-frequency'>Frequency *</label>
                <ReactSelect
                  inputId='appt-frequency'
                  aria-label='Frequency'
                  menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                  styles={selectStyles}
                  options={FREQUENCY_OPTIONS}
                  value={FREQUENCY_OPTIONS.find(f => f.value === draft.frequency) || null}
                  onChange={opt => update('frequency', opt?.value || '')}
                  placeholder='Select frequency'
                  hasError={!!errors.frequency}
                  getOptionValue={o => String(o?.value ?? '')}
                  getOptionLabel={o => String(o?.label ?? '')}
                />
                {errors.frequency && <div className='sched-error'>{errors.frequency}</div>}
              </div>
              <div className='sched-field'>
                <label className='sched-label' htmlFor='appt-rc-number'>Number of Appointments *</label>
                <Form.Control
                  id='appt-rc-number'
                  type='number'
                  size='sm'
                  min={2}
                  max={SCHEDULER_SETTINGS.maxOccurrenceCount}
                  value={draft.rcNumber}
                  onChange={e => update('rcNumber', e.target.value)}
                  isInvalid={!!errors.rcNumber}
                  aria-describedby='appt-rc-help'
                />
                {errors.rcNumber && <div className='sched-error'>{errors.rcNumber}</div>}
                {!errors.rcNumber && (
                  <div className='sched-help' id='appt-rc-help'>
                    Total appointments to schedule (2–{SCHEDULER_SETTINGS.maxOccurrenceCount}).
                  </div>
                )}
              </div>
            </div>
          )}
        </Modal.Body>

        <Modal.Footer className='sched-dialog__foot'>
          <div className='sched-dialog__foot-left'>
            {isEdit && (
              <>
                <Button
                  variant='light'
                  size='sm'
                  className='sched-btn sched-btn--swap-outline'
                  onClick={() => setSwapOpen(true)}
                  disabled={busy}
                >
                  <Icon icon='swap' size={15} /> <span>Move</span>
                </Button>
                <Dropdown onSelect={mode => setConfirmMode(mode)}>
                  <Dropdown.Toggle variant='light' size='sm' className='sched-btn sched-btn--danger-outline' disabled={busy}>
                    <Icon icon='trash' size={15} /> <span>Delete</span>
                  </Dropdown.Toggle>
                  <Dropdown.Menu>
                    {DELETE_MODES.filter(mode => mode.value === 'single').map(mode => (
                      <Dropdown.Item key={mode.value} eventKey={mode.value}>
                        <Icon icon={mode.icon} size={14} /> {mode.label}
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown>
              </>
            )}
          </div>
          <div className='sched-dialog__foot-right'>
            <Button variant='light' size='sm' className='sched-btn' onClick={() => !busy && onClose?.()} disabled={busy}>
              Cancel
            </Button>
            <Button
              size='sm'
              className='sched-btn sched-btn--primary'
              onClick={submit}
              disabled={
                busy ||
                detailLoading ||
                (scheduleTouched &&
                  (slotsLoading || !draft.sTime || !draft.eTime || !!scheduleConflictError))
              }
            >
              {busy ? <Spinner size='sm' animation='border' /> : <Icon icon='check' size={16} />}
              <span>{isEdit ? 'Update' : 'Create'}</span>
            </Button>
          </div>
        </Modal.Footer>
      </Modal>

      <Modal
        show={!!confirmMode}
        onHide={() => setConfirmMode('')}
        centered
        dialogClassName='sched-dialog sched-dialog--xs'
        aria-labelledby='sched-delete-title'
      >
        <div className='sched-confirm'>
          <div className='sched-confirm__icon' style={{ backgroundColor: `${DANGER}18`, color: DANGER }}>
            <Icon icon='alert' size={30} />
          </div>
          <h6 id='sched-delete-title'>Delete Appointment?</h6>
          <p>{deleteDescription}</p>
          <div className='sched-confirm__actions'>
            <Button variant='light' size='sm' className='sched-btn' onClick={() => setConfirmMode('')}>
              Cancel
            </Button>
            <Button size='sm' className='sched-btn sched-btn--danger' onClick={confirmDelete}>
              <Icon icon='trash' size={15} /> <span>Delete</span>
            </Button>
          </div>
        </div>
      </Modal>

      <AppointmentSwapDialog
        open={swapOpen}
        onClose={() => setSwapOpen(false)}
        appointment={draft}
        providers={providers}
        notify={notify}
        onSaved={() => { onSaved?.(); onClose?.() }}
        onSessionExpired={onSessionExpired}
      />
    </>
  )
}
