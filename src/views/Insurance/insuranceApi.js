import { authStorage } from '../../services/authStorage'

import { withRefreshRetry, ensureTokenReady, ensureCsrfToken } from '../../services/apiFetch'
import { BILLING_RULE_ENDPOINTS, ENDPOINTS } from './constants'
import { normalizeInsuranceDetail, normalizeInsuranceList, normalizeInsurancePage } from './insuranceHelpers'

export class InsuranceApiError extends Error {
  constructor(status, correlationId, context = 'Insurance', serverMessage = '', errors = null) {
    super(serverMessage || messageFor(status, context))
    this.name = 'InsuranceApiError'
    this.status = status
    this.correlationId = correlationId || ''
    /* The API's own wording (ProblemDetails title/detail or the first field
       message) and its per-field messages, e.g. { CPTCode: ['…required.'] }. */
    this.serverMessage = serverMessage || ''
    this.errors = errors || null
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

const configurationError = (context = 'Insurance') => new InsuranceApiError(503, '', context)

/* Read whatever the server sent with a failed response, without throwing. */
async function readErrorPayload(response) {
  try {
    const text = await response.text()
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch {
      return { title: text.slice(0, 300) }
    }
  } catch {
    return null
  }
}

/* Per-field messages as a flat { field: 'message' } map. */
function apiFieldErrors(payload) {
  const source = payload?.errors
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null

  const flat = {}
  for (const [key, value] of Object.entries(source)) {
    const message = Array.isArray(value)
      ? value.filter(entry => entry != null && String(entry).trim()).join(' ')
      : String(value ?? '').trim()
    if (message) flat[key] = message
  }
  return Object.keys(flat).length ? flat : null
}

/* The most useful sentence the server wrote: first field message, else detail,
   else message, else title. */
function apiMessage(payload) {
  if (payload == null) return ''

  /* Some endpoints answer with a bare JSON string instead of ProblemDetails —
     e.g. AddEditBillingRule → "Maximum 5 entries allowed for the same CPT Code
     against one Insurance." That text is the whole message, so use it. */
  if (typeof payload === 'string') return payload.trim()
  if (Array.isArray(payload)) {
    return payload.map(entry => (typeof entry === 'string' ? entry : apiMessage(entry))).filter(Boolean).join(' ')
  }
  if (typeof payload !== 'object') return ''

  const fieldMessages = apiFieldErrors(payload)
  const firstFieldMessage = fieldMessages ? Object.values(fieldMessages)[0] : ''
  return firstNonEmpty(
    firstFieldMessage,
    typeof payload.detail === 'string' ? payload.detail : '',
    typeof payload.message === 'string' ? payload.message : '',
    typeof payload.title === 'string' ? payload.title : ''
  )
}

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return ''
}

const API_URL = firstNonEmpty(
  import.meta.env?.VITE_INSURANCE_API_URL,
  import.meta.env?.VITE_PATIENT_API_URL,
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
  try {
    url = new URL(raw)
  } catch {
    throw configurationError()
  }

  if (url.search || url.hash || url.username || url.password) throw configurationError()

  const prefix = url.pathname.replace(/\/+$/, '')
  if (prefix && prefix !== '/' && !/^\/[A-Za-z0-9/_-]+$/.test(prefix)) throw configurationError()

  const isLocalDev =
    import.meta.env?.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url.protocol !== 'https:' && !(isLocalDev && url.protocol === 'http:')) {
    throw configurationError()
  }

  return `${url.origin}${prefix === '/' ? '' : prefix}`
}

const runtime = {
  getAccessToken: null,
  getCsrfToken: null,
  invalidateCsrf: null,
  onUnauthorized: null
}

export function configureInsuranceApi(options = {}) {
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
  } catch {

  }
  try {
    return authStorage?.getAccessToken?.() || ''
  } catch {
    return ''
  }
}

let csrfToken = ''
let csrfMustRefresh = false
let csrfPending = null

