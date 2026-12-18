/**
 * claimsApi.js — every Claims request, through the shared `apiFetch`.
 * ----------------------------------------------------------------------------
 * `apiFetch` adds the bearer token, the CSRF header on writes, the one-shot
 * refresh on 401, and never surfaces server bodies. This file only knows the
 * paths and the payload shapes, and turns responses into tidy objects.
 */
import { apiFetch, withRefreshRetry, ApiError } from '../../services/apiFetch'
import { getApiBase } from '../../services/apiConfig'
import { authStorage } from '../../services/authStorage'
import { ENDPOINTS } from './constants'
import {
  buildSearchPayload,
  normalizeBillingRules,
  normalizeClaimAdditionalInfo,
  normalizeClaimDetail,
  normalizeClaimList,
  normalizeClaimPage,
  normalizeDiagnoses,
  normalizeBillingProviders,
  normalizeReferringProviders,
  normalizeFacilities,
  normalizePatientHits,
  normalizePayers,
  normalizePatientCoverage,
  normalizePrimaryInsurance,
  normalizeProcedures
} from './claimsHelpers'

const post = (path, body, signal) => apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}), signal })
const get = (path, signal) => apiFetch(path, { method: 'GET', signal })

const positiveId = value => {
  const id = Number(String(value ?? '').trim())
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

/* ------------------------------- claims --------------------------------- */

/** Server-paged search → `{ rows, totalRecords, pageNumber, pageSize, totalPages, from, to }`. */
export async function searchClaims(filters = {}, signal) {
  const payload = buildSearchPayload(filters)
  const raw = await post(ENDPOINTS.search, payload, signal)
  return normalizeClaimPage(raw, payload)
}

export async function getClaimById(id, signal) {
  const claimId = positiveId(id)
  if (!claimId) throw new ApiError(404)
  const raw = await post(ENDPOINTS.byId, { id: claimId }, signal)
  return normalizeClaimDetail(raw)
}

/**
 * Save a claim. `readyToSubmit: true` → `AddClaims?readyTosubmit=true`, which
 * is how "Save & submit" hands the claim to the clearinghouse queue.
 */
export async function saveClaim(payload, { readyToSubmit = false, signal } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(400)
  const path = readyToSubmit ? `${ENDPOINTS.save}?readyTosubmit=true` : ENDPOINTS.save
  return post(path, payload, signal)
}

/**
 * Server-side scrub (payer rules). Swagger declares `GET /Claims/scrubClaim`
 * with a `claims` body; browsers cannot send a GET body, so this goes as POST
 * (ASP.NET binds the body either way). Response is normalised to the same
 * `{ level, text, hint, section }` shape as the client-side scrubber.
 */
export async function scrubClaim(payload, signal) {
  const raw = await post(ENDPOINTS.scrub, payload, signal)
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.issues) ? raw.issues : []
  return list
    .map(item => {
      if (typeof item === 'string') return { level: 'error', text: item, hint: '', section: '' }
      const severity = String(item.severity ?? item.level ?? item.type ?? 'error').toLowerCase()
      return {
        level: severity.startsWith('warn') ? 'warn' : 'error',
        text: String(item.message ?? item.text ?? item.description ?? '').trim(),
        hint: String(item.hint ?? item.rule ?? item.ruleName ?? '').trim(),
        section: String(item.section ?? item.field ?? '').trim(),
        source: 'payer'
      }
    })
    .filter(issue => issue.text)
}

/* ------------------------- workflow (new endpoints) ---------------------- */

export const lockClaim = ({ id, locked }, signal) => post(ENDPOINTS.lock, { id: positiveId(id), locked: Boolean(locked) }, signal)
export const holdClaim = ({ id, onHold, reason = '' }, signal) => post(ENDPOINTS.hold, { id: positiveId(id), onHold: Boolean(onHold), reason: String(reason ?? '').trim() }, signal)
export const assignClaim = ({ id, assignedToUserId }, signal) => post(ENDPOINTS.assign, { id: positiveId(id), assignedToUserId: Number(assignedToUserId) || 0 }, signal)
export const cloneClaim = (id, signal) => post(ENDPOINTS.clone, { id: positiveId(id) }, signal)
export const voidClaim = (id, signal) => post(ENDPOINTS.void, { id: positiveId(id) }, signal)
export const addClaimNote = ({ claimId, note, type = 'General' }, signal) => post(ENDPOINTS.addNote, { claimId: positiveId(claimId), note: String(note ?? '').trim(), type: String(type ?? 'General') }, signal)

