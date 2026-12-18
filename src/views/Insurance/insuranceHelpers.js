/**
 * insuranceHelpers.js — normalisation, validation and payload building
 * ============================================================================
 * Same contract as `Patients/patientsHelpers.js`: every value from the server is
 * normalised here before it reaches React state, and every value sent to the
 * server is built here. Components never assemble a payload and never decide
 * what is valid.
 *
 * Principles
 *  - ALLOWLIST, never "spread the object": a field this module does not know is
 *    dropped, so a later API addition cannot leak into the screen or a log.
 *  - Validate the RAW input. Capping first would make every "too long" rule
 *    unreachable and silently truncate an entry.
 *  - The audit fields the API expects back are echoed from the record, never
 *    invented here.
 * ============================================================================
 */
import { EMPTY_INSURANCE, FIELD_BY_NAME, LIMITS, OPTIONS, fieldsOf } from './constants'
import { email as sharedEmail, formatPhone as sharedPhone, onlyDigits, website as sharedWebsite } from '../../utils/validation'
import { stripControlCharacters } from '../../utils/text'

/**
 * Payer type is a fixed list. Records saved by the old code may hold a value
 * truncated to 20 chars ('Third Party Administ'); map such values back to the
 * full option so the select shows a real choice instead of a stray one.
 */
const PAYER_TYPE_OPTIONS = OPTIONS.payerTypeCode || []
/* Records saved before the SBR09 list existed hold free-text payer types. */
const LEGACY_PAYER_TYPE = Object.freeze({
  commercial: 'CI',
  government: 'MB',
  'third party administrator': 'ZZ',
  'third party administ': 'ZZ',
  'self-funded': 'ZZ',
  'self funded': 'ZZ',
  other: 'ZZ'
})
export function canonicalPayerType(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const lowered = text.toLowerCase()
  const byCode = PAYER_TYPE_OPTIONS.find(option => option.value.toLowerCase() === lowered)
  if (byCode) return byCode.value
  const byLabel = PAYER_TYPE_OPTIONS.find(option => option.label.toLowerCase() === lowered)
  if (byLabel) return byLabel.value
  if (LEGACY_PAYER_TYPE[lowered]) return LEGACY_PAYER_TYPE[lowered]
  return text
}

/** Label for a stored code, for the table / details ("CI – Commercial Insurance Co."). */
export function payerTypeLabel(value) {
  const code = canonicalPayerType(value)
  return PAYER_TYPE_OPTIONS.find(option => option.value === code)?.label || code
}

export function toRawText(value) {
  if (value === null || value === undefined) return ''
  return stripControlCharacters(value).trim()
}

export function toInt(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

export function toBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

export function normalizePhone(value) {
  return onlyDigits(value, LIMITS.PHONE_DIGITS)
}

export function formatPhone(value) {
  const digits = onlyDigits(value, LIMITS.PHONE_DIGITS)
  return digits.length === 10 ? sharedPhone(digits) : toRawText(value) || '—'
}

export function normalizeWebsite(value) {
  const text = toRawText(value)
  if (!text) return ''
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(text)) return text
  return `https://${text}`
}

export function validateWebsite(value) {
  return sharedWebsite(value, 'Website')
}

export function normalizeInsuranceRow(raw) {
  if (!raw || typeof raw !== 'object') return null

  const id = toInt(raw.id ?? raw.insuranceId)
  if (id <= 0) return null

  const active = raw.active !== undefined ? toBool(raw.active) : !toBool(raw.inactive)

  return {
    id,
    name: toRawText(raw.name ?? raw.planName).slice(0, LIMITS.NAME_MAX) || `Plan #${id}`,
    payer: toRawText(raw.payer ?? raw.payerName).slice(0, LIMITS.NAME_MAX),
    payerId: toRawText(raw.payerId).slice(0, LIMITS.CODE_MAX),
    payerTypeCode: toRawText(raw.payerTypeCode),
    programType: toRawText(raw.programType),
    copay: toRawText(raw.copay),
    phoneNo: normalizePhone(raw.phoneNo),
    city: toRawText(raw.city).slice(0, LIMITS.CITY_MAX),
    state: toRawText(raw.state).slice(0, 2).toUpperCase(),
    active,
    inactive: !active
  }
}

