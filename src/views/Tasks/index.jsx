import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Alert, ConfirmDialog } from '/src/components/sn'
import { useAuth } from '/src/context/AuthContext'
import { notify } from '/src/utils/notifications'
import { PERMISSIONS, usePermissions } from '/src/sanonode-permissions'
import { tasksApi } from './tasksApi'
import TaskFilters from './components/TaskFilters'
import TaskTable from './components/TaskTable'
import TaskBoard from './components/TaskBoard'
import { Icon } from '/src/components/sn'
import TaskForm from './components/TaskForm'
import './tasks.css'

const EMPTY_TASK = Object.freeze({
  id: 0, userId: '', assignTo: '', parentId: '', taskName: '', triggerBy: '', description: '',
  resolved: false, resolveDate: '', createdBy: '', createdDate: ''
})

const toForm = task => ({
  ...EMPTY_TASK,
  ...task,
  userId: task.userId ? String(task.userId) : '',
  parentId: task.parentId ? String(task.parentId) : ''
})

const validate = form => {
  const errors = {}
  if (!String(form.taskName || '').trim()) errors.taskName = 'Enter the task name.'
  else if (String(form.taskName).trim().length < 3) errors.taskName = 'Enter at least 3 characters for the task name.'
  if (!Number(form.userId)) errors.userId = 'Select the user this task is assigned to.'
  if (Number(form.parentId) && Number(form.parentId) === Number(form.id)) errors.parentId = 'A task cannot be its own parent.'
  return errors
}

/** The API's own sentence first, then a safe fallback — never a raw body. */
const errorText = (error, fallback) => error?.serverMessage || error?.message || fallback

