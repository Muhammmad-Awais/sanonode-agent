import { useEffect } from 'react'
import { X } from 'react-feather'

/**
 * Dialog shell only: head + slot. The form inside owns its own
 * <form>, body and footer so there is never a nested form.
 */
export default function FormDialog({ title, subtitle, onClose, busy = false, children }) {
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape' && !busy) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  return (
    <div className="sn-dialog" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sn-dialog__panel">
        <div className="sn-dialog__head">
          <div>
            <h2 className="sn-dialog__title">{title}</h2>
            {subtitle ? <p className="sn-card__hint mb-0">{subtitle}</p> : null}
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} disabled={busy} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
