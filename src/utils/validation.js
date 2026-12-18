/**
 * Field rules, declared once and imported by every module.
 * Contract: a validator returns '' when the value is acceptable, or a short
 * message written for the person filling the form.
 */

export const LIMITS = Object.freeze({
  NAME_MAX: 60,
  SHORT_MAX: 40,
  ADDRESS_MAX: 120,
  CITY_MAX: 60,
  ZIP_MAX: 10,
  EMAIL_MAX: 254,
  PHONE_DIGITS: 10,
  SSN_DIGITS: 9,
  NPI_DIGITS: 10,
  EIN_DIGITS: 9,
  NOTES_MAX: 1000,
  MIN_AGE: 0,
  MAX_AGE: 120,
  YEAR_DIGITS: 4
})

const EMAIL_LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/
const EMAIL_DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/
const EMAIL_TLD_RE = /^[A-Za-z]{2,24}$/
const NAME_RE = /^[A-Za-z\u00C0-\u024F' .-]*$/
const ZIP_RE = /^\d{5}(-\d{4})?$/
const US_DATE_RE = /^(\d{2})-(\d{2})-(\d{4})$/
const DATE_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const text = value => (value === null || value === undefined ? '' : String(value))
const digits = value => text(value).replace(/\D/g, '')
const trimmed = value => text(value).trim()

export const isBlank = value => trimmed(value) === ''
export const onlyDigits = (value, max = 40) => digits(value).slice(0, max)
export const formatPhone = value => {
  const d = digits(value).slice(0, LIMITS.PHONE_DIGITS)
  if (d.length <= 3) return d
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

export function required(value, label = 'This field') {
  return isBlank(value) ? `${label} is required.` : ''
}

export function maxLength(value, max, label = 'This field') {
  return text(value).length > max ? `${label} must not exceed ${max} characters.` : ''
}

export function minLength(value, min, label = 'This field') {
  const length = trimmed(value).length
  return length > 0 && length < min ? `${label} must be at least ${min} characters.` : ''
}

export function email(value, label = 'Email') {
  const raw = text(value)
  if (!raw) return ''
  if (raw.length > LIMITS.EMAIL_MAX) return `${label} must not exceed ${LIMITS.EMAIL_MAX} characters.`
  if (/\s/.test(raw)) return `${label} cannot contain spaces.`

  const parts = raw.split('@')
  if (parts.length === 1) return `${label} must contain an @ sign.`
  if (parts.length > 2) return `${label} must contain a single @ sign.`

  const [local, domain] = parts
  if (!local) return 'Add the part before the @ sign.'
  if (!domain) return 'Add the domain after the @ sign.'
  if (local.length > 64) return 'The part before the @ sign must not exceed 64 characters.'
  if (local.startsWith('.') || local.endsWith('.')) return `${label} cannot start or end with a dot.`
  if (local.includes('..')) return `${label} cannot contain two dots in a row.`
  if (!EMAIL_LOCAL_RE.test(local)) return 'The part before the @ sign contains an unsupported character.'

  const labels = domain.split('.')
  if (labels.length < 2) return 'Add a domain ending, for example .com.'
  if (labels.some(label => !label)) return 'The domain has an empty section.'
  if (!EMAIL_TLD_RE.test(labels[labels.length - 1])) return 'The domain ending must be letters only, for example .com.'
  if (!labels.every(label => EMAIL_DOMAIN_LABEL_RE.test(label))) return 'The domain contains an unsupported character.'

  return ''
}

export function phone(value, label = 'Phone number') {
  if (isBlank(value)) return ''
  const d = digits(value)
  if (d.length !== LIMITS.PHONE_DIGITS) return `${label} must have ${LIMITS.PHONE_DIGITS} digits.`
  if (/^[01]/.test(d)) return `${label} cannot start with 0 or 1.`
  return ''
}

export function ssn(value, label = 'SSN') {
  if (isBlank(value)) return ''
  const d = digits(value)
  if (d.length !== LIMITS.SSN_DIGITS) return `${label} must have ${LIMITS.SSN_DIGITS} digits.`
  const area = d.slice(0, 3)
  const group = d.slice(3, 5)
  const serial = d.slice(5)
  if (area === '000' || area === '666' || area.startsWith('9')) return `${label} is not a valid number.`
  if (group === '00' || serial === '0000') return `${label} is not a valid number.`
  return ''
}

export function zip(value, label = 'ZIP code') {
  if (isBlank(value)) return ''
  return ZIP_RE.test(trimmed(value)) ? '' : `${label} must be 5 digits, or 5 plus 4, for example 43215-1234.`
}

export function npi(value, label = 'NPI') {
  if (isBlank(value)) return ''
  return digits(value).length === LIMITS.NPI_DIGITS ? '' : `${label} must have ${LIMITS.NPI_DIGITS} digits.`
}

export function ein(value, label = 'EIN') {
  if (isBlank(value)) return ''
  return digits(value).length === LIMITS.EIN_DIGITS ? '' : `${label} must have ${LIMITS.EIN_DIGITS} digits.`
}

export function name(value, label = 'Name') {
  const raw = trimmed(value)
  if (!raw) return ''
  if (!NAME_RE.test(raw)) return `${label} may only contain letters, spaces, hyphens, apostrophes and dots.`
  return ''
}

export function state(value, label = 'State') {
  const raw = trimmed(value).toUpperCase()
  if (!raw) return ''
  return /^[A-Z]{2}$/.test(raw) ? '' : `${label} must be a two-letter code, for example OH.`
}

export function website(value, label = 'Website') {
  const raw = trimmed(value)
  if (!raw) return ''
  return /^https?:\/\/[^\s.]+\.[^\s]{2,}$/i.test(raw) ? '' : `${label} must start with http:// or https:// and include a domain.`
}

const parseDateInput = value => {
  const match = DATE_INPUT_RE.exec(trimmed(value))
  if (!match) return null
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)
    ? date
    : null
}

const parseUsDate = value => {
  const match = US_DATE_RE.exec(trimmed(value))
  if (!match) return null
  const [, month, day, year] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? date : null
}

export function dateOfBirth(value, label = 'Date of birth') {
  if (isBlank(value)) return ''
  const date = parseDateInput(value) || parseUsDate(value)
  if (!date) return `${label} must be a real date.`

  const today = new Date()
  if (date > today) return `${label} cannot be in the future.`

  let age = today.getFullYear() - date.getFullYear()
  const beforeBirthday =
    today.getMonth() < date.getMonth() ||
    (today.getMonth() === date.getMonth() && today.getDate() < date.getDate())
  if (beforeBirthday) age -= 1

  if (age < LIMITS.MIN_AGE) return `${label} is not plausible.`
  if (age > LIMITS.MAX_AGE) return `${label} suggests an age over ${LIMITS.MAX_AGE}. Check the year.`
  return ''
}

export function dateNotInFuture(value, label = 'Date') {
  if (isBlank(value)) return ''
  const date = parseDateInput(value) || parseUsDate(value)
  if (!date) return `${label} must be a real date.`
  return date > new Date() ? `${label} cannot be in the future.` : ''
}

export const RULES = Object.freeze({
  required,
  maxLength,
  minLength,
  email,
  phone,
  ssn,
  zip,
  npi,
  ein,
  name,
  state,
  website,
  dateOfBirth,
  dateNotInFuture
})

const RULE_ARGS = Object.freeze({
  email: value => [value],
  phone: value => [value],
  ssn: value => [value],
  zip: value => [value],
  npi: value => [value],
  ein: value => [value],
  name: value => [value],
  state: value => [value],
  website: value => [value],
  dateOfBirth: value => [value],
  dateNotInFuture: value => [value]
})

/**
 * Validate one field against its spec.
 * Spec: { label, required, type, maxLength, minLength }
 */
export function validateFieldValue(spec = {}, value) {
  const label = spec.label || 'This field'
  if (spec.type === 'checkbox') return ''

  if (spec.required && isBlank(value)) return `${label} is required.`
  if (isBlank(value)) return ''

  if (spec.maxLength) {
    const message = maxLength(value, spec.maxLength, label)
    if (message) return message
  }
  if (spec.minLength) {
    const message = minLength(value, spec.minLength, label)
    if (message) return message
  }

  const rule = spec.type && RULE_ARGS[spec.type] ? RULES[spec.type] : null
  return rule ? rule(...RULE_ARGS[spec.type](value, label)) : ''
}

/**
 * Validate a whole form against a schema of specs.
 * Returns { fieldName: message } for every field that failed.
 */
export function validateForm(schema = {}, values = {}) {
  const errors = {}
  for (const [field, spec] of Object.entries(schema)) {
    const message = validateFieldValue({ label: spec?.label, ...spec }, values?.[field])
    if (message) errors[field] = message
  }
  return errors
}

export const isValid = errors => !errors || Object.keys(errors).every(key => !errors[key])
