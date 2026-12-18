/**
 * providerFormModel.js — everything the Provider form needs that is not UI:
 * option lists, FORM_SECTIONS, validate(), denormalize() (form → API body)
 * and normalizeIncoming() (API row → form). Shared by the Providers page and
 * by `ProviderEditDialog` (edit a provider from anywhere, e.g. Claims "Fix").
 */
import { email as validateEmail, dateOfBirth as validateDob, dateNotInFuture } from '/src/utils/validation'
import { toDateInput, toIsoDate } from '/src/utils/dates'

/* ═══════════════════════════════════════════
   OPTIONS & CONSTANTS
   ═══════════════════════════════════════════ */

export const GENDER = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'Other', label: 'Other' },
]

export const PROVIDER_TYPE = [
  { value: 'Billing', label: 'Billing' },
  { value: 'Rendering', label: 'Rendering' },
]

export const LICENSE = [
  { value: 'LICSW', label: 'LICSW' },
  { value: 'PHD', label: 'PHD' },
  { value: 'LPCC', label: 'LPCC' },
]

export const CAREGIVER_ROLES = [
  { value: 'RN', label: 'RN (Registered Nurse)' },
  { value: 'LPN', label: 'LPN (Licensed Practical Nurse)' },
  { value: 'CNA', label: 'CNA (Certified Nursing Assistant)' },
  { value: 'HHA', label: 'HHA (Home Health Aide)' },
  { value: 'PCA', label: 'PCA (Personal Care Assistant)' },
  { value: 'Therapist', label: 'Therapist' },
  { value: 'Other', label: 'Other' },
]

export const LICENSE_TYPE_OPTIONS = [...LICENSE, ...CAREGIVER_ROLES]

export const ENTITY_TYPE = [
  { value: 'Individual', label: 'Individual' },
  { value: 'Organization', label: 'Organization' },
]

export const STATES = [
  { value: 'AL', label: 'Alabama' }, { value: 'AK', label: 'Alaska' },
  { value: 'AZ', label: 'Arizona' }, { value: 'AR', label: 'Arkansas' },
  { value: 'CA', label: 'California' }, { value: 'CO', label: 'Colorado' },
  { value: 'CT', label: 'Connecticut' }, { value: 'DE', label: 'Delaware' },
  { value: 'FL', label: 'Florida' }, { value: 'GA', label: 'Georgia' },
  { value: 'HI', label: 'Hawaii' }, { value: 'ID', label: 'Idaho' },
  { value: 'IL', label: 'Illinois' }, { value: 'IN', label: 'Indiana' },
  { value: 'IA', label: 'Iowa' }, { value: 'KS', label: 'Kansas' },
  { value: 'KY', label: 'Kentucky' }, { value: 'LA', label: 'Louisiana' },
  { value: 'ME', label: 'Maine' }, { value: 'MD', label: 'Maryland' },
  { value: 'MA', label: 'Massachusetts' }, { value: 'MI', label: 'Michigan' },
  { value: 'MN', label: 'Minnesota' }, { value: 'MS', label: 'Mississippi' },
  { value: 'MO', label: 'Missouri' }, { value: 'MT', label: 'Montana' },
  { value: 'NE', label: 'Nebraska' }, { value: 'NV', label: 'Nevada' },
  { value: 'NH', label: 'New Hampshire' }, { value: 'NJ', label: 'New Jersey' },
  { value: 'NM', label: 'New Mexico' }, { value: 'NY', label: 'New York' },
  { value: 'NC', label: 'North Carolina' }, { value: 'ND', label: 'North Dakota' },
  { value: 'OH', label: 'Ohio' }, { value: 'OK', label: 'Oklahoma' },
  { value: 'OR', label: 'Oregon' }, { value: 'PA', label: 'Pennsylvania' },
  { value: 'RI', label: 'Rhode Island' }, { value: 'SC', label: 'South Carolina' },
  { value: 'SD', label: 'South Dakota' }, { value: 'TN', label: 'Tennessee' },
  { value: 'TX', label: 'Texas' }, { value: 'UT', label: 'Utah' },
  { value: 'VT', label: 'Vermont' }, { value: 'VA', label: 'Virginia' },
  { value: 'WA', label: 'Washington' }, { value: 'WV', label: 'West Virginia' },
  { value: 'WI', label: 'Wisconsin' }, { value: 'WY', label: 'Wyoming' },
]