export function resetInsuranceApiSession() {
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
  } catch {

  }

  try {
    csrfToken = (await ensureCsrfToken()) || authStorage?.getCsrfToken?.() || ''
  } catch {
    csrfToken = ''
  }
  return csrfToken
}

async function resolveCsrf() {
  try {
    const fromHook = runtime.getCsrfToken?.()
    if (fromHook) return String(fromHook)
  } catch {

  }

  if (csrfToken && !csrfMustRefresh) return csrfToken

  if (!csrfPending) {
    csrfPending = fetchCsrf().finally(() => {
      csrfPending = null
    })
  }
  return csrfPending
}

function correlationFrom(response) {
  const raw =
    response?.headers?.get?.('X-Correlation-Id') || response?.headers?.get?.('X-Request-ID') || ''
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

export function setRequireNoStore(required) {
  compliance.requireNoStore = Boolean(required)
}

export function getComplianceWarnings() {
  return { noStoreMissing: compliance.noStoreMissing }
}

function noteNoStore(response) {
  const header = response?.headers?.get?.('cache-control') || ''
  const ok = /(?:^|,)\s*no-store\s*(?:,|$)/i.test(header)
  if (ok) return
  compliance.noStoreMissing = true
  if (compliance.requireNoStore) throw new InsuranceApiError(500, '', 'Insurance')
}

/** The page sizes the footer offers; anything else falls back to 10. */
export const INSURANCE_PAGE_SIZES = [10, 50, 100]
export const DEFAULT_INSURANCE_PAGE_SIZE = 10

function toPageNumber(value) {
  const number = Math.trunc(Number(value) || 1)
  return Math.max(1, Math.min(number, 1_000_000))
}

function toPageSize(value) {
  const number = Number(value)
  return INSURANCE_PAGE_SIZES.includes(number) ? number : DEFAULT_INSURANCE_PAGE_SIZE
}

/**
 * Build the server-side Insurance list payload using the API's field names.
 * `inActive` is omitted for the "all" status; active/inactive map to a boolean.
 * `pageNumber` / `pageSize` are always sent — the server owns the paging, so a
 * request without them would either answer the whole table or default oddly.
 */
export function buildListBody(filters = {}) {
  const planName = String(filters.planName ?? '').trim()
  const payerName = String(filters.payerName ?? '').trim()

  const body = {
    planName: planName.slice(0, 60),
    payerName: payerName.slice(0, 60),
    pageNumber: toPageNumber(filters.pageNumber),
    pageSize: toPageSize(filters.pageSize),
  }
  if (filters.status === 'active') body.inActive = false
  if (filters.status === 'inactive') body.inActive = true

  return body
}

async function request(path, { method = 'POST', body, query = '', signal, context = 'Insurance' } = {}) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[?#\s]/.test(path)) {
    throw configurationError(context)
  }
  // The only way a query string reaches the URL is through URLSearchParams above.
  if (query && !/^\?[A-Za-z0-9%+=&._-]*$/.test(query)) throw configurationError(context)

  const base = getApiBase()
  const hasBody = method !== 'GET'

  await ensureTokenReady(signal, { getToken: readAccessToken })

  const send = csrf =>
    fetch(`${base}${path}${query}`, {
      method,
      mode: 'cors',
      headers: buildHeaders(csrf, hasBody),
      ...(hasBody ? { body: JSON.stringify(body ?? {}) } : {}),
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal
    })

  let csrf = await resolveCsrf()
  let response

  try {

    response = await withRefreshRetry(() => send(csrf), { signal })

    if (response.status === 403) {
      csrfToken = ''
      csrfMustRefresh = true
      try {
        runtime.invalidateCsrf?.()
      } catch {

      }
      const retryToken = await resolveCsrf()
      if (retryToken) {
        csrf = retryToken
        response = await send(csrf)
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.status === 401) throw error
    throw new InsuranceApiError(504, '', context)
  }

  if (!response.ok && response.status === 401) {
    const error = new InsuranceApiError(401, correlationFrom(response), context)
    try {
      runtime.onUnauthorized?.(error)
    } catch {

    }
    throw error
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response)
    throw new InsuranceApiError(
      response.status,
      correlationFrom(response),
      context,
      apiMessage(payload),
      apiFieldErrors(payload)
    )
  }

  noteNoStore(response)

  if (response.status === 204) return null

  try {
    return await response.json()
  } catch {
    return null
  }
}