/** Explicit audit display allowlist. Never retain the entire claim snapshot.
 * Patient/demographic/clinical fields, identifiers and free-text notes are excluded.
 * Changes below are snapshot differences, NOT server-verified action attribution.
 */
export const CLAIM_LOG_FIELDS = Object.freeze({
  claimStatus: 'Claim status',
  scrubStatus: 'Scrub status',
  scrubErrorCount: 'Scrub errors',
  scrubWarningCount: 'Scrub warnings',
  scrubbedDate: 'Last scrubbed',
  isLocked: 'Locked',
  onHold: 'On hold',
  donotsend: 'Do not send claim',
  inactive: 'Inactive',
  acceptassignment: 'Accept assignment',
  assignmentOfBenefits: 'Assignment of benefits',
  useDateRange: 'Use date range',
  totalCharges: 'Total charges',
  amountPaid: 'Amount paid',
  outsideLab: 'Outside lab',
  outsideLabCharges: 'Outside lab charges'
})
const LOG_BOOLEAN_FIELDS = new Set(['isLocked', 'onHold', 'donotsend', 'inactive', 'acceptassignment', 'assignmentOfBenefits', 'useDateRange', 'outsideLab'])
const LOG_NUMBER_FIELDS = new Set(['scrubErrorCount', 'scrubWarningCount', 'totalCharges', 'amountPaid', 'outsideLabCharges'])
const LOG_STATUSES = new Set(['Pending', 'Submitted', 'Accepted', 'Rejected', 'Denied', 'Partially Paid', 'Paid', 'Void'])
const LOG_SCRUB_STATUSES = new Set(['clean', 'error', 'errors', 'warning', 'warnings', 'not scrubbed', 'notscrubbed', 'pending'])
const LOG_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})?$/

function logDate(value) {
  return typeof value === 'string' && value.length <= 40 && LOG_DATE.test(value) && Number.isFinite(Date.parse(value)) ? value : ''
}

function logSnapshot(item) {
  const snapshot = {}
  for (const key of Object.keys(CLAIM_LOG_FIELDS)) {
    if (!Object.hasOwn(item, key)) continue
    const value = item[key]
    if (value === null) { snapshot[key] = null; continue }
    if (LOG_BOOLEAN_FIELDS.has(key) && typeof value === 'boolean') snapshot[key] = value
    else if (LOG_NUMBER_FIELDS.has(key) && typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      if (!key.endsWith('Count') || (Number.isSafeInteger(value) && value >= 0)) snapshot[key] = value
    } else if (key === 'claimStatus' && LOG_STATUSES.has(value)) snapshot[key] = value
    else if (key === 'scrubStatus' && typeof value === 'string' && LOG_SCRUB_STATUSES.has(value.toLowerCase())) snapshot[key] = value
    else if (key === 'scrubbedDate' && logDate(value)) snapshot[key] = value
  }
  return snapshot
}