export const STATUS_FILTERS = [
  { value: 'all', label: 'All providers' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
]

export const LIMITS = {
  NAME_MAX: 60,
  PHONE_DIGITS: 10,
  SSN_DIGITS: 9,
  NPI_DIGITS: 10,
  TAX_DIGITS: 9,
  ZIP_DIGITS: 5,
  DEA_MAX: 9,
  TAXONOMY_MAX: 10,
  LICENSE_MAX: 20,
  STATE_REG_MAX: 20,
}

export const DEFAULTS = {
  id: 0,
  practiceId: '',
  inactive: false,
  firstName: '',
  middleInitial: '',
  lastName: '',
  dateOfBirth: '',
  gender: '',
  ssn: '',
  phoneNumber: '',
  emailAddress: '',
  address: '',
  city: '',
  state: '',
  zipCode: '',
  aptUnit: '',
  type: '',
  positionTitle: '',
  hireDate: '',
  caregiverType: '',
  typeOfLicense: '',
  licenseNumber: '',
  stateRegistrationId: '',
  nPI: '',
  taxonomy: '',
  deaNumber: '',
  taxID: '',
  billingSupervisor: '',
  clinicalSupervisor: '',
}

export const EMPTY_FILTERS = {
  id: '',
  fullName: '',
  nPI: '',
  practiceId: '',
  status: 'active',
}

export function providerFiltersForPractice(practiceId) {
  const id = Number(practiceId)
  return { ...EMPTY_FILTERS, practiceId: Number.isSafeInteger(id) && id > 0 ? String(id) : '' }
}

export function currentPracticeIdFromUser(user) {
  const candidates = [
    user?.defaultPracticeId,
    user?.activePracticeId,
    user?.practiceId,
    user?.PracticeId,
    user?.defaultpracticeId,
    user?.practice?.id,
  ]
  for (const candidate of candidates) {
    const id = Number(candidate)
    if (Number.isSafeInteger(id) && id > 0) return id
  }
  return 0
}

/* ── Accordion sections ── */
export const FORM_SECTIONS = [
  {
    key: 'identity',
    title: 'Basic Information',
    fields: [
      { name: 'firstName', label: 'First Name', type: 'text', required: true, maxLength: LIMITS.NAME_MAX, placeholder: 'Enter First Name' },
      { name: 'middleInitial', label: 'Middle Initial', type: 'text', maxLength: 1, uppercase: true, placeholder: 'Enter Middle Initial' },
      { name: 'lastName', label: 'Last Name', type: 'text', required: true, maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Last Name' },
      { name: 'dateOfBirth', label: 'Date Of Birth', type: 'date', maxDate: 'today' },
      { name: 'gender', label: 'Gender', type: 'select', options: GENDER },
      { name: 'ssn', label: 'SSN', type: 'ssn' },
    ],
  },
  {
    key: 'supervisors',
    title: 'Supervisors & Practice',
    fields: [
      { name: 'billingSupervisor', label: 'Billing Supervisor', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Billing Supervisor' },
      { name: 'clinicalSupervisor', label: 'Clinical Supervisor', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Clinical Supervisor' },
      { name: 'practiceId', label: 'Practice', type: 'practice', required: true },
      { name: 'inactive', label: 'Mark as active', type: 'checkbox', inverted: true, checkLabel: (value) => (value ? 'Mark as active' : 'Marked as active') },
    ],
  },
  {
    key: 'identifiers',
    title: 'Professional Identifier',
    fields: [
      { name: 'taxonomy', label: 'Taxonomy', type: 'text', maxLength: LIMITS.TAXONOMY_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. 207Q00000X' },
      { name: 'deaNumber', label: 'DEA Number', type: 'text', maxLength: LIMITS.DEA_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. AB1234567' },
      { name: 'taxID', label: 'Tax ID', type: 'text', maxLength: LIMITS.TAX_DIGITS, digitsOnly: true, placeholder: 'Enter 9-digit Tax ID' },
      { name: 'hireDate', label: 'Hire Date', type: 'date', maxDate: 'today' },
      { name: 'caregiverType', label: 'Provider Type', type: 'select', options: PROVIDER_TYPE },
      {
        name: 'typeOfLicense',
        label: 'Type Of License',
        type: 'creatable',
        options: LICENSE_TYPE_OPTIONS,
        placeholder: 'Select or type…',
      },
      { name: 'licenseNumber', label: 'License Number', type: 'text', maxLength: LIMITS.LICENSE_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. MD123456' },
      { name: 'stateRegistrationId', label: 'State Registration ID', type: 'text', maxLength: LIMITS.STATE_REG_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. SR-998877' },
      { name: 'nPI', label: 'NPI', type: 'text', maxLength: LIMITS.NPI_DIGITS, digitsOnly: true, placeholder: 'Enter 10-digit NPI' },
    ],
  },
  {
    key: 'contact',
    title: 'Contact Details',
    fields: [
      { name: 'phoneNumber', label: 'Phone Number', type: 'tel' },
      { name: 'emailAddress', label: 'Email Address', type: 'email', placeholder: 'Enter Email Address' },
      { name: 'address', label: 'Address', type: 'text', placeholder: 'Enter Address' },
      { name: 'city', label: 'City', type: 'text', placeholder: 'Enter City' },
      { name: 'state', label: 'State', type: 'select', options: STATES },
      { name: 'zipCode', label: 'ZIP Code', type: 'text', maxLength: LIMITS.ZIP_DIGITS, digitsOnly: true, placeholder: 'Enter 5-digit ZIP' },
      { name: 'aptUnit', label: 'Apt / Unit', type: 'text', placeholder: 'Enter Apt / Unit' },
      { name: 'type', label: 'Type', type: 'select', options: ENTITY_TYPE },
      { name: 'positionTitle', label: 'Position Title', type: 'text', placeholder: 'Enter Position Title' },
    ],
  },
]

/* Provider-local dropdown wrapper. Give the menu enough minimum height to
   choose the upper side when it cannot fit below, without changing shared
   Field/Select behavior elsewhere in the application. */

/* ═══════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════ */

export const NAME_RE = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/
export const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '')

export const fullName = (row) =>
  `${row?.firstName || ''} ${row?.lastName || ''}`.trim() || '—'

export function mapPracticeOptions(list) {
  return (list || [])
    .map((p) => {
      const value = p?.value ?? p?.id ?? p?.practiceId ?? p?.Id ?? p?.PracticeId
      const label =
        p?.label ?? p?.practiceName ?? p?.name ?? p?.PracticeName ?? p?.Name ??
        (value != null ? `Practice #${value}` : '')
      if (value == null || value === '') return null
      return { value: String(value), label: String(label) }
    })
    .filter(Boolean)
}

export function validate(f) {
  const e = {}

  // Required practice assignment
  if (!String(f.practiceId ?? '').trim() || String(f.practiceId).trim() === '0') {
    e.practiceId = 'Practice is required'
  }

  // Name validation
  if (!f.firstName?.trim()) e.firstName = 'First name is required'
  else if (!NAME_RE.test(f.firstName.trim())) e.firstName = 'Alphabets only'
  else if (f.firstName.trim().length < 2) e.firstName = 'At least 2 characters'

  if (!f.lastName?.trim()) e.lastName = 'Last name is required'
  else if (!NAME_RE.test(f.lastName.trim())) e.lastName = 'Alphabets only'
  else if (f.lastName.trim().length < 2) e.lastName = 'At least 2 characters'

  // Email format validation
  const emailMsg = validateEmail(f.emailAddress, 'Email Address')
  if (emailMsg) e.emailAddress = emailMsg

  // Date of Birth validation (Future date check + Age limit check)
  const dobMsg = validateDob(f.dateOfBirth, 'Date Of Birth')
  if (dobMsg) e.dateOfBirth = dobMsg

  // Hire Date validation (Cannot be in the future)
  const hireMsg = dateNotInFuture(f.hireDate, 'Hire Date')
  if (hireMsg) e.hireDate = hireMsg

  return e
}

export function denormalize(f) {
  return {
    id: Number(f.id) || 0,
    practiceId: Number(f.practiceId) || null,
    inactive: !!f.inactive,
    firstName: (f.firstName || '').trim(),
    middleName: (f.middleInitial || '').trim(),
    lastName: (f.lastName || '').trim(),
    dateOfBirth: toIsoDate(f.dateOfBirth),
    gender: f.gender || '',
    ssn: f.ssn || '',
    phoneNumber: onlyDigits(f.phoneNumber),
    emailAddress: (f.emailAddress || '').trim(),
    address: (f.address || '').trim(),
    city: (f.city || '').trim(),
    state: f.state || '',
    zipCode: onlyDigits(f.zipCode),
    aptUnit: (f.aptUnit || '').trim(),
    type: f.type || '',
    positionTitle: (f.positionTitle || '').trim(),
    hireDate: toIsoDate(f.hireDate),
    caregiverType: f.caregiverType || '',
    typeOfLicense: (f.typeOfLicense || '').trim(),
    licenseNumber: (f.licenseNumber || '').trim(),
    stateRegistrationId: (f.stateRegistrationId || '').trim(),
    nPI: onlyDigits(f.nPI),
    taxonomy: (f.taxonomy || '').trim(),
    deAno: (f.deaNumber || '').trim(),
    taxID: onlyDigits(f.taxID),
    billingSupervisor: (f.billingSupervisor || '').trim(),
    clinicalSupervisor: (f.clinicalSupervisor || '').trim(),
  }
}

export function normalizeIncoming(raw = {}) {
  const pId = raw.practiceId ?? raw.practiceID ?? raw.PracticeId ?? raw.PracticeID ?? raw.practice ?? ''
  return {
    ...DEFAULTS,
    id: raw.id ?? raw.Id ?? 0,
    practiceId: pId != null && pId !== '' ? String(pId) : '',
    _rawRecord: raw._rawRecord ?? raw,
    inactive: !!raw.inactive,
    firstName: raw.firstName ?? '',
    middleInitial: raw.middleName ?? raw.middleInitial ?? '',
    lastName: raw.lastName ?? '',
    dateOfBirth: toDateInput(raw.dateOfBirth ?? raw.dOB ?? raw.DOB),
    gender: raw.gender ?? '',
    ssn: raw.ssn ?? '',
    phoneNumber: onlyDigits(raw.phoneNumber),
    emailAddress: raw.emailAddress ?? '',
    address: raw.address ?? '',
    city: raw.city ?? '',
    state: raw.state ?? '',
    zipCode: onlyDigits(raw.zipCode),
    aptUnit: raw.aptUnit ?? raw.apartmentUnit ?? '',
    type: raw.type ?? '',
    positionTitle: raw.positionTitle ?? '',
    hireDate: toDateInput(raw.hireDate),
    caregiverType: raw.caregiverType ?? '',
    typeOfLicense: raw.typeOfLicense ?? '',
    licenseNumber: raw.licenseNumber ?? '',
    stateRegistrationId: raw.stateRegistrationId ?? '',
    nPI: onlyDigits(raw.nPI ?? raw.NPI),
    taxonomy: raw.taxonomy ?? '',
    deaNumber: raw.deaNumber ?? raw.deAno ?? '',
    taxID: onlyDigits(raw.taxID),
    billingSupervisor: raw.billingSupervisor ?? '',
    clinicalSupervisor: raw.clinicalSupervisor ?? raw.clinical ?? '',
  }
}