/**
 * The list — a *search* AND a page. Pressing Search sends the filters to the
 * server; pressing a page number sends the same filters with a new pageNumber.
 *
 *   getInsuranceList({ planName: 'aetna', status: 'active', pageNumber: 2, pageSize: 10 })
 *   → POST /Insurance/GetInsuranceList
 *     { planName: 'aetna', payerName: '', pageNumber: 2, pageSize: 10, inActive: false }
 *
 * `filters` may be omitted (the first load): empty strings, no `inActive` key
 * (all statuses), page 1 at size 10.
 */
export async function getInsuranceList(filters = {}, signal) {
  // Tolerate the old call shape getInsuranceList(signal).
  if (filters && typeof filters.aborted === 'boolean' && signal === undefined) {
    signal = filters
    filters = {}
  }
  const raw = await request(ENDPOINTS.list, {
    body: buildListBody(filters || {}),
    signal,
    context: 'Insurance'
  })
  /* One page plus the server's counts — { rows, pageNumber, pageSize,
     totalRecords, totalPages, hasPreviousPage, hasNextPage, from, to }. */
  return normalizeInsurancePage(raw)
}

export async function getInsuranceById(id, signal) {
  const insuranceId = Number(String(id ?? '').trim())
  if (!Number.isSafeInteger(insuranceId) || insuranceId <= 0) throw configurationError()

  const raw = await request(ENDPOINTS.byId, { body: { id: insuranceId }, signal, context: 'Insurance' })
  const unwrapped = raw && typeof raw === 'object' && raw.data ? raw.data : raw
  return { raw: unwrapped, normalized: normalizeInsuranceDetail(unwrapped) }
}

export async function saveInsurance(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw configurationError('Insurance')
  }
  return request(ENDPOINTS.add, { body: payload, signal, context: 'Insurance' })
}

/**
 * Delete a plan.
 *
 *   POST /Insurance/deleteInsurance   body { id: 1016 }
 *
 * The endpoint was changed from GET to POST on the server and now takes the id
 * in the JSON body.
 */
export async function deleteInsurance(id, signal) {
  const insuranceId = Number(String(id ?? '').trim())
  if (!Number.isSafeInteger(insuranceId) || insuranceId <= 0) throw configurationError('Insurance')

  return request(ENDPOINTS.delete, {
    body: { id: insuranceId },
    signal,
    context: 'Insurance'
  })
}

