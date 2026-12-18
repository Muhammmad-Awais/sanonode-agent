const options = (...values) => values.map(value => ({ value, label: value }))
const decimalShape = /^\d*(\.\d*)?$/
const integerShape = /^\d*$/
const digitsShape = /^\d*$/   /* digits only — no signs, no separators */
const F = (name, label, type, extra = {}) => ({ name, label, type, half: true, ...extra })

export const INSURANCE_TYPES = options('Primary', 'Secondary', 'Other')

export const PATIENT_INSURANCE_ENDPOINTS = Object.freeze({
  plans: '/Insurance/GetInsuranceList',
  byPatientAndType: '/PatientInsurance/getPatientInsuranceByid',
  add: '/PatientInsurance/AddPatientInsurance'
})

/* Round 34 (task 5) — authorizations save through their own endpoint now. The
   insurance POST no longer carries `patientAuthorization`. */
export const PATIENT_AUTHORIZATION_ENDPOINTS = Object.freeze({
  addUpdate: '/PatientInsurance/AddUpdatePatientAuthorization',
  byId: '/PatientInsurance/GetPatientAuthorizationById',
  list: '/PatientInsurance/GetPatientAuthorizationListByPatientInsuranceId',
  remove: '/PatientInsurance/DeletePatientAuthorizationById'
})

/* Round 34 (task 6) — eligibility has NO endpoints here on purpose. The accordion
   is UI only in this stage; the two endpoints we are proposing
   (GetPatientEligibility, CheckPatientEligibilityById) are written down in
   ELIGIBILITY-API-CONTRACT.md and get added back here when the backend lands. */

/* AddUpdatePatientAuthorization expects these keys. `status` / `inactive` are the
   server's own flags; `authorization_type` keeps its snake_case spelling because
   that is what the request example uses. */
export const AUTHORIZATION_WRITE_KEYS = Object.freeze([
  'id', 'patientInsuranceId', 'authorizationNumber', 'noOfAuthorizations',
  'startDate', 'endDate', 'totalVisits', 'remainingVisits',
  'authorization_type', 'status', 'inactive', 'code', 'practiceId'
])
/* ── Coverage extras (Card Images, Special Profiles & COB accordion) ──────────
   Ye fields patient insurance ke `AddPatientInsuranceRequestDto` mein nahi hain —
   swagger mein inka ghar `POST /PatientInsurance/save` ka `changes` object hai
   (schema khali hai, is liye keys yahan UI ke naam se define ki hain). Jo keys
   server accept karega wohi save hongi; baqi par saaf error aayega. */
export const INSURANCE_EXTRA_FIELDS = Object.freeze([
  {
    name: 'coverageProfile',
    label: 'Coverage Profile',
    type: 'select',
    options: options(
      { value: 'commercial', label: 'Commercial / Standard' },
      { value: 'workers_comp', label: "Workers' Compensation" },
      { value: 'auto_accident', label: 'Auto Accident' },
      { value: 'self_pay', label: 'Self-Pay' }
    )
  },
  {
    name: 'cob',
    label: 'Coordination of Benefits (COB)',
    type: 'select',
    options: options(
      { value: 'primary', label: 'Primary' },
      { value: 'secondary', label: 'Secondary' },
      { value: 'tertiary', label: 'Tertiary' }
    )
  },
  { name: 'medicaidId', label: 'Medicaid ID / Managed Care Plan', type: 'text', maxLength: 64, placeholder: 'Medicaid ID or MCO Plan' },
  { name: 'workersCompClaimNumber', label: "Workers' Comp / Auto Claim #", type: 'text', maxLength: 64, placeholder: 'Claim number & injury/accident date' },
  { name: 'mspCompleted', label: 'Medicare Secondary Payer (MSP) Questionnaire Completed', type: 'checkbox' }
])

/* Sirf ye keys `/PatientInsurance/save` ke `changes` mein jati hain. */
export const COVERAGE_CHANGE_KEYS = Object.freeze(INSURANCE_EXTRA_FIELDS.map(field => field.name))

export const RELATIONSHIPS = options('Self', 'Spouse', 'Child', 'Parent', 'Other')

/* ── Search-mode chips (round 38) ──────────────────────────────────────────────
   Har autocomplete field ke top par wohi mode chips jo Patient search bar par hain
   (All + field ke apne keys). Ye sirf filter ka mode hai — value/payload par koi
   asar nahi. Chips wohi keys dikhati hain jo API row deti hai (jhoota field nahi). */
