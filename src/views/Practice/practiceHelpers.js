import { LIMITS, SECRET_FIELDS } from './constants'
import { email as validateEmail, ein as validateEIN, npi as validateNPI, phone as validatePhone, website as validateWebsite } from '../../utils/validation'

const text = value => (value === null || value === undefined ? '' : String(value).trim())

export const digits = value => text(value).replace(/\D+/g, '')

export function formatPhone(value) {
  const raw = digits(value)
  if (raw.length !== 10) return text(value)
  return `(${raw.slice(0, 3)}) ${raw.slice(3, 6)}-${raw.slice(6)}`
}

export function formatDate(value) {
  const raw = text(value)
  if (!raw) return ''
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw
  return parsed.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' })
}

export function formatEmployees(value) {
  if (value === null || value === undefined) return '—'
  const raw = text(value)
  if (!raw) return '—'

  const digits = raw.replace(/[^\d.-]/g, '')
  if (!digits) return raw

  const number = Number(digits)
  if (!Number.isFinite(number)) return raw
  // 0 employees is "not recorded", not a head-count.
  if (Math.trunc(number) === 0) return 'N/A'
  return String(Math.trunc(number))
}

export function toRow(practice) {
  if (!practice || typeof practice !== 'object') return null

  const id = Number(practice.id)
  if (!Number.isFinite(id) || id <= 0) return null

  const inactive = practice.inactive === true
  const valid = practice.validPractice !== false

  return {
    id,
    // Exactly what the API said — an empty practiceName stays empty so the
    // table shows "—", never an invented "Practice #3". `label` is the
    // fallback for places that must say *something* (confirm dialogs, aria).
    name: text(practice.practiceName),
    label: text(practice.practiceName) || `N/A`,
    npi: text(practice.practiceNPI) || '—',
    phone: formatPhone(practice.phoneNumber) || '—',
    city: text(practice.city) || '—',
    state: text(practice.state),

    industry: text(practice.industry),
    businessStatus: text(practice.status),
    employees: formatEmployees(
      practice.numberofEmployees ?? practice.numberOfEmployees ?? practice.employees ?? practice.employeeCount
    ),
    address: text(practice.address),

    status: inactive ? 'Inactive' : valid ? 'Active' : 'Setup',
    inactive,
    valid,
    timeZone: text(practice.timeZone),
    createdDate: formatDate(practice.createdDate),

    logo: text(practice.practiceLogo)
  }
}

/** Page size sent with every getPracticeList call from THIS page (its table pages client-side). */
export const PRACTICE_LIST_PAGE_SIZE = 100

/**
 * getPracticeList now answers a paged envelope
 *   { totalRecords, pageNumber, pageSize, totalPages, hasPreviousPage, hasNextPage, data: [...] }
 * instead of a bare array. Accept both, so the table never goes blank again.
 */
export function toPracticeArray(payload) {
  if (Array.isArray(payload)) return payload
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.data)) return payload.data
    if (Array.isArray(payload.result)) return payload.result
    if (Array.isArray(payload.items)) return payload.items
  }
  return []
}

export function toRows(list) {
  return toPracticeArray(list).map(toRow).filter(Boolean)
}

/**
 * The paged envelope of getPracticeList:
 * { totalRecords, pageNumber, pageSize, totalPages, hasPreviousPage, hasNextPage, data }
 * A bare array (older server) degrades to a single page.
 */
export function toPage(payload, requested = {}) {
  const rows = toPracticeArray(payload)
  const pageSize = Math.max(1, int(payload?.pageSize) || int(requested.pageSize) || PRACTICE_LIST_PAGE_SIZE)
  const pageNumber = Math.max(1, int(payload?.pageNumber) || int(requested.pageNumber) || 1)
  const totalRecords = Math.max(0, int(payload?.totalRecords) || (Array.isArray(payload) ? rows.length : 0))
  const totalPages = Math.max(1, int(payload?.totalPages) || Math.ceil(totalRecords / pageSize) || 1)
  return {
    pageNumber,
    pageSize,
    totalRecords,
    totalPages,
    hasPreviousPage: typeof payload?.hasPreviousPage === 'boolean' ? payload.hasPreviousPage : pageNumber > 1,
    hasNextPage: typeof payload?.hasNextPage === 'boolean' ? payload.hasNextPage : pageNumber < totalPages,
    from: totalRecords ? (pageNumber - 1) * pageSize + 1 : 0,
    to: totalRecords ? Math.min(totalRecords, (pageNumber - 1) * pageSize + rows.length) : 0
  }
}

