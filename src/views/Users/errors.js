import { LIMITS } from './constants'

const NETWORK = 'NETWORK'
const TIMEOUT = 'TIMEOUT'
const OFFLINE = 'OFFLINE'
const SERVER = 'SERVER'

const has = value => typeof value === 'string' && value.trim().length > 0

const clean = value =>
  has(value)
    ? value
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : ''

const asSentence = value => {
  const text = clean(value)
  if (!text) return ''
  const capped = text.length > 220 ? `${text.slice(0, 217).trimEnd()}…` : text
  return /[.!?]$/.test(capped) ? capped : `${capped}.`
}

const joinPath = (parent, key) => {
  const label = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
  const lower = label.charAt(0).toLowerCase() + label.slice(1)
  if (!parent) return lower
  if (parent === 'user' || parent === 'account' || parent === 'request') return lower
  return `${parent} ${lower}`
}

export function collectFieldErrors(data) {
  const bag = data && (data.errors || data.Errors || data.validationErrors)
  if (!bag || typeof bag !== 'object') return {}

  const out = {}
  for (const [rawKey, rawValue] of Object.entries(bag)) {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue]
    const message = values.map(asSentence).filter(Boolean)[0]
    if (!message) continue

    const parts = String(rawKey).split('.')
    const key = parts[parts.length - 1]
    const parent = parts.length > 1 ? parts[parts.length - 2] : ''
    const field = joinPath(parent, key)

    out[key] = /^the .* field is required/i.test(message)
      ? `Please fill in the ${field}.`
      : `${field.charAt(0).toUpperCase()}${field.slice(1)}: ${message}`
  }
  return out
}

function serverMessage(data) {
  if (has(data)) return clean(data)
  if (!data || typeof data !== 'object') return ''
  for (const key of ['message', 'Message', 'detail', 'detailMessage', 'error', 'errorMessage', 'title', 'Title']) {
    if (has(data[key])) return clean(data[key])
  }
  const firstError = collectFieldErrors(data)
  const first = Object.values(firstError)[0]
  if (first) return first
  return ''
}

/**
 * Server text is only ever shown when it reads like a sentence a person wrote.
 * Anything with a stack trace, JSON, HTML or an exception name is discarded and
 * replaced with our own copy.
 */
