export const ENDPOINTS = Object.freeze({
  search: '/Patient/SearchPatients',
  byId: '/Patient/getPatientById',
  add: '/Patient/addPatient',
  providers: '/Providers/getProviders',
  users: '/Users/getUsers',
  /** GET /api/auth/me -> UserResponse { id, fullName, email, ... defaultPracticeId }. */
  me: '/auth/me',
  goalsWorkspace: '/Goals/GetWorkspace',
  patientDiagnoses: '/Diagnosis/GetDiagnosisbypatientId'
})

export const LIMITS = Object.freeze({
  NAME_MIN: 1,
  NAME_MIN_LENGTH: 2,
  NAME_MAX: 60,

  MIDDLE_MAX: 1,
  PREFERRED_MAX: 60,
  EMAIL_MAX: 254,
  ADDRESS_MAX: 200,
  CITY_MAX: 60,
  COUNTY_MAX: 60,
  ZIP_PATTERN: /^\d{5}(-\d{4})?$/,
  ZIP_MAX: 10,
  PHONE_DIGITS: 10,
  SSN_DIGITS: 9,
  MESSAGE_MAX: 1000,
  STATEMENT_MAX: 2000,
  SIGNATURE_MAX: 100,
  ID_MAX: 2147483647,
  BALANCE_MAX: 10000000,

  AGE_MAX: 120,


  DOB_MIN_YEAR: 1940,
  YEAR_DIGITS: 4
})