export const INSURANCE_SEARCH_MODES = Object.freeze({
  insuranceId: Object.freeze({ all: 'All', name: 'Name', payerId: 'Payer ID' }),
  planName: Object.freeze({ all: 'All', name: 'Name' }),
  policyNumber: Object.freeze({ all: 'All', number: 'Number' }),
  groupNumber: Object.freeze({ all: 'All', number: 'Number' }),
  pmi: Object.freeze({ all: 'All', number: 'Number' }),
  type: Object.freeze({ all: 'All', name: 'Name' }),
  relation: Object.freeze({ all: 'All', name: 'Name' }),
  authorizationNumber: Object.freeze({ all: 'All', number: 'Number' }),
  coverageProfile: Object.freeze({ all: 'All', name: 'Name' }),
  cob: Object.freeze({ all: 'All', name: 'Name' })
})

export const INSURANCE_SECTIONS = [
  {
    key: 'coverage',
    title: 'Insurance details',
    subtitle: 'The plan and identifiers for this patient’s coverage.',
    fields: [
      F('planName', 'Plan Name', 'text', { required: true, maxLength: 200, placeholder: 'Plan name' }),
      F('insuranceId', 'Payer', 'plan', { required: true }),
      F('type', 'Coverage Type', 'react-select', { required: true, options: INSURANCE_TYPES }),
      F('policyNumber', 'Policy Number', 'text', {
        required: true, maxLength: 200
      }),
      F('groupNumber', 'Group Number', 'text', { maxLength: 200 }),
      F('relation', 'Patient Relationship', 'react-select', { options: RELATIONSHIPS }),
      F('deductible', 'Deductible', 'number', { min: 0, step: '0.01', shape: decimalShape, blockedHint: 'Enter a non-negative amount.' })
    ]
  },
  {
    key: 'coverage-dates',
    title: 'Coverage dates & costs',
    subtitle: 'When coverage applies and the patient’s cost amounts.',
    fields: [
      F('pmi', 'PMI', 'text', { maxLength: 200 }),
      F('startDate', 'Start Date', 'date', { required: true }),
      F('endDate', 'End Date', 'date'),
      F('copay', 'Copay', 'number', { min: 0, step: '0.01', shape: decimalShape, blockedHint: 'Enter a non-negative amount.'}),
    ]
  },
  /* `insurance-status` section ab InsuranceForm render nahi karta: coverage hamesha
     active hoti hai, is liye "Active Insurance" control ki zaroorat nahi. Section
     yahan maujood hai taake `inactive` field ki definition (aur payload key) bani
     rahe — bas UI se hata di gayi hai. */
  {
    key: 'insurance-status',
    title: 'Insurance status',
    subtitle: 'Coverage is saved as active; the record has no inactive switch on this screen.',
    fields: [F('inactive', 'Active Insurance', 'checkbox', { inverted: true, help: 'Uncheck to mark this insurance inactive.' })]
  }
]

export const INSURANCE_FIELDS = INSURANCE_SECTIONS.flatMap(section => section.fields)
export const INSURANCE_FIELD_BY_NAME = Object.fromEntries(INSURANCE_FIELDS.map(field => [field.name, field]))

/* Authorization Type ki common values. Server `authorization_type` string leta hai.
   Pehle yeh free text tha; ab select hai (shared Field ka `select` type, jo baqi
   insurance selects bhi use karte hain). Purani record ki koi custom value list
   mein na ho to InsuranceForm use display ke liye options mein add kar deta hai,
   is liye woh value kabhi gum nahi hoti. */
export const AUTHORIZATION_TYPES = Object.freeze([
  { value: 'Initial', label: 'Initial' },
  { value: 'Follow-up', label: 'Follow-up' },
  { value: 'Referral', label: 'Referral' },
  { value: 'Procedure', label: 'Procedure' },
  { value: 'DME', label: 'DME' },
  { value: 'Imaging', label: 'Imaging' },
  { value: 'Therapy', label: 'Therapy' }
])

export const AUTH_FIELDS = [
  F('authorizationNumber', 'Authorization Number', 'text', { required: true, maxLength: 200 }),
  F('authorizationType', 'Authorization Type', 'select', {
    options: AUTHORIZATION_TYPES,
    placeholder: 'Select a type',
    isSearchable: true
  }),
  F('startDate', 'Authorization Start Date', 'date', { required: true }),
  F('endDate', 'Authorization End Date', 'date', { required: true }),
  F('totalVisits', 'Total Visits', 'number', { min: 0, step: '1', shape: integerShape, blockedHint: 'Enter a whole number of 0 or more.' }),
  F('remainingVisits', 'Remaining Visits', 'number', { min: 0, step: '1', shape: integerShape, blockedHint: 'Enter a whole number of 0 or more.' }),
  F('code', 'Code', 'number', { min: 0, step: '1', shape: integerShape, blockedHint: 'Enter a whole number of 0 or more.' })
]