export function normalizeInsuranceList(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.records)
          ? payload.records
          : Array.isArray(payload?.result)
            ? payload.result
            : Array.isArray(payload?.data?.items)
              ? payload.data.items
              : []

  const byId = new Map()
  for (const item of list) {
    const row = normalizeInsuranceRow(item)
    if (row && !byId.has(row.id)) byId.set(row.id, row)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The list *page* — the envelope POST /Insurance/GetInsuranceList answers with:
 *
 *   { totalRecords, pageNumber, pageSize, totalPages,
 *     hasPreviousPage, hasNextPage, data: [] }
 *
 * Every number here is read from the server, because `rows` is now only ONE
 * page of the result — counting it would report "10 total" for 137 plans.
 *
 * The guards are the point: `totalPages` comes back as 0 for an empty result,
 * so it is floored at 1; and a bare array (the previous contract) still has to
 * render as a single page instead of throwing.
 */
export function normalizeInsurancePage(payload) {
  const envelope = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const rows = normalizeInsuranceList(payload)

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

  /* An empty page reports 0–0 even when the search has rows elsewhere, which is
     what tells the footer "you are past the end", not "there is no data". */
  const from = rows.length && totalRecords ? (pageNumber - 1) * pageSize + 1 : 0
  const to = from ? Math.min(totalRecords, from + rows.length - 1) : 0

  /* The server's own flags win; the arithmetic is only a fallback. */
  const hasPreviousPage = typeof envelope.hasPreviousPage === 'boolean'
    ? envelope.hasPreviousPage
    : pageNumber > 1
  const hasNextPage = typeof envelope.hasNextPage === 'boolean'
    ? envelope.hasNextPage
    : pageNumber < totalPages

  return { rows, pageNumber, pageSize, totalRecords, totalPages, hasPreviousPage, hasNextPage, from, to }
}

export function normalizeInsuranceDetail(raw) {
  const source = raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' ? raw.data : raw
  const values = { ...EMPTY_INSURANCE }
  if (!source || typeof source !== 'object') return values

  values.id = toInt(source.id)
  values.name = toRawText(source.name ?? source.planName)
  values.payer = toRawText(source.payer ?? source.payerName)
  values.payerId = toRawText(source.payerId)
  values.payerTypeCode = canonicalPayerType(toRawText(source.payerTypeCode))
  values.procedureCode = toRawText(source.procedureCode)
  values.payerProgram = toRawText(source.payerProgram)
  values.phoneNo = normalizePhone(source.phoneNo)
  values.faxNo = normalizePhone(source.faxNo)
  values.email = toRawText(source.email)
  values.webSite = toRawText(source.webSite ?? source.website)
  values.address = toRawText(source.address)
  values.city = toRawText(source.city)
  values.state = toRawText(source.state).slice(0, 2).toUpperCase()
  values.zipcode = toRawText(source.zipcode ?? source.zip)
  values.copay = toRawText(source.copay)
  values.programType = toRawText(source.programType)
  values.insuranceType = toRawText(source.insuranceType)

  values.active = source.active !== undefined ? toBool(source.active) : !toBool(source.inactive)
  values.inactive = !values.active

  values.practiceId = toInt(source.practiceId)
  values.createdBy = toRawText(source.createdBy)
  values.updatedBy = toRawText(source.updatedBy)


  return values
}

export function trimFieldValue(fieldOrName, value) {
  const field = typeof fieldOrName === 'string' ? FIELD_BY_NAME[fieldOrName] : fieldOrName
  if (!field) return value
  if (!['text', 'email', 'tel'].includes(field.type)) return value

  if (field.type === 'tel') {
    const text = String(value ?? '')

    return /\d/.test(text) ? normalizePhone(text) : toRawText(text)
  }

  const text = toRawText(value)
  if (field.name === 'webSite') return normalizeWebsite(text)
  return text
}

const optionValues = field => (field.options || []).map(option => option.value)

function copayError(field, text) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return `${field.label} must be an amount with at most ${LIMITS.COPAY_DECIMALS} decimal places.`
  }
  const amount = Number(text)
  if (!Number.isFinite(amount)) return `${field.label} must be an amount.`
  if (amount < 0) return `${field.label} cannot be negative.`
  if (amount > LIMITS.COPAY_MAX) return `${field.label} looks too large — check the amount.`
  return ''
}

