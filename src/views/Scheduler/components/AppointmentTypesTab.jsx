import { useState } from 'react'
import { schedulerApi } from '../schedulerApi'
import { useAsyncList, normalizeType, toList } from './tabData'

const blankDraft = () => ({
  name: '',
  duration: 30,
  bufferBefore: 0,
  bufferAfter: 5,
  visitMode: 'In-Person',
  patientType: 'Established',
  defaultCpt: '',
  resources: '',
  requiredForms: '',
  prepInstructions: '',
  color: '#2563eb'
})

export default function AppointmentTypesTab({ onNotify, onError, canAdd = true, canDelete = true }) {
  const { rows: types, loading, reload } = useAsyncList(schedulerApi.getAppointmentTypes, normalizeType)
  const [draft, setDraft] = useState(blankDraft)
  const [busy, setBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [expandedIds, setExpandedIds] = useState({})
  const toggleExpand = (id) => setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))

  const handleAdd = async e => {
    e.preventDefault()
    if (!draft.name.trim() || busy) return
    setBusy(true)
    try {
      await schedulerApi.saveAppointmentType({
        ...draft,
        name: draft.name.trim(),
        duration: Number(draft.duration) || 30,
        bufferBefore: Number(draft.bufferBefore) || 0,
        bufferAfter: Number(draft.bufferAfter) || 0,
        resources: toList(draft.resources),
        requiredForms: toList(draft.requiredForms)
      })
      setDraft(blankDraft())
      onNotify?.('Appointment type added')
      await reload()
    } catch (error) {
      onError?.(error)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id, version = '') => {
    try {
      await schedulerApi.deleteAppointmentType(id, version)
      onNotify?.('Appointment type removed')
      await reload()
    } catch (error) {
      onError?.(error)
    }
  }

  return (
    <div className="sched-tab-panel">
      {canAdd && (
        <div className="sched-card">
          <div
            className="sched-card__head"
            role="button"
            tabIndex={0}
            aria-expanded={addOpen}
            onClick={() => setAddOpen((v) => !v)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAddOpen((v) => !v) } }}
            style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: addOpen ? undefined : 0 }}
          >
            <h5 style={{ margin: 0 }}>+ Add Appointment Type</h5>
            <span style={{ color: '#64748b', fontSize: 14 }}>{addOpen ? '▾' : '▸'}</span>
          </div>
          {addOpen && (
          <form className="sched-form-grid" onSubmit={handleAdd}>
            <label>
              <span>Type Name</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. Annual Physical"
                value={draft.name}
                onChange={e => setDraft({ ...draft, name: e.target.value })}
                required
              />
            </label>
            <label>
              <span>Duration (min)</span>
              <input
                type="number"
                className="form-control form-control-sm"
                value={draft.duration}
                onChange={e => setDraft({ ...draft, duration: e.target.value })}
              />
            </label>
            <label>
              <span>Buffer Before / After (min)</span>
              <div className="d-flex gap-2">
                <input
                  type="number"
                  className="form-control form-control-sm"
                  value={draft.bufferBefore}
                  onChange={e => setDraft({ ...draft, bufferBefore: e.target.value })}
                  placeholder="Before"
                />
                <input
                  type="number"
                  className="form-control form-control-sm"
                  value={draft.bufferAfter}
                  onChange={e => setDraft({ ...draft, bufferAfter: e.target.value })}
                  placeholder="After"
                />
              </div>
            </label>
            <label>
              <span>Visit Mode</span>
              <select
                className="form-select form-select-sm"
                value={draft.visitMode}
                onChange={e => setDraft({ ...draft, visitMode: e.target.value })}
              >
                <option>In-Person</option>
                <option>Telehealth</option>
              </select>
            </label>
            <label>
              <span>Patient Type</span>
              <select
                className="form-select form-select-sm"
                value={draft.patientType}
                onChange={e => setDraft({ ...draft, patientType: e.target.value })}
              >
                <option>New</option>
                <option>Established</option>
                <option>Both</option>
              </select>
            </label>
            <label>
              <span>Default CPT</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. 99214"
                value={draft.defaultCpt}
                onChange={e => setDraft({ ...draft, defaultCpt: e.target.value })}
              />
            </label>
            <label>
              <span>Required Resources (comma-separated)</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Exam Room, EKG"
                value={draft.resources}
                onChange={e => setDraft({ ...draft, resources: e.target.value })}
              />
            </label>
            <label>
              <span>Required Forms (comma-separated)</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Intake, Consent"
                value={draft.requiredForms}
                onChange={e => setDraft({ ...draft, requiredForms: e.target.value })}
              />
            </label>
            <label className="sched-col-span-2">
              <span>Prep Instructions</span>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Fasting 8 hours prior, bring ID..."
                value={draft.prepInstructions}
                onChange={e => setDraft({ ...draft, prepInstructions: e.target.value })}
              />
            </label>
            <div className="d-flex align-items-end">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? 'Saving…' : 'Add Type'}
              </button>
            </div>
          </form>
          )}
        </div>
      )}

      <div className="sched-card">
        <div className="sched-card__head">
          <h5>Configured Appointment Types ({types.length})</h5>
        </div>
        {!types.length ? (
          <div className="text-center text-muted small py-3">
            {loading ? 'Loading…' : 'No appointment types configured yet.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {types.map(t => {
              const isExpanded = Boolean(expandedIds[t.id])
              return (
                <div
                  key={t.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 10,
                    background: '#fcfcfd',
                    overflow: 'hidden'
                  }}
                >
                  {/* Accordion Header (always visible) */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpand(t.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(t.id) } }}
                    style={{
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      cursor: 'pointer',
                      userSelect: 'none'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: t.color || '#6366f1',
                          flexShrink: 0
                        }}
                      />
                      <strong style={{ fontSize: 14, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {t.name}
                      </strong>
                      <span className="badge bg-light text-dark border" style={{ fontSize: 11, fontWeight: 600 }}>
                        {t.duration}m
                      </span>
                    </div>
                    <span style={{ color: '#64748b', fontSize: 13, flexShrink: 0 }}>
                      {isExpanded ? '▾' : '▸'}
                    </span>
                  </div>

                  {/* Accordion Body (shown when expanded) */}
                  {isExpanded && (
                    <div
                      style={{
                        padding: '10px 14px 12px',
                        borderTop: '1px solid #f1f5f9',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 12 }}>
                        {t.visitMode && (
                          <span className="badge bg-light text-dark border" style={{ fontWeight: 500 }}>
                            {String(t.visitMode).replace(/_/g, ' ')}
                          </span>
                        )}
                        {t.patientType && (
                          <span className="badge bg-secondary-subtle text-dark" style={{ fontWeight: 500 }}>
                            {t.patientType}
                          </span>
                        )}
                        <span style={{ color: '#64748b' }}>
                          Buffers: {t.bufferBefore}m / {t.bufferAfter}m
                        </span>
                        {t.defaultCpt && (
                          <span style={{ color: '#0f766e', fontWeight: 600 }}>
                            CPT: <code>{t.defaultCpt}</code>
                          </span>
                        )}
                      </div>

                      {(t.resources.length > 0 || t.requiredForms.length > 0 || t.prepInstructions) && (
                        <div style={{ fontSize: 12, color: '#475569', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          {t.resources.length > 0 && (
                            <div><strong style={{ color: '#334155' }}>Resources:</strong> {t.resources.join(', ')}</div>
                          )}
                          {t.requiredForms.length > 0 && (
                            <div><strong style={{ color: '#334155' }}>Forms:</strong> {t.requiredForms.join(', ')}</div>
                          )}
                          {t.prepInstructions && (
                            <div><strong style={{ color: '#334155' }}>Prep:</strong> {t.prepInstructions}</div>
                          )}
                        </div>
                      )}

                      {canDelete && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            style={{ padding: '2px 10px', fontSize: 12 }}
                            onClick={(e) => { e.stopPropagation(); handleDelete(t.id, t.version) }}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
