import { EMPTY_PATIENT, FIELD_BY_NAME, LIMITS, NAME_PATTERN, PASSTHROUGH_FIELDS, fieldsOf } from './constants'
import { authStorage } from '../../services/authStorage'

/* Shared implementations — one copy for the whole app (see utils/). */
import { toDateInput, toIsoDate, formatDate, ageFromDob, dateFromApi } from '../../utils/dates'
import { blockedHint, keystrokeBlocked, pasteBlocked } from '../../utils/inputGuards'
import { formatPhone } from '../../utils/validation'

export function toRawText(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[\u0000-\u001F\u007F]/g, ' ').trim()
}

export function toText(value, max = LIMITS.NAME_MAX) {
  return toRawText(value).slice(0, max)
}

/* Handoff §7 + swagger: FormBuilder ke `formId` / `versionId` / `responseId`
   nullable **GUID** hain — numeric string ("873627") bhejne par server
   `The JSON value could not be converted … SaveFormRequest` deta hai.
   Har jagah isi se check karte hain, guess nahi. */
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isGuid(value) {
  return typeof value === 'string' && GUID_PATTERN.test(value.trim())
}

/* Pehla valid GUID jo candidates mein mile — warna null (kabhi junk nahi bhejte). */
export function firstGuid(...candidates) {
  for (const value of candidates) {
    if (isGuid(value)) return String(value).trim()
  }
  return null
}

export function toInt(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) && parsed <= LIMITS.ID_MAX ? parsed : 0
}

