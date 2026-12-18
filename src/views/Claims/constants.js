/**
 * Claims — endpoints, options and field specs.
 * ----------------------------------------------------------------------------
 * The paths and payload shapes are the ones the Claims module in the other
 * SanoNode front end already uses, so the backend contract is unchanged.
 */

export const ENDPOINTS = Object.freeze({
  search: '/Claims/SearchClaims', // POST SearchClaimsRequest { name, payerName, claimId, patientId, providerId, assignedToUserId, pageSize, pageNumber, fromDate, toDate, status, scrubStatus, agingBucket, sortBy, sortDir }
  byId: '/Claims/GetClaimsById', // POST { id }
  save: '/claims/AddClaims', // POST claim payload (id 0 = new); ?readyTosubmit=true marks it for submission
  delete: '/Claims/DeleteClaimById', // POST { id }
  scrub: '/Claims/scrubClaim', // POST Claims — server-side payer rules (layer 3)
  lock: '/Claims/lock', // POST { id, locked }
  hold: '/Claims/hold', // POST { id, onHold, reason }
  assign: '/Claims/assign', // POST { id, assignedToUserId }
  clone: '/Claims/clone', // POST { id }
  void: '/Claims/void', // POST { id }
  activity: '/Claims', // GET /Claims/{id}/activity
  logs: '/Claims/GetClaimLogs', // POST { claimId, pageNumber, pageSize } → { data[], totalRecords, pageNumber, pageSize, totalPages }
  addNote: '/Claims/addClaimNote', // POST { claimId, note, type }
  /* Combined Condition · Additional Info · Payment record — requires a saved claim id */
  additionalGet: '/Claims/GetClaimAdditionalInfo', // POST { id: claimId } → ClaimAdditionalInfo (combined)
  additionalSave: '/Claims/AddClaimAdditionalInfo', // POST combined ClaimAdditionalInfo
  billingRules: '/BillingRules/GetBillingRules', // POST { insuranceId, cptCode }
  claimNotes: '/Claims/getclaimNotesById', // GET ?claimid=
  batchesByClaim: '/Batches/getBatchesByclaimId', // GET ?claimId=
  eligibilitySend: '/Eligibility/sendRequest', // POST RequestEligDto
  eligibilityByPatient: '/Eligibility/GetEligibilitybyId', // POST { pId }
  eligibilityBenefits: '/Eligibility/getEligibilityAndBenefitsById', // POST { patientEligibilityId }
  facilities: '/Facilities/getFacilities', // POST { pageNumber, pageSize, name, npi }
  diagnoses: '/Diagnosis/getDiagnosis', // GET
  procedures: '/Procedures/GetProceduresList', // POST { pageNumber, pageSize, code, description }
  billingProviders: '/Providers/getBillingProviderList', // POST { name } — Billing Provider dropdown / typeahead
  referringProviders: '/Providers/getReferringProviderList', // POST { name } — Referring Provider dropdown / typeahead ('' = whole list)
  insuranceList: '/Insurance/GetInsuranceList', // GET
  patientSearch: '/Patient/GetPatientList', // GET ?firstName=  (same call Messages uses)
  patientInsurance: '/PatientInsurance/getPatientInsuranceByid', // POST { patientid, type: 'Primary' | 'Secondary' | 'Other' }
  generateBatch: '/Batches/generateBatchFromPatientIds', // POST [claimId, …]
  uploadBatch: '/Batches/uploadBatcFile', // POST ?batchURL=
  downloadBatch: '/PatientDocument/DownloadAWSFilepatient' // GET ?path=
})

export const CLAIM_STATUSES = Object.freeze([
  'Pending',
  'Submitted',
  'Accepted',
  'Rejected',
  'Denied',
  'Partially Paid',
  'Paid'
])

export const STATUS_OPTIONS = Object.freeze(CLAIM_STATUSES.map(status => ({ value: status, label: status })))

