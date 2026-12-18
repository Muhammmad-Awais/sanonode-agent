import { formatDate, formatPhone, toText } from './patientsHelpers'

const SSN_DIGITS = 9

const digitsOf = value => String(value ?? '').replace(/\D/g, '')

const filled = value => value !== null && value !== undefined && String(value).trim() !== ''

const plain = value => {
  const text = toText(value, 120)
  return filled(text) ? text : ''
}

const yesNo = value => {
  if (value === true || value === 'true') return 'Yes'
  if (value === false || value === 'false') return 'No'
  return plain(value)
}

const date = value => {
  const formatted = formatDate(value)
  return formatted === '—' ? '' : formatted
}

const phone = value => {
  const digits = digitsOf(value)
  if (!digits) return ''
  return formatPhone(digits.slice(0, 10))
}

const maskedSsn = value => {
  const digits = digitsOf(value)
  if (digits.length !== SSN_DIGITS) return ''
  return `•••-••-${digits.slice(-4)}`
}

const inactiveStatus = value =>
  value === true || value === 'true' ? 'Inactive' : value === false || value === 'false' ? 'Active' : ''

const ssnDigits = value => digitsOf(value)

const currentAddress = row =>
  [
    plain(row.patientAddressLine1),
    plain(row.patientAddressLine2),
    plain(row.patientCity),
    [plain(row.patientState), plain(row.patientZip)].filter(Boolean).join(' ')
  ]
    .filter(Boolean)
    .join(', ')

export const DETAIL_GROUPS = Object.freeze([
  { key: 'name', label: 'Name' },
  { key: 'numbers', label: 'Numbers' },
  { key: 'contact', label: 'Contact and Address' },
  { key: 'demographics', label: 'Demographics' },
  { key: 'identifiers', label: 'Identifiers' }
])

export const DETAIL_FIELDS = Object.freeze([
  { key: 'firstName', apiKey: 'patientFirstName', label: 'First Name', group: 'name', format: plain, selected: true },
  { key: 'lastName', apiKey: 'patientLastName', label: 'Last Name', group: 'name', format: plain, selected: true },
  { key: 'patientStatus', apiKey: 'inActive', label: 'Patient Status', group: 'name', format: inactiveStatus, selected: true },

  { key: 'phoneNumber', apiKey: 'patientPhoneNumber', label: 'Phone Number', group: 'numbers', format: phone, selected: true },
  { key: 'emergencyContactNumber', apiKey: 'emergencyContactNumber', label: 'Emergency Contact Number', group: 'numbers', format: phone, selected: false },
  { key: 'phoneType', apiKey: 'patientPhoneType', label: 'Phone Type', group: 'numbers', format: plain, selected: false },

  { key: 'email', apiKey: 'patientEmail', label: 'Email', group: 'contact', format: plain, selected: false },
  { key: 'address', label: 'Address', group: 'contact', format: currentAddress, selected: false, span: true },
  { key: 'city', apiKey: 'patientCity', label: 'City', group: 'contact', format: plain, selected: false },
  { key: 'state', apiKey: 'patientState', label: 'State', group: 'contact', format: plain, selected: false },
  { key: 'zip', apiKey: 'patientZip', label: 'ZIP Code', group: 'contact', format: plain, selected: false },
  { key: 'country', apiKeys: ['country', 'patientCountry'], label: 'Country', group: 'contact', format: plain, selected: false },

  { key: 'dateOfBirth', apiKeys: ['dOB', 'dateOfBirth', 'patientDOB'], label: 'Date of Birth', group: 'demographics', format: date, selected: true },
  { key: 'genderIdentity', apiKey: 'genderIdentity', label: 'Gender Identity', group: 'demographics', format: plain, selected: false },
  { key: 'race', apiKey: 'race', label: 'Race', group: 'demographics', format: plain, selected: false },

  /* Handoff §3: display keys ki allowed list mein `patientId` hai, `practicePatientNo` nahi.
     Is liye field ka key wohi rehta hai (SavePatientDisplayFields safe) aur value
     PRIMARY `id` ki bajaye practice number se aati hai (user-facing). */
  { key: 'patientId', apiKey: 'practicePatientNo', label: 'Patient No', group: 'identifiers', format: plain, selected: true, fallbackApiKey: 'id' },
  { key: 'middleInitial', apiKey: 'middleInitial', label: 'Middle Initial', group: 'name', format: plain, selected: false },
  { key: 'pronouns', apiKey: 'pronouns', label: 'Pronouns', group: 'demographics', format: plain, selected: false },
  { key: 'interpreterNeeded', apiKey: 'interpreterNeeded', label: 'Interpreter Needed', group: 'demographics', format: plain, selected: false },
  { key: 'preferredPharmacy', apiKey: 'preferredPharmacy', label: 'Preferred Pharmacy', group: 'contact', format: plain, selected: false },
  { key: 'sexAtBirth', apiKey: 'sexAtBirth', label: 'Sex at Birth', group: 'demographics', format: plain, selected: false },
  { key: 'ethnicity', apiKey: 'ethnicity', label: 'Ethnicity', group: 'demographics', format: plain, selected: false },
  { key: 'preferredLanguage', apiKey: 'preferredLanguage', label: 'Preferred Language', group: 'demographics', format: plain, selected: false },
  { key: 'maritalStatus', apiKey: 'maritalStatus', label: 'Marital Status', group: 'demographics', format: plain, selected: false },
  { key: 'sexualOrientation', apiKey: 'sexualOrientation', label: 'Sexual Orientation', group: 'demographics', format: plain, selected: false },
  { key: 'patientTimezone', apiKey: 'patientTimezone', label: 'Timezone', group: 'demographics', format: plain, selected: false },
  { key: 'family', apiKey: 'family', label: 'Family / Household', group: 'demographics', format: plain, selected: false },
  { key: 'ssn', apiKey: 'socialSecurityNumberMasked', label: 'Social Security Number', group: 'identifiers', format: plain, selected: false },
  { key: 'sdohHousing', apiKey: 'sdohHousing', label: 'SDOH Housing', group: 'demographics', format: plain, selected: false },
  { key: 'sdohFood', apiKey: 'sdohFood', label: 'SDOH Food', group: 'demographics', format: plain, selected: false },
  { key: 'sdohTransport', apiKey: 'sdohTransport', label: 'SDOH Transport', group: 'demographics', format: plain, selected: false },
  { key: 'sdohFinancial', apiKey: 'sdohFinancial', label: 'SDOH Financial', group: 'demographics', format: plain, selected: false },
  { key: 'preferredContactMethod', apiKey: 'preferredContactMethod', label: 'Preferred Contact Method', group: 'contact', format: plain, selected: false },
  { key: 'pcpName', apiKey: 'pcpName', label: 'PCP Name', group: 'demographics', format: plain, selected: false },
  { key: 'privacyRestriction', apiKey: 'privacyRestriction', label: 'Privacy Restriction', group: 'demographics', format: plain, selected: false },
  { key: 'advanceDirectiveStatus', apiKey: 'advanceDirectiveStatus', label: 'Advance Directive Status', group: 'demographics', format: plain, selected: false },
])

