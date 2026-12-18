/** Goals API contract (backend reply; live integration not yet verified). Inject the host application's authenticated apiFetch.
 * This adapter expects parsed JSON and rejected promises for HTTP errors. */
export const GOALS_ENDPOINTS = Object.freeze({
  workspace: '/Goals/GetWorkspace', patientSearch: '/Patient/SearchPatients',
  createGoal: '/Goals/CreateGoal', updateGoal: '/Goals/UpdateGoal',
  createTemplate: '/Goals/CreateTemplate', updateTemplate: '/Goals/UpdateTemplate',
  addProgress: '/Goals/AddProgress', saveTemplateGroups: '/Goals/SaveTemplateGroups',
})
const newKey = () => globalThis.crypto?.randomUUID?.() || `goals-${Date.now()}-${Math.random().toString(36).slice(2)}`
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const unwrap = raw => object(raw) && raw.data !== undefined ? raw.data : raw
const requireRecord = (raw, key) => {
  const value = unwrap(raw), record = value?.[key]
  if (!object(record) || record.id === undefined || record.id === null || String(record.id).trim() === '') throw new Error(`Invalid API response: ${key} with id is required.`)
  return { ...record, id:String(record.id) }
}
const requireArray = (value, key) => { if (!Array.isArray(value?.[key])) throw new Error(`Invalid API response: ${key} must be an array.`); return value[key] }
const isSimpleForm = form => object(form) && form.designer === 'goals-simple-v1' && Array.isArray(form.fields) && form.fields.every(field => object(field) && String(field.id ?? '').trim() && typeof field.label === 'string' && typeof field.help === 'string' && typeof field.placeholder === 'string' && ['shortText','longText','number','date','singleChoice','multiChoice','yesNo'].includes(field.type) && Array.isArray(field.options) && field.options.every(option => typeof option === 'string'))
const asPatientId = value => {
  const text = String(value ?? '').trim()
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error('Patient ID must be a safe integer.')
  return Number(text)
}
const assertGoalTitles = values => {
  if (!Array.isArray(values) || values.length > 50) throw new Error('Invalid API response: goalTitles must be an array of at most 50 selections.')
  const ids = new Set()
  return values.map(item => {
    if (!object(item) || !['groupId','groupTitle','statementId','title'].every(key => typeof item[key] === 'string' && item[key].trim())) throw new Error('Invalid API response: incomplete goal title selection.')
    const key = JSON.stringify([item.groupId, item.statementId])
    if (ids.has(key)) throw new Error('Invalid API response: duplicate goal title selection.')
    ids.add(key)
    return { groupId:item.groupId, groupTitle:item.groupTitle, statementId:item.statementId, title:item.title }
  })
}
const assertGoal = goal => {
  if (typeof goal?.patientId !== 'number' || !Number.isSafeInteger(goal.patientId)) throw new Error('Invalid API response: patientId must be an integer.')
  if (!object(goal) || goal.id == null || !String(goal.id).trim() || !String(goal.patientId ?? '').trim() || !String(goal.patientName ?? '').trim() || !String(goal.title ?? '').trim() || !String(goal.measure ?? '').trim() || goal.target == null || !String(goal.target).trim() || !Number.isFinite(Number(goal.target)) || !/^\d{4}-\d{2}-\d{2}$/.test(goal.deadline || '') || !String(goal.status ?? '').trim() || !String(goal.comparator ?? '').trim() || (goal.customForm != null && (!object(goal.customForm) || !Array.isArray(goal.customForm.fields))) || (goal.customResponse != null && !object(goal.customResponse)) || goal.rowVersion == null || String(goal.rowVersion) === '') throw new Error('Invalid API response: incomplete goal.')
  if (goal.goalTitles !== undefined) { const selections = assertGoalTitles(goal.goalTitles); if (selections.length && selections[0].title !== goal.title) throw new Error('Invalid API response: goal title does not match its primary selection.') }
  if (goal.customForm && !isSimpleForm(goal.customForm)) throw new Error('Existing goal forms from another builder need migration before use.')
  if (Array.isArray(goal.customFields) && goal.customFields.length && !goal.customForm) throw new Error('Legacy custom goal data needs migration before it can be used with the Goals designer.')
  if ((Object.prototype.hasOwnProperty.call(goal, 'customForm') !== Object.prototype.hasOwnProperty.call(goal, 'customResponse')) || (goal.customForm && !object(goal.customResponse)) || (!goal.customForm && goal.customResponse)) throw new Error('Invalid API response: goal form and response snapshots must be returned together.')
  return { ...goal, ...(goal.goalTitles !== undefined ? { goalTitles:assertGoalTitles(goal.goalTitles) } : {}), id:String(goal.id), patientId:String(goal.patientId), patientName:String(goal.patientName), title:String(goal.title), measure:String(goal.measure), target:String(goal.target), baseline:goal.baseline == null ? '' : String(goal.baseline), category:goal.category ?? '', description:goal.description ?? '', unit:goal.unit ?? '', problem:goal.problem ?? '', intervention:goal.intervention ?? '', responsible:goal.responsible ?? '', patientTask:goal.patientTask ?? '', caregiverTask:goal.caregiverTask ?? '', customForm:goal.customForm ?? null, customResponse:goal.customResponse ?? null }
}
const assertProgress = entry => {
  if (!object(entry) || entry.id == null || !String(entry.id).trim() || entry.goalId == null || !String(entry.goalId).trim() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date || '') || entry.value == null || !String(entry.value).trim() || !Number.isFinite(Number(entry.value)) || typeof entry.createdAt !== 'string') throw new Error('Invalid API response: incomplete progress entry.')
  return { ...entry, id:String(entry.id), goalId:String(entry.goalId), value:String(entry.value), source:String(entry.source ?? ''), notes:String(entry.notes ?? '') }
}
const assertTemplate = value => {
  if (!object(value) || value.id == null || !String(value.id).trim() || !String(value.title ?? '').trim() || !object(value.form) || !Array.isArray(value.form.fields) || value.rowVersion == null || String(value.rowVersion) === '') throw new Error('Invalid API response: incomplete template.')
  if (!isSimpleForm(value.form)) throw new Error('Existing templates from another builder need migration before use.')
  return { ...value, id:String(value.id), custom:true }
}
const assertTemplateGroups = groups => {
  if (!Array.isArray(groups)) throw new Error('Invalid API response: templateGroups must be an array.')
  const ids = new Set(), goalIds = new Set()
  return groups.map(group => {
    if (!object(group) || typeof group.id !== 'string' || !group.id.trim() || ids.has(group.id) || typeof group.title !== 'string' || !group.title.trim() || !Array.isArray(group.goals)) throw new Error('Invalid API response: incomplete template group.')
    ids.add(group.id)
    const goals = group.goals.map(goal => {
      if (!object(goal) || typeof goal.id !== 'string' || !goal.id.trim() || goalIds.has(goal.id) || typeof goal.title !== 'string' || !goal.title.trim()) throw new Error('Invalid API response: incomplete template goal.')
      goalIds.add(goal.id); return { ...goal }
    })
    return { ...group, goals }
  })
}
const readGroups = result => {
  if (result?.templateGroups === undefined && result?.templateGroupsRevision === undefined) return { templateGroups:[], templateGroupsRevision:null, templateGroupsAvailable:false }
  const templateGroups = assertTemplateGroups(result?.templateGroups)
  if (typeof result?.templateGroupsRevision !== 'string' || !result.templateGroupsRevision.trim()) throw new Error('Invalid API response: templateGroupsRevision is required.')
  return { templateGroups, templateGroupsRevision:result.templateGroupsRevision, templateGroupsAvailable:true }
}
// The backend rejects files and inline data URLs; never silently strip legacy answers.
export async function serializeGoalAnswers(value) {
  if ((typeof Blob !== 'undefined' && value instanceof Blob) || (typeof File !== 'undefined' && value instanceof File) || (typeof value === 'string' && /^\s*data:/i.test(value))) throw new Error('Files and inline data URLs are not supported in Goals. Existing data needs review before saving.')
  if (Array.isArray(value)) return Promise.all(value.map(serializeGoalAnswers))
  if (object(value)) return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k,v]) => [k, await serializeGoalAnswers(v)])))
  return value
}
export function createGoalsApi(apiFetch) {
  if (typeof apiFetch !== 'function') throw new Error('Goals API needs the host apiFetch function.')
  // Preserve a key after an uncertain failure. Repeating the same operation and
  // exact payload retries with the same key; successful operations discard it.
  const pending = new Map()
  const post = async (path, body, signal) => unwrap(await apiFetch(path, { method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/json' }, body:JSON.stringify(body), signal }))
  const write = async (path, data, kind, signal) => {
    const fingerprint = JSON.stringify([path, data])
    let idempotencyKey = pending.get(fingerprint)
    if (!idempotencyKey) { idempotencyKey = newKey(); pending.set(fingerprint,idempotencyKey) }
    const raw = await post(path, { ...data, idempotencyKey }, signal)
    const record = requireRecord(raw,kind)
    let result
    try { result = kind === 'goal' ? assertGoal(record) : kind === 'template' ? assertTemplate(record) : assertProgress(record) } catch (error) {
      if (kind === 'goal' && data.goal.goalTitles !== undefined) throw new Error('Invalid server response. The goal may have been saved; reconcile with the backend before retrying.')
      throw error
    }
    if (kind === 'goal' && data.goal.goalTitles !== undefined) {
      let confirmed = false
      try { confirmed = JSON.stringify(assertGoalTitles(result.goalTitles)) === JSON.stringify(assertGoalTitles(data.goal.goalTitles)) } catch { /* the server may already have saved the request */ }
      if (!confirmed) throw new Error('Server did not confirm every selected goal title. The save may have succeeded; reconcile with the backend before retrying.')
    }
    if (kind === 'goal' && result.patientId !== String(data.goal.patientId)) throw new Error('Server returned a goal for a different patient; reload before continuing.')
    if (path === GOALS_ENDPOINTS.updateGoal && result.id !== String(data.goal.id)) throw new Error('Server returned a different goal id; reload before continuing.')
    if (path === GOALS_ENDPOINTS.updateTemplate && result.id !== String(data.template.id)) throw new Error('Server returned a different template id; reload before continuing.')
    if (path === GOALS_ENDPOINTS.addProgress && result.goalId !== String(data.progress.goalId)) throw new Error('Server returned progress for a different goal; reload before continuing.')
    pending.delete(fingerprint)
    return result
  }
  return {
    async searchPatients(query, signal) {
      const terms = String(query || '').trim().split(/\s+/).filter(Boolean)
      if (!terms.length || String(query).trim().length < 2) return { patients:[], hasMore:false }
      const base = { id:0, firstName:'', lastName:'', dOB:null, providerId:0, staffId:0, pageSize:10, allPatients:false, inActive:false, pageNumber:1 }
      // A single word may be either a first or last name. A multi-word query
      // uses the first word as first name and the rest as last name.
      const filters = terms.length === 1 ? [{ firstName:terms[0] }, { lastName:terms[0] }] : [{ firstName:terms[0], lastName:terms.slice(1).join(' ') }]
      const pages = await Promise.all(filters.map(async filter => {
        const raw = await apiFetch(GOALS_ENDPOINTS.patientSearch, { method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/json' }, body:JSON.stringify({ ...base, ...filter }), signal })
        const page = object(raw?.data) && Array.isArray(raw.data.data) ? raw.data : raw
        if (!object(page) || !Array.isArray(page.data)) throw new Error('Invalid patient search response.')
        return page
      }))
      const found = new Map()
      for (const page of pages) for (const patient of page.data) {
        if (!object(patient) || !Number.isSafeInteger(patient.id) || patient.id <= 0 || typeof patient.patientFirstName !== 'string' || typeof patient.patientLastName !== 'string') throw new Error('Invalid patient search result. Please contact support.')
        const name = [patient.patientFirstName.trim(), patient.patientLastName.trim()].filter(Boolean).join(' ')
        if (!name) throw new Error('Patient search returned a patient without a name.')
        if (patient.inActive === true) continue
        const record = { id:patient.id, name, dob:typeof patient.dob === 'string' ? patient.dob : '' }
        const existing = found.get(record.id)
        if (existing && (existing.name !== record.name || existing.dob !== record.dob)) throw new Error('Patient search returned conflicting records. Please contact support.')
        found.set(record.id, record)
      }
      return { patients:[...found.values()], hasMore:pages.some(page => Number(page.totalPages) > 1) }
    },
    async getWorkspace(signal) {
      const result = await post(GOALS_ENDPOINTS.workspace, {}, signal)
      return { goals:requireArray(result,'goals').map(assertGoal), templates:requireArray(result,'templates').map(assertTemplate), progress:requireArray(result,'progress').map(assertProgress), supportsGoalTitles:result?.supportsGoalTitles === true, ...readGroups(result) }
    },
    async saveTemplateGroups(groups, expectedRevision) {
      if (typeof expectedRevision !== 'string' || !expectedRevision.trim()) throw new Error('Template group version is missing. Reload the workspace.')
      const data = { groups:assertTemplateGroups(groups).map(group => ({ id:group.id, title:group.title, goals:group.goals.map(goal => ({ id:goal.id, title:goal.title })) })), expectedRevision }
      const fingerprint = JSON.stringify([GOALS_ENDPOINTS.saveTemplateGroups, data])
      let idempotencyKey = pending.get(fingerprint)
      if (!idempotencyKey) { idempotencyKey = newKey(); pending.set(fingerprint, idempotencyKey) }
      const result = readGroups(await post(GOALS_ENDPOINTS.saveTemplateGroups, { ...data, idempotencyKey }))
      if (!result.templateGroupsAvailable) throw new Error('Invalid API response: saved template groups and revision are required.')
      const identity = list => JSON.stringify(list.map(group => [group.id, group.title, group.goals.map(goal => [goal.id, goal.title])]))
      if (identity(result.templateGroups) !== identity(data.groups)) throw new Error('Server returned different template groups. Reload before saving again.')
      pending.delete(fingerprint)
      return result
    },
    async createGoal(goal) { const { id, createdAt, rowVersion, ...rest } = goal; return write(GOALS_ENDPOINTS.createGoal, { goal:await serializeGoalAnswers({ ...rest, patientId:asPatientId(rest.patientId), customForm:rest.customForm || null, customResponse:rest.customResponse || null }) }, 'goal') },
    async updateGoal(goal) { if (!goal.rowVersion) throw new Error('Cannot update: goal rowVersion is missing. Reload first.'); const { rowVersion, ...rest } = goal; return write(GOALS_ENDPOINTS.updateGoal, { goal:await serializeGoalAnswers({ ...rest, patientId:asPatientId(rest.patientId), customForm:rest.customForm || null, customResponse:rest.customResponse || null }), expectedRowVersion:rowVersion }, 'goal') },
    async createTemplate(template) { const { id, rowVersion, ...rest } = template; return write(GOALS_ENDPOINTS.createTemplate, { template:rest }, 'template') },
    async updateTemplate(template) { if (!template.rowVersion) throw new Error('Cannot update: template rowVersion is missing. Reload first.'); const { rowVersion, ...rest } = template; return write(GOALS_ENDPOINTS.updateTemplate, { template:rest, expectedRowVersion:rowVersion }, 'template') },
    async addProgress(entry) { const { id, createdAt, ...rest } = entry; return write(GOALS_ENDPOINTS.addProgress, { progress:rest }, 'progress') },
  }
}
