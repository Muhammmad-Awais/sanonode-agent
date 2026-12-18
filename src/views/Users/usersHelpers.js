import { EMPTY_USER, LIMITS, SORTABLE_COLUMNS } from './constants'
import { formatPhone as formatMaskedPhone } from '../../components/sn/masks'
import { md5 } from './md5'

export const fullName = user => (user?.fullName || '').trim() || user?.userName || `User #${user?.id ?? '—'}`

export const initials = user => {
  const parts = fullName(user).split(/\s+/).filter(Boolean)
  const letters = parts.slice(0, 2).map(part => part[0]?.toUpperCase() || '')
  return letters.join('') || '?'
}

/**
 * The table's phone display. The formatting itself lives in masks.js (one place
 * for the whole module); this only adds the read-only niceties — an em dash for
 * "no number" and the +1 prefix for a stored country code.
 */
export const formatPhone = value => {
  const digits = String(value || '').replace(/\D/g, '')
  if (!digits) return '—'
  if (digits.length === 11 && digits.startsWith('1')) return `+1 ${formatMaskedPhone(digits.slice(1))}`
  if (digits.length !== 10) return digits
  return formatMaskedPhone(digits)
}

export const formatDate = value => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export const formatDateTime = value => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return `${formatDate(value)}, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

export const locationOf = user => {
  const parts = [user?.city, user?.state].filter(Boolean)
  return parts.length ? parts.join(', ') : '—'
}

export const roleLabel = user => user?.roleName || user?.userType || '—'

const compare = {
  id: (a, b) => (a.id || 0) - (b.id || 0),
  fullName: (a, b) => fullName(a).localeCompare(fullName(b), undefined, { sensitivity: 'base' }),
  status: (a, b) => Number(!a.active) - Number(!b.active)
}

/** Sorting is offered only for id / full name / status — nothing else. */
export const sortRows = (rows, sort) => {
  const key = SORTABLE_COLUMNS.includes(sort?.key) ? sort.key : 'fullName'
  const direction = sort?.asc === false ? -1 : 1
  const copy = [...(rows || [])]
  copy.sort((a, b) => {
    const result = (compare[key] || compare.fullName)(a, b)
    if (result !== 0) return result * direction
    return (a.id || 0) - (b.id || 0)
  })
  return copy
}

export const pageOf = (rows, pageNumber, pageSize) => {
  const size = Math.max(1, Number(pageSize) || 10)
  const totalPages = Math.max(1, Math.ceil(rows.length / size))
  const page = Math.min(Math.max(1, Number(pageNumber) || 1), totalPages)
  const start = (page - 1) * size
  return { rows: rows.slice(start, start + size), page, totalPages, start, size }
}

export const summarise = rows => ({
  total: rows.length,
  active: rows.filter(row => row.active).length,
  inactive: rows.filter(row => !row.active).length,
  linked: rows.filter(row => row.practiceName).length
})

export const searchRows = (rows, filters) => {
  const name = (filters.fullName || '').trim().toLowerCase()
  const practice = (filters.practiceName || '').trim().toLowerCase()
  const userName = (filters.userName || '').trim().toLowerCase()
  return rows.filter(row => {
    if (name && !fullName(row).toLowerCase().includes(name)) return false
    if (practice && !String(row.practiceName || '').toLowerCase().includes(practice)) return false
    if (userName && !String(row.userName || '').toLowerCase().includes(userName)) return false
    return true
  })
}

/** Map a normalised user (from the API) onto the editable form shape. */
export const toForm = (user = {}) => ({
  ...EMPTY_USER,
  id: user.id || 0,
  fullName: user.fullName || '',
  userName: user.userName || '',
  email: user.email || '',
  contactNo: user.contactNo || '',
  userType: user.userType || '',
  gender: user.gender || '',
  address: user.address || '',
  city: user.city || '',
  state: user.state || '',
  zipCode: user.zipCode || '',
  active: user.active !== false,
  lock: toBool(user.lock ?? user.Lock),
  resetPassword: toBool(user.resetPassword ?? user.ResetPassword),
  roleId: user.roleId || 0,
  defaultPracticeId: user.defaultPracticeId || 0,
  providerId: user.providerId || 0
  
})

export const hasChanges = (form, baseline) => {
  if (!form || !baseline) return false
  const keys = Object.keys(EMPTY_USER)
  return keys.some(key => {
    if (key === 'password' || key === 'confirmPassword') return Boolean(form[key])
    return String(form[key] ?? '') !== String(baseline[key] ?? '')
  })
}

/** Merge server-side field errors into the local error bag without clobbering. */
export const mergeFieldErrors = (current, incoming) => {
  const next = { ...current }
  for (const [key, message] of Object.entries(incoming || {})) {
    if (!next[key] && message) next[key] = message
  }
  return next
}

export const clampDigits = (value, max = LIMITS.PHONE_DIGITS) =>
  String(value || '')
    .replace(/\D/g, '')
    .slice(0, max)

export const clampText = (value, max) => String(value ?? '').slice(0, max)

export const firstErrorKey = errors => Object.keys(errors || {})[0] || ''

export const rowsToCsv = rows => {
  const header = ['ID', 'Full name', 'User name', 'Email', 'Contact', 'Role', 'Practice', 'Location', 'Status']
  const line = row =>
    [row.id, fullName(row), row.userName, row.email, row.contactNo, roleLabel(row), row.practiceName, locationOf(row), row.active ? 'Active' : 'Inactive']
      .map(value => `"${String(value ?? '').replace(/"/g, '""')}"`)
      .join(',')
  return [header.join(','), ...rows.map(line)].join('\r\n')
}

