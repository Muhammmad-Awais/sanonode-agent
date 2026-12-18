import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiFetch as sharedApiFetch } from '/src/services/apiFetch.js'
import { createGoalsApi } from './goalsApi.js'
import { GOAL_TEMPLATES, GOAL_STATUSES, GOAL_COMPARATORS, PROGRESS_SOURCES, blankGoal, blankProgress, comparatorLabel, dateLabel, makeId, statusLabel, getSessionGoalTemplates, subscribeSessionGoalTemplates } from './data.js'
import './goals.css'

// Existing custom answers remain available for previously saved goals.
const formatCustomGoalValue = value => Array.isArray(value) ? (value.length ? value.join(', ') : 'Not provided') : value == null || value === '' ? 'Not provided' : String(value)

function GoalCustomFields({ fields = [], values = {}, onChange, preview = false }) {
  if (!fields.length) return null
  return <div className='goal-custom-answers'>
    {fields.map(field => {
      const id = `${preview ? 'goal-preview' : 'goal-answer'}-${field.id}`
      const value = values[field.id] ?? (field.type === 'multiChoice' ? [] : '')
      return <div className='goal-custom-answer' key={field.id}>
        {field.type === 'multiChoice' ? <fieldset className='goal-choice-field'><legend>{field.label}{field.required && <span aria-hidden='true'> *</span>}</legend>{field.help && <small>{field.help}</small>}{field.options.map((option, i) => <label key={`${option}-${i}`}><input type='checkbox' checked={Array.isArray(value) && value.includes(option)} onChange={event => onChange(field.id, event.target.checked ? [...(Array.isArray(value) ? value : []), option] : (Array.isArray(value) ? value : []).filter(item => item !== option))}/>{option}</label>)}</fieldset>
          : <label className='goals-field' htmlFor={id}><span>{field.label}{field.required && <b aria-hidden='true'> *</b>}</span>{field.help && <small>{field.help}</small>}
            {field.type === 'longText' ? <textarea id={id} value={value} rows={3} required={field.required && !preview} onChange={event => onChange(field.id, event.target.value)} placeholder={field.placeholder || 'Enter a response'}/>
              : field.type === 'singleChoice' || field.type === 'yesNo' ? <select id={id} value={value} required={field.required && !preview} onChange={event => onChange(field.id, event.target.value)}><option value=''>Select an option</option>{field.options.map((option, i) => <option key={`${option}-${i}`} value={option}>{option}</option>)}</select>
                : <input id={id} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} step={field.type === 'number' ? 'any' : undefined} value={value} required={field.required && !preview} onChange={event => onChange(field.id, event.target.value)} placeholder={field.placeholder || (field.type === 'number' ? 'Enter a number' : 'Enter a response')}/>}</label>}
      </div>
    })}
  </div>
}

function GoalResponseModal({ form, response = {}, onClose, onSave, readOnly }) {
  const [answers, setAnswers] = useState(() => ({ ...(response.answers || {}) }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async event => {
    event.preventDefault()
    const missing = form.fields.find(field => field.required && (Array.isArray(answers[field.id]) ? !answers[field.id].length : !String(answers[field.id] ?? '').trim()))
    if (missing) { setError(`Complete the required field: ${missing.label}.`); return }
    setSaving(true); setError('')
    try { await onSave({ ...response, answers, repeatEntries:response.repeatEntries || {}, repeatFieldEntries:response.repeatFieldEntries || {} }) } catch (err) { setError(err?.message || 'Could not save the goal.') } finally { setSaving(false) }
  }
  return <div className='goal-response-overlay'><section className='goal-response-modal' role='dialog' aria-modal='true' aria-labelledby='goal-response-title'>
    <header><h2 id='goal-response-title'>{readOnly ? 'Goal form responses' : 'Complete goal form'}</h2><button type='button' className='goals-btn goals-btn--quiet' onClick={onClose}>Close</button></header>
    {readOnly ? <div className='goals-plan-grid'>{form.fields.map(field => <div key={field.id}><small>{field.label}</small><p>{formatCustomGoalValue(answers[field.id])}</p></div>)}</div> : <form onSubmit={submit}><GoalCustomFields fields={form.fields} values={answers} onChange={(id,value) => setAnswers(current => ({ ...current, [id]:value }))}/>{error && <div className='goals-error' role='alert'>{error}</div>}<div className='goals-form-actions'><button type='submit' disabled={saving} className='goals-btn goals-btn--primary'>{saving ? 'Saving…' : 'Save goal'}</button></div></form>}
  </section></div>
}

function ConfirmRemovalDialog({ type, onCancel, onConfirm }) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    cancelRef.current?.focus()
    const handleKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); onCancel(); return }
      if (event.key !== 'Tab') return
      const buttons = [...(dialogRef.current?.querySelectorAll('button:not([disabled])') || [])]
      if (!buttons.length) return
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus() }
      else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      requestAnimationFrame(() => {
        if (previous?.isConnected) previous.focus()
        else document.querySelector('[data-goals-add-title]')?.focus()
      })
    }
  }, [])
  const isTitle = type === 'group'
  return createPortal(<div className='goals-confirm-overlay'>
    <section ref={dialogRef} className='goals-confirm-dialog' role='alertdialog' aria-modal='true' aria-labelledby='goals-confirm-title' aria-describedby='goals-confirm-description'>
      <div className='goals-confirm-icon' aria-hidden='true'>!</div>
      <h2 id='goals-confirm-title'>{isTitle ? 'Remove title?' : 'Remove goal statement?'}</h2>
      <p id='goals-confirm-description'>{isTitle ? 'This title and its template goal statements will be removed.' : 'This template goal statement will be removed.'} Changes apply only after you save groups. Existing patient goals will not be deleted.</p>
      <div className='goals-confirm-actions'><button ref={cancelRef} type='button' className='goals-btn goals-btn--secondary' onClick={onCancel}>Cancel</button><button type='button' className='goals-btn goals-btn--danger' onClick={onConfirm}>Remove</button></div>
    </section>
  </div>, document.body)
}

