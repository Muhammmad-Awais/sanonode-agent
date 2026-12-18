import { useMemo, useState } from 'react'

import { patientsApi } from '../patientsApi'
import { useAppointmentTypes, usePatientAppointmentActions, usePatientAppointments } from '../patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'

export default function PatientAppointmentsTab({ patientId, providers = [] }) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [date, setDate] = useState('')
  /* Round 55: koi default time / visit type nahi — user chunta hai. */
  const [time, setTime] = useState('')
  const [providerId, setProviderId] = useState('')
  const [visitType, setVisitType] = useState('')
  const [recurring, setRecurring] = useState(false)
  const [waitlist, setWaitlist] = useState(false)
  const [appointmentTypeId, setAppointmentTypeId] = useState('')
  const [reason, setReason] = useState('')
  /* Round 55: recurring series ke liye frequency / sessions caller se. */
  const [frequency, setFrequency] = useState('')
  const [sessions, setSessions] = useState('')
  const [priority, setPriority] = useState('')
  const [busy, setBusy] = useState('')

  /* Server data — GET /Patient/{id}/appointments + GET /Scheduler/appointment-types */
  const list = usePatientAppointments(patientId, { status: statusFilter })
  const types = useAppointmentTypes(Boolean(Number(patientId) > 0))
  const actions = usePatientAppointmentActions(patientId)

  const versionOf = row => String(row?.version ?? row?.expectedVersion ?? '')

  const appointments = useMemo(() => (list.appointments || []).map(row => ({
    id: row.id ?? row.appointmentId,
    patientId,
    version: versionOf(row),
    date: (row.date || row.appointmentDate || '').slice(0, 10),
    time: (row.startTime || row.time || '').slice(0, 5),
    providerName: row.providerName || row.provider || providers.find(p => String(p.id) === String(row.providerId))?.name || '',
    visitType: row.visitType || '',
    status: row.status || '',
    reminderStatus: row.reminderStatus || '',
    copayCollected: Boolean(row.copayCollected || row.copayStatus === 'collected'),
    recurring: Boolean(row.recurring || row.isRecurring),
    waitlist: Boolean(row.waitlist || row.waitlistId),
    reason: row.reason || ''
  })), [list.appointments, patientId, providers])

  /* Handoff: booking date is a date, not a timestamp — send `yyyy-MM-dd` only
     (a timezone-shifted ISO string can book the wrong day). */
  const dateOnly = value => {
    if (!value) return ''
    const text = String(value)
    const dateOnlyMatch = text.match(/^\d{4}-\d{2}-\d{2}/)
    if (dateOnlyMatch) return dateOnlyMatch[0]
    const parsed = new Date(text)
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10)
  }

  const endTimeOf = start => {
    if (!start || !start.includes(':')) return ''
    const [h, m] = start.split(':').map(Number)
    const total = (h * 60 + m + 30) % (24 * 60)
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }

  const handleBook = async e => {
    e.preventDefault()
    if (!date) {
      notifyPatient.warning('Please select a date.')
      return
    }
    if (!(Number(patientId) > 0)) {
      notifyPatient.warning('Save the patient first, then book the appointment.')
      return
    }
    setBusy('book')
    try {
      /* Recurring series aur waitlist ke apne Scheduler endpoints hain (swagger). */
      if (recurring) {
        await patientsApi.createRecurringAppointments({
          patientId,
          providerId: providerId || null,
          appointmentTypeId,
          startDate: dateOnly(date),
          startTime: time,
          endTime: endTimeOf(time),
          /* Round 55: frequency / sessions caller ke — 'weekly' aur 4 invent nahi hote. */
          frequency,
          sessions,
          visitType,
          reason,
          idempotencyKey: patientsApi.newIdempotencyKey()
        })
      } else if (waitlist) {
        await patientsApi.addToWaitlist({
          patientId,
          providerId,
          /* Round 55: priority form se; 'normal' default invent nahi hota. */
          priority,
          preferredWindow: `${date} ${time}`.trim(),
          note: reason,
          idempotencyKey: patientsApi.newIdempotencyKey()
        })
      } else {
        await actions.book.mutateAsync({
          appointmentId: null,
          expectedVersion: '',
          idempotencyKey: patientsApi.newIdempotencyKey(),
          providerId: providerId || null,
          date: dateOnly(date),
          startTime: time,
          endTime: endTimeOf(time),
          visitType,
          reason,
          appointmentTypeId: appointmentTypeId || null,
          waitlistId: null,
          waitlistExpectedVersion: ''
        })
      }
      notifyPatient.success(recurring ? 'Recurring series created.' : waitlist ? 'Patient added to the waitlist.' : 'Appointment booked.')
      setDate('')
      setReason('')
      setRecurring(false)
      setWaitlist(false)
      list.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'appointment booking' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  const updateStatus = async (id, status, cancelReason = '') => {
    const row = appointments.find(a => a.id === id)
    setBusy(`${status}-${id}`)
    try {
      /* Round 55: khaali version / reason payload mein nahi. */
      const payload = { ...(row?.version ? { expectedVersion: row.version } : {}), idempotencyKey: patientsApi.newIdempotencyKey(), ...(cancelReason ? { reason: cancelReason } : {}) }
      if (status === 'cancelled') await actions.cancel.mutateAsync({ appointmentId: id, payload })
      else await actions.noShow.mutateAsync({ appointmentId: id, payload })
      notifyPatient.success(status === 'cancelled' ? 'Appointment cancelled.' : 'Marked as no-show.')
      list.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'appointment status' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  const toggleCopay = async id => {
    const row = appointments.find(a => a.id === id)
    if (row?.copayCollected) {
      notifyPatient.info('Copay has already been collected.')
      return
    }
    setBusy(`copay-${id}`)
    try {
      await actions.copay.mutateAsync({
        appointmentId: id,
        payload: { ...(row?.version ? { expectedVersion: row.version } : {}), idempotencyKey: patientsApi.newIdempotencyKey(), collected: true }
      })
      notifyPatient.success('Copay collected.')
      list.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'copay' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Reschedule = cancel + naya appointment (swagger mein single reschedule endpoint nahi) */
  const reschedule = async appt => {
    const nextDate = window.prompt('Enter new date & time (YYYY-MM-DD HH:MM):', `${appt.date} ${appt.time}`)
    if (!nextDate) return
    const [d, t] = nextDate.trim().split(/\s+/)
    if (!d) return
    setBusy(`resched-${appt.id}`)
    try {
      await actions.cancel.mutateAsync({
        appointmentId: appt.id,
        payload: { ...(appt.version ? { expectedVersion: appt.version } : {}), idempotencyKey: patientsApi.newIdempotencyKey() }
      })
      await actions.book.mutateAsync({
        appointmentId: null,
        idempotencyKey: patientsApi.newIdempotencyKey(),
        ...(providerId ? { providerId } : {}),
        date: d,
        startTime: t || appt.time,
        endTime: endTimeOf(t || appt.time),
        ...(appt.visitType ? { visitType: appt.visitType } : {}),
        ...(appointmentTypeId ? { appointmentTypeId } : {})
      })
      notifyPatient.success('Appointment rescheduled (cancel + new booking).')
      list.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'reschedule' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  const visible = appointments

  return (
    <div className="d-flex flex-column gap-3">
      <form onSubmit={handleBook} className="border rounded-3 p-3 bg-light-subtle">
        <div className="fw-semibold small mb-2">Book Appointment</div>
        <div className="row g-2 mb-2">
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Date</label>
            <input type="date" className="form-control form-control-sm" value={date} onChange={e => setDate(e.target.value)} required />
          </div>
          <div className="col-md-2">
            <label className="form-label small fw-medium mb-1">Time</label>
            <input type="time" className="form-control form-control-sm" value={time} onChange={e => setTime(e.target.value)} />
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-medium mb-1">Provider</label>
            <select className="form-select form-select-sm" value={providerId} onChange={e => setProviderId(e.target.value)}>
              <option value="">Select provider...</option>
              {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Visit Type</label>
            <select className="form-select form-select-sm" value={visitType} onChange={e => setVisitType(e.target.value)}>
              {/* Round 55: pehle "New Patient" pre-selected tha — ab khaali (koi fallback nahi). */}
              <option value="">Select visit type...</option>
              <option value="New Patient">New Patient</option>
              <option value="Follow-up">Follow-up</option>
              <option value="Telehealth">Telehealth</option>
              <option value="Annual Wellness">Annual Wellness</option>
            </select>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-1">
          <div className="d-flex flex-wrap gap-3">
            <label className="sn-check" style={{ cursor: 'pointer', margin: 0 }}>
              <input type="checkbox" checked={recurring} onChange={e => setRecurring(e.target.checked)} />
              <span>Recurring Series</span>
            </label>
            <label className="sn-check" style={{ cursor: 'pointer', margin: 0 }}>
              <input type="checkbox" checked={waitlist} onChange={e => setWaitlist(e.target.checked)} />
              <span>Enroll in Waitlist</span>
            </label>
            {/* Round 55: recurring / waitlist ki apni values user se — pehle
                'weekly' / 4 / 'normal' code se invent ho rahi thin. */}
            {recurring ? (
              <>
                <label className="small d-inline-flex align-items-center gap-1">
                  Frequency
                  <input type="text" className="form-control form-control-sm" style={{ width: 110 }} value={frequency} onChange={e => setFrequency(e.target.value)} placeholder="weekly" />
                </label>
                <label className="small d-inline-flex align-items-center gap-1">
                  Sessions
                  <input type="number" min="1" className="form-control form-control-sm" style={{ width: 90 }} value={sessions} onChange={e => setSessions(e.target.value)} placeholder="4" />
                </label>
              </>
            ) : null}
            {waitlist ? (
              <label className="small d-inline-flex align-items-center gap-1">
                Priority
                <input type="text" className="form-control form-control-sm" style={{ width: 120 }} value={priority} onChange={e => setPriority(e.target.value)} placeholder="routine / urgent" />
              </label>
            ) : null}
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!date || busy === 'book'}>
            {busy === 'book' ? 'Booking…' : '+ Book Appointment'}
          </button>
        </div>
      </form>

      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
        <div className="d-flex align-items-center gap-2">
          <strong className="small">Appointments ({visible.length})</strong>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => list.refetch()} disabled={list.isFetching}>
            {list.isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="btn-group btn-group-sm">
          {['all', 'upcoming', 'past', 'cancelled', 'no_show'].map(st => (
            <button
              key={st}
              type="button"
              className={`btn ${statusFilter === st ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'no_show' ? 'No-Show' : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {list.isLoading ? (
        <div className="text-center text-muted small py-4 border rounded-3">Loading appointments…</div>
      ) : list.error ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          {describeApiOutcome(list.error, { action: 'appointments' }).text}
        </div>
      ) : visible.length === 0 ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          No appointments found for this filter.
        </div>
      ) : (
        <div className="d-flex flex-column gap-2">
          {visible.map(appt => (
            <div key={appt.id} className="border rounded-3 p-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
              <div>
                <div className="fw-medium small">
                  {appt.date} at {appt.time} · {appt.visitType} ({appt.providerName})
                </div>
                <div className="d-flex flex-wrap gap-1 mt-1">
                  <span className={`badge ${appt.status === 'upcoming' ? 'text-bg-primary' : appt.status === 'cancelled' ? 'text-bg-secondary' : appt.status === 'no_show' ? 'text-bg-danger' : 'text-bg-success'}`}>
                    {appt.status}
                  </span>
                  <span className="badge text-bg-light border">Reminder: {appt.reminderStatus}</span>
                  <span className={`badge ${appt.copayCollected ? 'text-bg-success' : 'text-bg-warning'}`}>
                    Copay: {appt.copayCollected ? 'Collected' : 'Pending'}
                  </span>
                  {appt.recurring && <span className="badge text-bg-info">Recurring</span>}
                  {appt.waitlist && <span className="badge text-bg-light border">Waitlist</span>}
                  {appt.reason && <span className="text-muted small ms-1">Reason: {appt.reason}</span>}
                </div>
              </div>

              <div className="d-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={() => reschedule(appt)}
                  disabled={busy === `resched-${appt.id}`}
                >
                  {busy === `resched-${appt.id}` ? '…' : 'Reschedule'}
                </button>
                <button type="button" className="btn btn-sm btn-outline-success" onClick={() => toggleCopay(appt.id)} disabled={busy === `copay-${appt.id}`}>
                  {appt.copayCollected ? 'Copay Paid' : busy === `copay-${appt.id}` ? '…' : 'Collect Copay'}
                </button>
                {appt.status === 'upcoming' && (
                  <>
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => updateStatus(appt.id, 'cancelled', 'Patient requested')} disabled={busy === `cancelled-${appt.id}`}>
                      {busy === `cancelled-${appt.id}` ? '…' : 'Cancel'}
                    </button>
                    <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => updateStatus(appt.id, 'no_show', 'Did not arrive')} disabled={busy === `no_show-${appt.id}`}>
                      {busy === `no_show-${appt.id}` ? '…' : 'No-Show'}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