export function toNumber(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function toBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

const digitsOnly = value => String(value ?? '').replace(/\D/g, '')

const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/
const US_DATE_RE = /^(\d{2})-(\d{2})-(\d{4})$/

function isRealDate(value) {
  if (!DATE_INPUT_RE.test(value)) return false
  const date = new Date(`${value}T12:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function toIso(value) {
  const date = toDateInput(value)
  return date ? `${date}T00:00:00.000Z` : null
}

const todayIso = () => new Date().toISOString().slice(0, 10)

export function maskSsn(value) {
  const digits = digitsOnly(value)
  if (!digits) return ''
  if (digits.length !== LIMITS.SSN_DIGITS) return '•••'
  return `•••-••-${digits.slice(-4)}`
}

export function maskPhone(value) {
  const digits = digitsOnly(value)
  if (!digits) return ''
  if (digits.length < 4) return '•••'
  return `•••-•••-${digits.slice(-4)}`
}

export function fullName(row) {
  const first = toText(row?.patientFirstName, LIMITS.NAME_MAX)
  const last = toText(row?.patientLastName, LIMITS.NAME_MAX)
  /* Round 55: naam na ho to khaali string — "Patient" jaisa invented naam nahi.
     Jahan label zaroori hai wahan UI apna context deta hai (Patient #<practicePatientNo>). */
  return [first, last].filter(Boolean).join(' ')
}

export function initials(row) {
  const first = toText(row?.patientFirstName, 1).toUpperCase()
  const last = toText(row?.patientLastName, 1).toUpperCase()
  return `${first}${last}`
}

export function normalizeSearchRow(raw) {
  if (!raw || typeof raw !== 'object') return null

  const id = toInt(raw.id)
  if (id <= 0) return null

  const df = raw.displayFields || {}
  const firstNameVal = toText(raw.patientFirstName ?? raw.legalFirstName ?? df.firstName, LIMITS.NAME_MAX)
  const lastNameVal = toText(raw.patientLastName ?? raw.legalLastName ?? df.lastName, LIMITS.NAME_MAX)
  const phoneVal = digitsOnly(raw.patientPhoneNumber ?? raw.phoneNumber ?? df.phoneNumber).slice(0, LIMITS.PHONE_DIGITS)
  return {
    id,
    patientId: id,
    /* Practice-facing number — backend `practicePatientNo` (DB: PracticeSeqNo).
       Sirf dikhane ke liye: har API call `id` hi bhejti hai. Missing/0 → null. */
    practicePatientNo: toInt(raw.practicePatientNo ?? raw.practiceSeqNo ?? raw.practiceNo) || null,
    /* Handoff §2: writes `expectedVersion` = latest returned `version`. List rows
       bhi ye bhejte hain, warna status/delete/merge khali version par 428/409. */
    version: toText(raw.version, 64),
    mrn: toText(raw.mrn, 40),
    tags: Array.isArray(raw.tags) ? raw.tags.map(tag => toText(tag, 100)).filter(Boolean).slice(0, 20) : [],
    displayFields: raw.displayFields || null,
    firstName: firstNameVal,
    lastName: lastNameVal,
    patientFirstName: firstNameVal,
    patientLastName: lastNameVal,
    patientStatus: raw.status || df.patientStatus || (toBool(raw.inActive) ? 'inactive' : 'active'),
    providerId: toInt(raw.providerId ?? raw.provider?.id),
    providerName: toText(raw.providerName ?? raw.provider?.name, 120),

    dateOfBirth: toDateInput(raw.dob ?? raw.dOB ?? raw.dateOfBirth ?? df.dateOfBirth),
    phoneNumber: phoneVal,
    patientPhoneNumber: phoneVal,
    inActive: raw.status ? String(raw.status).toLowerCase() === 'inactive' : toBool(raw.inActive),
    patientPhoneType: toText(raw.patientPhoneType ?? df.phoneType, 20),
    phoneType: toText(raw.patientPhoneType ?? df.phoneType, 20),
    email: toText(raw.email ?? df.email, 120),
    address: toText(raw.address?.line1 ?? df.address, 200),
    city: toText(raw.city ?? df.city, 80),
    state: toText(raw.state ?? df.state, 30),
    zipCode: toText(raw.zipCode ?? df.zipCode, 15),
    country: toText(raw.country ?? df.country, 80),
    emergencyContactNumber: toText(raw.emergencyContactNumber ?? df.emergencyContactNumber, 30),
  }
}

export function normalizeSearchResults(payload) {
  /* Server search `{ items, page, pageSize, total }` bhejta hai (wahi shape jo
     list page padhta hai). `items` yahan miss tha, is liye Merge Tool ka search
     har query par khaali aata tha — "No patient matches". */
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.items)
      ? payload.items
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.patients)
          ? payload.patients
          : Array.isArray(payload?.result)
            ? payload.result
            : []

  const byId = new Map()
  for (const item of list) {
    const row = normalizeSearchRow(item)
    if (row) byId.set(row.id, row)
  }
  return [...byId.values()].sort((a, b) => fullName(a).localeCompare(fullName(b)))
}

export function normalizeProvider(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = toInt(raw.id ?? raw.providerId ?? raw.userId)
  if (id <= 0) return null

  const name =
    toText(
      raw.displayName ??
        raw.providerName ??
        raw.name ??
        [raw.firstName, raw.lastName].filter(Boolean).join(' '),
      LIMITS.NAME_MAX
    ) || `Provider #${id}`

  /* The eligibility request needs more than a label: npi, tax id, taxonomy and
     the provider's own name and address. They are carried through when the
     endpoint sends them, and left blank when it does not — nothing is invented. */
  return {
    id,
    name,
    firstName: toText(raw.firstName ?? raw.provFirstNme, LIMITS.NAME_MAX),
    lastName: toText(raw.lastName ?? raw.provLastNme, LIMITS.NAME_MAX),
    npi: toText(raw.nPI ?? raw.npi, 20),
    taxId: toText(raw.taxID ?? raw.taxId, 30),
    taxIdType: toText(raw.taxIdType, 10),
    taxonomy: toText(raw.taxonomy ?? raw.taxonomyCode, 30),
    payerId: toText(raw.payerId, 40),
    address: toText(raw.address ?? raw.addressLine1, LIMITS.ADDRESS_MAX),
    city: toText(raw.city, LIMITS.CITY_MAX),
    state: toText(raw.state, 30),
    zipCode: toText(raw.zipCode ?? raw.zip, 15),
    /* Round 53: Provider field ke list-hints ke liye — sirf wohi keys jo API
       bhejti hai (na ho to khaali; koi value invent nahi hoti). */
    specialty: toText(raw.specialty ?? raw.speciality, 120),
    licenseNumber: toText(raw.licenseNumber, 60),
    licenseType: toText(raw.typeOfLicense ?? raw.licenseType, 40),
    positionTitle: toText(raw.positionTitle, 80),
    email: toText(raw.email ?? raw.emailAddress, 120)
  }
}

export function normalizeProviders(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.providers)
        ? payload.providers
        : []

  const byId = new Map()
  for (const item of list) {
    const provider = normalizeProvider(item)
    if (provider && !byId.has(provider.id)) byId.set(provider.id, provider)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* ── POST /Patient/getPatientById ka mapping (round 49) ───────────────────────
   API ki row aisi hai: { patient: { legalFirstName, address: { line1 … },
   phones: [{ type, number, isPrimary }], guardians: [{ name, relationship, phone }],
   sdohHousing, consentSms, patientTimezone, ssn … } }. Form ke kai fields ke naam
   API keys se alag hain, is liye yahan saaf mapping hai — jo field response mein
   na ho wo khaali rehti hai (koi guess nahi). */
const firstPhoneOf = (list, type) => {
  const rows = Array.isArray(list) ? list : []
  const wanted = type ? rows.find(row => String(row?.type || '').toLowerCase() === type) : null
  const pick = wanted || rows.find(row => row?.isPrimary) || rows[0] || null
  return pick && typeof pick === 'object' ? pick : null
}
const firstGuardianOf = list => (Array.isArray(list) ? list.find(row => row && typeof row === 'object') : null)
const firstEmergencyOf = list => (Array.isArray(list) ? list.find(row => row && typeof row === 'object') : null)

function patientDetailRaw(source, name) {
  const byName = {
    dOB: source.dateOfBirth,
    patientFirstName: source.legalFirstName,
    middleInitial: source.legalMiddleName,
    patientLastName: source.legalLastName,
    patientAddressLine1: source.address?.line1,
    patientAddressLine2: source.address?.line2,
    patientCity: source.address?.city,
    patientState: source.address?.state,
    patientZip: source.address?.postalCode,
    country: source.address?.country,
    patientEmail: source.email,
    /* API "mobile" bhejti hai, form ki value "Mobile" — select options se match. */
    patientPhoneType: (() => {
      const type = String(firstPhoneOf(source.phones)?.type || '').trim()
      if (!type) return undefined
      const known = FIELD_BY_NAME.patientPhoneType?.options || []
      const match = known.find(option => String(option.value).toLowerCase() === type.toLowerCase())
      return match ? match.value : type
    })(),
    patientPhoneNumber: firstPhoneOf(source.phones)?.number,
    emergencyContactNumber: firstPhoneOf(source.phones, 'emergency')?.number,
    /* guardians[] se pehla guardian (jo pehle se hi save ho chuka hai) */
    guardianName: firstGuardianOf(source.guardians)?.name,
    guardianRelationship: firstGuardianOf(source.guardians)?.relationship,
    guardianPhone: firstGuardianOf(source.guardians)?.phone,
    /* summary-only fields: form mein input nahi, magar value rakhi jati hai */
    insuranceName: source.insuranceName,
    policyNumber: source.policyNumber,
    mrn: source.mrn,
    preferredName: source.preferredName,
    /* preferredPharmacy object ho sakta hai → uska naam; warna jo hai wohi */
    preferredPharmacy: typeof source.preferredPharmacy === 'object' && source.preferredPharmacy
      ? (source.preferredPharmacy.name ?? source.preferredPharmacy.pharmacyName ?? '')
      : source.preferredPharmacy,
    preferredPharmacyExternalId: source.preferredPharmacy && typeof source.preferredPharmacy === 'object'
      ? (source.preferredPharmacy.externalId ?? source.preferredPharmacy.id ?? '')
      : undefined,
    preferredPharmacyPhone: source.preferredPharmacy && typeof source.preferredPharmacy === 'object'
      ? (source.preferredPharmacy.phone ?? source.preferredPharmacy.phoneNumber ?? '')
      : undefined,
    /* emergencyContacts[] → emergency number (jo pehla contact ho) */
    emergencyContactNumber: firstEmergencyOf(source.emergencyContacts)?.phone
      ?? firstEmergencyOf(source.emergencyContacts)?.number
  }
  if (Object.prototype.hasOwnProperty.call(byName, name) && byName[name] !== undefined) return byName[name]
  return undefined
}

export function normalizePatientDetail(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const values = {}

  for (const [name, field] of Object.entries(FIELD_BY_NAME)) {
    const apiKey = field.apiKey || name
    const rawValue = patientDetailRaw(source, name) ?? source[apiKey] ?? (name === 'ssn' ? source.socialSecurity : undefined)

    if (field.type === 'checkbox') {
      values[name] = toBool(rawValue)
    } else if (field.type === 'date') {
      values[name] = dateFromApi(rawValue)
    } else if (field.type === 'number') {
      const parsed = toNumber(rawValue)
      values[name] = parsed === null ? '' : String(parsed)
    } else if (field.type === 'provider') {
      const id = toInt(rawValue)
      values[name] = id > 0 ? String(id) : ''
    } else if (field.type === 'tel') {


      values[name] = digitsOnly(rawValue).slice(0, LIMITS.PHONE_DIGITS)
    } else {
      values[name] = toText(rawValue, field.maxLength || LIMITS.ADDRESS_MAX)
    }
  }



  for (const name of PASSTHROUGH_FIELDS) {
    const field = FIELD_BY_NAME[name]
    const rawValue = source[name]
    if (rawValue === undefined) continue
    if (field) {
      values[name] = field.type === 'date' ? dateFromApi(rawValue) : toRawText(rawValue)
    } else if (typeof rawValue === 'boolean') {
      values[name] = rawValue
    } else if (typeof rawValue === 'number') {
      values[name] = String(rawValue)
    } else {
      values[name] = toText(rawValue, LIMITS.MESSAGE_MAX)
    }
  }



  values.ssn = digitsOnly(source.ssn ?? source.socialSecurity ?? '').slice(0, LIMITS.SSN_DIGITS)

  /* status → patientStatus (select) aur inActive (checkbox). Response mein status
     na ho to jo normalize hua wo rehta hai. */
  const status = String(source.status || '').trim().toLowerCase()
  if (status) {
    values.patientStatus = status
    values.inActive = status === 'inactive'
  }

  /* assignedUserIds — response ka array (ids ya { userId } rows). Jo na ho to
     purani value (khaali list) hi rehti hai. */
  if (Array.isArray(source.assignedUserIds)) {
    values.assignedUserIds = [...new Set(source.assignedUserIds
      .map(row => toInt(row?.userId ?? row))
      .filter(id => id > 0))]
  }

  return {
    id: toInt(source.id),
    uuid: toText(source.uuid, 64),
    /* Table aur detail panel dono yahi number dikhate hain (search row se aata hai). */
    practicePatientNo: toInt(source.practicePatientNo ?? source.practiceSeqNo ?? source.practiceNo) || null,
    values
  }
}

export function trimFieldValue(name, value) {
  const field = FIELD_BY_NAME[name]
  if (!field) return value
  if (!['text', 'email', 'textarea', 'tel'].includes(field.type)) return value
  const text = String(value ?? '')
  const tidy = text.replace(/[\u0000-\u001F\u007F]/g, ' ').trim()
  return tidy
}

const EMAIL_LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/
const EMAIL_DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/
const EMAIL_TLD_RE = /^[A-Za-z]{2,24}$/

const ALPHABETS_ONLY_REGEX = NAME_PATTERN;

export function validateEmail(value) {
  const text = toRawText(value)
  if (!text) return ''
  if (text.length > LIMITS.EMAIL_MAX) return `Email must not exceed ${LIMITS.EMAIL_MAX} characters.`
  if (/\s/.test(text)) return 'Email cannot contain spaces.'
  if (text !== String(value).trim()) return 'Remove the spaces around the email address.'

  const parts = text.split('@')
  if (parts.length === 1) return 'Email must contain an @ sign.'
  if (parts.length > 2) return 'Email must contain a single @ sign.'

  const [local, domain] = parts
  if (!local) return 'Add the part before the @ sign.'
  if (!domain) return 'Add the domain after the @ sign.'
  if (local.length > 64) return 'The part before the @ sign must not exceed 64 characters.'
  if (domain.length > 255) return 'The domain must not exceed 255 characters.'
  if (local.startsWith('.') || local.endsWith('.')) return 'Email cannot start or end with a dot.'
  if (local.includes('..')) return 'Email cannot contain two dots in a row.'
  if (!EMAIL_LOCAL_RE.test(local)) return "The part before the @ sign contains an unsupported character."

  const labels = domain.split('.')
  if (labels.length < 2) return 'Add a domain ending, for example .com.'
  if (labels.some(label => !label)) return 'The domain has an empty section.'
  if (!EMAIL_TLD_RE.test(labels[labels.length - 1])) return 'The domain ending must be letters only, for example .com.'
  if (!labels.every(label => EMAIL_DOMAIN_LABEL_RE.test(label))) return 'The domain contains an unsupported character.'

  return ''
}

const optionValues = field => (field.options || []).map(option => option.value)

export function validateField(name, values) {
  const field = FIELD_BY_NAME[name]
  if (!field) return ''

  const raw = values?.[name]
  const required = Boolean(field.required)
  const text = toRawText(raw)

  if (field.type === 'checkbox') return ''

  if (field.type === 'provider') {
    const id = toInt(raw)
    return id > 0 ? '' : 'Select a provider.'
  }

  if (field.type === 'number') {
    if (!text) return required ? `${field.label} is required.` : ''
    const number = toNumber(raw)
    if (number === null) return `${field.label} must be a number.`
    if (field.min !== undefined && number < field.min) return `${field.label} must be at least ${field.min}.`
    if (field.max !== undefined && number > field.max) return `${field.label} must be at most ${field.max}.`
    return ''
  }

  if (field.type === 'date') {
    if (!text) {
      if (required) return `${field.label} is required.`
      return ''
    }


    if (name === 'dOB') {
      const yearText = String(text).split('-')[0] || ''
      if (/^\d+$/.test(yearText) && yearText.length > LIMITS.YEAR_DIGITS) {
        return `Year of birth must be ${LIMITS.YEAR_DIGITS} digits — ${yearText} is not a year.`
      }
      if (/^\d+$/.test(yearText) && yearText.length === LIMITS.YEAR_DIGITS) {
        const year = Number(yearText)
        if (year < LIMITS.DOB_MIN_YEAR) {
          return `Year of birth cannot be earlier than ${LIMITS.DOB_MIN_YEAR}.`
        }
      }
    }

    const date = toDateInput(text)
    if (!date) return `${field.label} is not a valid date.`
    if (date > todayIso()) return `${field.label} cannot be in the future.`

    if (name === 'dOB') {
      const year = Number(date.slice(0, 4))

      if (year < LIMITS.DOB_MIN_YEAR) {
        return `Year of birth cannot be earlier than ${LIMITS.DOB_MIN_YEAR}.`
      }
      const age = ageFromDob(date)
      if (age === null || age > LIMITS.AGE_MAX) return 'Check the date of birth — that age is not plausible.'
      return ''
    }

    const dob = toDateInput(values?.dOB)
    if (dob && date < dob) {
      return `${field.label} cannot be before the date of birth.`
    }
    return ''
  }

  if (field.type === 'select') {
    const allowed = optionValues(field)
    if (!text) return required ? `${field.label} is required.` : ''
    return allowed.includes(text) ? '' : `Choose a valid ${field.label.toLowerCase()}.`
  }

  if (field.type === 'email') {
    if (!text) return required ? `${field.label} is required.` : ''
    return validateEmail(raw)
  }

  if (field.type === 'tel') {
    if (!text) return required ? `${field.label} is required.` : ''



    if (/[^0-9]/.test(text)) {
      return `${field.label} must be ${LIMITS.PHONE_DIGITS} digits, with no dashes, spaces or brackets.`
    }
    if (text.length > LIMITS.PHONE_DIGITS) {
      return `${field.label} must be exactly ${LIMITS.PHONE_DIGITS} digits — that is ${text.length}.`
    }
    if (text.length < LIMITS.PHONE_DIGITS) {
      return `${field.label} must be ${LIMITS.PHONE_DIGITS} digits.`
    }
    return ''
  }

  if (field.type === 'ssn') {
    if (!text) return required ? `${field.label} is required.` : ''



    if (/[^0-9]/.test(text)) {
      return `Enter the SSN as ${LIMITS.SSN_DIGITS} digits, without dashes or spaces.`
    }
    const digits = digitsOnly(text)
    if (digits.length !== LIMITS.SSN_DIGITS) return `SSN must contain ${LIMITS.SSN_DIGITS} digits.`



    const [area, group, serial] = [digits.slice(0, 3), digits.slice(3, 5), digits.slice(5)]
    if (area === '000' || area === '666' || Number(area) >= 900) return 'That SSN area number is not valid.'
    if (group === '00') return 'That SSN group number is not valid.'
    if (serial === '0000') return 'That SSN serial number is not valid.'
    return ''
  }

  if (name === 'patientZip' || name === 'previousZip') {
    if (!text) return required ? `${field.label} is required.` : ''
    return /^(\d{5}|\d{9}|\d{5}-\d{4})$/.test(text) ? '' : 'Enter a 5-digit or 9-digit ZIP'
  }

  if (name === 'middleInitial') {
    if (!text) return ''
    return /^[A-Za-z]$/.test(text) ? '' : 'Use a single letter.'
  }

  if (!text) return required ? `${field.label} is required.` : ''

  const max = field.maxLength || LIMITS.NAME_MAX
  if (text.length > max) return `${field.label} must not exceed ${max} characters.`


  if (name === 'patientFirstName' || name === 'patientLastName') {
    if (text.length < LIMITS.NAME_MIN_LENGTH) {
      return `${field.label} must be at least ${LIMITS.NAME_MIN_LENGTH} characters long.`;
    }
    if (!ALPHABETS_ONLY_REGEX.test(text)) {
      return `${field.label} must contain alphabets only (no numbers or special characters).`;
    }
  }

  return ''
}

function crossFieldErrors(values) {
  const errors = {}

  if (values?.sexualOrientation === 'Other' && !toRawText(values?.sexualOrientationOther)) {
    errors.sexualOrientationOther = 'Please specify the orientation.'
  }

  const dob = toDateInput(values?.dOB)
  const death = toDateInput(values?.dateOfDeath)
  if (dob && death && death < dob) errors.dateOfDeath = 'Date of death cannot be before the date of birth.'

  const consult = toDateInput(values?.dateFirstConsultation)
  if (dob && consult && consult < dob) {
    errors.dateFirstConsultation = 'First consultation cannot be before the date of birth.'
  }

  const illness = toDateInput(values?.dateOfIllness)
  if (dob && illness && illness < dob) errors.dateOfIllness = 'Date of illness cannot be before the date of birth.'
  if (illness && consult && illness > consult) {
    errors.dateOfIllness = 'Date of illness cannot be after the first consultation.'
  }


  if (toRawText(values?.previousAddress)) {
    if (!toRawText(values?.previousCity)) errors.previousCity = 'Add the previous city.'
    if (!toRawText(values?.previousState)) errors.previousState = 'Add the previous state.'
  }

  return errors
}

const HIDDEN_FHIR_FIELDS = new Set([
  'pronouns', 'interpreterNeeded', 'preferredPharmacy', 'preferredPharmacyExternalId',
  'preferredPharmacyPhone', 'sexAtBirth', 'ethnicity', 'preferredLanguage',
  'privacyRestriction', 'advanceDirectiveStatus'
])
const HIDDEN_CARE_TEAM_FIELDS = new Set(['providerId', 'pcpName', 'specialists', 'caregivers'])

const isFieldVisibleForValidation = (fieldName) => {
  const rights = authStorage?.getRights?.() || {}
  const showFhir = Boolean(rights.fhir_view) && (typeof localStorage === 'undefined' || localStorage.getItem('pat_show_fhir_fields') !== 'false')
  const showCareTeam = Boolean(rights.careTeam_view) && (typeof localStorage === 'undefined' || localStorage.getItem('pat_show_careteam_fields') !== 'false')
  if (!showFhir && HIDDEN_FHIR_FIELDS.has(fieldName)) return false
  if (!showCareTeam && HIDDEN_CARE_TEAM_FIELDS.has(fieldName)) return false
  return true
}

export function validatePatient(values, groups) {
  const errors = {}

  for (const group of groups) {
    let firstInGroup = ''

    for (const field of fieldsOf(group)) {
      if (!isFieldVisibleForValidation(field.name)) continue

      if (field.showWhen) {
        const shown = values?.[field.showWhen.field] === field.showWhen.equals
        if (!shown) continue
      }
      const message = validateField(field.name, values)
      if (message) {
        errors[field.name] = message
        if (!firstInGroup) firstInGroup = group.key
      }
    }

    const cross = crossFieldErrors(values)
    for (const [name, message] of Object.entries(cross)) {


      if (!FIELD_BY_NAME[name]) continue
      if (!errors[name]) errors[name] = message
      const owner = groups.find(g => fieldsOf(g).some(f => f.name === name))
      if (owner && !firstInGroup) firstInGroup = owner.key
    }

    if (firstInGroup && !Object.prototype.hasOwnProperty.call(errors, '__group')) {
      errors.__group = firstInGroup
    }
  }

  const groupKey = errors.__group || null
  delete errors.__group

  return { errors, groupKey, count: Object.keys(errors).length }
}

/* ══════════════════════════════════════════════════════════════════════════
   Handoff §3 — UPDATE payload (whitelist).
   Pehle update path `buildAddPatientPayload` ka BARA legacy object bhej deta tha
   (sequenceID, practiceId, uuid, faceEmbedding, assigned, diagnoses, validUntil,
   balance, patienrGender, socialSecurity, composed `address` string…). Server
   inhein `{"error":{"code":"VALIDATION_ERROR","message":"Invalid update fields."}}`
   ke saath reject karta hai. Yahan sirf wohi keys hain jo doc §3 mein named hain.
   ══════════════════════════════════════════════════════════════════════════ */
export function buildPatientUpdatePayload(values) {
  /* EMPTY_PATIENT defaults jaan boojh kar mix nahi karte: update mein sirf user ka
   data jata hai (warna "United States" jaisa default country bhi chala jata hai). */
  const v = { ...(values || {}) }
  const t = (name, max) => toText(v[name], max)
  const out = {}

  /* Required trio — names doc §3 (create) wale hi rakhe hain */
  const first = t('patientFirstName', LIMITS.NAME_MAX)
  const last = t('patientLastName', LIMITS.NAME_MAX)
  const middle = t('middleInitial', LIMITS.MIDDLE_MAX)
  if (first) out.legalFirstName = first
  if (last) out.legalLastName = last
  if (middle) out.legalMiddleName = middle

  const preferred = t('preferredName', LIMITS.PREFERRED_MAX)
  if (preferred) out.preferredName = preferred

  const dob = toDateInput(v.dOB ?? v.dateOfBirth)
  if (dob) out.dateOfBirth = dob

  /* consent — update whitelist mein bhi (booleans; string form value convert hoti hai).
     Pehle ye update path mein tha hi nahi, is liye consent toggle save nahi hota tha. */
  for (const key of ['consentSms', 'consentEmail', 'consentVoice']) {
    const consent = toConsentBoolean(v[key])
    if (consent !== null) out[key] = consent
  }

  /* dateOfDeath sirf tab jab user ne diya ho (doc ise named nahi karta,
     magar deceased status ke liye zaroori hai — blank par bhejna mana hai) */
  const death = toDateInput(v.dateOfDeath)
  if (death) out.dateOfDeath = death

  /* address — sirf OBJECT, sirf allowed children; khaali children skip */
  const line1 = t('patientAddressLine1', LIMITS.ADDRESS_MAX)
  const line2 = t('patientAddressLine2', LIMITS.ADDRESS_MAX)
  const city = t('patientCity', LIMITS.CITY_MAX)
  const state = t('patientState', 2)
  const postal = t('patientZip', 10)
  const country = t('country', LIMITS.NAME_MAX)
  const address = {}
  if (line1) address.line1 = line1
  if (line2) address.line2 = line2
  if (city) address.city = city
  if (state) address.state = state
  if (postal) address.postalCode = postal
  /* Round 54: form default "United States" — sirf user ke change par. */
  if (country && v.countryTouched === true) address.country = country
  /* Round 52: form ke address-extras bhi payload mein (khaali skip) */
  const latitude = toNumber(v.patientAddressLatitude)
  const longitude = toNumber(v.patientAddressLongitude)
  if (latitude !== null) address.latitude = latitude
  if (longitude !== null) address.longitude = longitude
  if (Object.keys(address).length) out.address = address

  /* phones — doc §3: max ek entry.
     Round 54 (aap ki hidayat): `type` sirf tab jab form ne diya ho (pehle har
     phone "mobile" ban jata tha), aur khaali phone payload mein jata hi nahi.
     Update mein phones [] = clear hai, is liye jaan boojh kar khaali nahi bhejte. */
  const phone = digitsOnly(v.patientPhoneNumber).slice(0, LIMITS.PHONE_DIGITS)
  if (phone) {
    out.phones = [{
      ...(toText(v.patientPhoneType, 32) ? { type: String(v.patientPhoneType).toLowerCase() } : {}),
      number: phone,
      isPrimary: true
    }]
  }

  /* Emergency contact — naam/relationship sirf tab jab bhare hon (pehle
     "Emergency Contact" / "Other" fallback chipka diya jata tha). */
  const emergency = digitsOnly(v.emergencyContactNumber).slice(0, LIMITS.PHONE_DIGITS)
  if (emergency) {
    out.emergencyContacts = [{
      ...(toText(v.guardianName, LIMITS.NAME_MAX) ? { name: toText(v.guardianName, LIMITS.NAME_MAX) } : {}),
      ...(toText(v.guardianRelationship, 64) ? { relationship: toText(v.guardianRelationship, 64) } : {}),
      phone: emergency
    }]
  }

  /* guardians — doc §3: { name, relationship, phone }; andar patientId NAHI */
  const guardianName = t('guardianName', LIMITS.NAME_MAX)
  if (guardianName) {
    out.guardians = [{
      name: guardianName,
      ...(t('guardianRelationship', 64) ? { relationship: t('guardianRelationship', 64) } : {}),
      ...(digitsOnly(v.guardianPhone) ? { phone: digitsOnly(v.guardianPhone).slice(0, LIMITS.PHONE_DIGITS) } : {})
    }]
  }

  /* consent — JSON booleans (form ka string "true"/"false" bhi convert hota hai) */
  for (const key of ['consentSms', 'consentEmail', 'consentVoice']) {
    const consent = toConsentBoolean(v[key])
    if (consent !== null) out[key] = consent
  }

  /* scoped names jo doc §3 ne specifically rakhe hain */
  const ssn = digitsOnly(v.ssn).slice(0, LIMITS.SSN_DIGITS)
  if (ssn.length === LIMITS.SSN_DIGITS) out.ssn = ssn
  const named = {
    maritalStatus: 48,
    sexualOrientation: 48,
    sexualOrientationOther: LIMITS.NAME_MAX,
    family: LIMITS.NAME_MAX,
    genderIdentity: 48,
    sexAtBirth: 32,
    ethnicity: 64,
    race: 64,
    preferredLanguage: 64,
    pronouns: 48,
    pcpName: LIMITS.NAME_MAX,
    privacyRestriction: 120,
    advanceDirectiveStatus: 64,
    preferredContactMethod: 32,
    sdohHousing: 64,
    sdohFood: 64,
    sdohTransport: 64,
    sdohFinancial: 64
  }
  for (const [name, max] of Object.entries(named)) {
    const value = t(name, max)
    if (value) out[name] = value
  }
  /* Round 54: timezone form default ('America/New_York') deta hai — sirf user ke
     change par jata hai (named map se bahar, warna default har save mein chala jata). */
  const timezone = t('patientTimezone', 64)
  if (timezone && v.patientTimezoneTouched === true) out.patientTimezone = timezone
  /* Round 54: interpreterNeeded sirf tab jab user ne khud chuna ho (form ka
     default 'No' apne aap payload mein nahi jata). String 'true'/'false' bhi chalta hai. */
  if (v.interpreterNeededTouched === true) {
    if (typeof v.interpreterNeeded === 'boolean') out.interpreterNeeded = v.interpreterNeeded
    else if (v.interpreterNeeded === 'true' || v.interpreterNeeded === 'false') out.interpreterNeeded = v.interpreterNeeded === 'true'
  }

  /* Round 52: email — demographics field, pehle update path mein drop ho raha tha */
  const email = t('patientEmail', LIMITS.EMAIL_MAX) || t('email', LIMITS.EMAIL_MAX)
  if (email) out.email = email

  /* Round 52: care team (specialists/caregivers) — jo bhara gaya ho wohi jata hai */
  const specialists = t('specialists', 200)
  if (specialists) out.specialists = specialists
  const caregivers = t('caregivers', 200)
  if (caregivers) out.caregivers = caregivers

  /* Round 52: guardian ka linked patient id (guardians[] ke andar nahi — doc
     kehta hai association outer record se banta hai, andar bhejna mana hai) */
  const guardianPatientId = toInt(v.guardianPatientId)
  if (guardianPatientId > 0) out.guardianPatientId = guardianPatientId

  /* Round 52: status — form ka patientStatus (active/inactive/deceased) ya inActive */
  const patStatus = String(v.patientStatus || '').trim().toLowerCase()
  if (['active', 'inactive', 'deceased'].includes(patStatus)) out.status = patStatus
  else if (v.inActive === true || v.inActive === 'true') out.status = 'inactive'

  const providerId = toInt(v.providerId)
  if (providerId > 0) out.providerId = providerId
  const insuranceId = toInt(v.insuranceId)
  if (insuranceId > 0) out.insuranceId = insuranceId

  /* referring provider — sirf jab value ho (0/khali = "nahi diya") */
  const referringId = toInt(v.referringProviderId)
  if (referringId > 0) out.referringProviderId = referringId

  /* assignedUserIds — Contract §4: omitted/null = preserve, [] = clear,
     non-empty = complete set. Payload mein **integer array** jata hai (`[15, 16]`).
     Key sirf tab rakhte hain jab form ne isay actually chhua ho
     (`assignedUserIdsTouched`), warna har save par assignments clear ho
     jati hain. Touch hua aur khali hua → explicit [] (clear). */
  if (v.assignedUserIdsTouched) {
    const userIds = Array.isArray(v.assignedUserIds)
      ? [...new Set(v.assignedUserIds.map(toInt).filter(id => id > 0))]
      : []
    /* Contract §4: integer array — clear karna ho to `[]`. */
    out.assignedUserIds = userIds
  }

  /* planName — patient par payer ke sath chuna gaya plan */
  const planName = toText(v.planName, LIMITS.NAME_MAX)
  if (planName) out.planName = planName

  /* status — doc §3: active / inactive / deceased (inActive kabhi nahi) */
  const status = toText(v.patientStatus, 16).toLowerCase()
  out.status = ['inactive', 'deceased'].includes(status) ? status : (toBool(v.inActive) ? 'inactive' : 'active')

  const pharmacyName = toText(v.preferredPharmacy, LIMITS.NAME_MAX)
  if (pharmacyName) {
    out.preferredPharmacy = {
      name: pharmacyName,
      externalId: toText(v.preferredPharmacyExternalId, 64),
      phone: digitsOnly(v.preferredPharmacyPhone).slice(0, LIMITS.PHONE_DIGITS)
    }
  }

  if (Array.isArray(v.tags) && v.tags.length) out.tags = v.tags.map(tag => toText(tag, 100)).filter(Boolean).slice(0, 20)

  return out
}

/* Handoff: consentSms / consentEmail / consentVoice JSON **booleans** hain
   (true/false), string nahi. Form ka `select` field string deta hai, is liye
   payload banane se pehle boolean mein convert karte hain.
   `null` (not assessed) ko null hi rehne dete hain — "unset" aur "false" alag hain. */
export function toConsentBoolean(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1
  const text = String(value).trim().toLowerCase()
  if (['true', '1', 'yes', 'y', 'on'].includes(text)) return true
  if (['false', '0', 'no', 'n', 'off'].includes(text)) return false
  return null
}

/* Pooray values object ke teen consent fields booleans mein — form state se
   payload tak ek hi jagah normalize hota hai. */
export function normalizeConsents(values) {
  const source = values || {}
  return {
    consentSms: toConsentBoolean(source.consentSms),
    consentEmail: toConsentBoolean(source.consentEmail),
    consentVoice: toConsentBoolean(source.consentVoice)
  }
}

/* Khaali value = "kuch nahi" (null, '', [], {}) — diff mein equal maani jati hai */
const isBlankValue = value =>
  value === undefined || value === null || value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0)

const sameValue = (a, b) => {
  if (isBlankValue(a) && isBlankValue(b)) return true
  return JSON.stringify(a) === JSON.stringify(b)
}

/* Doc §3: "send only fields the user actually changed."
   Nested objects (address, preferredPharmacy) ek level tak diff hote hain:
   sirf badla hua child jata hai, baqi children request mein nahi aate
   (doc: "omitted child fields are preserved"). Child jaan boojh kar khali kiya
   ho to `null` jata hai = explicit clear. */
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export function diffPatientChanges(next = {}, previous = {}) {
  const changes = {}
  for (const key of new Set([...Object.keys(next), ...Object.keys(previous)])) {
    const a = next[key]
    const b = previous[key]
    if (sameValue(a, b)) continue
    if (isPlainObject(a) && isPlainObject(b)) {
      const child = {}
      for (const childKey of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (sameValue(a[childKey], b[childKey])) continue
        child[childKey] = a[childKey] === undefined ? null : a[childKey]
      }
      if (Object.keys(child).length) changes[key] = child
      continue
    }
    changes[key] = a === undefined ? null : a
  }
  return changes
}

export function buildPatientUpdateChanges(values, previousValues) {
  const next = buildPatientUpdatePayload(values)
  if (!previousValues || typeof previousValues !== 'object') return next
  return diffPatientChanges(next, buildPatientUpdatePayload(previousValues))
}

export function buildAddPatientPayload(values, { id = 0, uuid = '', assignedUserIds } = {}) {


  const v = { ...EMPTY_PATIENT, ...(values || {}) }
  const patientId = toInt(id)

  const text = (name, max) => toText(v[name], max)
  const bool = name => toBool(v[name])

  const ssnDigits = digitsOnly(v.ssn)




  const ssnBlock = ssnDigits.length === LIMITS.SSN_DIGITS
    ? { ssn: ssnDigits, socialSecurity: ssnDigits }
    : {}

  const addressLine1 = text('patientAddressLine1', LIMITS.ADDRESS_MAX)
  const addressLine2 = text('patientAddressLine2', LIMITS.ADDRESS_MAX)
  const composedAddress =
    [addressLine1, addressLine2].filter(Boolean).join(', ') || ''

  const latitude = toNumber(v.patientAddressLatitude)
  const longitude = toNumber(v.patientAddressLongitude)
  const balance = toNumber(v.balance)

  /* Assigned To — form ke multi-select ids (ya pehle se bane rows) se.
     Sirf positive user ids, duplicates hata kar. */
  const assignmentSource = Array.isArray(assignedUserIds)
    ? assignedUserIds
    : (Array.isArray(v.assignedUserIds) ? v.assignedUserIds : [])
  /* Contract §3: create payload mein `assignedUserIds` **integer array**. */
  const assignments = [...new Set(assignmentSource
    .map(entry => toInt(entry?.userId ?? entry))
    .filter(userId => userId > 0))]

  return {
    id: patientId,
    sequenceID: toInt(v.sequenceID),
    practiceId: toInt(v.practiceId),
    insuranceId: toInt(v.insuranceId),
    /* Patient-level references (create) — form ke jo fields badalte hain. */
    referringProviderId: toInt(v.referringProviderId),
    planName: text('planName', LIMITS.NAME_MAX),
    assignedUserIds: assignments,
    providerId: toInt(v.providerId),
    patientMedicaidID: text('patientMedicaidID', LIMITS.NAME_MAX),
    medicaidID: text('medicaidID', LIMITS.NAME_MAX),
    admissionID: text('admissionID', LIMITS.NAME_MAX),
    isPatientNewborn: bool('isPatientNewborn'),
    patientAlternateID: text('patientAlternateID', LIMITS.NAME_MAX),
    patientLastName: text('patientLastName', LIMITS.NAME_MAX),


    faceEmbedding: [],
    patientEmail: text('patientEmail', LIMITS.EMAIL_MAX),
    patientFirstName: text('patientFirstName', LIMITS.NAME_MAX),
    patientTimezone: text('patientTimezone', 64),
    patientAddressType: text('patientAddressType', 32),
    patientAddressIsPrimary: bool('patientAddressIsPrimary'),
    patientAddressLine1: addressLine1,
    patientAddressLine2: addressLine2,
    patientCity: text('patientCity', LIMITS.CITY_MAX),
    ...ssnBlock,
    patientState: text('patientState', 2),
    patientZip: text('patientZip', 10),
    patientAddressLongitude: longitude === null ? 0 : longitude,
    patientAddressLatitude: latitude === null ? 0 : latitude,
    patientPhoneType: text('patientPhoneType', 32),
    patientPhoneNumber: digitsOnly(v.patientPhoneNumber).slice(0, LIMITS.PHONE_DIGITS),
    patientResponsiblePartyLastName: text('patientResponsiblePartyLastName', LIMITS.NAME_MAX),
    patientResponsiblePartyFirstName: text('patientResponsiblePartyFirstName', LIMITS.NAME_MAX),
    message: text('message', LIMITS.MESSAGE_MAX),
    uuid: uuid || suggestUuid(),
    fileName: text('fileName', LIMITS.NAME_MAX),
    status: bool('status'),
    verificationStatus: bool('verificationStatus'),
    inActive: bool('inActive'),

    patienrGender: text('gender', 32),
    emergencyContactNumber: digitsOnly(v.emergencyContactNumber).slice(0, LIMITS.PHONE_DIGITS),
    dOB: toIso(v.dOB),
    assigned: assignments,


    diagnoses: [],
    excludeFromStat: bool('excludeFromStat'),
    consumerStatus: text('consumerStatus', 32),
    dateFirstConsultation: toIso(v.dateFirstConsultation),
    dateOfIllness: toIso(v.dateOfIllness),
    middleInitial: text('middleInitial', LIMITS.MIDDLE_MAX),
    preferredName: text('preferredName', LIMITS.PREFERRED_MAX),
    prefix: text('prefix', 16),
    previousName: text('previousName', LIMITS.NAME_MAX),
    suffix: text('suffix', 16),
    family: text('family', LIMITS.NAME_MAX),
    /* Round 52 — care team + FHIR fields (form mein hain, payload mein bhi jayen) */
    specialists: text('specialists', 200),
    caregivers: text('caregivers', 200),
    interpreterNeeded: String(v.interpreterNeeded ?? '').toLowerCase() === 'true',
    relationWithinFamily: text('relationWithinFamily', LIMITS.NAME_MAX),
    useAddressFromFamily: bool('useAddressFromFamily'),
    residentialStatus: text('residentialStatus', 32),
    address: composedAddress,
    county: text('county', LIMITS.COUNTY_MAX),
    country: text('country', LIMITS.NAME_MAX),
    previousAddress: text('previousAddress', LIMITS.ADDRESS_MAX),
    previousCity: text('previousCity', LIMITS.CITY_MAX),
    previousState: text('previousState', 2),
    previousZip: text('previousZip', 10),
    previousCountry: text('previousCountry', LIMITS.NAME_MAX),
    validUntil: null,
    statements3500: text('statements3500', LIMITS.STATEMENT_MAX),
    genderIdentity: text('genderIdentity', 48),
    sexualOrientation: text('sexualOrientation', 48),
    maritalStatus: text('maritalStatus', 48),
    sexualOrientationOther: text('sexualOrientationOther', LIMITS.NAME_MAX),
    balance: balance === null ? 0 : balance,
    employerSchoolName: text('employerSchoolName', LIMITS.NAME_MAX),
    studentStatus: text('studentStatus', 48),
    veteranFamilyStatus: text('veteranFamilyStatus', 48),
    parentGuardian: text('parentGuardian', LIMITS.NAME_MAX),
    signedReleaseOnFile: text('signedReleaseOnFile', 8),
    activeSignature: text('activeSignature', LIMITS.SIGNATURE_MAX),
    dateOfDeath: toIso(v.dateOfDeath),
    privacyPolicySignedByClient: text('privacyPolicySignedByClient', 8),
    reasonClientSigned: text('reasonClientSigned', LIMITS.MESSAGE_MAX),
    race: text('race', 48),
    hispanicLatino: bool('hispanicLatino')
  }
}

export function suggestUuid() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  } catch {
    return ''
  }
}

/* Dates and phone formatting now live in src/utils/ so every module shares one
   implementation. Re-exported here so the module's own imports stay stable.
   (The API returns full ISO timestamps — 2026-11-06T12:14:48.473Z — which the
   shared toDateInput parses; the old local copy returned '' for those.) */
export {
  toDateInput,
  toIsoDate,
  formatDate,
  ageFromDob,
  dateFromApi,
  formatPhone,
  blockedHint,
  keystrokeBlocked,
  pasteBlocked
}
