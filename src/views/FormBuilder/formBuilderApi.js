/**
 * Form Builder API boundary.
 *
 * The editor keeps a complete dynamic form document in memory. This module is
 * the only place that turns that document into the backend envelope, so fields
 * and future field properties cannot be lost by a screen-level DTO.
 */
import { apiFetch } from '../../services/apiFetch'
import { FIELD_TYPE_LABELS, ICD10_COMMON, US_STATES } from './data'

export const FORM_BUILDER_ENDPOINTS = Object.freeze({
  list: '/FormBuilder/GetForms',
  detail: '/FormBuilder/GetForm',
  create: '/FormBuilder/CreateForm',
  saveDraft: '/FormBuilder/SaveDraft',
  publish: '/FormBuilder/PublishForm',
  status: '/FormBuilder/SetFormStatus',
  duplicate: '/FormBuilder/DuplicateForm',
  responses: '/FormBuilder/SearchResponses',
  deleteFormVersion: '/FormBuilder/DeleteFormVersion',
  submitResponse: '/FormBuilder/SubmitResponse',
  login: '/auth/login',
})

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

const cloneJson = value => {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

function unwrapData(raw) {
  if (!isObject(raw)) return raw
  if (isObject(raw.data) && !raw.form && !raw.items) return raw.data
  return raw
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function asNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function asNullableNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function asId(value) {
  return value === null || value === undefined ? '' : String(value)
}

function readFormId(value) {
  return asId(value?.formId ?? value?.publicId ?? value?.serverId ?? value?.id)
}

function readVersionId(value) {
  return asId(value?.versionId ?? value?.currentVersionId ?? value?.version?.id)
}

function normalizeSummary(value) {
  const item = isObject(value) ? value : {}
  const form = isObject(item.form) ? item.form : item
  const formKey = asId(form.formKey ?? form.id ?? item.formKey ?? item.id)

  return {
    ...form,
    id: formKey || asId(form.publicId ?? item.publicId),
    formId: asId(item.publicId || form.publicId || item.formId || form.formId || readFormId(item) || readFormId(form)),
    versionId: readVersionId(item) || readVersionId(form),
    rowVersion: item.rowVersion ?? form.rowVersion ?? null,
    name: String(form.name ?? form.title ?? 'Untitled clinical form'),
    description: String(form.description ?? ''),
    inactive: form.inactive ?? item.inactive ?? false,
    status: String(form.status ?? 'Draft'),
    version: String(form.version ?? form.versionLabel ?? '1.0'),
    responses: asNumber(form.responses ?? form.responseCount, 0),
    completion: asNullableNumber(form.completion ?? form.completionRate),
    updated: form.updated ?? form.updatedAtUtc ?? 'Not saved yet',
    owner: form.owner ?? form.ownerName ?? '',
    tags: asArray(form.tags).map(tag => String(tag)).filter(tag => !['draft', 'published', 'archived'].includes(tag.toLowerCase())),
    accent: String(form.accent ?? 'teal'),
  }
}

function normalizeDetail(raw, fallbackForm = null) {
  const envelope = unwrapData(raw)
  if (!isObject(envelope)) throw new Error('The form response was invalid.')
  const returnedDocument = isObject(envelope?.form)
    ? envelope.form
    : isObject(envelope?.document)
      ? envelope.document
      : envelope
  // Some save endpoints return only identifiers and a version token. Keep the
  // submitted document locally when fields/metadata are omitted; a later GetForm
  // still has to return them from the backend. Explicit empty arrays are honored.
  const document = fallbackForm ? { ...fallbackForm, ...returnedDocument } : returnedDocument
  const form = normalizeSummary({ ...document, ...envelope, form: undefined, document: undefined })
  const server = {
    formId: readFormId(envelope) || readFormId(returnedDocument) || fallbackForm?._server?.formId || fallbackForm?.formId || '',
    versionId: readVersionId(envelope) || readVersionId(returnedDocument) || fallbackForm?._server?.versionId || fallbackForm?.versionId || '',
    rowVersion: envelope?.rowVersion ?? returnedDocument?.rowVersion ?? fallbackForm?._server?.rowVersion ?? fallbackForm?.rowVersion ?? null,
    status: envelope?.status ?? returnedDocument?.status ?? fallbackForm?.status ?? fallbackForm?._server?.status ?? null,
    createdAtUtc: envelope?.createdAtUtc ?? returnedDocument?.createdAtUtc ?? fallbackForm?._server?.createdAtUtc ?? null,
    updatedAtUtc: envelope?.updatedAtUtc ?? returnedDocument?.updatedAtUtc ?? fallbackForm?._server?.updatedAtUtc ?? null,
  }

  const normalized = {
    ...document,
    ...form,
    fields: hydrateFields(document?.fields),
    metadata: isObject(document?.metadata) ? document.metadata : {},
    logicRules: asArray(document?.logicRules),
    scoringEnabled: Boolean(document?.scoringEnabled),
    scoreItems: asArray(document?.scoreItems),
    versions: asArray(document?.versions),
    _server: server,
    formId: server.formId || (fallbackForm ? '' : form.formId),
    versionId: server.versionId || (fallbackForm ? '' : form.versionId),
    rowVersion: server.rowVersion,
  }
  // Client-only marker applies to one save operation, not the next version.
  delete normalized._draftFromPublished
  return normalized
}

function readListItems(raw) {
  const envelope = unwrapData(raw)
  if (Array.isArray(envelope)) return envelope
  if (Array.isArray(envelope?.items)) return envelope.items
  if (Array.isArray(envelope?.forms)) return envelope.forms
  if (Array.isArray(envelope?.results)) return envelope.results
  if (Array.isArray(envelope?.data)) return envelope.data
  return []
}

function normalizeResponse(value) {
  const item = isObject(value) ? value : {}
  const typedValue = item.valueText ?? item.valueNumber ?? item.valueDate ?? item.valueBoolean
  return {
    id: asId(item.id ?? item.responseId ?? item.publicId),
    versionId: asId(item.versionId),
    channel: String(item.channel ?? 'Field search'),
    status: String(item.status ?? 'Submitted'),
    received: item.received ?? item.receivedAtUtc ?? item.submittedAtUtc ?? '',
    score: item.score ?? item.totalScore ?? typedValue ?? '—',
    fieldKey: String(item.fieldKey ?? ''),
    value: typedValue ?? null,
  }
}

function fieldKeySlug(value) {
  return String(value || 'field').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'field'
}

function autoFieldKeyForTypeChange(id, type, key) {
  const parts = String(id || '').split('-')
  if (parts.length < 3) return String(key ?? '')
  const suffix = parts.slice(-2).join('-')
  const idType = parts[0]
  const idTypeLabel = FIELD_TYPE_LABELS[idType]
  const typeLabel = FIELD_TYPE_LABELS[type]
  const currentKey = String(key ?? '')
  // Older editor builds changed `type` but kept the original auto-generated
  // key. Only repair keys that exactly match the generated ID suffix; custom
  // keys are intentionally left untouched.
  if (idType !== type && idTypeLabel && typeLabel && currentKey === `${fieldKeySlug(idTypeLabel)}-${suffix}`) {
    return `${fieldKeySlug(typeLabel)}-${suffix}`
  }
  return currentKey
}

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

function normalizeOptions(value) {
  let items = value
  if (typeof value === 'string' && value.trim()) {
    try { items = JSON.parse(value) } catch { return [value] }
  }
  if (!Array.isArray(items)) return []
  return items.map(optionText).filter(Boolean)
}

function normalizeOptionScores(rawScores, rawOptions) {
  let scores = rawScores
  if (typeof scores === 'string' && scores.trim()) {
    try { scores = JSON.parse(scores) } catch { scores = [] }
  }
  let options = rawOptions
  if (typeof options === 'string' && options.trim()) {
    try { options = JSON.parse(options) } catch { options = [] }
  }
  if (!Array.isArray(scores) && !Array.isArray(options)) return []
  const length = Math.max(Array.isArray(scores) ? scores.length : 0, Array.isArray(options) ? options.length : 0)
  return Array.from({ length }, (_, index) => {
    const raw = Array.isArray(scores) ? scores[index] : undefined
    const option = Array.isArray(options) ? options[index] : undefined
    const value = raw ?? (isObject(option) ? option.score ?? option.points : 0)
    const number = Number(value)
    return Number.isFinite(number) ? number : 0
  })
}

function normalizeNumberArray(raw) {
  let values = raw
  if (typeof values === 'string' && values.trim()) { try { values = JSON.parse(values) } catch { values = [] } }
  if (!Array.isArray(values)) return []
  return values.map(value => { const number = Number(value); return Number.isFinite(number) ? number : 0 })
}

function normalizeScoreMatrix(raw) {
  let matrix = raw
  if (typeof matrix === 'string' && matrix.trim()) { try { matrix = JSON.parse(matrix) } catch { matrix = [] } }
  if (!Array.isArray(matrix)) return []
  return matrix.map(row => {
    let values = row
    if (typeof values === 'string' && values.trim()) { try { values = JSON.parse(values) } catch { values = [] } }
    if (!Array.isArray(values)) return []
    return values.map(value => { const number = Number(value); return Number.isFinite(number) ? number : 0 })
  })
}

const CHOICE_TYPES = new Set(['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'score', 'dropdown'])
const MULTI_CHOICE_TYPES = new Set(['multiChoice', 'checkbox'])

function normalizeField(field, index, parentId = null) {
  const source = isObject(field) ? field : {}
  const id = asId(source.id ?? source.clientFieldId ?? source.publicId ?? (parentId ? `${parentId}-field-${index + 1}` : `field-${index + 1}`))
  const config = parseConfig(source.config)
  const children = asArray(source.children).map((child, childIndex) =>
    normalizeField(child, childIndex, id)
  )
  const type = String(source.type ?? source.fieldType ?? 'shortText')
  const originalKey = String(source.key ?? source.fieldKey ?? `field-${index + 1}`)
  const key = autoFieldKeyForTypeChange(id, type, originalKey)
  const generatedMapping = `QuestionnaireResponse.item[${originalKey}]`
  const normalized = {
    ...source,
    id,
    type,
    key,
    mapping: source.mapping === generatedMapping && key !== originalKey ? `QuestionnaireResponse.item[${key}]` : source.mapping,
    mappingCode: source.mappingCode === originalKey && key !== originalKey ? key : source.mappingCode,
    label: String(source.label ?? ''),
    help: source.help ?? source.helpText ?? null,
    required: Boolean(source.required ?? source.isRequired),
    repeatable: Boolean(source.repeatable ?? config.repeatable),
    order: Number.isInteger(source.order) ? source.order : index,
    parentId: source.parentId ?? source.parentFieldId ?? parentId,
    config,
    children,
  }
  if (source.minLength !== undefined || config.minLength !== undefined) normalized.minLength = source.minLength ?? config.minLength
  if (source.maxLength !== undefined || config.maxLength !== undefined) normalized.maxLength = source.maxLength ?? config.maxLength
  if (type === 'section') normalized.sectionScoreEnabled = Boolean(source.sectionScoreEnabled ?? config.sectionScoreEnabled)
  if (type === 'displayText') {
    for (const key of ['noteText', 'textColor', 'backgroundColor', 'fontSize', 'noteBold']) normalized[key] = source[key] ?? config[key]
    normalized.required = false
    normalized.repeatable = false
  }
  normalized.customTheme = isObject(source.customTheme ?? config.customTheme) ? cloneJson(source.customTheme ?? config.customTheme) : {}
  normalized.typography = isObject(source.typography ?? config.typography) ? cloneJson(source.typography ?? config.typography) : {}
  normalized.colorTheme = String(source.colorTheme ?? config.colorTheme ?? '')
  if (type === 'consent') normalized.consentText = String(source.consentText ?? config.consentText ?? 'I agree and acknowledge')
  if (CHOICE_TYPES.has(type)) {
    const rawOptions = source.options ?? source.answerOptions ?? config.options
    normalized.options = normalizeOptions(rawOptions)
    const hasOptionScores = source.optionScores !== undefined || config.optionScores !== undefined || (Array.isArray(rawOptions) && rawOptions.some(option => isObject(option) && (option.score !== undefined || option.points !== undefined)))
    const optionScores = normalizeOptionScores(source.optionScores ?? config.optionScores, rawOptions)
    if (hasOptionScores) normalized.optionScores = optionScores
    if (source.scoreEnabled !== undefined || config.scoreEnabled !== undefined) normalized.scoreEnabled = Boolean(source.scoreEnabled ?? config.scoreEnabled)
    else if (hasOptionScores) normalized.scoreEnabled = optionScores.some(score => score !== 0)
    normalized.choiceLayout = source.choiceLayout ?? config.choiceLayout ?? (['radio', 'checkbox'].includes(type) ? 'horizontal' : 'vertical')
    normalized.multiple = source.multiple ?? config.multiple ?? MULTI_CHOICE_TYPES.has(type)
  }
  if (type === 'table') {
    normalized.columns = normalizeOptions(source.columns ?? config.columns)
    normalized.rows = normalizeOptions(source.rows ?? config.rows)
    normalized.tableColumnSettings = (source.tableColumnSettings ?? config.tableColumnSettings ?? []).map(item => isObject(item) ? { ...item } : {})
    normalized.tableColumnTypes = normalizeOptions(source.tableColumnTypes ?? config.tableColumnTypes)
    normalized.tableScoreEnabled = Boolean(source.tableScoreEnabled ?? config.tableScoreEnabled)
    normalized.tableColumnScores = normalizeNumberArray(source.tableColumnScores ?? config.tableColumnScores)
    normalized.tableColumnOptionScores = normalizeScoreMatrix(source.tableColumnOptionScores ?? config.tableColumnOptionScores)
  }
  return normalized
}

function sortFieldTree(fields) {
  return [...fields]
    .sort((left, right) => Number(left.order ?? 0) - Number(right.order ?? 0))
    .map(field => ({ ...field, children: sortFieldTree(field.children || []) }))
}

/** Accept either the canonical nested response or normalized flat SQL rows. */
function hydrateFields(rawFields) {
  const source = asArray(rawFields)
  if (!source.length) return []

  const hasNestedChildren = source.some(field => Array.isArray(field?.children) && field.children.length > 0)
  const isFlat = source.some(field => field?.parentId !== undefined || field?.parentFieldId !== undefined)
  if (!isFlat || hasNestedChildren) return sortFieldTree(source.map((field, index) => normalizeField(field, index)))

  const nodes = new Map()
  source.forEach((field, index) => {
    const node = normalizeField({ ...field, children: [] }, index)
    nodes.set(node.id, node)
  })

  const roots = []
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(String(node.parentId)) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }

  return sortFieldTree(roots)
}

// Match the editor's 10%-minimum integer allocation so older equal-width
// rows acquire the same explicit widths when the draft is next saved.
function rowWidthsForPayload(row, count) {
  if (count === 1) return [100]
  const raw = row.columnWidths
  const weights = Array.isArray(raw) && raw.length === count && raw.every(value => Number.isFinite(Number(value)) && Number(value) > 0) ? raw.map(Number) : Array(count).fill(1)
  const values = Array(count).fill(0)
  let active = weights.map((_, index) => index)
  let remaining = 100
  while (active.length) {
    const sum = active.reduce((total, index) => total + weights[index], 0)
    const constrained = active.filter(index => remaining * weights[index] / sum < 10)
    if (!constrained.length) { active.forEach(index => { values[index] = remaining * weights[index] / sum }); break }
    constrained.forEach(index => { values[index] = 10; remaining -= 10 })
    active = active.filter(index => !constrained.includes(index))
  }
  const rounded = values.map(Math.floor)
  const missing = 100 - rounded.reduce((total, value) => total + value, 0)
  const ranking = values.map((value, index) => ({ index, fraction: value - rounded[index] })).sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  for (let index = 0; index < missing; index += 1) rounded[ranking[index % ranking.length].index] += 1
  return rounded
}

function buildFieldPayload(field, index, parentId = null) {
  const source = isObject(field) ? field : {}
  const children = source.children
  const id = asId(source.id ?? source.clientFieldId ?? source.publicId ?? (parentId ? `${parentId}-field-${index + 1}` : `field-${index + 1}`))
  const rest = { ...source }
  delete rest.children
  delete rest._server
  delete rest.clientFieldId
  delete rest.publicId
  delete rest.fieldType
  delete rest.fieldKey
  delete rest.isRequired
  delete rest.helpText
  delete rest.parentFieldId
  const payload = {
    ...cloneJson(rest),
    id,
    type: String(source.type ?? 'shortText'),
    key: source.key ?? `field-${index + 1}`,
    label: String(source.label ?? ''),
    help: source.help === undefined ? null : cloneJson(source.help),
    required: Boolean(source.required),
    order: index,
    parentId,
    validation: source.validation === undefined ? null : cloneJson(source.validation),
    mapping: source.mapping === undefined ? null : cloneJson(source.mapping),
    config: isObject(source.config) ? cloneJson(source.config) : {},
    logic: source.logic === undefined ? null : cloneJson(source.logic),
    extensions: isObject(source.extensions) ? cloneJson(source.extensions) : {},
    children: asArray(children).map((child, childIndex) => buildFieldPayload(child, childIndex, id)),
  }

  for (const key of ['customTheme', 'typography']) {
    const value = source[key] ?? parseConfig(source.config)[key]
    payload[key] = isObject(value) ? cloneJson(value) : {}
    payload.config[key] = payload[key]
  }
  payload.colorTheme = String(source.colorTheme ?? parseConfig(source.config).colorTheme ?? '')
  payload.config.colorTheme = payload.colorTheme
  payload.repeatable = Boolean(source.repeatable)
  payload.config = { ...payload.config, repeatable: payload.repeatable }
  if (source.minLength !== undefined || source.config?.minLength !== undefined) {
    payload.minLength = source.minLength ?? source.config.minLength
    payload.config = { ...payload.config, minLength: payload.minLength }
  }
  if (source.maxLength !== undefined || source.config?.maxLength !== undefined) {
    payload.maxLength = source.maxLength ?? source.config.maxLength
    payload.config = { ...payload.config, maxLength: payload.maxLength }
  }
  if (source.type === 'consent') {
    payload.consentText = String(source.consentText ?? payload.config.consentText ?? 'I agree and acknowledge')
    payload.config = { ...payload.config, consentText: payload.consentText }
  }
  if (source.placeholder !== undefined) payload.placeholder = source.placeholder
  if (['vitalTemperature', 'vitalPulse', 'vitalRespiratoryRate', 'vitalSystolicBP', 'vitalDiastolicBP', 'vitalOxygenSaturation', 'vitalBloodGlucose', 'vitalHeight', 'vitalWeight', 'vitalPainScore'].includes(source.type)) {
    payload.unit = source.unit === undefined ? null : String(source.unit)
    payload.referenceLow = asNullableNumber(source.referenceLow)
    payload.referenceHigh = asNullableNumber(source.referenceHigh)
    payload.decimalPlaces = source.decimalPlaces === undefined ? null : asNullableNumber(source.decimalPlaces)
    payload.config = { ...payload.config, unit: payload.unit, referenceLow: payload.referenceLow, referenceHigh: payload.referenceHigh }
  }
  if (source.type === 'calculated') {
    payload.calculation = source.calculation === undefined ? null : String(source.calculation)
    payload.calculationPreset = source.calculationPreset === undefined ? 'custom' : String(source.calculationPreset)
    payload.calcSources = isObject(source.calcSources) ? cloneJson(source.calcSources) : {}
    payload.resultUnit = source.resultUnit === undefined ? null : String(source.resultUnit)
    payload.decimalPlaces = source.decimalPlaces === undefined ? 2 : asNullableNumber(source.decimalPlaces)
    payload.config = { ...payload.config, calculation: payload.calculation, calculationPreset: payload.calculationPreset, calcSources: payload.calcSources, resultUnit: payload.resultUnit }
  }
  if (source.type === 'multiColumnRow' && payload.children.length >= 1 && payload.children.length <= 3) {
    payload.columnCount = payload.children.length
    payload.columnWidths = rowWidthsForPayload(source, payload.children.length)
  }
  if (source.type === 'displayText') {
    for (const key of ['noteText', 'textColor', 'backgroundColor', 'fontSize', 'noteBold']) { payload[key] = source[key]; payload.config[key] = source[key] }
    payload.required = false
    payload.repeatable = false
    payload.mapping = ''
    payload.mappingCode = ''
  }
  if (source.type === 'section') {
    payload.sectionScoreEnabled = Boolean(source.sectionScoreEnabled ?? parseConfig(source.config).sectionScoreEnabled)
    payload.config = { ...payload.config, sectionScoreEnabled: payload.sectionScoreEnabled }
    payload.accordion = Boolean(source.accordion)
    payload.accordionDefaultOpen = source.accordionDefaultOpen !== false
    payload.repeatable = Boolean(source.repeatable)
    if (payload.repeatable) payload.minInstances = 1
    else delete payload.minInstances
  }
  if (source.type === 'table') {
    const tableConfig = parseConfig(source.config)
    const columns = normalizeOptions(source.columns ?? tableConfig.columns)
    const rows = normalizeOptions(source.rows ?? tableConfig.rows)
    const tableColumnSettings = (source.tableColumnSettings ?? tableConfig.tableColumnSettings ?? []).map(item => isObject(item) ? { ...item } : {})
    const tableColumnTypes = normalizeOptions(source.tableColumnTypes ?? tableConfig.tableColumnTypes)
    const tableScoreEnabled = Boolean(source.tableScoreEnabled ?? tableConfig.tableScoreEnabled)
    const tableColumnScores = normalizeNumberArray(source.tableColumnScores ?? tableConfig.tableColumnScores)
    const tableColumnOptionScores = normalizeScoreMatrix(source.tableColumnOptionScores ?? tableConfig.tableColumnOptionScores)
    payload.columns = columns
    payload.rows = rows
    payload.tableColumnSettings = tableColumnSettings
    payload.tableColumnTypes = tableColumnTypes
    payload.tableScoreEnabled = tableScoreEnabled
    payload.tableColumnScores = tableColumnScores
    payload.tableColumnOptionScores = tableColumnOptionScores
    payload.config = { ...payload.config, columns, rows, tableColumnSettings, tableColumnTypes, tableScoreEnabled, tableColumnScores, tableColumnOptionScores }
  }
  if (CHOICE_TYPES.has(String(source.type))) {
    const choiceConfig = parseConfig(source.config)
    const rawChoiceOptions = source.options ?? source.answerOptions ?? choiceConfig.options
    const choiceOptions = normalizeOptions(rawChoiceOptions)
    const optionScores = normalizeOptionScores(source.optionScores ?? choiceConfig.optionScores, rawChoiceOptions)
    const scoreEnabled = Boolean(source.scoreEnabled ?? choiceConfig.scoreEnabled ?? optionScores.some(score => score !== 0))
    const choiceLayout = ['horizontal', 'vertical'].includes(source.choiceLayout ?? choiceConfig.choiceLayout)
      ? (source.choiceLayout ?? choiceConfig.choiceLayout)
      : (['radio', 'checkbox'].includes(source.type) ? 'horizontal' : 'vertical')
    const multiple = source.multiple ?? choiceConfig.multiple ?? MULTI_CHOICE_TYPES.has(source.type)
    // Keep choice data both at the documented top level and inside config.
    // Some API persistence adapters round-trip config but omit custom top-level
    // field properties; duplicating these values lets GetForm rehydrate either shape.
    payload.options = choiceOptions
    payload.optionScores = optionScores
    payload.scoreEnabled = scoreEnabled
    payload.choiceLayout = choiceLayout
    payload.multiple = Boolean(multiple)
    payload.config = { ...payload.config, options: choiceOptions, optionScores, scoreEnabled, choiceLayout, multiple: Boolean(multiple) }
  }
  if (source.type === 'zipCode') {
    payload.config = { ...payload.config, inputMode: 'numeric', minLength: 5, maxLength: 5, pattern: '^[0-9]{5}$' }
  }
  if (source.type === 'icd10Code') {
    payload.options = ICD10_COMMON.map(item => `${item.code} — ${item.description}`)
    payload.config = { ...payload.config, codeSystem: 'ICD-10', searchable: true, commonCodes: ICD10_COMMON.map(item => ({ ...item })) }
  }
  if (source.type === 'usState') {
    // The searchable state picker is a single value, stored as a full name.
    // Include names and postal abbreviations so a separate renderer can build it.
    payload.options = US_STATES.map(state => state.name)
    payload.config = { ...payload.config, searchable: true, valueFormat: 'name', stateOptions: US_STATES.map(state => ({ ...state })) }
  }
  if (source.type === 'dateOfBirth') {
    payload.config = { ...payload.config, isDateOfBirth: true, maxDate: new Date().toISOString().split('T')[0] }
    if (source.validation === undefined || source.validation === null) payload.validation = 'Date · no future dates'
  }
  if (source.type === 'newClaim') {
    payload.claimPage = String(source.claimPage || '')
    payload.config = { ...payload.config, claimPage: payload.claimPage }
  }
  return payload
}

/** Build the complete dynamic document; server-owned aggregates are excluded. */
export function buildFormDocument(form) {
  const source = isObject(form) ? form : {}
  return {
    schemaVersion: Number(source.schemaVersion ?? 1),
    id: asId(source.id ?? source.formKey ?? 'untitled-clinical-form'),
    name: String(source.name ?? 'Untitled clinical form'),
    description: String(source.description ?? ''),
    // The endpoint owns status transitions. This value is retained for DTO
    // compatibility and must be re-authorized by the backend.
    status: String(source.status ?? 'Draft'),
    version: String(source.version ?? '1.0'),
    tags: asArray(source.tags).map(tag => String(tag)),
    accent: source.accent ? String(source.accent) : null,
    metadata: isObject(source.metadata) ? cloneJson(source.metadata) : {},
    fields: asArray(source.fields).map((field, index) => buildFieldPayload(field, index, null)),
    logicRules: asArray(source.logicRules).map(rule => cloneJson(rule)),
    scoringEnabled: Boolean(source.scoringEnabled),
    scoreItems: asArray(source.scoreItems).map(item => cloneJson(item)),
    versions: asArray(source.versions).map(version => cloneJson(version)),
  }
}

/*
 * Keep the key stable for an exact retry without retaining the form document.
 * The fingerprint includes the complete request, so any changed field or
 * server version token naturally receives a new key.
 */
const idempotencyKeys = new Map()

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function requestFingerprint(value) {
  const text = stableJson(value)
  let first = 2166136261
  let second = 2246822519
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 16777619)
    second = Math.imul(second ^ code, 3266489917)
  }
  const hex = `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
  return `${hex}${hex}`
}

function idempotencyKeyFor(operation, request) {
  const fingerprint = `${operation}:${requestFingerprint(request)}`
  if (!idempotencyKeys.has(fingerprint)) {
    const random = globalThis.crypto?.randomUUID?.()
    idempotencyKeys.set(fingerprint, random || `form-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  }
  return idempotencyKeys.get(fingerprint)
}

