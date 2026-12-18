import { useState } from 'react'

import Icon from './Icon'
import Select from './Select'
import SnMaskedInput from './SnMaskedInput'
import TimePicker from './TimePicker'
import { isMask } from './masks'
import { LIMITS } from '../../utils/validation'
import { keystrokeBlocked, pasteBlocked, phoneDigits } from '../../utils/inputGuards'
import './sn-ui.css'

/* ── auto-growing textarea (field.autoGrow) ───────────────────────────────
 * Height follows the content: one line when empty, taller as the user types,
 * and it also honours a manual drag (resize: vertical) because we only ever
 * grow to scrollHeight, never below the CSS min-height. */
const autoGrow = el => {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}
const autoGrowRef = el => autoGrow(el) // sizes correctly on mount / when editing an existing record


/**
 * Field — the one form field for every module.
 * ============================================================================
 * Renders  label · control · (error)  — nothing else. No help text, no hint
 * lane, no "optional" chip. A refused keystroke is simply refused; the only
 * thing that ever appears under a control is a validation message.
 *
 * TWO CALL SHAPES, one component
 *
 *   1. Descriptor (Patients / Providers / Insurance / Practice):
 *        <Field field={spec} value={v} error={e}
 *               onChange={(name, value) => …} onBlur={name => …} />
 *
 *   2. Flat props (Users):
 *        <Field name="email" label="Email" type="email" value={v} error={e}
 *               onChange={(value, name) => …} onBlur={name => …} />
 *
 *   The flat shape is detected by the absence of `field`; its onChange is
 *   value-first, exactly as Users' own Field was.
 *
 * SPEC  { name, label, type, required, half, wide, placeholder, options,
 *         maxLength, min, max, step, rows, shape, mask, inverted, checkLabel,
 *         digitsOnly, alphanumeric, uppercase, maxDate, autoComplete, inputMode }
 *
 * TYPES text · email · number · date · time · textarea · tel · select · provider ·
 *       practice · creatable · checkbox · ssn · password
 *
 *   tel        → phone mask (display "(614) 555-0101", stores 10 digits)
 *   ssn        → digits only, hidden by default, eye to reveal
 *   password   → eye to reveal; caret and value untouched by the toggle
 *   provider   → options come from the `providers` prop  ({ id, name })
 *   practice   → options come from the `practiceOptions` prop
 *   creatable  → Select that also accepts a typed value
 *
 * IDS  `${idPrefix}${name}` — default prefix "sn-field-". Modules that focus a
 *      field by id after a failed submit pass their own prefix.
 */
