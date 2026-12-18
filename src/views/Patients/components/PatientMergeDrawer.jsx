/**
 * PatientMergeDrawer.jsx — Merge Tool side drawer (modal nahi).
 * Path: src/views/Patients/components/PatientMergeDrawer.jsx
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 *   Pehle Merge Tool ek bada modal kholta tha jo poori screen dhak leta tha. Ab
 *   wohi saara kaam **right side se khulne wale panel** mein hai — bilkul
 *   Scheduler ke "Scheduler Settings & Google Sync" drawer jaisa: page peeche
 *   dikhta rehta hai, panel kinare se slide hota hai, apna header + footer hai
 *   aur `Close` se band hota hai.
 *
 *   Kaam bilkul wohi hai jo pehle modal mein tha — kuch behaviour nahi badla:
 *     1. Source Patient (Drag From)   — patient search + select
 *     2. Target Patient (Drop Into)   — patient search + select
 *     3. Compare Full Records         — dono taraf ke groups
 *     4. Drag & drop                  — Source se Target par groups move karo
 *                                        (Notes / Clinical groups expand ho kar
 *                                        apne children alag move karte hain)
 *     5. Confirm Merge                — parent ka `onConfirmMerge(source, target)`
 *
 *   NOTE (honesty): backend merge endpoint abhi nahi hai; confirm karne par
 *   wohi `handleConfirmMerge` chalta hai jo pehle chalta tha (payload bhi
 *   wohi). Sirf peshkash (modal → drawer) badli hai.
 *
 * DESIGN
 *
 *   - Inline styles + hi existing Bootstrap classes; `patients.css` ko haath
 *     nahi lagaya (aap ka rule).
 *   - Drawer `position: fixed; right: 0; top: 0; bottom: 0` — max-width 560px,
 *     mobile par poori chaurai.
 *   - `Esc` band karta hai, header ka ✕ bhi, footer ka `Close` bhi.
 *   - Focus drawer par jata hai (keyboard users ke liye), background scroll
 *     lock hota hai jab tak khula hai.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { fullName } from '../patientsHelpers'
import { usePatientMergeSearch, MERGE_SEARCH_MIN_LENGTH } from '../patientMergeSearch'

/* Group tree — jo pehle modal mein hard-coded tha, wohi yahan. */
const sourceGroups = patient => [
  { key: 'demographics', label: 'Demographics', val: `DOB: ${patient?.dob || '—'} · Phone: ${patient?.phone || '—'}` },
  { key: 'insurance', label: 'Insurance', val: patient?.insurancePlanName || 'Primary / Secondary' },
  {
    key: 'notes',
    label: 'Notes',
    children: [
      { key: 'notes.care_plan', label: 'Notes › Care Plan' },
      { key: 'notes.doctor_visit', label: 'Notes › Doctor Visit' },
      { key: 'notes.goals', label: 'Notes › Goals' },
      { key: 'notes.em_visit', label: 'Notes › E/M Visit' },
      { key: 'notes.house_visit', label: 'Notes › House Visit' },
      { key: 'notes.med_chart_review', label: 'Notes › Med Chart Review' }
    ]
  },
  { key: 'documents', label: 'Documents', val: 'Uploaded files & scans' },
  { key: 'appointments', label: 'Appointments', val: 'Visit history' },
  { key: 'medications', label: 'Medications & Allergies', val: 'Active Rx & allergies' },
  {
    key: 'clinical',
    label: 'Clinical & History',
    children: [
      { key: 'clinical.problems', label: 'Clinical › Problem List' },
      { key: 'clinical.vitals', label: 'Clinical › Vitals' },
      { key: 'clinical.immunizations', label: 'Clinical › Immunizations' },
      { key: 'clinical.labs', label: 'Clinical › Labs & Imaging' },
      { key: 'clinical.billing', label: 'Clinical › Billing' },
      { key: 'clinical.consents', label: 'Clinical › Consents' },
      { key: 'clinical.timeline', label: 'Clinical › Timeline' }
    ]
  }
]