export function validateField(name, values) {
  const field = FIELD_BY_NAME[name]
  if (!field) return ''

  const raw = values?.[name]
  const text = toRawText(raw)
  const required = Boolean(field.required)

  if (field.type === 'checkbox') return ''

  if (!text) return required ? `${field.label} is required.` : ''

  if (field.type === 'select') {
    const allowed = optionValues(field)

    if (name === 'state') {
      if (!/^[A-Za-z]{2}$/.test(text)) return 'Choose a two-letter state code.'
      return ''
    }
    if (allowed.includes(text)) return ''
    if (field.allowFreeText) return ''
    return `Choose a valid ${field.label.toLowerCase()}.`
  }

  if (field.type === 'email') {
    const message = sharedEmail(raw, 'Email')
    if (message) return message
    return ''
  }

  if (field.type === 'tel') {
    if (/[^0-9]/.test(text)) {
      return `${field.label} must be ${LIMITS.PHONE_DIGITS} digits, with no dashes, spaces or brackets.`
    }
    if (text.length !== LIMITS.PHONE_DIGITS) {
      return `${field.label} must be ${LIMITS.PHONE_DIGITS} digits.`
    }
    return ''
  }

  if (name === 'webSite') return validateWebsite(raw)
  if (name === 'zipcode') return LIMITS.ZIP_PATTERN.test(text) ? '' : 'ZIP code must be exactly 5 digits.'
  if (name === 'copay') return copayError(field, text)

  const max = field.maxLength || LIMITS.NAME_MAX
  if (text.length > max) return `${field.label} must not exceed ${max} characters.`

  if ((name === 'name' || name === 'payer') && text.length < LIMITS.NAME_MIN_LENGTH) {
    return `${field.label} must be at least ${LIMITS.NAME_MIN_LENGTH} characters long.`
  }

  return ''
}

function crossFieldErrors(values) {
  const errors = {}

  const name = toRawText(values?.name)
  const payer = toRawText(values?.payer)
  if (name && !payer) errors.payer = 'Add the payer this plan belongs to.'
  if (payer && !name) errors.name = 'Add a plan name.'


  return errors
}

export function validateInsurance(values, groups) {
  const errors = {}
  let firstGroup = null

  for (const group of groups) {
    for (const field of fieldsOf(group)) {
      if (field.showWhen) {
        const shown = values?.[field.showWhen.field] === field.showWhen.equals
        if (!shown) continue
      }
      const message = validateField(field.name, values)
      if (message) {
        errors[field.name] = message
        if (!firstGroup) firstGroup = group.key
      }
    }

    for (const [fieldName, message] of Object.entries(crossFieldErrors(values))) {
      if (!FIELD_BY_NAME[fieldName]) continue
      if (!errors[fieldName]) errors[fieldName] = message
      if (!firstGroup) firstGroup = group.key
    }
  }

  return { errors, groupKey: firstGroup, count: Object.keys(errors).length }
}