export default function Tasks() {
  useEffect(() => { document.title = 'Tasks - SanoNode Healthcare' }, [])

  const { user } = useAuth()
  const meId = Number(user?.id) || 0
  const meName = user?.fullName || user?.userName || ''
  const { can } = usePermissions()
  /* Keys come from the shared catalog; the inline fallback keeps the page
     alive if an older sanonode-permissions/index.js (without `tasks`) is
     still in the build. */
  const TASK = PERMISSIONS.tasks || { view: 'Task_view', add: 'add_task', edit: 'edit_task', delete: 'delete_task', assign: 'assign_task', viewAll: 'Task_view_all' }
  const rights = {
    add: can(TASK.add),
    edit: can(TASK.edit),
    delete: can(TASK.delete),
    assign: can(TASK.assign),
    viewAll: can(TASK.viewAll)
  }

  const queryClient = useQueryClient()

  /* ── filters: only `assignee` hits the server (GetTasks { userId }) ── */
  const EMPTY_FILTERS = useMemo(() => ({ search: '', assignee: '0', status: 'open', triggerBy: '' }), [])
  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [hasSearched, setHasSearched] = useState(false)
  useEffect(() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS) }, [EMPTY_FILTERS])

  const serverUserId = Number(filters.assignee) || 0 // 0 → everyone
  // `archive` is only sent after the user applied a filter; the first load is `{ userId: 0 }` alone.
  const serverArchive = hasSearched ? filters.status === 'resolved' : undefined

  const usersQuery = useQuery({ queryKey: ['tasks', 'users'], queryFn: ({ signal }) => tasksApi.getAssignableUsers(signal), staleTime: 5 * 60_000 })
  const users = usersQuery.data || []

  const tasksQuery = useQuery({
    queryKey: ['tasks', 'list', serverUserId, serverArchive ?? 'initial'],
    queryFn: ({ signal }) => tasksApi.getTasks({ userId: serverUserId, archive: serverArchive }, signal),
    enabled: meId > 0,
    staleTime: 0
  })
  const allTasks = tasksQuery.data || []

  /* Client-side part of the filter (the API only knows userId). Sub-tasks
     follow their parent so the tree stays intact. */
  const rows = useMemo(() => {
    const term = filters.search.trim().toLowerCase()
    const trigger = filters.triggerBy.trim().toLowerCase()
    const matches = task =>
      (!hasSearched || (filters.status === 'resolved') === task.resolved) &&
      (!term || task.taskName.toLowerCase().includes(term) || String(task.id) === term) &&
      (!trigger || task.triggerBy.toLowerCase().includes(trigger))
    const keep = new Set(allTasks.filter(matches).map(task => task.id))
    for (const task of allTasks) if (task.parentId && keep.has(task.parentId)) keep.add(task.id)
    for (const task of allTasks) if (keep.has(task.id) && task.parentId) keep.add(task.parentId)
    return allTasks.filter(task => keep.has(task.id))
  }, [allTasks, filters])

  const stats = useMemo(() => {
    const open = allTasks.filter(task => !task.resolved).length
    return { total: allTasks.length, open, resolved: allTasks.length - open }
  }, [allTasks])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tasks', 'list'] })

  /* ── dialog ── */
  const [view, setView] = useState('list')
  const [layout, setLayout] = useState('list') // 'list' | 'board'
  const [mode, setMode] = useState('create')
  const [form, setForm] = useState({ ...EMPTY_TASK })
  const [baseline, setBaseline] = useState({ ...EMPTY_TASK })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [busyId, setBusyId] = useState(0)

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [form, baseline])

  const openWith = (next, nextMode) => {
    setMode(nextMode); setForm(next); setBaseline(next); setErrors({}); setBanner(null); setView('form')
  }
  const openCreate = (parent = null) => openWith(toForm({ ...EMPTY_TASK, userId: rights.assign ? '' : meId, assignTo: rights.assign ? '' : meName, parentId: parent?.id || '', triggerBy: meName || 'Manual' }), 'create')
  const openEdit = task => openWith(toForm(task), 'edit')
  const close = useCallback(() => { setView('list'); setForm({ ...EMPTY_TASK }); setBaseline({ ...EMPTY_TASK }); setErrors({}); setBanner(null) }, [])

  const askCancel = () => {
    if (saveMutation.isPending) return
    if (!dirty) return close()
    setConfirm({ title: 'Discard changes?', text: 'You have unsaved changes. Leaving will lose them.', confirmLabel: 'Discard', tone: 'warn', onConfirm: () => { setConfirm(null); close() } })
  }

  const handleChange = (name, value) => {
    setForm(current => ({ ...current, [name]: value }))
    setErrors(current => { if (!current[name]) return current; const next = { ...current }; delete next[name]; return next })
  }

  /* ── mutations ── */
  const saveMutation = useMutation({ mutationFn: payload => tasksApi.saveTask(payload) })
  const deleteMutation = useMutation({ mutationFn: id => tasksApi.deleteTask(id) })

  const afterWrite = (message) => { refresh(); notify.success(message) }

  const handleSubmit = () => {
    if (saveMutation.isPending) return
    const found = validate(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBanner(null)
    saveMutation.mutate(tasksApi.buildTaskPayload(form, meName), {
      onSuccess: response => {
        const businessError = tasksApi.responseLooksLikeError(response)
        if (businessError) { setBanner({ tone: 'error', text: businessError }); notify.error(businessError); return }
        const message = response?.message || response?.Message || (mode === 'create' ? 'Task created.' : 'Task updated.')
        close(); afterWrite(message)
      },
      onError: error => { const text = errorText(error, 'The task could not be saved. Please try again.'); setBanner({ tone: 'error', text }); notify.error(text) }
    })
  }

  /* Resolve / reopen = AddEditTask with archive + resolveDate flipped. */
  const toggleResolved = task => {
    setBusyId(task.id)
    const next = { ...toForm(task), resolved: !task.resolved, resolveDate: task.resolved ? '' : new Date().toISOString() }
    saveMutation.mutate(tasksApi.buildTaskPayload(next, meName), {
      onSuccess: response => {
        const businessError = tasksApi.responseLooksLikeError(response)
        if (businessError) { notify.error(businessError); return }
        afterWrite(task.resolved ? 'Task reopened.' : 'Task resolved.')
        if (view === 'form' && Number(form.id) === task.id) { setForm(next); setBaseline(next) }
      },
      onError: error => notify.error(errorText(error, 'The task status could not be changed.')),
      onSettled: () => setBusyId(0)
    })
  }

  const askDelete = task => {
    const ids = new Set([task.id]); let grew = true
    while (grew) { grew = false; for (const item of allTasks) if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) { ids.add(item.id); grew = true } }
    const subs = ids.size - 1
    setConfirm({
      title: 'Delete task?',
      text: `“${task.taskName}” will be removed${subs ? ` together with its ${subs} sub-task${subs === 1 ? '' : 's'}` : ''}. This cannot be undone.`,
      confirmLabel: 'Delete', tone: 'danger',
      onConfirm: () => {
        setBusyId(task.id)
        deleteMutation.mutate(task.id, {
          onSuccess: () => { setConfirm(null); if (view === 'form' && Number(form.id) === task.id) close(); afterWrite('Task deleted.') },
          onError: error => { setConfirm(null); notify.error(errorText(error, 'The task could not be deleted.')) },
          onSettled: () => setBusyId(0)
        })
      }
    })
  }

  /* Any task can be a parent (the API nests to any depth) — except the task
     itself and anything already below it, which would make a loop. */
  const parentOptions = useMemo(() => {
    const self = Number(form.id)
    const blocked = new Set(self ? [self] : [])
    let grew = true
    while (grew) {
      grew = false
      for (const task of allTasks) if (task.parentId && blocked.has(task.parentId) && !blocked.has(task.id)) { blocked.add(task.id); grew = true }
    }
    return allTasks
      .filter(task => !blocked.has(task.id))
      .map(task => ({ value: String(task.id), label: `${'— '.repeat(task.depth || 0)}#${task.id} · ${task.taskName}` }))
  }, [allTasks, form.id])

  const listError = tasksQuery.error ? errorText(tasksQuery.error, 'Tasks could not be loaded. Please refresh.') : ''

  return (
    <div className="sn-page task-module">
      <section className="sn-card task-search-card" aria-label="Task search">
        <div className="sn-card__body">
          <TaskFilters
            draft={draft}
            onChange={setDraft}
            onSubmit={() => { setFilters({ ...draft }); setHasSearched(true); if (JSON.stringify(draft) === JSON.stringify(filters)) tasksQuery.refetch() }}
            onClear={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setHasSearched(false) }}
            loading={tasksQuery.isLoading}
            users={rights.viewAll ? users : users.filter(item => item.id === meId)}
            usersLoading={usersQuery.isLoading}
            meId={meId}
            resultCount={rows.filter(task => !task.parentId).length}
            hasSearched={hasSearched}
            onRefresh={() => tasksQuery.refetch()}
            onNewTask={rights.add ? () => openCreate() : undefined}
          />
        </div>
      </section>

      {listError ? <Alert tone="error">{listError}</Alert> : null}

      <section className="sn-card" aria-labelledby="task-results-title">
        <div className="sn-card__head">
          <div>
            <h2 className="sn-card__title" id="task-results-title">{serverUserId === meId ? 'My Tasks' : serverUserId ? `Tasks · ${users.find(item => item.id === serverUserId)?.name || `User ${serverUserId}`}` : 'All Tasks'}</h2>
            <p className="sn-card__hint">{tasksQuery.isLoading ? 'Loading…' : hasSearched ? `${stats.total} ${filters.status === 'resolved' ? 'resolved' : 'open'} ${stats.total === 1 ? 'task' : 'tasks'}` : `${stats.total} total · ${stats.open} open · ${stats.resolved} resolved`}</p>
          </div>
          <div className="task-layout" role="group" aria-label="View">
            <button type="button" className={`task-layout__btn${layout === 'list' ? ' is-active' : ''}`} onClick={() => setLayout('list')} aria-pressed={layout === 'list'}><Icon icon="list" size={14} /> List</button>
            <button type="button" className={`task-layout__btn${layout === 'board' ? ' is-active' : ''}`} onClick={() => setLayout('board')} aria-pressed={layout === 'board'}><Icon icon="activity" size={14} /> Board</button>
          </div>
        </div>

        {layout === 'board' ? (
          <TaskBoard
            rows={rows}
            loading={tasksQuery.isLoading}
            onOpen={openEdit}
            onResolve={toggleResolved}
            onAddSubtask={rights.add ? parent => openCreate(parent) : undefined}
            busyId={busyId}
            canEdit={rights.edit}
            canAssign={rights.assign}
          />
        ) : (
          <TaskTable
            rows={rows}
            loading={tasksQuery.isLoading}
            hasSearched={hasSearched}
            onOpen={openEdit}
            onResolve={toggleResolved}
            onDelete={askDelete}
            onAddSubtask={rights.add ? parent => openCreate(parent) : undefined}
            busyId={busyId}
            canEdit={rights.edit}
            canDelete={rights.delete}
            canAssign={rights.assign}
          />
        )}
      </section>

      {view === 'form' ? (
        <TaskForm
          mode={mode}
          form={form}
          errors={errors}
          onChange={handleChange}
          onSubmit={handleSubmit}
          onCancel={askCancel}
          onReset={() => { setForm(baseline); setErrors({}) }}
          onResolveToggle={() => toggleResolved({ ...form, id: Number(form.id), userId: Number(form.userId), parentId: Number(form.parentId) })}
          banner={banner}
          saving={saveMutation.isPending}
          dirty={dirty}
          users={users}
          usersLoading={usersQuery.isLoading}
          parentOptions={parentOptions}
          canAssign={rights.assign}
          canDelete={rights.delete}
          onDelete={() => askDelete({ ...form, id: Number(form.id) })}
          subtasks={allTasks.filter(task => task.parentId === Number(form.id))}
          parentTask={allTasks.find(task => task.id === Number(form.parentId)) || null}
          onOpenTask={task => { if (dirty) { setConfirm({ title: 'Discard changes?', text: 'You have unsaved changes on this task. Open the other task anyway?', confirmLabel: 'Discard & open', tone: 'warn', onConfirm: () => { setConfirm(null); openEdit(task) } }) } else openEdit(task) }}
          onResolveTask={toggleResolved}
          onAddSubtask={rights.add && mode === 'edit' ? () => { const parent = { id: Number(form.id), taskName: form.taskName }; if (dirty) setConfirm({ title: 'Discard changes?', text: 'Unsaved changes on this task will be lost.', confirmLabel: 'Discard', tone: 'warn', onConfirm: () => { setConfirm(null); openCreate(parent) } }); else openCreate(parent) } : undefined}
          busyId={busyId}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        text={confirm?.text}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone}
        busy={deleteMutation.isPending}
        onConfirm={() => confirm?.onConfirm?.()}
        onCancel={() => (deleteMutation.isPending ? null : setConfirm(null))}
      />
    </div>
  )
}
