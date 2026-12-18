/**
 * eligibilityConstants.js — the contract for the Eligibility accordion.
 * ============================================================================
 * The payer check sits between the coverage fields and Authorizations. It has its
 * own four fields, its own two endpoints and its own read-only answer; nothing it
 * does writes into the insurance record.
 *
 * Field names are exactly the keys in src/Patients-Updated-Files/
 * ELIGIBILITY-API-CONTRACT.md — change them here and the payload follows.
 */

export const ELIGIBILITY_TYPES = Object.freeze([
  { value: 'Primary', label: 'Primary' },
  { value: 'Secondary', label: 'Secondary' },
  { value: 'Other', label: 'Other' }
])

export const ELIGIBILITY_BENEFITS = Object.freeze([
  { value: 'Medical', label: 'Medical' },
  { value: 'Dental', label: 'Dental' },
  { value: 'Vision', label: 'Vision' },
  { value: 'Behavioral health', label: 'Behavioral health' }
])

/** The four things the user fills in. Patient name and date of birth are read
 *  from demographics and are never inputs. */
export const ELIGIBILITY_FIELDS = Object.freeze([
  {
    name: 'payerName',
    label: 'Payer name',
    type: 'text',
    required: true,
    maxLength: 200,
    placeholder: 'Aetna Better Health of Ohio'
  },
  {
    name: 'benefitsType',
    label: 'Benefits type',
    type: 'select',
    required: true,
    options: ELIGIBILITY_BENEFITS
  },
  {
    name: 'memberId',
    label: 'Member ID',
    type: 'text',
    required: true,
    maxLength: 200,
    placeholder: 'AET-88412003'
  },
  {
    name: 'type',
    label: 'Type',
    type: 'select',
    required: true,
    options: ELIGIBILITY_TYPES
  }
])

export const ELIGIBILITY_FIELD_BY_NAME = Object.freeze(
  Object.fromEntries(ELIGIBILITY_FIELDS.map(field => [field.name, field]))
)

export const EMPTY_ELIGIBILITY_FORM = Object.freeze({
  payerName: '',
  benefitsType: 'Medical',
  memberId: '',
  type: 'Primary'
})

/** The pill in the collapsed header, in the order it is decided. */
export const ELIGIBILITY_STATUS = Object.freeze({
  idle: { label: 'Not checked', tone: 'muted' },
  /* Stage 1 — the form was filled in but nothing was sent anywhere. */
  pending: { label: 'UI only', tone: 'info' },
  checking: { label: 'Checking…', tone: 'info' },
  active: { label: 'Active', tone: 'ok' },
  inactive: { label: 'Inactive', tone: 'danger' },
  unknown: { label: 'No answer', tone: 'warn' }
})

/* ── round 34 — the real eligibility service ────────────────────────────────
 *  GetEligibilitybyId            { pId }                  → the patient's list
 *  getEligibilityAndBenefitsById { patientEligibilityId } → one record + benefits
 * (spellings are the server's own, do not "fix" them)
 */
export const ELIGIBILITY_ENDPOINTS = Object.freeze({
  byPatient: '/Eligibility/GetEligibilitybyId',
  byId: '/Eligibility/getEligibilityAndBenefitsById',
  send: '/Eligibility/sendRequest'
})

/* Which stored record the panel shows: the newest one, else the first. */
export function pickLatestEligibility(list) {
  if (!Array.isArray(list) || !list.length) return null
  const dated = list.filter(row => row && typeof row === 'object' && (row.eligibility_date || row.createdDate))
  if (!dated.length) return list[0]
  return dated.reduce((latest, row) => {
    const a = new Date(row.eligibility_date || row.createdDate).getTime()
    const b = new Date(latest.eligibility_date || latest.createdDate).getTime()
    return Number.isFinite(a) && (!Number.isFinite(b) || a > b) ? row : latest
  }, dated[0])
}

/* ── the request payload ────────────────────────────────────────────────────
 *  RequestEligDto as documented in Swagger. Every value comes from something the
 *  screen already holds: the patient record, the saved insurance (plus the payer
 *  master row), the billing provider, the authorization code being checked, and the
 *  logged-in user. Anything the app has no source for is sent as an empty string —
 *  never invented.
 */
export const ELIGIBILITY_SERVICE_CODE = '30'
export const ELIGIBILITY_TAXID_TYPE = 'EIN'