/** POST the existing three-field contract. No speculative server-side filters. */
export async function getClaimLogs({ claimId, pageNumber = 1, pageSize = 20 } = {}, signal) {
  const id = positiveId(claimId)
  const page = positiveId(pageNumber)
  const size = positiveId(pageSize)
  if (!page || !size || size > 100) throw new ApiError(400)
  if (!id) return { logs: [], totalRecords: 0, pageNumber: 1, pageSize: size, totalPages: 0 }
  const raw = await post(ENDPOINTS.logs, { claimId: id, pageNumber: page, pageSize: size }, signal)
  // The endpoint wraps its paged result in `claimLogs`; keep direct results compatible.
  const wrapped = raw !== null && typeof raw === 'object' && !Array.isArray(raw) && Object.hasOwn(raw, 'claimLogs')
  const result = wrapped ? raw.claimLogs : raw
  if (wrapped && (!result || typeof result !== 'object' || Array.isArray(result))) throw new ApiError(502)
  const list = Array.isArray(result) ? result : result?.data
  if (!Array.isArray(list) || list.length > size) throw new ApiError(502)
  const ids = new Set()
  const logs = list.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ApiError(502)
    const logId = positiveId(item.id)
    // Reject mismatched claim responses instead of exposing another claim's history.
    if (!logId || ids.has(logId) || positiveId(item.claimId) !== id) throw new ApiError(502)
    ids.add(logId)
    const operation = typeof item.operationName === 'string' ? item.operationName.trim().toUpperCase() : ''
    const userName = item.userName === null || item.userName === undefined ? null
      : typeof item.userName === 'string' ? item.userName.trim().slice(0, 160) || null : null
    return {
      id: logId,
      claimId: id,
      userName,
      user: userName,
      operation: /^[A-Z][A-Z0-9_-]{0,31}$/.test(operation) ? operation : 'EVENT',
      when: logDate(item.operationDate),
      snapshot: logSnapshot(item)
    }
  })
  const totalRecords = Array.isArray(result) ? logs.length : Number(result.totalRecords)
  const responsePage = Array.isArray(result) ? page : Number(result.pageNumber)
  const responseSize = Array.isArray(result) ? size : Number(result.pageSize)
  const totalPages = Array.isArray(result) ? Math.ceil(totalRecords / size) : Number(result.totalPages)
  if (!Number.isSafeInteger(totalRecords) || totalRecords < logs.length || responsePage !== page || responseSize !== size ||
      !Number.isSafeInteger(totalPages) || totalPages < 0 || totalPages !== Math.ceil(totalRecords / size)) throw new ApiError(502)
  return { logs, totalRecords, pageNumber: page, pageSize: size, totalPages }
}

/** `GET /Claims/{id}/activity` → `[{ when, what, who, type }]` newest first (shape read defensively). */
export async function getClaimActivity(id, signal) {
  const claimId = positiveId(id)
  if (!claimId) return []
  const raw = await get(`${ENDPOINTS.activity}/${claimId}/activity`, signal)
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.items) ? raw.items : []
  return list
    .map(item => ({
      id: item.id ?? null,
      when: item.createdDate ?? item.date ?? item.timestamp ?? item.when ?? '',
      what: String(item.description ?? item.message ?? item.action ?? item.note ?? item.event ?? '').trim(),
      who: String(item.userName ?? item.createdBy ?? item.user ?? item.by ?? '').trim(),
      type: String(item.type ?? item.activityType ?? item.eventType ?? '').trim()
    }))
    .filter(item => item.what || item.type)
    .sort((a, b) => String(b.when).localeCompare(String(a.when)))
}

/* -------- combined Condition · Additional Info · Payment record -------- */

/** POST GetClaimAdditionalInfo { id: claimId } → combined form state. */
export async function getClaimAdditionalInfo(claimId, signal) {
  const id = positiveId(claimId)
  if (!id) return {}
  try {
    return normalizeClaimAdditionalInfo(await post(ENDPOINTS.additionalGet, { id }, signal))
  } catch (error) {
    // A claim with no combined row may be represented as 404 by this endpoint.
    if (error?.status === 404) return {}
    throw error
  }
}
/** POST AddClaimAdditionalInfo — the combined ClaimAdditionalInfo model. */
export const saveClaimAdditionalInfo = (payload, signal) => post(ENDPOINTS.additionalSave, payload, signal)

export const getClaimNotes = (claimId, signal) => get(`${ENDPOINTS.claimNotes}?claimid=${positiveId(claimId)}`, signal)
export const getBatchesByClaim = (claimId, signal) => get(`${ENDPOINTS.batchesByClaim}?claimId=${positiveId(claimId)}`, signal)

/* ----------------------------- eligibility ------------------------------ */

