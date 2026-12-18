import { apiFetch } from '../../services/apiFetch'

/**
 * Tasks — exactly the four endpoints the API exposes (swagger, tag "Tasks"):
 *   POST /Tasks/GetTasks      { userId: int, archive?: bool } → Tasks[]  (first load { userId: 0 }; after a filter { userId, archive })
 *   POST /Tasks/GetTaskById   { id }                → Tasks
 *   POST /Tasks/AddEditTask   Tasks                 → create (id 0) or update
 *   POST /Tasks/DeleteTask    { id }
 * There is no status, priority, due-date or comment field. "Resolved" is
 * `archive === true` and/or `resolveDate` set.
 */
export const ENDPOINTS = Object.freeze({
  list: '/Tasks/GetTasks',
  byId: '/Tasks/GetTaskById',
  save: '/Tasks/AddEditTask',
  remove: '/Tasks/DeleteTask',
  users: '/Users/getUsers'
})

const request = (path, body, signal) => apiFetch(path, { method: 'POST', signal, body: JSON.stringify(body ?? {}) })

const text = value => (value == null ? '' : String(value)).trim()
const num = value => { const n = Number(value); return Number.isFinite(n) ? n : 0 }
const unwrap = payload => (Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.result) ? payload.result : [])

export function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object') return null
  const resolveDate = text(raw.resolveDate ?? raw.ResolveDate)
  const archive = Boolean(raw.archive ?? raw.Archive)
  return {
    id: num(raw.id ?? raw.Id),
    userId: num(raw.userId ?? raw.UserId),
    parentId: num(raw.parentId ?? raw.ParentId),
    taskName: text(raw.taskName ?? raw.TaskName),
    triggerBy: text(raw.triggerBy ?? raw.TriggerBy),
    assignTo: text(raw.assignTo ?? raw.AssignTo),
    description: text(raw.description ?? raw.Description),
    archive,
    isDeleted: Boolean(raw.isdeleted ?? raw.isDeleted ?? raw.IsDeleted),
    createdBy: text(raw.createdBy ?? raw.CreatedBy),
    createdDate: text(raw.createdDate ?? raw.CreatedDate),
    updatedBy: text(raw.updatedBy ?? raw.UpdatedBy),
    updatedDate: text(raw.updatedDate ?? raw.UpdatedDate),
    resolveDate,
    /* derived: `archive` is the resolved flag (resolveDate alone is not reliable) */
    resolved: archive
  }
}

/**
 * GetTasks answers a TREE: each task carries `childTasks: Tasks[]` (any depth).
 * The UI works on a flat list + `parentId`, so the tree is flattened here;
 * `depth` is kept for indentation.
 */
export function flattenTasks(list, depth = 0, out = []) {
  for (const raw of Array.isArray(list) ? list : []) {
    const task = normalizeTask(raw)
    if (!task || !task.id) continue
    out.push({ ...task, depth })
    const children = raw.childTasks ?? raw.ChildTasks ?? raw.children
    if (Array.isArray(children) && children.length) flattenTasks(children, depth + 1, out)
  }
  return out
}

/**
 * GetTasks — first load sends ONLY `{ userId: 0 }`. Once the user applies a
 * filter, `archive` is added too: `{ userId, archive: false|true }`.
 * Pass `archive: undefined` to leave it out.
 */
export async function getTasks({ userId = 0, archive } = {}, signal) {
  const body = { userId: Number(userId) || 0 }
  if (archive !== undefined) body.archive = Boolean(archive)
  const payload = await request(ENDPOINTS.list, body, signal)
  return flattenTasks(unwrap(payload)).filter(task => !task.isDeleted)
}

export async function getTaskById(id, signal) {
  const payload = await request(ENDPOINTS.byId, { id: Number(id) || 0 }, signal)
  const raw = Array.isArray(payload) ? payload[0] : payload?.data && !Array.isArray(payload.data) ? payload.data : payload
  return normalizeTask(raw)
}

/** Builds the exact `Tasks` body. `actor` = signed-in user's display name. */
export function buildTaskPayload(form, actor = '') {
  const now = new Date().toISOString()
  const isNew = !(Number(form.id) > 0)
  const resolved = Boolean(form.resolved)
  return {
    id: Number(form.id) || 0,
    userId: Number(form.userId) || null,
    parentId: Number(form.parentId) || 0, // API wants 0 for a top-level task, not null
    taskName: text(form.taskName),
    triggerBy: text(form.triggerBy) || actor || 'Manual',
    assignTo: text(form.assignTo),
    description: text(form.description),
    archive: resolved,
    isdeleted: false,
    createdBy: isNew ? actor : text(form.createdBy) || actor,
    createdDate: isNew ? now : form.createdDate || now,
    updatedBy: actor,
    updatedDate: now,
    resolveDate: resolved ? form.resolveDate || now : null
  }
}

export const saveTask = (payload, signal) => request(ENDPOINTS.save, payload, signal)
export const deleteTask = (id, signal) => request(ENDPOINTS.remove, { id: Number(id) || 0 }, signal)

/** Users to assign to — active users of the practice, one big page. */
export async function getAssignableUsers(signal) {
  const payload = await request(ENDPOINTS.users, { fullName: '', practiceName: '', userName: '', pageNumber: 1, pageSize: 500, inActive: false }, signal)
  return unwrap(payload)
    .map(row => ({
      id: num(row?.id ?? row?.Id),
      name: text(row?.fullName ?? row?.FullName ?? `${row?.firstName ?? ''} ${row?.lastName ?? ''}`),
      userName: text(row?.userName ?? row?.UserName),
      role: text(row?.roleName ?? row?.RoleName)
    }))
    .filter(user => user.id && user.name)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** HTTP 200 whose body is only an error sentence is NOT a save. */
export function responseLooksLikeError(response) {
  const message = typeof response === 'string' ? response : response?.message || response?.Message || ''
  return /error|fail|exist|invalid|not allowed/i.test(message) ? message : ''
}

export const tasksApi = { getTasks, flattenTasks, getTaskById, saveTask, deleteTask, getAssignableUsers, buildTaskPayload, responseLooksLikeError }
export default tasksApi
