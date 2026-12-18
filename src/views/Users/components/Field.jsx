import { useId, useState } from 'react'
import { Eye, EyeOff } from 'react-feather'

import SnMaskedInput from '../../../components/sn/SnMaskedInput'
import SnSelect from '../../../components/sn/SnSelect'

/**
 * One form field, wired to the fixed-height contract:
 * label · control · message lane (always reserved, 1rem tall).
 * The error replaces the lane so nothing jumps.
 *
 * No help/hint text: the label says what the field is, the placeholder says the
 * shape ("(412) 555-0142"), and the only thing that ever appears under a field
 * is a real error. That is a deliberate product decision, not an omission.
 *
 * Two shared controls do the work:
 *   • `type="select"` → SnSelect  (searchable, no "All …" option)
 *   • `mask="phone"`  → SnMaskedInput (formats on screen, stores digits, caps)
 *
 * A `type="password"` field also carries a reveal button (the eye), because a
 * mistyped password you cannot see is the most common way to fail this form:
 *   • it only swaps the INPUT's `type` — the value, the name and what is posted
 *     never change, so nothing downstream has to know it exists;
 *   • it is `type="button"`, so pressing it never submits the form;
 *   • it is a real toggle for a keyboard and a screen reader (`aria-pressed`
 *     plus a label that says what the next click will do);
 *   • each field keeps its own state — revealing "Password" does not reveal
 *     "Confirm password";
 *   • it starts hidden on every open, so a revealed password is never left on
 *     screen behind the next person;
 *   • after toggling, focus and the caret stay exactly where they were.
 */
export default function Field({
  label,
  name,
  type = 'text',
  value,
  onChange,
  onBlur,
  error,
  required,
  placeholder,
  options,
  autoComplete,
  maxLength,
  inputMode,
  mask,
  disabled,
  className = '',
  controlClassName = 'form-control',
  isClearable,
  isLoading
}) {
  const id = useId()
  const fieldId = `usr-${name}-${id}`
  const errorId = `${fieldId}-error`

  const invalid = Boolean(error)

  /* Only a password field gets the eye, and it always starts hidden. */
  const revealable = type === 'password' && !mask
  const [revealed, setRevealed] = useState(false)

  const control = () => {
    if (type === 'select') {
      return (
        <SnSelect
          inputId={fieldId}
          name={name}
          value={value ?? ''}
          onChange={onChange}
          options={options}
          placeholder={placeholder || 'Select…'}
          error={undefined}
          isDisabled={disabled}
          isClearable={isClearable}
          isLoading={isLoading}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
        />
      )
    }

    /* Same props for both text controls; only the change signature differs
       (a mask hands back the stored value, a plain input hands back an event). */
    const shared = {
      id: fieldId,
      name,
      value: value ?? '',
      onBlur,
      placeholder,
      autoComplete,
      maxLength,
      inputMode,
      disabled,
      className: controlClassName,
      'aria-invalid': invalid || undefined,
      'aria-describedby': invalid ? errorId : undefined
    }

    if (mask) {
      return <SnMaskedInput {...shared} mask={mask} error={invalid || undefined} onChange={onChange} />
    }

    return (
      <input
        {...shared}
        type={revealable && revealed ? 'text' : type}
        onChange={event => onChange(event.target.value, name)}
        /* a revealed password is still a password: no autocorrect, no spellcheck */
        autoCapitalize={revealable ? 'off' : undefined}
        autoCorrect={revealable ? 'off' : undefined}
        spellCheck={revealable || type === 'email' || name === 'userName' ? false : undefined}
      />
    )
  }

  /**
   * Flip the input between password and text WITHOUT moving the caret.
   *
   * Changing `type` makes some browsers drop the selection and, worse, reset the
   * field's scroll to the start — so the person who just clicked the eye ends up
   * looking at a different part of what they typed. The caret is read before the
   * swap and put back after it, in the same frame.
   */
  const toggleReveal = event => {
    const input = event.currentTarget.parentElement?.querySelector('input')
    const start = input?.selectionStart
    const end = input?.selectionEnd
    setRevealed(current => !current)
    if (!input) return
    requestAnimationFrame(() => {
      if (document.activeElement !== input) input.focus({ preventScroll: true })
      if (typeof start === 'number' && typeof end === 'number') {
        try {
          input.setSelectionRange(start, end)
        } catch {
          /* some input types refuse a selection range; the value is unaffected */
        }
      }
    })
  }

  return (
    <div
      className={`sn-field${invalid ? ' sn-field--invalid' : ''}${revealable ? ' sn-field--reveal' : ''} ${className}`.trim()}
    >
      <label className="sn-field__label" htmlFor={fieldId}>
        {label}
        {required ? (
          <span className="sn-field__required" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>

      {revealable ? (
        <div className="sn-field__control">
          {control()}
          <button
            type="button"
            /* not in the tab order of the form's flow: Tab goes label → input → eye → next field */
            className="sn-field__reveal"
            onClick={toggleReveal}
            aria-pressed={revealed}
            aria-controls={fieldId}
            aria-label={revealed ? `Hide ${String(label || 'password').toLowerCase()}` : `Show ${String(label || 'password').toLowerCase()}`}
            title={revealed ? 'Hide' : 'Show'}
            tabIndex={0}
            disabled={disabled}
          >
            {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        </div>
      ) : (
        control()
      )}

      {/* the reserved lane: empty until there is something true to say */}
      <p className="sn-field__error" id={errorId} role={invalid ? 'alert' : undefined}>
        {error || ''}
      </p>
    </div>
  )
}