/* ══════════════════════════════════════════════════════════════════════════════
   Default Practice — one practice link, read two ways
   ------------------------------------------------------------------------------
   POST /UserPractices/getUserPractices answers with the user's links:

     { id, practiceId, practiceName, roleId, roleName, providerName, … }

   A "default practice" is one of those links, so the dropdown shows the link and
   the form keeps its two halves (`defaultPracticeId` + `roleId`). The option
   value is the link's own id — unique per practice+role pair — while the label
   is the pair in words.
   ══════════════════════════════════════════════════════════════════════════════ */

/** "Jamal Test - (Doctor)" — how one practice link reads in the dropdown. */
export function practiceLinkLabel(link) {
  const practice = toText(link?.practiceName).trim() || `Practice #${toNum(link?.practiceId) || '—'}`
  const role = toText(link?.roleName).trim() || `Role #${toNum(link?.roleId) || '—'}`
  return `${practice} - (${role})`
}

const linkKey = link => String(link?.userPracticeId ?? link?.id ?? `${toNum(link?.practiceId)}:${toNum(link?.roleId)}`)

/**
 * Dropdown options for Default Practice: the user's live links, one per
 * practice+role pair, in the order the API returned them.
 *
 * `active` is undefined on a raw response, so only an explicit `false` removes a
 * link — the same way the Practice tab reads it.
 */
export function practiceLinkOptions(links) {
  const seen = new Set()
  const options = []
  for (const link of Array.isArray(links) ? links : []) {
    if (!link || link.active === false) continue
    const practiceId = toNum(link.practiceId)
    if (!practiceId) continue
    const roleId = toNum(link.roleId)
    const key = `${practiceId}:${roleId}`
    if (seen.has(key)) continue
    seen.add(key)
    options.push({ value: linkKey(link), label: practiceLinkLabel(link), practiceId, roleId })
  }
  return options
}

/**
 * Which option the form is currently on. Matches on practice **and** role, then
 * falls back to the practice alone — a record can carry `defaultPracticeId`
 * without a `roleId` (or the other way round) and the box must still show the
 * practice instead of silently looking empty.
 */
export function defaultPracticeValue(links, form) {
  const practiceId = toNum(form?.defaultPracticeId)
  if (!practiceId) return ''
  const roleId = toNum(form?.roleId)
  const options = practiceLinkOptions(links)

  const exact = options.find(option => option.practiceId === practiceId && (!roleId || option.roleId === roleId))
  if (exact) return exact.value

  const byPractice = options.find(option => option.practiceId === practiceId)
  return byPractice ? byPractice.value : ''
}

/**
 * The inverse: what to put in the form when an option is picked. Clearing the
 * box clears both halves, so "no default practice" is representable — and it
 * posts `defaultPracticeId: null`, not a stale id.
 */
export function applyPracticeLink(links, value) {
  const option = practiceLinkOptions(links).find(entry => String(entry.value) === String(value ?? ''))
  if (!option) return { defaultPracticeId: 0, roleId: 0 }
  return { defaultPracticeId: option.practiceId, roleId: option.roleId }
}

/* ══════════════════════════════════════════════════════════════════════════════
   API shapes — the spec declares no response schema for most verbs, so every
   payload is unwrapped and coerced defensively before it reaches the UI.
   ══════════════════════════════════════════════════════════════════════════════ */

export const toArray = payload => {
  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value)) return value
    if (!value || typeof value !== 'object') return value == null ? [] : [value]
    if ('data' in value) {
      value = value.data
      continue
    }
    const list = Object.values(value).find(Array.isArray)
    if (list) return list
    return [value]
  }
  return Array.isArray(value) ? value : []
}

export const unwrap = payload => {
  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const key = ['data', 'Data', 'result', 'Result', 'items', 'Items'].find(candidate => candidate in value)
    if (!key) return value
    value = value[key]
  }
  return value
}

