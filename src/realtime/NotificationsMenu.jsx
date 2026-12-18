import SimpleBar from 'simplebar-react'
import { Bell, Calendar, CheckCircle, Info, Wifi, WifiOff, XCircle } from 'react-feather'
import { Button, Dropdown } from 'react-bootstrap'

import HkBadge from '../components/@hk-badge/@hk-badge'
import { Link } from '/src/utils/router-compat.jsx'
import { useNotifications } from './notificationStore'
import { useRealtime } from './RealtimeProvider'
import { ConnectionStatus } from './signalRService'

/**
 * NotificationsMenu — the navbar bell, fed by the realtime notification store.
 * Drop-in for the template's static dropdown: same classes, same SimpleBar.
 */

const ICON = {
  success: { Icon: CheckCircle, tone: 'success' },
  info: { Icon: Calendar, tone: 'primary' },
  warning: { Icon: XCircle, tone: 'warning' },
  danger: { Icon: XCircle, tone: 'danger' }
}

function timeAgo(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const diff = Math.max(0, Date.now() - date.getTime())
  const min = Math.round(diff / 60_000)
  if (min < 1) return 'Just now'
  if (min < 60) return `${min} min ago`
  const hrs = Math.round(min / 60)
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function NotificationsMenu() {
  const { items, unread, markRead, markAllRead, clear } = useNotifications()
  const { status } = useRealtime()
  const live = status === ConnectionStatus.CONNECTED

  return (
    <Dropdown className="dropdown-notifications" onToggle={open => open && unread && setTimeout(markAllRead, 1500)}>
      <Dropdown.Toggle
        variant="flush-dark"
        className="btn-icon btn-rounded flush-soft-hover no-caret"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
      >
        <span className="icon">
          <span className="position-relative">
            <span className="feather-icon">
              <Bell />
            </span>
            {unread ? (
              <HkBadge bg="danger" pill size="sm" className="position-top-end-overflow-1">
                {unread > 9 ? '9+' : unread}
              </HkBadge>
            ) : (
              <HkBadge bg={live ? 'success' : 'secondary'} indicator className="position-top-end-overflow-1" />
            )}
          </span>
        </span>
      </Dropdown.Toggle>

      <Dropdown.Menu align="end" className="p-0">
        <Dropdown.Header className="px-4 fs-6 d-flex align-items-center justify-content-between">
          <span>
            Notifications
            <span
              className={`ms-2 small fw-normal ${live ? 'text-success' : 'text-muted'}`}
              title={live ? 'Live updates connected' : `Live updates: ${status}`}
            >
              {live ? <Wifi size={13} /> : <WifiOff size={13} />}
            </span>
          </span>
          {items.length ? (
            <Button variant="link" size="sm" className="p-0 text-muted" onClick={clear}>
              Clear
            </Button>
          ) : null}
        </Dropdown.Header>

        <SimpleBar className="dropdown-body p-2" style={{ maxHeight: 360 }}>
          {!items.length ? (
            <div className="text-center text-muted py-4 px-3 small">
              <Info size={18} className="mb-2 d-block mx-auto" />
              You're all caught up. New appointment activity will show here in real time.
            </div>
          ) : (
            items.map(item => {
              const { Icon, tone } = ICON[item.kind] || ICON.info
              return (
                <Dropdown.Item key={item.id} as={Link} to={item.href || '#'} onClick={() => markRead(item.id)} className={item.read ? '' : 'bg-light'}>
                  <div className="media">
                    <div className="media-head">
                      <div className={`avatar avatar-icon avatar-sm avatar-${tone} avatar-rounded`}>
                        <span className="initial-wrap">
                          <span className="feather-icon">
                            <Icon />
                          </span>
                        </span>
                      </div>
                    </div>
                    <div className="media-body">
                      <div>
                        <div className="notifications-text">
                          <strong>{item.title}</strong>
                          <br />
                          {item.message}
                        </div>
                        <div className="notifications-info">
                          <HkBadge bg={tone} soft>
                            Scheduler
                          </HkBadge>
                          <div className="notifications-time">{timeAgo(item.at)}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
              )
            })
          )}
        </SimpleBar>

        <div className="dropdown-footer">
          <Link to="/scheduler">
            <u>Open scheduler</u>
          </Link>
        </div>
      </Dropdown.Menu>
    </Dropdown>
  )
}
