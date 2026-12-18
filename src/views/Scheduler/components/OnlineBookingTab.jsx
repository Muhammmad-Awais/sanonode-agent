import { useEffect, useState } from 'react'
import { schedulerApi } from '../schedulerApi'
import { useAsyncList, normalizeType, hydrateOnlineBooking } from './tabData'

export default function OnlineBookingTab({ onNotify, onError, canEdit = true, selectedProviderId = null }) {
  const { rows: types } = useAsyncList(schedulerApi.getAppointmentTypes, normalizeType)
  const [leadTimeHours, setLeadTimeHours] = useState(0)
  const [cancelWindowHours, setCancelWindowHours] = useState(0)
  const [intakeGating, setIntakeGating] = useState(false)
  const [cancellationFee, setCancellationFee] = useState(0)
  const [bookableIds, setBookableIds] = useState([])
  const [slotDuration, setSlotDuration] = useState(30)
  const [openDays, setOpenDays] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    /* Backend par rules endpoint nahi hai — form read-only sources se hydrate hota hai
       (appointment types + weekly template), taake user ko khaali form na mile. */
    hydrateOnlineBooking(selectedProviderId, onError).then(seed => {
      if (!alive || !seed) return
      setBookableIds(prev => (prev.length ? prev : seed.bookableIds))
      setSlotDuration(seed.slotDuration)
      setOpenDays(seed.openDays)
    })
    schedulerApi.getOnlineBookingRules().then(raw => {
      if (!alive || !raw || typeof raw !== 'object') return
      const d = raw.data && typeof raw.data === 'object' ? raw.data : raw
      if (Number.isFinite(Number(d.leadTimeHours))) setLeadTimeHours(Number(d.leadTimeHours))
      if (Number.isFinite(Number(d.cancelWindowHours))) setCancelWindowHours(Number(d.cancelWindowHours))
      if (Number.isFinite(Number(d.cancellationFee))) setCancellationFee(Number(d.cancellationFee))
      if (typeof d.intakeGating === 'boolean') setIntakeGating(d.intakeGating)
      if (Array.isArray(d.bookableTypeIds)) setBookableIds(d.bookableTypeIds.map(String).slice(0, 200))
    }).catch(error => {
      if (alive) onError?.(error)
    })
    return () => {
      alive = false
    }
  }, [selectedProviderId])

  const toggleType = id =>
    setBookableIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))

  const handleSave = async e => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await schedulerApi.saveOnlineBookingRules({
        leadTimeHours: Number(leadTimeHours) || 0,
        cancelWindowHours: Number(cancelWindowHours) || 0,
        cancellationFee: Number(cancellationFee) || 0,
        intakeGating,
        bookableTypeIds: bookableIds
      })
      onNotify?.('Online booking rules saved')
    } catch (error) {
      onError?.(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sched-tab-panel">
      <div className="sched-card">
        <div className="sched-card__head">
          <h5>Online Booking & No-Show Policy Rules</h5>
        </div>
        <form onSubmit={handleSave} className="d-flex flex-column gap-3">
          <div className="sched-form-grid">
            <label>
              <span>Minimum Lead Time (hours)</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={leadTimeHours}
                onChange={e => setLeadTimeHours(e.target.value)}
              />
            </label>
            <label>
              <span>Cancellation Window (hours)</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={cancelWindowHours}
                onChange={e => setCancelWindowHours(e.target.value)}
              />
            </label>
            <label>
              <span>Late Cancel / No-Show Fee ($)</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={cancellationFee}
                onChange={e => setCancellationFee(e.target.value)}
              />
            </label>
          </div>

          <label className="form-check form-switch d-flex align-items-center gap-2">
            <input
              type="checkbox"
              className="form-check-input"
              checked={intakeGating}
              onChange={e => setIntakeGating(e.target.checked)}
            />
            <span className="small">Require New-Patient Intake Form before confirming online booking</span>
          </label>

          <div>
            <div className="small fw-semibold mb-2">Bookable Appointment Types Online</div>
            <div className="d-flex flex-wrap gap-3">
              {types.map(t => (
                <label key={t.id} className="form-check d-flex align-items-center gap-2">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    checked={bookableIds.includes(t.id)}
                    onChange={() => toggleType(t.id)}
                  />
                  <span className="small">{t.name}</span>
                </label>
              ))}
              {!types.length && (
                <span className="small text-muted">No appointment types yet. Add them in the Appointment Types tab.</span>
              )}
            </div>
          </div>

          {canEdit && (
            <div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? 'Saving…' : 'Save Booking Rules'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
