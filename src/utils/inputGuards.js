import { LIMITS } from './validation'
import { dateYearBlocked, dateYearPasteBlocked } from './dates'

/**
 * As-you-type guards. Validation explains a bad value after the fact; these stop
 * it being written at all, using the same field schema (field.shape / min / max).
 * Everything here is pure, so the rules are testable without a browser.
 */

export function insertionOf(value, caret, text) {
  const raw = typeof value === 'string' ? value : ''
  const at = Number.isInteger(caret) ? Math.max(0, Math.min(caret, raw.length)) : raw.length
  return `${raw.slice(0, at)}${text}${raw.slice(at)}`
}

export function partialValueAllowed(field, next) {
  if (!field) return true
  const text = typeof next === 'string' ? next : ''

  if (field.shape && !field.shape.test(text)) return false

  const bounded = field.type === 'number' && (field.min !== undefined || field.max !== undefined)
  if (!bounded) return true

  const trimmed = text.trim()
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return true

  const number = Number(trimmed)
  if (!Number.isFinite(number)) return true
  if (field.min !== undefined && number < field.min) return false
  if (field.max !== undefined && number > field.max) return false
  return true
}

export function keystrokeBlocked(field, value, caret, key) {
  if (!field) return false
  const pressed = String(key ?? '')
  if (pressed.length !== 1) return false

  if (field.type === 'date') return dateYearBlocked(value, caret, pressed)

  return !partialValueAllowed(field, insertionOf(value, caret, pressed))
}

export function pasteBlocked(field, value, caret, pasted) {
  if (!field) return false
  const text = String(pasted ?? '')
  if (!text) return false

  if (field.type === 'date') return dateYearPasteBlocked(value, caret, text)

  return !partialValueAllowed(field, insertionOf(value, caret, text))
}

export function blockedHint(field) {
  if (!field) return ''
  if (field.type === 'date') return `A year has ${LIMITS.YEAR_DIGITS} digits at most.`
  return field.blockedHint || ''
}

/**
 * Phone numbers are ten digits and nothing else. A pasted "+1 614 555 0123"
 * arrives as 11 digits and loses its country code rather than its last digit.
 */
export function phoneDigits(value) {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1)
  return digits.slice(0, LIMITS.PHONE_DIGITS)
}

export function trimValue(field, value) {
  if (!field) return value
  if (!['text', 'email', 'textarea', 'tel'].includes(field.type)) return value
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim()
}
