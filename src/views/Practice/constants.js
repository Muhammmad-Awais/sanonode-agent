export const ENDPOINTS = Object.freeze({

  list: '/Practice/getPracticeList',
  getById: '/Practice/getPracticeById',

  add: '/Practice/addPractice',

  update: '/Practice/addPractice',

  switch: '/Practice/switch-practice',
  facilities: '/Facilities/getFacilities'
})

export const LIST_COLUMNS = Object.freeze([
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'Practice Name' },
  // { key: 'industry', label: 'Industry' },
  { key: 'status', label: 'Status' },
  // { key: 'businessStatus', label: 'Business Status' },
  { key: 'address', label: 'Address' },
  { key: 'state', label: 'State' }
])

const opt = (...values) => Object.freeze(values.map(value => ({ value, label: String(value) })))

const POS_CODES = [
  ['01', 'Pharmacy'],
  ['02', 'Telehealth Provided Other than in Patient’s Home'],
  ['03', 'School'],
  ['04', 'Homeless Shelter'],
  ['05', 'Indian Health Service Free-standing Facility'],
  ['06', 'Indian Health Service Provider-based Facility'],
  ['07', 'Tribal 638 Free-standing Facility'],
  ['08', 'Tribal 638 Provider-based Facility'],
  ['09', 'Prison/ Correctional Facility'],
  ['10', 'Telehealth Provided in Patient’s Home'],
  ['11', 'Office'],
  ['12', 'Home'],
  ['13', 'Assisted Living Facility'],
  ['14', 'Group Home'],
  ['15', 'Mobile Unit'],
  ['16', 'Temporary Lodging'],
  ['17', 'Walk-in Retail Health Clinic'],
  ['18', 'Place of Employment-Worksite'],
  ['19', 'Off Campus-Outpatient Hospital'],
  ['20', 'Urgent Care Facility'],
  ['21', 'Inpatient Hospital'],
  ['22', 'On Campus-Outpatient Hospital'],
  ['23', 'Emergency Room – Hospital'],
  ['24', 'Ambulatory Surgical Center'],
  ['25', 'Birthing Center'],
  ['26', 'Military Treatment Facility'],
  ['27', 'Outreach Site/ Street'],
  ['28,30', 'Unassigned'],
  ['31', 'Skilled Nursing Facility'],
  ['32', 'Nursing Facility'],
  ['33', 'Custodial Care Facility'],
  ['34', 'Hospice'],
  ['35,40', 'Unassigned'],
  ['41', 'Ambulance Land'],
  ['42', 'Ambulance – Air or Water'],
  ['43,48', 'Unassigned'],
  ['49', 'PIndependent Clinic'],
  ['50', 'Federally Qualified Health Center'],
  ['51', 'Inpatient Psychiatric Facility'],
  ['52', 'Psychiatric Facility-Partial Hospitalization'],
  ['53', 'Community Mental Health Center'],
  ['54', 'Intermediate Care Facility/ Individuals with Intellectual Disabilities'],
  ['55', 'Residential Substance Abuse Treatment Facility'],
  ['56', 'Psychiatric Residential Treatment Center'],
  ['57', 'Non-residential Substance Abuse Treatment Facility'],
  ['58', 'Non-residential Opioid Treatment Facility'],
  ['59', 'Unassigned'],
  ['60', 'Mass Immunization Center'],
  ['61', 'Comprehensive Inpatient Rehabilitation Facility'],
  ['62', 'Comprehensive Outpatient Rehabilitation Facility'],
  ['63,64', 'Unassigned'],
  ['65', 'End-Stage Renal Disease Treatment Facility'],
  ['66', 'Programs of All-Inclusive Care for the Elderly (PACE) Center'],
  ['67,70', 'Unassigned'],
  ['71', 'Public Health Clinic'],
  ['72', 'Rural Health Clinic'],
  ['73,80', 'Unassigned'],
  ['81', 'Independent Laboratory'],
  ['82,98', 'Unassigned'],
  ['99', 'Other Place of Service']
]