const clean = value => (value === null || value === undefined ? '' : String(value).trim())
const isoDay = value => {
  const text = clean(value)
  if (!text) return ''
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) return match[0]
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10)
}
const today = () => {
  const now = new Date()
  const pad = value => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function buildEligibilityRequest({
  patient = {}, insurance = {}, payer = {}, provider = {}, practice = {},
  /* These four are the values that change from one check to the next, so the
     eligibility accordion can override them. Everything else is derived. */
  procedureCode = '', dateOfService = '', subscriberDob = '', tradingPartnerServiceId = '',
  userId = ''
} = {}) {
  const address = {
    address1: clean(patient.patientAddressLine1 ?? patient.address),
    city: clean(patient.patientCity ?? patient.city),
    state: clean(patient.patientState ?? patient.state),
    postalCode: clean(patient.patientZip ?? patient.zip)
  }
  const subscriberFirst = clean(insurance.subsFirtName ?? insurance.subscriberFirstName)
  const subscriberLast = clean(insurance.subsLastName ?? insurance.subscriberLastName)
  const relationship = clean(insurance.relation)
  const patientDob = isoDay(patient.dOB ?? patient.dateOfBirth)
  /* The insurance record carries no subscriber date of birth. When the patient is
     their own subscriber, the patient DOB is the correct value; otherwise it stays
     empty rather than being guessed. */
  const derivedSubscriberDob = /^self$/i.test(relationship) ? patientDob : ''
  /* An explicit subscriber date of birth always wins; the derived one is the fallback. */
  const effectiveSubscriberDob = clean(subscriberDob) || derivedSubscriberDob

  return {
    payerID: clean(payer.payerId ?? insurance.source),
    accountKey: '',
    ins_name_l: subscriberLast,
    ins_name_f: subscriberFirst,
    ins_name_m: '',
    pat_rel: relationship,
    service_code: ELIGIBILITY_SERVICE_CODE,
    proc_code: clean(procedureCode || payer.procedureCode),
    fdos: clean(dateOfService) || today(),
    prov_npi: clean(provider.nPI ?? provider.npi ?? practice.practiceNPI),
    userID: clean(userId),
    ins_number: clean(insurance.policyNumber ?? insurance.memberId),
    ins_dob: effectiveSubscriberDob,
    pat_name_l: clean(patient.patientLastName ?? patient.lastName),
    pat_name_f: clean(patient.patientFirstName ?? patient.firstName),
    pat_name_m: clean(patient.middleInitial),
    pat_dob: patientDob,
    prov_name_l: clean(provider.lastName),
    prov_name_f: clean(provider.firstName),
    prov_taxonomy: clean(provider.taxonomy ?? practice.taxonomy),
    prov_taxid: clean(provider.taxID ?? practice.taxId),
    prov_taxid_type: clean(provider.taxIdType) || ELIGIBILITY_TAXID_TYPE,
    prov_addr_1: clean(provider.address ?? practice.address),
    prov_city: clean(provider.city ?? practice.city),
    prov_state: clean(provider.state ?? practice.state),
    prov_zip: clean(provider.zipCode ?? practice.zipCode),
    patientId: Number(patient.id) || 0,
    error: '',
    controlNumber: '',
    tradingPartnerServiceId: clean(tradingPartnerServiceId),
    provider: {
      organizationName: clean(practice.practiceName ?? provider.organizationName),
      npi: clean(provider.nPI ?? provider.npi ?? practice.practiceNPI),
      serviceProviderNumber: clean(provider.externalID),
      providerCode: clean(provider.type ?? provider.providerCode),
      referenceIdentification: clean(provider.referenceIdentification)
    },
    subscriber: {
      address,
      memberId: clean(insurance.policyNumber ?? insurance.memberId),
      firstName: subscriberFirst,
      lastName: subscriberLast,
      gender: clean(patient.patienrGender ?? patient.gender),
      dateOfBirth: effectiveSubscriberDob,
      groupNumber: clean(insurance.groupNumber)
    },
    address,
    dependents: []
  }
}

/** Required fields for an eligibility request. Procedure code is optional. */
export function eligibilityRequestProblems(payload) {
  const problems = []
  if (!payload.payerID) problems.push('Payer')
  if (!payload.ins_number) problems.push('Policy number')
  if (!payload.pat_dob) problems.push('Patient date of birth')
  if (!payload.fdos) problems.push('Date of service')
  return problems
}

/* ── the request as a form ─────────────────────────────────────────────────
 *  The accordion edits the whole RequestEligDto. Values start from the derived
 *  request; every edit is kept as an override on top of it, so a field nobody
 *  touched keeps following the patient / insurance / provider record. */

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export const pathSegments = path => (Array.isArray(path) ? path : String(path).split('.')).filter(part => part !== '')

export function readPath(source, path) {
  return pathSegments(path).reduce((value, key) => (value == null ? undefined : value[key]), source)
}

/** Immutable write: returns a copy of `source` with `value` at `path`. */
export function writePath(source, path, value) {
  const segments = pathSegments(path)
  const [head, ...rest] = segments
  if (head === undefined) return value
  const clone = Array.isArray(source) ? [...source] : { ...(source || {}) }
  clone[head] = rest.length ? writePath(clone[head], rest, value) : value
  return clone
}

function mergeDeep(base, patch) {
  if (Array.isArray(patch)) return patch.map(item => (isPlainObject(item) ? mergeDeep({}, item) : item))
  if (!isPlainObject(patch)) return patch === undefined ? base : patch
  const out = isPlainObject(base) ? { ...base } : {}
  for (const [key, value] of Object.entries(patch)) out[key] = mergeDeep(out[key], value)
  return out
}

export const applyOverrides = (base, overrides) => mergeDeep(base, overrides || {})

export const hasOverrides = overrides =>
  isPlainObject(overrides) && Object.keys(overrides).length > 0

export function emptyDependent() {
  return {
    individualRelationshipCode: '',
    gender: '',
    providerCode: '',
    referenceIdentificationQualifier: '',
    address: { address1: '', city: '', state: '', postalCode: '' },
    memberId: '',
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    groupNumber: ''
  }
}

/** The exact object that goes on the wire: patientId as a number, no empty
 *  dependent rows, every key present. */
export function finalizeEligibilityPayload(payload) {
  const dependents = Array.isArray(payload?.dependents) ? payload.dependents : []
  return {
    ...payload,
    patientId: Number(payload?.patientId) || 0,
    dependents: dependents
      .filter(row => isPlainObject(row) && Object.values(row).some(value => isPlainObject(value)
        ? Object.values(value).some(inner => String(inner ?? '').trim() !== '')
        : String(value ?? '').trim() !== ''))
      .map(row => ({ ...emptyDependent(), ...row, address: { ...emptyDependent().address, ...(row.address || {}) } }))
  }
}
