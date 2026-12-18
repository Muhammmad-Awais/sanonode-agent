import { authStorage } from '../../services/authStorage'
import { reportSessionExpired, ensureCsrfToken, ensureTokenReady, withRefreshRetry } from '../../services/apiFetch'
import { getApiBase } from '../../services/apiConfig'
import { ENDPOINTS, LIMITS, SECRET_FIELDS } from './constants'
import { buildPracticeListPayload, withoutSecrets } from './practiceHelpers'

export class PracticeApiError extends Error {
  constructor(status, correlationId, serverMessage = '') {
    /* The API's own reason wins ("The Practice Already Exists With Same Name"),
       otherwise the status-based copy. */
    super(serverMessage || messageFor(status))
    this.name = 'PracticeApiError'
    this.status = status
    this.correlationId = correlationId || ''
    this.serverMessage = serverMessage || ''
    this.isNetworkError = status === 0
    this.isUnauthorized = status === 401
  }
}

/**
 * addPractice answers a business error as a JSON *string*:
 *   "The Practice Already Exists With Same Name"   (quotes included)
 * Other endpoints use { message } / { Message } / { error } or plain text.
 * Returns a short trimmed sentence without JSON quotes, or ''.
 */
export function readServerMessage(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  let message = ''
  try {
    const json = JSON.parse(raw)
    if (typeof json === 'string') message = json
    else if (json && typeof json === 'object') {
      const m = json.message ?? json.Message ?? json.error ?? json.title
      message = typeof m === 'string' ? m : ''
    }
  } catch {
    message = raw.replace(/^"|"$/g, '')
  }
  message = message.replace(/\s+/g, ' ').trim()
  if (!message || message.length > 200) return ''
  if (/https?:\/\/|exception|stack trace|\.cs:|<\/?[a-z]+>/i.test(message)) return ''
  return message
}

function messageFor(status) {
  if (status === 0) return "We couldn't reach the server. Check your connection and try again."
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return 'Practice was not found.'
  if (status === 409) return 'That practice already exists.'
  if (status === 400 || status === 422) return 'Some details are invalid. Please check and try again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

const readAccessToken = () => authStorage.getAccessToken()

function correlationFrom(response) {
  const raw =
    response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
  return /^[A-Za-z0-9._-]{8,128}$/.test(raw) ? raw : ''
}

async function request(path, { method = 'POST', body, signal, search } = {}) {
  const base = getApiBase()
  const url = `${base}${path}${search ? `?${search}` : ''}`

  await ensureTokenReady(signal, { getToken: readAccessToken })

  const isWrite = method !== 'GET' && method !== 'HEAD'
  const csrf = isWrite ? await ensureCsrfToken().catch(() => '') : ''

  const send = () => {
    const headers = { Accept: 'application/json' }
    if (isWrite) headers['Content-Type'] = 'application/json'

    const token = readAccessToken()
    if (token) headers.Authorization = `Bearer ${token}`

    const requestToken = csrf || authStorage.getCsrfToken()
    if (isWrite && requestToken) headers['X-CSRF-TOKEN'] = requestToken

    return fetch(url, {
      method,
      mode: 'cors',
      headers,
      ...(isWrite ? { body: JSON.stringify(body ?? {}) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })
  }

  let response
  try {

    response = await withRefreshRetry(send, { signal })
  } catch (error) {
    if (error?.name === 'AbortError') throw error

    throw new PracticeApiError(0, '')
  }

  if (response.status === 401) {

    reportSessionExpired()
    throw new PracticeApiError(401, correlationFrom(response))
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '')
    throw new PracticeApiError(response.status, correlationFrom(response), readServerMessage(bodyText))
  }

  if (response.status === 204) return null
  return response.json().catch(() => null)
}

export function getPracticeList(criteria, signal) {
  // Always send the full filter shape — `{ inactive: false, name: '' }` by default.
  const body = buildPracticeListPayload(criteria && typeof criteria === 'object' ? criteria : {})
  return request(ENDPOINTS.list, { method: 'POST', body, signal })
}

export function getPracticeById(practiceId, signal) {
  const id = Number(practiceId)
  if (!Number.isSafeInteger(id) || id <= 0 || id > LIMITS.ID_MAX) {
    throw new PracticeApiError(400, '')
  }

  return request(ENDPOINTS.getById, { method: 'POST', body: { id }, signal })
}

export async function addPractice(payload, signal) {
  if (!payload || typeof payload !== 'object') {
    throw new PracticeApiError(400, '')
  }

  const created = await request(ENDPOINTS.add, { method: 'POST', body: payload, signal })

  return created
}

export async function updatePractice(payload, signal) {
  if (!payload || typeof payload !== 'object') {
    throw new PracticeApiError(400, '')
  }

  const id = Number(payload.id)
  if (!Number.isSafeInteger(id) || id <= 0 || id > LIMITS.ID_MAX) {
    throw new PracticeApiError(400, '')
  }

  if (SECRET_FIELDS.some(field => payload[field] !== undefined)) {
    return request(ENDPOINTS.update, { method: 'POST', body: withoutSecrets(payload), signal })
  }

  return request(ENDPOINTS.update, { method: 'POST', body: payload, signal })
}

function validId(practiceId) {
  const id = Number(practiceId)
  if (!Number.isSafeInteger(id) || id <= 0 || id > LIMITS.ID_MAX) {
    throw new PracticeApiError(400, '')
  }
  return id
}

/**
 * Status flip — POST addPractice { id, inActive: true | false }.
 * `inactive: true` deactivates, `false` reactivates. Nothing else is sent.
 */
export async function setPracticeStatus(practiceId, inactive, signal) {
  const id = validId(practiceId)
  return request(ENDPOINTS.add, {
    method: 'POST',
    body: { id, inActive: inactive === true },
    signal
  })
}

/** Kept for callers that still import it: same as setPracticeStatus(id, true). */
export const deactivatePractice = (practiceId, signal) => setPracticeStatus(practiceId, true, signal)

/** Delete — POST addPractice { id, isDeleted: true }. */
export async function deletePractice(practiceId, signal) {
  const id = validId(practiceId)
  return request(ENDPOINTS.add, {
    method: 'POST',
    body: { id, isDeleted: true },
    signal
  })
}

export function switchPractice(practiceId, signal) {
  const id = Number(practiceId)
  if (!Number.isSafeInteger(id) || id <= 0 || id > LIMITS.ID_MAX) {
    throw new PracticeApiError(400, '')
  }

  return request(ENDPOINTS.switch, { method: 'POST', body: { practiceId: id }, signal })
}

export const __internal = { request, withoutSecrets }

export const practiceApi = {
  getPracticeList,
  getPracticeById,
  addPractice,
  updatePractice,
  deactivatePractice,
  setPracticeStatus,
  deletePractice,
  switchPractice
}

export default practiceApi
