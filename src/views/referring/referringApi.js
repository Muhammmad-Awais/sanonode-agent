/*
 * referringApi.js — Referring module's API layer, wired to the dedicated
 * Referring endpoints (Swagger: SanoNodeApis /api/Providers).
 * COPY TO: src/views/Referring/referringApi.js
 *
 * Auth/CSRF/error handling are IDENTICAL to providerApi.js; only the three
 * core routes differ — list/byId/save now hit getReferringProvidersList,
 * getReferringProvidersById and AddEditReferringProviders. The fourth
 * endpoint, getReferringProviderList({ name }), is the name-search lookup,
 * exported (and on the facade) for future dropdown use.
 */
import { authStorage } from '../../services/authStorage'
import {
  reportSessionExpired,
  withRefreshRetry,
  ensureTokenReady,
  ensureCsrfToken,
} from '../../services/apiFetch'

/* ── endpoints ─────────────────────────────────────────────────────────── */

const ENDPOINTS = {
  list: '/Providers/getReferringProvidersList',
  byId: '/Providers/getReferringProvidersById',
  save: '/Providers/AddEditReferringProviders',
  byName: '/Providers/getReferringProviderList',
  practices: '/Practice/getPracticeList',
}

/* ── error class ───────────────────────────────────────────────────────── */

export class ProviderApiError extends Error {
  constructor(status, correlationId, context = 'Provider', serverMessage = '') {
    super(serverMessage || messageFor(status, context))
    this.name = 'ProviderApiError'
    this.status = status
    this.correlationId = correlationId || ''
    this.serverMessage = serverMessage || ''
  }
}

function messageFor(status, context) {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return "You don't have permission to do that."
  if (status === 404) return `${context} was not found.`
  if (status === 409) return 'That record already exists.'
  if (status === 400 || status === 422) return 'Some details are invalid. Please check and try again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'The service is unavailable. Please try again later.'
  return 'Something went wrong. Please try again.'
}

const configurationError = (context = 'Provider') => new ProviderApiError(503, '', context)

/* ── API base URL resolution ───────────────────────────────────────────── */

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env?.VITE_PROVIDER_API_URL,
  import.meta.env?.VITE_API_URL,
  import.meta.env?.VITE_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_BASE_URL,
  import.meta.env?.NEXT_PUBLIC_API_URL,
  import.meta.env?.NEXT_PUBLIC_API
)

function getApiBase() {
  const raw = API_URL
  if (!raw) throw configurationError()

  if (raw.startsWith('/')) {
    if (!import.meta.env?.DEV) throw configurationError()
    const prefix = raw.replace(/\/+$/, '')
    if (prefix && !/^(\/[A-Za-z0-9_-]+)+$/.test(prefix)) throw configurationError()
    const origin = globalThis.location?.origin || ''
    const secure = /^https:\/\/[^\s/?#]+$/.test(origin)
    const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    if (!secure && !loopback) throw configurationError()
    return `${origin}${prefix}`
  }

  let url
  try { url = new URL(raw) } catch { throw configurationError() }

  if (url.search || url.hash || url.username || url.password) throw configurationError()
  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) throw configurationError()

  const isLocalDev = import.meta.env?.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError()
  }

  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

/* ── runtime hooks ─────────────────────────────────────────────────────── */

const runtime = {
  getAccessToken: null,
  getCsrfToken: null,
  invalidateCsrf: null,
  onUnauthorized: null,
}

export function configureProvidersApi(options = {}) {
  for (const key of Object.keys(runtime)) {
    if (Object.prototype.hasOwnProperty.call(options, key)) {
      runtime[key] = typeof options[key] === 'function' ? options[key] : null
    }
  }
}

function readAccessToken() {
  try {
    const fromHook = runtime.getAccessToken?.()
    if (fromHook) return String(fromHook)
  } catch {}
  try { return authStorage?.getAccessToken?.() || '' } catch { return '' }
}

/* ── CSRF single-flight ────────────────────────────────────────────────── */

let csrfToken = ''
let csrfMustRefresh = false
let csrfPending = null

export function resetProvidersApiSession() {
  csrfToken = ''
  csrfMustRefresh = false
  csrfPending = null
}

async function fetchCsrf() {
  csrfMustRefresh = false
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) {
      csrfToken = String(fromHook)
      return csrfToken
    }
  } catch {}
  try {
    csrfToken = (await ensureCsrfToken()) || authStorage?.getCsrfToken?.() || ''
  } catch { csrfToken = '' }
  return csrfToken
}