const toText = value => (typeof value === 'string' ? value : value == null ? '' : String(value))
const toBool = value => value === true || value === 1 || value === 'true' || value === '1'
const toNum = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
const toDigits = value => toText(value).replace(/\D/g, '')
const orNull = value => (toText(value).trim() ? toText(value).trim() : null)

/** One row of POST /Users/getUsers (UserView). */
export function normalizeUser(row) {
  if (!row || typeof row !== 'object') return null
  const first = toText(row.firstName)
  const last = toText(row.lastName)
  return {
    id: toNum(row.id ?? row.Id),
    fullName: toText(row.fullName || row.FullName || [first, last].filter(Boolean).join(' ')),
    userName: toText(row.userName ?? row.UserName),
    email: toText(row.email ?? row.Email),
    contactNo: toDigits(row.contactNo ?? row.ContactNo),
    userType: toText(row.userType ?? row.UserType),
    gender: toText(row.gender ?? row.Gender),
    address: toText(row.address ?? row.street ?? row.Address),
    city: toText(row.city ?? row.City),
    state: toText(row.state ?? row.State),
    zipCode: toText(row.zipCode ?? row.ZipCode),
    practiceName: toText(row.practiceName ?? row.PracticeName),
    roleName: toText(row.roleName ?? row.RoleName),
    roleId: toNum(row.roleId ?? row.RoleId),
    defaultPracticeId: toNum(row.defaultPracticeId ?? row.defaultpracticeId ?? row.DefaultPracticeId),
    providerId: toNum(row.provider_id ?? row.providerId ?? row.ProviderId),
        active: !(toBool(row.inActive ?? row.InActive) || toBool(row.inactive)),
    lock: toBool(row.lock ?? row.Lock),
    resetPassword: toBool(row.resetPassword ?? row.ResetPassword),
    isSuperUser: toBool(row.isSuperUser),
    isVerified: toBool(row.isVerified),
    lastLogin: orNull(row.lastLogin),
    createdDate: orNull(row.createdDate),
    practices: Array.isArray(row.practices) ? row.practices.map(normalizeUserPractice).filter(Boolean) : []
  }
}

export const normalizeUsers = payload => toArray(payload).map(normalizeUser).filter(Boolean)

/** One row of POST /UserPractices/getUserPractices (UserPracticeView). */
export function normalizeUserPractice(row) {
  if (!row || typeof row !== 'object') return null
  const id = toNum(row.id ?? row.Id)
  return {
    id,
    userPracticeId: id,
    practiceId: toNum(row.practiceId ?? row.PracticeId),
    practiceName: toText(row.practiceName ?? row.PracticeName),
    roleId: toNum(row.roleId ?? row.RoleId),
    roleName: toText(row.roleName ?? row.RoleName),
    providerId: toNum(row.providerId ?? row.ProviderId),
    providerName: toText(row.providerName ?? row.ProviderName),
    facilityId: toNum(row.facilityId ?? row.FacilityId),
    userName: toText(row.userName ?? row.UserName),
    userEmail: toText(row.userEmail ?? row.UserEmail),
    active: !(toBool(row.inactive ?? row.InActive))
  }
}

export const normalizeUserPractices = payload => toArray(payload).map(normalizeUserPractice).filter(Boolean)

/** A role row from POST /Module/Roles (one practice). */
export function normalizeRole(row) {
  if (row == null) return null
  if (typeof row === 'string' || typeof row === 'number') return { id: String(row), label: String(row) }
  const id = toNum(row.id ?? row.Id ?? row.roleId ?? row.value)
  const label = toText(row.name ?? row.Name ?? row.roleName ?? row.label ?? row.title)
  if (!label && !id) return null
  return { id: String(id || label), label: label || String(id) }
}

/** A practice row from /Practice/getPracticeList → { id, label: practiceName }. */
export function normalizePractice(row) {
  if (!row || typeof row !== 'object') return null
  const id = toNum(row.id ?? row.Id ?? row.practiceId)
  const label = toText(row.practiceName ?? row.PracticeName ?? row.name ?? row.Name)
  if (!id || !label) return null
  return { id: String(id), label }
}

/** A provider row from /Providers/getProviders. */
export function normalizeProvider(row) {
  if (!row || typeof row !== 'object') return null
  const id = toNum(row.id ?? row.Id ?? row.providerId)
  const named = [toText(row.firstName ?? row.FirstName), toText(row.lastName ?? row.LastName)]
    .filter(Boolean)
    .join(' ')
  const label = named || toText(row.name ?? row.providerName ?? row.displayName)
  if (!id && !label) return null
  return { id: String(id || label), label: label || `Provider #${id}` }
}

/* ══════════════════════════════════════════════════════════════════════════════
   Request payloads — built here, next to the validators, so what the screen
   validates and what the API receives cannot drift apart.
   ══════════════════════════════════════════════════════════════════════════════ */

