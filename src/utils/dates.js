import { LIMITS } from './validation'

const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/
const US_DATE_RE = /^(\d{2})-(\d{2})-(\d{4})$/

const asText = value => (value === null || value === undefined ? '' : String(value)).trim()

export function isRealDate(value) {
  if (!DATE_INPUT_RE.test(value)) return false
  const date = new Date(`${value}T12:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function toDateInput(value) {
  const raw = asText(value)
  if (!raw) return ''

  const us = US_DATE_RE.exec(raw)
  if (us) {
    const candidate = `${us[3]}-${us[1]}-${us[2]}`
    return isRealDate(candidate) ? candidate : ''
  }

  const head = raw.slice(0, 10)
  return isRealDate(head) ? head : ''
}

export function toIsoDate(value) {
  const date = toDateInput(value)
  return date ? `${date}T00:00:00.000Z` : null
}

export const dateFromApi = toDateInput

export const todayIso = () => new Date().toISOString().slice(0, 10)

export function ageFromDob(value) {
  const iso = toDateInput(value)
  if (!iso) return null

  const birth = new Date(`${iso}T00:00:00.000Z`)
  const now = new Date()
  let age = now.getUTCFullYear() - birth.getUTCFullYear()
  const monthDelta = now.getUTCMonth() - birth.getUTCMonth()
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < birth.getUTCDate())) age -= 1

  if (age < LIMITS.MIN_AGE || age > LIMITS.MAX_AGE) return null
  return age
}

export function formatDate(value) {
  const iso = toDateInput(value)
  if (!iso) return ''
  const [year, month, day] = iso.split('-')
  return `${month}-${day}-${year}`
}

export function dateYearBlocked(text, caret, key) {
  if (!/^\d$/.test(String(key ?? ''))) return false

  const raw = typeof text === 'string' ? text : ''
  const position = Number.isInteger(caret) ? Math.max(0, Math.min(caret, raw.length)) : raw.length
  const next = `${raw.slice(0, position)}${key}${raw.slice(position)}`

  const runs = next.match(/\d+/g) || []
  return runs.some(run => run.length > LIMITS.YEAR_DIGITS)
}

export function dateYearPasteBlocked(text, caret, pasted) {
  const incoming = String(pasted ?? '')
  if (!incoming || !/\d/.test(incoming)) return false

  const raw = typeof text === 'string' ? text : ''
  const position = Number.isInteger(caret) ? Math.max(0, Math.min(caret, raw.length)) : raw.length
  const next = `${raw.slice(0, position)}${incoming}${raw.slice(position)}`

  const runs = next.match(/\d+/g) || []
  return runs.some(run => run.length > LIMITS.YEAR_DIGITS)
}