export function statusTone(row) {
  if (!row) return 'muted'
  if (row.inactive) return 'muted'
  return row.valid ? 'ok' : 'warn'
}

export function withoutSecrets(payload) {
  if (!payload || typeof payload !== 'object') return payload
  const copy = { ...payload }
  for (const field of SECRET_FIELDS) delete copy[field]
  if (copy.billingprovider) copy.billingprovider = { ...copy.billingprovider, ssn: undefined }
  return copy
}


export function validatePractice(form = {}, options = {}) {
  const editing = options.mode === 'edit'
  const errors = {}

  const name = text(form.practiceName)
  const employees = String(form.numberofEmployees ?? '').replace(/\D/g, '')
  if (employees.length > LIMITS.EMPLOYEES_DIGITS) errors.numberofEmployees = `Use at most ${LIMITS.EMPLOYEES_DIGITS} digits.`
  const referral = String(form.referralCode ?? '').replace(/\D/g, '')
  if (referral.length > LIMITS.REFERRAL_DIGITS) errors.referralCode = `Use at most ${LIMITS.REFERRAL_DIGITS} digits.`
  if (name.length < LIMITS.NAME_MIN) errors.practiceName = 'Enter the practice name.'
  else if (name.length > LIMITS.NAME_MAX) errors.practiceName = `Use at most ${LIMITS.NAME_MAX} characters.`

  if (!digits(form.practiceNPI)) errors.practiceNPI = 'Enter the 10-digit NPI.'
  else {
    const message = validateNPI(form.practiceNPI, 'An NPI')
    if (message) errors.practiceNPI = message
  }

  const messageEIN = validateEIN(form.practiceEIN, 'An EIN')
  if (messageEIN) errors.practiceEIN = messageEIN

  if (!text(form.email)) {
    if (!editing) errors.email = 'Enter an email address.'
  } else {
    const message = validateEmail(form.email)
    if (message) errors.email = message
  }

  if (!digits(form.phoneNumber)) errors.phoneNumber = 'Enter the practice phone number.'
  else {
    const message = validatePhone(form.phoneNumber)
    if (message) errors.phoneNumber = message
  }

  const messageAlternate = validatePhone(form.alternatePhoneNumber)
  if (messageAlternate) errors.alternatePhoneNumber = messageAlternate

  if (!text(form.address)) errors.address = 'Enter the street address.'
  if (!text(form.city)) errors.city = 'Enter the city.'
  if (!text(form.state)) errors.state = 'Choose a state.'

  {
    // ZIP: required, exactly 5 digits (own rule — utils/validation's `zip` allows ZIP+4).
    const zipDigits = text(form.zipCode).replace(/\D/g, '')
    if (!zipDigits) {
      if (!editing) errors.zipCode = 'Enter the ZIP code.'
    } else if (zipDigits.length !== 5) {
      errors.zipCode = 'ZIP code must be exactly 5 digits.'
    }
  }

  const messageWebsite = validateWebsite(form.website)
  if (messageWebsite) errors.website = messageWebsite

  
  return errors
}

export const formIdList = value => {
  const parts = String(value ?? '')
    .split(/[^0-9]+/)
    .filter(Boolean)
  const ids = []
  for (const part of parts) {
    const id = Number.parseInt(part, 10)
    if (Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) ids.push(id)
  }
  return ids
}

const str = value => text(value)
const int = (value, fallback = 0) => {
  const parsed = Number.parseInt(digits(value), 10)
  return Number.isFinite(parsed) ? parsed : fallback
}
const bool = value => value === true
const numText = value => (value === null || value === undefined || value === '' ? '' : String(value))
const dateOrNull = value => {
  const raw = text(value)
  return raw ? raw : null
}
const dateText = value => {
  const raw = text(value)
  if (!raw) return ''
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}
const codeText = value => {
  const cleaned = digits(value)
  return cleaned === '' || cleaned === '0' ? '' : cleaned
}

