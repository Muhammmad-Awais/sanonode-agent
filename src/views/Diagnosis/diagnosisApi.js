/**
 * diagnosisApi.js — every Diagnosis request, through the shared `apiFetch`
 * (bearer token, CSRF on writes, one-shot refresh on 401, no raw bodies).
 */
import { apiFetch, ApiError } from '../../services/apiFetch'
import { ENDPOINTS, LIMITS } from './constants'
import { buildStatusPayload, normalizeDiagnosisDetail, normalizeDiagnosisList, normalizeDiagnosisPage } from './diagnosisHelpers'

const get = (path, signal) => apiFetch(path, { method: 'GET', signal })
const post = (path, body, signal) => apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}), signal })
const query = params => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    const clean = String(value ?? '').trim()
    if (clean) search.set(key, clean)
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}
const positiveId = value => {
  const id = Number(String(value ?? '').trim())
  return Number.isSafeInteger(id) && id > 0 && id <= LIMITS.ID_MAX ? id : 0
}

/** The page sizes the footer offers; anything else falls back to 10. */
export const DIAGNOSIS_PAGE_SIZES = [10, 50, 100]
export const DEFAULT_DIAGNOSIS_PAGE_SIZE = 10

const toPageNumber = value => {
  const number = Math.trunc(Number(value) || 1)
  return Math.max(1, Math.min(number, 1_000_000))
}
const toPageSize = value => (DIAGNOSIS_PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_DIAGNOSIS_PAGE_SIZE)

/**
 * One page — GET /Diagnosis/getDiagnosis?pageNumber=&pageSize=
 *
 * Returns the envelope { rows, pageNumber, pageSize, totalRecords, totalPages,
 * hasPreviousPage, hasNextPage, from, to }. This is the ONLY diagnosis endpoint
 * that pages; SearchDiagnosis and GetDiagnosisbypatientId still answer whole
 * result sets, which the page slices itself.
 */
export async function getDiagnosisList(filters = {}, signal) {
  // Tolerate the previous call shape getDiagnosisList(signal).
  if (filters && typeof filters.aborted === 'boolean' && signal === undefined) {
    signal = filters
    filters = {}
  }
  const source = filters && typeof filters === 'object' ? filters : {}
  const params = query({
    pageNumber: toPageNumber(source.pageNumber),
    pageSize: toPageSize(source.pageSize),
  })
  return normalizeDiagnosisPage(await get(`${ENDPOINTS.list}${params}`, signal))
}

/** GET /Diagnosis/SearchDiagnosis?Code=&Description= */
export async function searchDiagnosis({ code = '', description = '' } = {}, signal) {
  const params = { Code: String(code).trim().slice(0, LIMITS.CODE_MAX), Description: String(description).trim().slice(0, LIMITS.DESCRIPTION_MAX) }
  /* No criteria: fall back to the plain list. That endpoint pages now, so ask
     for a full page and hand back its rows — searchMode() means this branch is
     unreachable from the page, it is only here so the function stays total. */
  if (!params.Code && !params.Description) {
    const page = await getDiagnosisList({ pageNumber: 1, pageSize: 100 }, signal)
    return page.rows
  }
  return normalizeDiagnosisList(await get(`${ENDPOINTS.search}${query(params)}`, signal))
}

/** GET /Diagnosis/GetDiagnosisbypatientId?patientId= */
export async function getDiagnosisByPatient(patientId, signal) {
  const id = positiveId(patientId)
  if (!id) return []
  return normalizeDiagnosisList(await get(`${ENDPOINTS.byPatient}${query({ patientId: id })}`, signal))
}

/** GET /Diagnosis/getDiagnosisById?Id= */
export async function getDiagnosisById(id, signal) {
  const diagnosisId = positiveId(id)
  if (!diagnosisId) throw new ApiError(404)
  const record = normalizeDiagnosisDetail(await get(`${ENDPOINTS.byId}${query({ Id: diagnosisId })}`, signal))
  if (!record) throw new ApiError(404)
  return record
}

/** POST /Diagnosis/AddEditDiagnosis — id 0 adds, id > 0 edits. */
export async function saveDiagnosis(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(400)
  return post(ENDPOINTS.save, payload, signal)
}

/** Status change = load the full record and save it again with `inActive` flipped. */
export async function setDiagnosisStatus(id, active, signal) {
  const current = await getDiagnosisById(id, signal)
  return saveDiagnosis(buildStatusPayload(current, active), signal)
}

export const diagnosisApi = { getDiagnosisList, searchDiagnosis, getDiagnosisByPatient, getDiagnosisById, saveDiagnosis, setDiagnosisStatus }
export default diagnosisApi