function serverValues(form = {}) {
  return {
    formId: form._server?.formId ?? form.formId ?? null,
    versionId: form._server?.versionId ?? form.versionId ?? null,
    rowVersion: form._server?.rowVersion ?? form.rowVersion ?? null,
    status: form._server?.status ?? form.status ?? null,
  }
}

function overrideOr(value, overrides, key) {
  return Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : value
}

export function buildFormEnvelope(form, overrides = {}) {
  const server = serverValues(form)
  const document = buildFormDocument(form)
  const formId = overrideOr(server.formId, overrides, 'formId') ?? null
  const versionId = overrideOr(server.versionId, overrides, 'versionId') ?? null
  const expectedRowVersion = overrideOr(server.rowVersion, overrides, 'expectedRowVersion') ?? null
  const operation = overrides.operation ?? 'saveDraft'
  return {
    formId,
    versionId,
    expectedRowVersion,
    idempotencyKey: overrides.idempotencyKey ?? idempotencyKeyFor(operation, {
      formId,
      versionId,
      expectedRowVersion,
      form: document,
    }),
    form: document,
  }
}

async function post(path, body, signal) {
  return apiFetch(path, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  })
}

export async function getFormList(filters = {}, signal) {
  const raw = await post(FORM_BUILDER_ENDPOINTS.list, {
    status: filters.status ?? 'All',
    search: filters.search ?? '',
    tag: filters.tag ?? null,
    page: filters.page ?? 1,
    pageSize: filters.pageSize ?? 25,
  }, signal)
  const envelope = unwrapData(raw)
  const items = readListItems(raw)
  return {
    items: items.map(normalizeSummary),
    page: asNumber(envelope?.page ?? filters.page ?? 1, 1),
    pageSize: asNumber(envelope?.pageSize ?? filters.pageSize ?? 25, 25),
    total: asNumber(envelope?.total ?? items.length, items.length),
  }
}