async function resolveCsrf() {
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) return String(fromHook)
  } catch {}
  if (csrfToken && !csrfMustRefresh) return csrfToken
  if (!csrfPending) {
    csrfPending = fetchCsrf().finally(() => { csrfPending = null })
  }
  return csrfPending
}

function correlationFrom(response) {
  const raw = response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
  return /^[A-Za-z0-9._-]{8,128}$/.test(raw) ? raw : ''
}

function buildHeaders(csrf, hasBody) {
  const headers = { Accept: 'application/json' }
  if (hasBody) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-TOKEN'] = csrf
  const accessToken = readAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

const compliance = { requireNoStore: false, noStoreMissing: false }

export function setRequireNoStore(required) { compliance.requireNoStore = Boolean(required) }
export function getComplianceWarnings() { return { noStoreMissing: compliance.noStoreMissing } }

function noteNoStore(response) {
  const header = response?.headers?.get?.('cache-control') || ''
  const ok = /(?:^|,)\s*no-store\s*(?:,|$)/i.test(header)
  if (ok) return
  compliance.noStoreMissing = true
  if (compliance.requireNoStore) throw new ProviderApiError(500, '', 'Provider')
}

/* ── the request ───────────────────────────────────────────────────────── */

async function request(path, { method = 'POST', body, signal, context = 'Provider' } = {}) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[?#\s]/.test(path)) {
    throw configurationError(context)
  }

  const base = getApiBase()
  const hasBody = method !== 'GET'
  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = (csrf) =>
    fetch(`${base}${path}`, {
      method,
      mode: 'cors',
      headers: buildHeaders(csrf, hasBody),
      ...(hasBody ? { body: JSON.stringify(body ?? {}) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    })

  let csrf = await resolveCsrf()
  let response
  try {
    response = await withRefreshRetry(() => send(csrf), { signal })
    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try { runtime.invalidateCsrf?.() } catch {}
      const retryToken = await resolveCsrf()
      if (retryToken) {
        csrf = retryToken
        response = await send(csrf)
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.status === 401) throw error
    const wrapped = new ProviderApiError(504, '', context)
    wrapped.cause = error
    throw wrapped
  }

  if (!response.ok && response.status === 401) {
    const error = new ProviderApiError(401, correlationFrom(response), context)
    reportSessionExpired()
    try { runtime.onUnauthorized?.(error) } catch {}
    throw error
  }

  /* Read the body BEFORE throwing so the API's own reason reaches the UI. */
  if (!response.ok) {
    throw new ProviderApiError(
      response.status,
      correlationFrom(response),
      context,
      readServerMessage(await safeText(response))
    )
  }

  noteNoStore(response)
  if (response.status === 204) return null
  try { return await response.json() } catch { return null }
}

/* ── server message helpers ────────────────────────────────────────────── */

async function safeText(response) {
  try { return await response.text() } catch { return '' }
}

/**
 * AddEditProviders answers a business error as a JSON *string* —
 *   "Same Provider already exists."   (quotes included)
 * Other endpoints use { message } / { Message } / { error } or plain text.
 * Returns a trimmed sentence without the JSON quotes, or '' when unusable.
 */
export function readServerMessage(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  try {
    const json = JSON.parse(raw)
    if (typeof json === 'string') return json.trim()
    if (json && typeof json === 'object') {
      const m = json.message ?? json.Message ?? json.error ?? json.title ?? ''
      return typeof m === 'string' ? m.trim() : ''
    }
    return ''
  } catch {
    return raw.replace(/^"|"$/g, '').trim() // plain text
  }
}

/**
 * Some backends return HTTP 200 with the *error text* as the body
 * (e.g. 200 → "Same Provider already exists."). Detect that so the UI does
 * not show a green "Provider saved." for a save that did not happen.
 */
export function responseLooksLikeError(response) {
  const text =
    typeof response === 'string'
      ? response
      : typeof response?.message === 'string' && Object.keys(response).length === 1
        ? response.message
        : ''
  return /already exist|not found|invalid|failed|error|not allowed|denied|duplicate/i.test(text) ? text.trim() : ''
}

/* ── Helpers ───────────────────────────────────────────────────────────── */

function toIdOrZero(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

function toDateInput(v) {
  if (!v) return ''
  const s = String(v).trim()

  // Treat DOB/hire date as calendar dates, not instants. Handle ISO first, then
  // parse common US date-only responses explicitly so UTC offsets cannot move
  // January 1 to December 31 of the previous year.
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return validCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const us = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:$|[ T])/)
  if (us) return validCalendarDate(Number(us[3]), Number(us[1]), Number(us[2]))

  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return validCalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

function validCalendarDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) return ''

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function unwrapList(res) {
  if (!res) return []
  /* The Referring endpoints answer in their own envelope (the Swagger spec
     declares no response schema), so recognise every shape seen so far —
     including a double-encoded JSON string — before giving up with []. */
  if (typeof res === 'string') {
    try { return unwrapList(JSON.parse(res)) } catch { return [] }
  }
  if (Array.isArray(res)) return res
  const KEYS = [
    'data', 'result', 'results', 'items', 'rows', 'list', 'records',
    'providers', 'practices', 'referringProviders', 'referringProviderList',
    'model', 'payload',
  ]
  for (const key of KEYS) if (Array.isArray(res[key])) return res[key]
  // one level deeper: { data: { list: [...] } }
  for (const key of ['data', 'result', 'results', 'model', 'payload']) {
    const inner = res[key]
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      for (const k of KEYS) if (Array.isArray(inner[k])) return inner[k]
    }
  }
  // last resort: the first array on the envelope, then one level down —
  // better than blanking the table when the server adds a new key.
  for (const v of Object.values(res)) if (Array.isArray(v)) return v
  for (const v of Object.values(res)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const v2 of Object.values(v)) if (Array.isArray(v2)) return v2
    }
  }
  return []
}