export default function PatientMergeDrawer({
  open,
  onClose,
  /* merge page se aaye do patients (2 select karke "Merge 2 patients"). */
  defaultSource = null,
  defaultTarget = null,
  patientA = null,
  patientB = null,
  queryA = '',
  queryB = '',
  onQueryAChange,
  onQueryBChange,
  onSelectA,
  onSelectB,
  compared = false,
  onCompare,
  movedKeys = [],
  setMovedKeys,
  openGroups = {},
  setOpenGroups,
  targetOpenGroups = {},
  setTargetOpenGroups,
  onConfirmMerge,
  onApplyDefaults = null,
  busy = false
}) {
  const panelRef = useRef(null)

  /* Drawer khulte hi jo do patients list par select kiye thay wohi bhar jate
     hain (agar diye gaye hon) — user chahe to badal sakta hai. */
  useEffect(() => {
    if (!open) return
    onApplyDefaults?.({ source: defaultSource, target: defaultTarget })
    /* Khali drawer mein Source input par seedha type kar sakein — user ko
       dobara click na karna pare. Prefill wale case mein focus nahi lete. */
    if (!defaultSource) {
      window.setTimeout(() => {
        const input = document.getElementById('pat-merge-source')
        if (input && document.activeElement !== input) input.focus()
      }, 0)
    }
    /* sirf open hone par — defaultSource/Target badalne par dobara nahi. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  /* Esc se band + background scroll lock — sirf jab khula ho. */
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = event => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    /* Pehle yahan panelRef.current?.focus() tha — panel ko programmatic focus
       dene se (khaas kar Chrome mein) overlay scroll ho kar page hil jata tha
       aur input se focus hat jata tha. Ab focus user ke click par hi rehta hai. */
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

  /* Search sirf tab chalti hai jab user khud kahe (Enter / Search button) —
     `submittedA/B` wohi term hai jise user ne "chalaya" hai. Typing se sirf
     `queryA/B` badalta hai. Server se search hoti hai, is liye current page
     (10 rows) tak mehdood nahi. */
  const [submittedA, setSubmittedA] = useState('')
  const [submittedB, setSubmittedB] = useState('')

  const searchResultsA = usePatientMergeSearch(submittedA, { enabled: open, excludeId: patientB?.id })
  const searchResultsB = usePatientMergeSearch(submittedB, { enabled: open, excludeId: patientA?.id })

  /* Nateeje sirf tab dikhein jab input ka term wohi ho jo search hua tha —
     naya term type karte hi purani list chhup jati hai (confusing nahi lagti). */
  const showA = !patientA && Boolean(submittedA) && submittedA === String(queryA || '').trim()
  const showB = !patientB && Boolean(submittedB) && submittedB === String(queryB || '').trim()
  /* Error ka message `showA`/`showB` par nahi rakha — term badalne par bhi
     error foran dikhna chahiye, warna error state chup chaap gum ho jati hai. */
  const errorA = !patientA && Boolean(searchResultsA.error)
  const errorB = !patientB && Boolean(searchResultsB.error)

  const searchA = useMemo(() => {
    if (patientA || !showA) return []
    return (searchResultsA.rows || []).slice(0, 8)
  }, [searchResultsA.rows, patientA, showA])

  const searchB = useMemo(() => {
    if (patientB || !showB) return []
    return (searchResultsB.rows || []).slice(0, 8)
  }, [searchResultsB.rows, patientB, showB])

  /* Ek term ke liye search chalao (dedupe: wohi term dobara na chale). */
  const runSearchA = () => {
    const next = String(queryA || '').trim()
    if (next.length < 3) return
    if (next === submittedA) searchResultsA.refetch?.()
    else setSubmittedA(next)
  }
  const runSearchB = () => {
    const next = String(queryB || '').trim()
    if (next.length < 3) return
    if (next === submittedB) searchResultsB.refetch?.()
    else setSubmittedB(next)
  }
  const tooShortA = String(queryA || '').trim().length > 0 && String(queryA || '').trim().length < 3
  const tooShortB = String(queryB || '').trim().length > 0 && String(queryB || '').trim().length < 3

  if (!open) return null

  const sourceItems = patientA ? sourceGroups(patientA) : []
  const targetItems = patientA
    ? sourceGroups(patientA).filter(item => movedKeys.includes(item.key) || movedKeys.some(key => key.startsWith(`${item.key}.`)))
    : []

  const resetCompared = () => onCompare?.(false)

  const drawer = (
    <div
      role="presentation"
      onClick={event => { if (event.target === event.currentTarget) onClose?.() }}
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 2100,
        background: 'rgba(15, 23, 42, 0.28)',
        display: 'flex',
        justifyContent: 'flex-end',
        overflow: 'hidden'
      }}
    >
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pat-merge-drawer-title"
        tabIndex={-1}
        onClick={event => event.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 560,
          height: '100vh',
          maxHeight: '100vh',
          minHeight: 0,
          background: '#fff',
          borderLeft: '1px solid #e2e8f0',
          boxShadow: '-12px 0 32px rgba(15, 23, 42, 0.12)',
          display: 'flex',
          flexDirection: 'column',
          outline: 'none'
        }}
      >
        {/* Header — Scheduler drawer jaisa: title + subtitle + ✕ */}
        <header className="d-flex align-items-start justify-content-between gap-3 px-3 py-3 border-bottom">
          <div>
            <h2 id="pat-merge-drawer-title" className="h6 mb-1 fw-semibold">Merge Tool</h2>
            <p className="small text-muted mb-0">Combine duplicate patient records safely.</p>
          </div>
          <button type="button" className="btn-close mt-1" onClick={() => onClose?.()} aria-label="Close merge tool" />
        </header>

        {/* Body — scrollable */}
        <div className="d-flex flex-column gap-3 px-3 py-3 flex-grow-1" style={{ overflowY: 'auto' }}>
          <div className="d-flex flex-column gap-3">
            {/* 1. Source */}
            <div>
              <label className="form-label small fw-semibold" htmlFor="pat-merge-source">Source Patient (Drag From)</label>
              <div className="d-flex gap-2">
                <input
                  id="pat-merge-source"
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Name, surname or patient No (3+ letters)"
                  value={queryA}
                  onChange={event => { onQueryAChange?.(event.target.value); resetCompared() }}
                  autoComplete="off"
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); runSearchA() } }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-nowrap"
                  onClick={runSearchA}
                  disabled={String(queryA || '').trim().length < 3 || searchResultsA.isSearching}
                >
                  {searchResultsA.isSearching ? 'Searching…' : 'Search'}
                </button>
              </div>
              {tooShortA ? <div className="small text-muted mt-1">Type at least {MERGE_SEARCH_MIN_LENGTH} characters, then press Enter or Search.</div> : null}
              {/* Typing par kuch nahi hota — nateeja/`Searching…`/`No patient
                  matches` sirf Enter ya Search dabane ke baad. */}
              {!patientA && searchResultsA.isSearching ? <div className="small text-muted mt-1">Searching…</div> : null}
              {showA && !searchResultsA.isSearching && searchA.length === 0 ? (
                <div className="small text-muted mt-1">No patient matches “{submittedA}”.</div>
              ) : null}
              {errorA ? (
                <div className="small text-danger mt-1">Search failed — check your connection and try again.</div>
              ) : null}
              {searchA.length > 0 && (
                <div className="list-group mt-1" style={{ maxHeight: 140, overflowY: 'auto' }}>
                  {searchA.map(row => (
                    <button
                      key={row.id}
                      type="button"
                      className="list-group-item list-group-item-action py-1 small"
                      onClick={() => onSelectA?.(row)}
                    >
                      {fullName(row) || row.name || 'Patient'} (No: {row.practicePatientNo || '—'})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Target */}
            <div>
              <label className="form-label small fw-semibold" htmlFor="pat-merge-target">Target Patient (Drop Into)</label>
              <div className="d-flex gap-2">
                <input
                  id="pat-merge-target"
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Name, surname or patient No (3+ letters)"
                  value={queryB}
                  onChange={event => { onQueryBChange?.(event.target.value); resetCompared() }}
                  autoComplete="off"
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); runSearchB() } }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary text-nowrap"
                  onClick={runSearchB}
                  disabled={String(queryB || '').trim().length < 3 || searchResultsB.isSearching}
                >
                  {searchResultsB.isSearching ? 'Searching…' : 'Search'}
                </button>
              </div>
              {tooShortB ? <div className="small text-muted mt-1">Type at least {MERGE_SEARCH_MIN_LENGTH} characters, then press Enter or Search.</div> : null}
              {!patientB && searchResultsB.isSearching ? <div className="small text-muted mt-1">Searching…</div> : null}
              {showB && !searchResultsB.isSearching && searchB.length === 0 ? (
                <div className="small text-muted mt-1">No patient matches “{submittedB}”.</div>
              ) : null}
              {errorB ? (
                <div className="small text-danger mt-1">Search failed — check your connection and try again.</div>
              ) : null}
              {searchB.length > 0 && (
                <div className="list-group mt-1" style={{ maxHeight: 140, overflowY: 'auto' }}>
                  {searchB.map(row => (
                    <button
                      key={row.id}
                      type="button"
                      className="list-group-item list-group-item-action py-1 small"
                      onClick={() => onSelectB?.(row)}
                    >
                      {fullName(row) || row.name || 'Patient'} (No: {row.practicePatientNo || '—'})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="d-flex justify-content-center">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!patientA || !patientB}
                onClick={() => onCompare?.(true)}
              >
                Compare Full Records
              </button>
            </div>
          </div>

          {compared && patientA && patientB && (
            <div className="d-flex flex-column gap-3 border-top pt-3">
              {/* Source side — draggable */}
              <div>
                <h6 className="small fw-semibold text-muted mb-2">
                  Source: {fullName(patientA) || patientA.name} (No: {patientA.practicePatientNo || '—'})
                </h6>
                <div className="d-flex flex-column gap-1 small">
                  {sourceItems
                    .filter(item => !movedKeys.includes(item.key))
                    .map(item => (
                      <div key={item.key} className="d-flex flex-column gap-1">
                        <div
                          draggable
                          onDragStart={event => event.dataTransfer.setData('text/plain', item.key)}
                          className="p-2 border rounded-2 d-flex justify-content-between align-items-center"
                          style={{ background: '#f8fafc', cursor: 'grab' }}
                        >
                          <div>
                            <strong>{item.label}</strong>
                            {item.val && <div className="text-muted" style={{ fontSize: '0.75rem' }}>{item.val}</div>}
                          </div>
                          <div className="d-flex align-items-center gap-2">
                            {item.children && (
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-muted p-0 text-decoration-none"
                                onClick={event => { event.stopPropagation(); setOpenGroups?.(prev => ({ ...prev, [item.key]: !prev[item.key] })) }}
                                aria-label={`Toggle ${item.label} groups`}
                              >
                                {openGroups[item.key] ? '▾' : '▸'}
                              </button>
                            )}
                            <span className="text-muted" aria-hidden="true">⋮⋮</span>
                          </div>
                        </div>

                        {item.children && openGroups[item.key] && (
                          <div className="d-flex flex-column gap-1 ps-3">
                            {item.children
                              .filter(child => !movedKeys.includes(child.key))
                              .map(child => (
                                <div
                                  key={child.key}
                                  draggable
                                  onDragStart={event => event.dataTransfer.setData('text/plain', child.key)}
                                  className="p-2 border rounded-2 small"
                                  style={{ background: '#fff', cursor: 'grab' }}
                                >
                                  {child.label}
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              </div>

              {/* Target side — drop zone */}
              <div
                onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault()
                  const key = event.dataTransfer.getData('text/plain')
                  if (!key) return
                  setMovedKeys?.(prev => (prev.includes(key) ? prev : [...prev, key]))
                }}
                className="border rounded-3 p-2 d-flex flex-column gap-2"
                data-merge-dropzone="true"
                style={{ background: '#f1f5f9', minHeight: 120 }}
              >
                <h6 className="small fw-semibold text-muted mb-0">
                  Target: {fullName(patientB) || patientB.name} (No: {patientB.practicePatientNo || '—'})
                </h6>
                <div className="small text-muted">Drop a group here to move it to the target record.</div>

                {targetItems.map(group => {
                  const wholeGroup = movedKeys.includes(group.key)
                  const movedChildren = (group.children || []).filter(child => movedKeys.includes(child.key))
                  return (
                    <div key={group.key} className="p-2 border rounded-2 bg-white">
                      <div className="d-flex justify-content-between align-items-center">
                        <strong className="small">{group.label}</strong>
                        <div className="d-flex align-items-center gap-2">
                          {group.children && !wholeGroup && (
                            <button
                              type="button"
                              className="btn btn-sm btn-link text-muted p-0 text-decoration-none"
                              onClick={() => setTargetOpenGroups?.(prev => ({ ...prev, [group.key]: !prev[group.key] }))}
                              aria-label={`Toggle ${group.label} moved items`}
                            >
                              {targetOpenGroups[group.key] ? '▾' : '▸'}
                            </button>
                          )}
                          {wholeGroup && (
                            <button
                              type="button"
                              className="btn btn-sm btn-link text-decoration-none p-0"
                              onClick={() => setMovedKeys?.(prev => prev.filter(key => key !== group.key && !key.startsWith(`${group.key}.`)))}
                            >
                              Move back
                            </button>
                          )}
                        </div>
                      </div>

                      {!wholeGroup && group.children && targetOpenGroups[group.key] && movedChildren.length > 0 && (
                        <div className="d-flex flex-column gap-1 mt-2">
                          {movedChildren.map(child => (
                            <div key={child.key} className="d-flex justify-content-between align-items-center small">
                              <span>{child.label}</span>
                              <button
                                type="button"
                                className="btn btn-sm btn-link text-decoration-none p-0"
                                onClick={() => setMovedKeys?.(prev => prev.filter(key => key !== child.key))}
                              >
                                Move back
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer — Scheduler drawer jaisa: note + Close + primary */}
        <footer className="d-flex align-items-center justify-content-between gap-2 px-3 py-2 border-top" style={{ background: '#f8fafc' }}>
          <span className="small text-muted">Merge Tool</span>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onClose?.()}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!compared || busy}
              title="Sends the merge request — copy the payload from the Network tab"
              onClick={() => onConfirmMerge?.()}
            >
              {busy ? 'Merging…' : 'Confirm Merge'}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  )

  /* Portal zaroori hai: page ke kisi parent par `transform` / `filter` / `contain`
     hota hai, jis se `position: fixed` viewport ki jagah us parent ke box par
     bandh jata hai aur drawer beech mein hi ruk jata hai. body par portal karne
     se drawer hamesha poore viewport ki height tak jata hai. */
  if (typeof document === 'undefined') return null
  return createPortal(drawer, document.body)
}
