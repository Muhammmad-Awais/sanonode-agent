import { useEffect, useMemo, useState } from 'react'
import { Modal, Button, Form, Spinner } from 'react-bootstrap'
import ReactSelect from 'react-select'
import moment from 'moment'
import Icon from '../../../components/sn/Icon'
import { selectStyles } from '../constants'
import { swapAppointment, getCalendarTime, getAvailableSlots } from '../schedulerApi'
import { safeClientMessage, errorTone, shouldShowMessage } from '../schedulerHelpers'

const blank = () => ({
  providerId: '',
  appointmentDate: moment().format('YYYY-MM-DD'),
  sTime: '09:00',
  eTime: '09:30'
})

export default function AppointmentSwapDialog({
  open,
  onClose,
  appointment,
  providers,
  onSaved,
  notify,
  onSessionExpired
}) {
  const [form, setForm] = useState(blank)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setForm({
      providerId: appointment?.providerId ? String(appointment.providerId) : '',
      appointmentDate: appointment?.appointmentDate || moment().format('YYYY-MM-DD'),
      sTime: appointment?.sTime || '09:00',
      eTime: appointment?.eTime || '09:30'
    })
    setErrors({})
  }, [open, appointment])

  const providerOptions = useMemo(() => providers || [], [providers])

  const update = (key, value) => setForm(prev => ({ ...prev, [key]: value }))

  const [daySchedule, setDaySchedule] = useState(null)
  const [availableSlots, setAvailableSlots] = useState([])
  const [serverBlockedTimes, setServerBlockedTimes] = useState([])
  const [slotsLoading, setSlotsLoading] = useState(false)

  useEffect(() => {
    let alive = true
    const pid = Number(form.providerId)
    const dt = String(form.appointmentDate || '').slice(0, 10)
    if (!open || !Number.isFinite(pid) || pid <= 0 || !dt) {
      setDaySchedule(null)
      setAvailableSlots([])
      setServerBlockedTimes([])
      return () => { alive = false }
    }
    setDaySchedule(null)
    setAvailableSlots([])
    setServerBlockedTimes([])
    getCalendarTime({ providerId: pid, startDate: dt, endDate: dt })
      .then((res) => {
        if (!alive) return
        const days = Array.isArray(res?.days) ? res.days : (Array.isArray(res?.data?.days) ? res.data.days : [])
        setDaySchedule(days.find(day => day.date === dt) || null)
      })
      .catch(() => {
        if (alive) notify('Unable to verify provider hours. Please retry.', 'error')
      })
    setSlotsLoading(true)
    getAvailableSlots({
      providerId: pid,
      startDate: dt,
      endDate: dt,
      appointmentTypeId: appointment?.appointmentTypeId ? Number(appointment.appointmentTypeId) : null,
      appointmentId: appointment?.id ? Number(appointment.id) : null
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
        if (normalized.length > 0) {
          setForm((prev) => {
            const exact = normalized.some((slot) => slot.startTime === prev.sTime && slot.endTime === prev.eTime)
            if (exact) return prev
            const target = String(prev.sTime || '')
            const closest = normalized.find((slot) => slot.startTime >= target) || normalized[0]
            return { ...prev, sTime: closest.startTime, eTime: closest.endTime }
          })
        } else {
          setForm((prev) => ({ ...prev, sTime: '', eTime: '' }))
        }
      })
      .catch(() => {
        if (alive) {
          setAvailableSlots([])
          setForm(prev => ({ ...prev, sTime: '', eTime: '' }))
          notify('Unable to check availability. Select another date or retry.', 'error')
        }
      })
      .finally(() => { if (alive) setSlotsLoading(false) })
    return () => { alive = false }
  }, [open, form.providerId, form.appointmentDate, appointment?.id, appointment?.appointmentTypeId, notify])

  const scheduleConflictError = useMemo(() => {
    const dt = String(form.appointmentDate || '').slice(0, 10)
    const s = String(form.sTime || '').slice(0, 5)
    const e = String(form.eTime || '').slice(0, 5)
    if (dt && s) {
      const startMoment = moment(`${dt} ${s}`, 'YYYY-MM-DD HH:mm', true)
      if (startMoment.isValid() && startMoment.isBefore(moment())) {
        return 'Cannot move an appointment into the past. Please choose a future date and time.'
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
    if (hitBreak) return `Selected time overlaps provider break (${hitBreak.start} – ${hitBreak.end}).`
    const fitsWork = blocks.some((b) => b?.start && b?.end && s >= b.start && e <= b.end)
    if (!fitsWork) return 'Selected time is outside the provider’s working hours for this date.'
    return ''
  }, [daySchedule, form.appointmentDate, form.sTime, form.eTime])

  const slotAllowed = daySchedule?.date === form.appointmentDate && !slotsLoading && availableSlots.some(slot =>
    slot.startTime === form.sTime && slot.endTime === form.eTime
  ) && !serverBlockedTimes.some(block => form.sTime < block.endTime && block.startTime < form.eTime)

  const submit = async () => {
    if (busy || !slotAllowed) return
    const next = {}
    if (!form.providerId) next.providerId = 'Please select a provider.'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.appointmentDate)) next.appointmentDate = 'Please enter a valid date.'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.sTime)) next.sTime = 'Start time is required.'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.eTime)) next.eTime = 'End time is required.'
    if (!next.sTime && !next.eTime) {
      const s = moment(form.sTime, 'HH:mm', true)
      const e = moment(form.eTime, 'HH:mm', true)
      if (e.diff(s, 'minutes') < 15) next.eTime = 'End must be at least 15 minutes after start.'
    }
    if (!next.sTime && scheduleConflictError) next.sTime = scheduleConflictError
    setErrors(next)
    if (Object.keys(next).length) {
      notify(Object.values(next)[0], 'error')
      return
    }

    setBusy(true)
    try {
      await swapAppointment({
        id: appointment?.id,
        patientId: appointment?.patientId,
        expectedVersion: appointment?.expectedVersion || null,
        appointmentTypeId: appointment?.appointmentTypeId || null,
        ...form
      })
      notify('Appointment moved.', 'success')
      onSaved?.()
      onClose?.()
    } catch (error) {
      const text = safeClientMessage(error, error?.message || 'Unable to move the appointment.')
      notify(text || 'Unable to move the appointment.', errorTone(error?.status) || 'error')
      if (error?.status === 401) {
        onClose?.()
        onSessionExpired?.()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      show={!!open}
      onHide={() => !busy && onClose?.()}
      centered
      enforceFocus={false}
      dialogClassName='sched-dialog sched-dialog--sm'
      aria-labelledby='sched-swap-title'
    >
      <div className='sched-dialog__head sched-dialog__head--swap'>
        <div className='sched-dialog__head-icon'><Icon icon='swap' size={19} /></div>
        <div>
          <div className='sched-dialog__title' id='sched-swap-title'>Move Appointment</div>
          <div className='sched-dialog__sub'>Reassign provider or time slot</div>
        </div>
        <button type='button' className='sched-icon-btn sched-icon-btn--light' onClick={() => !busy && onClose?.()}>
          <Icon icon='x' size={19} />
        </button>
      </div>

      <Modal.Body className='sched-dialog__body'>
        <div className='sched-field'>
          <label className='sched-label' htmlFor='swap-provider'>Provider *</label>
          <ReactSelect
            inputId='swap-provider'
            aria-label='Provider'
            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
            styles={selectStyles}
            isDisabled={busy}
            options={providerOptions}
            value={providerOptions.find(p => String(p.value) === String(form.providerId)) || null}
            onChange={opt => update('providerId', opt?.value ? String(opt.value) : '')}
            placeholder='Select Provider'
            hasError={!!errors.providerId}
            getOptionValue={o => String(o?.value ?? '')}
            getOptionLabel={o => String(o?.label ?? '')}
          />
          {errors.providerId && <div className='sched-error'>{errors.providerId}</div>}
        </div>

        <div className='sched-form-grid sched-form-grid--3'>
          <div className='sched-field'>
            <label className='sched-label' htmlFor='swap-date'>Date *</label>
            <Form.Control
              disabled={busy}
              id='swap-date'
              type='date'
              size='sm'
              value={form.appointmentDate}
              min={moment().format('YYYY-MM-DD')}
              onChange={e => update('appointmentDate', e.target.value)}
              isInvalid={!!errors.appointmentDate}
            />
            {errors.appointmentDate && <div className='sched-error'>{errors.appointmentDate}</div>}
          </div>
          <div className='sched-field' style={{ gridColumn: 'span 2' }}>
            <span className='sched-label'>Selected Slot *</span>
            <div
              style={{
                minHeight: 34,
                padding: '6px 12px',
                borderRadius: 8,
                border: `1px solid ${errors.sTime || errors.eTime ? '#dc2626' : '#cbd5e1'}`,
                background: form.sTime && form.eTime ? '#f0fdf4' : '#f8fafc',
                color: form.sTime && form.eTime ? '#0f5132' : '#64748b',
                fontSize: 13,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center'
              }}
            >
              {form.sTime && form.eTime
                ? `${moment(form.sTime, 'HH:mm').format('h:mm A')} – ${moment(form.eTime, 'HH:mm').format('h:mm A')}`
                : 'Choose an available slot below'}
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

        {Number(form.providerId) > 0 && form.appointmentDate && (
          <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                Available Slots
              </span>
              {slotsLoading && <Spinner animation='border' size='sm' />}
            </div>
            {slotsLoading ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>Loading available slots...</div>
            ) : availableSlots.length === 0 ? (
              <div style={{ fontSize: 12, color: '#b45309', fontWeight: 500 }}>
                No available slots for this provider and date.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {availableSlots.map((slot) => {
                  const active = form.sTime === slot.startTime && form.eTime === slot.endTime
                  const label = `${moment(slot.startTime, 'HH:mm').format('h:mm A')} – ${moment(slot.endTime, 'HH:mm').format('h:mm A')}`
                  return (
                    <button
                      key={`${slot.startTime}-${slot.endTime}`}
                      type='button'
                      onClick={() => {
                        setForm((prev) => ({ ...prev, sTime: slot.startTime, eTime: slot.endTime }))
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
                        color: active ? '#ffffff' : '#1e293b'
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

      </Modal.Body>

      <Modal.Footer className='sched-dialog__foot'>
        <Button variant='light' size='sm' className='sched-btn' onClick={() => !busy && onClose?.()} disabled={busy}>
          Cancel
        </Button>
        <Button
          size='sm'
          className='sched-btn sched-btn--swap'
          onClick={submit}
          disabled={busy || !slotAllowed || !form.sTime || !form.eTime || !!scheduleConflictError}
        >
          {busy ? <Spinner size='sm' animation='border' /> : <Icon icon='check' size={16} />}
          <span>Move</span>
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