function normalizeProvider(data = {}) {
  /* The Referring list rows may carry a single `name` instead of
     firstName/lastName, and different id/flag/phone keys — accept them all so
     the table renders and Edit/Delete get a real id. */
  let firstName = data.firstName ?? data.FirstName ?? ''
  let lastName = data.lastName ?? data.LastName ?? ''
  const singleName = data.name ?? data.providerName ?? data.fullName ?? ''
  if (!firstName && !lastName && singleName) {
    const parts = String(singleName).trim().split(/\s+/)
    firstName = parts[0] || ''
    lastName = parts.slice(1).join(' ') || ''
  }
  return {
    // Keep the source record available for full-payload operations such as the
    // AddEditProviders soft-delete call; the visible table uses normalized fields.
    _rawRecord: data,
    id: data.id ?? data.Id ?? data.providerId ?? data.referringProviderId ?? 0,
    practiceId: data.practiceId ?? data.practiceID ?? 0,
    inactive: !!(data.inactive ?? data.isInactive ?? data.isActive === false),
    firstName,
    middleInitial: data.middleName ?? data.middleInitial ?? '',
    lastName,
    name: singleName,
    dateOfBirth: toDateInput(data.dateOfBirth ?? data.dOB),
    gender: data.gender ?? '',
    ssn: data.ssn ?? '',
    phoneNumber: data.phoneNumber ?? data.phone ?? '',
    emailAddress: data.emailAddress ?? data.email ?? '',
    address: data.address ?? '',
    city: data.city ?? '',
    state: data.state ?? '',
    zipCode: data.zipCode ?? data.zip ?? '',
    aptUnit: data.aptUnit ?? data.apartmentUnit ?? '',
    type: data.type ?? '',
    positionTitle: data.positionTitle ?? '',
    hireDate: toDateInput(data.hireDate),
    caregiverType: data.caregiverType ?? '',
    typeOfLicense: data.typeOfLicense ?? '',
    licenseNumber: data.licenseNumber ?? '',
    stateRegistrationId: data.stateRegistrationId ?? '',
    nPI: data.nPI ?? data.NPI ?? data.npi ?? '',
    taxonomy: data.taxonomy ?? '',
    deaNumber: data.deaNumber ?? data.deAno ?? '',
    taxID: data.taxID ?? data.taxId ?? '',
    billingSupervisor: data.billingSupervisor ?? '',
    clinicalSupervisor: data.clinicalSupervisor ?? data.clinical ?? '',
  }
}

const PROVIDER_PAGE_SIZES = [10, 50, 100]

function toPageNumber(value) {
  const number = Math.trunc(Number(value) || 1)
  return Math.max(1, Math.min(number, 1_000_000))
}

