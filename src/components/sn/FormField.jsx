import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff } from 'react-feather'

import { LIMITS } from '../../utils/validation'
import { blockedHint, keystrokeBlocked, pasteBlocked, phoneDigits } from '../../utils/inputGuards'

/**
 * One form control, driven by a field spec so every module renders the same
 * label / control / help / error stack.
 *
 * Spec: { name, label, type, required, half, help, placeholder, options,
 *         maxLength, min, max, step, shape, blockedHint, inverted }
 * Types: text | email | tel | number | date | textarea | select | provider |
 *        checkbox | ssn
 */
export default function FormField({
  field,
  value,
  error,
  onChange,
  onBlur,
  disabled = false,
  providers,
  guard = true
}) {
  const [revealed, setRevealed] = useState(false)
  const [hint, setHint] = useState('')
  const hintTimer = useRef(null)

  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current) }, [])

  const id = `sn-${field.name}`
  const errorId = `${id}-error`
  const helpId = `${id}-help`
  const hintId = `${id}-hint`

  const describedBy = [error ? errorId : '', field.help ? helpId : ''].filter(Boolean).join(' ') || undefined

  const common = {
    id,
    name: field.name,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    onBlur: () => onBlur?.(field.name)
  }

  const showHint = message => {
    if (!message) return
    setHint(message)
    if (hintTimer.current) clearTimeout(hintTimer.current)
    hintTimer.current = setTimeout(() => setHint(''), 2400)
  }

  const caretOf = element => {
    try {
      const start = element?.selectionStart
      return Number.isInteger(start) ? start : null
    } catch {
      return null
    }
  }

  const refuse = event => {
    event.preventDefault()
    showHint(blockedHint(field))
  }

  const onKeyDown = guard
    ? event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
        const element = event.currentTarget
        if (keystrokeBlocked(field, element.value, caretOf(element), event.key)) refuse(event)
      }
    : undefined

  const onPaste = guard
    ? event => {
        const pasted = event.clipboardData?.getData('text') ?? ''
        const element = event.currentTarget
        if (pasteBlocked(field, element.value, caretOf(element), pasted)) refuse(event)
      }
    : undefined

  const set = event => onChange(field.name, event.target.value)

  const setPhone = event => onChange(field.name, phoneDigits(event.target.value))

  /**
   * `sn-field--invalid` is what sn-validation.css hangs the red outline on. It
   * is present only while this field has a message, so a valid field is
   * untouched — same markup, same colours as before this change.
   */
  const wrapperClass = `sn-field${field.half ? ' sn-field--half' : ''}${error ? ' sn-field--invalid' : ''}`

  /**
   * A required field is marked with a red asterisk and nothing else — no
   * "optional" chip on the rest, matching the Register-a-patient dialog.
   */
  const label = (
    <label className="sn-field__label" htmlFor={id}>
      {field.label}
      {field.required ? <span className="sn-field__required" aria-hidden="true">*</span> : null}
    </label>
  )

  const footer = (
    <>
      {field.help ? <p className="sn-field__help" id={helpId}>{field.help}</p> : null}
      <p className="sn-field__hint" id={hintId} aria-live="polite">{hint}</p>
      <p className="sn-field__error" id={errorId} aria-live="polite">{error || ''}</p>
    </>
  )

  if (field.type === 'checkbox') {
    return (
      <div className={wrapperClass}>
        <label className="form-check d-flex align-items-start gap-2" htmlFor={id}>
          <input
            {...common}
            type="checkbox"
            className="form-check-input mt-1"
            checked={field.inverted ? !value : Boolean(value)}
            onChange={event => onChange(field.name, field.inverted ? !event.target.checked : event.target.checked)}
          />
          <span>{field.label}</span>
        </label>
        {footer}
      </div>
    )
  }

  let control

  if (field.type === 'select' || field.type === 'provider') {
    const options =
      field.type === 'provider'
        ? (providers || []).map(provider => ({ value: String(provider.id), label: provider.name }))
        : field.options || []

    control = (
      <select {...common} className={`form-select${error ? ' is-invalid' : ''}`} value={value ?? ''} onChange={set}>
        <option value="" hidden />
        {options.map(option => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    )
  } else if (field.type === 'textarea') {
    control = (
      <textarea
        {...common}
        className={`form-control${error ? ' is-invalid' : ''}`}
        rows={field.rows || 3}
        maxLength={field.maxLength || LIMITS.NOTES_MAX}
        value={value ?? ''}
        onChange={set}
        placeholder={field.placeholder}
      />
    )
  } else if (field.type === 'ssn') {
    control = (
      <div className="input-group">
        <input
          {...common}
          className={`form-control${error ? ' is-invalid' : ''}`}
          type={revealed ? 'text' : 'password'}
          inputMode="numeric"
          autoComplete="new-password"
          spellCheck={false}
          maxLength={LIMITS.SSN_DIGITS}
          value={value ?? ''}
          onChange={set}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder="111222333"
        />
        <button
          type="button"
          className="btn btn-outline-light"
          onClick={() => setRevealed(current => !current)}
          onMouseDown={event => event.preventDefault()}
          disabled={disabled}
          aria-controls={id}
          aria-pressed={revealed}
          aria-label={revealed ? 'Hide social security number' : 'Show social security number'}
          title={revealed ? 'Hide' : 'Show'}
        >
          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    )
  } else {
    const isTel = field.type === 'tel'
    const type = isTel
      ? 'tel'
      : field.type === 'email'
        ? 'email'
        : field.type === 'date'
          ? 'date'
          : field.type === 'number'
            ? 'number'
            : 'text'

    control = (
      <input
        {...common}
        className={`form-control${error ? ' is-invalid' : ''}`}
        type={type}
        inputMode={isTel ? 'numeric' : field.type === 'number' ? 'decimal' : undefined}
        pattern={isTel ? '[0-9]*' : undefined}
        autoComplete={field.type === 'date' ? 'bday' : 'off'}
        spellCheck={field.type === 'text' ? false : undefined}
        maxLength={isTel ? LIMITS.PHONE_DIGITS : field.maxLength}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value ?? ''}
        onChange={isTel ? setPhone : set}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder={field.placeholder}
      />
    )
  }

  return (
    <div className={wrapperClass}>
      {label}
      {control}
      {footer}
    </div>
  )
}