export default function Field(props) {
  const flat = !props.field
  const field = flat ? specFromFlat(props) : props.field

  const {
    value,
    error,
    onBlur,
    disabled = false,
    readOnly = false,
    providers,
    practiceOptions,
    guard = true,
    idPrefix = 'sn-field-',
    className = '',
    style
  } = props

  // Normalise the two onChange shapes to (name, value).
  const emit = (name, next, option) => {
    if (!props.onChange) return
    if (flat) props.onChange(next, name, option)
    else props.onChange(name, next, option)
  }

  const [revealed, setRevealed] = useState(false)

  const id = `${idPrefix}${field.name}`
  const errorId = `${id}-error`
  const invalid = Boolean(error)

  const common = {
    id,
    name: field.name,
    disabled,
    /* readOnly keeps the value visible, copyable and submitted, but not editable
       (e.g. User Name / Email while editing a user). */
    readOnly: readOnly || undefined,
    tabIndex: readOnly ? -1 : undefined,
    'aria-invalid': invalid ? 'true' : undefined,
    'aria-describedby': invalid ? errorId : undefined,
    onBlur: () => onBlur?.(field.name)
  }

  /* ---- as-you-type guards: refuse silently --------------------------- */

  const caretOf = element => {
    try {
      const start = element?.selectionStart
      return Number.isInteger(start) ? start : null
    } catch {
      return null
    }
  }

  const guarded = guard && (field.shape || field.type === 'date' || field.type === 'number')

  const onKeyDown = guarded
    ? event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
        const element = event.currentTarget
        if (keystrokeBlocked(field, element.value, caretOf(element), event.key)) event.preventDefault()
      }
    : undefined

  const onPaste = guarded
    ? event => {
        const pasted = event.clipboardData?.getData('text') ?? ''
        const element = event.currentTarget
        if (pasteBlocked(field, element.value, caretOf(element), pasted)) event.preventDefault()
      }
    : undefined

  /* ---- value shaping (Providers' digitsOnly / alphanumeric / uppercase) */

  const shape = raw => {
    let text = raw ?? ''
    if (field.digitsOnly) text = text.replace(/\D/g, '')
    else if (field.alphanumeric) text = text.replace(/[^a-zA-Z0-9-]/g, '')
    if (field.uppercase) text = text.toUpperCase()
    if (field.maxLength && (field.digitsOnly || field.alphanumeric || field.uppercase)) text = text.slice(0, field.maxLength)
    return text
  }

  const set = event => emit(field.name, shape(event.target.value))

  /* ---- the message ---------------------------------------------------- */

  const message = invalid ? (
    <p className="sn-field__error" id={errorId} role="alert" title={error}>
      <Icon icon="alert" size={11} />
      <span>{error}</span>
    </p>
  ) : null

  const wrapperClass = [
    'sn-ui',
    'sn-field',
    field.half ? 'sn-field--half' : '',
    field.wide ? 'sn-field--wide' : '',
    invalid ? 'sn-field--invalid' : '',
    className
  ]
    .filter(Boolean)
    .join(' ')

  /* ---- checkbox -------------------------------------------------------- */

  if (field.type === 'checkbox') {
    const checked = field.inverted ? !value : Boolean(value)
    const text = typeof field.checkLabel === 'function' ? field.checkLabel(value) : field.checkLabel || field.label
    return (
      <div className={`${wrapperClass} sn-field--check`} style={style}>
        {field.heading ? <span className="sn-field__label">{field.heading}</span> : null}
        <label className="sn-check" htmlFor={id}>
          <input
            {...common}
            type="checkbox"
            className="sn-check__input"
            checked={checked}
            onChange={event => emit(field.name, field.inverted ? !event.target.checked : event.target.checked)}
          />
          <span className="sn-check__box" aria-hidden="true">
            <Icon icon="check" size={11} />
          </span>
          <span className="sn-check__label">{text}</span>
        </label>
        {message}
      </div>
    )
  }

  /* ---- the control ----------------------------------------------------- */

  let control

  if (field.type === 'select' || field.type === 'provider' || field.type === 'practice' || field.type === 'creatable') {
    const options =
      field.type === 'provider'
        ? (providers || []).map(provider => ({ value: String(provider.id), label: provider.name }))
        : field.type === 'practice'
          ? practiceList(practiceOptions)
          : field.options || []

    control = (
      <Select
        id={id}
        name={field.name}
        options={options}
        value={value ?? ''}
        onChange={(next, option) => emit(field.name, next, option)}
        onBlur={() => onBlur?.(field.name)}
        placeholder={
          field.placeholder ||
          (field.type === 'provider' ? 'Select a provider' : field.type === 'practice' ? 'Select practice…' : field.type === 'creatable' ? 'Select or type…' : 'Select…')
        }
        disabled={disabled}
        loading={field.loading || props.isLoading}
        isClearable={field.isClearable ?? props.isClearable ?? !field.required}
        isSearchable={field.isSearchable ?? true}
        creatable={field.type === 'creatable'}
        invalid={invalid}
        ariaDescribedBy={invalid ? errorId : undefined}
      />
    )
  } else if (field.type === 'textarea') {
    control = (
      <textarea
        {...common}
        className={`form-control${field.autoGrow ? ' sn-textarea--auto' : ''}`}
        rows={field.rows || 3}
        maxLength={field.maxLength || LIMITS.NOTES_MAX}
        value={value ?? ''}
        ref={field.autoGrow ? autoGrowRef : undefined}
        onChange={event => {
          if (field.autoGrow) autoGrow(event.target)
          set(event)
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder={field.placeholder}
      />
    )
  } else if (field.type === 'ssn') {
    control = (
      <div className="sn-input-group">
        <input
          {...common}
          className="form-control sn-input-group__control"
          type={revealed ? 'text' : 'password'}
          inputMode="numeric"
          autoComplete="new-password"
          spellCheck="false"
          maxLength={LIMITS.SSN_DIGITS}
          value={value ?? ''}
          onChange={event => emit(field.name, event.target.value.replace(/\D/g, '').slice(0, LIMITS.SSN_DIGITS))}
          placeholder={field.placeholder || '111223333'}
        />
        <RevealButton
          revealed={revealed}
          onToggle={() => setRevealed(current => !current)}
          disabled={disabled}
          controls={id}
          what="social security number"
        />
      </div>
    )
  } else if (field.type === 'password') {
    control = (
      <div className="sn-input-group">
        <input
          {...common}
          className="form-control sn-input-group__control"
          type={revealed ? 'text' : 'password'}
          autoComplete={field.autoComplete || 'new-password'}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck="false"
          maxLength={field.maxLength}
          value={value ?? ''}
          onChange={event => emit(field.name, event.target.value)}
          placeholder={field.placeholder}
        />
        <RevealButton
          revealed={revealed}
          onToggle={() => setRevealed(current => !current)}
          disabled={disabled}
          controls={id}
          what={String(field.label || 'password').toLowerCase()}
        />
      </div>
    )
  } else if (field.type === 'tel' || isMask(field.mask)) {
    const mask = isMask(field.mask) ? field.mask : 'phone'
    control = (
      <SnMaskedInput
        {...common}
        mask={mask}
        className="form-control"
        value={value ?? ''}
        onChange={next => emit(field.name, mask === 'phone' ? phoneDigits(next) : next)}
        onBlur={() => onBlur?.(field.name)}
        placeholder={field.placeholder || (mask === 'phone' ? '(555) 123-4567' : undefined)}
        autoComplete={field.autoComplete}
        maxLength={field.maxLength}
        error={invalid || undefined}
      />
    )
  } else if (field.type === 'time') {
    control = <TimePicker id={id} name={field.name} value={value} onChange={next => emit(field.name, next)} onBlur={onBlur} disabled={disabled} invalid={invalid} minuteStep={field.minuteStep || 1} ariaLabel={field.label} />
  } else if (field.type === 'date') {
    const max = field.maxDate === 'today' ? todayIso() : field.maxDate || field.max
    control = (
      <input
        {...common}
        className="form-control"
        type="date"
        autoComplete={field.autoComplete || (field.name === 'dateOfBirth' ? 'bday' : 'off')}
        min={field.min}
        max={max}
        value={value ?? ''}
        onChange={set}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
    )
  } else {
    const type = field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'time' ? 'time' : 'text'
    control = (
      <input
        {...common}
        className="form-control"
        type={type}
        inputMode={field.inputMode || (field.digitsOnly ? 'numeric' : field.type === 'number' ? 'decimal' : undefined)}
        autoComplete={field.autoComplete || (field.type === 'email' ? 'email' : 'off')}
        spellCheck={field.type === 'text' ? 'false' : undefined}
        maxLength={field.maxLength}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value ?? ''}
        onChange={set}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder={field.placeholder}
      />
    )
  }

  return (
    <div className={wrapperClass} style={style}>
      <label className="sn-field__label" htmlFor={id}>
        {field.label}
        {field.required ? (
          <span className="sn-field__required" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {control}
      {message}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

function RevealButton({ revealed, onToggle, disabled, controls, what }) {
  return (
    <button
      type="button"
      className="sn-input-group__action"
      onClick={onToggle}
      onMouseDown={event => event.preventDefault()}
      disabled={disabled}
      aria-controls={controls}
      aria-pressed={revealed}
      aria-label={revealed ? `Hide ${what}` : `Show ${what}`}
      title={revealed ? 'Hide' : 'Show'}
    >
      <Icon icon={revealed ? 'eyeOff' : 'eye'} size={16} />
    </button>
  )
}

/** Flat props → the spec the descriptor path understands. */
function specFromFlat({
  name,
  label,
  type = 'text',
  required,
  placeholder,
  options,
  autoComplete,
  maxLength,
  inputMode,
  mask,
  half,
  wide,
  shape,
  min,
  max,
  step,
  rows,
  autoGrow,
  inverted,
  checkLabel,
  heading,
  isClearable,
  isSearchable
}) {
  return {
    name,
    label,
    type,
    required,
    placeholder,
    options,
    autoComplete,
    maxLength,
    inputMode,
    mask,
    half,
    wide,
    shape,
    min,
    max,
    step,
    rows,
    autoGrow,
    inverted,
    checkLabel,
    heading,
    isClearable,
    isSearchable
  }
}

/** Practice options arrive as { id, name } rows or ready { value, label } pairs. */
function practiceList(list) {
  return (list || []).map(item =>
    item && item.value !== undefined ? item : { value: String(item.id ?? item.practiceId ?? ''), label: item.name ?? item.practiceName ?? String(item.id ?? '') }
  )
}

const todayIso = () => new Date().toISOString().slice(0, 10)
