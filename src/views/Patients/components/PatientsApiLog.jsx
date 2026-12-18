/* ============================================================================
   PatientsApiLog.jsx — diagnostics modal
   ----------------------------------------------------------------------------
   "API Log" button (Results card ka header) is modal ko kholta hai. Yahan har API
   call dikhti hai: method, endpoint, status, time (ms), error code aur correlation id.
   Filters: All · Errors · Slow (> 500ms) + text search + Copy JSON.

   NOTE (user ne kaha "baad mein remove karenge"): hatana ho to
     1) index.jsx se `PatientsApiLog` import + button + state hatao
     2) ye file delete karo
     3) patientsApi.js mein `logStart/logEnd/notifyLog` calls hatao (comments se marked)
   Data sirf memory mein rehta hai (max 400 entries) — kahin bhejа nahi jata.
   PII: body ki values store nahi hoti, sirf shape (keys + type + length).
   ============================================================================ */
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { clearApiLog, subscribeApiLog } from '../patientsApi'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'errors', label: 'Errors' },
  { key: 'slow', label: 'Slow (>500 ms)' },
  { key: 'pending', label: 'Pending' }
]

const formatTime = date =>
  date instanceof Date
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—'

const statusTone = entry => {
  if (!entry.done) return 'secondary'
  if (entry.cancelled) return 'light'
  if (entry.ok) return entry.ms > 500 ? 'warning' : 'success'
  return 'danger'
}

function StatusPill({ entry }) {
  const tone = statusTone(entry)
  const text = !entry.done ? '…' : entry.cancelled ? 'cancel' : entry.status == null ? '—' : String(entry.status)
  return (
    <span className={`badge text-bg-${tone}`} style={{ minWidth: 46, fontVariantNumeric: 'tabular-nums' }}>
      {text}
    </span>
  )
}

function TimingBar({ ms }) {
  if (ms == null) return <span className="text-muted">—</span>
  const width = Math.min(100, Math.max(4, Math.round((ms / 2000) * 100)))
  const tone = ms > 1000 ? '#c93c37' : ms > 500 ? '#c98a18' : '#2f9e5f'
  return (
    <span className="d-inline-flex align-items-center gap-2" style={{ minWidth: 96 }}>
      <span style={{ width: 44, height: 6, background: '#e9ecef', borderRadius: 999, overflow: 'hidden', display: 'inline-block' }}>
        <span style={{ display: 'block', width: `${width}%`, height: '100%', background: tone }} />
      </span>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{ms} ms</span>
    </span>
  )
}