function isHumanMessage(text) {
  const value = clean(text)
  if (!value || value.length > 200) return false
  if (/[{}<>]|\bat [A-Z]?\w+\.(cs|js|ts):|exception|stack ?trace|null|undefined|sql|code ?: ?\d/i.test(value)) return false
  return /^[A-Za-z0-9"“(].*[.!?]?$/.test(value)
}

const DUPLICATE_HINT = /already exists?|already been (taken|used)|duplicate|already linked/i

const friendly = {
  duplicate: 'This user name or email is already taken. Try another one, or open the existing record to edit it.',
  userName: 'That user name is not available. Pick a user name nobody else in the practice is using.',
  email: 'An account with this email already exists. Use the existing account or choose a different email address.',
  practice: 'This practice is already linked to the user. Pick a different practice from the list.',
  unauthorized: 'Authentication is required. Your session may have expired — sign in again and retry.',
  forbidden: 'You do not have permission to do that. Ask an administrator to grant you the Users permission.',
  missing: 'The record was not found. It may have been removed by someone else — refresh the list and try again.',
  gone: 'This record is no longer available. Refresh the list to see the current users.'
}

function pickFriendly(text) {
  const lower = text.toLowerCase()
  if (/already exist|duplicate|already been (taken|used)/.test(lower)) {
    if (/e-?mail/.test(lower)) return friendly.email
    if (/practice/.test(lower)) return friendly.practice
    return friendly.duplicate
  }
  if (/user ?name/.test(lower) && /(invalid|exist|taken|format)/.test(lower)) return friendly.userName
  return friendly.duplicate
}

function mapError(error) {
  const status = Number(error?.status ?? error?.response?.status ?? 0) || 0
  const code = error?.code
  const data = error?.data ?? error?.response?.data

  if (code === 'ECONNABORTED' || code === TIMEOUT || error?.name === 'TimeoutError') {
    return {
      status: 0,
      code: TIMEOUT,
      title: 'The server is taking too long',
      message: 'Your request is taking longer than expected. Check your connection and try again — nothing was saved.',
      fieldErrors: {}
    }
  }

  if (code === 'OFFLINE') {
    return {
      status: 0,
      code: OFFLINE,
      title: 'You are offline',
      message: 'Reconnect to the internet and try again. Your changes have not been sent.',
      fieldErrors: {}
    }
  }

  if (code === NETWORK || error?.name === 'TypeError' || (!status && error?.isNetworkError)) {
    return {
      status: 0,
      code: NETWORK,
      title: 'No connection to the server',
      message: 'We could not reach the server. Check your network connection and try again.',
      fieldErrors: {}
    }
  }

  if (status === 400 || status === 422) {
    const fieldErrors = collectFieldErrors(data)
    const text = serverMessage(data)
    return {
      status,
      code: 'VALIDATION',
      title: 'Some details need attention',
      message: Object.keys(fieldErrors).length
        ? 'Please fix the highlighted fields before saving.'
        : isHumanMessage(text)
          ? asSentence(text)
          : 'Some of the details you entered are not valid. Check the form and try again.',
      fieldErrors
    }
  }

  if (status === 401) {
    return { status, code: 'UNAUTHORIZED', title: 'Session expired', message: friendly.unauthorized, fieldErrors: {} }
  }

  if (status === 403) {
    return { status, code: 'FORBIDDEN', title: 'Permission needed', message: friendly.forbidden, fieldErrors: {} }
  }

  if (status === 404) {
    return { status, code: 'NOT_FOUND', title: 'Record not found', message: friendly.missing, fieldErrors: {} }
  }

  if (status === 409) {
    const text = serverMessage(data)
    const duplicated = DUPLICATE_HINT.test(text)
    return {
      status,
      code: 'DUPLICATE',
      severity: 'warning',
      title: 'This record already exists',
      message: duplicated || !isHumanMessage(text) ? pickFriendly(text) : asSentence(text),
      fieldErrors: collectFieldErrors(data)
    }
  }

  if (status === 410) {
    return { status, code: 'GONE', title: 'No longer available', message: friendly.gone, fieldErrors: {} }
  }

  if (status === 413) {
    return {
      status,
      code: 'TOO_LARGE',
      title: 'That file is too large',
      message: `Choose an image smaller than 2 MB (about 2,000 KB).`,
      fieldErrors: {}
    }
  }

  if (status === 429) {
    return {
      status,
      code: 'RATE_LIMITED',
      title: 'Too many attempts',
      message: 'You have tried too many times in a short period. Wait a minute, then try again.',
      fieldErrors: {}
    }
  }

  if (status >= 500) {
    return {
      status,
      code: SERVER,
      title: 'The server ran into a problem',
      message: 'Something went wrong on our side, so nothing was saved. Wait a moment and try again. If it keeps happening, contact your administrator.',
      fieldErrors: {}
    }
  }

  const text = serverMessage(data)
  return {
    status: status || undefined,
    code: 'UNKNOWN',
    title: 'Something went wrong',
    message: isHumanMessage(text)
      ? asSentence(text)
      : 'The action could not be completed. Try again, and contact your administrator if it keeps happening.',
    fieldErrors: collectFieldErrors(data)
  }
}

/**
 * Public entry point: every failure becomes
 * { status, code, title, message, fieldErrors, severity?, correlationId? }
 * — human copy only, never a raw response body.
 */
export function normalizeError(error) {
  const result = mapError(error)
  const correlationId = typeof error?.correlationId === 'string' ? error.correlationId : ''
  return correlationId ? { ...result, correlationId } : result
}

export const severityFor = error => {
  const normalized = error?.code ? error : normalizeError(error)
  if (normalized.severity) return normalized.severity
  const code = normalized.code
  if (code === 'DUPLICATE') return 'warning'
  if (code === 'VALIDATION') return 'warning'
  if (code === 'RATE_LIMITED') return 'warning'
  if (code === 'FORBIDDEN') return 'warning'
  return 'error'
}

const rules = {
  fullName(value) {
    const text = String(value || '').trim()
    if (!text) return 'Enter the full name.'
    if (text.length < LIMITS.NAME_MIN) return 'Enter at least 2 characters for the full name.'
    if (text.length > LIMITS.NAME_MAX) return `Keep the full name under ${LIMITS.NAME_MAX} characters.`
    if (/\d/.test(text)) return 'Names cannot contain numbers.'
    if (!/^[A-Za-z][A-Za-z\s'.-]*$/.test(text)) return 'Use letters only in the name (spaces, apostrophes, dots and hyphens are fine).'
    // Every word (first, last, middle) must be letters-only as well.
    if (text.split(/\s+/).some(part => !/^[A-Za-z][A-Za-z'.-]*$/.test(part))) return 'Each part of the name must start with a letter.'
    return ''
  },
  userName(value) {
    const text = String(value || '').trim()
    if (!text) return 'Enter a user name — it is required to sign in.'
    if (/\s/.test(text)) return 'User name cannot contain spaces.'
    if (text.length < LIMITS.USERNAME_MIN) return `User name must be at least ${LIMITS.USERNAME_MIN} characters.`
    if (text.length > LIMITS.USERNAME_MAX) return `User name must be under ${LIMITS.USERNAME_MAX} characters.`
    if (!/^[A-Za-z]/.test(text)) return 'User name must start with a letter (numbers are allowed after it).'
    if (!/^[A-Za-z0-9._-]+$/.test(text)) return 'Use only letters, numbers, dots, dashes and underscores.'
    return ''
  },
  email(value) {
    // Required (the API rejects an empty email), and it must look like one.
    if (!value || !String(value).trim()) return 'Enter the email address.'
    if (value.length > LIMITS.EMAIL_MAX) return 'That email address is too long.'
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value)) return 'Enter a valid email address, like name@clinic.com.'
    return ''
  },
 contactNo(value) {
  if (!value || !String(value).trim()) return ''

  const digits = String(value).replace(/\D/g, '')
  if (digits.length !== LIMITS.PHONE_DIGITS) {
    return `Contact number must be exactly ${LIMITS.PHONE_DIGITS} digits.`
  }

  return ''
},
  zipCode(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length !== 5) return 'ZIP code must be exactly 5 digits.'
  return ''
},
  password(value, form) {
    if (!value) return form?.id ? '' : 'Choose a password.'
    if (value.length < LIMITS.PASSWORD_MIN) return `Password must be at least ${LIMITS.PASSWORD_MIN} characters.`
    if (value.length > LIMITS.PASSWORD_MAX) return `Password must be under ${LIMITS.PASSWORD_MAX} characters.`
    if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Include at least one letter and one number.'
    return ''
  },
  confirmPassword(value, form) {
    if (!form?.password) return ''
    if (!value) return 'Re-enter the password to confirm it.'
    if (value !== form.password) return 'The two passwords do not match.'
    return ''
  }
}

export function validateUser(form) {
  const errors = {}
  for (const [field, rule] of Object.entries(rules)) {
    const message = rule(form?.[field] ?? '', form)
    if (message) errors[field] = message
  }
  return errors
}

export function validateLink(link, links = [], editing = false) {
  const errors = {}
  if (!link.practiceId) errors.practiceId = 'Choose the practice to link.'
  else if (!editing && links.some(item => String(item.practiceId) === String(link.practiceId))) {
    errors.practiceId = 'This practice is already linked to the user.'
  }
  if (!link.roleId) errors.roleId = 'Choose the role for this practice.'
  if (!link.providerId) errors.providerId = 'Choose the provider for this practice.'
  else if (!/^\d+$/.test(String(link.providerId))) errors.providerId = 'Choose a provider from the list.'
  return errors
}

export const NO_MESSAGE = 'The server did not return any details.'

export function describe(error) {
  const normalized = normalizeError(error)
  return normalized.message || NO_MESSAGE
}

/* ══════════════════════════════════════════════════════════════════════════════
   ApiError — what services/apiFetch.js actually throws.
   ══════════════════════════════════════════════════════════════════════════════
   The shared transport deliberately carries ONE thing: `status` (0 when the
   network died). It has no response body and no server text, so there is nothing
   to sanitise here — the copy below is the whole message, chosen by status.

   Everything above still applies for errors that DO carry a body (a validation
   object from a form, an ECONNABORTED from an older axios call), so the dialog
   keeps using normalizeError(). This is the thin adapter that makes the two
   paths agree on tone, severity and the "nothing was saved" promise.
   ══════════════════════════════════════════════════════════════════════════════ */

const apiCopy = {
  0: {
    code: NETWORK,
    title: 'No connection to the server',
    message: 'We could not reach the server, so nothing was saved. Check your connection and try again.'
  },
  400: {
    code: 'VALIDATION',
    title: 'Some details need attention',
    message: 'The server could not accept those details. Check the form, then save again.',
    severity: 'warning'
  },
  401: {
    code: 'UNAUTHORIZED',
    title: 'Session expired',
    message: friendly.unauthorized
  },
  403: {
    code: 'FORBIDDEN',
    title: 'Permission needed',
    message: friendly.forbidden,
    severity: 'warning'
  },
  404: {
    code: 'NOT_FOUND',
    title: 'Record not found',
    message: friendly.missing
  },
  409: {
    code: 'DUPLICATE',
    title: 'This record already exists',
    message: friendly.duplicate,
    severity: 'warning'
  },
  410: {
    code: 'GONE',
    title: 'No longer available',
    message: friendly.gone
  },
  422: {
    code: 'VALIDATION',
    title: 'Some details need attention',
    message: 'Some of the details you entered are not valid. Check the form and try again.',
    severity: 'warning'
  },
  429: {
    code: 'RATE_LIMITED',
    title: 'Too many attempts',
    message: 'You have tried too many times in a short period. Wait a minute, then try again.',
    severity: 'warning'
  }
}

/**
 * @param {unknown} error     an ApiError (or anything with a `status`)
 * @param {object}  [options]
 * @param {'save'|'delete'|'link'|'load'} [options.action] tunes the 409/404 copy
 * @returns {{status, code, title, message, fieldErrors, severity}}
 */
export function mapApiError(error, { action = 'save' } = {}) {
  const status = Number(error?.status ?? 0) || 0

  // Type 1 — ASP.NET ProblemDetails:
  //   { title: "One or more validation errors occurred.", errors: { Email: ["The Email field is required."] } }
  // apiFetch turns `errors` into { email: 'The Email field is required.' }.
  // Each sentence goes under its field, and the banner repeats them so the
  // user sees *what* was rejected, not only "validation errors occurred".
  const serverFields = error?.fieldErrors && typeof error.fieldErrors === 'object' ? error.fieldErrors : {}
  const fieldKeys = Object.keys(serverFields)
  if (fieldKeys.length && status !== 401 && status < 500) {
    const sentences = fieldKeys.map(key => serverFields[key])
    return {
      status,
      code: 'VALIDATION',
      severity: 'warning',
      title: fieldKeys.length === 1 ? 'One field was rejected' : `${fieldKeys.length} fields were rejected`,
      message: `${sentences.join(' ')} ${fieldKeys.length === 1 ? 'Fix the highlighted field' : 'Fix the highlighted fields'} and save again.`,
      fieldErrors: { ...serverFields }
    }
  }

  // Type 2 — a plain reason: { message: "Email Already Exists" } — show that sentence.
  const said = typeof error?.serverMessage === 'string' ? error.serverMessage.trim() : ''
  if (said && status !== 401 && status < 500) {
    const sentence = /[.!?]$/.test(said) ? said : `${said}.`
    const emailTaken = /email/i.test(said) && /exist|taken|use|registered|duplicate/i.test(said)
    return {
      status,
      code: emailTaken ? 'EMAIL_TAKEN' : status === 409 ? 'CONFLICT' : 'SERVER_SAID',
      title: emailTaken ? 'This email is already registered' : status === 409 ? 'This record already exists' : 'The save was rejected',
      message: emailTaken ? `${sentence}` : sentence,
      fieldErrors: emailTaken ? { email: 'This email address is already registered.' } : {}
    }
  }

  // Anything that still carries a body keeps the richer, field-level mapping.
  if (error?.data || error?.response?.data) return normalizeError(error)

  if (status >= 500) {
    return {
      status,
      code: SERVER,
      title: 'The server ran into a problem',
      message:
        action === 'delete'
          ? 'The user was not deactivated because the server had a problem. Wait a moment and try again.'
          : 'Something went wrong on our side, so nothing was saved. Wait a moment and try again. If it keeps happening, contact your administrator.',
      fieldErrors: {}
    }
  }

  const base = apiCopy[status]
  if (!base) {
    return {
      status,
      code: 'UNKNOWN',
      title: 'Something went wrong',
      message: 'The action could not be completed. Try again, and contact your administrator if it keeps happening.',
      fieldErrors: {}
    }
  }

  let message = base.message

  if (status === 409 && action === 'link') message = friendly.practice
  if (status === 404 && action === 'delete') {
    message = 'That user is no longer on the list — someone else may have removed them. Refresh to see the current users.'
  }
  if (status === 404 && action === 'link') {
    message = 'That user or practice could not be found. Refresh the tab and pick the practice again.'
  }
  if (status === 403 && action === 'delete') {
    message = 'You do not have permission to deactivate users. Ask an administrator for the Users permission.'
  }
  if (status === 401) {
    message = 'Your session has expired, so the change was not sent. Sign in again and retry — nothing was saved.'
  }

  return { status, code: base.code, title: base.title, message, ...(base.severity ? { severity: base.severity } : {}), fieldErrors: {} }
}

/** Convenience: the one line a snackbar shows for an ApiError. */
export const describeApiError = (error, options) => mapApiError(error, options).message

/** Same thin adapter for the host, which may pass axios-shaped errors. */
export const toNormalizedError = (error, options) =>
  error?.status !== undefined && !error?.data && !error?.response?.data ? mapApiError(error, options) : normalizeError(error)