const ICONS = {
  target: <><circle cx='12' cy='12' r='9'/><circle cx='12' cy='12' r='5'/><circle cx='12' cy='12' r='1'/></>,
  grid: <><rect x='3' y='3' width='7' height='7' rx='1'/><rect x='14' y='3' width='7' height='7' rx='1'/><rect x='3' y='14' width='7' height='7' rx='1'/><rect x='14' y='14' width='7' height='7' rx='1'/></>,
  plus: <><path d='M12 5v14M5 12h14'/></>,
  refresh: <><path d='M20 7v5h-5M4 17v-5h5'/><path d='M5.6 9A7 7 0 0 1 18 6l2 1M18.4 15A7 7 0 0 1 6 18l-2-1'/></>,
  list: <><path d='M9 6h12M9 12h12M9 18h12'/><circle cx='4' cy='6' r='1'/><circle cx='4' cy='12' r='1'/><circle cx='4' cy='18' r='1'/></>,
  plan: <><rect x='5' y='4' width='14' height='17' rx='2'/><path d='M9 4V2h6v2M9 10h6M9 14h6M9 18h4'/></>,
  trend: <><path d='M3 19h18M5 15l4-4 4 3 6-7'/><path d='M15 7h4v4'/></>,
  layers: <><path d='M12 3 3 8l9 5 9-5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'/></>,
  activity: <path d='M3 12h4l3-7 4 14 3-7h4'/>,
  heart: <path d='M20.8 4.8a5.3 5.3 0 0 0-7.5 0L12 6.1l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5L12 21l8.8-8.7a5.3 5.3 0 0 0 0-7.5z'/>,
  scale: <><path d='M3 6h18M12 3v18M6 6 3 13h6L6 6zM18 6l-3 7h6l-3-7zM8 21h8'/></>,
  spark: <><path d='M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3zM19 15v5M16.5 17.5h5'/></>,
  message: <><path d='M21 11.5a8.5 8.5 0 0 1-8.5 8.5H8l-5 2v-5a8.5 8.5 0 1 1 18-5.5z'/></>,
  shield: <><path d='M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z'/><path d='M9 12l2 2 4-4'/></>,
  search: <><circle cx='11' cy='11' r='7'/><path d='m20 20-4-4'/></>,
  arrow: <path d='M5 12h14m-5-5 5 5-5 5'/>,
  back: <path d='M19 12H5m5-5-5 5 5 5'/>,
  user: <><circle cx='12' cy='8' r='4'/><path d='M5 21v-2a7 7 0 0 1 14 0v2'/></>,
  clock: <><circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/></>,
  check: <path d='M5 12l4 4L19 6'/>,
  info: <><circle cx='12' cy='12' r='9'/><path d='M12 11v5M12 8h.01'/></>,
  lock: <><rect x='5' y='10' width='14' height='11' rx='2'/><path d='M8 10V7a4 4 0 0 1 8 0v3'/></>,
  edit: <><path d='M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4'/></>,
}
function Icon({ name, size = 18, className = '' }) {
  return <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>{ICONS[name] || ICONS.target}</svg>
}
const NAV = [
  { id: 'list', label: 'Goal list', icon: 'list' },
  { id: 'goal-entry', label: 'Create goal', icon: 'plus' },
  { id: 'care-plan', label: 'Care plan', icon: 'plan' },
  { id: 'progress', label: 'Progress tracking', icon: 'trend' },
  { id: 'templates', label: 'Goal templates', icon: 'layers' },
]
const inputId = key => `goals-${key}`
function Field({ label, name, value, onChange, type = 'text', placeholder = '', help, required = false, options, rows = 3, step, min, max }) {
  return <label className='goals-field' htmlFor={inputId(name)}><span>{label}{required && <b aria-hidden='true'> *</b>}</span>
    {options ? <select id={inputId(name)} name={name} value={value} onChange={onChange} required={required}>{options.map(option => typeof option === 'string' ? <option value={option} key={option}>{option}</option> : <option value={option.value} key={option.value}>{option.label}</option>)}</select>
      : type === 'textarea' ? <textarea id={inputId(name)} name={name} value={value} onChange={onChange} rows={rows} placeholder={placeholder} required={required} />
        : <input id={inputId(name)} name={name} type={type} value={value} onChange={onChange} placeholder={placeholder} required={required} step={step} min={min} max={max} />}
    {help && <small>{help}</small>}
  </label>
}
function PatientSearch({ api, query, selected, onQueryChange, onSelect }) {
  const [state, setState] = useState({ query:'', patients:[], hasMore:false, status:'idle', error:'' })
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [searchAttempt, setSearchAttempt] = useState(0)
  const seq = useRef(0)
  const term = query.trim()
  useEffect(() => {
    const current = ++seq.current
    const controller = new AbortController()
    setActiveIndex(-1)
    if (!api || term.length < 2 || (selected && query === selected.name)) {
      setState({ query:term, patients:[], hasMore:false, status:'idle', error:'' })
      return () => controller.abort()
    }
    setState({ query:term, patients:[], hasMore:false, status:'loading', error:'' })
    const timer = setTimeout(() => {
      api.searchPatients(term, controller.signal).then(result => {
        if (!controller.signal.aborted && current === seq.current) setState({ query:term, ...result, status:'ready', error:'' })
      }).catch(error => {
        if (!controller.signal.aborted && current === seq.current) setState({ query:term, patients:[], hasMore:false, status:'error', error:error?.status ? `Patient search failed (HTTP ${error.status}).` : (error?.message || 'Patient search failed. Try again.') })
      })
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [api, term, query, selected?.id, selected?.name, searchAttempt])
  const matches = state.query === term ? state.patients : []
  const showList = open && term.length >= 2 && !selected && state.query === term
  const choose = patient => { onSelect(patient); setOpen(false); setActiveIndex(-1) }
  const onKeyDown = event => {
    if (event.key === 'Escape') { setOpen(false); setActiveIndex(-1); return }
    if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); setOpen(true); setActiveIndex(index => (index + 1) % matches.length) }
    else if (event.key === 'ArrowUp' && matches.length) { event.preventDefault(); setOpen(true); setActiveIndex(index => index <= 0 ? matches.length - 1 : index - 1) }
    else if (event.key === 'Enter' && showList && activeIndex >= 0 && matches[activeIndex]) { event.preventDefault(); choose(matches[activeIndex]) }
  }
  return <div className={`goals-patient-fields${selected ? ' has-selection' : ''}`}>
    <div className='goals-patient-search'>
    <label className='goals-field' htmlFor='goals-patient-search'><span>Patient <b aria-hidden='true'>*</b></span>
      <input id='goals-patient-search' type='text' role='combobox' autoComplete='off' required value={query} placeholder='Search patient by name' aria-autocomplete='list' aria-expanded={!!showList} aria-controls='goals-patient-options' aria-activedescendant={showList && activeIndex >= 0 ? `goals-patient-option-${activeIndex}` : undefined} onFocus={() => setOpen(true)} onBlur={event => { if (!event.currentTarget.parentElement.parentElement.contains(event.relatedTarget)) setOpen(false) }} onChange={event => { onQueryChange(event.target.value); setOpen(true) }} onKeyDown={onKeyDown}/>
      <small>{selected ? 'Verify the patient before saving.' : api ? 'Type at least two characters and select a patient from the results.' : 'Patient search requires the connected API.'}</small>
    </label>
    {showList && <div className='goals-patient-dropdown'>
      {state.status === 'loading' && <div className='goals-patient-message' role='status'>Searching patients…</div>}
      {state.status === 'error' && <div className='goals-patient-message goals-patient-error' role='alert'>{state.error} <button type='button' className='goals-link' onMouseDown={event => event.preventDefault()} onClick={() => setSearchAttempt(value => value + 1)}>Retry</button></div>}
      {state.status === 'ready' && !matches.length && <div className='goals-patient-message' role='status'>No patients found. Try another name.</div>}
      <div id='goals-patient-options' role='listbox' aria-label='Patient search results'>{matches.map((patient, index) => <button type='button' role='option' aria-selected={activeIndex === index} id={`goals-patient-option-${index}`} className={`goals-patient-option${activeIndex === index ? ' is-active' : ''}`} key={patient.id} onMouseDown={event => event.preventDefault()} onClick={() => choose(patient)}><strong>{patient.name}</strong><span>Patient ID: {patient.id}{patient.dob ? ` · DOB: ${patient.dob}` : ''}</span></button>)}</div>
      {state.status === 'ready' && state.hasMore && <div className='goals-patient-message'>More matches may exist. Refine the name to narrow the results.</div>}
    </div>}
    </div>
    {selected && <><label className='goals-field goals-patient-readonly' htmlFor='goals-selected-patient-id'><span>Patient ID</span><input id='goals-selected-patient-id' type='text' value={selected.id} readOnly /></label><label className='goals-field goals-patient-readonly' htmlFor='goals-selected-patient-dob'><span>Date of birth</span><input id='goals-selected-patient-dob' type='text' value={selected.dob || ''} placeholder='Not available' readOnly /></label></>}
  </div>
}

function GoalTitleSelector({ title, selected, groups, search, onSearchChange, onToggle, error, originalTitle }) {
  const [open, setOpen] = useState(false)
  const container = useRef(null)
  const trigger = useRef(null)
  const searchRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    searchRef.current?.focus()
    const onPointerDown = event => { if (!container.current?.contains(event.target)) setOpen(false) }
    const onKeyDown = event => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown) }
  }, [open])
  const matchingGroups = groups.map(group => ({ ...group, goals:group.goals.filter(goal => `${group.title} ${goal.title}`.toLowerCase().includes(search.trim().toLowerCase())) })).filter(group => group.goals.length)
  const orphaned = selected.filter(item => !groups.some(group => group.id === item.groupId && group.goals.some(goal => goal.id === item.statementId)))
  const remove = item => onToggle({ id:item.groupId, title:item.groupTitle }, { id:item.statementId, title:item.title }, false)
  return <div className='goals-title-control' ref={container}>
    <label className='goals-title-label' htmlFor='goals-title'>Goal title <b aria-hidden='true'>*</b></label>
    <div className={`goals-title-input-row${error ? ' is-invalid' : ''}`}><input id='goals-title' name='title' value={selected.length ? title : ''} readOnly aria-required='true' aria-invalid={!!error} aria-describedby={error ? 'goals-title-error' : undefined} placeholder='Select from saved template goals' onClick={() => setOpen(true)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(true) } }}/><button ref={trigger} type='button' className='goals-title-toggle' aria-expanded={open} aria-controls='goals-title-menu' onClick={() => setOpen(value => !value)}>{selected.length ? `${selected.length} selected` : 'Choose goals'} <span aria-hidden='true'>⌄</span></button></div>
    {error && <small id='goals-title-error' className='goals-title-error' role='alert'>{error}</small>}
    {!selected.length && originalTitle && <small className='goals-title-inline-note'>Current saved title: {originalTitle}. Select a saved template goal to update.</small>}
    {selected.length > 0 && <div className='goals-title-chips' aria-label='Selected template goals'>{selected.map(item => <span className='goals-title-chip' key={JSON.stringify([item.groupId,item.statementId])} title={`${item.title} · ${item.groupTitle}`}><span>{item.title} <small>· {item.groupTitle}</small></span><button type='button' aria-label={`Remove ${item.title} from ${item.groupTitle}`} onClick={() => remove(item)}>×</button></span>)}</div>}
    {selected.length > 1 && <small className='goals-title-inline-note'>All selections share one measure, target and care plan.</small>}
    {open && <div className='goals-title-menu' id='goals-title-menu' role='group' aria-label='Saved template goal titles'>
      <div className='goals-title-menu-head'><strong>Template goals</strong><span>{selected.length} selected</span></div>
      <label className='goals-sr-only' htmlFor='goals-template-search'>Search template goals</label><input ref={searchRef} id='goals-template-search' value={search} onChange={event => onSearchChange(event.target.value)} placeholder='Search titles or goals'/>
      <div className='goals-title-options'>
        {!matchingGroups.length && !orphaned.length && <p className='goals-muted'>{groups.some(group => group.goals.length) ? 'No matching template goals.' : 'No saved template goals available yet.'}</p>}
        {matchingGroups.map(group => <fieldset className='goals-title-group' key={group.id}><legend>{group.title}</legend>{group.goals.map(goal => <label key={goal.id}><input type='checkbox' checked={selected.some(item => item.groupId === group.id && item.statementId === goal.id)} onChange={event => onToggle(group, goal, event.target.checked)}/><span>{goal.title}</span></label>)}</fieldset>)}
        {orphaned.map(item => <label className='goals-title-orphan' key={JSON.stringify([item.groupId,item.statementId])}><input type='checkbox' checked onChange={() => remove(item)}/><span>{item.title} · {item.groupTitle} (no longer in saved templates)</span></label>)}
      </div>
      <div className='goals-title-menu-foot'><small>Selections share one measure, target and care plan.</small><button type='button' className='goals-btn goals-btn--secondary' onClick={() => { setOpen(false); trigger.current?.focus() }}>Done</button></div>
    </div>}
  </div>
}