/** Previous eligibility checks for a patient → newest first. */
export async function getEligibilityHistory(patientId, signal) {
  const id = positiveId(patientId)
  if (!id) return []
  const raw = await post(ENDPOINTS.eligibilityByPatient, { pId: id }, signal)
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : raw && typeof raw === 'object' ? [raw] : []
  return list
    .map(item => ({
      id: Number(item.id ?? item.patientEligibilityId) || 0,
      checkedOn: item.createdDate ?? item.requestDate ?? item.checkedOn ?? '',
      status: String(item.status ?? item.eligibilityStatus ?? item.result ?? '').trim(),
      payer: String(item.payerName ?? item.insurance ?? item.payer ?? '').trim(),
      planName: String(item.planName ?? '').trim(),
      raw: item
    }))
    .sort((a, b) => String(b.checkedOn).localeCompare(String(a.checkedOn)))
}

/** Benefit detail for one eligibility check (coverage, copay, deductible, OOP). */
export async function getEligibilityBenefits(patientEligibilityId, signal) {
  const id = positiveId(patientEligibilityId)
  if (!id) return null
  return post(ENDPOINTS.eligibilityBenefits, { patientEligibilityId: id }, signal)
}

/** Fire a 270 request. `dto` is a `RequestEligDto` built by `buildEligibilityRequest`. */
export const sendEligibilityRequest = (dto, signal) => post(ENDPOINTS.eligibilitySend, dto, signal)

/** Permanently delete a claim by its ID. */
export async function deleteClaim(id, signal) {
  const claimId = positiveId(id)
  if (!claimId) throw new ApiError(404)
  return post(ENDPOINTS.delete, { id: claimId }, signal)
}

/* ------------------------------- lookups -------------------------------- */

/* Facilities and Procedures lists are POST + paged now (same contract the
   Facilities / Procedures pages use): { pageNumber, pageSize, ...filters }.
   The dialog needs the whole register for its dropdowns, so one big page. */
const LOOKUP_PAGE_SIZE = 1000
export const getFacilities = signal =>
  post(ENDPOINTS.facilities, { pageNumber: 1, pageSize: LOOKUP_PAGE_SIZE, name: '', npi: '' }, signal).then(normalizeFacilities)
export const getDiagnoses = signal => get(ENDPOINTS.diagnoses, signal).then(normalizeDiagnoses)
export const getProcedures = signal =>
  post(ENDPOINTS.procedures, { pageNumber: 1, pageSize: LOOKUP_PAGE_SIZE, code: '', description: '' }, signal).then(normalizeProcedures)
/* Payer list — POST now, like every other list endpoint. The filters go in the
   body: no name filters, and `inActive: false` so the dropdown only offers
   plans that can actually be billed — never inactive ones. */
export const getPayers = signal =>
  post(ENDPOINTS.insuranceList, { planName: '', payerName: '', inActive: false }, signal).then(
    normalizePayers
  )

/** Billing providers — `POST /Providers/getBillingProviderList { name }` ('' = all). */
export const getBillingProviders = (name = '', signal) =>
  post(ENDPOINTS.billingProviders, { name: String(name || '').trim() }, signal).then(normalizeBillingProviders)

/** Referring providers — `POST /Providers/getReferringProviderList { name }` ('' = all). */
export const getReferringProviders = (name = '', signal) =>
  post(ENDPOINTS.referringProviders, { name: String(name || '').trim() }, signal).then(normalizeReferringProviders)

/** Payer typeahead — same list call with the typed text as the `payerName` filter. */
export const searchPayers = (term, signal) =>
  post(ENDPOINTS.insuranceList, { planName: '', payerName: String(term || '').trim(), inActive: false }, signal).then(normalizePayers)

/** Patient search — `GET /Patient/GetPatientList?firstName=` (the same call the Messages module uses). */
export async function searchPatients(term, signal) {
  const clean = String(term ?? '').trim().slice(0, 60)
  if (!clean) return []
  const raw = await get(`${ENDPOINTS.patientSearch}?firstName=${encodeURIComponent(clean)}`, signal)
  return normalizePatientHits(raw)
}
export const searchPatientsByLastName = searchPatients

/**
 * Billing rules for one procedure code on the patient's insurance plan.
 *   POST /BillingRules/GetBillingRules  { insuranceId, cptCode }
 * `insuranceId` is the *plan* id from the patient card (`Insurance.id`, e.g.
 * 1020) — never the patient-insurance row id (e.g. 33). `cptCode` is the code
 * picked on the procedure line.
 */
