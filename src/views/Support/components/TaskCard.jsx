import { useMemo, useState } from 'react'
import { Calendar, CheckSquare, ChevronDown, ExternalLink, UserCheck } from 'react-feather'
import { isClosedStatus, priorityTone, statusLabel, statusTone } from '../supportApi'

/**
 * Task inside a chat.
 *   <TaskCard>   the bubble for a `messageType: "task"` message — status dropdown,
 *                assignee (users only), priority, due date, "Reassign", "Open task".
 *   <TaskFields> the create form (used by the New Conversation dialog and the
 *                composer's "Create task" panel). Status is always Open on create.
 */

const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?'
const fmtDate = d => { const x = new Date(d); return Number.isNaN(x) ? '' : x.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) }
const fmtTime = d => { const x = new Date(d); return Number.isNaN(x) ? '' : x.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
const dueInfo = (dueDate, closed) => {
  if (!dueDate) return null
  const due = new Date(dueDate); if (Number.isNaN(due)) return null
  const days = Math.ceil((due.setHours(23, 59, 59, 999) - Date.now()) / 86_400_000)
  if (closed) return { text: fmtDate(dueDate), tone: '' }
  if (days < 0) return { text: `${fmtDate(dueDate)} · ${-days}d overdue`, tone: 'is-late' }
  if (days === 0) return { text: `${fmtDate(dueDate)} · today`, tone: 'is-soon' }
  if (days <= 3) return { text: `${fmtDate(dueDate)} · in ${days}d`, tone: 'is-soon' }
  return { text: fmtDate(dueDate), tone: '' }
}

export function TaskCard({ task, mine, myId, users = [], statuses = [], nameOf, pending, onStatus, onAssign }) {
  const [assigning, setAssigning] = useState(false)
  const closed = isClosedStatus(task.status)
  const assigneeName = task.assignedToName || nameOf?.(task.assignedToId) || (task.assignedToId ? `User #${task.assignedToId}` : '—')
  const creatorName = task.createdById === myId ? 'you' : (task.createdByName || nameOf?.(task.createdById) || '')
  const due = dueInfo(task.dueDate, closed)
  const canEdit = !pending && task.id > 0
  const userOptions = useMemo(() => users.filter(u => Number(u.id) !== Number(task.assignedToId)), [users, task.assignedToId])

  return (
    <div className={`tk-card is-${statusTone(task.status)}${mine ? ' is-mine' : ''}`}>
      <div className="tk-card__head"><CheckSquare size={13} /> TASK <span className="tk-card__id">#{task.id > 0 ? task.id : '…'}</span></div>
      <div className="tk-card__body">
        <div className={`tk-card__title${closed ? ' is-done' : ''}`}>{task.taskName || 'Untitled task'}</div>
        {task.description ? <div className="tk-card__desc">{task.description}</div> : null}
        <div className="tk-meta">
          <div>
            <div className="tk-meta__k">Status</div>
            <label className={`tk-status is-${statusTone(task.status)}`}>
              <i />
              <select value={task.status} disabled={!canEdit} onChange={e => onStatus?.(e.target.value)} aria-label="Task status">
                {(statuses.length ? statuses : [task.status]).map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                {statuses.length && !statuses.includes(task.status) ? <option value={task.status}>{statusLabel(task.status)}</option> : null}
              </select>
              <ChevronDown size={12} />
            </label>
          </div>
          <div>
            <div className="tk-meta__k">Assigned to</div>
            <div className="tk-meta__v"><span className="tk-av">{initials(assigneeName)}</span><span className="tk-ellip">{assigneeName}</span>{task.assignedToId === myId ? <small>(you)</small> : null}</div>
          </div>
          <div>
            <div className="tk-meta__k">Priority</div>
            <div className="tk-meta__v"><span className={`tk-pill is-${priorityTone(task.priority)}`}>{task.priority || 'Normal'}</span></div>
          </div>
          <div>
            <div className="tk-meta__k">{closed && task.resolveDate ? 'Resolved' : 'Due'}</div>
            <div className={`tk-meta__v ${closed ? '' : due?.tone || ''}`}>
              <Calendar size={12} />
              {closed && task.resolveDate ? `${fmtDate(task.resolveDate)} · ${fmtTime(task.resolveDate)}` : due?.text || 'No due date'}
            </div>
          </div>
        </div>
        {assigning ? (
          <div className="tk-assign">
            <UserCheck size={13} />
            <select autoFocus defaultValue="" onChange={e => { const u = users.find(x => String(x.id) === e.target.value); if (u) { onAssign?.(u); setAssigning(false) } }} aria-label="Re-assign to user">
              <option value="" disabled>Choose a staff user…</option>
              {userOptions.map(u => <option key={u.id} value={u.id}>{u.fullName || u.userName}</option>)}
            </select>
            <button type="button" className="tk-link" onClick={() => setAssigning(false)}>Cancel</button>
          </div>
        ) : null}
      </div>
      <div className="tk-card__foot">
        <span className="tk-card__by">{creatorName ? `Created by ${creatorName}` : 'Created'}{task.createdDate ? ` · ${fmtTime(task.createdDate)}` : ''}</span>
        {canEdit && !closed && users.length ? <button type="button" className="tk-link" onClick={() => setAssigning(v => !v)}>Reassign</button> : null}
        {task.id > 0 ? <a className="tk-link" href={`/tasks?id=${task.id}`} onClick={e => e.stopPropagation()}>Open task <ExternalLink size={11} /></a> : null}
      </div>
    </div>
  )
}

/** Blank task form value. */
export const EMPTY_TASK = { taskName: '', description: '', priority: 'Normal', dueDate: '', assignedToId: 0 }
export const taskErrors = t => ({ taskName: !String(t.taskName || '').trim() ? 'Enter a task name' : '', assignedToId: !Number(t.assignedToId) ? 'Choose who this task is assigned to' : '' })

/**
 * Create-task fields. `users` = staff list (assignee is ALWAYS a user; the
 * patient is only the subject of the conversation). `defaultAssignee` is the
 * chat colleague.
 */
export function TaskFields({ value, onChange, users = [], priorities = [], errors = {}, touched = {}, onBlur, compact = false, idPrefix = 'tk' }) {
  const set = (k, v) => onChange({ ...value, [k]: v })
  const err = k => (touched[k] ? errors[k] : '')
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className={`tk-form${compact ? ' is-compact' : ''}`}>
      <div className="tk-field">
        <label htmlFor={`${idPrefix}-name`}>Task name <span className="text-danger">*</span></label>
        <input id={`${idPrefix}-name`} className={`tk-input${err('taskName') ? ' is-invalid' : ''}`} value={value.taskName} maxLength={150} onChange={e => set('taskName', e.target.value)} onBlur={() => onBlur?.('taskName')} placeholder="Enter task name" autoFocus={compact} />
        {err('taskName') ? <div className="tk-err">{err('taskName')}</div> : null}
      </div>
      <div className="tk-field">
        <label htmlFor={`${idPrefix}-desc`}>Description</label>
        <textarea id={`${idPrefix}-desc`} className="tk-input" rows={compact ? 2 : 3} value={value.description} maxLength={1000} onChange={e => set('description', e.target.value)} placeholder="Enter details…" />
      </div>
      <div className="tk-grid">
        <div className="tk-field">
          <label htmlFor={`${idPrefix}-asg`}>Assigned to <span className="text-danger">*</span> <small>(staff user)</small></label>
          <select id={`${idPrefix}-asg`} className={`tk-input${err('assignedToId') ? ' is-invalid' : ''}`} value={value.assignedToId || ''} onChange={e => set('assignedToId', Number(e.target.value))} onBlur={() => onBlur?.('assignedToId')}>
            <option value="" disabled>Select a user</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.fullName || u.userName}</option>)}
          </select>
          {err('assignedToId') ? <div className="tk-err">{err('assignedToId')}</div> : null}
        </div>
        <div className="tk-field">
          <label htmlFor={`${idPrefix}-due`}>Due date</label>
          <input id={`${idPrefix}-due`} type="date" className="tk-input" min={today} value={value.dueDate || ''} onChange={e => set('dueDate', e.target.value)} />
        </div>
      </div>
      <div className="tk-field">
        <label>Priority</label>
        <div className="tk-prio" role="radiogroup" aria-label="Priority">
          {priorities.map(p => <button key={p} type="button" role="radio" aria-checked={value.priority === p} className={`tk-prio__opt is-${priorityTone(p)}${value.priority === p ? ' is-on' : ''}`} onClick={() => set('priority', p)}>{p}</button>)}
        </div>
      </div>
    </div>
  )
}

export default TaskCard