export const NAME_PATTERN = /^[A-Za-z\s'-]+$/

const SHAPE = Object.freeze({

  name: /^[A-Za-z\s'-]*$/,

  letter: /^[A-Za-z]?$/,

  noSpace: /^\S*$/,


  zip: /^(\d{0,5}|\d{5}-\d{0,4})$/,

  decimal: /^-?\d*(\.\d*)?$/
})

const opt = (...values) => Object.freeze(values.map(value => ({ value, label: value })))

export const OPTIONS = Object.freeze({
  prefix: opt('Mr.', 'Ms.', 'Mrs.', 'Dr.', 'Mx.', 'Prof.'),
  suffix: opt('Jr.', 'Sr.', 'II', 'III', 'IV', 'PhD', 'MD'),
  gender: opt('Female', 'Male', 'Non-binary', 'Other', 'Prefer not to say'),
  genderIdentity: opt('Woman', 'Man', 'Non-binary', 'Transgender woman', 'Transgender man', 'Prefer not to say'),
  maritalStatus: opt('Single', 'Married', 'Domestic partnership', 'Divorced', 'Separated', 'Widowed', 'Prefer not to say'),
  sexualOrientation: opt('Heterosexual', 'Gay', 'Lesbian', 'Bisexual', 'Queer', 'Questioning', 'Prefer not to say', 'Other'),
  race: opt('American Indian or Alaska Native', 'Asian', 'Black or African American', 'Native Hawaiian or Pacific Islander', 'White', 'Multiracial', 'Prefer not to say'),
  yesNo: opt('Yes', 'No'),
  phoneType: opt('Mobile', 'Home', 'Work', 'Other'),
  addressType: opt('Residential', 'Business', 'Other'),
  residentialStatus: opt('Owns', 'Rents', 'Lives with family', 'Group home', 'Assisted living', 'Temporary', 'Other'),
  consumerStatus: opt('Active', 'Inactive', 'Pending'),
  studentStatus: opt('Not a student', 'Part-time student', 'Full-time student'),
  veteranFamilyStatus: opt('Not applicable', 'Veteran', 'Active duty', 'Family member of veteran'),
  timezone: opt(
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Phoenix',
    'America/Los_Angeles',
    'America/Anchorage',
    'Pacific/Honolulu'
  ),

  state: Object.freeze(
    [
      ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
      ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'],
      ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
      ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
      ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
      ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
      ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
      ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'],
      ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
      ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
      ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming']
    ].map(([value, label]) => ({ value, label }))
  )
})

const F = (name, label, type, extra = {}) => ({ name, label, type, ...extra })

export const PATIENT_STATUS_OPTIONS = Object.freeze([
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'deceased', label: 'Deceased' }
])

export const PATIENT_FLAGS = Object.freeze([
  { key: 'vip', label: 'VIP', tone: 'info' },
  { key: 'fall_risk', label: 'Fall Risk', tone: 'warn' },
  { key: 'allergy_alert', label: 'Allergy Alert', tone: 'danger' },
  { key: 'no_show_risk', label: 'No-Show Risk', tone: 'warn' }
])

export const PRONOUN_OPTIONS = Object.freeze([
  { value: '', label: 'Select pronouns' },
  { value: 'he/him', label: 'He / Him' },
  { value: 'she/her', label: 'She / Her' },
  { value: 'they/them', label: 'They / Them' },
  { value: 'other', label: 'Other / Prefer to self-describe' }
])

export const FIELD_GROUPS = Object.freeze([
  {
    key: 'demographics',
    label: 'Demographics',
    icon: 'user',
    subtitle: 'Everything about the patient, grouped into sections.',
    sections: [
      {
        key: 'essential',
        title: 'Essential & Contact Info',
        subtitle: 'Most used patient details: name, DOB, SSN, contact, address and primary provider.',
        startOpen: true,
        fields: [
          F('patientFirstName', 'First Name', 'text', { required: true, maxLength: LIMITS.NAME_MAX, half: true, placeholder: 'First name', shape: SHAPE.name }),
          F('middleInitial', 'Middle Initial', 'text', { maxLength: LIMITS.MIDDLE_MAX, half: true, placeholder: 'Middle initial', shape: SHAPE.letter }),
          F('patientLastName', 'Last Name', 'text', { required: true, maxLength: LIMITS.NAME_MAX, half: true, placeholder: 'Last name', shape: SHAPE.name }),
          F('patientStatus', 'Patient status', 'select', { options: PATIENT_STATUS_OPTIONS }),
          F('dOB', 'Date of Birth', 'date', { required: true, half: true, min: '1940-01-01' }),
          F('ssn', 'Social Security Number', 'ssn', { map: 'ssnPair', required: true, revealable: true }),
          F('patientEmail', 'Email Address', 'email', { maxLength: LIMITS.EMAIL_MAX, half: true, required: true, placeholder: 'patient@example.com', shape: SHAPE.noSpace }),
          F('patientPhoneType', 'Phone Type', 'select', { options: OPTIONS.phoneType, half: true }),
          F('patientPhoneNumber', 'Phone Number', 'tel', { half: true, placeholder: '(555) 010-1234' }),
          F('emergencyContactNumber', 'Emergency Contact Number', 'tel', { placeholder: '(555) 010-5678' }),
          F('patientAddressLine1', 'Address Line 1', 'text', { maxLength: LIMITS.ADDRESS_MAX, half: true, placeholder: 'Street address' }),
          F('patientAddressLine2', 'Address Line 2', 'text', { maxLength: LIMITS.ADDRESS_MAX, half: true, placeholder: 'Apt, suite, unit' }),
          F('patientCity', 'City', 'text', { maxLength: LIMITS.CITY_MAX, half: true, placeholder: 'City' }),
          F('patientState', 'State', 'select', { options: OPTIONS.state, half: true }),
          F('patientZip', 'ZIP Code', 'text', { required: true, maxLength: LIMITS.ZIP_MAX, half: true, placeholder: 'ZIP code', shape: /^(\d{0,5}(-\d{0,4})?|\d{0,9})$/ }),
          F('country', 'Country', 'text', { maxLength: LIMITS.NAME_MAX, half: true, placeholder: 'Country' }),
          F('providerId', 'Provider', 'provider', { required: true, half: true }),
          /* Naye patient-level references — dono ka source apni API hai:
             referring provider  → Providers/getReferringProvidersList
             assigned users      → Users/getUsers (multi) */
          F('referringProviderId', 'Referring Provider', 'referringProvider', { half: true }),
          F('assignedUserIds', 'Assigned To', 'users', { half: true }),
          /* NOTE: Payer / Plan Name jaan boojh kar demographics mein NAHI hain —
             dono Insurance tab ka kaam hain (wahan payer chunne par plan name
             API se khud aata hai). */
        ]
      },
      {
        key: 'additional',
        title: 'Additional Demographics & Care Team',
        subtitle: 'Demographics, pharmacy, language and care team details.',
        fields: [
          F('genderIdentity', 'Gender identity', 'select', { options: [ { value: '', label: 'Select...' }, { value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'non_binary', label: 'Non-binary' }, { value: 'transgender_male', label: 'Transgender Male' }, { value: 'transgender_female', label: 'Transgender Female' }, { value: 'other', label: 'Other' }, { value: 'declined', label: 'Declined to specify' } ] }),
          F('sexAtBirth', 'Sex at birth', 'select', { options: [ { value: '', label: 'Select...' }, { value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'other', label: 'Other' }, { value: 'unknown', label: 'Unknown' } ] }),
          F('race', 'Race', 'select', { options: [ { value: '', label: 'Select...' }, { value: 'american_indian_alaska_native', label: 'American Indian or Alaska Native' }, { value: 'asian', label: 'Asian' }, { value: 'black_african_american', label: 'Black or African American' }, { value: 'native_hawaiian_pacific_islander', label: 'Native Hawaiian or Other Pacific Islander' }, { value: 'white', label: 'White' }, { value: 'other', label: 'Other' }, { value: 'declined', label: 'Declined to specify' } ] }),
          F('ethnicity', 'Ethnicity', 'select', { options: [ { value: '', label: 'Select...' }, { value: 'hispanic_latino', label: 'Hispanic or Latino' }, { value: 'not_hispanic_latino', label: 'Not Hispanic or Latino' }, { value: 'declined', label: 'Declined to specify' } ] }),
          F('preferredLanguage', 'Preferred language', 'select', { options: [ { value: 'English', label: 'English' }, { value: 'Spanish', label: 'Spanish' }, { value: 'Urdu', label: 'Urdu' }, { value: 'Arabic', label: 'Arabic' }, { value: 'French', label: 'French' }, { value: 'Chinese', label: 'Chinese' }, { value: 'Other', label: 'Other' } ] }),
          F('pronouns', 'Pronouns', 'select', { options: PRONOUN_OPTIONS }),
          F('interpreterNeeded', 'Interpreter needed', 'select', { options: [ { value: 'false', label: 'No' }, { value: 'true', label: 'Yes' } ] }),
          F('maritalStatus', 'Marital Status', 'select', { options: OPTIONS.maritalStatus, half: true }),
          F('sexualOrientation', 'Sexual Orientation', 'select', { options: OPTIONS.sexualOrientation, half: true }),
          F('sexualOrientationOther', 'Orientation (Please Specify)', 'text', { maxLength: LIMITS.NAME_MAX, half: true, showWhen: { field: 'sexualOrientation', equals: 'Other' }, required: true }),
          F('patientTimezone', 'Timezone', 'select', { options: OPTIONS.timezone, half: true }),
          F('family', 'Family / Household', 'text', { maxLength: LIMITS.NAME_MAX, half: true, placeholder: 'Family or household name' }),
          F('preferredPharmacy', 'Preferred pharmacy', 'text', { placeholder: 'Pharmacy name' }),
          F('preferredPharmacyExternalId', 'Pharmacy ID / NCPDP', 'text', { placeholder: 'External ID' }),
          F('preferredPharmacyPhone', 'Pharmacy phone', 'tel', { maxLength: LIMITS.PHONE_MAX, placeholder: '5550109999' }),
          F('pcpName', 'Primary Care Provider (PCP)', 'text', { maxLength: 100, placeholder: 'PCP full name' }),
          F('specialists', 'Specialists', 'text', { placeholder: 'Comma-separated names', maxLength: 200 }),
          F('caregivers', 'Caregivers', 'text', { placeholder: 'Name & relationship', maxLength: 200 })
        ]
      },
      {
        key: 'optional_fhir',
        title: 'Optional, Guardian & FHIR',
        subtitle: 'Occasional fields: guardian linkage, SDOH, consents, privacy & coordinates.',
        fields: [
          F('guardianName', 'Guardian name (if minor)', 'text', { placeholder: 'Guardian full name' }),
          F('guardianRelationship', 'Guardian relationship', 'text', { placeholder: 'e.g. Parent, Legal Guardian' }),
          F('guardianPatientId', 'Guardian patient ID', 'text', { placeholder: 'Guardian patient ID' }),
          F('sdohHousing', 'Housing stability', 'select', { options: [ { value: '', label: 'Not assessed' }, { value: 'stable', label: 'Stable housing' }, { value: 'unstable', label: 'Unstable / At risk' }, { value: 'homeless', label: 'Homeless / Shelter' } ] }),
          F('sdohFood', 'Food security', 'select', { options: [ { value: '', label: 'Not assessed' }, { value: 'secure', label: 'Food secure' }, { value: 'insecure', label: 'Food insecure' } ] }),
          F('sdohTransport', 'Transportation access', 'select', { options: [ { value: '', label: 'Not assessed' }, { value: 'adequate', label: 'Adequate' }, { value: 'limited', label: 'Limited / Barrier' } ] }),
          F('sdohFinancial', 'Financial strain', 'select', { options: [ { value: '', label: 'Not assessed' }, { value: 'none', label: 'None' }, { value: 'moderate', label: 'Moderate' }, { value: 'severe', label: 'Severe' } ] }),
          F('preferredContactMethod', 'Preferred contact method', 'select', { options: [ { value: 'phone', label: 'Phone' }, { value: 'sms', label: 'SMS / Text' }, { value: 'email', label: 'Email' }, { value: 'portal', label: 'Patient Portal' } ] }),
          F('consentSms', 'Consent to SMS / Text', 'select', { options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] }),
          F('consentEmail', 'Consent to Email', 'select', { options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] }),
          F('consentVoice', 'Consent to Voice Calls', 'select', { options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] }),
          F('privacyRestriction', 'Privacy restriction', 'select', { options: [ { value: 'none', label: 'Standard' }, { value: 'restricted', label: 'Restricted / VIP' }, { value: 'confidential', label: 'Confidential' } ] }),
          F('advanceDirectiveStatus', 'Advance directive status', 'select', { options: [ { value: '', label: 'Not recorded' }, { value: 'on_file', label: 'On file' }, { value: 'declined', label: 'Declined' }, { value: 'in_progress', label: 'In progress' } ] }),
          F('patientAddressType', 'Address Type', 'select', { options: OPTIONS.addressType, half: true }),
          F('patientAddressLatitude', 'Latitude', 'number', { half: true, min: -90, max: 90, step: '0.000001', placeholder: 'e.g. 40.7128', shape: SHAPE.decimal }),
          F('patientAddressLongitude', 'Longitude', 'number', { half: true, min: -180, max: 180, step: '0.000001', placeholder: 'e.g. -74.0060', shape: SHAPE.decimal })
        ]
      }
    ]
  }
])