export function buildAddPayload(form = {}) {
  return {
    id: 0,
    practiceName: str(form.practiceName),
    practiceLogo: str(form.practiceLogo),
    sandDataUserName: str(form.sandDataUserName),
    sandDataUserPassword: str(form.sandDataUserPassword),
    sandDataEntityId: str(form.sandDataEntityId),
    practiceNPI: digits(form.practiceNPI),
    practiceEIN: int(form.practiceEIN),
    status: str(form.status) || 'Active',
    referralCode: int(form.referralCode),
    industry: str(form.industry),
    numberofEmployees: int(form.numberofEmployees),
    timeZone: str(form.timeZone),
    email: str(form.email),
    address: str(form.address),
    city: str(form.city),
    state: str(form.state),
    taxId: str(form.taxId),
    taxonomy: str(form.taxonomy),
    zipCode: str(form.zipCode),
    country: str(form.country) || 'United States',
    phoneNumber: digits(form.phoneNumber),
    alternatePhoneNumber: digits(form.alternatePhoneNumber),
    type: str(form.type),
    fax: digits(form.fax),
    validPractice: form.validPractice !== false,
    inactive: bool(form.inactive),
    practiceId: 0,
    orgBusiness: str(form.orgBusiness),
    billingEmailAddress: str(form.billingEmailAddress),
    website: str(form.website),
    defaultPos: str(form.defaultPos),
    serviceLocation: str(form.serviceLocation),
    hhaxChangeId: str(form.hhaxChangeId),
    hhaxChangeSecret: str(form.hhaxChangeSecret),
    accountKeys: str(form.accountKeys),
    cleaningHouseKeys: str(form.cleaningHouseKeys),
    cleaningHouseKey: str(form.cleaningHouseKey),
    accountKey: str(form.accountKey),
    optumClientId: str(form.optumClientId),
    optumClientSecret: str(form.optumClientSecret),
    formIds: Array.isArray(form.formIds) ? form.formIds.map(value => int(value)).filter(Number.isFinite) : formIdList(form.formIds),
    base64: str(form.base64)
  }
}

