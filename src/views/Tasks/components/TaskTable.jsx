import { Fragment, useMemo, useState } from 'react'
import { Icon, PrimaryCell } from '/src/components/sn'
import { Assignee, Progress, StatusPill, TriggerChip, formatDate, formatDateTime, personLabel, timeAgo } from '../taskUi'

const SORTS = {
  id: (a, b) => a.id - b.id,
  taskName: (a, b) => a.taskName.localeCompare(b.taskName),
  assignTo: (a, b) => a.assignTo.localeCompare(b.assignTo),
  createdDate: (a, b) => new Date(a.createdDate || 0) - new Date(b.createdDate || 0),
  status: (a, b) => Number(a.resolved) - Number(b.resolved)
}

const COLUMNS = [
  { key: 'expand', label: '', expander: true },
  { key: 'taskName', label: 'Task', sortable: true, primary: true },
  { key: 'assignTo', label: 'Assigned To', sortable: true },
  { key: 'triggerBy', label: 'Triggered By' },
  { key: 'createdDate', label: 'Created', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', align: 'end' }
]

/** Builds parent → children map + descendant counters for a flat task list. */
export function useTaskTree(rows) {
  return useMemo(() => {
    const all = rows || []
    const ids = new Set(all.map(task => task.id))
    const childrenOf = new Map()
    const roots = []
    for (const task of all) {
      if (task.parentId && ids.has(task.parentId)) {
        if (!childrenOf.has(task.parentId)) childrenOf.set(task.parentId, [])
        childrenOf.get(task.parentId).push(task)
      } else roots.push(task)
    }
    const below = id => {
      let total = 0, done = 0
      for (const sub of childrenOf.get(id) || []) {
        total += 1; if (sub.resolved) done += 1
        const deeper = below(sub.id); total += deeper.total; done += deeper.done
      }
      return { total, done }
    }
    return { roots, childrenOf, below }
  }, [rows])
}

export default function TaskTable({ rows, loading, hasSearched, onOpen, onResolve, onDelete, onAddSubtask, busyId, canEdit = true, canDelete = true, canAssign = true }) {
  const [sort, setSort] = useState({ key: 'createdDate', asc: false })
  const [openIds, setOpenIds] = useState(() => new Set())
  const { roots, childrenOf, below } = useTaskTree(rows)

  const parents = useMemo(() => {
    const compare = SORTS[sort.key] || SORTS.createdDate
    return [...roots].sort((a, b) => compare(a, b) * (sort.asc ? 1 : -1))
  }, [roots, sort])

  const toggleSort = key => setSort(current => (current.key === key ? { key, asc: !current.asc } : { key, asc: true }))
  const toggleOpen = id => setOpenIds(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next })
  const expandable = parents.filter(task => (childrenOf.get(task.id) || []).length)
  const allOpen = expandable.length > 0 && expandable.every(task => openIds.has(task.id))
  const toggleAll = () => setOpenIds(allOpen ? new Set() : new Set(expandable.map(task => task.id)))

  const headerCell = column => {
    const classes = [`task-col task-col--${column.key}`, column.primary ? 'sn-col--primary' : '', column.align === 'end' ? 'text-end' : ''].filter(Boolean).join(' ')
    if (column.expander) {
      return (
        <th key={column.key} scope="col" className={classes}>
          {expandable.length ? (
            <button type="button" className={`task-expand task-expand--all${allOpen ? ' task-expand--open' : ''}`} onClick={toggleAll} aria-expanded={allOpen} title={allOpen ? 'Collapse all' : 'Expand all'}>
              <Icon icon="chevronDown" size={14} />
            </button>
          ) : <span className="visually-hidden">Sub-tasks</span>}
        </th>
      )
    }
    if (!column.sortable) return <th key={column.key} scope="col" className={classes}><span className="d-flex"><span className="flex-grow-1">{column.label}</span></span></th>
    const active = sort.key === column.key
    return (
      <th key={column.key} scope="col" className={classes} aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
        <span className="d-flex">
          <span className="flex-grow-1">{column.label}</span>
          <button type="button" className={`sn-th__sort${active ? ' sn-th__sort--active' : ''}`} onClick={() => toggleSort(column.key)} aria-label={`Sort by ${column.label}`} title={`Sort by ${column.label}`}>
            <Icon icon={active ? (sort.asc ? 'chevronUp' : 'chevronDown') : 'chevronDown'} size={13} />
          </button>
        </span>
      </th>
    )
  }

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading tasks…</span>
        {[0, 1, 2, 3, 4].map(index => <span key={index} className="sn-skeleton__row" aria-hidden="true" />)}
      </div>
    )
  }
  if (!parents.length) {
    return (
      <div className="sn-empty task-empty">
        <span className="task-empty__icon" aria-hidden="true"><Icon icon="check" size={22} /></span>
        <p className="sn-empty__title">{hasSearched ? 'No tasks matched' : 'All clear'}</p>
        <p className="sn-empty__text">{hasSearched ? 'Widen the criteria or clear a filter.' : 'There are no tasks here yet. Create one with New Task.'}</p>
      </div>
    )
  }

  const actions = task => {
    const busy = busyId === task.id
    return (
      <div className="task-actions">
        {canEdit ? (
          <button type="button" className={`btn btn-icon${task.resolved ? '' : ' task-icon-ok'}`} disabled={busy} onClick={() => onResolve(task)} aria-label={`${task.resolved ? 'Reopen' : 'Resolve'} ${task.taskName}`} title={task.resolved ? 'Reopen' : 'Mark resolved'}>
            <Icon icon={task.resolved ? 'refresh' : 'check'} size={15} />
          </button>
        ) : null}
        {canEdit ? <button type="button" className="btn btn-icon" onClick={() => onOpen(task)} aria-label={`Edit ${task.taskName}`} title="Edit"><Icon icon="edit" size={15} /></button> : null}
        {canAssign && onAddSubtask ? <button type="button" className="btn btn-icon" onClick={() => onAddSubtask(task)} aria-label={`Add sub-task to ${task.taskName}`} title="Add sub-task"><Icon icon="plus" size={15} /></button> : null}
        {canDelete ? <button type="button" className="btn btn-icon sn-icon-danger" disabled={busy} onClick={() => onDelete(task)} aria-label={`Delete ${task.taskName}`} title="Delete"><Icon icon="trash" size={15} /></button> : null}
      </div>
    )
  }

  /* Nested sub-task tree with connector lines; any depth. */
  const renderSubs = (parentId, depth) => {
    const subs = childrenOf.get(parentId) || []
    if (!subs.length) return null
    return (
      <ul className="task-tree">
        {subs.map(sub => {
          const deeper = below(sub.id)
          return (
            <li key={sub.id} className={`task-tree__item${sub.resolved ? ' is-done' : ''}`}>
              <div className="task-tree__row">
                <span className="task-tree__id sn-num">#{sub.id}</span>
                <div className="task-tree__main">
                  <button type="button" className="task-tree__name" onClick={() => onOpen(sub)}>{sub.taskName}</button>
                  <div className="task-tree__meta">
                    <TriggerChip value={sub.triggerBy} />
                    <span className="task-meta__dot" />
                    <span title={formatDateTime(sub.createdDate)}>{timeAgo(sub.createdDate)}</span>
                    {deeper.total ? <><span className="task-meta__dot" /><Progress done={deeper.done} total={deeper.total} compact /></> : null}
                  </div>
                </div>
                <Assignee name={sub.assignTo} />
                <StatusPill resolved={sub.resolved} />
                {actions(sub)}
              </div>
              {renderSubs(sub.id, depth + 1)}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <div className="table-responsive">
      <table className="table align-middle task-register" id="task-results-table">
        <caption className="visually-hidden">Tasks. {parents.length} {parents.length === 1 ? 'row' : 'rows'}.</caption>
        <thead><tr>{COLUMNS.map(headerCell)}</tr></thead>
        <tbody>
          {parents.map(task => {
            const subs = childrenOf.get(task.id) || []
            const open = openIds.has(task.id)
            const counts = below(task.id)
            return (
              <Fragment key={task.id}>
                <tr className={`task-row${task.resolved ? ' task-row--done' : ''}${open ? ' task-row--open' : ''}`}>
                  <td className="task-col task-col--expand">
                    {subs.length ? (
                      <button type="button" className={`task-expand${open ? ' task-expand--open' : ''}`} onClick={() => toggleOpen(task.id)} aria-expanded={open} aria-controls={`task-subs-${task.id}`} title={`${open ? 'Hide' : 'Show'} ${counts.total} sub-tasks`}>
                        <Icon icon="chevronDown" size={14} />
                      </button>
                    ) : null}
                  </td>
                  <td className="task-col task-col--taskName sn-col--primary">
                    <div className="task-cell">
                      <div className="task-cell__title">
                        <span className="task-cell__id sn-num">#{task.id}</span>
                        <PrimaryCell onClick={() => onOpen(task)} title="Open this task"><span>{task.taskName || '—'}</span></PrimaryCell>
                      </div>
                      <div className="task-cell__meta">
                        {task.description ? <span className="task-cell__desc" title={task.description}>{task.description}</span> : null}
                        {counts.total ? <Progress done={counts.done} total={counts.total} /> : null}
                      </div>
                    </div>
                  </td>
                  <td className="task-col task-col--assignTo"><Assignee name={task.assignTo} /></td>
                  <td className="task-col task-col--triggerBy"><TriggerChip value={task.triggerBy} /></td>
                  <td className="task-col task-col--createdDate">
                    <span className="task-when" title={formatDateTime(task.createdDate)}>
                      <span>{formatDate(task.createdDate)}</span>
                      <small>{timeAgo(task.createdDate)}{task.createdBy ? ` · ${personLabel(task.createdBy)}` : ''}</small>
                    </span>
                  </td>
                  <td className="task-col task-col--status"><StatusPill resolved={task.resolved} /></td>
                  <td className="task-col task-col--actions text-end">{actions(task)}</td>
                </tr>
                {open && subs.length ? (
                  <tr className="task-subs-tr" id={`task-subs-${task.id}`}>
                    <td colSpan={COLUMNS.length}>{renderSubs(task.id, 1)}</td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
