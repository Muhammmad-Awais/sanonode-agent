import { Icon } from '/src/components/sn'
import { Assignee, Progress, TriggerChip, formatDateTime, timeAgo } from '../taskUi'
import { useTaskTree } from './TaskTable'

/**
 * Board view: Open | Resolved columns, every task (incl. sub-tasks) as a
 * card. Resolve/reopen moves the card to the other column.
 */
export default function TaskBoard({ rows, loading, onOpen, onResolve, onAddSubtask, busyId, canEdit = true, canAssign = true }) {
  const { below } = useTaskTree(rows)
  const columns = [
    { key: 'open', title: 'Open', tone: 'warn', items: (rows || []).filter(task => !task.resolved) },
    { key: 'resolved', title: 'Resolved', tone: 'ok', items: (rows || []).filter(task => task.resolved) }
  ]
  const byId = new Map((rows || []).map(task => [task.id, task]))

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading tasks…</span>
        {[0, 1, 2, 3].map(index => <span key={index} className="sn-skeleton__row" aria-hidden="true" />)}
      </div>
    )
  }

  return (
    <div className="task-board">
      {columns.map(column => (
        <section key={column.key} className={`task-board__col task-board__col--${column.tone}`} aria-label={`${column.title} tasks`}>
          <header className="task-board__head">
            <span className={`sn-pill sn-pill--${column.tone}`}><span className="sn-pill__dot" />{column.title}</span>
            <span className="task-board__count">{column.items.length}</span>
          </header>
          <div className="task-board__list">
            {column.items.length === 0 ? <p className="task-board__empty">Nothing here.</p> : null}
            {column.items.map(task => {
              const counts = below(task.id)
              const parent = task.parentId ? byId.get(task.parentId) : null
              const busy = busyId === task.id
              return (
                <article key={task.id} className={`task-card${task.resolved ? ' is-done' : ''}`}>
                  <div className="task-card__top">
                    <span className="task-card__id sn-num">#{task.id}</span>
                    <TriggerChip value={task.triggerBy} />
                  </div>
                  {parent ? <small className="task-card__parent">↳ in #{parent.id} {parent.taskName}</small> : null}
                  <button type="button" className="task-card__title" onClick={() => onOpen(task)}>{task.taskName}</button>
                  {task.description ? <p className="task-card__desc">{task.description}</p> : null}
                  {counts.total ? <Progress done={counts.done} total={counts.total} /> : null}
                  <footer className="task-card__foot">
                    <Assignee name={task.assignTo} />
                    <span className="task-card__when" title={formatDateTime(task.createdDate)}>{timeAgo(task.createdDate)}</span>
                    <span className="task-actions">
                      {canEdit ? (
                        <button type="button" className={`btn btn-icon${task.resolved ? '' : ' task-icon-ok'}`} disabled={busy} onClick={() => onResolve(task)} title={task.resolved ? 'Reopen' : 'Mark resolved'} aria-label={`${task.resolved ? 'Reopen' : 'Resolve'} ${task.taskName}`}>
                          <Icon icon={task.resolved ? 'refresh' : 'check'} size={14} />
                        </button>
                      ) : null}
                      {canAssign && onAddSubtask ? <button type="button" className="btn btn-icon" onClick={() => onAddSubtask(task)} title="Add sub-task" aria-label={`Add sub-task to ${task.taskName}`}><Icon icon="plus" size={14} /></button> : null}
                    </span>
                  </footer>
                </article>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