/** Numeric status codes some rows still carry. */
export const STATUS_BY_CODE = Object.freeze({
  0: 'Pending',
  1: 'Submitted',
  2: 'Accepted',
  3: 'Rejected',
  4: 'Denied',
  5: 'Partially Paid',
  6: 'Paid'
})

export const STATUS_TONE = Object.freeze({
  Pending: 'warn',
  Submitted: 'info',
  Accepted: 'ok',
  Rejected: 'danger',
  Denied: 'danger',
  'Partially Paid': 'muted',
  Paid: 'ok'
})

/** Resubmission codes a payer accepts on a professional claim. */
export const RESUBMISSION_OPTIONS = Object.freeze([
  { value: '7', label: '7 — Replacement of prior claim' },
  { value: '8', label: '8 — Void / cancel of prior claim' }
])

/** Aging buckets for the register filter (days since date of service). */
export const AGING_OPTIONS = Object.freeze([
  { value: '0-30', label: '0 – 30 days' },
  { value: '31-60', label: '31 – 60 days' },
  { value: '61-90', label: '61 – 90 days' },
  { value: '91+', label: '91+ days' }
])

/** Values the API's `scrubStatus` filter understands. */
export const SCRUB_STATUS_OPTIONS = Object.freeze([
  { value: 'Clean', label: 'Clean' },
  { value: 'Warnings', label: 'Warnings' },
  { value: 'Errors', label: 'Errors' },
  { value: 'NotScrubbed', label: 'Not scrubbed' }
])

export const QUALIFIER_OPTIONS = Object.freeze([
  { value: '431', label: '431 — Onset of current symptoms/illness' },
  { value: '484', label: '484 — Last menstrual period' }
])
export const OTHER_DATE_QUALIFIER_OPTIONS = Object.freeze([
  { value: '454', label: '454 — Initial treatment' },
  { value: '304', label: '304 — Latest visit / consultation' },
  { value: '453', label: '453 — Acute manifestation of chronic condition' },
  { value: '439', label: '439 — Accident' },
  { value: '455', label: '455 — Last X-ray' },
  { value: '471', label: '471 — Prescription' },
  { value: '090', label: '090 — Report start (assumed care)' },
  { value: '091', label: '091 — Report end (relinquished care)' },
  { value: '444', label: '444 — First visit or consultation' }
])
export const RELATIONSHIP_OPTIONS = Object.freeze([
  { value: '18', label: 'Self' },
  { value: '01', label: 'Spouse' },
  { value: '19', label: 'Child' },
  { value: 'G8', label: 'Other' }
])
export const US_STATE_OPTIONS = Object.freeze('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ').map(v => ({ value: v, label: v })))

