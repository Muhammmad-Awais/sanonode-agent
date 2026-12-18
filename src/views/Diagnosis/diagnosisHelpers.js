/**
 * diagnosisHelpers.js — pure functions for the Diagnosis screen.
 * Normalising what the API returns, validating the form, building payloads.
 * No fetch, no React — see tests/diagnosisHelpers.test.mjs.
 */
import { FORM_FIELDS, LIMITS } from './constants.js'

const text = value => (value === null || value === undefined ? '' : String(value).trim())
/**
 * Whatever the API (or a caller) hands us, give back an ARRAY. Never throws.
 * The list endpoint answers `{ ...counts, data: [] }`, some proxies wrap that
 * once more, and a stale caller may pass a page object around — all of it ends
 * up as rows, and anything unrecognisable ends up as an empty list.
 */
export const asRows = value => {
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  if (Array.isArray(value.rows)) return value.rows
  if (Array.isArray(value.data)) return value.data
  if (Array.isArray(value.result)) return value.result
  if (Array.isArray(value.items)) return value.items
  return []
}

const asList = raw => {
  let current = raw
  for (let depth = 0; depth < 4 && current && typeof current === 'object' && !Array.isArray(current); depth += 1) {
    const found = asRows(current)
    if (found.length) return found
    if (Array.isArray(current.data) || Array.isArray(current.result) || Array.isArray(current.rows)) return found
    current = current.data ?? current.result ?? current.items ?? null
  }
  return Array.isArray(current) ? current : []
}
const idOf = value => {
  const id = Number(text(value))
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

/* ------------------------------- normalise -------------------------------- */

export function normalizeDiagnosis(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    id: idOf(raw.id),
    code: text(raw.code).toUpperCase(),
    name: text(raw.name),
    description: text(raw.description),
    shortDescription: text(raw.shortDescription),
    patientId: idOf(raw.patientId),
    practiceId: idOf(raw.practiceId),
    active: raw.inActive !== true,
    updatedDate: text(raw.updatedDate || raw.clientUpdateddate || raw.createdDate)
  }
}

export function normalizeDiagnosisList(raw) {
  const seen = new Set()
  return asList(raw)
    .map(normalizeDiagnosis)
    .filter(row => row && row.code && !(row.id && seen.has(row.id)) && (row.id ? seen.add(row.id) : true))
}

/** getDiagnosisById may answer with the object, `{ data }`, or a one-item list. */
export function normalizeDiagnosisDetail(raw) {
  const single = Array.isArray(raw) ? raw[0] : raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : Array.isArray(raw?.data) ? raw.data[0] : raw
  return normalizeDiagnosis(single)
}

/* ---------------------------------- form ---------------------------------- */

export const emptyRecord = () => ({ id: 0, code: '', name: '', shortDescription: '', description: '', patientId: 0, patient: null, active: true })

export function toFormValues(record) {
  if (!record) return emptyRecord()
  return { ...emptyRecord(), ...record, patient: record.patientId ? { id: record.patientId, name: `Patient #${record.patientId}` } : null }
}

export const trimFieldValue = (name, value) => (typeof value === 'string' ? (name === 'code' ? value.trim().toUpperCase() : value.trim()) : value)

export function validateField(name, values) {
  const field = FORM_FIELDS.find(item => item.name === name)
  if (!field) return ''
  const value = text(values?.[name])
  if (field.required && !value) return `${field.label} is required.`
  if (field.maxLength && value.length > field.maxLength) return `${field.label} must be ${field.maxLength} characters or fewer.`
  if (name === 'code' && value && !/^[A-Z0-9][A-Z0-9.\-]*$/i.test(value)) return 'Use letters, numbers, dots or dashes only.'
  return ''
}

export function validateDiagnosis(values) {
  const errors = {}
  for (const field of FORM_FIELDS) {
    const message = validateField(field.name, values)
    if (message) errors[field.name] = message
  }
  return { errors, count: Object.keys(errors).length }
}

/** The body `POST /Diagnosis/AddEditDiagnosis` takes (the Diagnosis schema). */
export function buildSavePayload(values, { id = 0 } = {}) {
  const code = text(values.code).toUpperCase()
  return {
    id: idOf(id || values.id),
    code,
    practiceId: idOf(values.practiceId) || null,
    description: text(values.description),
    shortDescription: text(values.shortDescription),
    inActive: values.active === false,
    createdDate: null,
    updatedDate: null,
    createdBy: null,
    updatedBy: null,
    clientCreateddate: null,
    clientUpdateddate: null,
    name: text(values.name) || code,
    patientId: idOf(values.patientId) || null
  }
}

