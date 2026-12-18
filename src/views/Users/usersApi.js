import { apiFetch } from '../../services/apiFetch'
import { ENDPOINTS } from './constants'
import {
  buildUserPracticePayload,
  buildUserPayload,
  buildUserQuery,
  normalizePractice,
  normalizeProvider,
  normalizeRole,
  normalizeUser,
  normalizeUserPage,
  normalizeUserPractices,
  toArray,
  unwrap
} from './usersHelpers'

/**
 * Users + UserPractices, on top of the app's one transport.
 *
 *   services/apiFetch.js already does what every screen needs and what this
 *   module used to re-implement: bearer token from authStorage on EVERY request,
 *   X-CSRF-TOKEN on writes, a silent refresh before the token expires, one CSRF
 *   replay after a 403, `credentials: include`, `no-store`, and a 401 that
 *   reports the expired session exactly once. Nothing auth-related belongs here.
 *
 *   Errors arrive as ApiError, which carries only `status` (0 = network) — so
 *   the copy the user sees is ours (see errors.js), never a server body.
 *
 * Spec notes that shape this file:
 *   • deleteUser takes the id as a QUERY parameter, not a body.
 *   • userRegistration saves both create and update, and replaces the whole
 *     record, so callers load before they save.
 *   • getUserById declares no 200 schema — the response is normalised defensively.
 *   • There is no delete verb for a practice link: removal is `inactive: true`.
 */

const request = (path, { method = 'POST', body, signal } = {}) =>
  apiFetch(path, {
    method,
    signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })

/* ── Users ────────────────────────────────────────────────────────────────── */

/**
 * POST /Users/getUsers — ONE page of users.
 * Returns { rows, pageNumber, pageSize, totalRecords, totalPages, from, to }.
 */
export async function getUsers(filters = {}, signal) {
  const body = buildUserQuery(filters)
  const payload = await request(ENDPOINTS.list, { body, signal })
  return normalizeUserPage(payload, body)
}

/** POST /Users/getUserById — the full record, safe to edit and re-post. */
export async function getUserById(id, signal) {
  const payload = await request(ENDPOINTS.byId, { body: { id: Number(id) || 0 }, signal })
  const user = normalizeUser(unwrap(payload))
  if (!user || !user.id) {
    const error = new Error('That user could not be found. Refresh the list and try again.')
    error.status = 404
    throw error
  }
  // No practice fallback here: the edit dialog loads links through
  // useUserPractices (one POST /UserPractices/getUserPractices). Fetching them
  // again from inside getUserById produced a duplicate call on every open.
  return user
}

/**
 * POST /Users/userRegistration — for BOTH verbs.
 *
 * The endpoint takes the whole `User` body and reads `id`: absent or 0 creates,
 * a real id updates. `/Users/updateUser` is no longer called from this screen;
 * splitting the two meant two payload rules for one form, and the password rule
 * in particular behaved differently depending on which one ran.
 *
 * The password rule lives in buildUserPayload: a new user always carries one (in
 * the clear), an edit carries one only when it was typed.
 */
export async function saveUser(form, signal) {
  const body = buildUserPayload(form)
  const isEdit = Boolean(body.id)
  const payload = await request(ENDPOINTS.register, { body, signal })
  const saved = normalizeUser(unwrap(payload))
  return {
    ...form,
    ...(saved || {}),
    id: saved?.id || body.id,
    fullName: saved?.fullName || body.fullName,
    userName: saved?.userName || body.userName,
    email: saved?.email || body.email,
    contactNo: saved?.contactNo || body.contactNo,
    active: body.inActive === false ? true : Boolean(saved?.active),
    password: '',
    confirmPassword: ''
  }
}

/** POST /Users/deleteUser?id= — a soft delete: the account is deactivated. */
export async function deleteUser(id, signal) {
  return request(`${ENDPOINTS.remove}?id=${encodeURIComponent(Number(id) || 0)}`, { signal })
}