export const DELAY_REASON_OPTIONS = Object.freeze([
  ['1', 'Proof of eligibility unknown or unavailable'], ['2', 'Litigation'], ['3', 'Authorization delays'], ['4', 'Delay in certifying provider'],
  ['5', 'Delay in supplying billing forms'], ['6', 'Delay in delivery of custom-made appliances'], ['7', 'Third party processing delay'],
  ['8', 'Delay in eligibility determination'], ['9', 'Original claim rejected / denied due to reason unrelated to billing limitation'],
  ['10', 'Administration delay in the prior approval process'], ['11', 'Other'], ['15', 'Natural disaster']
].map(([value, label]) => ({ value, label: `${value} — ${label}` })))
export const CLAIM_FREQUENCY_OPTIONS = Object.freeze([
  { value: '1', label: '1 — Original' }, { value: '7', label: '7 — Replacement' }, { value: '8', label: '8 — Void' }
])
export const ATTACHMENT_REPORT_TYPE_OPTIONS = Object.freeze([
  ['03', 'Report justifying treatment'], ['04', 'Drugs administered'], ['05', 'Treatment diagnosis'], ['06', 'Initial assessment'],
  ['07', 'Functional goals'], ['08', 'Plan of treatment'], ['09', 'Progress report'], ['10', 'Continued treatment'], ['11', 'Chemical analysis'],
  ['13', 'Certified test report'], ['15', 'Justification for admission'], ['21', 'Recovery plan'], ['A3', 'Allergies / sensitivities'],
  ['A4', 'Autopsy report'], ['AM', 'Ambulance certification'], ['AS', 'Admission summary'], ['B2', 'Prescription'], ['B3', 'Physician order'],
  ['B4', 'Referral form'], ['BR', 'Benchmark testing results'], ['BS', 'Baseline'], ['BT', 'Blanket test results'], ['CB', 'Chiropractic justification'],
  ['CK', 'Consent form(s)'], ['CT', 'Certification'], ['D2', 'Drug profile document'], ['DA', 'Dental models'], ['DB', 'Durable medical equipment prescription'],
  ['DG', 'Diagnostic report'], ['DJ', 'Discharge monitoring report'], ['DS', 'Discharge summary'], ['EB', 'Explanation of benefits'], ['HC', 'Health certificate'],
  ['HR', 'Health clinic records'], ['I5', 'Immunization record'], ['IR', 'State school immunization records'], ['LA', 'Laboratory results'],
  ['M1', 'Medical record attachment'], ['MT', 'Models'], ['NN', 'Nursing notes'], ['OB', 'Operative note'], ['OC', 'Oxygen content averaging report'],
  ['OD', 'Orders and treatments document'], ['OE', 'Objective physical examination'], ['OX', 'Oxygen therapy certification'], ['OZ', 'Support data for claim'],
  ['P4', 'Pathology report'], ['P5', 'Patient medical history document'], ['PE', 'Parenteral or enteral certification'], ['PN', 'Physical therapy notes'],
  ['PO', 'Prosthetics or orthotic certification'], ['PQ', 'Paramedical results'], ['PY', 'Physician report'], ['PZ', 'Physical therapy certification'],
  ['RB', 'Radiology films'], ['RR', 'Radiology reports'], ['RT', 'Report of tests and analysis report'], ['RX', 'Renewable oxygen content averaging report'],
  ['SG', 'Symptoms document'], ['V5', 'Death notification'], ['XP', 'Photographs']
].map(([value, label]) => ({ value, label: `${value} — ${label}` })))
export const ATTACHMENT_TRANSMISSION_OPTIONS = Object.freeze([
  { value: 'AA', label: 'AA — Available on request at provider site' }, { value: 'BM', label: 'BM — By mail' }, { value: 'EL', label: 'EL — Electronically only' },
  { value: 'EM', label: 'EM — E-mail' }, { value: 'FT', label: 'FT — File transfer' }, { value: 'FX', label: 'FX — By fax' }
])
export const PAYER_TYPE_PAYMENT_OPTIONS = Object.freeze(['Primary', 'Secondary', 'Tertiary', 'Patient'].map(v => ({ value: v, label: v })))
export const PAYMENT_METHOD_OPTIONS = Object.freeze(['ERA', 'EFT', 'Check', 'Card', 'Cash'].map(v => ({ value: v, label: v })))
export const ADJUSTMENT_GROUP_OPTIONS = Object.freeze([
  { value: 'CO', label: 'CO — Contractual obligation' }, { value: 'PR', label: 'PR — Patient responsibility' },
  { value: 'OA', label: 'OA — Other adjustment' }, { value: 'PI', label: 'PI — Payer initiated' }
])

export const PAGE_SIZE_OPTIONS = Object.freeze([10, 25, 50, 100].map(size => ({ value: String(size), label: String(size) })))

/** Diagnosis pointers — stored as '1'..'12' (= A..L). */
export const POINTER_OPTIONS = Object.freeze(Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })))
export const DX_KEYS = Object.freeze(Array.from({ length: 12 }, (_, i) => `diagnosiscode${i + 1}`))