export async function getForm({ formId, versionId } = {}, signal) {
  if (!formId) throw new Error('A form ID is required.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.detail, { formId, versionId: versionId || null }, signal)
  return normalizeDetail(raw)
}

export async function createForm(form, signal) {
  const request = buildFormEnvelope(form, {
    operation: 'create',
    formId: null,
    versionId: null,
    expectedRowVersion: null,
  })
  const raw = await post(FORM_BUILDER_ENDPOINTS.create, request, signal)
  const saved = normalizeDetail(raw, { ...form, ...request.form })
  if (!saved._server.formId) throw new Error('CreateForm did not return a form ID. Reload the library before retrying.')
  return saved
}

// Library delete is a soft-delete operation on the agreed CreateForm endpoint.
// Only the existing server form ID and inactive flag are sent, not a new form.
export async function deleteForm({ formId } = {}, signal) {
  const id = asId(formId).trim()
  if (!id) throw new Error('A form ID is required to delete a form.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.create, { formId: id, inactive: true }, signal)
  const result = unwrapData(raw)
  if (result === false || result?.success === false || result?.isSuccess === false || result?.inactive === false) {
    throw new Error(result?.message || 'The form could not be marked inactive.')
  }
  return result
}

export async function saveDraft(form, signal) {
  const server = serverValues(form)
  const status = String(form._server?.status ?? form.status ?? server.status ?? '').toLowerCase()
  const startsDraftFromPublished = form._draftFromPublished === true || status === 'published'
  const request = buildFormEnvelope(form, {
    // A published version is immutable. SaveDraft creates the new draft when
    // the existing form is identified but versionId is explicitly null.
    versionId: startsDraftFromPublished ? null : server.versionId,
  })
  const raw = await post(FORM_BUILDER_ENDPOINTS.saveDraft, request, signal)
  // A new draft must not inherit the old published version ID if the backend
  // omits it from an acknowledgement; doing so could target the wrong version.
  const sent = { ...form, ...request.form }
  const fallback = startsDraftFromPublished ? { ...sent, status: 'Draft', versionId: '', _server: { ...(form._server || {}), status: 'Draft', versionId: '' } } : sent
  const saved = normalizeDetail(raw, fallback)
  if (startsDraftFromPublished && !saved._server.versionId) throw new Error('SaveDraft did not return the new draft version ID. Reload the form before saving again.')
  return saved
}

export async function publishForm(form, signal) {
  const server = serverValues(form)
  if (!server.formId || !server.versionId) throw new Error('Save the form before publishing it.')
  const request = {
    formId: server.formId,
    versionId: server.versionId,
    expectedRowVersion: server.rowVersion ?? null,
    // Publish receives the same complete configuration as SaveDraft. The
    // backend must accept and validate this versioned form document.
    form: buildFormDocument(form),
  }
  const raw = await post(FORM_BUILDER_ENDPOINTS.publish, {
    ...request,
    idempotencyKey: idempotencyKeyFor('publish', request),
  }, signal)
  // Publish is a transition of the saved version, not a replacement document.
  // Keep the saved definition when an acknowledged response is ID-only.
  return normalizeDetail(raw, { ...form, status: 'Published', _server: { ...(form._server || {}), status: 'Published' } })
}

export async function setFormStatus(form, status, signal) {
  const server = serverValues(form)
  if (!server.formId) throw new Error('A form ID is required.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.status, {
    formId: server.formId,
    status,
    expectedRowVersion: server.rowVersion ?? null,
  }, signal)
  return normalizeDetail(raw, { ...form, status, _server: { ...(form._server || {}), status } })
}

export async function duplicateForm({ formId, versionId, newName }, signal) {
  if (!formId) throw new Error('A form ID is required.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.duplicate, {
    sourceFormId: formId,
    sourceVersionId: versionId || null,
    newName: String(newName || '').trim() || 'Copy',
  }, signal)
  return normalizeDetail(raw)
}

