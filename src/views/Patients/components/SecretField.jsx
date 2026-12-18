import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { LIMITS } from '../constants'

/* ── Masked field with an explicit reveal toggle ──────────────────────────────
   The reveal button used to be part of the shared kit's input group, and its
   icon was tied to the group's hover state: hovering the control hid the very
   number the button exists to show. Here the icon is driven by ONE piece of
   state — `revealed` — and nothing else, so it cannot disappear on hover,
   while dragging, or when the field invalidates.

   The digits are the source of truth. Whatever is typed or pasted is reduced to
   digits and clipped to the field's length, so the masked and the revealed view
   always show the same value.                                                 */

const digitsOnly = value => String(value ?? '').replace(/\D/g, '')

const EyeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M1.7 12S5.2 5.5 12 5.5 22.3 12 22.3 12 18.8 18.5 12 18.5 1.7 12 1.7 12Z" />
    <circle cx="12" cy="12" r="3.1" />
  </svg>
)

const EyeOffIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6.8 0 10.3 6.5 10.3 6.5a17.6 17.6 0 0 1-3.2 4.1" />
    <path d="M6.3 7.4A17.4 17.4 0 0 0 1.7 12S5.2 18.5 12 18.5a9.5 9.5 0 0 0 4.1-.9" />
    <path d="M9.9 9.9a3.1 3.1 0 0 0 4.3 4.3" />
    <path d="M2.5 2.5l19 19" />
  </svg>
)

export default function SecretField({
  field,
  value,
  error,
  onChange,
  onBlur,
  disabled = false,
  idPrefix = 'pat-field-'
}) {
  const inputId = `${idPrefix}${field.name}`
  const errorId = `${inputId}-error`
  const inputRef = useRef(null)
  const [revealed, setRevealed] = useState(false)
  const [focused, setFocused] = useState(false)

  const maxLength = field.maxLength || LIMITS.SSN_DIGITS
  const digits = useMemo(() => digitsOnly(value).slice(0, maxLength), [value, maxLength])
  const empty = digits.length === 0

  /* A record that is closed, or a field that is cleared, drops back to masked —
     a revealed number must never outlive the state that revealed it. */
  useEffect(() => {
    if (disabled || empty) setRevealed(false)
  }, [disabled, empty])

  const handleInput = useCallback(event => {
    const next = digitsOnly(event.target.value).slice(0, maxLength)
    onChange?.(field.name, next)
  }, [field.name, maxLength, onChange])

  const handleKeyDown = useCallback(event => {
    /* Keep the caret honest: only the allowed keys reach the controlled value. */
    if (event.key === 'Enter') return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key.length > 1) return
    if (!/\d/.test(event.key)) event.preventDefault()
  }, [])

  const toggle = () => setRevealed(current => !current)

  /* `onMouseDown` is cancelled so the button never takes focus: the input keeps
     it, no duplicate focus ring appears, and the field is not blurred — which is
     what used to run validation and rewrite the control under the pointer. */
  const keepFocus = event => event.preventDefault()

  return (
    <div
      className={[
        'sn-field',
        'patient-field',
        'patient-field--ssn',
        focused ? 'patient-field--focused' : '',
        error ? 'sn-field--invalid' : ''
      ].filter(Boolean).join(' ')}
    >
      <label className="sn-field__label" htmlFor={inputId}>
        {field.label}
        {field.required ? <span className="sn-field__required" aria-hidden="true">*</span> : null}
      </label>

      <div className={`pat-secret${revealed ? ' pat-secret--revealed' : ''}`}>
        <input
          ref={inputRef}
          id={inputId}
          name={field.name}
          className="form-control pat-secret__input"
          type={revealed ? 'text' : 'password'}
          inputMode="numeric"
          autoComplete="off"
          spellCheck="false"
          value={digits}
          maxLength={maxLength}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={event => {
            setFocused(false)
            onBlur?.(field.name, event)
          }}
        />

        <button
          type="button"
          className="pat-secret__toggle"
          aria-pressed={revealed}
          aria-controls={inputId}
          aria-label={revealed ? `Hide ${field.label}` : `Show ${field.label}`}
          title={revealed ? `Hide ${field.label}` : `Show ${field.label}`}
          disabled={disabled || empty}
          onMouseDown={keepFocus}
          onClick={toggle}
        >
          {revealed ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>

      <span id={errorId} className="sn-field__error" role={error ? 'alert' : undefined}>
        {error || ''}
      </span>
    </div>
  )
}
