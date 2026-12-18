import { CLAIM_SECTIONS, DX_KEYS, EXPORT_COLUMNS, STATUS_BY_CODE } from './constants.js'

/* ------------------------------------------------------------------------ */
/* small utilities                                                           */
/* ------------------------------------------------------------------------ */

const text = value => (value === null || value === undefined ? '' : String(value).trim())
const number = value => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Any date-ish server value → `YYYY-MM-DD` (empty when unknown). */
export function toIsoDate(raw) {
  if (!raw) return ''
  const s = String(raw).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `YYYY-MM-DD` → `DD/MM/YYYY` for the table. */
export function formatDate(raw) {
  const iso = toIsoDate(raw)
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** Server date-time → `HH:MM` (local). */
export function toTime(raw) {
  if (!raw) return ''
  const s = String(raw)
  const m = s.match(/T(\d{2}):(\d{2})/)
  if (m) return `${m[1]}:${m[2]}`
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const formatMoney = value => {
  const n = Number(value)
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : '—'
}

export function statusLabel(value) {
  if (value === null || value === undefined || value === '') return 'Pending'
  if (typeof value === 'number' || /^\d+$/.test(String(value))) return STATUS_BY_CODE[Number(value)] || 'Pending'
  return String(value)
}

/* ------------------------------------------------------------------------ */
/* list rows                                                                 */
/* ------------------------------------------------------------------------ */

export function normalizeClaimRow(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = Number(raw.id)
  if (!Number.isFinite(id)) return null
  return {
    id,
    claimCode: text(raw.claim_code ?? raw.claimCode),
    patientId: raw.patientId ?? raw.patientID ?? null,
    patientName: text(raw.patientName ?? raw.patientname),
    dob: toIsoDate(raw.dob),
    /* SearchClaims (paged) rows: payerName · dos · renderingProvider* · scrub* · ageDays · assignedTo* · isLocked · onHold */
    insurance: text(raw.payerName ?? raw.insurance),
    insuranceId: Number(raw.insuranceId ?? raw.insuranceid) || null,
    policyNumber: text(raw.policyNumber),
    address: text(raw.address),
    providerId: raw.renderingProviderId ?? raw.providerId ?? null,
    billingProviderId: Number(raw.billingProviderId ?? raw.billingPhysicianId ?? raw.providerId) || null,
    providerName: text(raw.renderingProviderName ?? raw.providerName ?? raw.providername),
    referringPhysician: text(raw.referringphysician ?? raw.referringPhysician),
    agencyId: raw.agencyId ?? null,
    dateofservice: toIsoDate(raw.dos ?? raw.dateofservice ?? raw.dateOfService),
    totalCharges: raw.TotalCharges ?? raw.totalCharges ?? '',
    amountPaid: raw.amountPaid ?? raw.AmountPaid ?? null,
    /* balance = charges − paid when the API does not send one */
    balance: raw.balance ?? (raw.totalCharges != null || raw.TotalCharges != null ? number(raw.TotalCharges ?? raw.totalCharges) - number(raw.amountPaid ?? raw.AmountPaid) : null),
    ageDays: raw.ageDays != null && raw.ageDays !== '' ? Number(raw.ageDays) : claimAgeDays(raw.dos ?? raw.dateofservice ?? raw.dateOfService),
    scrubStatus: text(raw.scrubStatus),
    scrubErrorCount: Number(raw.scrubErrorCount) || 0,
    scrubWarningCount: Number(raw.scrubWarningCount) || 0,
    assignedToUserId: raw.assignedToUserId ?? null,
    assignedToName: text(raw.assignedToName),
    batchNumber: text(raw.batchNumber ?? raw.batch_num),
    lastPayerResponse: text(raw.lastPayerResponse),
    isLocked: Boolean(raw.isLocked),
    onHold: Boolean(raw.onHold),
    statusDate: raw.statusDate ?? '',
    claimStatus: statusLabel(raw.claimStatus ?? raw.status),
    inactive: Boolean(raw.inactive ?? raw.inActive)
  }
}

/** Register-side filters the API does not know (provider, aging bucket). */
export function applyLocalFilters(rows, { providerId = '', aging = '' } = {}) {
  let out = rows
  if (text(providerId)) out = out.filter(row => String(row.providerId ?? '') === String(providerId))
  if (aging) {
    const [lo, hi] = aging === '91+' ? [91, Infinity] : aging.split('-').map(Number)
    out = out.filter(row => row.ageDays != null && row.ageDays >= lo && row.ageDays <= hi)
  }
  return out
}

export function normalizeClaimList(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : []
  return list.map(normalizeClaimRow).filter(Boolean)
}

/* ------------------------------------------------------------------------ */
/* form values                                                               */
/* ------------------------------------------------------------------------ */

let tempSeed = 0
const nextTemp = () => `p${Date.now().toString(36)}${(tempSeed += 1)}`

export function emptyProcedure(dos = '') {
  return {
    id: null,
    code: '',
    charges: '',
    units: '',
    modifier1: '',
    modifier2: '',
    modifier3: '',
    modifier4: '',
    point1: '',
    point2: '',
    point3: '',
    point4: '',
    dos1: dos,
    dos2: dos,
    inActive: false,
    tempId: nextTemp()
  }
}

export function emptyClaim() {
  return {
    id: 0,
    patientId: 0,
    providerId: '',
    dateofservice: '',
    endofservice: '',
    startTime: '',
    endTime: '',
    useDateRange: false,
    placeofservice: '',
    locationId: '',
    referringproviderId: '',
    renderingproviderId: '',
    supervisingprovider: '',
    ...Object.fromEntries(DX_KEYS.map(k => [k, ''])), // diagnosiscode1..12 = A..L
    copay_due: '',
    totalCharges: '',
    donotsend: false,
    inactive: false,
    appointmentdate: '',
    formWithoutClaims: '',
    claimDisposition: '',
    claimStatus: 'Pending',
    claimOutcome: '',
    currency: '',
    procedure: [emptyProcedure()],
    // the read-only patient card
    patient: null,

    /* ── v2 dialog fields (all exist on the `claims` schema) ── */
    insuranceId: '',          // insuranceid  — primary payer (Box 1a/11)
    insuranceName: '',        // insurance
    policyNumber: '',         // policyNumber — member / policy ID
    acceptassignment: true,   // Box 27
    prior_auth: '',           // Box 23 prior authorization #
    authorizationnumber: '',  // authorization record id (numeric on the API)
    referringphysician: '',   // Box 17 free-text name (referringproviderId is the id)
    casee: '',                // case / claim reference
    submit_rea: '',           // Box 22 resubmission code (7 / 8)
    e_claimnote: '',          // Box 19 additional claim information
    e_claimtype: 'Professional',
    claim_code: '',           // original reference # / ICN
    batch_num: '',            // read-only, set by batching
    fromdate: '',             // Box 16 unable to work from
    todate: '',               // Box 16 unable to work to
    throughdate: '',          // Box 18 hospitalisation through
    hours: '',
    backofficenotes: '',
    frontofficenotes: '',
    medical_notes: '',
    business_notes: '',
    /* payment totals on the main claim; detailed payment state lives in the combined record */
    amountPaid: 0, priInsPayment: 0, secInsPayment: 0, billAmount: 0, payment_amm: '', paymentSource: '', billDate: '',
    /* audit */
    createdBy: '', createdDate: '', updatedBy: '', updatedDate: '', statusDate: '',
    address: '',
    /* ── new `Claims` schema fields ── */
    groupNumber: '', relationshipToInsured: '18', insuredIsOther: false, insuredFirstName: '', insuredLastName: '', insuredDob: '', insuredSex: '',
    releaseOfInformation: 'Y', payerType: '', planName: '',
    conditionEmployment: false, conditionAutoAccident: false, conditionOther: false, autoAccidentState: '',
    currentIllnessDate: '', currentIllnessQualifier: '', otherDate: '', otherDateQualifier: '', hospitalizedFrom: '',
    referringQualifier: '', patientAccountNumber: '', cliaNumber: '', outsideLab: false, outsideLabCharges: '',
    /* combined Condition · Additional Info · Payment record */
    conditionId: 0, accidentDate: '', initialTreatmentDate: '', lastSeenDate: '', disabilityFrom: '', disabilityTo: '', pregnancyIndicator: false, delayReasonCode: '',
    additionalInfoId: 0, referralNumber: '', patientSignatureOnFile: true, insuredSignatureOnFile: true, claimNote: '', claimFrequencyCode: '1',
    assignmentOfBenefits: true, claimAdditionalPayment: null,
    mammographyCertNumber: '', serviceAuthorizationException: '', attachmentControlNumber: '', attachmentReportType: '', attachmentTransmission: '',
    secondaryIns: emptyCoverage(), otherIns: emptyCoverage(),
    claimInsuranceId: 0, isLocked: false, lockedByUserId: null, lockedDate: '', onHold: false, holdReason: '', assignedToUserId: null,
    scrubStatus: '', scrubErrorCount: 0, scrubWarningCount: 0, scrubbedDate: '', lastPayerResponse: ''
  }
}

/** `{ name, dob, insurance, insuranceId, policyNo }` — what the patient card shows.
 *  `insurance` is the payer name (Aetna, BCBS…), never the plan name. */
function readDiagnoses(data) {
  const legacyA = text(data.diagnosiscode)
  const out = {}
  if (legacyA && !text(data.diagnosiscode4) && !text(data.diagnosiscode12)) {
    /* old layout: diagnosiscode=A, 1..3=B..D */
    const shifted = [legacyA, text(data.diagnosiscode1), text(data.diagnosiscode2), text(data.diagnosiscode3)]
    DX_KEYS.forEach((k, i) => { out[k] = shifted[i] || '' })
    return out
  }
  DX_KEYS.forEach(k => { out[k] = text(data[k]) })
  return out
}

export function patientCardFrom(raw) {
  return {
    name: text(raw?.patientName ?? raw?.patientname) || '—',
    dob: toIsoDate(raw?.dob),
    insurance: text(raw?.payerName ?? raw?.payer ?? raw?.insurance ?? raw?.claimInsurance) || '—',
    insuranceId: raw?.insuranceid ?? raw?.insuranceId ?? null,
    policyNo: text(raw?.policyNumber) || '—'
  }
}

export function normalizeClaimDetail(raw) {
  const data = raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' ? raw.data : raw
  if (!data || typeof data !== 'object') return emptyClaim()
  const dos = toIsoDate(data.dateofservice)
  const procedures = Array.isArray(data.procedure) && data.procedure.length ? data.procedure : null
  const idOrEmpty = value => (value === null || value === undefined || Number(value) === 0 ? '' : String(value))
  return {
    ...emptyClaim(),
    id: Number(data.id) || 0,
    patientId: Number(data.patientId) || 0,
    providerId: idOrEmpty(data.providerId),
    dateofservice: dos,
    endofservice: toIsoDate(data.endofservice),
    startTime: toTime(data.startTime),
    endTime: toTime(data.endTime),
    useDateRange: Boolean(data.useDateRange),
    placeofservice: text(data.placeofservice),
    /* new GetClaimsById names first, legacy `claims` names as fallback */
    locationId: idOrEmpty(data.locationId ?? data.serviceFacilityId ?? data.servicelocation),
    referringproviderId: idOrEmpty(data.referringproviderId),
    renderingproviderId: idOrEmpty(data.renderingproviderId),
    supervisingprovider: idOrEmpty(data.supervisingprovider ?? data.supervisingProviderId),
    /* diagnosiscode1..12 = A..L. Legacy rows that still carry `diagnosiscode` (old A)
       with 1..3 = B..D are shifted so nothing is lost. */
    ...readDiagnoses(data),
    copay_due: data.copay_due ?? '',
    totalCharges: data.totalCharges ?? '',
    donotsend: Boolean(data.donotsend),
    inactive: Boolean(data.inactive),
    appointmentdate: toIsoDate(data.appointmentdate),
    formWithoutClaims: text(data.formWithoutClaims),
    claimDisposition: text(data.claimDisposition),
    claimStatus: statusLabel(data.claimStatus ?? data.status),
    claimOutcome: text(data.claimOutcome),
    currency: text(data.currency),
    procedure: procedures
      ? procedures.map(p => ({
          ...emptyProcedure(dos),
          id: p.id ?? null,
          code: text(p.code),
          description: text(p.description),
          charges: p.charges ?? '',
          units: p.units ?? '',
          modifier1: text(p.modifier1),
          modifier2: text(p.modifier2),
          modifier3: text(p.modifier3),
          modifier4: text(p.modifier4),
          point1: text(p.point1),
          point2: text(p.point2),
          point3: text(p.point3),
          point4: text(p.point4),
          dos1: toIsoDate(p.dos1) || dos,
          dos2: toIsoDate(p.dos2) || toIsoDate(p.dos1) || dos,
          inActive: Boolean(p.inActive)
        }))
      : [emptyProcedure(dos)],
    patient: patientCardFrom(data),

    insuranceId: idOrEmpty(data.insuranceid ?? data.insuranceId),
    insuranceName: text(data.insurance ?? data.payerName ?? data.planName),
    policyNumber: text(data.policyNumber),
    acceptassignment: data.acceptassignment === undefined && data.dontacceptassignment === undefined
      ? (data.assignmentOfBenefits === undefined || data.assignmentOfBenefits === null ? true : Boolean(data.assignmentOfBenefits))
      : Boolean(data.acceptassignment) && !data.dontacceptassignment,
    prior_auth: text(data.prior_auth),
    authorizationnumber: idOrEmpty(data.authorizationnumber),
    referringphysician: Number(data.referringphysician) ? '' : text(data.referringphysician),
    casee: text(data.casee),
    submit_rea: text(data.submit_rea ?? data.resubmissionCode),
    e_claimnote: text(data.e_claimnote ?? data.additionalClaimInfo),
    e_claimtype: text(data.e_claimtype) || (data.claimType === 'I' ? 'Institutional' : 'Professional'),
    claim_code: text(data.claim_code ?? data.originalReferenceNumber),
    batch_num: text(data.batch_num),
    fromdate: toIsoDate(data.fromdate ?? data.unableToWorkFrom),
    todate: toIsoDate(data.todate ?? data.unableToWorkTo),
    throughdate: toIsoDate(data.throughdate ?? data.hospitalizedTo),
    hours: data.hours ? String(data.hours) : '',
    backofficenotes: text(data.backofficenotes),
    frontofficenotes: text(data.frontofficenotes),
    medical_notes: text(data.medical_notes),
    business_notes: text(data.business_notes),
    amountPaid: number(data.amountPaid), priInsPayment: number(data.priInsPayment), secInsPayment: number(data.secInsPayment),
    billAmount: number(data.billAmount), payment_amm: text(data.payment_amm), paymentSource: text(data.paymentSource), billDate: toIsoDate(data.billDate),
    createdBy: text(data.createdBy), createdDate: text(data.createdDate), updatedBy: text(data.updatedBy), updatedDate: text(data.updatedDate), statusDate: text(data.statusDate),
    address: text(data.address),
    ...detailExtras(data)
  }
}

/** One extra coverage (Secondary / Other) — same shape the Primary fields use at top level. */
export const emptyCoverage = () => ({
  claimInsuranceId: 0, insuranceId: '', insuranceName: '', policyNumber: '', groupNumber: '', planName: '',
  relationshipToInsured: '18', insuredIsOther: false, insuredFirstName: '', insuredLastName: '', insuredDob: '', insuredSex: '', payerType: '', copay: ''
})
const COVERAGE_TYPES = Object.freeze({ secondaryIns: 'Secondary', otherIns: 'Other' })
export const coverageFromRow = row => {
  if (!row) return emptyCoverage()
  const rel = text(row.relationshipToInsured) || '18'
  return {
    claimInsuranceId: Number(row.id) || 0,
    insuranceId: Number(row.insuranceId) > 0 ? String(row.insuranceId) : '',
    insuranceName: text(row.insuranceName ?? row.payerName ?? row.planName),
    policyNumber: text(row.policyNumber), groupNumber: text(row.groupNumber), planName: text(row.planName),
    relationshipToInsured: rel, insuredIsOther: rel !== '18',
    insuredFirstName: text(row.insuredFirstName), insuredLastName: text(row.insuredLastName),
    insuredDob: toIsoDate(row.insuredDob), insuredSex: text(row.insuredSex), payerType: text(row.payerType), copay: row.copay ?? ''
  }
}
const coverageRow = (cov, type, values) => (!cov || !(Number(cov.insuranceId) > 0) ? null : {
  id: Number(cov.claimInsuranceId) || 0,
  claimId: Number(values.id) || 0,
  insuranceId: Number(cov.insuranceId),
  insuranceType: type,
  patientId: Number(values.patientId) || 0,
  policyNumber: text(cov.policyNumber),
  groupNumber: text(cov.groupNumber),
  planName: text(cov.planName) || text(cov.insuranceName),
  relationshipToInsured: text(cov.relationshipToInsured) || '18',
  insuredFirstName: cov.insuredIsOther ? text(cov.insuredFirstName) : '',
  insuredLastName: cov.insuredIsOther ? text(cov.insuredLastName) : '',
  insuredDob: cov.insuredIsOther ? dateTime(cov.insuredDob) : null,
  insuredSex: cov.insuredIsOther ? text(cov.insuredSex) : '',
  copay: number(cov.copay), priInsPayment: 0, secInsPayment: 0, inActive: false
})
const newestOfType = (insurances, pattern) =>
  insurances.filter(i => i && !i.inActive && pattern.test(String(i?.insuranceType ?? ''))).reduce((best, i) => (Number(i?.id) > Number(best?.id ?? -1) ? i : best), null)

/** New `Claims`-schema fields (subscriber, conditions, Box 14–26, lock/hold/assign, scrub). */
function detailExtras(data) {
  const insurances = Array.isArray(data.insurances) ? data.insurances : []
  const primaries = insurances.filter(i => i && !i.inActive && /prim/i.test(String(i?.insuranceType ?? '')))
  /* the API currently appends a new claimInsurance row per save → use the newest one */
  const primary = (primaries.length ? primaries : insurances).reduce((best, i) => (Number(i?.id) > Number(best?.id ?? -1) ? i : best), null) || {}
  const rel = text(data.relationshipToInsured ?? primary.relationshipToInsured) || '18'
  return {
    secondaryIns: coverageFromRow(newestOfType(insurances, /second/i)),
    otherIns: coverageFromRow(newestOfType(insurances, /other|terti/i)),
    claimInsuranceId: Number(primary.id) || 0,
    groupNumber: text(data.groupNumber ?? primary.groupNumber),
    planName: text(data.planName ?? primary.planName),
    relationshipToInsured: rel,
    insuredIsOther: rel !== '18',
    insuredFirstName: text(data.insuredFirstName ?? primary.insuredFirstName),
    insuredLastName: text(data.insuredLastName ?? primary.insuredLastName),
    insuredDob: toIsoDate(data.insuredDob ?? primary.insuredDob),
    insuredSex: text(data.insuredSex ?? primary.insuredSex),
    priInsPayment: number(data.priInsPayment ?? primary.priInsPayment),
    secInsPayment: number(data.secInsPayment ?? primary.secInsPayment),
    releaseOfInformation: text(data.releaseOfInformation) || 'Y',
    payerType: text(data.payerType),
    conditionEmployment: Boolean(data.conditionEmployment),
    conditionAutoAccident: Boolean(data.conditionAutoAccident),
    conditionOther: Boolean(data.conditionOther),
    autoAccidentState: text(data.autoAccidentState),
    currentIllnessDate: toIsoDate(data.currentIllnessDate),
    currentIllnessQualifier: text(data.currentIllnessQualifier),
    otherDate: toIsoDate(data.otherDate),
    otherDateQualifier: text(data.otherDateQualifier),
    hospitalizedFrom: toIsoDate(data.hospitalizedFrom),
    referringQualifier: text(data.referringQualifier),
    patientAccountNumber: text(data.patientAccountNumber),
    cliaNumber: text(data.cliaNumber),
    outsideLab: Boolean(data.outsideLab),
    outsideLabCharges: data.outsideLabCharges == null ? '' : String(data.outsideLabCharges),
    isLocked: Boolean(data.isLocked),
    lockedByUserId: data.lockedByUserId ?? null,
    lockedDate: text(data.lockedDate),
    onHold: Boolean(data.onHold),
    holdReason: text(data.holdReason),
    assignedToUserId: data.assignedToUserId ?? null,
    scrubStatus: text(data.scrubStatus),
    scrubErrorCount: Number(data.scrubErrorCount) || 0,
    scrubWarningCount: Number(data.scrubWarningCount) || 0,
    scrubbedDate: text(data.scrubbedDate),
    lastPayerResponse: text(data.lastPayerResponse)
  }
}

/* ------------------------------------------------------------------------ */
/* lookups                                                                   */
/* ------------------------------------------------------------------------ */

const asList = raw => (Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [])

export const normalizeFacilities = raw =>
  asList(raw)
    .filter(f => f && f.id != null)
    .map(f => ({ value: String(f.id), label: text(f.name) || `Facility #${f.id}` }))

/* Billing providers → { id, name } like the Field 'provider' type expects. */
export const normalizeBillingProviders = raw => {
  const seen = new Map()
  for (const p of asList(raw)) {
    const id = Number(p?.id ?? p?.providerId ?? p?.userId) || 0
    if (!id || seen.has(id)) continue
    const name = text(p.displayName ?? p.providerName ?? p.name ?? p.fullName) || [p.firstName, p.middleName, p.lastName].map(text).filter(Boolean).join(' ') || `Provider #${id}`
    seen.set(id, { id, name: p.npi ? `${name} · NPI ${p.npi}` : name, npi: text(p.npi) })
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* Referring providers — `POST /Providers/getReferringProviderList { name }` ('' = all).
   Rows come back as { id, practiceId, name, isReferringProvider }. */
export const normalizeReferringProviders = raw => {
  const seen = new Map()
  for (const p of asList(raw)) {
    const id = Number(p?.id ?? p?.providerId) || 0
    if (!id || seen.has(id)) continue
    const name = text(p.name ?? p.displayName ?? p.providerName ?? p.fullName) || [p.firstName, p.middleName, p.lastName].map(text).filter(Boolean).join(' ') || `Provider #${id}`
    seen.set(id, { id, practiceId: Number(p.practiceId) || 0, name })
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const normalizeDiagnoses = raw =>
  asList(raw)
    .filter(d => d && text(d.code))
    .map(d => ({ value: text(d.code), label: d.description ? `${text(d.code)} — ${text(d.description)}` : text(d.code) }))

export const normalizeProcedures = raw =>
  asList(raw)
    .filter(p => p && text(p.code))
    .map(p => ({
      value: text(p.code),
      label: p.description ? `${text(p.code)} — ${text(p.description)}` : text(p.code),
      id: p.id ?? null,
      charges: p.charges ?? '',
      units: p.units ?? '',
      modifier1: text(p.modifier1),
      modifier2: text(p.modifier2),
      modifier3: text(p.modifier3),
      modifier4: text(p.modifier4)
    }))

export const normalizePayers = raw =>
  asList(raw)
    .filter(i => i && text(i.name))
    .map(i => ({ value: text(i.name), label: text(i.name), id: Number(i.id) || 0, payerId: text(i.payerId ?? i.payerID ?? i.electronicPayerId) }))

export const normalizePatientHits = raw =>
  asList(raw)
    .filter(p => p && p.id != null)
    .map(p => ({
      id: Number(p.id),
      /* GetPatientList rows carry firstName/lastName; searchPatients rows carried patientFirstName/patientLastName */
      name: `${text(p.lastName ?? p.patientLastName)}, ${text(p.firstName ?? p.patientFirstName)}`.replace(/^, |, $/g, ''),
      dob: toIsoDate(p.dob ?? p.dateOfBirth),
      mrn: text(p.mrn ?? p.chartNumber),
      gender: text(p.gender)
    }))

/** Patient insurance on file for one coverage type → form coverage shape (null when none). */
export function normalizePatientCoverage(raw) {
  const dto = raw?.data ?? raw
  const row = Array.isArray(dto) ? dto[0] : dto
  if (!row || typeof row !== 'object') return null
  const planId = Number(row.insuranceId)
  return {
    ...emptyCoverage(),
    insuranceId: Number.isSafeInteger(planId) && planId > 0 ? String(planId) : '',
    insuranceName: text(row.payerName ?? row.payer ?? row.source ?? row.insuranceName ?? row.planName),
    planName: text(row.planName),
    policyNumber: text(row.policyNumber),
    groupNumber: text(row.groupNumber),
    relationshipToInsured: text(row.relationshipToInsured) || '18',
    insuredIsOther: Boolean(text(row.relationshipToInsured)) && text(row.relationshipToInsured) !== '18',
    insuredFirstName: text(row.insuredFirstName ?? row.subscriberFirstName),
    insuredLastName: text(row.insuredLastName ?? row.subscriberLastName),
    insuredDob: toIsoDate(row.insuredDob ?? row.subscriberDob),
    insuredSex: text(row.insuredSex ?? row.subscriberSex),
    copay: row.copay ?? ''
  }
}

export function normalizePrimaryInsurance(raw) {
  const dto = raw?.data ?? raw
  const row = Array.isArray(dto) ? dto[0] : dto
  if (!row || typeof row !== 'object')
    return { insurance: '—', insuranceId: null, patientInsuranceId: null, planName: '—', policyNo: '—' }
  /* The card shows the *payer* (Aetna, BCBS…), not the plan (HMO, PPO…). The
     patient-insurance DTO carries the payer name in `payerName` and, on this
     API, also in `source`; `planName` is only the fallback. */
  const planId = Number(row.insuranceId)
  return {
    insurance:
      text(row.payerName ?? row.payer ?? row.source ?? row.insuranceName ?? row.planName) || '—',
    /* `insuranceId` is the *plan* id (the `Insurance` row, e.g. 1020) — that is
       what `/BillingRules/GetBillingRules` wants. The patient-insurance row's
       own `id` (e.g. 33) is kept separately and never sent to that endpoint. */
    insuranceId: Number.isSafeInteger(planId) && planId > 0 ? planId : row.id ?? null,
    patientInsuranceId: row.id ?? null,
    planName: text(row.planName) || '—',
    policyNo: text(row.policyNumber) || '—'
  }
}

/**
 * Billing rules for a procedure code — what `/BillingRules/GetBillingRules`
 * returns for one plan + CPT pair, flattened into what the form shows.
 */
export function normalizeBillingRules(raw) {
  const dto = raw?.data ?? raw
  const payload = dto?.data ?? dto
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.items) ? payload.items : []

  return list
    .filter(rule => rule && typeof rule === 'object')
    .map(rule => {
      const modifiers = [rule.mod1 ?? rule.Mod1, rule.mod2 ?? rule.Mod2, rule.mod3 ?? rule.Mod3, rule.mod4 ?? rule.Mod4]
        .map(value => text(value))
        .filter(Boolean)

      const units = rule.units ?? rule.Units ?? ''

      return {
        id: Number(rule.id ?? rule.Id) || 0,
        ruleName: text(rule.ruleName ?? rule.RuleName) || 'Billing rule',
        description: text(rule.description ?? rule.Description),
        ruleType: text(rule.ruleType ?? rule.RuleType),
        cptCode: text(rule.cptCode ?? rule.CptCode ?? rule.CPTCode),
        icd: text(rule.icd ?? rule.Icd ?? rule.ICD),
        drugcode: text(rule.drugcode ?? rule.DrugCode ?? rule.Drugcode),
        units,
        /* `mods` is the list the UI renders as chips; `modifiers` stays as the
           joined string for anything that just wants text. */
        mods: modifiers,
        modifiers: modifiers.join(', '),
        authorization: Boolean(rule.isauthorizationrequired ?? rule.IsAuthorizationRequired),
        inactive: Boolean(rule.inActive ?? rule.InActive ?? rule.isdeleted)
      }
    })
}

/* ------------------------------------------------------------------------ */
/* validation                                                                */
/* ------------------------------------------------------------------------ */

export function validateField(name, values) {
  const v = values?.[name]
  switch (name) {
    case 'patientId':
      return Number(v) > 0 ? '' : 'Please select a patient first'
    case 'providerId':
      return text(v) && Number(v) > 0 ? '' : 'Billing Provider is required'
    case 'dateofservice':
      if (!text(v)) return 'Date of Service required'
      return v > todayIso() ? 'Date of Service cannot be in the future' : ''
    case 'appointmentdate':
      return text(v) && v > todayIso() ? 'Appointment Date cannot be in the future' : ''
    case 'endofservice':
      return values.useDateRange && text(v) && values.dateofservice && v < values.dateofservice
        ? 'End of Service cannot be before the Date of Service'
        : ''
    case 'placeofservice':
      return text(v) ? '' : 'Place of Service required'
    case 'diagnosiscode1':
      return text(v) ? '' : 'Diagnosis A is required'
    case 'copay_due':
    case 'totalCharges':
    case 'hours':
      return text(v) && !Number.isFinite(Number(v)) ? 'Must be numeric' : ''
    case 'insuranceId':
      return Number(v) > 0 || text(values.insuranceName) ? '' : 'Primary Payer is required'
    case 'policyNumber':
      return Number(values.insuranceId) > 0 && !text(v) ? 'Member / Policy ID is required' : ''
    case 'todate':
      return text(v) && values.fromdate && v < values.fromdate ? 'Cannot be before the "from" date' : ''
    case 'claim_code':
      return text(values.submit_rea) && !text(v) ? 'Required when a resubmission code is set' : ''
    case 'autoAccidentState':
      return values.conditionAutoAccident && !text(v) ? 'State is required for an auto accident' : ''
    case 'currentIllnessQualifier':
      return text(values.currentIllnessDate) && !text(v) ? 'Qualifier is required with the date' : ''
    case 'otherDateQualifier':
      return text(values.otherDate) && !text(v) ? 'Qualifier is required with the date' : ''
    case 'outsideLabCharges':
      return values.outsideLab && !(number(v) > 0) ? 'Enter the outside lab charges' : text(v) && !Number.isFinite(Number(v)) ? 'Must be numeric' : ''
    case 'insuredLastName':
    case 'insuredFirstName':
      return values.insuredIsOther && !text(v) ? 'Required when the insured is not the patient' : ''
    case 'e_claimnote':
      return text(v).length > 80 ? 'Box 19 allows 80 characters' : ''
    default:
      return ''
  }
}

export function validateProcedure(proc) {
  const errors = {}
  if (proc.inActive) return errors
  if (!text(proc.code)) errors.code = 'Procedure required'
  if (!text(proc.charges)) errors.charges = 'Charge required'
  else if (!Number.isFinite(Number(proc.charges))) errors.charges = 'Must be numeric'
  return errors
}

const SECTION_FIELDS = CLAIM_SECTIONS.flatMap(section => section.fields.map(field => field.name))

/** → `{ errors: { field: message, 'procedure.0.code': message, procedure: message }, count }` */
export function validateClaim(values) {
  const errors = {}
  for (const name of ['patientId', ...SECTION_FIELDS]) {
    const message = validateField(name, values)
    if (message) errors[name] = message
  }
  const live = (values.procedure || []).filter(p => !p.inActive)
  if (!live.length) errors.procedure = 'At least one procedure required'
  ;(values.procedure || []).forEach((proc, index) => {
    const found = validateProcedure(proc)
    for (const key of Object.keys(found)) errors[`procedure.${index}.${key}`] = found[key]
  })
  return { errors, count: Object.keys(errors).length }
}

/* ------------------------------------------------------------------------ */
/* payloads                                                                  */
/* ------------------------------------------------------------------------ */

const idOrNull = value => (text(value) ? Number(value) : null)

/** UI aging bucket → API `agingBucket` ("0-30" | "31-60" | "61-90" | "91+"). */
const AGING_BUCKET = { '0-30': '0-30', '31-60': '31-60', '61-90': '61-90', '91+': '91+' }

/**
 * `POST /Claims/SearchClaims` body = `SearchClaimsRequest`:
 *   { name, payerName, claimId, patientId, providerId, insuranceId, assignedToUserId,
 *     pageSize, pageNumber, fromDate, toDate, dosFrom, dosTo, status, scrubStatus,
 *     agingBucket, sortBy, sortDir, pos }
 * Strings default to "", ids to 0, unselected dates to null — all keys always sent.
 */
export function buildSearchPayload(filters = {}) {
  const idOr0 = value => (text(value) && Number(value) > 0 ? Number(value) : 0)
  /* Every key is always present. Unselected dates go as EMPTY_DATE (null —
     a nullable DateTime accepts null but rejects ""). */
  const EMPTY_DATE = null
  const startOf = iso => (iso ? `${iso}T00:00:00` : EMPTY_DATE)
  const endOf = iso => (iso ? `${iso}T23:59:59` : EMPTY_DATE)
  return {
    name: text(filters.patientName),
    payerName: text(filters.payerName),
    claimId: idOr0(filters.claimNumber),
    patientId: idOr0(filters.patientId),
    providerId: idOr0(filters.providerId),
    insuranceId: idOr0(filters.insuranceId),
    assignedToUserId: idOr0(filters.assignedToUserId),
    pageSize: Math.max(1, Number(filters.pageSize) || 10),
    pageNumber: Math.max(1, Number(filters.pageNumber) || 1),
    fromDate: startOf(filters.fromDate),
    toDate: endOf(filters.toDate),
    dosFrom: startOf(filters.dosFrom),
    dosTo: endOf(filters.dosTo),
    status: text(filters.status),
    scrubStatus: text(filters.scrubStatus),
    agingBucket: AGING_BUCKET[filters.aging] || '',
    sortBy: text(filters.sortBy),
    sortDir: text(filters.sortDir),
    pos: text(filters.pos)
  }
}

/**
 * Paged envelope → `{ rows, totalRecords, pageNumber, pageSize, totalPages, from, to }`.
 * Accepts `{ data|items|claims|results: [...], totalRecords|totalCount|total, pageNumber|page, pageSize, totalPages }`
 * or a plain array (then the page is everything).
 */
export function normalizeClaimPage(raw, requested = {}) {
  const list = Array.isArray(raw) ? raw
    : Array.isArray(raw?.data) ? raw.data
      : Array.isArray(raw?.items) ? raw.items
        : Array.isArray(raw?.claims) ? raw.claims
          : Array.isArray(raw?.results) ? raw.results
            : Array.isArray(raw?.data?.data) ? raw.data.data
              : Array.isArray(raw?.data?.items) ? raw.data.items : []
  const meta = Array.isArray(raw) ? {} : (raw?.data && !Array.isArray(raw.data) && typeof raw.data === 'object' ? { ...raw, ...raw.data } : raw || {})
  const rows = list.map(normalizeClaimRow).filter(Boolean)
  const pageSize = Math.max(1, Number(meta.pageSize) || Number(requested.pageSize) || rows.length || 10)
  const pageNumber = Math.max(1, Number(meta.pageNumber ?? meta.page ?? meta.currentPage) || Number(requested.pageNumber) || 1)
  const totalRecords = Math.max(0, Number(meta.totalRecords ?? meta.totalCount ?? meta.total ?? meta.count) || (Array.isArray(raw) ? rows.length : (pageNumber - 1) * pageSize + rows.length))
  const totalPages = Math.max(1, Number(meta.totalPages) || Math.ceil(totalRecords / pageSize) || 1)
  const summary = meta.summary && typeof meta.summary === 'object'
    ? { billed: number(meta.summary.billed), paid: number(meta.summary.paid), balance: number(meta.summary.balance), scrubErrors: Number(meta.summary.scrubErrors) || 0, byStatus: meta.summary.byStatus && typeof meta.summary.byStatus === 'object' ? meta.summary.byStatus : {} }
    : null
  return { rows, summary, totalRecords, pageNumber, pageSize, totalPages, from: totalRecords ? (pageNumber - 1) * pageSize + 1 : 0, to: totalRecords ? (pageNumber - 1) * pageSize + rows.length : 0 }
}

const dateTime = iso => (iso ? `${iso}T00:00:00` : null)
/**
 * `HH:MM` (also tolerates `HH:MM:SS` / `h:mm AM`) + a `YYYY-MM-DD` → the
 * `System.DateTime` the API expects (`YYYY-MM-DDTHH:MM:00`); anything else → null,
 * never a half-formed string the server would reject.
 */
export function clockToDateTime(isoDate, clock) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null
  const m = String(clock ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2])
  if (m[3]) {
    const pm = m[3].toLowerCase() === 'pm'
    h = (h % 12) + (pm ? 12 : 0)
  }
  if (h > 23 || min > 59) return null
  return `${isoDate}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`
}
const STATUS_CODE = Object.fromEntries(Object.entries(STATUS_BY_CODE).map(([code, label]) => [label, Number(code)]))

/**
 * The exact body `POST /claims/AddClaims` declares (the full Claims schema).
 * Fields the form edits are filled from `values`; the rest go as their
 * neutral value (null / 0 / false / '') so the server never sees "string".
 */
export function buildSavePayload(values) {
  const dos = values.dateofservice || ''
  const card = values.patient || {}
  const status = text(values.claimStatus) || 'Pending'
  const insurance = text(values.insuranceName) || (card.insurance && card.insurance !== '—' ? card.insurance : '')
  const policyNumber = text(values.policyNumber) || (card.policyNo && card.policyNo !== '—' ? card.policyNo : '')
  const insuranceId = Number(values.insuranceId) || Number(card.insuranceId) || 0

  return {
    id: Number(values.id) || 0,
    patientId: Number(values.patientId) || 0,
    practiceId: 0,
    providerId: Number(values.providerId) || 0,
    name: card.name && card.name !== '—' ? card.name : '',
    patientname: card.name && card.name !== '—' ? card.name : '',
    dob: dateTime(toIsoDate(card.dob)),
    address: text(values.address),
    referringphysician: text(values.referringphysician) || (idOrNull(values.referringproviderId) ?? 0),
    insurance,
    authorizationnumber: Number(values.authorizationnumber) || 0,
    ...Object.fromEntries(DX_KEYS.map(k => [k, text(values[k])])), // diagnosiscode1..12 = A..L
    dos1: dateTime(dos),
    dos2: dateTime((values.useDateRange && values.endofservice) || dos),
    backofficenotes: text(values.backofficenotes),
    frontofficenotes: text(values.frontofficenotes),
    acceptassignment: values.acceptassignment !== false,
    dontacceptassignment: values.acceptassignment === false,
    inactive: Boolean(values.inactive),
    createdDate: null,
    updatedDate: null,
    createdBy: null,
    updatedBy: null,
    insuranceid: insuranceId,
    policyNumber,
    casee: text(values.casee),
    prior_auth: text(values.prior_auth),
    fromdate: dateTime(values.fromdate),
    todate: dateTime(values.todate),
    throughdate: dateTime(values.throughdate),
    hours: number(values.hours),
    batch_num: text(values.batch_num),
    copay_due: text(values.copay_due),
    payment_amm: text(values.payment_amm),
    medical_notes: text(values.medical_notes),
    business_notes: text(values.business_notes),
    startdate: null,
    enddate: null,
    submit_rea: text(values.submit_rea),
    e_claimtype: text(values.e_claimtype) || 'Professional',
    pay_doc: '',
    e_claimnote: text(values.e_claimnote),
    claim_code: text(values.claim_code),
    add_claim: '',
    dateofservice: dateTime(dos),
    endofservice: dateTime(values.useDateRange ? values.endofservice : ''),
    schedulingprovider: '',
    referringproviderId: idOrNull(values.referringproviderId) ?? 0,
    renderingproviderId: idOrNull(values.renderingproviderId) ?? 0,
    servicelocation: idOrNull(values.locationId) ?? 0,
    supervisingprovider: text(values.supervisingprovider),
    placeofservice: text(values.placeofservice),
    status: STATUS_CODE[status] ?? 0,
    claimStatus: status,
    serviceofLocation: '',
    inofficevisit: false,
    telehealth: false,
    appointmentdate: dateTime(values.appointmentdate),
    donotsend: Boolean(values.donotsend),
    statusDate: null,
    startTime: clockToDateTime(dos, values.startTime),
    endTime: clockToDateTime(dos, values.endTime),
    useDateRange: Boolean(values.useDateRange),
    formWithoutClaims: text(values.formWithoutClaims),
    claimDisposition: text(values.claimDisposition),
    claimOutcome: text(values.claimOutcome),
    currency: text(values.currency),
    procedure: (values.procedure || []).map(p => ({
      id: p.id !== null && p.id !== undefined && p.id !== '' ? Number(p.id) : 0,
      claimsid: Number(values.id) || 0,
      patientId: Number(values.patientId) || 0,
      practiceId: 0,
      code: text(p.code),
      description: text(p.description),
      inActive: p.inActive === true,
      createdDate: null,
      updatedDate: null,
      createdBy: null,
      updatedBy: null,
      charges: number(p.charges),
      units: number(p.units),
      modifier1: text(p.modifier1),
      modifier2: text(p.modifier2),
      modifier3: text(p.modifier3),
      modifier4: text(p.modifier4),
      clientUpdateddate: null,
      clientCreateddate: null,
      dos1: dateTime(p.dos1 || dos),
      dos2: dateTime(p.dos2 || p.dos1 || dos),
      minutesperUnit: 0,
      code1: '',
      code2: '',
      point1: text(p.point1),
      point2: text(p.point2),
      point3: text(p.point3),
      point4: text(p.point4),
      amountPaid: 0,
      totalCharges: number(p.charges) * (number(p.units) || 1),
      allowedAmount: 0,
      isExcludeInSubmission: false,
      ndcCode: text(p.ndcCode),
      ndcUnits: number(p.ndcUnits),
      ndcUnitType: text(p.ndcUnitType),
      lineNote: text(p.lineNote),
      renderingProviderId: Number(p.renderingProviderId) || 0,
      placeOfService: text(p.placeOfService),
      emg: Boolean(p.emg),
      epsdt: text(p.epsdt)
    })),
    billDate: dateTime(values.billDate),
    priInsPayment: number(values.priInsPayment),
    secInsPayment: number(values.secInsPayment),
    billAmount: number(values.billAmount),
    totalCharges: text(values.totalCharges) ? number(values.totalCharges) : lineTotal(values.procedure),
    paymentSource: text(values.paymentSource),
    amountPaid: number(values.amountPaid),
    locationId: idOrNull(values.locationId) ?? 0,
    billingPhysician: Number(values.providerId) || 0,

    /* ── new `Claims` schema names (swagger 2026-11) — sent alongside the legacy ones ── */
    insuranceName: insurance,
    dosFrom: dateTime(dos),
    dosTo: dateTime((values.useDateRange && values.endofservice) || dos),
    facilityId: idOrNull(values.locationId) ?? 0,
    billingProviderId: Number(values.providerId) || 0,
    billingPhysicianId: Number(values.providerId) || 0,
    supervisingProviderId: Number(values.supervisingprovider) || 0,
    assignmentOfBenefits: values.acceptassignment !== false,
    releaseOfInformation: text(values.releaseOfInformation) || 'Y',
    conditionEmployment: Boolean(values.conditionEmployment),
    conditionAutoAccident: Boolean(values.conditionAutoAccident),
    conditionOther: Boolean(values.conditionOther),
    autoAccidentState: values.conditionAutoAccident ? text(values.autoAccidentState) : '',
    currentIllnessDate: dateTime(values.currentIllnessDate),
    currentIllnessQualifier: text(values.currentIllnessQualifier),
    otherDate: dateTime(values.otherDate),
    otherDateQualifier: text(values.otherDateQualifier),
    unableToWorkFrom: dateTime(values.fromdate),
    unableToWorkTo: dateTime(values.todate),
    hospitalizedFrom: dateTime(values.hospitalizedFrom),
    hospitalizedTo: dateTime(values.throughdate),
    referringQualifier: text(values.referringQualifier),
    additionalClaimInfo: text(values.e_claimnote),
    outsideLab: Boolean(values.outsideLab),
    outsideLabCharges: values.outsideLab ? number(values.outsideLabCharges) : 0,
    resubmissionCode: text(values.submit_rea),
    originalReferenceNumber: text(values.claim_code),
    cliaNumber: text(values.cliaNumber),
    patientAccountNumber: text(values.patientAccountNumber),
    claimType: 'P',
    appointmentId: Number(values.appointmentId) || 0,
    payerType: text(values.payerType),
    /* workflow flags are owned by /Claims/lock|hold|assign — echoed back unchanged */
    assignedToUserId: values.assignedToUserId ?? null,
    isLocked: Boolean(values.isLocked),
    lockedByUserId: values.lockedByUserId ?? null,
    lockedDate: values.lockedDate || null,
    onHold: Boolean(values.onHold),
    holdReason: text(values.holdReason),
    scrubStatus: text(values.scrubStatus),
    scrubErrorCount: Number(values.scrubErrorCount) || 0,
    scrubWarningCount: Number(values.scrubWarningCount) || 0,
    scrubbedDate: values.scrubbedDate || null,
    lastPayerResponse: text(values.lastPayerResponse),
    insurances: insuranceId ? [{
      id: Number(values.claimInsuranceId) || 0,
      claimId: Number(values.id) || 0,
      insuranceId,
      insuranceType: 'Primary',
      patientId: Number(values.patientId) || 0,
      policyNumber,
      groupNumber: text(values.groupNumber),
      planName: text(values.planName) || insurance,
      relationshipToInsured: text(values.relationshipToInsured) || '18',
      insuredFirstName: values.insuredIsOther ? text(values.insuredFirstName) : '',
      insuredLastName: values.insuredIsOther ? text(values.insuredLastName) : '',
      insuredDob: values.insuredIsOther ? dateTime(values.insuredDob) : null,
      insuredSex: values.insuredIsOther ? text(values.insuredSex) : '',
      copay: number(values.copay_due),
      priInsPayment: number(values.priInsPayment),
      secInsPayment: number(values.secInsPayment),
      inActive: false
    }, coverageRow(values.secondaryIns, 'Secondary', values), coverageRow(values.otherIns, 'Other', values)].filter(Boolean) : []
  }
}

/* ------------------------------------------------------------------------ */
/* v2: totals, aging, client-side scrubber                                   */
/* ------------------------------------------------------------------------ */

const liveLines = procedure => (procedure || []).filter(p => !p.inActive)
export const lineTotal = procedure => liveLines(procedure).reduce((sum, p) => sum + number(p.charges) * (number(p.units) || 1), 0)
export const lineUnits = procedure => liveLines(procedure).reduce((sum, p) => sum + (number(p.units) || 1), 0)

/** Days since date of service (null when unknown). */
export function claimAgeDays(dos) {
  const iso = toIsoDate(dos); if (!iso) return null
  return Math.max(0, Math.floor((Date.now() - new Date(`${iso}T00:00:00`).getTime()) / 86_400_000))
}
export const ageBucket = days => (days == null ? '' : days <= 30 ? 'a0' : days <= 90 ? 'a1' : 'a2')

/**
 * Client-side scrub — layer 1 (required / format) and layer 2 (consistency).
 * Returns `[{ level: 'error'|'warn', text, hint, section }]`. The server's
 * `GET /Claims/scrubClaim` (layer 3, payer rules) is added on top by the dialog.
 */
export function scrubClaim(values, { diagnoses = [], procedures = [] } = {}) {
  const issues = []
  /* `field` = form key (or `procedure.N.key`) the "Fix" link scrolls to and highlights. */
  const err = (text, section, hint = '', field = '') => issues.push({ level: 'error', text, hint, section, field })
  const warn = (text, section, hint = '', field = '') => issues.push({ level: 'warn', text, hint, section, field })
  const dxList = DX_KEYS.map(k => text(values[k]))
  const dxCodes = dxList.filter(Boolean)

  if (!(Number(values.patientId) > 0)) err('No patient selected', 'start', 'Pick the patient in section 1', 'patientId')
  if (!text(values.providerId)) err('Billing provider is required', 'visit', '', 'providerId')
  if (!text(values.renderingproviderId)) warn('No rendering provider', 'visit', 'Payers usually reject without it', 'renderingproviderId')
  if (!text(values.dateofservice)) err('Date of service is required', 'visit', '', 'dateofservice')
  else if (values.dateofservice > todayIso()) err('Date of service is in the future', 'visit', '', 'dateofservice')
  if (!text(values.placeofservice)) err('Place of service is required', 'visit', '', 'placeofservice')
  if (!text(values.locationId)) err('Service location is required', 'visit', '', 'locationId')
  if (!(Number(values.insuranceId) > 0) && !text(values.insuranceName)) err('No primary payer', 'insurance', 'Select the payer', 'insuranceId')
  if ((Number(values.insuranceId) > 0 || text(values.insuranceName)) && !text(values.policyNumber)) err('Member / policy ID missing', 'insurance', '', 'policyNumber')
  if (!dxCodes.length) err('At least one diagnosis is required', 'diagnosis', '', 'diagnosiscode1')
  if (new Set(dxCodes).size !== dxCodes.length) warn('Duplicate diagnosis codes', 'diagnosis', '', 'diagnosiscode1')
  const known = new Set(diagnoses.map(d => String(d.value ?? d.code ?? d)))
  if (known.size) for (const c of dxCodes) if (!known.has(c)) warn(`Diagnosis ${c} is not in the practice ICD-10 list`, 'diagnosis')

  const lines = liveLines(values.procedure)
  if (!lines.length) err('At least one procedure line is required', 'procedures', '', 'procedure.0.code')
  const all = Array.isArray(values.procedure) ? values.procedure : []
  lines.forEach((p, position) => {
    const n = position + 1
    const i = Math.max(0, all.indexOf(p)) // index in the full array — what the line inputs are keyed by
    if (!text(p.code)) err(`Line ${n}: CPT/HCPCS code missing`, 'procedures', '', `procedure.${i}.code`)
    if (!(number(p.charges) > 0)) err(`Line ${n}: charge must be greater than 0`, 'procedures', '', `procedure.${i}.charges`)
    if (!(number(p.units) > 0)) warn(`Line ${n}: units empty — 1 will be sent`, 'procedures', '', `procedure.${i}.units`)
    const ptrs = [p.point1, p.point2, p.point3, p.point4].map(text).filter(Boolean)
    if (!ptrs.length) err(`Line ${n}: no diagnosis pointer`, 'procedures', '', `procedure.${i}.point1`)
    for (const ptr of ptrs) { const idx = /^\d+$/.test(ptr) ? Number(ptr) - 1 : 'ABCDEFGHIJKL'.indexOf(ptr.toUpperCase()); if (idx < 0 || idx > 11 || !dxList[idx]) err(`Line ${n}: pointer ${ptr} points to an empty diagnosis`, 'procedures', '', `procedure.${i}.point1`) }
    if (p.dos1 && values.dateofservice && toIsoDate(p.dos1) < values.dateofservice) warn(`Line ${n}: line date is before the claim date of service`, 'procedures', '', `procedure.${i}.dos1`)
    const mods = [p.modifier1, p.modifier2, p.modifier3, p.modifier4].map(text).filter(Boolean)
    if (new Set(mods).size !== mods.length) warn(`Line ${n}: duplicate modifier`, 'procedures', '', `procedure.${i}.modifier1`)
  })
  if (text(values.submit_rea) && !text(values.claim_code)) err('Resubmission code set without the original reference # / ICN', 'additional', '', 'claim_code')
  if (text(values.prior_auth) && !/^[A-Za-z0-9-]{3,30}$/.test(values.prior_auth)) warn('Prior authorization # looks malformed', 'additional', '', 'prior_auth')
  if (values.fromdate && values.todate && values.todate < values.fromdate) err('Unable-to-work "to" date is before "from"', 'conditions', '', 'todate')
  if (text(values.totalCharges) && Math.abs(number(values.totalCharges) - lineTotal(values.procedure)) > 0.005) warn('Total charges do not match the sum of the lines', 'procedures', 'Box 28')
  return issues
}
/**
 * `RequestEligDto` for `POST /Eligibility/sendRequest` (270 request), built
 * from what the dialog already knows. Names split on the last space; the
 * server fills the trading-partner fields from the payer record.
 */
export function buildEligibilityRequest(values, { payer = null, provider = null, user = null } = {}) {
  const card = values?.patient || {}
  const [patFirst, ...patRest] = text(card.name).split(/\s+/)
  const patLast = patRest.pop() || ''
  const [provFirst, ...provRest] = text(provider?.label ?? provider?.name).split(/\s+/)
  const provLast = provRest.pop() || ''
  return {
    payerID: text(payer?.payerId) || String(Number(values?.insuranceId) || ''),
    accountKey: '',
    ins_name_l: patLast, ins_name_f: patFirst || '', ins_name_m: patRest.join(' '),
    pat_rel: '18', // self — subscriber; dependents are not modelled on the claim
    service_code: '30', // health benefit plan coverage
    proc_code: text((values?.procedure || []).find(p => !p.inActive && text(p.code))?.code),
    fdos: toIsoDate(values?.dateofservice) || todayIso(),
    prov_npi: text(provider?.npi),
    userID: String(user?.id ?? user?.userId ?? ''),
    ins_number: text(values?.policyNumber),
    ins_dob: toIsoDate(card.dob),
    pat_name_l: patLast, pat_name_f: patFirst || '', pat_name_m: patRest.join(' '),
    pat_dob: toIsoDate(card.dob),
    prov_name_l: provLast, prov_name_f: provFirst || '',
    prov_taxonomy: text(provider?.taxonomy), prov_taxid: text(provider?.taxId), prov_taxid_type: provider?.taxId ? 'E' : '',
    prov_addr_1: '', prov_city: '', prov_state: '', prov_zip: '',
    patientId: Number(values?.patientId) || 0,
    controlNumber: String(Date.now()).slice(-9),
    tradingPartnerServiceId: text(payer?.payerId),
    provider: null, subscriber: null, address: null, dependents: []
  }
}

/** Flatten an eligibility/benefits response into `[label, value]` pairs for the rail. */
export function eligibilityPairs(raw) {
  if (!raw || typeof raw !== 'object') return []
  const src = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw
  const PREFERRED = [
    ['status', 'Status'], ['eligibilityStatus', 'Status'], ['planName', 'Plan'], ['payerName', 'Payer'], ['groupNumber', 'Group'],
    ['memberId', 'Member ID'], ['coverageStart', 'Coverage from'], ['coverageEnd', 'Coverage to'], ['planBegin', 'Plan begin'], ['planEnd', 'Plan end'],
    ['copay', 'Copay'], ['coInsurance', 'Co-insurance'], ['deductible', 'Deductible'], ['deductibleRemaining', 'Deductible remaining'],
    ['outOfPocket', 'Out-of-pocket max'], ['outOfPocketRemaining', 'OOP remaining'], ['createdDate', 'Checked on']
  ]
  const pairs = []
  const seen = new Set()
  for (const [key, label] of PREFERRED) {
    const v = src[key]
    if (v === undefined || v === null || v === '' || typeof v === 'object') continue
    if (seen.has(label)) continue
    seen.add(label)
    pairs.push([label, String(v)])
  }
  if (!pairs.length) for (const [k, v] of Object.entries(src)) if (v !== null && typeof v !== 'object' && text(v)) pairs.push([k, String(v)])
  return pairs.slice(0, 16)
}

/* ------------------------------------------------------------------------ */
/* Combined Condition · Additional Info · Payment API                       */
/* ------------------------------------------------------------------------ */

const one = raw => {
  if (!raw || typeof raw !== 'object') return null
  let value = raw?.data ?? raw
  if (Array.isArray(value)) value = value[0]
  if (Array.isArray(value?.data)) value = value.data[0]
  return value?.additionalInfo ?? value?.claimAdditionalInfo ?? value ?? null
}

const combinedPaymentItems = raw => {
  const root = raw?.data ?? raw
  const lists = [
    raw?.payments, raw?.rows, raw?.data?.payments, raw?.data?.rows,
    root?.payments, root?.rows,
    Array.isArray(raw) ? raw : null,
    Array.isArray(raw?.data) ? raw.data : null
  ]
  const list = lists.find(Array.isArray)
  if (list) return list
  const record = one(raw)
  if (record?.payment && typeof record.payment === 'object') return [record.payment]
  if (record?.claimPayment && typeof record.claimPayment === 'object') return [record.claimPayment]
  return record ? [record] : []
}

const hasPaymentData = payment => {
  if (!payment || typeof payment !== 'object') return false
  const keys = [
    'claimProcedureId', 'payerType', 'insuranceId', 'payerName', 'paymentDate', 'postedDate',
    'paymentMethod', 'checkNumber', 'amountPaid', 'allowedAmount', 'deductible', 'coinsurance',
    'copay', 'adjustmentAmount', 'adjustmentGroup', 'adjustmentReasonCode', 'remarkCode',
    'source', 'eraFileId', 'note'
  ]
  return keys.some(key => {
    const value = payment[key]
    if (value === null || value === undefined || value === '') return false
    if (typeof value === 'number') return value !== 0
    if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) return Number(value) !== 0
    return Boolean(String(value).trim())
  })
}

const normalizePaymentRow = (payment, index = 0) => ({
  id: Number(payment.paymentId ?? payment.id) || index + 1,
  claimProcedureId: Number(payment.claimProcedureId) || 0,
  payerType: text(payment.payerType),
  insuranceId: Number(payment.insuranceId) || 0,
  payerName: text(payment.payerName),
  paymentDate: toIsoDate(payment.paymentDate),
  postedDate: payment.postedDate ?? '',
  paymentMethod: text(payment.paymentMethod),
  checkNumber: text(payment.checkNumber),
  amountPaid: number(payment.amountPaid),
  allowedAmount: number(payment.allowedAmount),
  deductible: number(payment.deductible),
  coinsurance: number(payment.coinsurance),
  copay: number(payment.copay),
  adjustmentAmount: number(payment.adjustmentAmount),
  adjustmentGroup: text(payment.adjustmentGroup),
  adjustmentReasonCode: text(payment.adjustmentReasonCode),
  remarkCode: text(payment.remarkCode),
  source: text(payment.source),
  note: text(payment.note),
  createdBy: text(payment.createdBy),
  createdDate: payment.createdDate ?? ''
})

/** Payment view derived from the combined GetClaimAdditionalInfo response. */
export function normalizeClaimPayments(raw, claim = {}) {
  const list = combinedPaymentItems(raw)
  const rows = list.filter(hasPaymentData).map(normalizePaymentRow)
    .sort((a, b) => String(b.paymentDate || b.createdDate).localeCompare(String(a.paymentDate || a.createdDate)))
  const summarySource = raw?.summary ?? raw?.data?.summary
  const given = summarySource && typeof summarySource === 'object' ? summarySource : null
  const paid = rows.reduce((sum, row) => sum + row.amountPaid, 0)
  const adjustments = rows.reduce((sum, row) => sum + row.adjustmentAmount, 0)
  const patientResponsibility = rows.reduce((sum, row) => sum + row.deductible + row.coinsurance + row.copay, 0)
  const totalCharges = number(given?.totalCharges ?? claim.totalCharges)
  const summary = given
    ? {
        totalCharges: number(given.totalCharges), allowed: number(given.allowed), paid: number(given.paid),
        adjustments: number(given.adjustments), patientResponsibility: number(given.patientResponsibility), balance: number(given.balance)
      }
    : rows.length
      ? {
          totalCharges,
          allowed: rows.reduce((sum, row) => sum + row.allowedAmount, 0),
          paid,
          adjustments,
          patientResponsibility,
          balance: totalCharges - paid - adjustments
        }
      : null
  return { rows, summary }
}

/** Combined GetClaimAdditionalInfo response → condition, additional-info and payment form state. */
export function normalizeClaimAdditionalInfo(raw) {
  const d = one(raw)
  if (!d || typeof d !== 'object' || !(Number(d.id) > 0 || Number(d.claimId) > 0)) return {}
  const payments = normalizeClaimPayments(raw)
  return {
    // Both legacy form keys now identify the same combined ClaimAdditionalInfo row.
    conditionId: Number(d.id) || 0,
    additionalInfoId: Number(d.id) || 0,
    conditionEmployment: Boolean(d.conditionEmployment),
    conditionAutoAccident: Boolean(d.conditionAutoAccident),
    autoAccidentState: text(d.autoAccidentState),
    conditionOther: Boolean(d.conditionOther),
    accidentDate: toIsoDate(d.accidentDate),
    currentIllnessDate: toIsoDate(d.currentIllnessDate),
    currentIllnessQualifier: text(d.currentIllnessQualifier),
    otherDate: toIsoDate(d.otherDate),
    otherDateQualifier: text(d.otherDateQualifier),
    fromdate: toIsoDate(d.unableToWorkFrom),
    todate: toIsoDate(d.unableToWorkTo),
    hospitalizedFrom: toIsoDate(d.hospitalizedFrom),
    throughdate: toIsoDate(d.hospitalizedTo),
    initialTreatmentDate: toIsoDate(d.initialTreatmentDate),
    lastSeenDate: toIsoDate(d.lastSeenDate),
    disabilityFrom: toIsoDate(d.disabilityFrom),
    disabilityTo: toIsoDate(d.disabilityTo),
    hours: d.hours == null ? '' : String(d.hours),
    pregnancyIndicator: Boolean(d.pregnancyIndicator),
    delayReasonCode: text(d.delayReasonCode),
    referringQualifier: text(d.referringQualifier),
    e_claimnote: text(d.additionalClaimInfo),
    outsideLab: Boolean(d.outsideLab),
    outsideLabCharges: d.outsideLabCharges == null ? '' : String(d.outsideLabCharges),
    submit_rea: text(d.resubmissionCode),
    claim_code: text(d.originalReferenceNumber),
    prior_auth: text(d.priorAuthorizationNumber),
    referralNumber: text(d.referralNumber),
    cliaNumber: text(d.cliaNumber),
    patientAccountNumber: text(d.patientAccountNumber),
    acceptassignment: d.acceptAssignment == null ? true : Boolean(d.acceptAssignment),
    releaseOfInformation: text(d.releaseOfInformation) || 'Y',
    assignmentOfBenefits: d.assignmentOfBenefits == null ? true : Boolean(d.assignmentOfBenefits),
    patientSignatureOnFile: d.patientSignatureOnFile == null ? true : Boolean(d.patientSignatureOnFile),
    insuredSignatureOnFile: d.insuredSignatureOnFile == null ? true : Boolean(d.insuredSignatureOnFile),
    claimNote: text(d.claimNote),
    claimFrequencyCode: text(d.claimFrequencyCode) || '1',
    mammographyCertNumber: text(d.mammographyCertNumber),
    serviceAuthorizationException: text(d.serviceAuthorizationException),
    attachmentControlNumber: text(d.attachmentControlNumber),
    attachmentReportType: text(d.attachmentReportType),
    attachmentTransmission: text(d.attachmentTransmission),
    claimAdditionalPayment: payments.rows[0] || null,
    payments
  }
}

/** Build the complete ClaimAdditionalInfo model (condition + additional info + optional payment). */
export function buildClaimAdditionalInfoPayload(values, claimId, { paymentForm, insuranceId, payerName } = {}) {
  const existingPayment = values.claimAdditionalPayment || null
  const payment = paymentForm ? {
    claimProcedureId: Number(paymentForm.claimProcedureId) || 0,
    payerType: text(paymentForm.payerType) || 'Primary',
    insuranceId: text(paymentForm.payerType) === 'Patient' ? 0 : Number(insuranceId ?? values.insuranceId) || 0,
    payerName: text(paymentForm.payerType) === 'Patient' ? 'Patient' : text(payerName || values.insuranceName),
    paymentDate: paymentForm.paymentDate || todayIso(),
    postedDate: new Date().toISOString(),
    paymentMethod: text(paymentForm.paymentMethod) || 'Manual',
    checkNumber: text(paymentForm.checkNumber),
    amountPaid: number(paymentForm.amountPaid),
    allowedAmount: number(paymentForm.allowedAmount),
    deductible: number(paymentForm.deductible),
    coinsurance: number(paymentForm.coinsurance),
    copay: number(paymentForm.copay),
    adjustmentAmount: number(paymentForm.adjustmentAmount),
    adjustmentGroup: text(paymentForm.adjustmentGroup),
    adjustmentReasonCode: text(paymentForm.adjustmentReasonCode),
    remarkCode: text(paymentForm.remarkCode),
    source: 'Manual',
    eraFileId: 0,
    note: text(paymentForm.note)
  } : existingPayment
  const paymentDate = value => value ? dateTime(toIsoDate(value)) : null
  const id = Number(values.additionalInfoId || values.conditionId) || 0
  return {
    id,
    claimId: Number(claimId) || 0,
    referringQualifier: text(values.referringQualifier),
    additionalClaimInfo: text(values.e_claimnote),
    outsideLab: Boolean(values.outsideLab),
    outsideLabCharges: values.outsideLab ? number(values.outsideLabCharges) : 0,
    resubmissionCode: text(values.submit_rea),
    originalReferenceNumber: text(values.claim_code),
    priorAuthorizationNumber: text(values.prior_auth),
    referralNumber: text(values.referralNumber),
    cliaNumber: text(values.cliaNumber),
    patientAccountNumber: text(values.patientAccountNumber),
    acceptAssignment: values.acceptassignment !== false,
    releaseOfInformation: text(values.releaseOfInformation) || 'Y',
    assignmentOfBenefits: values.assignmentOfBenefits !== false,
    patientSignatureOnFile: values.patientSignatureOnFile !== false,
    insuredSignatureOnFile: values.insuredSignatureOnFile !== false,
    claimNote: text(values.claimNote),
    claimFrequencyCode: text(values.claimFrequencyCode) || '1',
    mammographyCertNumber: text(values.mammographyCertNumber),
    serviceAuthorizationException: text(values.serviceAuthorizationException),
    attachmentControlNumber: text(values.attachmentControlNumber),
    attachmentReportType: text(values.attachmentReportType),
    attachmentTransmission: text(values.attachmentTransmission),
    conditionEmployment: Boolean(values.conditionEmployment),
    conditionAutoAccident: Boolean(values.conditionAutoAccident),
    autoAccidentState: values.conditionAutoAccident ? text(values.autoAccidentState) : '',
    conditionOther: Boolean(values.conditionOther),
    accidentDate: paymentDate(values.accidentDate),
    currentIllnessDate: paymentDate(values.currentIllnessDate),
    currentIllnessQualifier: text(values.currentIllnessQualifier),
    otherDate: paymentDate(values.otherDate),
    otherDateQualifier: text(values.otherDateQualifier),
    unableToWorkFrom: paymentDate(values.fromdate),
    unableToWorkTo: paymentDate(values.todate),
    hospitalizedFrom: paymentDate(values.hospitalizedFrom),
    hospitalizedTo: paymentDate(values.throughdate),
    initialTreatmentDate: paymentDate(values.initialTreatmentDate),
    lastSeenDate: paymentDate(values.lastSeenDate),
    disabilityFrom: paymentDate(values.disabilityFrom),
    disabilityTo: paymentDate(values.disabilityTo),
    hours: text(values.hours) ? number(values.hours) : null,
    pregnancyIndicator: Boolean(values.pregnancyIndicator),
    delayReasonCode: text(values.delayReasonCode),
    claimProcedureId: payment ? Number(payment.claimProcedureId) || 0 : null,
    payerType: payment ? text(payment.payerType) : null,
    insuranceId: payment ? Number(payment.insuranceId) || 0 : null,
    payerName: payment ? text(payment.payerName) : null,
    paymentDate: payment ? paymentDate(payment.paymentDate) : null,
    postedDate: payment ? payment.postedDate || null : null,
    paymentMethod: payment ? text(payment.paymentMethod) : null,
    checkNumber: payment ? text(payment.checkNumber) : null,
    amountPaid: payment ? number(payment.amountPaid) : null,
    allowedAmount: payment ? number(payment.allowedAmount) : null,
    deductible: payment ? number(payment.deductible) : null,
    coinsurance: payment ? number(payment.coinsurance) : null,
    copay: payment ? number(payment.copay) : null,
    adjustmentAmount: payment ? number(payment.adjustmentAmount) : null,
    adjustmentGroup: payment ? text(payment.adjustmentGroup) : null,
    adjustmentReasonCode: payment ? text(payment.adjustmentReasonCode) : null,
    remarkCode: payment ? text(payment.remarkCode) : null,
    source: payment ? text(payment.source) || 'Manual' : null,
    eraFileId: payment ? Number(payment.eraFileId) || 0 : null,
    note: payment ? text(payment.note) : null
  }
}

export function emptyPayment() {
  return { claimProcedureId: '', payerType: 'Primary', paymentDate: todayIso(), paymentMethod: 'ERA', checkNumber: '', amountPaid: '', allowedAmount: '', deductible: '', coinsurance: '', copay: '', adjustmentAmount: '', adjustmentGroup: '', adjustmentReasonCode: '', remarkCode: '', note: '' }
}

export function validatePayment(form) {
  const errors = {}
  if (!(number(form.amountPaid) > 0) && !(number(form.adjustmentAmount) > 0)) errors.amountPaid = 'Enter an amount paid or an adjustment'
  for (const key of ['amountPaid', 'allowedAmount', 'deductible', 'coinsurance', 'copay', 'adjustmentAmount']) if (text(form[key]) && !Number.isFinite(Number(form[key]))) errors[key] = 'Must be numeric'
  if (!text(form.paymentDate)) errors.paymentDate = 'Payment date required'
  else if (form.paymentDate > todayIso()) errors.paymentDate = 'Cannot be in the future'
  if (number(form.adjustmentAmount) > 0 && !text(form.adjustmentGroup)) errors.adjustmentGroup = 'Group required with an adjustment'
  return errors
}

export const scrubSummary = issues => ({ errors: issues.filter(i => i.level === 'error').length, warnings: issues.filter(i => i.level === 'warn').length })

/* ------------------------------------------------------------------------ */
/* CSV export                                                                */
/* ------------------------------------------------------------------------ */

const escapeCsv = value => {
  if (value === null || value === undefined) return ''
  const str = String(value)
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

export function buildClaimsCsv(rows) {
  const lines = [EXPORT_COLUMNS.map(([label]) => escapeCsv(label)).join(',')]
  for (const row of rows) lines.push(EXPORT_COLUMNS.map(([, pick]) => escapeCsv(pick(row))).join(','))
  // BOM so Excel reads UTF-8; CRLF line endings.
  return `\uFEFF${lines.join('\r\n')}`
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 200)
}
