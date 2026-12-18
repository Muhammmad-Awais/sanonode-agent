import { Alert, Dialog, Field, FormGrid, Icon } from '/src/components/sn'
import { Avatar, Progress, StatusPill, TriggerChip, formatDateTime, personLabel, timeAgo } from '../taskUi'

/**
 * Task dialog: form on the left, a context panel on the right (status,
 * activity timeline from the audit fields, sub-tasks with quick resolve).
 * Fields = the `Tasks` schema, nothing invented.
 */
export default function TaskForm({
  mode, form, errors, onChange, onSubmit, onCancel, onReset, onResolveToggle, banner, saving, dirty,
  users, usersLoading, parentOptions, canAssign = true, canDelete = false, onDelete,
  /* context panel */
  subtasks = [], parentTask = null, onOpenTask, onResolveTask, onAddSubtask, busyId
}) {
  const errorCount = Object.keys(errors || {}).length
  const isSub = Number(form.parentId) > 0
  const title = mode === 'create' ? (isSub ? 'New sub-task' : 'New task') : form.taskName || 'Edit task'
  const assignOptions = users.map(user => ({ value: String(user.id), label: user.role ? `${user.name} · ${user.role}` : user.name }))
  const assignee = users.find(user => String(user.id) === String(form.userId))

  const fields = [
    { name: 'taskName', label: 'Task Name', type: 'text', required: true, maxLength: 200, placeholder: 'Enter Task Name' },
    { name: 'userId', label: 'Assign To', type: 'select', required: true, options: assignOptions, placeholder: usersLoading ? 'Loading users…' : 'Select a user', isSearchable: true, isClearable: false, half: true, disabled: !canAssign },
    { name: 'parentId', label: 'Parent Task', type: 'select', options: [{ value: '', label: 'None (top-level task)' }, ...parentOptions], placeholder: 'None', isSearchable: true, isClearable: false, half: true },
    { name: 'triggerBy', label: 'Triggered By', type: 'text', maxLength: 60, placeholder: 'Enter trigger (default: your name)', half: true, disabled: mode === 'edit' && Boolean(form.triggerBy) },
    { name: 'description', label: 'Description', type: 'textarea', rows: 5, maxLength: 1000, placeholder: 'Enter Description' }
  ]

  const handleChange = (name, value) => {
    if (name === 'userId') {
      const user = users.find(item => String(item.id) === String(value))
      onChange('userId', value)
      onChange('assignTo', user ? user.name : '')
      return
    }
    onChange(name, value)
  }

  const timeline = mode === 'edit' ? [
    form.createdDate ? { icon: 'plus', text: <>Created by <b>{personLabel(form.createdBy) || 'unknown'}</b></>, when: form.createdDate } : null,
    form.updatedDate ? { icon: 'edit', text: <>Updated by <b>{personLabel(form.updatedBy) || 'unknown'}</b></>, when: form.updatedDate } : null,
    form.resolved ? { icon: 'check', text: <>Marked <b>resolved</b></>, when: form.resolveDate || form.updatedDate, tone: 'ok' } : null
  ].filter(Boolean).sort((a, b) => new Date(b.when || 0) - new Date(a.when || 0)) : []

  const subsDone = subtasks.filter(sub => sub.resolved).length

  return (
    <Dialog
      title={title}
      subtitle={mode === 'edit'
        ? <><strong>Task ID</strong> {form.id}{parentTask ? <> · sub-task of <button type="button" className="task-link" onClick={() => onOpenTask?.(parentTask)}>#{parentTask.id} {parentTask.taskName}</button></> : null}</>
        : isSub && parentTask ? <>Will be listed under <strong>#{parentTask.id} {parentTask.taskName}</strong>.</> : 'Assign it to a user; they will see it under their tasks.'}
      onClose={onCancel}
      busy={saving}
      size="xl"
      panelClassName="sn-dialog__panel--task"
      labelledBy="task-dialog-title"
    >
      <form className="task-form" noValidate onSubmit={event => { event.preventDefault(); onSubmit() }} onKeyDown={event => { if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault() }}>
        <div className="sn-dialog__body task-form__body">
          <div className="task-form__main">
            {banner ? <Alert tone={banner.tone} className="mb-3">{banner.text}</Alert> : null}
            {errorCount > 0 ? <Alert tone="error" className="mb-3" detail="Fix the highlighted fields, then save again.">{errorCount === 1 ? 'One field needs attention.' : `${errorCount} fields need attention.`}</Alert> : null}
            <FormGrid>
              {fields.map(field => (
                <Field key={field.name} idPrefix="task-field-" field={field} value={form[field.name] ?? ''} error={errors[field.name]} onChange={handleChange} disabled={saving || field.disabled} />
              ))}
            </FormGrid>
          </div>

          <aside className="task-form__side" aria-label="Task context">
            <section className={`task-side__card task-side__status${form.resolved ? ' is-done' : ''}`}>
              <div className="d-flex align-items-center justify-content-between gap-2">
                <StatusPill resolved={Boolean(form.resolved)} />
                {mode === 'edit' ? (
                  <button type="button" className={`btn btn-sm d-flex align-items-center gap-1 ${form.resolved ? 'btn-outline-light' : 'btn-primary'}`} onClick={onResolveToggle} disabled={saving}>
                    <Icon icon={form.resolved ? 'refresh' : 'check'} size={14} /> {form.resolved ? 'Reopen' : 'Mark resolved'}
                  </button>
                ) : null}
              </div>
              <dl className="task-side__facts">
                <div><dt>Assignee</dt><dd className="d-flex align-items-center gap-2"><Avatar name={form.assignTo || assignee?.name} size="sm" />{form.assignTo || assignee?.name || <span className="text-muted">Not set</span>}</dd></div>
                <div><dt>Triggered by</dt><dd><TriggerChip value={form.triggerBy} /></dd></div>
                {mode === 'edit' && form.resolved ? <div><dt>Resolved</dt><dd>{formatDateTime(form.resolveDate) || '—'}</dd></div> : null}
              </dl>
            </section>

            {mode === 'edit' ? (
              <section className="task-side__card">
                <header className="task-side__head"><h3>Sub-tasks</h3>{subtasks.length ? <Progress done={subsDone} total={subtasks.length} compact /> : null}</header>
                {subtasks.length ? (
                  <ul className="task-side__subs">
                    {subtasks.map(sub => (
                      <li key={sub.id} className={sub.resolved ? 'is-done' : ''}>
                        <button type="button" className={`task-side__check${sub.resolved ? ' is-done' : ''}`} onClick={() => onResolveTask?.(sub)} disabled={saving || busyId === sub.id} title={sub.resolved ? 'Reopen' : 'Mark resolved'} aria-label={`${sub.resolved ? 'Reopen' : 'Resolve'} ${sub.taskName}`}>
                          {sub.resolved ? <Icon icon="check" size={12} /> : null}
                        </button>
                        <button type="button" className="task-side__sub-name" onClick={() => onOpenTask?.(sub)}>{sub.taskName}</button>
                        <Avatar name={sub.assignTo} size="xs" />
                      </li>
                    ))}
                  </ul>
                ) : <p className="task-side__empty">No sub-tasks yet.</p>}
                {onAddSubtask ? <button type="button" className="btn btn-outline-light btn-sm d-flex align-items-center gap-1 mt-2" onClick={onAddSubtask} disabled={saving}><Icon icon="plus" size={14} /> Add sub-task</button> : null}
              </section>
            ) : null}

            {timeline.length ? (
              <section className="task-side__card">
                <header className="task-side__head"><h3>Activity</h3></header>
                <ol className="task-timeline">
                  {timeline.map((item, index) => (
                    <li key={index} className={item.tone ? `is-${item.tone}` : ''}>
                      <span className="task-timeline__dot" aria-hidden="true"><Icon icon={item.icon} size={11} /></span>
                      <div><div>{item.text}</div><small title={formatDateTime(item.when)}>{timeAgo(item.when)} · {formatDateTime(item.when)}</small></div>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
          </aside>
        </div>

        <div className="sn-dialog__foot">
          <div className="d-flex align-items-center gap-3">
            {dirty ? <span className="sn-dirty"><span className="sn-dirty__dot" aria-hidden="true" />Unsaved changes</span> : <span className="sn-card__hint">No unsaved changes</span>}
            {mode === 'edit' && canDelete && onDelete ? <button type="button" className="btn btn-link text-danger p-0" onClick={onDelete} disabled={saving}>Delete task</button> : null}
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onReset} disabled={saving || !dirty}><Icon icon="refresh" size={15} />Reset</button>
            <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary d-flex align-items-center gap-2" disabled={saving}>
              {saving ? <><span className="spinner-border spinner-border-sm" aria-hidden="true" />Saving…</> : <><Icon icon="save" size={15} />{mode === 'create' ? 'Create Task' : 'Save changes'}</>}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}