export async function getBillingRules({ insuranceId, cptCode } = {}, signal) {
  const owner = positiveId(insuranceId)
  const code = String(cptCode ?? '').trim()
  if (!owner || !code) return []

  const raw = await post(ENDPOINTS.billingRules, { insuranceId: owner, cptCode: code }, signal)
  return normalizeBillingRules(raw)
}

/** Patient insurance on file by coverage type: `POST getPatientInsuranceByid { patientid, type }` — type = 'Primary' | 'Secondary' | 'Other'. */
export async function getPatientInsurance(patientId, type = 'Primary', signal) {
  const id = positiveId(patientId)
  if (!id) return null
  const raw = await post(ENDPOINTS.patientInsurance, { patientid: id, type }, signal)
  return normalizePatientCoverage(raw)
}

export async function getPrimaryInsurance(patientId, signal) {
  const id = positiveId(patientId)
  if (!id) return normalizePrimaryInsurance(null)
  const raw = await post(ENDPOINTS.patientInsurance, { patientid: id, type: 'Primary' }, signal)
  return normalizePrimaryInsurance(raw)
}

/* ------------------------------- batches -------------------------------- */

/** True when a batch result is the raw X12 837 content rather than a file path. */
export const isEdiContent = value => typeof value === 'string' && /^\s*ISA\*/.test(value)

export async function generateBatch(claimIds, signal) {
  const ids = (claimIds || []).map(positiveId).filter(Boolean)
  if (!ids.length) throw new ApiError(400)
  const result = await post(ENDPOINTS.generateBatch, ids, signal)
  /* The API sometimes answers 200 with a plain refusal, e.g.
     "providerId is not billing provider". A real result is a file path/URL
     or a per-patient list — anything else is surfaced as an error. */
  if (typeof result === 'string') {
    /* Success answers: the X12 837 content itself ("ISA*00*…~IEA*…~") or a file path/URL. */
    const isEdi = /^\s*ISA\*/.test(result)
    const looksLikeFile = isEdi || /[\\/]|\.(837|txt|edi|zip|x12)$/i.test(result)
    if (!looksLikeFile) {
      const error = new ApiError(422)
      error.serverMessage = result.trim()
      throw error
    }
  }
  if (result === null || result === undefined) {
    const error = new ApiError(502)
    error.serverMessage = 'The server returned no batch details.'
    throw error
  }
  return result
}

export async function uploadBatch(batchUrl, signal) {
  const query = new URLSearchParams({ batchURL: String(batchUrl ?? '') }).toString()
  return apiFetch(`${ENDPOINTS.uploadBatch}?${query}`, { method: 'POST', body: 'null', signal })
}

/** The batch file itself — a blob, so it goes through fetch directly (same headers). */
export async function downloadBatch(path, signal) {
  const query = new URLSearchParams({ path: String(path ?? '') }).toString()
  const send = () => {
    const token = authStorage.getAccessToken()
    return fetch(`${getApiBase()}${ENDPOINTS.downloadBatch}?${query}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal
    })
  }
  let response
  try {
    response = await withRefreshRetry(send)
  } catch (error) {
    if (error?.isConfigurationError) throw error
    throw new ApiError(0)
  }
  if (!response.ok) throw new ApiError(response.status)
  return response.blob()
}

export const claimsApi = {
  searchClaims,
  getClaimById,
  saveClaim,
  scrubClaim,
  deleteClaim,
  getClaimNotes,
  getBatchesByClaim,
  lockClaim,
  holdClaim,
  assignClaim,
  cloneClaim,
  voidClaim,
  addClaimNote,
  getClaimActivity,
  getClaimLogs,
  getClaimAdditionalInfo,
  saveClaimAdditionalInfo,
  getEligibilityHistory,
  getEligibilityBenefits,
  sendEligibilityRequest,
  getFacilities,
  getDiagnoses,
  getProcedures,
  getBillingProviders,
  getReferringProviders,
  getPayers,
  searchPayers,
  searchPatients,
  searchPatientsByLastName,
  getPatientInsurance,
  getPrimaryInsurance,
  getBillingRules,
  generateBatch,
  isEdiContent,
  uploadBatch,
  downloadBatch
}

export default claimsApi
