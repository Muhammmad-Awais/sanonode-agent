/**
 * proceduresApi.js — every Procedures request, through the shared `apiFetch`
 * (bearer token, CSRF on writes, one-shot refresh on 401, no raw bodies).
 */
import { apiFetch, ApiError } from '../../services/apiFetch'
import { ENDPOINTS, LIMITS } from './constants'
import { buildStatusPayload, normalizeProcedureDetail, normalizeProcedureList, normalizeProcedurePage } from './proceduresHelpers'

const get = (path, signal) => apiFetch(path, { method: 'GET', signal })
const post = (path, body, signal) => apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}), signal })
const positiveId = value => {
  const id = Number(String(value ?? '').trim())
  return Number.isSafeInteger(id) && id > 0 && id <= LIMITS.ID_MAX ? id : 0
}

/** The page sizes the footer offers; anything else falls back to 10. */
export const PROCEDURE_PAGE_SIZES = [10, 50, 100]
export const DEFAULT_PROCEDURE_PAGE_SIZE = 10

const toPageNumber = value => {
  const number = Math.trunc(Number(value) || 1)
  return Math.max(1, Math.min(number, 1_000_000))
}
const toPageSize = value => (PROCEDURE_PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_PROCEDURE_PAGE_SIZE)

/**
 * One page — GET /Procedures/GetProceduresList?pageNumber=&pageSize=
 *
 * The query string is built with URLSearchParams and appended to the path, the
 * same way getProcedureById passes `?id=`. The page's counts come back from the
 * server, so the footer never counts the rows it can see.
 */
export async function getProceduresList(filters = {}, signal) {
  // Tolerate the previous call shape getProceduresList(signal).
  if (filters && typeof filters.aborted === 'boolean' && signal === undefined) {
    signal = filters
    filters = {}
  }
  const source = filters && typeof filters === 'object' ? filters : {}
  const params = new URLSearchParams({
    pageNumber: String(toPageNumber(source.pageNumber)),
    pageSize: String(toPageSize(source.pageSize)),
  })
  return normalizeProcedurePage(await get(`${ENDPOINTS.list}?${params.toString()}`, signal))
}

/** GET /Procedures/getProceduresById?id= */
export async function getProcedureById(id, signal) {
  const procedureId = positiveId(id)
  if (!procedureId) throw new ApiError(404)
  const record = normalizeProcedureDetail(await get(`${ENDPOINTS.byId}?id=${procedureId}`, signal))
  if (!record) throw new ApiError(404)
  return record
}

/** POST /Procedures/AddProcedures — id 0 adds, id > 0 edits. */
export async function saveProcedure(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(400)
  return post(ENDPOINTS.save, payload, signal)
}

/** Status change = load the full record and save it again with `inActive` flipped. */
export async function setProcedureStatus(id, active, signal) {
  const current = await getProcedureById(id, signal)
  return saveProcedure(buildStatusPayload(current, active), signal)
}

export const proceduresApi = { getProceduresList, getProcedureById, saveProcedure, setProcedureStatus }
export default proceduresApi