export const AUTH_EXTENSION_FIELDS = Object.freeze([
  'totalVisits', 'remainingVisits', 'authorization_status'
])

/* Round 34 (fix) — AddUpdatePatientAuthorization's own record shape, exactly as
   the API documents it. The body is built by spreading this list, so a field the
   server expects can never be silently missing from the POST again:
   `createdDate` / `updatedDate` / `createdBy` / `updatedBy` were absent before,
   which is the usual reason a strict endpoint rejects the whole request. */
export const AUTH_PAYLOAD_FIELDS = Object.freeze([
  'id', 'patientInsuranceId', 'authorizationNumber', 'noOfAuthorizations',
  'startDate', 'endDate', 'createdDate', 'updatedDate', 'createdBy',
  'totalVisits', 'remainingVisits', 'authorization_type', 'updatedBy',
  'status', 'inactive', 'code', 'practiceId'
])

/* Keys that are dates and must be sent as ISO timestamps, not `YYYY-MM-DD`. */
export const AUTH_DATE_FIELDS = Object.freeze([
  'startDate', 'endDate', 'createdDate', 'updatedDate'
])

export const INSURANCE_WRITE_FIELDS = [
  'insuranceId', 'planName', 'groupNumber', 'policyNumber', 'type', 'copay', 'deductible',
  'subsRelation', 'subsFirtName', 'subsLastName', 'guarranterName', 'guarantorAddress',
  'guarantorCity', 'guarantorState', 'guarantorZip', 'inactive', 'startDate', 'endDate',
  'source', 'pmi', 'relation', 'memberId'
]

/* Round 34: `authorization_type` is the server's own spelling (see
   AddUpdatePatientAuthorization). It has to survive the read, or every save posts
   an empty type back over the stored one. */
export const AUTH_WRITE_FIELDS = [
  'id', 'patientInsuranceId', 'authorizationNumber', 'noOfAuthorizations',
  'startDate', 'endDate', 'status', 'inactive', 'code', 'authorization_type',
  'practiceId', ...AUTH_EXTENSION_FIELDS
]

export function emptyInsurance() {
  return {
    id: 0,
    insuranceId: '',
    planName: '',
    groupNumber: '',
    policyNumber: '',
    type: 'Primary',
    copay: '',
    deductible: '',
    subsRelation: '',
    subsFirtName: '',
    subsLastName: '',
    guarranterName: '',
    guarantorAddress: '',
    guarantorCity: '',
    guarantorState: '',
    guarantorZip: '',
    inactive: false,
    startDate: '',
    endDate: '',
    source: '',
    pmi: '',
    relation: '',
    memberId: '',
    patientAuthorization: []
  }
}

export function emptyAuthorization(key) {
  return {
    _key: String(key),
    id: 0,
    patientInsuranceId: 0,
    authorizationNumber: '',
    noOfAuthorizations: '',
    startDate: '',
    endDate: '',
    status: true,
    inactive: false,
    code: '',
    totalVisits: '',
    remainingVisits: '',
    authorizationType: '',
    authorization_status: ''
  }
}

/* ── authorizations for one insurance ──────────────────────────────────────
 *  The list endpoint is the source of ids: send the insurance record's own id and
 *  the server returns every authorization that belongs to it. Nothing is guessed
 *  and nothing is remembered between sessions. */
export function normalizeAuthorizationList(payload) {
  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value) || !value || typeof value !== 'object') break
    if (Array.isArray(value.data)) { value = value.data; break }
    if (Array.isArray(value.result)) { value = value.result; break }
    if (Array.isArray(value.patientAuthorization)) { value = value.patientAuthorization; break }
    break
  }
  if (!Array.isArray(value)) return []
  return value
    .filter(row => row && typeof row === 'object' && !Array.isArray(row))
    .map(row => ({ ...row, id: Number(row.id) || 0 }))
    .filter(row => row.id > 0)
}

/* The probe / seed / remembered-id machinery is gone for good: the list endpoint
   above supplies the ids, so nothing has to be guessed or stored. */
export const __authorizationIdsComeFromTheListEndpoint = true