export const DETAIL_FIELD_BY_KEY = Object.freeze(
  DETAIL_FIELDS.reduce((map, field) => {
    map[field.key] = field
    return map
  }, {})
)

export const DEFAULT_DETAIL_KEYS = Object.freeze(
  DETAIL_FIELDS.filter(field => field.selected).map(field => field.key)
)

const firstSource = (row, field) => {
  if (!row) return ''
  const keys = field.apiKeys || (field.apiKey ? [field.apiKey] : [])
  for (const key of keys) {
    const value = row[key]
    if (filled(value)) return value
  }
  return ''
}

/* Detail response (getPatientById) sirf form fields deta hai; search row ke
   kuch keys (jaise practicePatientNo) usme nahi aate. Is liye jo key detail se
   na mile, wo row se li jati hai — warna panel khali dikhta jabke table bhar chuka. */
const withRowFallback = (row, field) => {
  const keys = field.apiKeys || (field.apiKey ? [field.apiKey] : [])
  const fromDetail = firstSource(row, field)
  if (filled(fromDetail) || !keys.length) return row
  const merged = { ...row }
  for (const key of keys) {
    if (!filled(merged[key]) && filled(row?.searchRow?.[key])) merged[key] = row.searchRow[key]
  }
  /* Field-level secondary source (misal: practice number na ho to patient id). */
  if (field.fallbackApiKey && !filled(merged[keys[0]])) {
    const viaFallback = merged[field.fallbackApiKey] ?? row?.searchRow?.[field.fallbackApiKey]
    if (filled(viaFallback)) merged[keys[0]] = viaFallback
  }
  return merged
}

export function readDetailValue(row, field) {
  if (!row || !field) return ''
  const composite = !field.apiKey && !field.apiKeys
  const source = composite ? row : withRowFallback(row, field)
  return field.format(composite ? source : firstSource(source, field), source) || ''
}

export function buildDetailRows(row, keys) {
  const chosen = new Set(keys || [])
  const groups = []

  for (const group of DETAIL_GROUPS) {
    const pairs = DETAIL_FIELDS.filter(field => field.group === group.key && chosen.has(field.key)).map(field => ({
      key: field.key,
      label: field.label,
      value: readDetailValue(row, field),
      unmasked: field.unmask ? field.unmask(firstSource(row, field)) : '',
      sensitive: Boolean(field.sensitive),
      span: Boolean(field.span)
    }))

    const recorded = pairs.filter(pair => pair.value !== '')
    const blank = pairs.filter(pair => pair.value === '')
    pairs.splice(0, pairs.length, ...recorded, ...blank)

    if (pairs.length) groups.push({ key: group.key, label: group.label, pairs })
  }

  return groups
}

/* A selection saved before a field was retired would render a blank line. */
export const filterKnownKeys = keys =>
  (Array.isArray(keys) ? keys : []).filter(key => Boolean(DETAIL_FIELD_BY_KEY[key]))
