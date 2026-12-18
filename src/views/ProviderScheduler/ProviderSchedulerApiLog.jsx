import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { clearApiLog, subscribeApiLog } from './providerSchedulerApi'

/* ══════════════════════════════════════════════════════════════════════════
   ProviderScheduler API Log — temporary diagnostic modal.

   Isolated: is file ko delete karne + header ka `apiLogOpen` button hataane se
   module ka baqi code bilkul unaffected rehta hai.

   PII: sirf shape dikhti hai (key: type/length) — values kabhi nahi.
   ══════════════════════════════════════════════════════════════════════════ */

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'errors', label: 'Errors' },
  { key: 'slow', label: 'Slow (>500 ms)' },
  { key: 'pending', label: 'Pending' }
]

const statusTone = (entry) => {
  if (!entry.done) return 'is-pending'
  if (entry.cancelled) return 'is-neutral'
  if (entry.status >= 400 || entry.status === 0) return 'is-bad'
  if (entry.status >= 200 && entry.status < 300) return 'is-ok'
  return 'is-neutral'
}

const timeOf = (value) => {
  try {
    return new Date(value).toLocaleTimeString('en-GB', { hour12: false })
  } catch {
    return ''
  }
}

const summarize = (entries) => {
  const done = entries.filter((e) => e.done && !e.cancelled)
  const failed = entries.filter((e) => e.done && (e.status >= 400 || e.status === 0)).length
  const cancelled = entries.filter((e) => e.cancelled).length
  const slow = done.filter((e) => Number(e.ms) > 500).length
  const times = done.map((e) => Number(e.ms) || 0)
  const avg = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0
  const slowest = times.length ? Math.max(...times) : 0
  const slowestEntry = done.find((e) => Number(e.ms) === slowest)
  return { failed, cancelled, slow, avg, slowest, slowestPath: slowestEntry?.path || '' }
}

