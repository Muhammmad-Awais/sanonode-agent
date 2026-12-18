import { useEffect, useRef } from 'react'

import Icon from './Icon'
import './sn-ui.css'

/**
 * ConfirmDialog — "Are you sure?" with a tone icon, cancel-first focus order,
 * Escape to cancel, and a busy state on the confirm button.
 *
 *   <ConfirmDialog open title="Deactivate this plan?" text="…" detail="…"
 *                  tone="danger" confirmLabel="Deactivate"
 *                  busy={pending} onConfirm={…} onCancel={…} />
 *
 * tone: 'warn' (default) · 'danger' · 'info'
 */
export default function ConfirmDialog({
  open,
  title,
  text,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busyLabel = 'Working…',
  tone = 'warn',
  busy = false,
  onConfirm,
  onCancel,
  idPrefix = 'sn-confirm'
}) {
  const cancelRef = useRef(null)
  const previousFocus = useRef(null)

  // Latest props in refs: the effect must only run on open/close, never on a
  // parent re-render (a fresh onCancel per render would re-focus Cancel).
  const onCancelRef = useRef(onCancel)
  const busyRef = useRef(busy)
  useEffect(() => {
    onCancelRef.current = onCancel
    busyRef.current = busy
  }, [onCancel, busy])

  useEffect(() => {
    if (!open) return undefined

    previousFocus.current = document.activeElement
    cancelRef.current?.focus()

    const onKeyDown = event => {
      if (event.key === 'Escape' && !busyRef.current) onCancelRef.current?.()
    }
    document.addEventListener('keydown', onKeyDown)

    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      // Unlock only if no other overlay is still open. Restoring a *saved*
      // value raced when a confirm closed together with the dialog under it
      // (the confirm had saved 'hidden') and left the page unscrollable.
      if (!document.querySelector('.sn-dialog, .swal2-container')) {
        document.body.style.overflow = ''
      }
      if (previousFocus.current?.focus) previousFocus.current.focus()
    }
  }, [open])

  if (!open) return null

  const titleId = `${idPrefix}-title`
  const textId = `${idPrefix}-text`
  const icon = tone === 'danger' ? 'alert' : tone === 'info' ? 'info' : 'shield'

  return (
    <div
      className="sn-ui sn-dialog"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && !busy && onCancel?.()}
    >
      <div
        className="sn-dialog__panel sn-dialog__panel--confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
      >
        <div className="sn-dialog__head">
          <div className="d-flex align-items-start gap-2">
            <span className={`sn-dialog__icon sn-dialog__icon--${tone}`} aria-hidden="true">
              <Icon icon={icon} size={18} />
            </span>
            <div>
              <h2 className="sn-dialog__title" id={titleId}>
                {title}
              </h2>
              <p className="sn-dialog__text" id={textId}>
                {text}
              </p>
              {detail ? <p className="sn-dialog__text">{detail}</p> : null}
            </div>
          </div>
        </div>

        <div className="sn-dialog__foot">
          <button type="button" className="btn btn-outline-light" ref={cancelRef} onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn d-flex align-items-center gap-2 ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : null}
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
