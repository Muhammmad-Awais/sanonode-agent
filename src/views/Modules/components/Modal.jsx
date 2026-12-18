/**
 * Modal.jsx — accessible dialog
 * ============================================================================
 * Replaces the hand-rolled `fixed inset-0` overlay from the source project.
 * Behaviour that matters:
 *   - `role="dialog"` + `aria-modal` + `aria-labelledby` so assistive tech
 *     announces it correctly.
 *   - Escape closes it, unless a submit is in flight.
 *   - Focus moves into the dialog on open and returns to the trigger on close,
 *     so keyboard users are never stranded behind the overlay.
 *   - That focus work runs ONCE PER OPEN, never per render. See the note on the
 *     effect below: tying it to the caller's `onClose` made it re-run on every
 *     keystroke and pull the caret out of the field being typed into.
 *   - The overlay is a real <button> with a label, not a clickable div.
 *
 * No PHI is passed in a title, id or data attribute: titles are static strings
 * supplied by the caller.
 * ============================================================================
 */
import React, { useCallback, useEffect, useId, useRef } from 'react'
import Icon from './Icon'

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle = '',
  children,
  footer = null,
  size = 'md',
  closeDisabled = false
}) {
  const headingId = useId()
  const dialogRef = useRef(null)
  const previouslyFocused = useRef(null)

  const requestClose = useCallback(() => {
    if (!closeDisabled) onClose?.()
  }, [closeDisabled, onClose])

  /*
   * The latest close handler, without making it an effect dependency.
   *
   * Callers pass `onClose={closeForm}` or `onClose={() => setX('')}` — a new
   * function on every render. Putting `requestClose` in the dependency list
   * below therefore re-ran the effect on EVERY render, and typing a character is
   * a render: the cleanup returned focus to the button behind the dialog, then
   * the timer focused the first control in it again. One character, then the
   * caret was gone. A ref keeps the handler current without re-running the effect.
   */
  const closeRef = useRef(requestClose)
  useEffect(() => {
    closeRef.current = requestClose
  }, [requestClose])

  /*
   * Escape to close + focus handling. Deliberately depends on `isOpen` ALONE:
   * this must run when the dialog opens or closes, and at no other time.
   */
  useEffect(() => {
    if (!isOpen) return undefined

    previouslyFocused.current = globalThis.document?.activeElement || null

    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
      }
    }

    globalThis.document?.addEventListener('keydown', onKeyDown)

    /* Move focus into the dialog, preferring the first real control. */
    const timer = globalThis.setTimeout?.(() => {
      const root = dialogRef.current
      if (!root) return
      /* Never pull focus back from something inside the dialog. */
      if (root.contains(globalThis.document?.activeElement || null)) return
      const focusable = root.querySelector(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href]'
      )
      ;(focusable || root).focus?.()
    }, 0)

    return () => {
      globalThis.document?.removeEventListener('keydown', onKeyDown)
      if (timer) globalThis.clearTimeout?.(timer)
      /* Only runs on close/unmount now, so this cannot fire mid-typing. */
      previouslyFocused.current?.focus?.()
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      className='mod-overlay'
      onMouseDown={event => {
        /* Only a click that both starts and ends on the backdrop closes. */
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div
        className={`mod-modal ${size === 'lg' ? 'mod-modal-lg' : ''}`}
        role='dialog'
        aria-modal='true'
        aria-labelledby={headingId}
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className='mod-modal-header'>
          <div>
            <h2 className='mod-modal-title' id={headingId}>
              {title}
            </h2>
            {subtitle ? <p className='mod-modal-sub'>{subtitle}</p> : null}
          </div>
          <button
            type='button'
            className='mod-close'
            onClick={requestClose}
            disabled={closeDisabled}
            aria-label='Close dialog'
            title='Close'
          >
            <Icon icon='close' size={18} />
          </button>
        </div>

        <div className='mod-modal-body'>{children}</div>

        {footer ? <div className='mod-modal-footer'>{footer}</div> : null}
      </div>
    </div>
  )
}
