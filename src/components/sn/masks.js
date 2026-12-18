/**
 * masks.js — input masks for the whole app, in one place.
 * ============================================================================
 * A field asks for a mask BY NAME and gets everything from here:
 *
 *   <SnMaskedInput mask="phone" … />      the control formats + caps
 *   <FormField field={{ …, mask: 'ssn' }} />
 *   maskProps('phone')                    for a hand-written <input>
 *
 * The rule this file enforces: **what is stored is digits**; the punctuation
 * exists only between the input box and this file. So `state.phone === '6145550199'`,
 * the payload is `{ phone: '6145550199' }`, and `formatMask('phone', …)` is what
 * the box paints. Nothing else in the app should contain a `replace(/\D/g …)`.
 *
 * Adding a mask (fax, MRN, DEA, routing number…) is ONE entry in `MASKS`.
 *
 * The digit caps mirror `LIMITS` in src/utils/validation.js on purpose: this file
 * is used by presentational components that should not have to import the
 * validation layer, and the numbers are stable business rules, not config.
 * ============================================================================
 */

/** Digits only, whatever was typed or pasted. */
export const digitsOf = value => String(value ?? '').replace(/\D/g, '')

/* ── formatters: pure, idempotent, and safe on a half-typed value ─────────── */

/** 4 → "4" · 412 → "412" · 4125 → "(412) 5" · 4125550142 → "(412) 555-0142" */
export function formatPhone(value) {
  let digits = digitsOf(value)
  // "+1 412 555 0142" is still a 10-digit US number; drop the country code.
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1)
  digits = digits.slice(0, 10)
  if (!digits) return ''
  if (digits.length < 4) return `(${digits}`
  if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

/** 123456789 → "123-45-6789" */
export function formatSsn(value) {
  const digits = digitsOf(value).slice(0, 9)
  if (digits.length < 4) return digits
  if (digits.length < 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
}

/** 123456789 → "12-3456789" */
export function formatEin(value) {
  const digits = digitsOf(value).slice(0, 9)
  return digits.length < 3 ? digits : `${digits.slice(0, 2)}-${digits.slice(2)}`
}

/** NPI is a bare 10-digit number — no grouping. */
export function formatNpi(value) {
  return digitsOf(value).slice(0, 10)
}

/** 43215 → "43215" · 432156789 → "43215-6789" */
export function formatZip(value) {
  const digits = digitsOf(value).slice(0, 9)
  return digits.length <= 5 ? digits : `${digits.slice(0, 5)}-${digits.slice(5)}`
}

/** 5-digit ZIP only — no ZIP+4. */
export function formatZip5(value) {
  return digitsOf(value).slice(0, 5)
}

/** Letters and digits only. */
export function formatAlphanumeric(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9]/g, '')
}

/** Digits with thousands separators — for money-ish fields kept as a string. */
export function formatThousands(value) {
  const digits = digitsOf(value)
  return digits ? Number(digits).toLocaleString('en-US') : ''
}

/* ── the registry ────────────────────────────────────────────────────────── */

/**
 * `digits` is the hard cap: the user cannot type past it and a paste is
 * trimmed. `format` turns stored digits into what the box shows.
 * `inputMode` is what a phone keypad respects on mobile.
 */
export const MASKS = Object.freeze({
  phone: { digits: 10, format: formatPhone, inputMode: 'tel', autoComplete: 'tel-national' },
  ssn: { digits: 9, format: formatSsn, inputMode: 'numeric', autoComplete: 'off' },
  ein: { digits: 9, format: formatEin, inputMode: 'numeric', autoComplete: 'off' },
  npi: { digits: 10, format: formatNpi, inputMode: 'numeric', autoComplete: 'off' },
  zip: { digits: 9, format: formatZip, inputMode: 'numeric', autoComplete: 'postal-code' },
  zip5: { digits: 5, format: formatZip5, inputMode: 'numeric', autoComplete: 'postal-code' },
  digits: { digits: 0, format: digitsOf, inputMode: 'numeric' },
  alphanumeric: { digits: 0, format: formatAlphanumeric },
  thousands: { digits: 0, format: formatThousands, inputMode: 'numeric' }
})

/** Is this a mask we know? (`mask="nope"` simply behaves like plain text.) */
export const isMask = name => Boolean(name && MASKS[name])

/** What the input paints for a stored value. */
export function formatMask(name, value) {
  const mask = MASKS[name]
  return mask ? mask.format(value) : String(value ?? '')
}

/**
 * What gets STORED from what the user typed: digits only, clamped to the cap.
 * This single line is what stops an 11th digit from ever reaching state.
 */
export function parseMask(name, typed) {
  const mask = MASKS[name]
  if (!mask) return typed
  const digits = digitsOf(mask.format(typed))
  return mask.digits > 0 ? digits.slice(0, mask.digits) : digits
}

/** `maxLength` for the input, so the browser refuses the extra character too. */
export function maskMaxLength(name) {
  const mask = MASKS[name]
  if (!mask || !mask.digits) return undefined
  return mask.format('1'.repeat(mask.digits)).length
}

/** `{ mask, inputMode, autoComplete, maxLength }` for a hand-written input. */
export function maskProps(name) {
  const mask = MASKS[name]
  if (!mask) return {}
  return {
    mask: name,
    inputMode: mask.inputMode,
    autoComplete: mask.autoComplete,
    maxLength: maskMaxLength(name)
  }
}

export const isMaskComplete = (name, value) => {
  const mask = MASKS[name]
  return Boolean(mask?.digits) && digitsOf(value).length === mask.digits
}

export const maskDigitCount = (name, value) => digitsOf(value).length
