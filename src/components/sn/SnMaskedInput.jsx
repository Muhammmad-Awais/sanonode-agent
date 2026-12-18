import { useCallback, useId, useRef, useState } from 'react'

import { MASKS, digitsOf, formatMask, maskMaxLength, parseMask } from './masks'

/**
 * SnMaskedInput — one masked text input.
 * ============================================================================
 *   <SnMaskedInput mask="phone" value={phone} onChange={setPhone} />
 *   <SnMaskedInput mask="ssn"   value={ssn}   onChange={setSsn} />
 *
 * • `value` is ALWAYS the stored value (digits), never the painted one.
 * • `onChange` receives the stored value: `(next, name)`, so it drops straight
 *   into the same handler shape as a plain `<input onChange>`.
 * • The digits stop at the mask's cap — typing, pasting and autofill alike: the
 *   input carries `maxLength`, and `parseMask` trims whatever gets through.
 * • The caret is put back after the next paint, so typing in the middle of
 *   "(614) 555-0101" does not jump to the end on every keystroke.
 *
 * All formatting rules live in ./masks.js — this component only wires them to
 * an <input>, so every module gets identical behaviour for free.
 */
export default function SnMaskedInput({
  mask,
  name,
  value,
  onChange,
  onBlur,
  id,
  className = 'form-control',
  placeholder,
  disabled,
  readOnly,
  autoComplete,
  required,
  error,
  inputRef,
  onKeyDown,
  ...rest
}) {
  const generated = useId()
  const inputId = id || `sn-mask-${name || generated}`
  const nodeRef = useRef(null)
  const caretRef = useRef(null)

  const maskDef = MASKS[mask]
  const painted = maskDef ? formatMask(mask, value) : (value ?? '')

  /* Keep the caret where the user left it: applied after React paints the new
     value, so "(614) 55" → "(614) 555" does not force the cursor to the end. */
  const restoreCaret = useCallback(() => {
    const node = nodeRef.current
    const caret = caretRef.current
    if (!node || caret == null) return
    try {
      node.setSelectionRange(caret, caret)
    } catch {
      /* type="number" and friends have no selection API — nothing to restore */
    }
    caretRef.current = null
  }, [])

  const handleChange = event => {
    const typed = event.target.value
    const caret = event.target.selectionStart

    if (!maskDef) {
      onChange?.(typed, name)
      return
    }

    const nextStored = parseMask(mask, typed)
    // How many digits sit to the left of the caret? Rebuild the caret from that,
    // so the punctuation we insert is skipped over rather than counted.
    const digitsBefore = digitsOf(typed.slice(0, caret ?? typed.length)).length
    caretRef.current = positionForDigit(paintedAndNext(nextStored), digitsBefore)

    onChange?.(nextStored, name)
  }

  const paintedAndNext = nextStored => (maskDef ? maskDef.format(nextStored) : nextStored)

  return (
    <input
      {...rest}
      id={inputId}
      ref={node => {
        nodeRef.current = node
        if (typeof inputRef === 'function') inputRef(node)
        else if (inputRef) inputRef.current = node
      }}
      className={className}
      type={rest.type || 'text'}
      name={name}
      value={painted}
      onChange={handleChange}
      onBlur={event => {
        restoreCaret()
        onBlur?.(name, event)
      }}
      onKeyDown={event => {
        onKeyDown?.(event)
        // A vertical caret move re-renders with a new value; re-sync on next paint.
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
          const node = event.currentTarget
          const caret = node.selectionStart
          const digitsBefore = digitsOf(node.value.slice(0, caret ?? 0)).length
          caretRef.current = positionForDigit(node.value, digitsBefore)
        }
      }}
      placeholder={placeholder}
      autoComplete={autoComplete ?? maskDef?.autoComplete}
      inputMode={maskDef?.inputMode || rest.inputMode}
      /* A capped mask wins; an uncapped one (digits, alphanumeric) keeps the
         caller's own maxLength instead of dropping it. */
      maxLength={maskDef ? maskMaxLength(mask) ?? rest.maxLength : rest.maxLength}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-required={required || undefined}
      spellCheck={false}
    />
  )
}

/**
 * The caret position that leaves N digits to its left. "61455" with 3 digits
 * before it ⇒ after "(614) " (index 6), so the next digit lands in the group.
 */
function positionForDigit(painted, digitsBefore) {
  if (!digitsBefore) return 0
  let seen = 0
  for (let index = 0; index < painted.length; index += 1) {
    if (/\d/.test(painted[index])) {
      seen += 1
      if (seen === digitsBefore) return index + 1
    }
  }
  return painted.length
}
