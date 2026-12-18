/**
 * proceduresHelpers.js — pure functions for the Procedures screen.
 * No fetch, no React — see tests/proceduresHelpers.test.mjs.
 */
import { FORM_FIELDS, LIMITS } from './constants.js'

const text = value => (value === null || value === undefined ? '' : String(value).trim())
const asList = raw => (Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.result) ? raw.result : [])
const idOf = value => {
  const id = Number(text(value))
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}
const numberOr = (value, fallback) => {
  const n = Number(text(value))
  return text(value) !== '' && Number.isFinite(n) ? n : fallback
}

/* ------------------------------- normalise -------------------------------- */

export function normalizeProcedure(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    id: idOf(raw.id),
    code: text(raw.code).toUpperCase(),
    description: text(raw.description),
    charges: numberOr(raw.charges, 0),
    units: numberOr(raw.units, 1),
    modifier1: text(raw.modifier1).toUpperCase(),
    modifier2: text(raw.modifier2).toUpperCase(),
    modifier3: text(raw.modifier3).toUpperCase(),
    modifier4: text(raw.modifier4).toUpperCase(),
    practiceId: idOf(raw.practiceId),
    active: raw.inActive !== true,
    updatedDate: text(raw.updatedDate || raw.clientUpdateddate || raw.createdDate)
  }
}

export function normalizeProcedureList(raw) {
  const seen = new Set()
  return asList(raw)
    .map(normalizeProcedure)
    .filter(row => row && row.code && !(row.id && seen.has(row.id)) && (row.id ? seen.add(row.id) : true))
}

/**
 * The list *page* — the envelope GET /Procedures/GetProceduresList answers with:
 *
 *   { totalRecords, pageNumber, pageSize, totalPages,
 *     hasPreviousPage, hasNextPage, data: [] }
 *
 * The rows inside one page are normalised exactly as before (duplicates by id
 * dropped), but every COUNT comes from the server: `rows` is now one page, so
 * counting it would report "10 total" for a 4-page register.
 *
 * `totalPages` is floored at 1 because the API sends 0 for an empty result, and
 * a bare array is still treated as a single page so an older contract cannot
 * blank the register.
 */
export function normalizeProcedurePage(payload) {
  const envelope = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const rows = normalizeProcedureList(payload)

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

export function normalizeProcedureDetail(raw) {
  const single = Array.isArray(raw) ? raw[0] : raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : Array.isArray(raw?.data) ? raw.data[0] : raw
  return normalizeProcedure(single)
}

/* ---------------------------------- form ---------------------------------- */

export const emptyRecord = () => ({ id: 0, code: '', description: '', charges: '', units: '1', modifier1: '', modifier2: '', modifier3: '', modifier4: '', active: true })

export function toFormValues(record) {
  if (!record) return emptyRecord()
  return { ...emptyRecord(), ...record, charges: String(record.charges ?? ''), units: String(record.units ?? '1') }
}

export const trimFieldValue = (name, value) => {
  if (typeof value !== 'string') return value
  if (name === 'code' || name.startsWith('modifier')) return value.trim().toUpperCase()
  return value.trim()
}

export function validateField(name, values) {
  const field = FORM_FIELDS.find(item => item.name === name)
  if (!field) return ''
  const value = text(values?.[name])
  if (field.required && !value) return `${field.label} is required.`
  if (!value) return ''
  if (field.maxLength && value.length > field.maxLength) return `${field.label} must be ${field.maxLength} characters or fewer.`
  if (name === 'code' && !/^[A-Z0-9][A-Z0-9.\-]*$/i.test(value)) return 'Use letters, numbers, dots or dashes only.'
  if (name.startsWith('modifier') && !/^[A-Z0-9]{2}$/i.test(value)) return 'A modifier is two letters or digits.'
  if (field.type === 'number') {
    const n = Number(value)
    if (!Number.isFinite(n)) return `${field.label} must be a number.`
    if (n < 0) return `${field.label} cannot be negative.`
    if (field.max !== undefined && n > field.max) return `${field.label} must be ${field.max} or less.`

    if (name === 'charges') {
      const decimalLimit = LIMITS.CHARGES_DECIMALS
      const decimalPattern = new RegExp(`^\\d+(?:\\.\\d{0,${decimalLimit}})?$`)
      if (!decimalPattern.test(value)) return `Charges can have no more than ${decimalLimit} decimal places.`
    } else if (!Number.isInteger(n)) {
      return `${field.label} must be a whole number.`
    }
  }
  return ''
}

export function validateProcedure(values) {
  const errors = {}
  for (const field of FORM_FIELDS) {
    const message = validateField(field.name, values)
    if (message) errors[field.name] = message
  }
  return { errors, count: Object.keys(errors).length }
}

/** The body `POST /Procedures/AddProcedures` takes; charges allow cents and units remain integers. */
export function buildSavePayload(values, { id = 0 } = {}) {
  return {
    id: idOf(id || values.id),
    practiceId: idOf(values.practiceId) || null,
    code: text(values.code).toUpperCase(),
    description: text(values.description),
    inActive: values.active === false,
    createdDate: null,
    updatedDate: null,
    createdBy: null,
    updatedBy: null,
    charges: Number(numberOr(values.charges, 0).toFixed(LIMITS.CHARGES_DECIMALS)),
    units: Math.round(numberOr(values.units, 1)),
    modifier1: text(values.modifier1).toUpperCase(),
    modifier2: text(values.modifier2).toUpperCase(),
    modifier3: text(values.modifier3).toUpperCase(),
    modifier4: text(values.modifier4).toUpperCase(),
    clientUpdateddate: null,
    clientCreateddate: null
  }
}

export const buildStatusPayload = (row, active) => buildSavePayload({ ...row, active }, { id: row.id })

/* -------------------------------- filters --------------------------------- */
/* There is no search endpoint: GetProceduresList is fetched once and filtered here. */

export const EMPTY_FILTERS = Object.freeze({ q: '', status: 'active' })

export const hasFilters = filters => text(filters.q) !== '' || (filters.status || 'all') !== 'all'

export function applyFilters(rows, filters = {}) {
  const q = text(filters.q).toLowerCase()
  const status = filters.status || 'all'
  return rows.filter(row => {
    if (status === 'active' && !row.active) return false
    if (status === 'inactive' && row.active) return false
    if (!q) return true
    return row.code.toLowerCase().includes(q) || row.description.toLowerCase().includes(q) || [row.modifier1, row.modifier2, row.modifier3, row.modifier4].some(m => m && m.toLowerCase() === q)
  })
}

export const formatMoney = value => {
  const n = Number(value)
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : '—'
}

export const LIMIT = LIMITS