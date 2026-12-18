import { apiFetch } from '../../services/apiFetch'

const ENDPOINTS = Object.freeze({
  patients: '/Patient/getPatientList',
  forms: '/FormBuilder/GetForms',
  form: '/FormBuilder/GetForm',
  createClinicalNote: '/FormBuilder/SubmitResponse',
  updateClinicalNote: '/FormBuilder/UpdateClinicalNote',
  clinicalNotes: '/FormBuilder/GetClinicalNotes',
  clinicalNote: '/FormBuilder/GetClinicalNote',
  clinicalNoteRevisions: '/FormBuilder/GetClinicalNoteRevisions',
  clinicalNoteRevision: '/FormBuilder/GetClinicalNoteRevision',
  clinicalNotePdfHistory: '/FormBuilder/GetClinicalNotePdfHistory',
  uploadClinicalNotePdf: '/FormBuilder/UploadClinicalNotePdf',
})

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const asId = value => value === null || value === undefined ? '' : String(value)
const unwrap = raw => isObject(raw) && raw.data !== undefined ? raw.data : raw
const CHOICE_TYPES = new Set(['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'score', 'dropdown'])
const MULTI_CHOICE_TYPES = new Set(['multiChoice', 'checkbox'])
const repeatContainerKey = id => `__repeatContainerEntries:${id}`

const isBrowserFile = value => typeof File !== 'undefined' && value instanceof File

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('This browser cannot read selected files for upload.'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error(`Could not read ${file.name || 'the selected file'}.`))
    reader.onerror = () => reject(reader.error || new Error(`Could not read ${file.name || 'the selected file'}.`))
    reader.onabort = () => reject(new Error(`Reading ${file.name || 'the selected file'} was cancelled.`))
    reader.readAsDataURL(file)
  })
}

/** Recursively replace browser File values with the API's { fileName, dataUrl } shape. */
export async function serializeClinicalNoteFileAnswers(value) {
  if (isBrowserFile(value)) {
    return { fileName: value.name, dataUrl: await readFileAsDataUrl(value) }
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map(serializeClinicalNoteFileAnswers))
  }
  if (isObject(value)) {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await serializeClinicalNoteFileAnswers(item)]))
    return Object.fromEntries(entries)
  }
  return value
}
const repeatFieldKey = id => `__repeatFieldEntries:${id}`