function toPageSize(value) {
  const number = Number(value)
  return PROVIDER_PAGE_SIZES.includes(number) ? number : 10
}

function buildListBody(filters = {}) {
  const source = filters && typeof filters === 'object' ? filters : {}
  const rawPracticeId = source.practiceId ?? source.PracticeId ?? source.practiceID ?? source.practice ?? ''
  const parsedPracticeId = Number(rawPracticeId)
  const practiceId = Number.isSafeInteger(parsedPracticeId) && parsedPracticeId > 0 ? parsedPracticeId : 0
  const rawId = String(source.id ?? source.Id ?? '').trim()
  const parsedId = Number(rawId)
  const npiDigits = String(source.nPI ?? source.npi ?? '').replace(/\D/g, '')

  /* The filter bar has ONE "Full Name" box; the endpoint still takes two
     fields. Everything before the first space is the first name, everything
     after it is the last name — so "adnan khan" becomes firstName=adnan,
     lastName=khan, and "adnan ali khan" keeps "ali khan" as the surname
     instead of dropping the middle name. When no Full Name is supplied the
     separate firstName / lastName fields are still honoured, so a caller that
     uses the two-box form keeps working. */
  const fullName = String(source.fullName ?? '').trim().replace(/\s+/g, ' ')
  const nameParts = fullName ? fullName.split(' ') : []
  const firstName = fullName ? (nameParts[0] || '') : String(source.firstName ?? '').trim()
  const lastName = fullName ? nameParts.slice(1).join(' ') : String(source.lastName ?? '').trim()

  const body = {
    practiceId,
    firstName,
    lastName,
    licenseType: String(source.licenseType ?? '').trim(),
    status: String(source.status ?? 'all').trim().toLowerCase() || 'all',
    pageNumber: toPageNumber(source.pageNumber),
    pageSize: toPageSize(source.pageSize),
  }

  /* Preserve the existing Provider ID and NPI search fields without changing
     the filter UI. The endpoint may ignore these if its deployed contract does
     not support them; pagination metadata remains server-authored. */
  if (rawId && rawId !== '0' && Number.isSafeInteger(parsedId) && parsedId > 0) body.id = parsedId
  if (npiDigits) body.nPI = npiDigits

  return body
}

/* ── public endpoint functions ─────────────────────────────────────────── */

export async function getProvidersList(filters = {}, signal) {
  let actualFilters = filters
  let actualSignal = signal

  if (filters && typeof filters === 'object') {
    if ('queryKey' in filters) {
      actualFilters = filters.queryKey?.[2] || {}
      actualSignal = filters.signal
    } else if ('aborted' in filters || filters instanceof AbortSignal) {
      actualSignal = filters
      actualFilters = {}
    }
  }

  const body = buildListBody(actualFilters)

  const raw = await request(ENDPOINTS.list, {
    body,
    signal: actualSignal,
    context: 'ProviderList',
  })

  const rows = unwrapList(raw).map(normalizeProvider)
  const meta = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const pageSize = toPageSize(meta.pageSize ?? meta.PageSize ?? body.pageSize)
  const pageNumber = toPageNumber(meta.pageNumber ?? meta.PageNumber ?? body.pageNumber)
  const totalRecordsValue = Number(meta.totalRecords ?? meta.TotalRecords ?? meta.totalCount ?? meta.TotalCount)
  const totalRecords = Number.isFinite(totalRecordsValue) && totalRecordsValue >= 0 ? totalRecordsValue : rows.length
  const totalPagesValue = Number(meta.totalPages ?? meta.TotalPages)
  const totalPages = Number.isFinite(totalPagesValue) && totalPagesValue > 0
    ? Math.ceil(totalPagesValue)
    : Math.max(1, Math.ceil(totalRecords / pageSize))
  const from = rows.length && totalRecords ? (pageNumber - 1) * pageSize + 1 : 0
  const to = from ? Math.min(totalRecords, from + rows.length - 1) : 0

  return { rows, pageNumber, pageSize, totalRecords, totalPages, from, to }
}

export async function getProviderById(id, signal) {
  const providerId = toIdOrZero(id)
  if (providerId <= 0) throw configurationError('Provider')

  const raw = await request(ENDPOINTS.byId, {
    body: { id: providerId },
    signal,
    context: 'Provider',
  })
  const unwrapped = raw && typeof raw === 'object' && raw.data ? raw.data : raw
  return { raw: unwrapped, normalized: normalizeProvider(unwrapped) }
}