/** GET-style filter body for POST /Users/getUsers — only the four real fields. */
export const PAGE_SIZES = Object.freeze([10, 25, 50])
export const DEFAULT_PAGE_SIZE = 10

export const toPageSize = value => (PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_PAGE_SIZE)
export const toPageNumber = value => Math.max(1, Math.trunc(Number(value) || 1))

export function buildUserQuery(filters = {}) {
  const body = {
    fullName: toText(filters.fullName).trim(),
    practiceName: toText(filters.practiceName).trim(),
    userName: toText(filters.userName).trim(),
    pageNumber: toPageNumber(filters.pageNumber),
    pageSize: toPageSize(filters.pageSize)
  }
  // "Include inactive users" ticked -> inActive: true, otherwise inActive: false (always sent).
  body.inActive = filters.showInactive === true
  return body
}

/**
 * POST /Users/getUsers answers a page:
 *   { data: User[], totalRecords, pageNumber, pageSize, totalPages }
 * Older shapes (a bare array) are still accepted and treated as one page.
 */
export function normalizeUserPage(payload, asked = {}) {
  const rows = normalizeUsers(payload)
  const meta = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const pageSize = toNum(meta.pageSize ?? meta.PageSize) || toPageSize(asked.pageSize)
  const pageNumber = toNum(meta.pageNumber ?? meta.PageNumber) || toPageNumber(asked.pageNumber)
  const totalRecords = toNum(meta.totalRecords ?? meta.TotalRecords ?? meta.totalCount ?? meta.TotalCount) || rows.length
  const totalPages = toNum(meta.totalPages ?? meta.TotalPages) || Math.max(1, Math.ceil(totalRecords / pageSize))
  const from = rows.length ? (pageNumber - 1) * pageSize + 1 : 0
  const to = rows.length ? from + rows.length - 1 : 0
  return { rows, pageNumber, pageSize, totalRecords, totalPages, from, to }
}

/**
 * The full `User` body — the same shape for both verbs, because both verbs are
 * the same endpoint (`/Users/userRegistration`, which reads `id`).
 *
 * The password is the one field with a rule of its own:
 *   • create → always sent, **in the clear**. `User.password` is a plain string
 *     and the server derives `passwordHash` from it; posting an MD5 digest made
 *     the server hash the digest, so the password typed here was never the
 *     password that could sign in.
 *   • edit   → sent only when a new one was typed. A blank box means "leave it
 *     alone", so the key is left out of the body entirely — posting an empty
 *     string would overwrite the stored password with nothing.
 * `confirmPassword` is a form-only check and is never sent.
 * `inActive` is the inverse of the form's `active` flag.
 */
export function buildUserPayload(form = {}) {
  const isEdit = Boolean(toNum(form.id))
  const body = {
    id: toNum(form.id),
    fullName: toText(form.fullName).trim(),
    userName: toText(form.userName).trim(),
    email: toText(form.email).trim(),
    contactNo: toDigits(form.contactNo),
    userType: toText(form.userType) || null,
    gender: toText(form.gender) || null,
    address: orNull(form.address),
    city: orNull(form.city),
    state: orNull(form.state),
    zipCode: orNull(form.zipCode),
    roleId: toNum(form.roleId) || null,
    defaultpracticeId: toNum(form.defaultPracticeId) || null,
      provider_id: toNum(form.providerId) || null,
    inActive: form.active === false,
    lock: Boolean(form.lock),
    resetPassword: Boolean(form.resetPassword)
  }

  const typedPassword = toText(form.password)
  if (typedPassword) body.password = encodePassword(typedPassword)
  else if (!isEdit) body.password = ''

  return body
}

/** The UserPractices record: id 0 creates a link, an existing id updates it. */
export function buildUserPracticePayload(link = {}, { userId = 0, inactive = false } = {}) {
  return {
    id: toNum(link.userPracticeId ?? link.id),
    userId: toNum(link.userId ?? userId),
    practiceId: toNum(link.practiceId),
    roleId: toNum(link.roleId),
    providerId: toNum(link.providerId) || null,
    inactive: Boolean(inactive)
  }
}

/* ── the password, in the clear ─────────────────────────────────────────────
   One seam, so there is exactly one answer to "what goes on the wire?".
   The default is `plain`: the API hashes what it receives (that is what its
   `passwordHash` column is for), and sending a digest meant the account could
   never be used with the password the person had just chosen. 'md5' is only
   reachable if a test asks for it explicitly — nothing in the app does. */

let passwordStrategy = 'plain'

export function setPasswordStrategy(strategy) {
  passwordStrategy = strategy === 'md5' ? 'md5' : 'plain'
}

export const encodePassword = value => (passwordStrategy === 'md5' ? md5(value) : value)