export function buildAddInsurancePayload(values, { id, record } = {}) {
  const source = values || {}
  const recordId = id !== undefined ? toInt(id) : toInt(source.id)

  const payload = {
    id: recordId,
    payer: toRawText(source.payer).slice(0, LIMITS.NAME_MAX),
    payerProgram: toRawText(source.payerProgram).slice(0, LIMITS.NAME_MAX),
    procedureCode: toRawText(source.procedureCode).slice(0, LIMITS.CODE_MAX),
    createdBy: toRawText(source.createdBy),
    updatedBy: toRawText(source.updatedBy),
    inactive: false,
    practiceId: toInt(source.practiceId),
    name: toRawText(source.name).slice(0, LIMITS.NAME_MAX),
    payerId: toRawText(source.payerId).slice(0, LIMITS.CODE_MAX),
    phoneNo: normalizePhone(source.phoneNo),
    /* A fixed-list choice, NOT a free-text code: never truncate it. Slicing to
       CODE_MAX (20) turned 'Third Party Administrator' into 'Third Party
       Administ', which then showed up as a stray, invalid option on reopen. */
    payerTypeCode: canonicalPayerType(toRawText(source.payerTypeCode)),
    faxNo: normalizePhone(source.faxNo),
    email: toRawText(source.email).slice(0, LIMITS.EMAIL_MAX),
    webSite: normalizeWebsite(source.webSite).slice(0, LIMITS.URL_MAX),
    address: toRawText(source.address).slice(0, LIMITS.ADDRESS_MAX),
    city: toRawText(source.city).slice(0, LIMITS.CITY_MAX),
    state: toRawText(source.state).slice(0, 2).toUpperCase(),
    copay: toRawText(source.copay),
    zipcode: toRawText(source.zipcode),
    programType: toRawText(source.programType),
    insuranceType: toRawText(source.insuranceType),
    /* `inactive` is false on every add and edit; `active` mirrors it so the
       payload cannot contradict itself. `activation` is false because this is
       a real save, not a status click — `true` belongs to the toggle only. */
    active: true,
    activation: false
  }

  /* EDIT ONLY — and NO dates.
     `createdDate` was echoed back and the server refused it twice: raw
     "11-24-2026" and then a normalised ISO string both came back as
       400  $.createdDate — could not be converted to Nullable<DateTime>
     so this endpoint does not accept a client-supplied timestamp on that
     field in any format. The same applies to `updatedDate` (same type), and
     both are the server's to own: it knows when the row was created and when
     it was last changed. We send only the non-date flag we actually need. */
  if (recordId > 0) {
    payload.isdeleted = toBool(record?.isdeleted) === true
  }

  return payload
}

export function buildStatusPayload(row, active) {
  const next = Boolean(active)
  /* `activation: true` is the whole point of this payload: it tells the server
     "status only — stop reading the rest of the body", which is what makes
     three fields into an upsert endpoint safe. Never send it on an add/edit. */
  return { id: toInt(row?.id), active: next, inactive: !next, activation: true }
}

export function filterInsuranceRows(rows, filters = {}) {
  const { planName = '', payerName = '', status = 'active' } = filters
  const planNeedle = toRawText(planName).toLowerCase()
  const payerNeedle = toRawText(payerName).toLowerCase()

  return (rows || []).filter(row => {
    if (planNeedle && !toRawText(row.name).toLowerCase().includes(planNeedle)) return false
    if (payerNeedle && !toRawText(row.payer).toLowerCase().includes(payerNeedle)) return false
    if (status === 'active' && !row.active) return false
    if (status === 'inactive' && row.active) return false
    return true
  })
}

export function formatCopay(value) {
  const text = toRawText(value)
  if (!text) return '—'
  const amount = Number(text)
  if (!Number.isFinite(amount)) return text
  return `$${amount.toFixed(2)}`
}

export function formatDate(value) {
  const text = toRawText(value)
  if (!text) return '—'
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return text
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${month}/${day}/${date.getFullYear()}`
}

export function initials(row) {
  const words = toRawText(row?.name).split(/\s+/).filter(Boolean)
  if (!words.length) return '—'
  return (words[0][0] + (words[1]?.[0] || '')).toUpperCase()
}

export const emptyRecord = () => ({ ...EMPTY_INSURANCE })

export const allowedOptions = name => optionValues(FIELD_BY_NAME[name] || {})