const billingRuleBool = value => value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true'
const billingRuleText = value => value == null ? '' : String(value)
const billingRuleNumber = value => {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function normalizeBillingRule(raw) {
  let item = Array.isArray(raw) ? raw[0] : raw
  if (Array.isArray(item?.data)) item = item.data[0]
  else if (item?.data && typeof item.data === 'object') item = item.data
  if (!item || typeof item !== 'object') return null
  return {
    id: billingRuleNumber(item.id ?? item.Id),
    practiceId: billingRuleNumber(item.practiceId ?? item.PracticeId),
    insuranceId: billingRuleNumber(item.insuranceId ?? item.InsuranceId),
    cptCode: billingRuleText(item.cptCode ?? item.CPTCode),
    mod1: billingRuleText(item.mod1 ?? item.Mod1),
    mod2: billingRuleText(item.mod2 ?? item.Mod2),
    mod3: billingRuleText(item.mod3 ?? item.Mod3),
    mod4: billingRuleText(item.mod4 ?? item.Mod4),
    inActive: billingRuleBool(item.inActive ?? item.InActive),
    isauthorizationrequired: billingRuleBool(item.isauthorizationrequired ?? item.isAuthorizationRequired),
    units: billingRuleNumber(item.units ?? item.Units),
    icd: billingRuleText(item.icd ?? item.ICD),
    drugcode: billingRuleText(item.drugcode ?? item.drugCode ?? item.DrugCode),
    createdDate: billingRuleText(item.createdDate ?? item.CreatedDate),
    updatedDate: billingRuleText(item.updatedDate ?? item.UpdatedDate),
    createdBy: billingRuleText(item.createdBy ?? item.CreatedBy),
    updatedBy: billingRuleText(item.updatedBy ?? item.UpdatedBy),
    ruleType: billingRuleText(item.ruleType ?? item.RuleType),
    ruleName: billingRuleText(item.ruleName ?? item.RuleName),
    description: billingRuleText(item.description ?? item.Description),
    isdeleted: billingRuleBool(item.isdeleted ?? item.isDeleted ?? item.IsDeleted),
  }
}

function billingRuleRows(raw) {
  const candidates = [raw, raw?.data, raw?.items, raw?.records, raw?.result, raw?.billingRules, raw?.data?.items, raw?.data?.records, raw?.data?.result, raw?.data?.data, raw?.result?.data]
  const list = candidates.find(Array.isArray) || []
  return list.map(normalizeBillingRule).filter(Boolean)
}

export async function getBillingRules(insuranceId, signal) {
  const id = Number(insuranceId)
  if (!Number.isSafeInteger(id) || id <= 0) return []
  const raw = await request(BILLING_RULE_ENDPOINTS.list, { body: { insuranceId: id }, signal, context: 'Billing Rules' })
  return billingRuleRows(raw)
}

/**
 * Rule Name search. The endpoint accepts a wider filter object
 * (insuranceId, inActive, cptCode, ruleType, ruleName), but only `ruleName` is
 * sent from here by request — the other keys stay out of the payload.
 */
export async function searchBillingRules(ruleName = '', signal) {
  const term = typeof ruleName === 'object' && ruleName !== null
    ? ruleName.ruleName ?? ''
    : ruleName

  const raw = await request(BILLING_RULE_ENDPOINTS.search, {
    body: { ruleName: String(term).trim() },
    signal,
    context: 'Billing Rules',
  })
  return billingRuleRows(raw)
}

export async function getBillingRuleById(id, signal) {
  const ruleId = Number(id)
  if (!Number.isSafeInteger(ruleId) || ruleId <= 0) throw configurationError('Billing Rule')
  const raw = await request(BILLING_RULE_ENDPOINTS.byId, { body: { id: ruleId }, signal, context: 'Billing Rule' })
  const rule = normalizeBillingRule(raw)
  if (!rule) throw configurationError('Billing Rule')
  return rule
}

export async function saveBillingRule(payload, signal) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw configurationError('Billing Rule')
  return request(BILLING_RULE_ENDPOINTS.addEdit, { body: payload, signal, context: 'Billing Rule' })
}

export async function deleteBillingRule(id, signal) {
  const ruleId = Number(id)
  if (!Number.isSafeInteger(ruleId) || ruleId <= 0) throw configurationError('Billing Rule')
  return request(BILLING_RULE_ENDPOINTS.delete, { body: { id: ruleId }, signal, context: 'Billing Rule' })
}

export const insuranceApi = {
  getInsuranceList,
  buildListBody,
  getInsuranceById,
  saveInsurance,
  deleteInsurance,
  getBillingRules,
  searchBillingRules,
  getBillingRuleById,
  saveBillingRule,
  deleteBillingRule,
  configure: configureInsuranceApi,
  resetSession: resetInsuranceApiSession,
  setRequireNoStore,
  getComplianceWarnings,
  endpoints: ENDPOINTS
}

export default insuranceApi