export function readSwitchToken(payload) {
  if (!payload) return ''
  if (typeof payload === 'string') return payload.trim()

  const candidates = [
    payload.Auth,
    payload.auth,
    payload.accessToken,
    payload.token,
    payload.auth?.token,
    payload.auth?.accessToken,
    payload.data?.token,
    payload.data?.accessToken,
    payload.user?.token,
    payload.user?.accessToken
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return ''
}

export const switchCarriesToken = payload => Boolean(readSwitchToken(payload))

export function rowToForm(row) {
  if (!row) return {}

  return {
    practiceName: row.name || '',
    practiceNPI: row.npi && row.npi !== '—' ? digits(row.npi) : '',
    industry: row.industry || '',
    status: row.businessStatus || '',
    numberofEmployees: row.employees && row.employees !== '—' ? row.employees : '',
    timeZone: row.timeZone || '',
    phoneNumber: digits(row.phone),
    address: row.address || '',
    city: row.city && row.city !== '—' ? row.city : '',
    state: row.state || '',
    inactive: Boolean(row.inactive)
  }
}

export function recordToForm(record) {
  const source = record && typeof record.data === 'object' && record.data !== null ? record.data : record
  if (!source || typeof source !== 'object') return {}

  const billing = source.billingprovider || source.billingProvider || {}

  return {
    practiceName: str(source.practiceName),
    practiceNPI: codeText(source.practiceNPI),
    practiceEIN: codeText(source.practiceEIN),
    taxId: str(source.taxId),
    taxonomy: str(source.taxonomy),
    type: str(source.type),
    industry: str(source.industry),
    status: str(source.status),
    timeZone: str(source.timeZone),
    numberofEmployees: numText(source.numberofEmployees),
    referralCode: numText(source.referralCode),

    email: str(source.email),
    billingEmailAddress: str(source.billingEmailAddress),
    website: str(source.website),
    practiceLogo: str(source.practiceLogo),
    phoneNumber: digits(source.phoneNumber),
    alternatePhoneNumber: digits(source.alternatePhoneNumber),
    fax: digits(source.fax),
    orgBusiness: str(source.orgBusiness),

    address: str(source.address),
    city: str(source.city),
    state: str(source.state),
    zipCode: str(source.zipCode),
    country: str(source.country),
    defaultPos: str(source.defaultPos),
    serviceLocation: str(source.serviceLocation),

    formIds: Array.isArray(source.formIds) ? source.formIds.join(', ') : str(source.formIds),

    validPractice: source.validPractice !== false,
    inactive: bool(source.inactive),

    billingFirstName: str(billing.firstName),
    billingMiddleName: str(billing.middleName),
    billingLastName: str(billing.lastName),
    billingEmail: str(billing.emailAddress),
    billingPhone: digits(billing.phoneNumber),
    billingNPI: codeText(billing.nPI),
    billingLicenseNumber: str(billing.licenseNumber),
    billingPositionTitle: str(billing.positionTitle),
    billingType: str(billing.type),
    billingGender: str(billing.gender),
    billingHireDate: dateText(billing.hireDate),
    billingTypeOfLicense: str(billing.typeOfLicense),
    billingDeAno: str(billing.deAno),
    billingStateRegistrationId: str(billing.stateRegistrationId || billing.stateRegistrationID),
    billingTaxonomy: str(billing.taxonomy),
    billingClinical: str(billing.clinical),
    billingCaregiverType: str(billing.caregiverType),
    billingProviderStatus: str(billing.providerStatus),
    billingExternalID: str(billing.externalID || billing.externalId),
    billingAptUnit: str(billing.aptUnit),
    billingSupervisor: str(billing.billingSupervisor),
    billingClinicalSupervisor: str(billing.clinicalSupervisor)
  }
}

export function buildUpdatePayload(record, form = {}) {
  const source = record && typeof record.data === 'object' && record.data !== null ? record.data : record
  const id = Number(source?.id ?? record?.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null

  const built = buildAddPayload(form)

  for (const key of ['createdBy', 'createdDate', 'updatedBy', 'updatedDate']) delete built[key]

  const payload = {
    ...source,
    ...built,
    id,
    practiceId: Number(source?.practiceId) || 0
  }
  /* The billing provider is no longer part of this module — never send it,
     even when the record we loaded still carries one. */
  delete payload.billingprovider
  delete payload.billingProvider

  for (const field of SECRET_FIELDS) {
    if (!str(payload[field])) delete payload[field]
    else payload[field] = str(payload[field])
  }

  return payload
}

export function buildDeactivatePayload(row) {
  const id = Number(row?.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null

  return { id, inactive: true }
}

export function isDirty(baseline, form) {
  const keys = new Set([...Object.keys(baseline || {}), ...Object.keys(form || {})])
  for (const key of keys) {
    const a = baseline?.[key]
    const b = form?.[key]
    if (typeof a === 'boolean' || typeof b === 'boolean') {
      if (Boolean(a) !== Boolean(b)) return true
      continue
    }
    if (String(a ?? '') !== String(b ?? '')) return true
  }
  return false
}

export const EMPTY_LIST_CRITERIA = Object.freeze({
  id: '',
  name: '',
  inactive: 'active'
})

/** Status mode of the criteria: 'active' | 'inactive' | 'all'. */
export function listMode(criteria = {}) {
  if (typeof criteria.inactive === 'boolean') return criteria.inactive ? 'inactive' : 'active'
  const mode = text(criteria.inactive) || 'active'
  return mode === 'inactive' || mode === 'all' ? mode : 'active'
}

/**
 * POST /Practice/getPracticeList body — the API takes exactly
 *   { inactive: boolean, name: string }
 * `inactive` is the status being listed, `name` the search text ('' = all).
 * plus `id` when the Practice ID box is filled.
 * "Active and inactive" is two calls (see practiceApi.getPracticeList).
 * The ID is also checked on the client (filterPracticeRows) in case the
 * server ignores it.
 */
export function buildPracticeListPayload(criteria = {}, inactiveOverride) {
  const mode = listMode(criteria)
  const inactive = typeof inactiveOverride === 'boolean' ? inactiveOverride : mode === 'inactive'
  const name = text(criteria.name).slice(0, LIMITS.NAME_MAX)
  const pageNumber = Math.max(1, int(criteria.pageNumber) || 1)
  const pageSize = Math.max(1, int(criteria.pageSize) || PRACTICE_LIST_PAGE_SIZE)
  const payload = { inactive, name, pageNumber, pageSize }
  /* Practice ID is only sent when the user typed one. */
  const id = digits(criteria.id)
  if (id) payload.id = int(id)
  return payload
}

/** Client-side part of the search: the Practice ID box. */
export function filterPracticeRows(rows, criteria = {}) {
  const id = digits(criteria.id)
  if (!id) return rows
  return rows.filter(row => String(row.id) === String(int(id)))
}

export function hasCriteria(criteria) {
  if (!criteria) return false
  return Boolean(digits(criteria.id)) || Boolean(text(criteria.name))
}
