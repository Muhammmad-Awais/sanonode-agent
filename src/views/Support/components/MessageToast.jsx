import { toast } from 'react-toastify'

/**
 * MessageToast — a chat-style notification card for new messages.
 *   showMessageToast({ id, name, text, time, onOpen })
 * One toast per sender: a second message from the same person updates the
 * card ("2 new messages") instead of stacking.
 */
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?'

const hue = name => { let h = 0; for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h }

const fmtTime = iso => {
  const d = new Date(iso || Date.now())
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function MessageToastCard({ name, text, time, count, onOpen, closeToast }) {
  return (
    <div className="msg-toast" role="status">
      <div className="msg-toast__avatar" style={{ '--h': hue(name) }}>{initials(name)}</div>
      <div className="msg-toast__body">
        <div className="msg-toast__head">
          <span className="msg-toast__name">{name}</span>
          <span className="msg-toast__time">{fmtTime(time)}</span>
        </div>
        <div className="msg-toast__text">{text}</div>
        <div className="msg-toast__foot">
          <span className="msg-toast__kicker">{count > 1 ? `${count} new messages` : 'New message'}</span>
          <button type="button" className="msg-toast__action" onClick={() => { onOpen?.(); closeToast?.() }}>Reply</button>
        </div>
      </div>
      <button type="button" className="msg-toast__close" aria-label="Dismiss" onClick={closeToast}>×</button>
    </div>
  )
}

const counts = new Map() // senderId -> count while its toast is visible

export function showMessageToast({ senderId, name, text, time, onOpen }) {
  const toastId = `msg-${senderId}`
  const count = (counts.get(senderId) || 0) + 1
  counts.set(senderId, count)
  const content = ({ closeToast }) => <MessageToastCard name={name} text={text} time={time} count={count} onOpen={onOpen} closeToast={closeToast} />
  const options = {
    toastId,
    position: 'top-right',
    autoClose: 5000,
    closeButton: false,
    icon: false,
    hideProgressBar: true,
    closeOnClick: false,
    pauseOnHover: true,
    draggable: true,
    className: 'msg-toast__shell',
    onClose: () => counts.delete(senderId)
  }
  if (toast.isActive(toastId)) toast.update(toastId, { render: content, ...options })
  else toast(content, options)
}