export default function PatientsApiLog({ open, onClose }) {
  const [entries, setEntries] = useState([])
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    const unsubscribe = subscribeApiLog(setEntries)
    return () => unsubscribe()
  }, [open])

  /* Modal band ho to Esc se band */
  useEffect(() => {
    if (!open) return undefined
    const onKey = event => { if (event.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const stats = useMemo(() => {
    const done = entries.filter(entry => entry.done)
    const failed = done.filter(entry => !entry.ok && !entry.cancelled).length
    const cancelled = done.filter(entry => entry.cancelled).length
    const slow = done.filter(entry => entry.ms > 500).length
    const totalMs = done.reduce((sum, entry) => sum + (entry.ms || 0), 0)
    const avg = done.length ? Math.round(totalMs / done.length) : 0
    const slowest = done.reduce((worst, entry) => (!worst || entry.ms > worst.ms ? entry : worst), null)
    return { total: entries.length, failed, cancelled, slow, avg, slowest }
  }, [entries])

  const visible = useMemo(() => {
    const text = query.trim().toLowerCase()
    return entries.filter(entry => {
      if (filter === 'errors' && (entry.ok !== false || !entry.done || entry.cancelled)) return false
      if (filter === 'slow' && !(entry.ms > 500)) return false
      if (filter === 'pending' && entry.done) return false
      if (!text) return true
      return `${entry.method} ${entry.path} ${entry.context} ${entry.status ?? ''} ${entry.errorCode} ${entry.errorMessage}`
        .toLowerCase()
        .includes(text)
    })
  }, [entries, filter, query])

  const copyJson = async () => {
    const payload = visible.map(entry => ({
      time: entry.at instanceof Date ? entry.at.toISOString() : '',
      method: entry.method,
      path: entry.path,
      context: entry.context,
      status: entry.status,
      ok: entry.ok,
      ms: entry.ms,
      errorCode: entry.errorCode,
      errorMessage: entry.errorMessage,
      correlationId: entry.correlationId,
      body: entry.body,
      contractBody: entry.contractBody
    }))
    const text = JSON.stringify(payload, null, 2)
    const flashCopied = () => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }
    try {
      await navigator.clipboard.writeText(text)
      flashCopied()
      return
    } catch {
      /* Clipboard API blocked (permissions / non-secure context) — textarea fallback. */
    }
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      if (ok) flashCopied()
    } catch {
      setCopied(false)
    }
  }

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="modal d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(0,0,0,0.45)', zIndex: 2100, opacity: 1, transition: 'none', animation: 'none' }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable"
        style={{ opacity: 1, transform: 'none', transition: 'none', animation: 'none', maxWidth: 1100 }}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-content" style={{ opacity: 1, backgroundColor: '#fff' }}>
          <div className="modal-header">
            <div>
              <h5 className="modal-title mb-0">API Log</h5>
              <div className="small text-muted">
                {stats.total} calls · {stats.failed} failed · {stats.cancelled} cancelled · {stats.slow} slow · avg {stats.avg} ms
                {stats.slowest ? ` · slowest ${stats.slowest.ms} ms (${stats.slowest.path})` : ''}
              </div>
            </div>
            <div className="d-flex align-items-center gap-2">
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={copyJson}>
                {copied ? 'Copied ✓' : 'Copy JSON'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                onClick={() => { clearApiLog(); setExpandedId(null) }}
              >
                Clear
              </button>
              <button type="button" className="btn-close" onClick={onClose} aria-label="Close" />
            </div>
          </div>

          <div className="modal-body d-flex flex-column gap-3">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <div className="btn-group btn-group-sm" role="group" aria-label="Filter">
                {FILTERS.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    className={`btn ${filter === item.key ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                className="form-control form-control-sm"
                style={{ maxWidth: 260 }}
                placeholder="Search path, status, error…"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
              <span className="ms-auto small text-muted">{visible.length} shown</span>
            </div>

            <div className="table-responsive" style={{ maxHeight: '58vh' }}>
              <table className="table table-sm align-middle mb-0">
                <thead className="table-light" style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                  <tr>
                    <th style={{ width: 84 }}>Time</th>
                    <th style={{ width: 62 }}>Method</th>
                    <th>Endpoint</th>
                    <th style={{ width: 68 }}>Status</th>
                    <th style={{ width: 120 }}>Duration</th>
                    <th style={{ width: 150 }}>Error</th>
                    <th style={{ width: 30 }} />
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        No API calls recorded yet. Interact with the module and this list fills up.
                      </td>
                    </tr>
                  )}
                  {visible.map(entry => (
                    <>
                      <tr
                        key={entry.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                      >
                        <td className="small text-muted">{formatTime(entry.at)}</td>
                        <td><span className="badge text-bg-light border">{entry.method}</span></td>
                        <td>
                          <div className="fw-semibold small">{entry.path}</div>
                          <div className="text-muted" style={{ fontSize: '0.72rem' }}>{entry.context}</div>
                        </td>
                        <td><StatusPill entry={entry} /></td>
                        <td><TimingBar ms={entry.ms} /></td>
                        <td className="small">
                          {entry.errorCode
                            ? <span className="text-danger">{entry.errorCode}</span>
                            : <span className="text-muted">—</span>}
                        </td>
                        <td className="text-end small text-muted">{expandedId === entry.id ? '▾' : '▸'}</td>
                      </tr>
                      {expandedId === entry.id && (
                        <tr key={`${entry.id}-detail`}>
                          <td colSpan={7} className="bg-light">
                            <div className="small d-flex flex-column gap-1">
                              <div><strong>Endpoint:</strong> {entry.method} {entry.path}</div>
                              <div><strong>Status:</strong> {entry.status ?? '—'} · <strong>Duration:</strong> {entry.ms ?? '—'} ms</div>
                              {entry.correlationId && <div><strong>Correlation ID:</strong> {entry.correlationId}</div>}
                              {entry.errorMessage && <div><strong>Server message:</strong> {entry.errorMessage}</div>}
                              {entry.body && (
                                <div>
                                  <strong>Payload shape:</strong>
                                  <pre className="mb-0 small" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>
{JSON.stringify(entry.body, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {entry.contractBody && (
                                <div>
                                  <strong>Contract payload (for backend):</strong>
                                  <pre className="mb-0 small" style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>
{JSON.stringify(entry.contractBody, null, 2)}
                                  </pre>
                                </div>
                              )}
                              <div className="text-muted">Values are not stored (PII) — only shape and length.</div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="modal-footer">
            <span className="small text-muted me-auto">
              Last {entries.length} calls (max 400) · in-memory only · no data leaves the browser
            </span>
            <button type="button" className="btn btn-outline-secondary" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