function parseConfig(value) {
  if (isObject(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try { const parsed = JSON.parse(value); return isObject(parsed) ? parsed : {} } catch { return {} }
  }
  return {}
}

function optionText(option) {
  if (option === null || option === undefined) return ''
  if (typeof option === 'string' || typeof option === 'number' || typeof option === 'boolean') return String(option)
  if (Array.isArray(option)) return option.map(optionText).filter(Boolean).join(', ')
  if (!isObject(option)) return ''
  const preferred = ['label', 'labelText', 'optionLabel', 'optionName', 'text', 'textValue', 'optionText', 'answerText', 'name', 'itemName', 'title', 'displayName', 'displayText', 'display', 'description', 'value', 'optionValue', 'answer', 'code', 'key']
  const keyMap = new Map(Object.keys(option).map(key => [key.toLowerCase(), key]))
  for (const key of preferred) {
    const actualKey = keyMap.get(key.toLowerCase())
    if (!actualKey) continue
    const text = optionText(option[actualKey])
    if (text) return text
  }
  const ignored = new Set(['id', 'uuid', 'guid', 'parentid', 'sort', 'sortorder', 'order', 'isactive', 'active'])
  for (const [key, value] of Object.entries(option)) {
    if (ignored.has(key.toLowerCase())) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  }
  return ''
}

function stringArray(value) {
  let items = value
  if (typeof value === 'string' && value.trim()) {
    try { items = JSON.parse(value) } catch { return [value] }
  }
  if (!Array.isArray(items)) return []
  return items.map(optionText).filter(Boolean)
}

function numberScores(rawScores, rawOptions) {
  let scores = rawScores
  let options = rawOptions
  if (typeof scores === 'string' && scores.trim()) { try { scores = JSON.parse(scores) } catch { scores = [] } }
  if (typeof options === 'string' && options.trim()) { try { options = JSON.parse(options) } catch { options = [] } }
  const length = Math.max(Array.isArray(scores) ? scores.length : 0, Array.isArray(options) ? options.length : 0)
  return Array.from({ length }, (_, index) => {
    const value = (Array.isArray(scores) ? scores[index] : undefined) ?? (isObject(options?.[index]) ? options[index].score ?? options[index].points : 0)
    const number = Number(value)
    return Number.isFinite(number) ? number : 0
  })
}

function numberArray(raw) {
  let values = raw
  if (typeof values === 'string' && values.trim()) { try { values = JSON.parse(values) } catch { values = [] } }
  return Array.isArray(values) ? values.map(value => { const number = Number(value); return Number.isFinite(number) ? number : 0 }) : []
}

function numberScoreMatrix(raw) {
  let matrix = raw
  if (typeof matrix === 'string' && matrix.trim()) { try { matrix = JSON.parse(matrix) } catch { matrix = [] } }
  if (!Array.isArray(matrix)) return []
  return matrix.map(row => {
    let values = row
    if (typeof values === 'string' && values.trim()) { try { values = JSON.parse(values) } catch { values = [] } }
    return Array.isArray(values) ? values.map(value => { const number = Number(value); return Number.isFinite(number) ? number : 0 }) : []
  })
}

function normalizeDateOnly(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const validParts = (year, month, day) => {
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
      ? `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      : ''
  }
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/)
  if (iso) return validParts(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (slash) {
    const first = Number(slash[1])
    const second = Number(slash[2])
    const month = first > 12 ? second : first
    const day = first > 12 ? first : second
    return validParts(Number(slash[3]), month, day)
  }
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) return ''
  return validParts(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate())
}

async function get(path, signal) {
  return apiFetch(path, { method: 'GET', signal, headers: { Accept: 'application/json' } })
}

async function post(path, body, signal) {
  return apiFetch(path, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  })
}

function arrayFrom(raw) {
  const value = unwrap(raw)
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.items)) return value.items
  if (Array.isArray(value?.patients)) return value.patients
  if (Array.isArray(value?.forms)) return value.forms
  if (Array.isArray(value?.results)) return value.results
  if (Array.isArray(value?.data)) return value.data
  return []
}

export async function getClinicalNotes(page = 1, pageSize = 25, signal, filters = {}) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (String(filters.search ?? '').trim()) query.set('search', String(filters.search).trim())
  if (String(filters.status ?? '').trim() && String(filters.status).toLowerCase() !== 'all') query.set('status', String(filters.status).trim())
  if (String(filters.formDate ?? '').trim()) query.set('formDate', String(filters.formDate).trim())
  if (String(filters.version ?? '').trim() && String(filters.version).toLowerCase() !== 'all') query.set('version', String(filters.version).replace(/^v/i, '').trim())
  const raw = await get(`${ENDPOINTS.clinicalNotes}?${query.toString()}`, signal)
  const envelope = unwrap(raw)
  const items = arrayFrom(raw)
  return {
    items,
    page: Number(envelope?.page ?? page),
    pageSize: Number(envelope?.pageSize ?? pageSize),
    total: Number(envelope?.total ?? items.length),
    versions: Array.isArray(envelope?.versions) ? envelope.versions : Array.isArray(envelope?.availableVersions) ? envelope.availableVersions : [],
  }
}

function extractNoteRevision(source, fallbackEnvelope) {
  const candidates = [
    source?.revision, source?.Revision,
    source?.responseRevision, source?.ResponseRevision,
    source?.expectedRevision, source?.ExpectedRevision,
    source?.rowVersion, source?.RowVersion,
    fallbackEnvelope?.revision, fallbackEnvelope?.Revision,
    fallbackEnvelope?.responseRevision, fallbackEnvelope?.ResponseRevision,
    fallbackEnvelope?.expectedRevision, fallbackEnvelope?.ExpectedRevision,
    fallbackEnvelope?.rowVersion, fallbackEnvelope?.RowVersion,
  ]
  for (const value of candidates) {
    if (value === undefined || value === null || value === '') continue
    const normalized = Number(value)
    if (Number.isInteger(normalized) && normalized >= 0) return normalized
  }
  return null
}

function extractResponseHash(source, fallbackEnvelope) {
  const candidates = [
    source?.responseHash, source?.ResponseHash,
    source?.noteHash, source?.NoteHash,
    source?.hash, source?.Hash,
    fallbackEnvelope?.responseHash, fallbackEnvelope?.ResponseHash,
    fallbackEnvelope?.noteHash, fallbackEnvelope?.NoteHash,
    fallbackEnvelope?.hash, fallbackEnvelope?.Hash,
  ]
  for (const value of candidates) {
    if (value === undefined || value === null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

export async function getClinicalNote(responseId, signal) {
  if (!responseId) throw new Error('This clinical note is missing its response ID.')
  const raw = await post(ENDPOINTS.clinicalNote, { responseId: String(responseId) }, signal)
  const envelope = unwrap(raw)
  if (!isObject(envelope)) throw new Error('The clinical note response was invalid.')
  const record = envelope.note ?? envelope.clinicalNote ?? envelope.response ?? envelope
  if (!isObject(record)) throw new Error('The clinical note could not be loaded.')
  const normalizedRevision = extractNoteRevision(record, envelope)
  const responseHash = extractResponseHash(record, envelope)
  return {
    ...record,
    ...(normalizedRevision !== null ? { revision: normalizedRevision } : {}),
    ...(responseHash ? { responseHash } : {}),
  }
}

export async function getClinicalNoteRevisions(responseId, signal) {
  if (!responseId) throw new Error('This clinical note is missing its response ID.')
  const query = new URLSearchParams({ responseId: String(responseId) })
  const raw = await get(`${ENDPOINTS.clinicalNoteRevisions}?${query.toString()}`, signal)
  const result = unwrap(raw)
  if (!isObject(result)) throw new Error('The clinical note revision list response was invalid.')
  return { ...result, items: Array.isArray(result.items) ? result.items : [] }
}

export async function getClinicalNoteRevision(responseId, revision, signal) {
  if (!responseId) throw new Error('This clinical note is missing its response ID.')
  const revisionNumber = Number(revision)
  if (!Number.isInteger(revisionNumber) || revisionNumber < 0) throw new Error('Select a valid clinical note revision.')
  const query = new URLSearchParams({ responseId: String(responseId), revision: String(revisionNumber) })
  const raw = await get(`${ENDPOINTS.clinicalNoteRevision}?${query.toString()}`, signal)
  const result = unwrap(raw)
  if (!isObject(result)) throw new Error('The selected clinical note revision response was invalid.')
  return result
}

export async function getClinicalNotePdfHistory(responseId, page = 1, pageSize = 25, signal) {
  if (!responseId) throw new Error('This clinical note is missing its response ID.')
  const normalizedPage = Math.max(1, Number(page) || 1)
  const normalizedPageSize = Math.max(1, Math.min(100, Number(pageSize) || 25))
  const query = new URLSearchParams({
    responseId: String(responseId),
    page: String(normalizedPage),
    pageSize: String(normalizedPageSize),
  })
  const raw = await get(`${ENDPOINTS.clinicalNotePdfHistory}?${query.toString()}`, signal)
  const envelope = unwrap(raw)
  if (Array.isArray(envelope)) {
    return {
      items: envelope,
      page: normalizedPage,
      pageSize: normalizedPageSize,
      total: envelope.length,
    }
  }
  if (!isObject(envelope)) throw new Error('The clinical note PDF history response was invalid.')
  const items = Array.isArray(envelope.items)
    ? envelope.items
    : Array.isArray(envelope.history)
      ? envelope.history
      : Array.isArray(envelope.pdfs)
        ? envelope.pdfs
        : Array.isArray(envelope.records)
          ? envelope.records
          : arrayFrom(raw)
  return {
    ...envelope,
    items,
    page: Number(envelope.page ?? normalizedPage),
    pageSize: Number(envelope.pageSize ?? normalizedPageSize),
    total: Number(envelope.total ?? envelope.totalCount ?? items.length),
  }
}

export async function getClinicalNotePatients(signal) {
  return arrayFrom(await get(ENDPOINTS.patients, signal)).map(patient => ({
    ...patient,
    id: patient.id,
    firstName: String(patient.patientFirstName ?? patient.firstName ?? ''),
    lastName: String(patient.patientLastName ?? patient.lastName ?? ''),
    fullName: [patient.patientFirstName ?? patient.firstName, patient.patientLastName ?? patient.lastName]
      .filter(Boolean).join(' ').trim() || `Patient ${patient.id}`,
    dob: patient.dOB ?? patient.dob ?? patient.dateOfBirth ?? '',
  }))
}

function normalizeFormSummary(item) {
  const source = isObject(item?.form) ? item.form : (isObject(item) ? item : {})
  const formId = asId(item?.publicId ?? source.publicId ?? item?.formId ?? source.formId ?? source.id ?? item?.id)
  const status = String(item?.status ?? source.status ?? 'Draft')
  const isPublished = status.toLowerCase() === 'published'
  // The outer GetForms row describes the selected catalog entry; nested `form`
  // may be a current draft snapshot and must not override its published label.
  const requestedVersion = String(item?.publishedVersion?.version ?? item?.publishedVersion?.versionLabel ?? item?.version?.version ?? item?.version?.versionLabel ?? item?.version ?? item?.versionLabel ?? source.version?.version ?? source.version?.versionLabel ?? source.version ?? source.versionLabel ?? '1.0')
  const versions = [
    ...(Array.isArray(item?.versions) ? item.versions : []),
    ...(Array.isArray(source.versions) ? source.versions : []),
  ]
  const sameVersion = value => String(value ?? '').replace(/^v/i, '').trim() === requestedVersion.replace(/^v/i, '').trim()
  const publishedVersion =
    (isObject(item?.publishedVersion) ? item.publishedVersion : null) ||
    (isObject(source.publishedVersion) ? source.publishedVersion : null) ||
    versions.find(version => sameVersion(version?.version ?? version?.versionLabel) && String(version?.status || '').toLowerCase() === 'published')
  const publishedVersionId = item?.publishedVersionId ?? source.publishedVersionId ??
    item?.publishedVersion?.versionId ?? item?.publishedVersion?.id ??
    source.publishedVersion?.versionId ?? source.publishedVersion?.id ??
    item?.version?.versionId ?? item?.version?.id ?? source.version?.versionId ?? source.version?.id ??
    publishedVersion?.versionId ?? publishedVersion?.id ?? publishedVersion?.publicId
  // GetForms payload shapes vary: some return the selected version separately,
  // others wrap fields in `form` and expose only currentVersionId. Keep ordered
  // candidates and verify each against the requested version label in GetForm.
  const versionIdCandidates = [
    publishedVersionId,
    item?.versionId,
    source.versionId,
    item?.currentVersionId,
    source.currentVersionId,
    item?.version?.versionId,
    item?.version?.id,
    source.version?.versionId,
    source.version?.id,
  ].filter((value, index, all) => value !== null && value !== undefined && String(value) !== '' && all.findIndex(candidate => String(candidate) === String(value)) === index)
  const versionId = versionIdCandidates[0] ?? null
  return {
    ...source,
    id: asId(source.id ?? source.formKey ?? formId),
    formId,
    versionId: asId(versionId),
    _versionIdCandidates: versionIdCandidates.map(asId),
    name: String(source.name ?? source.title ?? item?.name ?? 'Untitled form'),
    description: String(source.description ?? item?.description ?? ''),
    status,
    version: String(publishedVersion?.version ?? publishedVersion?.versionLabel ?? requestedVersion),
    inactive: Boolean(source.inactive ?? item?.inactive ?? false),
    fields: Array.isArray(source.fields) ? hydrateFields(source.fields) : [],
  }
}

export async function getPublishedClinicalForms(signal) {
  const pageSize = 100
  let page = 1
  let total = Infinity
  const forms = []
  while (forms.length < total && page <= 50) {
    const raw = await post(ENDPOINTS.forms, { status: 'Published', search: '', tag: null, page, pageSize }, signal)
    const envelope = unwrap(raw)
    const items = arrayFrom(raw)
    forms.push(...items.map(normalizeFormSummary))
    total = Number(envelope?.total ?? items.length)
    if (!items.length) break
    page += 1
  }
  return forms.filter(form => !form.inactive && form.status.toLowerCase() === 'published')
}

function normalizeField(field, index, parentId = null) {
  const source = isObject(field) ? field : {}
  const id = asId(source.id ?? source.fieldId ?? source.clientFieldId ?? source.publicId ?? (parentId ? `${parentId}-field-${index + 1}` : `field-${index + 1}`))
  const config = parseConfig(source.config)
  const type = String(source.type ?? source.fieldType ?? 'shortText')
  const normalized = {
    ...source,
    id,
    type,
    key: String(source.key ?? source.fieldKey ?? `field-${index + 1}`),
    label: String(source.label ?? ''),
    help: source.help ?? source.helpText ?? '',
    required: Boolean(source.required ?? source.isRequired),
    repeatable: Boolean(source.repeatable ?? config.repeatable),
    config,
    order: Number.isInteger(source.order) ? source.order : index,
    parentId: source.parentId ?? source.parentFieldId ?? parentId,
    children: (Array.isArray(source.children) ? source.children : []).map((child, childIndex) => normalizeField(child, childIndex, id)),
  }
  if (CHOICE_TYPES.has(type)) {
    const rawOptions = source.options ?? source.answerOptions ?? config.options
    normalized.options = stringArray(rawOptions)
    const hasOptionScores = source.optionScores !== undefined || config.optionScores !== undefined || (Array.isArray(rawOptions) && rawOptions.some(option => isObject(option) && (option.score !== undefined || option.points !== undefined)))
    const optionScores = numberScores(source.optionScores ?? config.optionScores, rawOptions)
    if (hasOptionScores) normalized.optionScores = optionScores
    if (source.scoreEnabled !== undefined || config.scoreEnabled !== undefined) normalized.scoreEnabled = Boolean(source.scoreEnabled ?? config.scoreEnabled)
    else if (hasOptionScores) normalized.scoreEnabled = optionScores.some(score => score !== 0)
    normalized.choiceLayout = source.choiceLayout ?? config.choiceLayout ?? (['radio', 'checkbox'].includes(type) ? 'horizontal' : 'vertical')
    normalized.multiple = source.multiple ?? config.multiple ?? MULTI_CHOICE_TYPES.has(type)
  }
  if (type === 'table') {
    normalized.columns = stringArray(source.columns ?? config.columns)
    normalized.rows = stringArray(source.rows ?? config.rows)
    normalized.tableColumnTypes = stringArray(source.tableColumnTypes ?? config.tableColumnTypes)
    normalized.tableScoreEnabled = Boolean(source.tableScoreEnabled ?? config.tableScoreEnabled)
    normalized.tableColumnScores = numberArray(source.tableColumnScores ?? config.tableColumnScores)
    normalized.tableColumnOptionScores = numberScoreMatrix(source.tableColumnOptionScores ?? config.tableColumnOptionScores)
  }
  return normalized
}

function hydrateFields(rawFields) {
  const source = Array.isArray(rawFields) ? rawFields : []
  if (!source.length) return []
  const hasNestedChildren = source.some(field => Array.isArray(field?.children) && field.children.length)
  const isFlat = source.some(field => field?.parentId !== undefined || field?.parentFieldId !== undefined)
  if (!isFlat || hasNestedChildren) {
    return source.map((field, index) => normalizeField(field, index)).sort((a, b) => a.order - b.order)
  }
  const nodes = new Map()
  source.forEach((field, index) => nodes.set(String(field.id ?? field.fieldId ?? `field-${index + 1}`), normalizeField({ ...field, children: [] }, index)))
  const roots = []
  nodes.forEach(node => {
    const parent = node.parentId ? nodes.get(String(node.parentId)) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  })
  const sortTree = fields => [...fields].sort((a, b) => a.order - b.order).map(field => ({ ...field, children: sortTree(field.children || []) }))
  return sortTree(roots)
}

export async function getClinicalFormDetail(formSummary, signal) {
  const formId = formSummary?._server?.formId || formSummary?.formId || formSummary?.id
  const requestedVersionLabel = String(formSummary?.version ?? '').replace(/^v/i, '').trim()
  const versionIdCandidates = [
    formSummary?._server?.versionId,
    ...(Array.isArray(formSummary?._versionIdCandidates) ? formSummary._versionIdCandidates : []),
    formSummary?.versionId,
    formSummary?.currentVersionId,
    formSummary?.form?.versionId,
    formSummary?.form?.currentVersionId,
  ].filter((value, index, all) => value !== null && value !== undefined && String(value) !== '' && all.findIndex(candidate => String(candidate) === String(value)) === index)
  if (!formId) throw new Error('This form is missing its form ID.')
  if (!versionIdCandidates.length && !requestedVersionLabel) throw new Error('The selected published form has no version ID or version label.')

  let selectedVersion = null
  let lastVersionMismatch = ''
  for (const candidateVersionId of versionIdCandidates) {
    const raw = await post(ENDPOINTS.form, { publicId: String(formId), formId: String(formId), versionId: String(candidateVersionId) }, signal)
    const envelope = unwrap(raw)
    const candidateDocument = isObject(envelope?.form) ? envelope.form : isObject(envelope?.document) ? envelope.document : envelope
    if (!isObject(candidateDocument)) continue
    const returnedVersionId = asId(envelope?.versionId ?? candidateDocument.versionId)
    const returnedVersionLabel = String(candidateDocument.version ?? candidateDocument.versionLabel ?? envelope?.version ?? '').replace(/^v/i, '').trim()
    const returnedStatus = String(candidateDocument.status ?? envelope?.status ?? formSummary?.status ?? '').toLowerCase()
    const idMatches = !returnedVersionId || returnedVersionId === String(candidateVersionId)
    const labelMatches = !requestedVersionLabel || !returnedVersionLabel || requestedVersionLabel === returnedVersionLabel
    const isPublished = String(formSummary?.status || '').toLowerCase() !== 'published' || !returnedStatus || returnedStatus === 'published'
    if (idMatches && labelMatches && isPublished) {
      selectedVersion = { envelope, document: candidateDocument, returnedVersionId, versionId: String(candidateVersionId) }
      break
    }
    lastVersionMismatch = requestedVersionLabel && returnedVersionLabel && requestedVersionLabel !== returnedVersionLabel
      ? `The selected published form is v${requestedVersionLabel}, but this version ID returned v${returnedVersionLabel}.`
      : `Version ID ${candidateVersionId} did not resolve to the selected published form version.`
  }
  // GetForms in some deployments returns the published version label but no
  // version ID. Ask GetForm for that explicit version label as a final option;
  // accept it only if the response confirms the same label, never a latest draft.
  if (!selectedVersion && requestedVersionLabel) {
    try {
      const raw = await post(ENDPOINTS.form, { publicId: String(formId), formId: String(formId), version: requestedVersionLabel, status: 'Published' }, signal)
      const envelope = unwrap(raw)
      const document = isObject(envelope?.form) ? envelope.form : isObject(envelope?.document) ? envelope.document : envelope
      const returnedVersionId = asId(envelope?.versionId ?? document?.versionId)
      const returnedVersionLabel = String(document?.version ?? document?.versionLabel ?? envelope?.version ?? '').replace(/^v/i, '').trim()
      const returnedStatus = String(document?.status ?? envelope?.status ?? '').toLowerCase()
      if (isObject(document) && returnedVersionLabel === requestedVersionLabel && (!returnedStatus || returnedStatus === 'published')) {
        selectedVersion = { envelope, document, returnedVersionId, versionId: returnedVersionId }
      } else {
        lastVersionMismatch = returnedVersionLabel
          ? `The selected published form is v${requestedVersionLabel}, but GetForm returned v${returnedVersionLabel}.`
          : `GetForm did not confirm the requested published version v${requestedVersionLabel}.`
      }
    } catch (error) {
      lastVersionMismatch = error?.message || 'GetForm could not resolve the selected version label.'
    }
  }
  if (!selectedVersion) {
    throw new Error(`${lastVersionMismatch || `The selected published form v${formSummary?.version || ''} could not be matched to a version ID.`} The draft was not opened.`)
  }
  const { envelope, document } = selectedVersion
  const serverFormId = asId(envelope?.formId ?? envelope?.publicId ?? document.formId ?? document.publicId ?? document.id ?? formId)
  // This API identifies published snapshots by public form ID + version label;
  // versionId is optional when the backend does not provide one.
  const serverVersionId = selectedVersion.returnedVersionId || selectedVersion.versionId || null
  return {
    ...formSummary,
    ...document,
    id: asId(document.id ?? formSummary.id ?? serverFormId),
    formId: serverFormId,
    versionId: serverVersionId,
    name: String(document.name ?? document.title ?? formSummary.name),
    description: String(document.description ?? formSummary.description ?? ''),
    status: String(document.status ?? formSummary.status ?? 'Published'),
    version: String(document.version ?? document.versionLabel ?? formSummary.version ?? '1.0'),
    fields: hydrateFields(document.fields),
    metadata: isObject(document.metadata) ? document.metadata : {},
    logicRules: Array.isArray(document.logicRules) ? document.logicRules : [],
    scoreItems: Array.isArray(document.scoreItems) ? document.scoreItems : [],
    scoringEnabled: Boolean(document.scoringEnabled),
    _server: { formId: serverFormId, versionId: serverVersionId, rowVersion: envelope?.rowVersion ?? document.rowVersion ?? null },
  }
}

function addAnswerRows(fields, values, output, repeatEntries = {}, repeatFieldEntries = {}, repeatPath = [], includeEmpty = false) {
  ;(fields || []).forEach(field => {
    if (field.type === 'section' || field.type === 'multiColumnRow') {
      if (field.repeatable) {
        const entries = repeatPath.length
          ? (values?.[repeatContainerKey(field.id)] || [])
          : (repeatEntries[field.id] || [])
        entries.forEach((entry, index) => {
          const path = [...repeatPath, { sectionId: String(field.id), entryIndex: index }]
          addAnswerRows(field.children, { ...(values || {}), ...(entry.values || {}) }, output, repeatEntries, repeatFieldEntries, path, includeEmpty)
        })
      } else addAnswerRows(field.children, values, output, repeatEntries, repeatFieldEntries, repeatPath, includeEmpty)
      return
    }
    if (['hidden', 'calculated', 'newClaim'].includes(field.type)) return
    if (field.repeatable) {
      const scoped = values?.[repeatFieldKey(field.id)]
      const entries = scoped ?? (repeatPath.length ? [] : (repeatFieldEntries[field.id] || []))
      entries.forEach((entry, index) => {
        const value = entry.value
        if (!includeEmpty && (value === '' || value === null || value === undefined || (Array.isArray(value) && !value.length))) return
        const path = [...repeatPath, { sectionId: String(field.id), entryIndex: index }]
        output.push({
          fieldId: String(field.id),
          fieldKey: String(field.key || ''),
          value: value ?? null,
          sectionId: String(field.id),
          entryIndex: index,
          ...(repeatPath.length ? { repeatPath: path } : {}),
        })
      })
      return
    }
    if (!includeEmpty && !Object.prototype.hasOwnProperty.call(values || {}, field.id)) return
    const answer = { fieldId: String(field.id), fieldKey: String(field.key || ''), value: Object.prototype.hasOwnProperty.call(values || {}, field.id) ? values[field.id] : null }
    const currentPath = repeatPath[repeatPath.length - 1]
    if (currentPath) {
      answer.sectionId = currentPath.sectionId
      answer.entryIndex = currentPath.entryIndex
      if (repeatPath.length > 1) answer.repeatPath = repeatPath
    }
    output.push(answer)
  })
}

export function buildClinicalNoteAnswers(form, answers = {}, repeatEntries = {}, repeatFieldEntries = {}, options = {}) {
  const output = []
  addAnswerRows(form?.fields, answers, output, repeatEntries, repeatFieldEntries, [], Boolean(options.includeEmpty))
  return output
}

function createIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `clinical-note-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

export async function createClinicalNote({ patientId, form, formDate, answers, idempotencyKey, responseId }, signal) {
  const formId = form?._server?.formId || form?.formId || form?.publicId || form?.id
  const versionId = form?._server?.versionId || form?.versionId
  const version = String(form?.version ?? form?.versionLabel ?? '').replace(/^v/i, '').trim()
  if (patientId === null || patientId === undefined || patientId === '') throw new Error('Select a patient before saving this clinical note.')
  if (!formId || (!versionId && !version)) throw new Error('The selected published form is missing its public form ID or version label.')
  if (!formDate) throw new Error('Choose a date for this clinical note.')
  // A clinical note is a response to a published form, not an edit to the form definition.
  // SubmitResponse avoids mutating the immutable Published form through CreateForm.
  // FileReader work is awaited here, before the SubmitResponse request begins.
  // This also catches files nested in repeatable sections/fields and preserves
  // drawn signatures as their existing { mode, dataUrl } objects.
  const serializedAnswers = await serializeClinicalNoteFileAnswers(Array.isArray(answers) ? answers : [])
  const payload = {
    patientId,
    publicId: String(formId),
    formId: String(formId),
    ...(versionId ? { versionId: String(versionId) } : {}),
    version,
    formDate,
    channel: 'clinicalNote',
    answers: serializedAnswers,
    signature: null,
    ...(responseId ? { responseId: String(responseId) } : {}),
    idempotencyKey: String(idempotencyKey || createIdempotencyKey()),
  }
  const raw = await post(ENDPOINTS.createClinicalNote, payload, signal)
  const result = unwrap(raw)
  if (result === false || result?.success === false || result?.isSuccess === false) throw new Error(result?.message || 'The clinical note could not be saved.')
  return {
    ...payload,
    noteId: result?.noteId ?? result?.responseId ?? result?.id ?? responseId ?? null,
    status: result?.status ?? 'Saved',
    savedAt: result?.savedAt ?? result?.createdAtUtc ?? new Date().toISOString(),
    raw: result,
  }
}

export async function updateClinicalNote({ responseId, expectedRevision = 1, formDate, answers, signature = null, changeReason, idempotencyKey }, signal) {
  if (!responseId) throw new Error('An existing response ID is required to update a clinical note.')
  // Change reason is no longer collected in the UI: notes save directly.
  // The field is still forwarded when a caller supplies one (e.g. another
  // screen), so the backend contract does not change.
  const normalizedChangeReason = String(changeReason ?? '').trim()
  if (normalizedChangeReason.length > 500) throw new Error('The change reason must be 500 characters or fewer.')
  const revision = Number(expectedRevision)
  if (!Number.isInteger(revision) || revision < 0) throw new Error('The clinical note revision is invalid. Reload the note and try again.')
  if (!formDate) throw new Error('Choose a date for this clinical note.')
  const serializedAnswers = await serializeClinicalNoteFileAnswers(Array.isArray(answers) ? answers : [])
  const payload = {
    responseId: String(responseId),
    expectedRevision: revision,
    formDate: String(formDate),
    answers: serializedAnswers,
    signature: signature ?? null,
    ...(normalizedChangeReason ? { changeReason: normalizedChangeReason } : {}),
    idempotencyKey: String(idempotencyKey || createIdempotencyKey()),
  }
  const raw = await post(ENDPOINTS.updateClinicalNote, payload, signal)
  const result = unwrap(raw)
  if (result === false || result?.success === false || result?.isSuccess === false) {
    throw new Error(result?.message || 'The clinical note could not be updated.')
  }
  const updatedRevision = Number(result?.revision ?? result?.responseRevision ?? result?.expectedRevision ?? revision + 1)
  return {
    ...(isObject(result) ? result : {}),
    responseId: String(result?.responseId ?? result?.id ?? responseId),
    revision: Number.isInteger(updatedRevision) && updatedRevision >= 0 ? updatedRevision : revision + 1,
    expectedRevision: Number.isInteger(updatedRevision) && updatedRevision >= 0 ? updatedRevision : revision + 1,
  }
}

export async function uploadClinicalNotePdf({ file, fileName, patientId, responseId, form, formDate, revision, responseHash, idempotencyKey }, signal) {
  if (!(file instanceof Blob) || file.type !== 'application/pdf') throw new Error('A generated PDF file is required.')
  if (patientId === null || patientId === undefined || patientId === '') throw new Error('The clinical note is missing its patient ID.')
  const numericPatientId = Number(patientId)
  if (!Number.isInteger(numericPatientId) || numericPatientId < -2147483648 || numericPatientId > 2147483647) throw new Error('The patient ID must be a 32-bit integer for PDF upload.')
  if (!responseId) throw new Error('Save the clinical note before uploading its PDF.')
  const numericRevision = Number(revision)
  if (revision === null || revision === undefined || revision === '' || !Number.isInteger(numericRevision) || numericRevision < 0) {
    throw new Error('The clinical note revision is missing or invalid. Reload the note and try again.')
  }
  const normalizedResponseHash = String(responseHash ?? '').trim()
  if (!normalizedResponseHash) {
    throw new Error('The clinical note hash is missing. Reload the note and try again.')
  }
  const publicId = form?._server?.formId || form?.formId || form?.publicId || form?.id
  const version = String(form?.version ?? form?.versionLabel ?? '').replace(/^v/i, '').trim()
  if (!publicId || !version) throw new Error('The clinical note is missing its published form ID or version.')
  const normalizedFormDate = normalizeDateOnly(formDate)
  if (!normalizedFormDate) throw new Error('A valid clinical note date is required for PDF upload.')
  const payload = new FormData()
  payload.append('file', file, fileName || 'clinical-note.pdf')
  payload.append('fileName', fileName || 'clinical-note.pdf')
  payload.append('patientId', String(numericPatientId))
  payload.append('responseId', String(responseId))
  payload.append('publicId', String(publicId))
  payload.append('version', version)
  payload.append('formDate', normalizedFormDate)
  payload.append('revision', String(numericRevision))
  payload.append('responseHash', normalizedResponseHash)
  payload.append('idempotencyKey', String(idempotencyKey || createIdempotencyKey()))
  let raw
  try {
    raw = await apiFetch(ENDPOINTS.uploadClinicalNotePdf, {
      method: 'POST',
      body: payload,
      signal,
      // Do not set Content-Type manually; fetch must add the multipart boundary.
      headers: { Accept: 'application/json' },
    })
  } catch (error) {
    if (error?.status === 409 && !error?.message) {
      throw new Error('The clinical note changed before the PDF upload completed. Reload the note and try again.')
    }
    throw error
  }
  const result = unwrap(raw)
  if (result === false || result?.success === false || result?.isSuccess === false) {
    throw new Error(result?.message || 'The clinical note PDF could not be uploaded.')
  }
  return result
}

export const clinicalNotesApi = { getClinicalNotes, getClinicalNote, getClinicalNoteRevisions, getClinicalNoteRevision, getClinicalNotePdfHistory, getClinicalNotePatients, getPublishedClinicalForms, getClinicalFormDetail, buildClinicalNoteAnswers, createClinicalNote, updateClinicalNote, uploadClinicalNotePdf }
export default clinicalNotesApi
