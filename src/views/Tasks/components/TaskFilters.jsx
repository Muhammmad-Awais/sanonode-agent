import { useState } from 'react'
import { Field, FiltersBar, Icon } from '/src/components/sn'

/**
 * Same anatomy as the Provider/Practice bars: title row with the page
 * actions, a "Filters" accordion toggle, and shared Fields inside.
 * Only `assignee` goes to the server (GetTasks { userId }); the rest is
 * applied to the returned list on the client.
 */
export default function TaskFilters({ draft, onChange, onSubmit, onClear, loading, users, usersLoading, meId, resultCount, hasSearched, onRefresh, onNewTask }) {
  const [open, setOpen] = useState(true)
  const set = (name, value) => onChange({ ...draft, [name]: value })
  const empty = !draft.search && String(draft.assignee || '0') === '0' && draft.status === 'open' && !draft.triggerBy

  const assigneeOptions = [
    { value: '0', label: 'Everyone' },
    ...(meId ? [{ value: String(meId), label: 'Me' }] : []),
    ...users.filter(user => user.id !== meId).map(user => ({ value: String(user.id), label: user.role ? `${user.name} · ${user.role}` : user.name }))
  ]

  const primary = [
    { name: 'search', label: 'Task', type: 'text', maxLength: 120, placeholder: 'Enter task name or ID' },
    { name: 'assignee', label: 'Assigned To', type: 'select', options: assigneeOptions, isSearchable: true, isLoading: usersLoading },
    { name: 'status', label: 'Status', type: 'select', options: [{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }] },
    { name: 'triggerBy', label: 'Triggered By', type: 'text', maxLength: 60, placeholder: 'Enter trigger (e.g. Manual, Lab)' }
  ]

  const renderField = field => (
    <Field
      key={field.name}
      idPrefix="task-filter-"
      field={{ ...field, autoComplete: 'off', isClearable: false, isSearchable: Boolean(field.isSearchable) }}
      value={draft[field.name] ?? ''}
      onChange={set}
      disabled={field.type === 'select' ? loading || field.isLoading : false}
      guard={false}
    />
  )

  return (
    <div className="task-filters">
      <div className="sn-filters__head">
        <div className="sn-filters__title-block">
          <div className="sn-filters__title-row">
            <span className="sn-filters__title-icon" aria-hidden="true"><Icon icon="check" size={16} /></span>
            <h1 className="sn-filters__title">Tasks</h1>
          </div>
        </div>
        <div className="sn-filters__head-actions">
          <button type="button" className={`btn btn-outline-light d-flex align-items-center gap-2 task-filters__toggle${open ? ' is-open' : ''}`} onClick={() => setOpen(current => !current)} aria-expanded={open} aria-controls="task-filters-body" title={open ? 'Hide filters' : 'Show filters'}>
            <Icon icon="filter" size={15} />
            Filters
            <Icon icon="chevronDown" size={14} />
          </button>
          <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onRefresh} disabled={loading} title="Reload the current results">
            <Icon icon="refresh" size={15} />
            Refresh
          </button>
          {onNewTask ? (
            <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={onNewTask}>
              <Icon icon="plus" size={15} />
              New Task
            </button>
          ) : null}
        </div>
      </div>
      <div id="task-filters-body" className="task-filters__body" hidden={!open}>
        <FiltersBar
          ariaLabel="Find a task"
          onSubmit={onSubmit}
          onClear={onClear}
          canClear={!loading && !empty}
          loading={loading}
          status={hasSearched ? `${resultCount} ${resultCount === 1 ? 'task' : 'tasks'} matched.` : 'Showing open tasks for everyone. Narrow by user or switch to Resolved.'}
          gridClassName="sn-filters__grid--primary"
        >
          {primary.map(renderField)}
        </FiltersBar>
      </div>
    </div>
  )
}
