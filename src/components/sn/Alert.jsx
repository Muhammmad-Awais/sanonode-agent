import Icon from './Icon'
import './sn-ui.css'

const ICONS = { error: 'alert', warn: 'shield', ok: 'check', info: 'info' }

/**
 * Alert — a banner inside a card or dialog.
 *
 *   <Alert tone="error">The plan could not be saved.</Alert>
 *   <Alert tone="warn" detail="Reference 7f3a…" onDismiss={…}>…</Alert>
 *
 * `action` renders at the right (e.g. a Retry button); `onDismiss` adds the X.
 * tone: error · warn · ok · info.  `role` follows the tone (alert vs status).
 * Accepts the legacy names too: tone="success" → ok, tone="warning" → warn.
 */
export default function Alert({ tone = 'info', children, text, detail, action, onDismiss, className = '' }) {
  const t = tone === 'success' ? 'ok' : tone === 'warning' ? 'warn' : tone === 'danger' ? 'error' : tone
  return (
    <div className={`sn-ui sn-alert sn-alert--${t} ${className}`.trim()} role={t === 'error' ? 'alert' : 'status'}>
      <Icon icon={ICONS[t] || 'info'} size={16} />
      <div>
        <p className="mb-0">{children ?? text}</p>
        {detail ? <p className="sn-card__hint mb-0">{detail}</p> : null}
      </div>
      {action ? <div className="sn-alert__action ms-auto">{action}</div> : null}
      {onDismiss ? (
        <button type="button" className="btn btn-icon sn-alert__dismiss" aria-label="Dismiss message" onClick={onDismiss}>
          <Icon icon="x" size={15} />
        </button>
      ) : null}
    </div>
  )
}