export const PATIENT_STATUS_FIELD = Object.freeze(
  F('inActive', 'Active Patient', 'checkbox', { inverted: true })
)

export const EMPTY_PATIENT = Object.freeze({
  mrn: '',
  patientStatus: 'active',
  flags: [],
  tags: [],
  photoUrl: '',
  idDocumentUrl: '',
  pronouns: '',
  interpreterNeeded: false,
  preferredPharmacy: '',
  guardianPatientId: '',
  guardianName: '',
  guardianRelationship: '',
  prefix: '',
  middleInitial: '',
  patientFirstName: '',
  patientLastName: '',
  preferredName: '',
  suffix: '',
  previousName: '',
  dOB: '',
  gender: '',
  genderIdentity: '',
  maritalStatus: '',
  sexualOrientation: '',
  sexualOrientationOther: '',
  race: '',
  hispanicLatino: false,
  ssn: '',
  family: '',
  relationWithinFamily: '',
  useAddressFromFamily: false,
  patientTimezone: 'America/New_York',
  patientEmail: '',
  patientPhoneType: 'Mobile',
  patientPhoneNumber: '',
  emergencyContactNumber: '',
  patientAddressType: 'Residential',
  patientAddressIsPrimary: true,
  patientAddressLine1: '',
  patientAddressLine2: '',
  patientCity: '',
  patientState: '',
  patientZip: '',
  county: '',
  country: 'United States',
  residentialStatus: '',
  patientAddressLatitude: '',
  patientAddressLongitude: '',
  patientResponsiblePartyFirstName: '',
  patientResponsiblePartyLastName: '',
  parentGuardian: '',
  previousAddress: '',
  previousCity: '',
  previousState: '',
  previousZip: '',
  previousCountry: '',
  providerId: '',
  referringProviderId: '',
  assignedUserIds: [],
  planName: '',
  insuranceId: '0',
  sequenceID: '0',
  dateFirstConsultation: '',
  dateOfIllness: '',
  dateOfDeath: '',
  consumerStatus: 'Active',
  patientMedicaidID: '',
  medicaidID: '',
  patientAlternateID: '',
  admissionID: '',
  isPatientNewborn: false,
  signedReleaseOnFile: '',
  privacyPolicySignedByClient: '',
  reasonClientSigned: '',
  activeSignature: '',
  employerSchoolName: '',
  studentStatus: '',
  veteranFamilyStatus: '',
  balance: '0',
  statements3500: '',
  practiceId: '0',
  status: true,
  verificationStatus: false,
  inActive: false,
  excludeFromStat: false,
  fileName: '',
  message: ''
})

