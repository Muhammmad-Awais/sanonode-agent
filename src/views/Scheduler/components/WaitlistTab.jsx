import { useEffect, useMemo, useState } from 'react'
import ReactSelect from 'react-select'
import { schedulerApi } from '../schedulerApi'
import { selectStyles } from '../constants'
import { useAsyncList, normalizeWaitlist } from './tabData'

export default function WaitlistTab({ providers = [], selectedProviderId, onNotify, onError, onChanged, canAdd = true, canEdit = true }) {
  const { rows: entries, loading, reload } = useAsyncList(schedulerApi.getWaitlist, normalizeWaitlist)
  const [autoOfferSms, setAutoOfferSms] = useState(false)
  const [priorityRule, setPriorityRule] = useState('Clinical Urgency + Wait Time')
  const validProviders = useMemo(
    () => (Array.isArray(providers) ? providers : []).filter((p) => Number(p?.value ?? p?.id ?? 0) > 0),
    [providers]
  )
  const [providerId, setProviderId] = useState(() => (selectedProviderId && Number(selectedProviderId) > 0 ? String(selectedProviderId) : ''))
  const [patients, setPatients] = useState([])
  const [patientsLoading, setPatientsLoading] = useState(false)
  const [selectedPatient, setSelectedPatient] = useState(null)
  const [phone, setPhone] = useState('')
  const [priority, setPriority] = useState('Normal')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!providerId && validProviders.length > 0) {
      const def = selectedProviderId && validProviders.some((p) => String(p.value ?? p.id) === String(selectedProviderId))
        ? String(selectedProviderId)
        : String(validProviders[0].value ?? validProviders[0].id)
      setProviderId(def)
    }
  }, [validProviders, selectedProviderId, providerId])

  useEffect(() => {
    if (!providerId) {
      setPatients([])
      return
    }
    let alive = true
    setPatientsLoading(true)
    schedulerApi.listPatients({ providerId })
      .then((list) => {
        if (!alive) return
        /* listPatients already normalizes rows to { value, label, ageText,
           genderCode, dobText, phone } (schedulerHelpers.normalizePatient).
           Map from THAT shape — reading p.id/p.name here yielded
           "Patient #undefined" for every row. */
        const mapped = (Array.isArray(list) ? list : []).map((p) => ({
          value: String(p.value ?? p.id ?? ''),
          label: p.label || p.name || '',
          id: p.value ?? p.id ?? '',
          name: p.label || p.name || '',
          dob: p.dobText || p.dob || '',
          ageLabel: p.ageText || p.ageLabel || '',
          gender: p.genderCode || p.gender || '',
          phone: p.phone || ''
        }))
        setPatients(mapped)
      })
      .catch(() => { if (alive) setPatients([]) })
      .finally(() => { if (alive) setPatientsLoading(false) })
    return () => { alive = false }
  }, [providerId])

  const refresh = async () => {
    await reload()
    onChanged?.()
  }

  const run = async (fn, okMessage, failMessage) => {
    try {
      await fn()
      onNotify?.(okMessage)
      await refresh()
    } catch (error) {
      onError?.(error)
    }
  }

  const handleAdd = async e => {
    e.preventDefault()
    if (!selectedPatient?.value || busy) return
    setBusy(true)
    await run(
      () =>
        schedulerApi.addWaitlistEntry({
          patientId: Number(selectedPatient.value) || selectedPatient.value,
          /* addWaitlistEntry requires providerId and throws without it —
             the provider chosen in this form has to go in the payload. */
          providerId: Number(providerId) || providerId,
          patientName: selectedPatient.name,
          phone: phone.trim(),
          priority,
          priorityRule
        }),
      'Patient added to waitlist',
      'Unable to add to the waitlist.'
    )
    setSelectedPatient(null)
    setPhone('')
    setBusy(false)
  }

  return (
    <div className="sched-tab-panel">
      <div className="sched-card">
        <div className="sched-card__head d-flex justify-content-between align-items-center">
          <h5>Waitlist & Auto-Offer Rules</h5>
          <div className="d-flex align-items-center gap-3 flex-wrap">
            <select
              className="form-select form-select-sm"
              style={{ width: 220 }}
              value={priorityRule}
              onChange={e => {
                const nextRule = e.target.value
                setPriorityRule(nextRule)
                schedulerApi.saveWaitlistRules({ rankingRule: nextRule, autoOfferSms }).catch(() => {})
              }}
            >
              <option>Clinical Urgency + Wait Time</option>
              <option>First-Come First-Served</option>
              <option>High No-Show Risk Backfill</option>
            </select>
            <label className="form-check form-switch mb-0 d-flex align-items-center gap-2" style={{ whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                className="form-check-input"
                checked={autoOfferSms}
                onChange={e => {
                  const nextSms = e.target.checked
                  setAutoOfferSms(nextSms)
                  schedulerApi.saveWaitlistRules({ rankingRule: priorityRule, autoOfferSms: nextSms }).catch(() => {})
                }}
              />
              <span className="small fw-medium">Auto-offer cancelled slots by SMS</span>
            </label>
          </div>
        </div>
        {canAdd && (
          <form
            onSubmit={handleAdd}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(170px, 1fr) minmax(250px, 1.8fr) minmax(150px, 1fr) minmax(115px, 0.7fr) auto',
              gap: 12,
              alignItems: 'end',
              paddingTop: 12,
              borderTop: '1px solid #f1f5f9'
            }}
          >
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4 }}>
                Provider
              </label>
              <select
                className="form-select form-select-sm"
                style={{ height: 38 }}
                aria-label="Select Provider"
                value={providerId}
                onChange={(e) => {
                  setProviderId(e.target.value)
                  setSelectedPatient(null)
                }}
              >
                <option value="">Select Provider</option>
                {validProviders.map((p) => {
                  const val = String(p.value ?? p.id)
                  return <option key={val} value={val}>{p.label || p.name || `Provider #${val}`}</option>
                })}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4 }}>
                Patient *
              </label>
              <ReactSelect
                aria-label="Select Patient"
                isClearable
                isSearchable
                openMenuOnFocus
                openMenuOnClick
                isLoading={patientsLoading}
                options={patients}
                value={selectedPatient}
                placeholder="Search patient by name, ID, DOB, phone…"
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                styles={{ ...selectStyles, menuPortal: (b) => ({ ...b, zIndex: 3000 }) }}
                onChange={(opt) => {
                  setSelectedPatient(opt || null)
                  if (opt?.phone) setPhone(opt.phone)
                  else if (!opt) setPhone('')
                }}
                filterOption={(option, input) => {
                  if (!input) return true
                  const q = String(input).trim().toLowerCase()
                  const d = option?.data || {}
                  return [d.name, d.id, d.dob, d.phone, d.gender].some((v) => String(v || '').toLowerCase().includes(q))
                }}
                formatOptionLabel={(opt, { context }) => {
                  if (context === 'value') return opt.name || opt.label
                  const right = [opt.ageLabel, opt.gender].filter(Boolean).join(', ')
                  const meta = [opt.dob, opt.id ? `ID: ${opt.id}` : '', opt.phone].filter(Boolean).join(' · ')
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.25 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 600, fontSize: 13 }}>{opt.name}</span>
                        {right && <span style={{ fontSize: 11, color: '#64748b', whiteSpace: 'nowrap' }}>{right}</span>}
                      </div>
                      {meta && <div style={{ fontSize: 11, color: '#64748b' }}>{meta}</div>}
                    </div>
                  )
                }}
                noOptionsMessage={({ inputValue }) =>
                  patientsLoading ? 'Loading patients…' : inputValue ? `No patient matches "${inputValue}"` : 'No patients found'
                }
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4 }}>
                SMS Phone
              </label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={{ height: 38 }}
                placeholder="e.g. (555) 123-4567"
                value={phone}
                onChange={e => setPhone(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4 }}>
                Priority
              </label>
              <select
                className="form-select form-select-sm"
                style={{ height: 38 }}
                value={priority}
                onChange={e => setPriority(e.target.value)}
              >
                <option>High</option>
                <option>Normal</option>
                <option>Low</option>
              </select>
            </div>
            <button
              type="submit"
              className="btn btn-sm"
              disabled={busy || !selectedPatient}
              style={{
                height: 38,
                padding: '0 16px',
                background: '#c84b1a',
                borderColor: '#c84b1a',
                color: '#fff',
                fontWeight: 600,
                borderRadius: 8,
                whiteSpace: 'nowrap',
                opacity: busy || !selectedPatient ? 0.55 : 1
              }}
            >
              + Add to Waitlist
            </button>
          </form>
        )}
      </div>

      <div className="sched-card">
        <div className="sched-card__head">
          <h5>Active Waitlist ({entries.length})</h5>
        </div>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Phone</th>
                <th>Priority</th>
                <th>Preferred Window</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(e => (
                <tr key={e.id}>
                  <td><strong>{e.patient}</strong></td>
                  <td>{e.phone || '—'}</td>
                  <td>
                    <span className={`badge ${e.priority === 'High' ? 'bg-danger' : 'bg-secondary'}`}>
                      {e.priority}
                    </span>
                  </td>
                  <td>{e.preferredWindow || '—'}</td>
                  <td><span className="badge bg-info text-dark">{e.status}</span></td>
                  <td className="d-flex gap-2">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          onClick={() =>
                            run(
                              () => schedulerApi.offerWaitlistSlot(e, { channel: 'sms' }),
                              'Waitlist entry updated (offer recorded).',
                              'Unable to offer the slot.'
                            )
                          }
                        >
                          Offer Slot (SMS)
                        </button>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() =>
                            run(
                              () => schedulerApi.acceptWaitlistSlot(e),
                              'Waitlist entry updated (accept recorded).',
                              'Unable to accept the slot.'
                            )
                          }
                        >
                          One-Tap Accept
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!entries.length && (
                <tr>
                  <td colSpan={6} className="text-center text-muted small py-3">
                    {loading ? 'Loading…' : 'The waitlist is empty.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
