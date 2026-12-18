import { useState } from 'react'

export default function RecurringGroupTab({ onNotify, onError, canAdd = true }) {
  // Note: Backend does not support GET /Scheduler/recurring listing.
  // Series list removed per contract review — showing create-only UI.
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('Therapy Series')
  const [frequency, setFrequency] = useState('Weekly')
  const [sessions, setSessions] = useState(6)
  const [capacity, setCapacity] = useState(1)
  const [busy, setBusy] = useState(false)

  const handleCreate = async e => {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      await schedulerApi.createRecurringSeries({
        title: title.trim(),
        kind,
        frequency,
        sessions: Number(sessions) || 1,
        capacity: Number(capacity) || 1
      })
      setTitle('')
      onNotify?.('Recurring / Group schedule created')
      await reload()
    } catch (error) {
      onError?.(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sched-tab-panel">
      {canAdd && (
        <div className="sched-card">
          <div className="sched-card__head">
            <h5>Create Recurring Series or Group Session</h5>
          </div>
          <form className="sched-form-grid" onSubmit={handleCreate}>
            <label>
              <span>Series / Class Title</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. CBT Group Therapy"
                value={title}
                onChange={e => setTitle(e.target.value)}
                required
              />
            </label>
            <label>
              <span>Type</span>
              <select className="form-select form-select-sm" value={kind} onChange={e => setKind(e.target.value)}>
                <option>Therapy Series</option>
                <option>Group Session</option>
              </select>
            </label>
            <label>
              <span>Recurrence</span>
              <select
                className="form-select form-select-sm"
                value={frequency}
                onChange={e => setFrequency(e.target.value)}
              >
                <option>Weekly</option>
                <option>Bi-Weekly</option>
                <option>Monthly</option>
              </select>
            </label>
            <label>
              <span>Total Sessions</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={sessions}
                onChange={e => setSessions(e.target.value)}
              />
            </label>
            <label>
              <span>Class Capacity</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={capacity}
                onChange={e => setCapacity(e.target.value)}
              />
            </label>
            <div className="d-flex align-items-end">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? 'Creating…' : 'Create Series'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="sched-card">
        <div className="sched-card__head">
          <h5>Active Series & Group Classes ({items.length})</h5>
        </div>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Recurrence</th>
                <th>Sessions</th>
                <th>Capacity</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id}>
                  <td><strong>{item.title}</strong></td>
                  <td>{item.kind && <span className="badge bg-light text-dark">{item.kind}</span>}</td>
                  <td>{item.frequency || '—'}</td>
                  <td>{item.sessions}</td>
                  <td>
                    <span className="badge bg-primary-subtle text-dark">
                      {item.enrolled} / {item.capacity} seats
                    </span>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={5} className="text-center text-muted small py-3">
                    {loading ? 'Loading…' : 'No recurring series or group classes yet.'}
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