function GoalTitleList({ goal }) {
  return goal.goalTitles?.length > 1 ? <ul className='goals-selected-title-list'>{goal.goalTitles.map(item => <li key={JSON.stringify([item.groupId,item.statementId])}>{item.title} <span>· {item.groupTitle}</span></li>)}</ul> : null
}

function Empty({ icon = 'target', title, children, action }) {
  return <div className='goals-empty'><div className='goals-empty-icon'><Icon name={icon} size={23}/></div><h3>{title}</h3><p>{children}</p>{action}</div>
}
function Status({ value }) { return <span className={`goals-status goals-status--${value}`}>{statusLabel(value)}</span> }
function Stat({ icon, tone, label, value, hint }) {
  return <div className='goals-stat'><span className={`goals-stat-icon goals-tone--${tone}`}><Icon name={icon}/></span><div><small>{label}</small><strong>{value}</strong><span>{hint}</span></div></div>
}
function PageHead({ eyebrow, title, description, action }) {
  return <div className='goals-page-head'><div>{eyebrow && <span className='goals-eyebrow'>{eyebrow}</span>}<h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
}
function ProgressChart({ entries, unit, measure }) {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
  if (!sorted.length) return <Empty icon='trend' title='No progress recorded'>Add a progress entry to see the trend for this goal.</Empty>
  const values = sorted.map(entry => Number(entry.value))
  const min = Math.min(...values), max = Math.max(...values), pad = Math.max((max - min) * 0.2, Math.abs(max) * 0.04, 1)
  const low = min - pad, high = max + pad
  const x = i => sorted.length === 1 ? 290 : 45 + i * (490 / (sorted.length - 1))
  const y = value => 165 - ((value - low) / (high - low)) * 125
  const path = sorted.map((entry, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(Number(entry.value))}`).join(' ')
  return <div className='goals-chart-wrap'><div className='goals-chart-header'><div><strong>{measure}</strong><span>Recorded progress{unit ? ` · ${unit}` : ''}</span></div><span className='goals-chip'>{entries.length} {entries.length === 1 ? 'entry' : 'entries'}</span></div>
    <svg className='goals-chart' viewBox='0 0 580 205' role='img' aria-label={`Progress trend for ${measure}. ${sorted.length} recorded ${sorted.length === 1 ? 'value' : 'values'}. See entries below for details.`}>
      {[0, 1, 2].map(i => { const yy = 40 + i * 62.5; const label = high - i * (high - low) / 2; return <g key={i}><line x1='45' x2='535' y1={yy} y2={yy} stroke='#eae6e0'/><text x='38' y={yy + 4} textAnchor='end' fill='#87909a' fontSize='10'>{Number(label.toFixed(2))}</text></g> })}
      {sorted.length > 1 && <path d={path} fill='none' stroke='#12877b' strokeWidth='2.5'/>}
      {sorted.map((entry, i) => <circle key={entry.id} cx={x(i)} cy={y(Number(entry.value))} r='4' fill='#12877b' stroke='white' strokeWidth='2'><title>{dateLabel(entry.date)}: {entry.value} {unit}</title></circle>)}
      <text x='45' y='192' fill='#87909a' fontSize='10'>{dateLabel(sorted[0].date)}</text>{sorted.length > 1 && <text x='535' y='192' textAnchor='end' fill='#87909a' fontSize='10'>{dateLabel(sorted[sorted.length - 1].date)}</text>}
    </svg>
  </div>
}

// Saved template-group definitions stay in memory only when API mode is off.
let sessionTemplateGroups = []
const cloneGroups = groups => groups.map(group => ({ ...group, goals:group.goals.map(goal => ({ ...goal })) }))

export default function GoalsPage({ apiFetch = sharedApiFetch } = {}) {
  // Use the host transport by default. Pass null explicitly only for a temporary preview.
  const api = useMemo(() => apiFetch ? createGoalsApi(apiFetch) : null, [apiFetch])
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadState, setLoadState] = useState(api ? 'loading' : 'ready')
  const [loadedApi, setLoadedApi] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')
  const refreshController = useRef(null)
  const saveLock = useRef(false)
  const [page, setPage] = useState('list')
  const [goals, setGoals] = useState([])
  const [progress, setProgress] = useState([])
  const [customTemplates, setCustomTemplates] = useState(() => api ? [] : getSessionGoalTemplates())
  const [templateGroups, setTemplateGroups] = useState(() => api ? [] : cloneGroups(sessionTemplateGroups))
  const [savedGroups, setSavedGroups] = useState(() => api ? [] : cloneGroups(sessionTemplateGroups))
  const [groupsRevision, setGroupsRevision] = useState(null)
  const [groupsAvailable, setGroupsAvailable] = useState(!api)
  const [supportsGoalTitles, setSupportsGoalTitles] = useState(!api)
  const [selectedStatements, setSelectedStatements] = useState([])
  const [goalTitleSearch, setGoalTitleSearch] = useState('')
  const [groupError, setGroupError] = useState('')
  const [groupNotice, setGroupNotice] = useState('')
  const [groupsSaving, setGroupsSaving] = useState(false)
  const [confirmRemoval, setConfirmRemoval] = useState(null)
  const [titleSearch, setTitleSearch] = useState('')
  const [goalSearch, setGoalSearch] = useState('')
  const [responseDialog, setResponseDialog] = useState(null)
  const [draft, setDraft] = useState(blankGoal)
  const [patientQuery, setPatientQuery] = useState('')
  const [patientDob, setPatientDob] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [builderError, setBuilderError] = useState('')
  const [titleError, setTitleError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [patientFilter, setPatientFilter] = useState('all')
  const [planPatient, setPlanPatient] = useState(null)
  const [planQuery, setPlanQuery] = useState('')
  const [selectedGoalId, setSelectedGoalId] = useState('')
  const [progressDraft, setProgressDraft] = useState(blankProgress)
  const [progressError, setProgressError] = useState('')

  useEffect(() => {
    // Do not carry one connection's patient data or drafts into another mode.
    setGoals([]); setProgress([]); setCustomTemplates(api ? [] : getSessionGoalTemplates()); setDraft(blankGoal()); setPatientQuery(''); setPatientDob(''); setEditingId(null); setResponseDialog(null); setSelectedGoalId(''); setPlanPatient(null); setPlanQuery(''); setPage('list'); setNotice(''); setBuilderError(''); setTitleError(''); setProgressError(''); setLoadedApi(null)
    setTemplateGroups(api ? [] : cloneGroups(sessionTemplateGroups)); setSavedGroups(api ? [] : cloneGroups(sessionTemplateGroups)); setGroupsRevision(null); setGroupsAvailable(!api); setSupportsGoalTitles(!api); setSelectedStatements([]); setGoalTitleSearch(''); setGroupError(''); setGroupNotice(''); setConfirmRemoval(null); setTitleSearch(''); setGoalSearch(''); setRefreshError('')
    if (!api) setLoadState('ready')
  }, [api])
  useEffect(() => {
    if (!api) return
    const controller = new AbortController(); let active = true
    setLoadState('loading'); setLoadError('')
    api.getWorkspace(controller.signal).then(data => {
      if (!active) return
      setGoals(data.goals); setCustomTemplates(data.templates); setProgress(data.progress); setTemplateGroups(cloneGroups(data.templateGroups)); setSavedGroups(cloneGroups(data.templateGroups)); setGroupsRevision(data.templateGroupsRevision); setGroupsAvailable(data.templateGroupsAvailable); setSupportsGoalTitles(data.supportsGoalTitles); setLoadedApi(api); setLoadState('ready')
    }).catch(error => { if (active && error?.name !== 'AbortError') { setLoadError(error?.status ? `HTTP ${error.status}` : (error?.message || 'Unable to reach the server.')); setLoadState('error') } })
    return () => { active = false; controller.abort() }
  }, [api, loadAttempt])
  useEffect(() => () => { refreshController.current?.abort() }, [api])
  useEffect(() => !api ? subscribeSessionGoalTemplates(setCustomTemplates) : undefined, [api])
  const workspaceReady = api ? loadState === 'ready' && loadedApi === api : loadedApi === null
  const dataVisible = workspaceReady && !refreshError && !refreshing
  const startSave = () => { if (saveLock.current) return false; saveLock.current = true; setSaving(true); return true }
  const endSave = () => { saveLock.current = false; setSaving(false) }

  const patients = useMemo(() => {
    const result = new Map()
    goals.forEach(goal => { if (!result.has(goal.patientId)) result.set(goal.patientId, goal.patientName) })
    return [...result].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [goals])
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return goals.filter(goal => (statusFilter === 'all' || goal.status === statusFilter) && (patientFilter === 'all' || goal.patientId === patientFilter) && (!query || [goal.title, ...(goal.goalTitles || []).map(item => item.title), goal.patientId, goal.patientName, goal.category, goal.problem].some(value => String(value || '').toLowerCase().includes(query))))
  }, [goals, search, statusFilter, patientFilter])
  const selectedGoal = goals.find(goal => goal.id === selectedGoalId) || null
  const selectedEntries = progress.filter(entry => entry.goalId === selectedGoal?.id)
  const planGoals = planPatient ? goals.filter(goal => goal.patientId === String(planPatient.id)) : []
  const activeCount = goals.filter(goal => ['planned', 'in-progress', 'on-hold'].includes(goal.status)).length
  const updateDraft = event => { const { name, value } = event.target; setDraft(current => ({ ...current, [name]: value })); setBuilderError('') }
  const resetDraft = () => { setDraft(blankGoal()); setPatientQuery(''); setPatientDob(''); setSelectedStatements([]); setGoalTitleSearch(''); setEditingId(null); setBuilderError(''); setTitleError('') }
  const newGoal = () => { resetDraft(); setNotice(''); setPage('goal-entry') }
  const editGoal = goal => { setDraft({ ...goal }); setPatientQuery(goal.patientName || ''); setPatientDob(''); setSelectedStatements(goal.goalTitles || []); setGoalTitleSearch(''); setEditingId(goal.id); setBuilderError(''); setTitleError(''); setNotice(''); setPage('goal-entry') }
  const fromTemplate = template => {
    setPatientQuery(''); setPatientDob(''); setSelectedStatements([]); setGoalTitleSearch('')
    setDraft({ ...blankGoal(), title: template.custom ? template.title : `${template.title} goal`, category: template.category || 'Custom', measure: template.measure || '', unit: template.unit || '', intervention: template.intervention || '', patientTask: template.patientTask || '', customForm: template.custom && template.form ? JSON.parse(JSON.stringify(template.form)) : null, customResponse: null })
    setEditingId(null); setBuilderError(''); setTitleError(''); setNotice('Template loaded. Enter a patient, individualized target and deadline.'); setPage('goal-entry')
  }
  const groupsDirty = JSON.stringify(templateGroups) !== JSON.stringify(savedGroups)
  useEffect(() => {
    if (!groupsDirty) return undefined
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [groupsDirty])
  const refreshList = async () => {
    setRefreshError(''); setNotice('')
    if (!api) { setNotice('Showing current session goals. Connect the backend to refresh saved goals.'); return }
    if (!workspaceReady) { setLoadState('loading'); setLoadAttempt(value => value + 1); return }
    if (!startSave()) return
    const controller = new AbortController()
    refreshController.current = controller
    setRefreshing(true)
    try {
      const data = await api.getWorkspace(controller.signal)
      if (controller.signal.aborted) return
      // Update the list and its progress together; leave forms and template drafts alone.
      setGoals(data.goals); setProgress(data.progress); setSupportsGoalTitles(data.supportsGoalTitles)
      setNotice(page === 'goal-entry' ? 'Data refreshed. Your goal form was not changed.' : 'Goal data refreshed.')
    } catch (error) {
      if (!controller.signal.aborted) setRefreshError(error?.status ? `HTTP ${error.status}` : (error?.message || 'Could not refresh the goal list. Please try again.'))
    } finally {
      if (refreshController.current === controller) refreshController.current = null
      setRefreshing(false); endSave()
    }
  }
  const refreshTemplates = async () => {
    if (groupsDirty) return
    setGroupError(''); setGroupNotice(''); setNotice('')
    if (!api) { setGroupNotice('Showing current session templates. Connect the backend to refresh saved templates.'); return }
    if (!workspaceReady) { setLoadState('loading'); setLoadAttempt(value => value + 1); return }
    if (!startSave()) return
    const controller = new AbortController()
    refreshController.current = controller
    setRefreshing(true)
    try {
      const data = await api.getWorkspace(controller.signal)
      if (controller.signal.aborted) return
      // Preserve goal form drafts; only replace saved template data.
      setTemplateGroups(cloneGroups(data.templateGroups)); setSavedGroups(cloneGroups(data.templateGroups))
      setGroupsRevision(data.templateGroupsRevision); setGroupsAvailable(data.templateGroupsAvailable); setSupportsGoalTitles(data.supportsGoalTitles); setCustomTemplates(data.templates)
      // A previous goal refresh may have failed; reconcile that unavailable state.
      if (refreshError) { setGoals(data.goals); setProgress(data.progress); setRefreshError('') }
      setGroupNotice('Template groups refreshed.')
    } catch (error) {
      if (!controller.signal.aborted) setGroupError(error?.status ? `Could not refresh templates (HTTP ${error.status}). Previously loaded templates remain unchanged.` : 'Could not refresh templates. Previously loaded templates remain unchanged.')
    } finally {
      if (refreshController.current === controller) refreshController.current = null
      setRefreshing(false); endSave()
    }
  }
  const refreshButton = (handler = refreshList, disabled = false) => <button type='button' className='goals-btn goals-btn--secondary' onClick={handler} disabled={refreshing || disabled} title={disabled ? 'Save template changes before refreshing.' : undefined}><Icon name='refresh' size={15}/> {refreshing ? 'Refreshing…' : 'Refresh'}</button>
  const updateGroup = (id, change) => { setTemplateGroups(current => current.map(group => group.id === id ? change(group) : group)); setGroupError(''); setGroupNotice('') }
  const addGroup = () => { setTitleSearch(''); setGoalSearch(''); setGroupError(''); setGroupNotice('Title added. Enter a name and save groups.'); setTemplateGroups(current => [...current, { id:makeId(), title:'', goals:[] }]) }
  const removeGroup = id => setConfirmRemoval({ type:'group', id })
  const addGroupGoal = id => { setGoalSearch(''); updateGroup(id, group => ({ ...group, goals:[...group.goals, { id:makeId(), title:'' }] })); setGroupNotice('Goal added to the draft. Enter a name and save groups.') }
  const removeGroupGoal = (groupId, goalId) => setConfirmRemoval({ type:'goal', groupId, goalId })
  const confirmRemove = () => {
    if (!confirmRemoval) return
    if (confirmRemoval.type === 'group') { setTemplateGroups(current => current.filter(group => group.id !== confirmRemoval.id)); setGroupError(''); setGroupNotice('') }
    else updateGroup(confirmRemoval.groupId, group => ({ ...group, goals:group.goals.filter(goal => goal.id !== confirmRemoval.goalId) }))
    setConfirmRemoval(null)
  }
  const changeStatement = (group, goal, checked) => {
    const entry = { groupId:group.id, groupTitle:group.title.trim(), statementId:goal.id, title:goal.title.trim() }
    const next = checked ? [...selectedStatements, entry] : selectedStatements.filter(item => !(item.groupId === group.id && item.statementId === goal.id))
    if (next.length > 50) { setBuilderError('Select at most 50 template goals.'); return }
    setSelectedStatements(next); setBuilderError(''); if (next.length) setTitleError('')
    if (next.length) setDraft(current => ({ ...current, title:next[0].title }))
  }
  const useGroupGoal = (group, goal) => {
    if (!group.title.trim() || !goal.title.trim()) { setGroupError('Enter a title and goal name before using it.'); return }
    const savedGroup = savedGroups.find(item => item.id === group.id)
    const savedGoal = savedGroup?.goals.find(item => item.id === goal.id)
    if (!savedGroup || !savedGoal || savedGroup.title !== group.title.trim() || savedGoal.title !== goal.title.trim()) { setGroupError('Save the template group before using this goal.'); return }
    setPatientQuery(''); setPatientDob(''); setGoalTitleSearch(''); setSelectedStatements([{ groupId:group.id, groupTitle:group.title.trim(), statementId:goal.id, title:goal.title.trim() }])
    setDraft({ ...blankGoal(), title:goal.title.trim(), category:group.title.trim(), customForm:null, customResponse:null })
    setEditingId(null); setBuilderError(''); setTitleError(''); setNotice('Template loaded. Enter the patient and individualized measure, target and deadline.'); setPage('goal-entry')
  }
  const saveGroups = async () => {
    if (!dataVisible) { setGroupError('Load Goals data before saving.'); return }
    const normalized = templateGroups.map(group => ({ ...group, title:group.title.trim(), goals:group.goals.map(goal => ({ ...goal, title:goal.title.trim() })) }))
    if (normalized.some(group => !group.title || group.title.length > 160 || group.goals.some(goal => !goal.title || goal.title.length > 500))) { setGroupError('Enter a title for every group and a name for every goal. Titles: up to 160 characters; goals: up to 500.'); return }
    if (api && !groupsAvailable) { setGroupError('Template group storage is not available from this backend yet.'); return }
    if (!startSave()) return
    setGroupsSaving(true); setGroupNotice(''); setGroupError('')
    try {
      const result = api ? await api.saveTemplateGroups(normalized, groupsRevision) : null
      const saved = result ? result.templateGroups : normalized
      if (result) setGroupsRevision(result.templateGroupsRevision); else sessionTemplateGroups = cloneGroups(saved)
      setTemplateGroups(cloneGroups(saved)); setSavedGroups(cloneGroups(saved)); setGroupError(''); setGroupNotice(api ? 'Template groups saved successfully.' : 'Template groups saved for this session.')
    } catch (error) { setGroupError(error?.status === 409 ? 'Template groups changed on the server. Your draft is still here; copy it before reloading, then review the latest version.' : (error?.message || 'Could not save template groups. Your changes are still here.')) } finally { setGroupsSaving(false); endSave() }
  }
  const saveGoal = async event => {
    event.preventDefault()
    if (!dataVisible) { setBuilderError('Load Goals data before saving.'); return }
    if (!selectedStatements.length) { setTitleError('Select at least one goal from the saved template list.'); return }
    if (!draft.patientId || !draft.patientName || patientQuery !== draft.patientName) { setBuilderError('Search for and select a patient from the results.'); return }
    const required = ['patientId', 'patientName', 'title', 'measure', 'target', 'deadline']
    if (required.some(key => !String(draft[key] ?? '').trim())) { setBuilderError('Complete the required patient and SMART goal fields.'); return }
    if (!Number.isFinite(Number(draft.target)) || (String(draft.baseline).trim() !== '' && !Number.isFinite(Number(draft.baseline)))) { setBuilderError('Target and baseline must be valid numbers.'); return }
    const trimmed = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]))
    if (!/^-?\d+$/.test(trimmed.patientId) || !Number.isSafeInteger(Number(trimmed.patientId))) { setBuilderError('Patient ID must be a valid integer.'); return }
    trimmed.patientId = String(Number(trimmed.patientId))
    const match = goals.find(goal => goal.patientId === trimmed.patientId && goal.id !== editingId)
    if (!api && match && match.patientName.toLowerCase() !== trimmed.patientName.toLowerCase()) { setBuilderError('This patient ID is already used with a different patient name. Check the patient details.'); return }
    // The progress series is meaningful only for the same patient and measurement.
    const original = goals.find(goal => goal.id === editingId)
    if (original && progress.some(entry => entry.goalId === editingId) && (original.patientId !== trimmed.patientId || original.measure !== trimmed.measure || original.unit !== trimmed.unit)) { setBuilderError('Patient ID, measure and unit cannot be changed after progress has been recorded. Create a new goal instead.'); return }
    const id = editingId || makeId()
    const { goalTitles:previousGoalTitles, ...goalFields } = trimmed
    const goal = { ...goalFields, ...((supportsGoalTitles || selectedStatements.length > 1 || previousGoalTitles !== undefined) ? { goalTitles:selectedStatements } : {}), patientId: match?.patientId || trimmed.patientId, patientName: api ? trimmed.patientName : (match?.patientName || trimmed.patientName), id, createdAt: original?.createdAt || new Date().toISOString() }
    if (goal.customForm?.fields?.length) { setResponseDialog({ mode:'edit', goal }); return }
    try { await commitGoal(goal, null) } catch { /* error is shown below the form */ }
  }
  const commitGoal = async (goal, response) => {
    if (!dataVisible) throw new Error('Load Goals data before saving.')
    if (!startSave()) throw new Error('A save is already in progress.')
    try {
      const submitted = { ...goal, customForm: goal.customForm || null, customResponse:response }
      const saved = api ? (editingId ? await api.updateGoal(submitted) : await api.createGoal(submitted)) : submitted
      setGoals(current => editingId ? current.map(item => item.id === goal.id ? saved : item) : [saved, ...current])
      setPlanPatient({ id:String(saved.patientId), name:saved.patientName, dob:patientDob }); setPlanQuery(saved.patientName); setSelectedGoalId(saved.id); setNotice(api ? (editingId ? 'Goal updated.' : 'Goal added.') : (editingId ? 'Goal updated for this session.' : 'Goal added for this session.')); setResponseDialog(null); resetDraft(); setPage('list')
    } catch (error) { const message = error?.status === 409 ? 'This goal changed on the server. Your draft is still here; copy it before reloading and review the latest goal.' : (error?.message || 'Could not save the goal. Your changes are still here.'); setBuilderError(message); throw new Error(message) } finally { endSave() }
  }
  const openProgress = goal => { setSelectedGoalId(goal.id); setProgressDraft(blankProgress()); setProgressError(''); setNotice(''); setPage('progress') }
  const saveProgress = async event => {
    event.preventDefault()
    if (!dataVisible) { setProgressError('Load Goals data before saving.'); return }
    if (!selectedGoal) { setProgressError('Select a goal first.'); return }
    if (!progressDraft.date || String(progressDraft.value).trim() === '' || !Number.isFinite(Number(progressDraft.value))) { setProgressError('Enter a date and a valid numeric value.'); return }
    if (!startSave()) return
    try {
      const entry = { ...progressDraft, value: progressDraft.value.trim(), notes: progressDraft.notes.trim(), id: makeId(), goalId: selectedGoal.id, createdAt: new Date().toISOString() }
      const saved = api ? await api.addProgress(entry) : entry
      if (saved.goalId !== entry.goalId) throw new Error('Server returned progress for a different goal; reload the workspace.')
      setProgress(current => [saved, ...current])
      setProgressDraft(blankProgress()); setProgressError(''); setNotice(api ? 'Progress entry added.' : 'Progress entry added for this session.')
    } catch (error) { setProgressError(error?.message || 'Could not save progress. Your entry is still here.') } finally { endSave() }
  }
  const unavailable = () => <div className='goals-data-unavailable' role={loadState === 'error' || refreshError ? 'alert' : 'status'}>
    <strong>{loadState === 'loading' || refreshing ? 'Loading data…' : 'Goals data could not be loaded'}</strong>
    {(loadState === 'error' || refreshError) && <><span>{loadState === 'error' ? loadError : refreshError}</span><button type='button' className='goals-btn goals-btn--secondary' onClick={refreshList}>Retry</button></>}
  </div>
  return <main className='goals-page'><fieldset className='goals-work-area' disabled={saving} aria-busy={saving}><div className='goals-shell'>
    <header className='goals-header'><div><h1>Goals & care plans</h1><p>Keep patient-centered outcomes and the care team aligned.</p></div><button type='button' className='goals-btn goals-btn--primary' onClick={newGoal}><Icon name='plus' size={16}/> New goal</button></header>
    {saving && <div className='goals-session-banner' role='status'><Icon name='info' size={16}/><span>{refreshing ? 'Refreshing data…' : 'Saving…'}</span></div>}
    <section className='goals-stats' aria-label='Goal summary'><Stat icon='target' tone='teal' label='Total goals' value={dataVisible ? goals.length : '—'} hint={dataVisible ? (api ? 'Loaded goals' : 'In this session') : 'Data unavailable'}/><Stat icon='activity' tone='amber' label='Active goals' value={dataVisible ? activeCount : '—'} hint={dataVisible ? 'Planned, in progress, on hold' : 'Data unavailable'}/><Stat icon='check' tone='mint' label='Achieved' value={dataVisible ? goals.filter(goal => goal.status === 'achieved').length : '—'} hint={dataVisible ? 'Marked by care team' : 'Data unavailable'}/><Stat icon='user' tone='blue' label='Patients' value={dataVisible ? patients.length : '—'} hint={dataVisible ? (api ? 'With loaded goals' : 'With goals in this session') : 'Data unavailable'}/></section>
    <div className='goals-workspace'><nav className='goals-nav' aria-label='Goals pages'>{NAV.filter(item => item.id !== 'goal-entry' || page === 'goal-entry').map(item => <button type='button' key={item.id} className={page === item.id ? 'is-active' : ''} aria-current={page === item.id ? 'page' : undefined} onClick={() => { if (item.id !== 'goal-entry') { setNotice(''); setPage(item.id) } }}><Icon name={item.icon} size={16}/>{item.label}</button>)}</nav>
    <div className='goals-content'>
      {notice && <div className='goals-notice' role='status'><Icon name='check' size={16}/>{notice}<button type='button' onClick={() => setNotice('')} aria-label='Dismiss notification'>×</button></div>}
      {page === 'list' && <><PageHead title='Goal list' action={<div className='goals-list-actions'>{refreshButton()}<button className='goals-btn goals-btn--secondary' type='button' onClick={() => setPage('templates')}><Icon name='layers' size={15}/> Explore templates</button></div>}/>
                <div className='goals-toolbar'><label className='goals-search'><Icon name='search' size={16}/><span className='goals-sr-only'>Search goals</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder='Search goals, patients or problems'/></label><label><span className='goals-sr-only'>Filter by patient</span><select value={patientFilter} onChange={event => setPatientFilter(event.target.value)}><option value='all'>All patients</option>{dataVisible && patients.map(patient => <option value={patient.id} key={patient.id}>{patient.name} · {patient.id}</option>)}</select></label><label><span className='goals-sr-only'>Filter by status</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value='all'>All statuses</option>{GOAL_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}</select></label></div>
        <div className='goals-list-heading'><strong>All goals</strong><span>{dataVisible ? `${filtered.length} ${filtered.length === 1 ? 'goal' : 'goals'}` : '—'}</span></div>
        {!dataVisible ? unavailable() : !filtered.length ? <Empty title={goals.length ? 'No goals match your filters' : 'Start with a patient-centered goal'}>{goals.length ? 'Try another patient, status or search term.' : 'Create a SMART goal from scratch or choose a template to get started.'}</Empty> : <div className='goals-list'>{filtered.map(goal => <article className='goals-card' key={goal.id}><div className='goals-card-icon'><Icon name='target' size={18}/></div><div className='goals-card-main'><div className='goals-card-title'><h3>{goal.title}</h3><Status value={goal.status}/></div><GoalTitleList goal={goal}/><p>{goal.patientName} <span>·</span> Patient ID {goal.patientId}{goal.category ? ` · ${goal.category}` : ''}</p><div className='goals-card-meta'><span><Icon name='trend' size={13}/>{goal.measure}: {comparatorLabel(goal.comparator)} {goal.target} {goal.unit}</span><span><Icon name='clock' size={13}/>Due {dateLabel(goal.deadline)}</span></div></div><div className='goals-card-actions'><button type='button' className='goals-btn goals-btn--quiet' onClick={() => editGoal(goal)}><Icon name='edit' size={14}/> Edit</button><button type='button' className='goals-btn goals-btn--secondary' onClick={() => openProgress(goal)}>Progress <Icon name='arrow' size={14}/></button></div></article>)}</div>}
      </>}
      {page === 'templates' && <><PageHead title='Goal templates' action={refreshButton(refreshTemplates, groupsDirty)}/>
        {groupsDirty && <p className='goals-refresh-hint'>Save template changes before refreshing.</p>}
        <section className='goal-groups-section' aria-label='Reusable goal groups'>
          <div className='goal-groups-heading'><div><h3>Goal titles and statements</h3><p>Organize reusable statements by title. {api ? 'Save requires backend template group support.' : 'Saved groups last until the app is refreshed.'}</p></div><button type='button' className='goals-btn goals-btn--primary' onClick={addGroup} data-goals-add-title disabled={!dataVisible || (api && !groupsAvailable)}>+ Add title</button></div>
          {dataVisible && api && !groupsAvailable && <div className='goals-error' role='status'>The backend has not enabled template group storage yet. Starter templates remain available.</div>}
          <div className='goal-groups-search'><label><span className='goals-sr-only'>Search titles</span><input aria-label='Search titles' value={titleSearch} onChange={event => setTitleSearch(event.target.value)} placeholder='Search titles'/></label><label><span className='goals-sr-only'>Search goals</span><input aria-label='Search goals' value={goalSearch} onChange={event => setGoalSearch(event.target.value)} placeholder='Search goals'/></label></div>
          {!dataVisible ? unavailable() : !templateGroups.length && <p className='goals-muted'>No custom titles yet. Add a title, then add reusable goal statements.</p>}
          {dataVisible && templateGroups.filter(group => group.title.toLowerCase().includes(titleSearch.trim().toLowerCase()) && (!goalSearch.trim() || group.goals.some(goal => goal.title.toLowerCase().includes(goalSearch.trim().toLowerCase())))).map((group, groupIndex) => <article className='goal-group' key={group.id}>
            <div className='goal-group-head'><label className='goal-group-title'><span className='goals-sr-only'>Title {groupIndex + 1}</span><input aria-label={`Title ${groupIndex + 1}`} value={group.title} maxLength={160} placeholder='Enter title, e.g. Activity' onChange={event => { const value = event.target.value; updateGroup(group.id, current => ({ ...current, title:value })) }}/></label><button type='button' className='goals-btn goals-btn--secondary' onClick={() => addGroupGoal(group.id)}>+ New goal</button><button type='button' className='goals-btn goals-btn--quiet' aria-label={`Remove title ${group.title || groupIndex + 1}`} onClick={() => removeGroup(group.id)}>Remove title</button></div>
            <div className='goal-group-rows'>{group.goals.map((goal, index) => ({goal, index})).filter(({goal}) => goal.title.toLowerCase().includes(goalSearch.trim().toLowerCase())).map(({goal,index}) => <div className='goal-group-row' key={goal.id}><span className='goal-group-number'>{index + 1}</span><label><span className='goals-sr-only'>{`Goal ${index + 1} for ${group.title || 'untitled group'}`}</span><input aria-label={`Goal ${index + 1} for ${group.title || 'untitled group'}`} value={goal.title} maxLength={500} placeholder='Enter a reusable goal statement' onChange={event => { const value = event.target.value; updateGroup(group.id, current => ({ ...current, goals:current.goals.map(item => item.id === goal.id ? { ...item, title:value } : item) })) }}/></label><button type='button' className='goals-link' onClick={() => useGroupGoal(group,goal)}>Use goal</button><button type='button' className='goal-group-remove' aria-label={`Remove goal ${index + 1} from ${group.title || 'untitled group'}`} onClick={() => removeGroupGoal(group.id,goal.id)}>×</button></div>)}</div>
          </article>)}
          {groupError && <div className='goals-error goal-groups-feedback-error' role='alert'>{groupError}</div>}
          <div className='goal-groups-footer'><div className='goal-groups-feedback' aria-live='polite'>{groupNotice ? <span className={groupsDirty ? 'goal-groups-feedback--draft' : 'goal-groups-feedback--success'}><Icon name={groupsDirty ? 'info' : 'check'} size={15}/>{groupNotice}</span> : <span>{groupsDirty ? 'Unsaved changes' : 'No unsaved changes'}</span>}</div><button type='button' className='goals-btn goals-btn--primary' onClick={saveGroups} disabled={groupsSaving || !dataVisible || !groupsDirty || (api && !groupsAvailable)}>{groupsSaving ? <><span className='goals-saving-spinner' aria-hidden='true'/> Saving…</> : 'Save groups'}</button></div>
        </section>
        <h3 className='goal-starters-heading'>Starter templates</h3><div className='goals-templates'>{[...(dataVisible ? customTemplates : []), ...GOAL_TEMPLATES].map(template => <article className='goals-template' key={template.id}><span className={`goals-template-icon goals-tone--${template.color || 'teal'}`}><Icon name={template.icon || 'layers'}/></span><span className='goals-template-tag'>{template.custom ? 'CUSTOM' : 'TEMPLATE'}</span><h3>{template.title}</h3><p>{template.description}</p><div className='goal-template-actions'><button type='button' onClick={() => fromTemplate(template)}>Use template <Icon name='arrow' size={15}/></button></div></article>)}</div></>}
      {page === 'goal-entry' && <><PageHead title={editingId ? 'Edit goal' : 'Create goal'} action={<div className='goals-list-actions'>{refreshButton()}<button type='button' className='goals-btn goals-btn--quiet' onClick={() => { setPage('list'); setNotice('') }}><Icon name='back' size={15}/> Back to list</button></div>}/>
        {!dataVisible && unavailable()}
        <form onSubmit={saveGoal} onInvalidCapture={() => { if (!selectedStatements.length) setTitleError('Select at least one goal from the saved template list.') }} className='goals-builder'>
          <section className='goals-form-section'><div className='goals-section-heading'><span>01</span><div><h3>Patient & goal</h3><p>Identify who this goal is for and what matters to them.</p></div></div><div className='goals-form-grid'><div className='goals-span-2'><PatientSearch api={api} query={patientQuery} selected={draft.patientId && draft.patientName ? { id:draft.patientId, name:draft.patientName, dob:patientDob } : null} onQueryChange={value => { setPatientQuery(value); setPatientDob(''); setDraft(current => ({ ...current, patientId:'', patientName:'' })); setBuilderError('') }} onSelect={patient => { setPatientQuery(patient.name); setPatientDob(patient.dob || ''); setDraft(current => ({ ...current, patientId:String(patient.id), patientName:patient.name })); setBuilderError('') }}/></div><GoalTitleSelector title={draft.title} selected={selectedStatements} groups={savedGroups} search={goalTitleSearch} onSearchChange={setGoalTitleSearch} onToggle={changeStatement} error={titleError} originalTitle={editingId ? goals.find(goal => goal.id === editingId)?.title : ''}/><Field label='Category' name='category' value={draft.category} onChange={updateDraft} placeholder='e.g. Diabetes or recovery'/><div className='goals-span-2'><Field label='Patient-centered outcome' name='description' value={draft.description} onChange={updateDraft} type='textarea' placeholder='Describe the goal in the patient’s own terms'/></div></div></section>
          <section className='goals-form-section'><div className='goals-section-heading'><span>02</span><div><h3>Make it measurable</h3><p>Set an individualized measure, numeric target and deadline.</p></div></div><div className='goals-form-grid'><Field label='Measure' name='measure' value={draft.measure} onChange={updateDraft} required placeholder='e.g. Days of activity per week'/><Field label='Target direction' name='comparator' value={draft.comparator} onChange={updateDraft} options={GOAL_COMPARATORS}/><Field label='Target value' name='target' type='number' step='any' value={draft.target} onChange={updateDraft} required placeholder='Enter agreed target'/><Field label='Unit' name='unit' value={draft.unit} onChange={updateDraft} placeholder='e.g. days/week or mmHg'/><Field label='Baseline value' name='baseline' type='number' step='any' value={draft.baseline} onChange={updateDraft} placeholder='Optional'/><Field label='Target deadline' name='deadline' type='date' value={draft.deadline} onChange={updateDraft} required/><Field label='Goal status' name='status' value={draft.status} onChange={updateDraft} options={GOAL_STATUSES}/></div></section>
          <section className='goals-form-section'><div className='goals-section-heading'><span>03</span><div><h3>Connect the care plan</h3><p>Document the linked problem, intervention and responsibilities.</p></div></div><div className='goals-form-grid'><Field label='Linked problem' name='problem' value={draft.problem} onChange={updateDraft} placeholder='Describe the related problem'/><Field label='Responsible team member' name='responsible' value={draft.responsible} onChange={updateDraft} placeholder='Name or role'/><div className='goals-span-2'><Field label='Linked intervention' name='intervention' value={draft.intervention} onChange={updateDraft} type='textarea' placeholder='What will the care team do?'/></div><Field label='Patient tasks' name='patientTask' value={draft.patientTask} onChange={updateDraft} type='textarea' placeholder='Agreed patient actions'/><Field label='Caregiver tasks' name='caregiverTask' value={draft.caregiverTask} onChange={updateDraft} type='textarea' placeholder='Agreed caregiver actions, if applicable'/></div></section>
          {draft.customForm?.fields?.length > 0 && <section className='goals-form-section'><div className='goals-section-heading'><span>04</span><div><h3>Custom goal form</h3><p>When you save, complete the custom goal form fields.</p></div></div><strong>{draft.customForm.name}</strong></section>}
          {builderError && <div className='goals-error' role='alert'>{builderError}</div>}<div className='goals-form-actions'><button className='goals-btn goals-btn--quiet' type='button' onClick={() => { resetDraft(); setPage('list') }}>Cancel</button><button className='goals-btn goals-btn--primary' type='submit' disabled={!dataVisible} onClick={() => { if (!selectedStatements.length) setTitleError('Select at least one goal from the saved template list.') }}><Icon name='check' size={16}/>{editingId ? 'Update goal' : 'Add goal'}</button></div>
        </form></>}
      {page === 'care-plan' && <><PageHead title='Care plan' action={refreshButton()}/>
        <div className='goals-care-search'><PatientSearch api={api} query={planQuery} selected={planPatient} onQueryChange={value => { setPlanQuery(value); setPlanPatient(null) }} onSelect={patient => { setPlanPatient({ ...patient, id:String(patient.id) }); setPlanQuery(patient.name) }}/></div>
        {!dataVisible ? unavailable() : !planPatient ? <Empty icon='plan' title='Select a patient' action={!goals.length ? <button className='goals-btn goals-btn--primary' type='button' onClick={newGoal}>Create a goal</button> : undefined}>Search for and select a patient to view their care plan.</Empty> : !planGoals.length ? <Empty icon='plan' title='No goals for this patient' action={<button className='goals-btn goals-btn--primary' type='button' onClick={() => { resetDraft(); setDraft({ ...blankGoal(), patientId:String(planPatient.id), patientName:planPatient.name }); setPatientQuery(planPatient.name); setPatientDob(planPatient.dob || ''); setNotice(''); setPage('goal-entry') }}>Create a goal</button>}>No goals are available for the selected patient.</Empty> : <><div className='goals-care-intro'><div><span className='goals-care-avatar'><Icon name='user' size={18}/></span><div><small>PATIENT CARE PLAN</small><strong>{planGoals[0]?.patientName || planPatient.name}</strong><span>Patient ID {planPatient.id} · {planGoals.length} {planGoals.length === 1 ? 'goal' : 'goals'}</span></div></div><span className='goals-chip'>{api ? 'API mode' : 'Session preview'}</span></div><div className='goals-plan-list'>{planGoals.map(goal => <article className='goals-plan-card' key={goal.id}><div className='goals-plan-title'><div><h3>{goal.title}</h3><p>{goal.measure}: {comparatorLabel(goal.comparator)} {goal.target} {goal.unit} · due {dateLabel(goal.deadline)}</p></div><Status value={goal.status}/></div><GoalTitleList goal={goal}/>{goal.description && <p className='goals-outcome'>{goal.description}</p>}<div className='goals-plan-grid'>{[['Linked problem', goal.problem], ['Intervention', goal.intervention], ['Responsible team member', goal.responsible], ['Patient tasks', goal.patientTask], ['Caregiver tasks', goal.caregiverTask]].map(([label, value]) => <div key={label}><small>{label}</small><p>{value || 'Not documented'}</p></div>)}</div>{goal.customForm?.fields?.length > 0 && <div className='goal-custom-summary'><small>CUSTOM GOAL RESPONSES</small><p><button type='button' className='goals-link' onClick={() => setResponseDialog({ mode:'view', goal })}>View goal form responses</button></p></div>}<div className='goals-plan-actions'><button type='button' className='goals-link' onClick={() => editGoal(goal)}>Edit goal <Icon name='arrow' size={13}/></button><button type='button' className='goals-link' onClick={() => openProgress(goal)}>View progress <Icon name='arrow' size={13}/></button></div></article>)}</div></>}
        <div className='goals-integration'><span><Icon name='lock' size={16}/></span><div><strong>Sharing & interoperability</strong><p>Patient and caregiver sharing and outcome reporting require backend integration. They are not available in this preview.</p></div></div>
      </>}
      {page === 'progress' && <><PageHead title='Progress tracking' action={refreshButton()}/>
        {!dataVisible ? unavailable() : !goals.length ? <Empty icon='trend' title='No goals to track' action={<button className='goals-btn goals-btn--primary' type='button' onClick={newGoal}>Create a goal</button>}>Create a goal before adding a progress entry.</Empty> : <><div className='goals-selector'><label htmlFor='goals-progress-goal'>Select a goal</label><select id='goals-progress-goal' value={selectedGoalId} onChange={event => { setSelectedGoalId(event.target.value); setProgressError(''); setProgressDraft(blankProgress()) }}><option value=''>Choose a goal</option>{goals.map(goal => <option key={goal.id} value={goal.id}>{goal.patientName} · {goal.title} · {goal.patientId}</option>)}</select></div>
          {!selectedGoal ? <Empty icon='trend' title='Select a goal'>Choose a goal to see the trend and record progress.</Empty> : <div className='goals-progress-layout'><div className='goals-progress-main'><div className='goals-selected-goal'><span className='goals-selected-icon'><Icon name='target' size={18}/></span><div><small>{selectedGoal.patientName} · {selectedGoal.patientId}</small><strong>{selectedGoal.title}</strong><span>Target: {comparatorLabel(selectedGoal.comparator)} {selectedGoal.target} {selectedGoal.unit} by {dateLabel(selectedGoal.deadline)}</span></div><Status value={selectedGoal.status}/></div><GoalTitleList goal={selectedGoal}/><ProgressChart entries={selectedEntries} measure={selectedGoal.measure} unit={selectedGoal.unit}/><div className='goals-entries'><div className='goals-list-heading'><strong>Progress entries</strong><span>{selectedEntries.length} recorded</span></div>{!selectedEntries.length ? <p className='goals-muted'>No entries yet.</p> : [...selectedEntries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).map(entry => <div className='goals-entry' key={entry.id}><div><strong>{entry.value} {selectedGoal.unit}</strong><span>{dateLabel(entry.date)} · {entry.source}</span>{entry.notes && <p>{entry.notes}</p>}</div></div>)}</div></div>
            <form className='goals-progress-form' onSubmit={saveProgress}><h3>Record progress</h3><p>Enter an observed or patient-reported value. Device values are entered manually in this preview.</p><Field label='Date' name='progress-date' type='date' value={progressDraft.date} required onChange={event => { setProgressDraft(current => ({ ...current, date: event.target.value })); setProgressError('') }}/><Field label={`Value${selectedGoal.unit ? ` (${selectedGoal.unit})` : ''}`} name='progress-value' type='number' step='any' value={progressDraft.value} required onChange={event => { setProgressDraft(current => ({ ...current, value: event.target.value })); setProgressError('') }}/><Field label='Source' name='progress-source' value={progressDraft.source} options={PROGRESS_SOURCES} onChange={event => setProgressDraft(current => ({ ...current, source: event.target.value }))}/><Field label='Notes' name='progress-notes' type='textarea' value={progressDraft.notes} onChange={event => setProgressDraft(current => ({ ...current, notes: event.target.value }))} placeholder='Context or comments'/>{progressError && <div className='goals-error' role='alert'>{progressError}</div>}<button type='submit' className='goals-btn goals-btn--primary'><Icon name='plus' size={15}/> Add progress</button></form></div>}
        </>}
      </>}
    </div></div>
  </div></fieldset>{confirmRemoval && <ConfirmRemovalDialog type={confirmRemoval.type} onCancel={() => setConfirmRemoval(null)} onConfirm={confirmRemove} />}{responseDialog && <GoalResponseModal form={responseDialog.goal.customForm} response={responseDialog.goal.customResponse || {}} readOnly={responseDialog.mode === 'view'} onClose={() => setResponseDialog(null)} onSave={responseDialog.mode === 'edit' ? response => commitGoal(responseDialog.goal, response) : undefined} />}</main>
}
