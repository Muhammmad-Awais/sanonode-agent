import { useEffect, useRef } from 'react'

import Icon from './Icon'
import './sn-ui.css'

/**
 * Dialog — the one modal shell.
 * ============================================================================
 *   <Dialog title="Edit practice" subtitle="…" onClose={…} busy={saving} size="lg">
 *     <form …>
 *       <div className="sn-dialog__body">…</div>
 *       <footer className="sn-dialog__foot">…</footer>
 *     </form>
 *   </Dialog>
 *
 * The shell owns: overlay, panel, head (title · subtitle · close), Escape,
 * backdrop click, body scroll lock, and focus restore on close. The content
 * owns its own <form>, body and footer, so there is never a nested form.
 *
 * • `busy` disables Escape / backdrop / the X while a save is in flight.
 * • `size`  sm · md · lg (default) · xl.
 * • `panelClassName` is for a module that needs a hook on the panel
 *   (e.g. `sn-dialog__panel--user`); the look stays shared.
 * • Pass `open={false}` to render nothing (handy when the host keeps a flag).
 */
export default function Dialog({
  open = true,
  title,
  subtitle,
  onClose,
  busy = false,
  size = 'lg',
  panelClassName = '',
  closeLabel = 'Close',
  labelledBy,
  children
}) {
  const previousFocus = useRef(null)
  const titleId = labelledBy || 'sn-dialog-title'

  // Latest callbacks live in refs so the effect below never re-runs because a
  // parent re-rendered (a fresh onClose per render used to re-run the cleanup
  // on every keystroke and steal focus from the field being typed in).
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  useEffect(() => {
    onCloseRef.current = onClose
    busyRef.current = busy
  }, [onClose, busy])

  useEffect(() => {
    if (!open) return undefined

    previousFocus.current = document.activeElement

    const onKey = event => {
      if (event.key === 'Escape' && !busyRef.current) onCloseRef.current?.()
    }
    window.addEventListener('keydown', onKey)

    document.body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKey)
      // Unlock only if no other overlay is still open. Restoring a *saved*
      // value raced when a confirm closed together with the dialog under it
      // (the confirm had saved 'hidden') and left the page unscrollable.
      if (!document.querySelector('.sn-dialog, .swal2-container')) {
        document.body.style.overflow = ''
      }
      // Only here — when the dialog really closes — does focus go back.
      if (previousFocus.current?.focus) previousFocus.current.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="sn-ui sn-dialog"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <div
        className={`sn-dialog__panel sn-dialog__panel--${size} ${panelClassName}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : 'Dialog'}
      >
        <div className="sn-dialog__head">
          <div>
            <h2 className="sn-dialog__title" id={titleId}>
              {title}
            </h2>
            {subtitle ? <p className="sn-dialog__subtitle">{subtitle}</p> : null}
          </div>
          {onClose ? (
            <button type="button" className="btn btn-icon" onClick={onClose} disabled={busy} aria-label={closeLabel}>
              <Icon icon="x" size={16} />
            </button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  )
}