/** Name-search lookup — POST /Providers/getReferringProviderList ({ name }).
    Returns the mapped rows (dropdown-friendly); adjust if a caller needs
    the pagination envelope instead. */
export async function getReferringProviderList(name = '', signal) {
  const search =
    typeof name === 'object' && name !== null ? String(name.name ?? '') : String(name ?? '')
  const raw = await request(ENDPOINTS.byName, {
    body: { name: search },
    signal,
    context: 'ReferringProviderList',
  })
  return unwrapList(raw).map(normalizeProvider)
}

export async function saveProvider(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw configurationError('Provider')
  }
  return request(ENDPOINTS.save, { body: payload, signal, context: 'Provider' })
}

const isMaskedValue = value => typeof value === 'string' && /[*•]/.test(value)

/* ── the AddEditProviders payload ─────────────────────────────────────────
   `POST /Providers/AddEditProviders` is the ONLY write endpoint: it creates,
   updates and soft-deletes. There is no delete route, so a delete has to send
   a complete record with `isDeleted: true`.

   "Complete" is the important word. The endpoint is an upsert — any key the
   payload leaves out is written back empty, so forwarding whatever the detail
   call happened to return is not safe: one renamed field and the provider's
   phone number is gone. The shape below is spelled out key by key from the
   API contract, in the contract's own casing (`nPI`, `deAno`, `taxID`,
   `dateOfBirth`), and every value is looked up case-insensitively with the
   aliases the service is known to use. */

const DELETE_PAYLOAD_KEYS = [
  'id', 'practiceId', 'externalID', 'firstName', 'middleName', 'lastName',
  'phoneNumber', 'inactive', 'isDeleted', 'isBillingProvider', 'positionTitle',
  'address', 'emailAddress', 'zipCode', 'city', 'state', 'createdBy',
  'createdDate', 'updatedBy', 'updatedDate', 'gender', 'typeOfLicense',
  'deAno', 'clinical', 'hireDate', 'billingSupervisor', 'clinicalSupervisor',
  'type', 'fax', 'taxID', 'nPI', 'licenseNumber', 'ssn', 'taxonomy', 'aptUnit',
  'dateOfBirth', 'practice', 'stateRegistrationId', 'caregiverType',
  'providerStatus',
]

const DELETE_ALIASES = {
  externalID: ['externalId'],
  middleName: ['middleInitial'],
  phoneNumber: ['phoneNo', 'phone'],
  isBillingProvider: ['billingProvider'],
  deAno: ['deaNumber', 'deaNo'],
  clinical: ['clinicalSupervisorName'],
  taxID: ['taxId'],
  nPI: ['npi', 'npiNumber'],
  aptUnit: ['apartmentUnit'],
  dateOfBirth: ['dob', 'dOB'],
  practice: ['practiceName'],
}

const DELETE_NUMBER_KEYS = new Set(['id', 'practiceId'])
const DELETE_BOOLEAN_KEYS = new Set(['inactive', 'isDeleted', 'isBillingProvider'])
const DELETE_DATE_KEYS = new Set(['createdDate', 'updatedDate', 'hireDate', 'dateOfBirth'])

function readSame(source, key, aliases = []) {
  const wanted = [key, ...aliases].map(name => name.toLowerCase())
  for (const [sourceKey, value] of Object.entries(source || {})) {
    if (!wanted.includes(sourceKey.toLowerCase())) continue
    if (value !== null && value !== undefined && value !== '') return value
  }
  return undefined
}

/* Timestamps are echoed back, never re-computed. `new Date('2026-11-23T07:09:02')`
   is parsed in the BROWSER's zone, so `toISOString()` would move a 00:00 date of
   birth back a day for anyone east of UTC — the exact class of bug `toDateInput`
   was written to avoid. Any value that already looks like a date or timestamp is
   passed through untouched; only odd formats get normalised, and then as
   calendar dates. */
