import { Spinner } from 'react-bootstrap'

import Icon from './Icon'

export default function PrimaryCell({ children, onClick, title, busy = false }) {
  if (!onClick) {
    return <span className="sn-primary-cell">{children}</span>
  }

  return (
    <button
      type="button"
      className={`sn-primary-cell sn-primary-cell--button${busy ? ' sn-primary-cell--busy' : ''}`}
      onClick={onClick}
      title={title}
      disabled={busy}
      aria-busy={busy || undefined}
    >
      <span className="sn-primary-cell__body">{children}</span>
      <span className="sn-primary-cell__trail" aria-hidden="true">
        {busy ? <Spinner animation="border" size="sm" /> : <Icon icon="chevronRight" size={14} />}
      </span>
    </button>
  )
}