export async function deleteFormVersion({ versionId } = {}, signal) {
  const selectedVersionId = asId(versionId).trim()
  if (!selectedVersionId) throw new Error('An exact version ID is required to delete a form version.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.deleteFormVersion, { versionId: selectedVersionId }, signal)
  const result = unwrapData(raw)
  if (result === false || result?.error || result?.success === false || result?.isSuccess === false) {
    const responseError = result?.error
    const error = new Error(responseError?.message || result?.message || 'The form version could not be deleted.')
    error.code = responseError?.code || result?.code
    error.correlationId = responseError?.correlationId || result?.correlationId
    throw error
  }
  return { ...(isObject(result) ? result : {}), versionId: selectedVersionId, raw: result }
}

export async function searchResponses({ formId, versionId, fieldKey, value, page = 1, pageSize = 25 } = {}, signal) {
  if (!formId) throw new Error('A form ID is required.')
  if (!fieldKey) throw new Error('A field key is required to search responses.')
  const raw = await post(FORM_BUILDER_ENDPOINTS.responses, {
    formId,
    versionId: versionId || null,
    fieldKey,
    value: value ?? '',
    page,
    pageSize,
  }, signal)
  const envelope = unwrapData(raw)
  const items = readListItems(raw).map(normalizeResponse)
  return {
    items,
    page: asNumber(envelope?.page ?? page, page),
    pageSize: asNumber(envelope?.pageSize ?? pageSize, pageSize),
    total: asNumber(envelope?.total ?? items.length, items.length),
  }
}

function serverOwnedFieldKeys(fields, result = new Set()) {
  asArray(fields).forEach(field => {
    if (['calculated', 'hidden', 'newClaim'].includes(field?.type) && field.key) result.add(String(field.key))
    serverOwnedFieldKeys(field?.children, result)
  })
  return result
}

/** Build the response contract without client-calculated or non-answer values. */
export function buildResponsePayload(payload = {}) {
  if (!isObject(payload)) throw new Error('A form response payload is required.')
  const server = serverValues(payload.form || payload)
  const formId = payload.formId ?? server.formId
  const versionId = payload.versionId ?? server.versionId
  if (!formId || !versionId) throw new Error('A published form version is required.')
  if (!Array.isArray(payload.answers)) throw new Error('Form response answers must be an array.')

  const serverOwned = serverOwnedFieldKeys(payload.form?.fields)
  const answers = payload.answers
    .filter(answer => isObject(answer) && answer.fieldId && answer.fieldKey && answer.value !== undefined && !serverOwned.has(String(answer.fieldKey)))
    .map(answer => ({
      fieldId: asId(answer.fieldId),
      fieldKey: String(answer.fieldKey),
      value: cloneJson(answer.value),
    }))

  return {
    formId: asId(formId),
    versionId: asId(versionId),
    patientId: payload.patientId ?? null,
    appointmentId: payload.appointmentId ?? null,
    channel: String(payload.channel ?? 'patientPortal'),
    answers,
    signature: payload.signature === undefined ? null : cloneJson(payload.signature),
  }
}

export async function authenticateSignatureCredentials({ username, email, password }, signal) {
  // Username is the login id now. `email` is kept only as a legacy fallback
  // so older callers passing { email } keep working.
  const loginUsername = String(username ?? email ?? '').trim()
  if (!loginUsername || !password) throw new Error('Enter a valid username and password.')
  let raw
  try {
    raw = await post(FORM_BUILDER_ENDPOINTS.login, { username: loginUsername, password: String(password) }, signal)
  } catch (error) {
    const detail = String(error?.message ?? '').toUpperCase()
    if (detail.includes('INVALID_PASSWORD') || detail.includes('INVALID_USERNAME') || detail.includes('INVALID_USER') || detail.includes('INVALID_EMAIL')) throw new Error('Invalid username or password.')
    throw new Error(error?.message || 'Could not verify the signer credentials.')
  }
  const result = unwrapData(raw)
  if (!isObject(result) || result.error) {
    const code = String(result?.error ?? '').toUpperCase()
    throw new Error(code === 'INVALID_PASSWORD' || code === 'INVALID_USERNAME' || code === 'INVALID_USER' || code === 'INVALID_EMAIL'
      ? 'Invalid username or password.'
      : String(result?.message || 'Could not verify the signer credentials.'))
  }
  const authUser = isObject(result.user) ? result.user : {}
  const user = isObject(authUser.user) ? authUser.user : authUser
  const accessToken = authUser.accessToken ?? result.accessToken
  if (!accessToken) throw new Error('The sign-in response did not confirm the signer credentials.')
  // Never return or persist the access token/password from this one-time check.
  // Backend returns userName (capital N) alongside email in the inner user object:
  // { user: { accessToken, user: { id, fullName, email, userName, ... } } }
  // Pick userName from there — do NOT fall back to email.
  const resolvedUsername = String(user.userName ?? user.username ?? user.user_name ?? authUser.userName ?? authUser.username ?? authUser.user_name ?? loginUsername).trim()
  return {
    id: user.id ?? user.userId ?? null,
    fullName: String(user.fullName ?? user.name ?? resolvedUsername).trim(),
    username: resolvedUsername,
    email: String(user.email ?? authUser.email ?? '').trim(),
    userType: String(user.userType ?? ''),
  }
}

export async function submitFormResponse(payload, signal) {
  const raw = await post(FORM_BUILDER_ENDPOINTS.submitResponse, buildResponsePayload(payload), signal)
  const result = unwrapData(raw)
  return {
    responseId: asId(result?.responseId ?? result?.publicId ?? result?.id),
    status: String(result?.status ?? 'Submitted'),
    totalScore: result?.totalScore ?? null,
    submittedAtUtc: result?.submittedAtUtc ?? null,
  }
}

export const formBuilderApi = {
  getFormList,
  getForm,
  createForm,
  deleteForm,
  saveDraft,
  publishForm,
  setFormStatus,
  duplicateForm,
  searchResponses,
  deleteFormVersion,
  submitFormResponse,
  authenticateSignatureCredentials,
  buildFormDocument,
  buildFormEnvelope,
  buildResponsePayload,
  endpoints: FORM_BUILDER_ENDPOINTS,
}

export default formBuilderApi