/** Deactivate / reactivate = the same record, saved again with `inActive` flipped. */
export const buildStatusPayload = (row, active) => buildSavePayload({ ...row, active }, { id: row.id })

/* -------------------------------- filters --------------------------------- */

export const EMPTY_FILTERS = Object.freeze({ code: '', description: '', patientId: 0, patient: null })

export const hasFilters = filters =>
  text(filters.code) !== '' || text(filters.description) !== '' || idOf(filters.patientId) > 0

/** Which endpoint a set of filters maps to. */
export function searchMode(filters) {
  if (idOf(filters.patientId) > 0) return 'patient'
  if (text(filters.code) || text(filters.description)) return 'search'
  return 'all'
}


/**
 * The list *page* — the envelope GET /Diagnosis/getDiagnosis answers with:
 *
 *   { totalRecords, pageNumber, pageSize, totalPages,
 *     hasPreviousPage, hasNextPage, data: [] }
 *
 * Same guards as the other registers: `totalPages` is floored at 1 because the
 * API sends 0 for an empty result, and a bare array is treated as a single page.
 */
export function normalizeDiagnosisPage(payload) {
  /* Descend through `{ data: { ...counts } }` wrappers, but stop the moment the
     object in hand actually carries the counts or the array. */
  let envelope = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const carriesPage = value => Boolean(value) && typeof value === 'object' &&
    (value.totalRecords !== undefined || value.totalPages !== undefined ||
     value.pageNumber !== undefined || Array.isArray(value.data) || Array.isArray(value.rows))
  for (let depth = 0; depth < 4 && !carriesPage(envelope); depth += 1) {
    const inner = envelope.data ?? envelope.result ?? null
    if (!inner || typeof inner !== 'object' || Array.isArray(inner)) break
    envelope = inner
  }
  /* Rows come from the PAYLOAD, not the descended envelope: normalizeDiagnosisList
     unwraps `{ data: ... }` by itself and also accepts a bare array. */
  const rows = normalizeDiagnosisList(payload)

  const requestedSize = Number(envelope.pageSize)
  const pageSize = Number.isSafeInteger(requestedSize) && requestedSize > 0
    ? Math.min(requestedSize, 1000)
    : Math.max(rows.length, 1)

  const requestedPage = Number(envelope.pageNumber)
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1

  const totalValue = Number(envelope.totalRecords ?? envelope.TotalRecords ?? envelope.totalCount)
  const totalRecords = Number.isFinite(totalValue) && totalValue >= 0 ? Math.trunc(totalValue) : rows.length

  const pagesValue = Number(envelope.totalPages ?? envelope.TotalPages)
  const totalPages = Number.isFinite(pagesValue) && pagesValue > 0
    ? Math.ceil(pagesValue)
    : Math.max(1, Math.ceil(totalRecords / pageSize))

  const from = rows.length && totalRecords ? (pageNumber - 1) * pageSize + 1 : 0
  const to = from ? Math.min(totalRecords, from + rows.length - 1) : 0

  const hasPreviousPage = typeof envelope.hasPreviousPage === 'boolean'
    ? envelope.hasPreviousPage
    : pageNumber > 1
  const hasNextPage = typeof envelope.hasNextPage === 'boolean'
    ? envelope.hasNextPage
    : pageNumber < totalPages

  return { rows, pageNumber, pageSize, totalRecords, totalPages, hasPreviousPage, hasNextPage, from, to }
}

const DEFAULT_PAGE_SIZE = 10

/** A page cut out of an in-memory result set (search / patient mode). */
export function buildPage(rows, pageNumber, pageSize) {
  const list = Array.isArray(rows) ? rows : []
  const size = Math.max(1, Math.trunc(Number(pageSize) || DEFAULT_PAGE_SIZE))
  const totalRecords = list.length
  const totalPages = Math.max(1, Math.ceil(totalRecords / size))
  const page = Math.min(Math.max(1, Math.trunc(Number(pageNumber) || 1)), totalPages)
  const start = (page - 1) * size
  const slice = list.slice(start, start + size)
  return {
    rows: slice,
    pageNumber: page,
    pageSize: size,
    totalRecords,
    totalPages,
    hasPreviousPage: page > 1,
    hasNextPage: page < totalPages,
    from: totalRecords ? start + 1 : 0,
    to: totalRecords ? Math.min(totalRecords, start + slice.length) : 0
  }
}

export const LIMIT = LIMITS