/** Reversal of the soft delete: load the record, flip the flag, save it whole. */
/**
 * POST /Users/userActivation { id, inActive } — the only call the Active /
 * Inactive toggle makes. Nothing else is sent, nothing is loaded first.
 * Delete is a different verb (/Users/deleteUser) and stays separate.
 */
export async function setUserActivation(id, active, signal) {
  const userId = Number(id) || 0
  if (!userId) throw Object.assign(new Error('That user could not be found. Refresh the list and try again.'), { status: 404 })
  const payload = await request(ENDPOINTS.activation, { body: { id: userId, inActive: active === false }, signal })
  const saved = normalizeUser(unwrap(payload))
  return { ...(saved || {}), id: saved?.id || userId, active: Boolean(active) }
}

export const reactivateUser = (id, signal) => setUserActivation(id, true, signal)
export const deactivateUser = (id, signal) => setUserActivation(id, false, signal)

/* ── UserPractices ────────────────────────────────────────────────────────── */

/** POST /UserPractices/getUserPractices — the practices linked to one user. */
export async function getUserPractices(userId, signal) {
  const payload = await request(ENDPOINTS.userPractices, {
    body: { userId: Number(userId) || 0 },
    signal
  })
  return normalizeUserPractices(payload)
}

/** POST /UserPractices/addUserPractices — id 0 links, an existing id updates. */
export async function saveUserPractice(link, { userId = 0, inactive = false } = {}, signal) {
  const payload = await request(ENDPOINTS.addUserPractice, {
    body: buildUserPracticePayload(link, { userId, inactive }),
    signal
  })
  return payload
}

/** There is no delete verb for a link, so removal is the soft-delete path. */
export const removeUserPractice = (link, userId, signal) =>
  saveUserPractice(link, { userId, inactive: true }, signal)

export const restoreUserPractice = (link, userId, signal) =>
  saveUserPractice(link, { userId, inactive: false }, signal)

/* ── lookups used by the Practice tab ─────────────────────────────────────── */

/**
 * POST /Module/Roles with `{ practiceId }` — the roles configured for THAT
 * practice, and nothing else.
 *
 * No /Module/GetRoles call is made from here: the practice-scoped list is the
 * only thing the Practice access tab needs, and a cross-practice list would let
 * a role from another practice be saved against this one. An empty result is a
 * real answer ("no roles configured yet"), so it is returned as-is rather than
 * being replaced by a wider list.
 */
export async function getRoles(practiceId, signal) {
  const id = Number(practiceId) || 0
  if (!id) return []
  const payload = await request(ENDPOINTS.practiceRoles, { body: { practiceId: id }, signal })
  return toArray(payload).map(normalizeRole).filter(Boolean)
}

/** POST /Providers/getProviders for one practice. */
export async function getProviders(practiceId, signal) {
  if (!practiceId) return []
  const payload = await request(ENDPOINTS.providers, { body: { practiceId: Number(practiceId) }, signal })
  return toArray(payload).map(normalizeProvider).filter(Boolean)
}

/** Page size sent to /Practice/getPracticeList — the select has no paging. */
export const PRACTICE_LIST_PAGE_SIZE = 100

/**
 * POST /Practice/getPracticeList — called SEPARATELY for the Practice access
 * tab (not the app-wide practice cache). Always `{ inactive: false, name: '' }`
 * plus `pageNumber: 1, pageSize: 100`, because the select shows everything at
 * once. The paged envelope `{ totalRecords, pageNumber, …, data: [...] }` is
 * unwrapped by toArray; rows become `{ id, label: practiceName }`.
 */
export async function getPractices(signal) {
  const payload = await request(ENDPOINTS.practiceList, {
    body: { inactive: false, name: '', pageNumber: 1, pageSize: PRACTICE_LIST_PAGE_SIZE },
    signal
  })
  return toArray(payload).map(normalizePractice).filter(Boolean)
}

export const usersApi = {
  getUsers,
  getUserById,
  saveUser,
  deleteUser,
  reactivateUser,
  deactivateUser,
  setUserActivation,
  getUserPractices,
  saveUserPractice,
  removeUserPractice,
  restoreUserPractice,
  getRoles,
  getProviders,
  getPractices
}

export default usersApi