export function fieldsOf(group) {
  if (!group) return []
  if (Array.isArray(group.fields)) return group.fields
  return (group.sections || []).flatMap(section => section.fields || [])
}

export const FIELD_BY_NAME = Object.freeze(
  FIELD_GROUPS.reduce((map, group) => {
    for (const field of fieldsOf(group)) map[field.name] = field
    return map
  }, {})
)

export const PASSTHROUGH_FIELDS = Object.freeze([
  'sequenceID',
  'insuranceId',
  'patientMedicaidID',
  'medicaidID',
  'admissionID',
  'isPatientNewborn',
  'patientAlternateID',
  'consumerStatus',
  'dateFirstConsultation',
  'dateOfIllness',
  'dateOfDeath',
  'signedReleaseOnFile',
  'privacyPolicySignedByClient',
  'reasonClientSigned',
  'activeSignature',
  'employerSchoolName',
  'studentStatus',
  'veteranFamilyStatus',
  'balance',
  'statements3500',
  'practiceId',
  'status',
  'verificationStatus',
  'excludeFromStat',
  'fileName',
  'message'
])

export const LIST_COLUMNS = Object.freeze([
  { key: 'name', label: 'Patient' },
  { key: 'dob', label: 'Date of birth' },
  { key: 'phone', label: 'Phone' },
  { key: 'provider', label: 'Provider' },
  { key: 'status', label: 'Status' }
])
