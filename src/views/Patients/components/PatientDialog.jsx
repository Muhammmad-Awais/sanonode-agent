import { useEffect, useRef } from 'react'

import { Icon } from '../../../components/sn'

const FOCUSABLE =
  'a[href], area[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

const focusables = panel =>
  Array.from(panel?.querySelectorAll?.(FOCUSABLE) || []).filter(
    element => element.offsetParent !== null || element === document.activeElement
  )

/**
 * The overlay shell for the patient dialogs — the same shape the rest of the app
 * uses: a dimmed backdrop, one centred card, a header with the title and a close
 * button, a body that scrolls on its own, and a footer pinned to the bottom.
 *
 * The component only composes. Every piece of behaviour the dialogs already had
 * stays where it was: the form still owns its state, its submit and its dirty
 * check, and the Escape / backdrop / focus handling here only calls `onClose`,
 * which is the same callback the header's close button calls. Anything the view
 * does on close (a discard confirm, for example) therefore still runs.
 */
export default function PatientDialog({
  open,
  title,
  subtitle,
  icon,
  onClose,
  busy = false,
  closeLabel = 'Close dialog',
  labelledBy = 'pat-dialog-title',
  describedBy,
  width = '62rem',
  footer,
  children
}) {
  const panelRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const busyRef = useRef(busy)
  busyRef.current = busy

  /* Moves focus into the dialog once, and hands it back to whatever opened the
     dialog when it closes — so keyboard users are not dropped at the top of the
     document. */
  const restoreRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    restoreRef.current = document.activeElement
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      const first = panel.querySelector('[data-dialog-autofocus]') || focusables(panel)[0] || panel
      first.focus?.({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(frame)
      restoreRef.current?.focus?.({ preventScroll: true })
    }
  }, [open])

  /* Escape closes through the same path as the close button, and Tab cycles
     inside the card instead of escaping to the page behind it. */
  useEffect(() => {
    if (!open) return undefined

    const onKeyDown = event => {
      if (event.key === 'Escape') {
        if (busyRef.current) return
        event.preventDefault()
        event.stopPropagation()
        closeRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const items = focusables(panel)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (!panel.contains(document.activeElement)) {
        event.preventDefault()
        first.focus({ preventScroll: true })
        return
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  /* The page behind the dialog must not scroll while the card is up. */
  useEffect(() => {
    if (!open) return undefined
    const { body } = document
    const previous = body.style.overflow
    body.style.overflow = 'hidden'
    return () => {
      body.style.overflow = previous
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="pat-dialog"
      role="presentation"
      onMouseDown={event => {
        if (busy) return
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        className="pat-dialog__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        ref={panelRef}
        tabIndex={-1}
        style={{ '--pat-dialog-width': width }}
      >
        <header className="pat-dialog__head">
          {icon ? (
            <span className="pat-dialog__icon" aria-hidden="true">
              <Icon icon={icon} size={18} />
            </span>
          ) : null}
          <div className="pat-dialog__heading">
            <h2 className="pat-dialog__title" id={labelledBy}>
              {title}
            </h2>
            {subtitle ? (
              <p className="pat-dialog__subtitle" id={describedBy}>
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="pat-dialog__close"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel}
          >
            <Icon icon="x" size={17} />
          </button>
        </header>

        <div className="pat-dialog__body">{children}</div>

        {footer ? <footer className="pat-dialog__foot">{footer}</footer> : null}
      </div>
    </div>
  )
}