/* CMS Place-of-Service codes (professional claims). */
export const PLACE_OF_SERVICE_OPTIONS = Object.freeze([
  { value: '01', label: '01 — Pharmacy' },
  { value: '02', label: '02 — Telehealth Provided Other Than Patient’s Home' },
  { value: '03', label: '03 — School' },
  { value: '04', label: '04 — Homeless Shelter' },
  { value: '05', label: '05 — Indian Health Service Free-standing Facility' },
  { value: '06', label: '06 — Indian Health Service Provider-based Facility' },
  { value: '07', label: '07 — Tribal 638 Free-standing Facility' },
  { value: '08', label: '08 — Tribal 638 Provider-based Facility' },
  { value: '09', label: '09 — Prison/Correctional Facility' },
  { value: '10', label: '10 — Telehealth Provided in Patient’s Home' },
  { value: '11', label: '11 — Office' },
  { value: '12', label: '12 — Home' },
  { value: '13', label: '13 — Assisted Living Facility' },
  { value: '14', label: '14 — Group Home' },
  { value: '15', label: '15 — Mobile Unit' },
  { value: '16', label: '16 — Temporary Lodging' },
  { value: '17', label: '17 — Walk-in Retail Health Clinic' },
  { value: '18', label: '18 — Place of Employment/Worksite' },
  { value: '19', label: '19 — Off Campus-Outpatient Hospital' },
  { value: '20', label: '20 — Urgent Care Facility' },
  { value: '21', label: '21 — Inpatient Hospital' },
  { value: '22', label: '22 — On Campus-Outpatient Hospital' },
  { value: '23', label: '23 — Emergency Room - Hospital' },
  { value: '24', label: '24 — Ambulatory Surgical Center' },
  { value: '25', label: '25 — Birthing Center' },
  { value: '26', label: '26 — Military Treatment Facility' },
  { value: '31', label: '31 — Skilled Nursing Facility' },
  { value: '32', label: '32 — Nursing Facility' },
  { value: '33', label: '33 — Custodial Care Facility' },
  { value: '34', label: '34 — Hospice' },
  { value: '41', label: '41 — Ambulance – Land' },
  { value: '42', label: '42 — Ambulance – Air or Water' },
  { value: '49', label: '49 — Independent Clinic' },
  { value: '50', label: '50 — Federally Qualified Health Center' },
  { value: '51', label: '51 — Inpatient Psychiatric Facility' },
  { value: '52', label: '52 — Psychiatric Facility Partial Hospitalization' },
  { value: '53', label: '53 — Community Mental Health Center' },
  { value: '54', label: '54 — Intermediate Care Facility/Individuals w/Intellectual Disability' },
  { value: '55', label: '55 — Residential Substance Abuse Treatment Facility' },
  { value: '56', label: '56 — Psychiatric Residential Treatment Center' },
  { value: '57', label: '57 — Non-residential Substance Abuse Treatment Facility' },
  { value: '60', label: '60 — Mass Immunization Center' },
  { value: '61', label: '61 — Comprehensive Inpatient Rehabilitation Facility' },
  { value: '62', label: '62 — Comprehensive Outpatient Rehabilitation Facility' },
  { value: '65', label: '65 — End-Stage Renal Disease Treatment Facility' },
  { value: '71', label: '71 — Public Health Clinic' },
  { value: '72', label: '72 — Rural Health Clinic' },
  { value: '81', label: '81 — Independent Laboratory' },
  { value: '99', label: '99 — Other Place of Service' }
])

/**
 * Form sections. Field specs are the shared `Field` descriptor shape; the
 * ones that need live options (providers, facilities, diagnoses) are filled
 * in by the form at render time via `optionsKey`.
 */