function toIsoDateTime(value) {
  if (value === null || value === undefined || value === '' || isMaskedValue(value)) return null
  const text = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T00:00:00.000Z`
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) return text
  const calendar = toDateInput(text)
  return calendar ? `${calendar}T00:00:00.000Z` : null
}

function buildSoftDeletePayload(record, id) {
  const payload = {}

  for (const key of DELETE_PAYLOAD_KEYS) {
    const value = readSame(record, key, DELETE_ALIASES[key])

    if (DELETE_NUMBER_KEYS.has(key)) {
      const number = Number(value)
      payload[key] = Number.isSafeInteger(number) && number > 0 ? number : 0
    } else if (DELETE_BOOLEAN_KEYS.has(key)) {
      payload[key] = Boolean(value)
    } else if (DELETE_DATE_KEYS.has(key)) {
      payload[key] = toIsoDateTime(value)
    } else {
      payload[key] = value === undefined ? '' : String(value)
    }
  }

  payload.id = id
  payload.isDeleted = true
  /* Both flags, because the list endpoint filters on `inactive` as well as
     `isDeleted`: with only `isDeleted` the row can answer 200 and still sit in
     the register. This matches the payload the API documents. */
  payload.inactive = true

  return payload
}

const DOB_KEYS = ['dateOfBirth', 'dOB', 'DOB']

function readDob(record) {
  for (const key of DOB_KEYS) {
    const value = record?.[key]
    if (value !== null && value !== undefined && value !== '') return value
  }
  return ''
}

/* How much of the contract the record covers — counted as KEYS PRESENT, not as
   keys with values. That distinction matters: a real provider can legitimately
   have twenty empty fields (a fresh or test record), and scoring those as a
   "thin row" would send every delete down the read-first path for no reason.
   A projection is different: it simply does not contain the keys at all. */
function countProvidedFields(record) {
  const present = Object.keys(record || {}).map(key => key.toLowerCase())
  let provided = 0

  for (const key of DELETE_PAYLOAD_KEYS) {
    const wanted = [key, ...(DELETE_ALIASES[key] || [])].map(name => name.toLowerCase())
    if (wanted.some(name => present.includes(name))) provided += 1
  }

  return provided
}

const SAFE_ROW_COVERAGE = 20

/** Soft-delete through the AddEditProviders upsert. */
export async function deleteProvider(provider, signal) {
  const id = toIdOrZero(provider?.id ?? provider?.Id ?? provider)
  if (id <= 0) throw configurationError('Provider')

  /* One request, not two. The register row already carries the record (that is
     what `_rawRecord` is kept for), so the soft delete posts it straight back
     instead of re-reading the provider first.

     The detail call is not gone, it is conditional — it only runs when the row
     cannot support a safe upsert: too few fields to rebuild the payload, or a
     masked date of birth that would otherwise be written back as null. In the
     normal case the trash click produces exactly one request. */
  let record = provider && typeof provider === 'object' ? provider._rawRecord : null
  const covered = record ? countProvidedFields(record) : 0
  const thinRow = !record || covered < SAFE_ROW_COVERAGE
  const maskedDob = Boolean(record) && isMaskedValue(readDob(record))

  if (thinRow || maskedDob) {
    try {
      console.warn(
        `[provider] row ${id} cannot be soft-deleted safely (${covered}/40 fields${maskedDob ? ', masked DOB' : ''}) — reading the full record first`
      )
    } catch {}
    const detail = await getProviderById(id, signal)
    if (!detail?.raw || typeof detail.raw !== 'object' || Array.isArray(detail.raw)) {
      throw new ProviderApiError(404, '', 'Provider')
    }
    record = detail.raw
  }

  const payload = buildSoftDeletePayload(record, id)

  /* dateOfBirth is the one field that must not be guessed: the upsert writes
     back exactly what it is given, so a masked value would replace the real
     date. */
  if (!payload.dateOfBirth) {
    const recoveredDob = toDateInput(readDob(record))
    if (recoveredDob) {
      payload.dateOfBirth = `${recoveredDob}T00:00:00.000Z`
    } else if (isMaskedValue(readDob(record))) {
      throw new ProviderApiError(
        422,
        '',
        'Provider',
        'The API masked this provider’s date of birth, so the full update cannot be sent safely. The API must return the full DOB or provide an ID-only soft-delete endpoint.'
      )
    }
  }

  return saveProvider(payload, signal)
}

/** Page size for the Practice dropdown — ONE constant, used by every practice read. */
export const PRACTICE_LIST_PAGE_SIZE = 100

/** Stop chasing pages past this point (100 × 100 = 10,000 practices). */
const PRACTICE_MAX_PAGES = 100

/** POST /Practice/getPracticeList — always { inactive:false, name:'', pageNumber:1, pageSize:100 }. */
export async function getPracticeList(signal) {
  const raw = await request(ENDPOINTS.practices, {
    body: { inactive: false, name: '', pageNumber: 1, pageSize: PRACTICE_LIST_PAGE_SIZE },
    signal,
    context: 'Practice'
  })
  return unwrapList(raw)
}

/**
 * POST /Practice/getPracticeList — ONE PAGE, with the envelope intact.
 *
 * Same endpoint and the same fixed body as getPracticeList(), but it keeps
 * { totalRecords, pageNumber, pageSize, totalPages, hasNextPage } so the caller
 * knows whether to ask for another page. getPracticeList() stays exactly as it
 * was (a flat array) for every existing caller.
 *
 *   getPracticeListPage({ pageNumber: 2 })
 *     → { items, pageNumber, pageSize, totalRecords, totalPages, hasNextPage }
 */
export async function getPracticeListPage({ pageNumber = 1, pageSize = PRACTICE_LIST_PAGE_SIZE } = {}, signal) {
  const wantedPage = Math.max(1, Math.trunc(Number(pageNumber) || 1))
  const wantedSize = Math.max(1, Math.trunc(Number(pageSize) || PRACTICE_LIST_PAGE_SIZE))

  const raw = await request(ENDPOINTS.practices, {
    body: { inactive: false, name: '', pageNumber: wantedPage, pageSize: wantedSize },
    signal,
    context: 'Practice'
  })

  const items = unwrapList(raw)

  /* The counts may sit on the payload or one level down ({ data: { … } }). */
  const envelope =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw)
      : {}

  const responsePage = Number(envelope.pageNumber) || wantedPage
  const responseSize = Number(envelope.pageSize) || wantedSize
  const totalPages = Number(envelope.totalPages) || 0
  const totalRecords = Number(envelope.totalRecords)

  /* Prefer the server's own flag; fall back to the page maths; if neither is
     available, a full page means "there is probably another one". */
  const hasNextPage =
    typeof envelope.hasNextPage === 'boolean'
      ? envelope.hasNextPage
      : totalPages
        ? responsePage < totalPages
        : items.length >= responseSize

  return {
    items,
    pageNumber: responsePage,
    pageSize: responseSize,
    totalRecords: Number.isFinite(totalRecords) && totalRecords >= 0 ? totalRecords : items.length,
    totalPages,
    hasNextPage
  }
}

/**
 * POST /Practice/getPracticeList — the WHOLE list, in one promise.
 *
 * The dropdown shows every practice at once (no infinite scroll, no scroll
 * handler on the control). A single request cannot be trusted to return
 * everything — the server may cap `pageSize`, and the old one-page-of-100
 * version silently hid every practice past #100, which then could not even be
 * selected. So this walks the pages for the caller:
 *
 *   page 1 comes back complete / last  → done, exactly ONE request
 *   page 1 says hasNextPage             → page 2, 3, … follow automatically
 *
 * The caller sees one flat array, de-duplicated by id (a re-fetch can repeat a
 * row). `signal` aborts the walk, so leaving the page cancels the rest.
 * PRACTICE_MAX_PAGES is a hard stop so a broken envelope can never loop.
 */
export async function getPracticeListAll(signal) {
  const seen = new Set()
  const out = []

  for (let pageNumber = 1; pageNumber <= PRACTICE_MAX_PAGES; pageNumber += 1) {
    const page = await getPracticeListPage({ pageNumber, pageSize: PRACTICE_LIST_PAGE_SIZE }, signal)
    const items = page?.items ?? []

    /* nothing on this page: stop, even if the envelope still claims a next one */
    if (items.length === 0) break

    for (const practice of items) {
      const id =
        practice?.id ?? practice?.practiceId ?? practice?.value ??
        practice?.Id ?? practice?.PracticeId
      const key = id === undefined || id === null || id === '' ? `i${out.length}` : String(id)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(practice)
    }

    if (!page?.hasNextPage) break
  }

  return out
}

/* ── exported API object ───────────────────────────────────────────────── */

export const providersApi = {
  getPracticeListPage,
  getPracticeListAll,
  getProvidersList,
  getProviderById,
  getReferringProviderList,
  saveProvider,
  deleteProvider,
  getPracticeList,
  configure: configureProvidersApi,
  resetSession: resetProvidersApiSession,
  setRequireNoStore,
  getComplianceWarnings,
  endpoints: ENDPOINTS,
}

export default providersApi