export function ProviderSchedulerApiLog({ open, onClose }) {
  const [entries, setEntries] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    return subscribeApiLog(setEntries)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return entries.filter((entry) => {
      if (filter === 'errors' && !(entry.done && (entry.status >= 400 || entry.status === 0))) return false
      if (filter === 'slow' && !(entry.done && Number(entry.ms) > 500)) return false
      if (filter === 'pending' && entry.done) return false
      if (!q) return true
      return [entry.method, entry.path, entry.context, entry.status, entry.errorCode, entry.errorMessage]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [entries, filter, search])

  const stats = useMemo(() => summarize(entries), [entries])

  const copyJson = useCallback(async () => {
    const payload = JSON.stringify(
      entries.map((e) => ({
        time: e.at,
        method: e.method,
        path: e.path,
        context: e.context,
        status: e.status,
        ms: e.ms,
        errorCode: e.errorCode,
        errorMessage: e.errorMessage,
        correlationId: e.correlationId,
        bodyShape: e.body
      })),
      null,
      2
    )
    try {
      await navigator.clipboard.writeText(payload)
      setCopied(true)
    } catch {
      /* clipboard blocked → textarea fallback */
      const area = document.createElement('textarea')
      area.value = payload
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      try {
        document.execCommand('copy')
        setCopied(true)
      } catch {
        setCopied(false)
      }
      document.body.removeChild(area)
    }
    window.setTimeout(() => setCopied(false), 1800)
  }, [entries])

  if (!open) return null

  const body = (
    <div
      className='modal d-block'
      style={{ background: 'rgba(15, 23, 42, 0.45)', zIndex: 2000 }}
      role='dialog'
      aria-modal='true'
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div className='modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable'>
        <div className='modal-content' style={{ opacity: 1, backgroundColor: '#fff' }}>
          <div className='modal-header'>
            <div>
              <h5 className='modal-title mb-0'>Provider Scheduler API Log</h5>
              <div className='small text-muted'>
                {entries.length} calls · {stats.failed} failed · {stats.cancelled} cancelled · {stats.slow} slow · avg{' '}
                {stats.avg} ms{stats.slowest ? ` · slowest ${stats.slowest} ms (${stats.slowestPath})` : ''}
              </div>
            </div>
            <div className='d-flex align-items-center gap-2'>
              <button type='button' className='btn btn-sm btn-outline-secondary' onClick={copyJson}>
                {copied ? 'Copied' : 'Copy JSON'}
              </button>
              <button
                type='button'
                className='btn btn-sm btn-outline-danger'
                onClick={() => {
                  clearApiLog()
                  setEntries([])
                }}
              >
                Clear
              </button>
              <button type='button' className='btn-close' onClick={onClose} aria-label='Close' />
            </div>
          </div>

          <div className='modal-body d-flex flex-column gap-3'>
            <div className='d-flex flex-wrap align-items-center gap-2'>
              <div className='btn-group btn-group-sm' role='group' aria-label='Filter'>
                {FILTERS.map((item) => (
                  <button
                    key={item.key}
                    type='button'
                    className={`btn ${filter === item.key ? 'btn-primary' : 'btn-outline-secondary'}`}
                    onClick={() => setFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <input
                type='search'
                className='form-control form-control-sm'
                style={{ maxWidth: 280 }}
                placeholder='Search path, status, error…'
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <span className='ms-auto small text-muted'>{visible.length} shown</span>
            </div>

            <div className='table-responsive' style={{ maxHeight: '58vh' }}>
              <table className='table table-sm align-middle mb-0'>
                <thead className='table-light' style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                  <tr>
                    <th style={{ width: 92 }}>Time</th>
                    <th style={{ width: 74 }}>Method</th>
                    <th>Endpoint</th>
                    <th style={{ width: 82 }}>Status</th>
                    <th style={{ width: 86 }}>Duration</th>
                    <th style={{ width: 150 }}>Error</th>
                    <th style={{ width: 34 }} />
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={7} className='text-center text-muted py-4'>
                        No calls yet.
                      </td>
                    </tr>
                  )}
                  {visible.map((entry) => {
                    const tone = statusTone(entry)
                    return (
                      <Fragment key={entry.id}>
                        <tr
                          onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td className='small text-muted'>{timeOf(entry.at)}</td>
                          <td>
                            <span className='badge text-bg-light border'>{entry.method}</span>
                          </td>
                          <td className='small'>
                            <div className='fw-semibold' style={{ wordBreak: 'break-all' }}>
                              {entry.path}
                            </div>
                            <div className='text-muted'>{entry.context}</div>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                tone === 'is-bad'
                                  ? 'text-bg-danger'
                                  : tone === 'is-ok'
                                    ? 'text-bg-success'
                                    : 'text-bg-secondary'
                              }`}
                            >
                              {entry.done ? entry.status || '—' : '…'}
                            </span>
                          </td>
                          <td className='small'>{entry.done ? `${entry.ms} ms` : '—'}</td>
                          <td className='small text-danger' style={{ wordBreak: 'break-word' }}>
                            {entry.errorCode || ''}
                          </td>
                          <td className='small text-muted'>{expanded === entry.id ? '▾' : '▸'}</td>
                        </tr>
                        {expanded === entry.id && (
                          <tr>
                            <td colSpan={7} className='bg-light'>
                              <div className='small d-flex flex-column gap-1'>
                                {entry.errorMessage && (
                                  <div>
                                    <strong>Message:</strong> {entry.errorMessage}
                                  </div>
                                )}
                                {entry.correlationId && (
                                  <div>
                                    <strong>Correlation ID:</strong> {entry.correlationId}
                                  </div>
                                )}
                                <div>
                                  <strong>Request shape:</strong>{' '}
                                  {entry.body ? <code>{JSON.stringify(entry.body)}</code> : 'no body (GET)'}
                                </div>
                                <div className='text-muted'>
                                  Only the shape is stored — values are never kept in the browser.
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className='modal-footer justify-content-between'>
            <span className='small text-muted'>
              Last {entries.length} calls (max 400) · in-memory only · no data leaves the browser
            </span>
            <button type='button' className='btn btn-sm btn-outline-secondary' onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(body, document.body) : body
}

/* Dono import styles kaam karein: default aur named */
export default ProviderSchedulerApiLog