export const CLAIM_SECTIONS = Object.freeze([
  {
    key: 'patient',
    title: 'Patient',
    fields: [
      { name: 'appointmentdate', label: 'Appointment Date', type: 'date', maxDate: 'today' },
      { name: 'formWithoutClaims', label: 'Form Without Claims', type: 'text', maxLength: 100 },
      { name: 'claimDisposition', label: 'Claim Disposition', type: 'text', maxLength: 100 },
      { name: 'claimOutcome', label: 'Claim Outcome', type: 'text', maxLength: 100 },
      { name: 'currency', label: 'Currency', type: 'text', maxLength: 10 },
      { name: 'claimStatus', label: 'Claim Status', type: 'select', options: STATUS_OPTIONS, isClearable: false, isSearchable: false },
      { name: 'donotsend', label: 'Do not send claim', type: 'checkbox', checkLabel: 'Do not send claim' }
    ]
  },
  {
    key: 'visit',
    title: 'Visit & Provider Information',
    fields: [
      { name: 'providerId', label: 'Billing Provider', type: 'provider', required: true },
      { name: 'dateofservice', label: 'Date of Service', type: 'date', required: true, maxDate: 'today' },
      { name: 'startTime', label: 'Start Time', type: 'time' },
      { name: 'endTime', label: 'End Time', type: 'time' },
      { name: 'useDateRange', label: 'Use date range', type: 'checkbox', checkLabel: 'Use date range' },
      { name: 'endofservice', label: 'End of Service', type: 'date', showWhen: { field: 'useDateRange', equals: true } },
      { name: 'referringproviderId', label: 'Referring Provider', type: 'provider' },
      { name: 'renderingproviderId', label: 'Rendering Provider', type: 'provider' },
      { name: 'supervisingprovider', label: 'Supervising Provider', type: 'provider' },
      { name: 'locationId', label: 'Service Location', type: 'select', optionsKey: 'facilities', required: true },
      { name: 'placeofservice', label: 'Place of Service', type: 'select', options: PLACE_OF_SERVICE_OPTIONS, required: true }
    ]
  },
  {
    key: 'payment',
    title: 'Payment',
    fields: [
      { name: 'copay_due', label: 'Copay Due', type: 'number', min: 0, step: '0.01' },
      { name: 'totalCharges', label: 'Total Charges', type: 'number', min: 0, step: '0.01' }
    ]
  },
  {
    key: 'diagnosis',
    title: 'Diagnosis',
    fields: [
      /* API columns diagnosiscode1..12 = A..L (numbering starts at 1) */
      { name: 'diagnosiscode1', label: 'Diagnosis A', type: 'select', optionsKey: 'diagnoses', required: true },
      { name: 'diagnosiscode2', label: 'Diagnosis B', type: 'select', optionsKey: 'diagnoses' },
      { name: 'diagnosiscode3', label: 'Diagnosis C', type: 'select', optionsKey: 'diagnoses' },
      { name: 'diagnosiscode4', label: 'Diagnosis D', type: 'select', optionsKey: 'diagnoses' },
      { name: 'diagnosiscode5', label: 'Diagnosis E', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode6', label: 'Diagnosis F', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode7', label: 'Diagnosis G', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode8', label: 'Diagnosis H', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode9', label: 'Diagnosis I', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode10', label: 'Diagnosis J', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode11', label: 'Diagnosis K', type: 'select', optionsKey: 'diagnoses', extra: true },
      { name: 'diagnosiscode12', label: 'Diagnosis L', type: 'select', optionsKey: 'diagnoses', extra: true }
    ]
  },
  /* ── v2 sections (all map to columns of the `claims` schema) ── */
  {
    key: 'insurance',
    title: 'Insurance',
    fields: [
      { name: 'insuranceId', label: 'Primary Payer', type: 'select', optionsKey: 'payers', required: true, placeholder: 'Select payer…' },
      { name: 'policyNumber', label: 'Member / Policy ID', type: 'text', maxLength: 40, required: true },
      { name: 'groupNumber', label: 'Group Number', type: 'text', maxLength: 30 },
      { name: 'relationshipToInsured', label: 'Patient relationship to insured', type: 'select', options: RELATIONSHIP_OPTIONS, isClearable: true, isSearchable: false, placeholder: 'Self' },
      { name: 'insuredFirstName', label: 'Insured First Name', type: 'text', maxLength: 50, showWhen: { field: 'insuredIsOther', equals: true } },
      { name: 'insuredLastName', label: 'Insured Last Name', type: 'text', maxLength: 50, showWhen: { field: 'insuredIsOther', equals: true } },
      { name: 'insuredDob', label: 'Insured DOB', type: 'date', maxDate: 'today', showWhen: { field: 'insuredIsOther', equals: true } },
      { name: 'insuredSex', label: 'Insured Sex', type: 'select', options: [{ value: 'M', label: 'Male' }, { value: 'F', label: 'Female' }, { value: 'U', label: 'Unknown' }], isClearable: true, isSearchable: false, showWhen: { field: 'insuredIsOther', equals: true } },
      { name: 'acceptassignment', label: 'Accept assignment', type: 'checkbox', checkLabel: 'Accept assignment' },
      { name: 'releaseOfInformation', label: 'Release of information', type: 'select', options: [{ value: 'Y', label: 'Y — Yes' }, { value: 'I', label: 'I — Informed consent' }], isClearable: true, isSearchable: false, placeholder: 'Y' },
      { name: 'payerType', label: 'Payer Type', type: 'select', options: [{ value: 'CI', label: 'CI — Commercial' }, { value: 'MB', label: 'MB — Medicare Part B' }, { value: 'MC', label: 'MC — Medicaid' }, { value: 'BL', label: 'BL — Blue Cross/Shield' }, { value: 'HM', label: 'HM — HMO' }, { value: 'MP', label: 'MP — Medicare Primary' }, { value: 'ZZ', label: 'ZZ — Other' }], isClearable: true, isSearchable: false }
    ]
  },
  {
    key: 'conditions',
    title: 'Condition & Dates',
    fields: [
      { name: 'conditionEmployment', label: 'Employment', type: 'checkbox', checkLabel: 'Related to employment' },
      { name: 'conditionAutoAccident', label: 'Auto accident', type: 'checkbox', checkLabel: 'Auto accident' },
      { name: 'autoAccidentState', label: 'Accident State', type: 'select', options: US_STATE_OPTIONS, isClearable: true, showWhen: { field: 'conditionAutoAccident', equals: true } },
      { name: 'conditionOther', label: 'Other accident', type: 'checkbox', checkLabel: 'Other accident' },
      { name: 'accidentDate', label: 'Accident Date', type: 'date', maxDate: 'today' },
      { name: 'currentIllnessDate', label: 'Date of current illness / injury / LMP', type: 'date', maxDate: 'today' },
      { name: 'currentIllnessQualifier', label: 'Qualifier', type: 'select', options: QUALIFIER_OPTIONS, isClearable: true, isSearchable: false },
      { name: 'otherDate', label: 'Other Date', type: 'date' },
      { name: 'otherDateQualifier', label: 'Other Date Qualifier', type: 'select', options: OTHER_DATE_QUALIFIER_OPTIONS, isClearable: true },
      { name: 'fromdate', label: 'Unable to work from', type: 'date' },
      { name: 'todate', label: 'Unable to work to', type: 'date' },
      { name: 'hospitalizedFrom', label: 'Hospitalized from', type: 'date' },
      { name: 'throughdate', label: 'Hospitalized to', type: 'date' },
      { name: 'initialTreatmentDate', label: 'Initial Treatment Date', type: 'date', maxDate: 'today' },
      { name: 'lastSeenDate', label: 'Last Seen Date', type: 'date', maxDate: 'today' },
      { name: 'disabilityFrom', label: 'Disability from', type: 'date' },
      { name: 'disabilityTo', label: 'Disability to', type: 'date' },
      { name: 'hours', label: 'Hours', type: 'number', min: 0, step: '0.25' },
      { name: 'pregnancyIndicator', label: 'Pregnancy', type: 'checkbox', checkLabel: 'Pregnancy indicator' },
      { name: 'delayReasonCode', label: 'Delay Reason Code', type: 'select', options: DELAY_REASON_OPTIONS, isClearable: true }
    ]
  },
  {
    key: 'additional',
    title: 'Additional Claim Info',
    fields: [
      { name: 'prior_auth', label: 'Prior Authorization #', type: 'text', maxLength: 30 },
      { name: 'referringphysician', label: 'Referring Physician (name)', type: 'text', maxLength: 100 },
      { name: 'casee', label: 'Case / Claim Reference', type: 'text', maxLength: 50 },
      { name: 'submit_rea', label: 'Resubmission Code', type: 'select', options: RESUBMISSION_OPTIONS, isClearable: true, isSearchable: false, placeholder: 'None' },
      { name: 'claim_code', label: 'Original Ref # / ICN', type: 'text', maxLength: 50 },
      { name: 'referringQualifier', label: 'Referring Qualifier', type: 'select', options: [{ value: 'DN', label: 'DN — Referring provider' }, { value: 'DK', label: 'DK — Ordering provider' }, { value: 'DQ', label: 'DQ — Supervising provider' }], isClearable: true, isSearchable: false },
      { name: 'patientAccountNumber', label: 'Patient Account #', type: 'text', maxLength: 30 },
      { name: 'cliaNumber', label: 'CLIA Number', type: 'text', maxLength: 15 },
      { name: 'outsideLab', label: 'Outside lab', type: 'checkbox', checkLabel: 'Outside lab' },
      { name: 'outsideLabCharges', label: 'Outside Lab Charges', type: 'number', min: 0, step: '0.01', showWhen: { field: 'outsideLab', equals: true } },
      { name: 'referralNumber', label: 'Referral Number', type: 'text', maxLength: 30 },
      { name: 'claimFrequencyCode', label: 'Claim Frequency Code', type: 'select', options: CLAIM_FREQUENCY_OPTIONS, isClearable: true, isSearchable: false, placeholder: '1 — Original' },
      { name: 'patientSignatureOnFile', label: 'Patient signature', type: 'checkbox', checkLabel: 'Patient signature on file' },
      { name: 'insuredSignatureOnFile', label: 'Insured signature', type: 'checkbox', checkLabel: 'Insured signature on file' },
      { name: 'mammographyCertNumber', label: 'Mammography Cert #', type: 'text', maxLength: 20 },
      { name: 'serviceAuthorizationException', label: 'Service Auth. Exception', type: 'text', maxLength: 1 },
      { name: 'attachmentControlNumber', label: 'Attachment Control #', type: 'text', maxLength: 50 },
      { name: 'attachmentReportType', label: 'Attachment Report Type', type: 'select', options: ATTACHMENT_REPORT_TYPE_OPTIONS, isClearable: true },
      { name: 'attachmentTransmission', label: 'Attachment Transmission', type: 'select', options: ATTACHMENT_TRANSMISSION_OPTIONS, isClearable: true, isSearchable: false },
      { name: 'claimNote', label: 'Claim Note (internal)', type: 'textarea', maxLength: 500, rows: 2 },
      { name: 'e_claimnote', label: 'Additional Claim Information', type: 'textarea', maxLength: 80, rows: 2 },
      { name: 'backofficenotes', label: 'Back-office Notes', type: 'textarea', maxLength: 500, rows: 3 },
      { name: 'frontofficenotes', label: 'Front-office Notes', type: 'textarea', maxLength: 500, rows: 3 }
    ]
  }
])

export const EXPORT_COLUMNS = Object.freeze([
  ['Claim ID', row => row.id],
  ['Claim Code', row => row.claimCode],
  ['Patient ID', row => row.patientId],
  ['Patient Name', row => row.patientName],
  ['Date of Birth', row => row.dob],
  ['Insurance', row => row.insurance],
  ['Policy Number', row => row.policyNumber],
  ['Address', row => row.address],
  ['Provider ID', row => row.providerId],
  ['Provider Name', row => row.providerName],
  ['Referring Physician', row => row.referringPhysician],
  ['Agency ID', row => row.agencyId],
  ['Date of Service', row => row.dateofservice],
  ['Total Charges', row => row.totalCharges],
  ['Status', row => row.claimStatus],
  ['Active', row => (row.inactive ? 'No' : 'Yes')]
])
