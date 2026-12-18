import { useEffect, useRef } from 'react'

import Icon from '../../../components/sn/Icon'

/**
 * Same confirm shell as the Patients module (.sn-dialog__panel--confirm),
 * with a shorter cancel-first focus order and Escape handling.
 */
export default function ConfirmDialog({
  open,
  title,
  text,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'warn',
  busy,
  onConfirm,
  onCancel
}) {
  const cancelRef = useRef(null)
  const previousFocus = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    previousFocus.current = document.activeElement
    cancelRef.current?.focus()

    const onKeyDown = event => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', onKeyDown)

    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = overflow
      if (previousFocus.current?.focus) previousFocus.current.focus()
    }
  }, [open, busy, onCancel])

  if (!open) return null

  return (
    <div
      className="sn-dialog"
      role="presentation"
      onMouseDown={event => event.target === event.currentTarget && !busy && onCancel()}
    >
      <div
        className="sn-dialog__panel sn-dialog__panel--confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="usr-confirm-title"
        aria-describedby="usr-confirm-text"
      >
        <div className="sn-dialog__head">
          <div className="d-flex align-items-start gap-2">
            <span className={`sn-dialog__icon sn-dialog__icon--${tone}`} aria-hidden="true">
              <Icon icon={tone === 'danger' ? 'alert' : 'shield'} size={18} />
            </span>
            <div>
              <h2 className="sn-dialog__title" id="usr-confirm-title">
                {title}
              </h2>
              <p className="sn-dialog__text" id="usr-confirm-text">
                {text}
              </p>
              {detail ? <p className="sn-dialog__text sn-dialog__text--muted">{detail}</p> : null}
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
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
