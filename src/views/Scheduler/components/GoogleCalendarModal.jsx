import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Spinner } from 'react-bootstrap'
import moment from 'moment'

import { schedulerApi } from '../schedulerApi'
import { formatTimeRange } from '../schedulerHelpers'
import AppointmentTypesTab from './AppointmentTypesTab'
import RemindersTab from './RemindersTab'
import OnlineBookingTab from './OnlineBookingTab'
import BlockedTimesTab from './BlockedTimesTab'

export const GCAL_DRAG_MIME = 'application/x-sanonode-gcal-event'

function formatEventWindow(ev) {
  const start = moment(ev.start, 'YYYY-MM-DDTHH:mm:ss', true)
  if (!start.isValid()) return '—'
  if (ev.isAllDay) return `${start.format('ddd, MMM D, YYYY')} · All day`
  const range = formatTimeRange(ev.start, ev.end)
  return `${start.format('ddd, MMM D, YYYY')}${range ? ` · ${range}` : ''}`
}

export default function GoogleCalendarModal({
  open,
  onClose,
  dateRange,
  selectedProviderId,
  providers = [],
  rights = {},
  googleConnected,
  googleAccountEmail = '',
  googleConnectionCount = 0,
  onRefreshConnection,
  showGoogleEvents,
  onToggleGoogleEvents,
  googleEvents,
  googleEventsLoading,
  onRefreshEvents,
  onNotify,
  onError
}) {
  const tabs = useMemo(() => {
    const list = []
    if (rights.canSync !== false) list.push({ id: 'google', label: 'Google Sync' })
    if (rights.typesView) list.push({ id: 'types', label: 'Appointment Types' })
    if (rights.remindersView) list.push({ id: 'reminders', label: 'Reminders' })
    if (rights.onlineView) list.push({ id: 'online', label: 'Online Booking' })
    list.push({ id: 'blocked', label: 'Blocked Times' })
    return list
  }, [rights.canSync, rights.typesView, rights.remindersView, rights.onlineView])

  const [activeTab, setActiveTab] = useState('google')
  const [connecting, setConnecting] = useState(false)
  const [connectEmail, setConnectEmail] = useState('')
  /* Prefer the email returned by the Connections API (passed from the parent);
     fall back to the email from the Connect response. */
  const connectedEmail = (googleAccountEmail || connectEmail || '').trim()
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [dateError, setDateError] = useState('')

  useEffect(() => {
    if (!tabs.length) return
    if (!tabs.some(t => t.id === activeTab)) setActiveTab(tabs[0].id)
  }, [tabs, activeTab])

  /* Refresh the connection state from the server whenever the drawer opens. */
  useEffect(() => {
    if (!open) return
    if (typeof onRefreshConnection === 'function') onRefreshConnection()
  }, [open, onRefreshConnection])

  useEffect(() => {
    if (!open) {
      document.body.style.overflow = ''
      return undefined
    }
    const onKey = event => { if (event.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    if (!open || activeTab !== 'google') return undefined
    const s = dateRange?.start || moment().format('YYYY-MM-DD')
    const e = dateRange?.end || moment().add(7, 'days').format('YYYY-MM-DD')
    setStartDate(s)
    setEndDate(e)
    setDateError('')
    onRefreshEvents?.({ fromDate: s, toDate: e, silent: true })
    return undefined
  }, [open, activeTab, dateRange?.start, dateRange?.end, onRefreshEvents])

  const handleApplyRange = useCallback(() => {
    if (startDate && endDate && endDate < startDate) {
      setDateError('End date must be on or after start date.')
      return
    }
    setDateError('')
    onRefreshEvents?.({ fromDate: startDate, toDate: endDate })
  }, [startDate, endDate, onRefreshEvents])

  const handleConnect = useCallback(async () => {
    if (connecting) return
    setConnecting(true)
    try {
      const res = await schedulerApi.connectGoogleCalendar()
      if (res?.email) setConnectEmail(res.email)
      if (res?.url) {
        window.location.assign(res.url)
        return
      }
      if (res?.connected) {
        onNotify?.('Google Calendar is already connected.', 'success')
      } else if (res?.message) {
        onNotify?.(res.message, 'info')
      } else {
        onNotify?.('Google OAuth URL was not returned by the server.', 'info')
      }
    } catch (error) {
      onError?.(error)
    } finally {
      setConnecting(false)
    }
  }, [connecting, onNotify, onError])

  const handleDragStart = (event, ev) => {
    try {
      event.dataTransfer.setData(
        GCAL_DRAG_MIME,
        JSON.stringify({
          id: ev.id,
          title: ev.title,
          start: ev.start,
          end: ev.end,
          isAllDay: ev.isAllDay
        })
      )
      event.dataTransfer.effectAllowed = 'copy'
    } catch {
      /* ignore drag serialization errors */
    }
  }

  if (!open || typeof document === 'undefined') return null

  const rangeLabel =
    startDate && endDate
      ? `${startDate} → ${endDate}`
      : 'Current view'

  const headerStyles = {
    padding: '1.5rem 1.5rem 1rem',
    background: 'linear-gradient(135deg, var(--sch-brand-soft, #e3f1ec), var(--sch-surface, #fffdfc))',
    borderBottom: `1px solid var(--sch-border, #e5ded4)`
  }

  const cardStyles = {
    background: 'var(--sch-surface, #fffdfc)',
    border: `1px solid var(--sch-border, #e5ded4)`,
    borderRadius: '12px',
    boxShadow: '0 4px 20px rgba(18, 63, 53, 0.06)'
  }

  const sectionStyles = {
    padding: '1.25rem 1.5rem',
    marginBottom: '1rem',
    ...cardStyles
  }

  const badgeStyles = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '6px 12px',
    borderRadius: '20px',
    fontSize: '0.8rem',
    fontWeight: 600
  }

  const connectedBadge = {
    ...badgeStyles,
    background: '#dcfce7',
    color: '#166534',
    border: '1px solid #86efac'
  }

  const buttonPrimary = {
    background: 'var(--sch-brand, #d6531b)',
    color: '#fff',
    border: 'none',
    padding: '8px 16px',
    borderRadius: '8px',
    fontSize: '0.875rem',
    fontWeight: 600,
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(214, 83, 27, 0.25)',
    '&:hover': { background: 'var(--sch-brand-dark, #b94312)' },
    '&:disabled': { opacity: 0.6, cursor: 'not-allowed', boxShadow: 'none' }
  }

  const buttonSecondary = {
    background: 'transparent',
    color: 'var(--sch-text, #163f38)',
    border: `1px solid var(--sch-border, #e5ded4)`,
    padding: '8px 16px',
    borderRadius: '8px',
    fontSize: '0.875rem',
    fontWeight: 600,
    cursor: 'pointer',
    '&:hover': { background: 'var(--sch-hover, #f8eee7)' }
  }

  const sectionTitle = {
    fontSize: '0.875rem',
    fontWeight: 700,
    color: 'var(--sch-text, #163f38)',
    letterSpacing: '0.02em',
    marginBottom: '0.5rem',
    display: 'flex',
    alignItems: 'center',
    gap: '8px'
  }

  const sectionDesc = {
    fontSize: '0.825rem',
    color: 'var(--sch-muted, #66756f)',
    marginBottom: '1rem',
    lineHeight: 1.5
  }

  return createPortal(
    <aside
      className='sched-gcal-drawer'
      role='dialog'
      aria-label='Scheduler Settings & Google Calendar Panel'
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: 'min(560px, 92vw)',
        maxHeight: '90vh',
        background: 'var(--sch-surface, #fffdfc)',
        border: `1px solid var(--sch-border, #e5ded4)`,
        borderRadius: '16px',
        boxShadow: 'var(--sch-shadow-lg, 0 10px 40px rgba(34, 72, 62, 0.14))',
        overflow: 'hidden',
        color: 'var(--sch-text, #163f38)',
        fontFamily: 'inherit',
        position: 'fixed',
        top: 0,
        right: 0,
        height: '100vh',
        maxHeight: '100vh',
        zIndex: 9999,
        outline: 'none',
        transform: 'translateX(0)',
        borderLeft: `1px solid var(--sch-border, #e5ded4)`
      }}
    >
      <div style={headerStyles}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--sch-brand, #d6531b)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: '1.125rem' }}>
            G
          </div>
          <div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--sch-text, #163f38)' }}>
              Scheduler Settings &amp; Google Sync
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--sch-muted, #66756f)' }}>
              Google Calendar sync, appointment types, reminders &amp; online booking.
            </div>
          </div>
        </div>
        <button
          type='button'
          onClick={onClose}
          aria-label='Close'
          style={{
            position: 'absolute',
            top: 14,
            right: 16,
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--sch-muted, #66756f)',
            padding: 4,
            borderRadius: '6px',
            fontSize: '1.25rem',
            lineHeight: 1,
            '&:hover': { background: 'var(--sch-hover, #f8eee7)', color: 'var(--sch-text, #163f38)' }
          }}
        >
          ✕
        </button>
      </div>

      {tabs.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            padding: '10px 1.5rem',
            gap: 8,
            borderBottom: `1px solid var(--sch-border, #e5ded4)`
          }}
          role='tablist'
          aria-label='Drawer settings'
        >
          {tabs.map(tab => (
            <button
              key={tab.id}
              type='button'
              role='tab'
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '8px 14px',
                fontSize: '0.85rem',
                fontWeight: 600,
                color: activeTab === tab.id ? 'var(--sch-brand, #d6531b)' : 'var(--sch-muted, #66756f)',
                background: activeTab === tab.id ? 'rgba(214, 83, 27, 0.08)' : 'transparent',
                border: 'none',
                borderBottom: activeTab === tab.id ? '2px solid var(--sch-brand, #d6531b)' : '2px solid transparent',
                borderRadius: '6px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.2s',
                '&:hover': { background: activeTab === tab.id ? 'rgba(214, 83, 27, 0.08)' : 'var(--sch-hover, #f8eee7)' }
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className='sched-gcal-drawer__body' style={{
        padding: '0 1.5rem',
        overflowY: 'auto',
        flex: 1,
        scrollbarWidth: 'thin',
        scrollbarColor: 'var(--sch-brand, #d6531b) transparent'
      }}>
        {activeTab === 'google' && (
          googleConnected === null && googleEventsLoading ? (
            <div style={{ ...sectionStyles, padding: '2rem', display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'center', height: '240px' }}>
              <Spinner size='sm' animation='border' className='me-2' />
              <span style={{ color: 'var(--sch-muted, #66756f)', fontSize: '0.95rem' }}>Checking Google Calendar connection…</span>
            </div>
          ) : (
            <>
              {/* 1. Connection section */}
              <div style={{ ...sectionStyles, marginTop: '1.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={sectionTitle}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--sch-brand, #d6531b)', display: 'inline-block' }} />
                    Google Account
                  </div>
                  {googleConnected === true && (
                    <span style={{ ...connectedBadge, whiteSpace: 'nowrap' }}>
                      {googleConnectionCount > 1 ? `Connected · ${googleConnectionCount} calendars` : 'Connected'}
                    </span>
                  )}
                </div>
                <div style={sectionDesc}>
                  {googleConnected === true
                    ? connectedEmail
                      ? <span>Connected as <strong>{connectedEmail}</strong>.</span>
                      : 'Your Google Calendar is connected and ready.'
                    : 'Connect your Google Calendar first to sync appointments and view Google events.'}
                </div>
                <div>
                  <button
                    type='button'
                    style={{ ...buttonPrimary, width: '100%', minWidth: 'auto' }}
                    disabled={connecting}
                    onClick={handleConnect}
                  >
                    {connecting && <Spinner size='sm' animation='border' style={{ marginRight: 8, verticalAlign: 'middle' }} />}
                    <span>
                      {connecting
                        ? 'Connecting…'
                        : googleConnected === true
                          ? 'Reconnect'
                          : 'Connect Google Calendar'}
                    </span>
                  </button>
                </div>
              </div>

              {googleConnected === true && (
                <>
                  {/* 2. Google Calendar Events */}
                  <div style={{ ...sectionStyles }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div style={sectionTitle}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#5eead4', display: 'inline-block' }} />
                        Google Events ({googleEvents.length})
                      </div>
                      <button
                        type='button'
                        style={{ ...buttonSecondary, padding: '6px 14px', fontSize: '0.8rem' }}
                        onClick={() => onToggleGoogleEvents?.(!showGoogleEvents)}
                      >
                        {showGoogleEvents ? 'Hide All on Calendar' : 'Show All on Calendar'}
                      </button>
                    </div>
                    <div style={sectionDesc}>
                      Drag any event onto the calendar to book it, or click <strong>Show All on Calendar</strong>.
                      <br />
                      Start and End only filter this list — leave them empty to see every event.
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: '12px' }}>
                      <div style={{ minWidth: '150px', flex: 1 }}>
                        <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--sch-muted, #66756f)', marginBottom: '6px' }}>Start</label>
                        <input
                          id='gcal-start-date'
                          type='date'
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            fontSize: '0.875rem',
                            border: `1px solid var(--sch-border, #e5ded4)`,
                            borderRadius: '8px',
                            background: 'var(--sch-surface, #fffdfc)',
                            color: 'var(--sch-text, #163f38)',
                            '&:focus': { outline: 'none', borderColor: 'var(--sch-brand, #d6531b)', boxShadow: '0 0 0 3px rgba(214, 83, 27, 0.1)' }
                          }}
                          value={startDate}
                          onChange={e => {
                            setStartDate(e.target.value)
                            setDateError('')
                          }}
                        />
                      </div>
                      <div style={{ minWidth: '150px', flex: 1 }}>
                        <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--sch-muted, #66756f)', marginBottom: '6px' }}>End</label>
                        <input
                          id='gcal-end-date'
                          type='date'
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            fontSize: '0.875rem',
                            border: `1px solid var(--sch-border, #e5ded4)`,
                            borderRadius: '8px',
                            background: 'var(--sch-surface, #fffdfc)',
                            color: 'var(--sch-text, #163f38)',
                            min: startDate || undefined
                          }}
                          value={endDate}
                          onChange={e => {
                            setEndDate(e.target.value)
                            setDateError('')
                          }}
                        />
                      </div>
                      <button
                        type='button'
                        style={{ ...buttonSecondary, padding: '10px 16px', fontSize: '0.875rem', whiteSpace: 'nowrap' }}
                        disabled={googleEventsLoading}
                        onClick={handleApplyRange}
                      >
                        {googleEventsLoading && <Spinner size='sm' animation='border' style={{ marginRight: 8, verticalAlign: 'middle' }} />}
                        <span>Refresh</span>
                      </button>
                    </div>
                    {dateError && (
                      <div style={{ color: '#e53e3e', fontSize: '0.8rem', marginTop: '8px', fontWeight: 500 }}>{dateError}</div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '1rem' }}>
                      {googleEventsLoading && googleEvents.length === 0 && (
                        <div style={{ ...sectionStyles, padding: '2rem', textAlign: 'center' }}>
                          <Spinner size='sm' animation='border' className='me-2' />
                          <span style={{ color: 'var(--sch-muted, #66756f)', fontSize: '0.95rem' }}>Loading Google Calendar events…</span>
                        </div>
                      )}
                      {!googleEventsLoading && googleEvents.length === 0 && (
                        <div style={{ ...sectionStyles, padding: '2rem', textAlign: 'center' }}>
                          <span style={{ color: 'var(--sch-muted, #66756f)', fontSize: '0.95rem' }}>No Google Calendar events found.</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {googleEvents.map(ev => (
                          <div
                            key={ev.id}
                            className='sched-gcal-item'
                            draggable
                            onDragStart={e => handleDragStart(e, ev)}
                            style={{
                              ...cardStyles,
                              padding: '10px 14px',
                              cursor: 'grab',
                              borderLeft: '4px solid var(--sch-brand, #d6531b)',
                              '&:hover': { boxShadow: '0 4px 12px rgba(0,0,0,0.05)', transform: 'translateY(-1px)' },
                              transition: 'all 0.2s'
                            }}
                            title='Drag onto calendar to book appointment'
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span className='sched-drag-handle' aria-hidden='true' style={{ color: 'var(--sch-muted, #66756f)' }}>⋮⋮</span>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--sch-text, #163f38)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {ev.title}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--sch-muted, #66756f)', marginTop: '2px' }}>{formatEventWindow(ev)}</div>
                              </div>
                              <span
                                style={{
                                  fontSize: '0.65rem',
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  background: ev.isAllDay ? '#fef3c7' : '#dbeafe',
                                  color: ev.isAllDay ? '#78350f' : '#1e40af'
                                }}
                              >
                                {ev.isAllDay ? 'All-Day' : 'Timed'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )
        )}

        {activeTab === 'types' && rights.typesView && (
          <div style={{ ...sectionStyles, marginTop: '1.5rem' }}>
            <AppointmentTypesTab
              canAdd={rights.typesAdd}
              canEdit={rights.typesEdit}
              canDelete={rights.typesDelete}
              showFhir={rights.showFhir}
              showCareTeam={rights.showCareTeam}
              onNotify={msg => onNotify?.(msg, 'success')}
              onError={onError}
            />
          </div>
        )}

        {activeTab === 'reminders' && rights.remindersView && (
          <div style={{ ...sectionStyles, marginTop: '1.5rem' }}>
            <RemindersTab
              selectedProviderId={selectedProviderId}
              canAdd={rights.remindersAdd}
              canEdit={rights.remindersEdit}
              canDelete={rights.remindersDelete}
              onNotify={msg => onNotify?.(msg, 'success')}
              onError={onError}
            />
          </div>
        )}

        {activeTab === 'online' && rights.onlineView && (
          <div style={{ ...sectionStyles, marginTop: '1.5rem' }}>
            <OnlineBookingTab
              selectedProviderId={selectedProviderId}
              canAdd={rights.onlineAdd}
              canEdit={rights.onlineEdit}
              canDelete={rights.onlineDelete}
              onNotify={msg => onNotify?.(msg, 'success')}
              onError={onError}
            />
          </div>
        )}

        {activeTab === 'blocked' && (
          <div style={{ ...sectionStyles, marginTop: '1.5rem' }}>
            <BlockedTimesTab providers={providers} selectedProviderId={selectedProviderId} notify={onNotify} />
          </div>
        )}
      </div>

      <div
        style={{
          padding: '1rem 1.5rem',
          background: 'var(--sch-header, #fffdfc)',
          borderTop: `1px solid var(--sch-border, #e5ded4)`,
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center'
        }}
      >
        <button
          type='button'
          style={{ ...buttonSecondary }}
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </aside>,
    document.body
  )
}