export const OPTIONS = Object.freeze({

  status: opt('Active', 'Inactive', 'Pending'),
  type: opt('Group', 'Solo', 'Clinic', 'Facility', 'Other'),
  industry: opt('Healthcare', 'Home Health', 'Behavioral Health', 'Other'),
  timeZone: opt(
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Phoenix',
    'America/Los_Angeles',
    'America/Anchorage',
    'Pacific/Honolulu'
  ),

  placeOfService: Object.freeze(POS_CODES.map(([value, label]) => ({ value, label: `${value} - ${label}` }))),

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

export const PRACTICE_STATUS_FILTERS = Object.freeze([
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
  { value: 'all', label: 'Active and inactive' }
])

export const LIMITS = Object.freeze({
  NAME_MIN: 2,
  REFERRAL_DIGITS: 9, // int32 safe
  LOGO_MAX_BYTES: 1024 * 1024, // 1 MB
  NAME_MAX: 120,
  NPI_DIGITS: 10,
  EIN_DIGITS: 9,
  // ZIP: exactly 5 digits (no ZIP+4).
  ZIP_PATTERN: /^\d{5}$/,
  ZIP_MAX: 5,
  PHONE_DIGITS: 10,
  EMAIL_MAX: 254,
  ADDRESS_MAX: 200,
  CITY_MAX: 60,
  URL_MAX: 200,
  ID_MAX: 2147483647
})

/**
 * Every typed field gets an "Enter <Label>" placeholder unless one is given
 * explicitly; selects keep their "Select a …" prompt.
 */
const TYPED = new Set(['text', 'email', 'tel', 'number', 'textarea', 'url', 'password'])
const F = (name, label, type = 'text', options = {}) => ({
  name,
  label,
  type,
  ...(TYPED.has(type) ? { placeholder: `Enter ${label}` } : {}),
  ...options
})

export const FORM_GROUPS = Object.freeze([
  {
    key: 'identity',
    title: 'Practice identity',
    fields: [
      F('practiceName', 'Practice Name', 'text', {
        required: true,
        maxLength: LIMITS.NAME_MAX,
      }),
      F('practiceNPI', 'NPI', 'text', {
        mask: 'npi',
        placeholder: 'Enter NPI',
        required: true,
        maxLength: LIMITS.NPI_DIGITS,
        half: true
      }),
      // EIN is a masked text field, not a number: an EIN may start with a zero,
      // and Number() would eat it. practiceHelpers still sends the digits.
      F('practiceEIN', 'EIN', 'text', { half: true, mask: 'ein', placeholder: 'Enter EIN' }),
      F('taxId', 'Tax ID', 'text', { half: true, maxLength: 20, mask: 'digits', placeholder: 'Enter Tax ID' }),
      F('taxonomy', 'Taxonomy Code', 'text', { half: true, maxLength: 20 }),
      F('type', 'Practice Type', 'select', { options: OPTIONS.type, half: true, placeholder: 'Select a practice type' }),
      F('industry', 'Industry', 'select', { options: OPTIONS.industry, half: true, placeholder: 'Select an industry' }),
      F('status', 'Status', 'select', { options: OPTIONS.status, half: true, placeholder: 'Select a status' }),
      F('timeZone', 'Time Zone', 'select', { options: OPTIONS.timeZone, half: true, placeholder: 'Select a time zone' }),
      // Digits-only text (not type=number): the mask caps the length, which
      // <input type=number> cannot do — it accepted any amount of digits.
      F('referralCode', 'Referral Code', 'text', { half: true, mask: 'digits', maxLength: LIMITS.REFERRAL_DIGITS, placeholder: 'Enter Referral Code' })
    ]
  },
  {
    key: 'contact',
    title: 'Contact',
    fields: [
      F('email', 'Email Address', 'email', { required: true, maxLength: LIMITS.EMAIL_MAX }),
      F('website', 'Website', 'text', { maxLength: LIMITS.URL_MAX, placeholder: 'Enter Website' }),
      F('phoneNumber', 'Phone', 'tel', { half: true, required: true, mask: 'phone', placeholder: 'Enter Phone' }),
      F('alternatePhoneNumber', 'Alternate Phone', 'tel', { half: true, mask: 'phone', placeholder: 'Enter Alternate Phone' }),
      F('fax', 'Fax', 'tel', { half: true, mask: 'phone', placeholder: 'Enter Fax' }),
      F('orgBusiness', 'Organisation / Business Name', 'text', { maxLength: LIMITS.NAME_MAX })
    ]
  },
  {
    key: 'address',
    title: 'Address',
    fields: [
      F('address', 'Street Address', 'text', { required: true, maxLength: LIMITS.ADDRESS_MAX }),
      F('city', 'City', 'text', { required: true, maxLength: LIMITS.CITY_MAX, half: true }),
      F('state', 'State', 'select', { options: OPTIONS.state, required: true, half: true, placeholder: 'Select a state' }),
      F('zipCode', 'ZIP Code', 'text', {
        mask: 'zip5',
        required: true,
        maxLength: LIMITS.ZIP_MAX,
        half: true,
        placeholder: 'Enter ZIP Code'
      }),
      F('country', 'Country', 'text', { maxLength: LIMITS.CITY_MAX, half: true }),
      F('defaultPos', 'Default Place Of Service', 'select', {
        half: true,
        options: OPTIONS.placeOfService,
        placeholder: 'Select a place of service'
      }),
      // Options are the practice's facilities (GET /Facilities/getFacilities),
      // injected by PracticeForm; the stored value is the facility name.
      F('serviceLocation', 'Service Location', 'select', { half: true, options: [], placeholder: 'Select a service location' })
    ]
  },
])

export const SECRET_FIELDS = Object.freeze([
  'sandDataUserPassword',
  'hhaxChangeSecret',
  'optumClientSecret',
  'accountKeys',
  'cleaningHouseKeys',
  'cleaningHouseKey',
  'accountKey',
  'base64'
])

export const BILLING_PROVIDER_FIELDS = Object.freeze([
  F('billingFirstName', 'First Name', 'text', { half: true, maxLength: 60 }),
  F('billingMiddleName', 'Middle Name', 'text', { half: true, maxLength: 60 }),
  F('billingLastName', 'Last Name', 'text', { half: true, maxLength: 60 }),
  F('billingEmail', 'Email', 'email', { half: true, maxLength: LIMITS.EMAIL_MAX }),
  F('billingPhone', 'Phone', 'tel', { half: true, mask: 'phone', placeholder: 'Enter Phone' }),
  F('billingNPI', 'NPI', 'text', { half: true, mask: 'npi', placeholder: 'Enter NPI' }),
  F('billingLicenseNumber', 'License Number', 'text', { half: true, maxLength: 40 }),
  F('billingPositionTitle', 'Position Title', 'text', { half: true, maxLength: 80 }),
  F('billingType', 'Provider Type', 'text', { half: true, maxLength: 40 }),
  F('billingGender', 'Gender', 'select', { half: true, options: opt('Female', 'Male', 'Other', 'Undisclosed'), placeholder: 'Select a gender' }),
  F('billingHireDate', 'Hire Date', 'date', { half: true }),
  F('billingTypeOfLicense', 'Licence Type', 'text', { half: true, maxLength: 40 }),
  F('billingDeAno', 'DEA Number', 'text', { half: true, maxLength: 20 }),
  F('billingStateRegistrationId', 'State Registration ID', 'text', { half: true, maxLength: 40 }),
  F('billingTaxonomy', 'Taxonomy Code', 'text', { half: true, maxLength: 20 }),
  F('billingClinical', 'Clinical Role', 'text', { half: true, maxLength: 40 }),
  F('billingCaregiverType', 'Caregiver Type', 'text', { half: true, maxLength: 40 }),
  F('billingProviderStatus', 'Provider Status', 'text', { half: true, maxLength: 40 }),
  F('billingExternalID', 'External ID', 'text', { half: true, maxLength: 40 }),
  F('billingAptUnit', 'Apt / Unit', 'text', { half: true, maxLength: 20 }),
  F('billingSupervisor', 'Billing Supervisor', 'text', { half: true, maxLength: 80 }),
  F('billingClinicalSupervisor', 'Clinical Supervisor', 'text', { half: true, maxLength: 80 })
])

export const EMPTY_PRACTICE = Object.freeze({

  practiceName: '',
  practiceNPI: '',
  practiceEIN: '',
  taxId: '',
  taxonomy: '',
  type: 'Group',
  industry: 'Healthcare',
  status: 'Active',
  timeZone: 'America/New_York',
  referralCode: '',

  email: '',
  billingEmailAddress: '',
  website: '',
  practiceLogo: '',
  phoneNumber: '',
  alternatePhoneNumber: '',
  fax: '',
  orgBusiness: '',

  address: '',
  city: '',
  state: '',
  zipCode: '',
  country: 'United States',
  defaultPos: '11',
  serviceLocation: '',

  formIds: '',

  validPractice: true,
  inactive: false,

  sandDataUserName: '',
  sandDataUserPassword: '',
  sandDataEntityId: '',
  hhaxChangeId: '',
  hhaxChangeSecret: '',
  optumClientId: '',
  optumClientSecret: '',
  accountKeys: '',
  cleaningHouseKeys: '',
  cleaningHouseKey: '',
  accountKey: '',

  billingFirstName: '',
  billingMiddleName: '',
  billingLastName: '',
  billingEmail: '',
  billingPhone: '',
  billingNPI: '',
  billingLicenseNumber: '',
  billingPositionTitle: '',
  billingType: '',
  billingGender: '',
  billingHireDate: '',
  billingTypeOfLicense: '',
  billingDeAno: '',
  billingStateRegistrationId: '',
  billingTaxonomy: '',
  billingClinical: '',
  billingCaregiverType: '',
  billingProviderStatus: '',
  billingExternalID: '',
  billingAptUnit: '',
  billingSupervisor: '',
  billingClinicalSupervisor: ''
})

export const STATUS_LABELS = Object.freeze({
  active: 'Active',
  inactive: 'Inactive',
  setup: 'Setup'
})

export const FIELD_BY_NAME = Object.freeze(
  [
    ...FORM_GROUPS.flatMap(group => group.fields),
    ...BILLING_PROVIDER_FIELDS
  ].reduce((map, field) => {
    map[field.name] = field
    return map
  }, {})
)
