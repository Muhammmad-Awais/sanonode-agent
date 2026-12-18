import React, { useMemo, useRef, useState } from 'react'
import Dialog from '../../../components/sn/Dialog'
import { useClaimLogPage } from '../../../query/hooks/useClaims'
import { CLAIM_LOG_FIELDS } from '../claimsApi'

const OPERATIONS = {
  GET: { label: 'Read claim', tone: 'view', path: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Zm11 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z' },
  UPDATE: { label: 'Claim updated', tone: 'edit', path: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' },
  ADD: { label: 'Claim created', tone: 'add', path: 'M12 5v14M5 12h14' },
  INSERT: { label: 'Claim created', tone: 'add', path: 'M12 5v14M5 12h14' },
  CREATE: { label: 'Claim created', tone: 'add', path: 'M12 5v14M5 12h14' },
  POST: { label: 'Claim created', tone: 'add', path: 'M12 5v14M5 12h14' },
  DELETE: { label: 'Claim deleted', tone: 'del', path: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14' },
  VOID: { label: 'Claim voided', tone: 'del', path: 'M18 6 6 18M6 6l12 12' },
  LOCK: { label: 'Claim locked', tone: 'edit', path: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4' },
  UNLOCK: { label: 'Claim unlocked', tone: 'edit', path: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.7-1.5' },
  HOLD: { label: 'Claim put on hold', tone: 'warn', path: 'M8 5v14M16 5v14' },
  SCRUB: { label: 'Claim scrubbed', tone: 'view', path: 'M9 12l2 2 4-4M12 2 4 5v6c0 5 3.5 9.5 8 11 4.5-1.5 8-6 8-11V5Z' },
  BATCH: { label: 'Claim batched', tone: 'add', path: 'M4 7h16v13H4zM8 7V4h8v3' }
}
const FALLBACK = { label: 'Claim event', tone: 'view', path: 'M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z' }
export const describeOperation = operation => OPERATIONS[operation] || FALLBACK
const CHANGE_OPERATIONS = new Set(['UPDATE', 'ADD', 'INSERT', 'CREATE', 'POST', 'DELETE', 'VOID', 'LOCK', 'UNLOCK', 'HOLD', 'SCRUB', 'BATCH'])
const FILTERS = [['all', 'All events'], ['changes', 'Changes'], ['views', 'Views']]
const timeOf = when => when ? when.slice(11, 19) : '—'
const dayKey = when => when ? when.slice(0, 10) : 'unknown'
const timestamp = when => when ? when.replace('T', ' · ') : '—'

function dayLabel(day) {
  if (day === 'unknown') return 'Unknown date'
  const [year, month, date] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, date)))
}

/** No date/time conversion, type coercion or null/empty equivalence. */
export function snapshotComparison(logs, row) {
  if (!row || row.operation !== 'UPDATE') return null
  const index = logs.findIndex(item => item.id === row.id)
  if (index < 0) return null
  const previous = logs.slice(index + 1).find(item => item.operation === 'UPDATE' && item.claimId === row.claimId)
  if (!previous) return null
  const before = previous.snapshot || {}
  const after = row.snapshot || {}
  const comparable = Object.entries(CLAIM_LOG_FIELDS)
    .filter(([key]) => Object.hasOwn(before, key) && Object.hasOwn(after, key))
  if (!comparable.length) return null
  const differences = comparable
    .filter(([key]) => !Object.is(before[key], after[key]))
    .map(([key, label]) => ({ key, label, before: before[key], after: after[key] }))
  return { previousId: previous.id, differences }
}

function valueText(value) {
  if (value === null) return 'Not set'
  if (value === '') return 'Empty'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string') return timestamp(value)
  return String(value)
}

function OperationIcon({ operation, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={describeOperation(operation).path} />
    </svg>
  )
}

function SnapshotDetails({ row, comparison }) {
  return (
    <section className="clm-history__diff" aria-labelledby="clm-history-diff-title">
      <div className="clm-history__section-head">
        <h3 id="clm-history-diff-title">Snapshot differences</h3>
        {comparison ? <span className="clm-history__count">{comparison.differences.length} displayed fields</span> : null}
      </div>
      <div className="clm-history__diff-card">
        {!row ? <p>Select an event to see details.</p>
          : row.operation !== 'UPDATE' ? <p>No UPDATE snapshot comparison is available for this event. This is not a statement that no data changed.</p>
            : !comparison ? <p>Comparison unavailable on this page. The next older UPDATE snapshot has no comparable allowlisted fields or is not loaded.</p>
              : (
                <>
                  <p className="clm-history__comparison">Compared snapshot <b>#{comparison.previousId}</b> → snapshot <b>#{row.id}</b>.</p>
                  {comparison.differences.length ? comparison.differences.map(field => (
                    <div className="clm-history__field" key={field.key}>
                      <h4>{field.label}</h4>
                      <div className="clm-history__values">
                        <span className="clm-history__before"><span className="visually-hidden">Previous value: </span>{valueText(field.before)}</span>
                        <span aria-hidden="true">→</span>
                        <span className="clm-history__after"><span className="visually-hidden">Current value: </span>{valueText(field.after)}</span>
                      </div>
                    </div>
                  )) : <p className="clm-history__field">No differences in the comparable allowlisted fields. Other fields are not compared or displayed.</p>}
                </>
              )}
      </div>
      <p className="clm-history__explanation">
        Differences are derived from adjacent UPDATE rows in the API's page order; GET rows are skipped.
        They are not server-verified before/after changes or proof of who made a change.
        Only allowlisted fields present in both snapshots are compared. Patient identifiers and notes are excluded.
      </p>
    </section>
  )
}

/** Mounted only by the Logs click. A key in ClaimForm resets state on claim switch. */
export default function ClaimLogs({ claimId, onClose }) {
  const [pageNumber, setPageNumber] = useState(1)
  const [filter, setFilter] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const listRef = useRef(null)
  const detailsRef = useRef(null)
  const validId = Number.isSafeInteger(Number(claimId)) && Number(claimId) > 0
  const query = useClaimLogPage(claimId, { pageNumber, pageSize: 10, enabled: validId })
  const { logs, page, isLoading, isFetching, error, refetch } = query
  const counts = useMemo(() => ({
    all: logs.length,
    changes: logs.filter(row => CHANGE_OPERATIONS.has(row.operation)).length,
    views: logs.filter(row => row.operation === 'GET').length
  }), [logs])
  const visible = useMemo(() => logs.filter(row => filter === 'all' || (filter === 'views'
    ? row.operation === 'GET' : CHANGE_OPERATIONS.has(row.operation))), [logs, filter])
  const selected = visible.find(row => row.id === selectedId) || visible[0] || null
  const groups = useMemo(() => {
    const map = new Map()
    visible.forEach(row => {
      const key = dayKey(row.when)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(row)
    })
    return [...map.entries()]
  }, [visible])
  const comparisons = useMemo(() => new Map(logs.map(row => [row.id, snapshotComparison(logs, row)])), [logs])
  const comparison = selected ? comparisons.get(selected.id) : null
  const resetScroll = () => {
    listRef.current?.scrollTo?.(0, 0)
    detailsRef.current?.scrollTo?.(0, 0)
  }
  const changePage = next => {
    if (isFetching || next < 1 || (page && next > Math.max(1, page.totalPages))) return
    setSelectedId(null)
    setPageNumber(next)
    resetScroll()
  }
  const refresh = () => {
    if (!validId || isFetching) return
    setSelectedId(null)
    resetScroll()
    refetch()
  }
  const total = page?.totalRecords ?? 0
  const from = page && logs.length ? (page.pageNumber - 1) * page.pageSize + 1 : 0
  const to = page && logs.length ? from + logs.length - 1 : 0

  return (
    <Dialog
      portal
      title={
        <span className="clm-history__heading">
          <span className="clm-history__tile" aria-hidden="true"><OperationIcon operation="BATCH" size={22} /></span>
          <span className="clm-history__heading-text">
            <span className="clm-history__eyebrow">{validId ? `Claim #${claimId} · Audit trail` : 'Claim audit trail'}</span>
            <span className="clm-history__title">Claim history</span>
          </span>
          {validId ? (
            <button type="button" className="clm-history__refresh" onClick={refresh} disabled={isFetching} aria-label="Refresh claim history" title="Refresh">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></svg>
            </button>
          ) : null}
        </span>
      }
      subtitle="Who viewed or changed this claim, and available snapshot differences."
      onClose={onClose}
      size="xl"
      labelledBy="clm-history-title"
      panelClassName="clm-history-panel"
    >
      <div className="clm-history">
        {!validId ? <div className="clm-history__state" role="status">Save the claim first to view history.</div> : (
          <>
            <div className="clm-history__meta" aria-live="polite">
              <span><b>Claim ID</b> {claimId}</span>
              <span><b>Page size</b> 10</span>
              <span><b>Current page</b> {page?.totalPages === 0 ? 0 : page?.pageNumber ?? pageNumber} / {page?.totalPages ?? '—'}</span>
              <strong className="clm-history__total">{page ? `${total} total events` : '— total events'}</strong>
            </div>
            <div className="clm-history__body" aria-busy={isFetching}>
              <section className="clm-history__list" ref={listRef} aria-label="Claim history events" tabIndex={0}>
                <div className="clm-history__filters" role="group" aria-label="Filter events on the current page">
                  {FILTERS.map(([key, label]) => (
                    <button type="button" key={key} aria-pressed={filter === key} className={filter === key ? 'is-active' : ''}
                      onClick={() => { setFilter(key); setSelectedId(null); detailsRef.current?.scrollTo?.(0, 0) }}>
                      {label} ({counts[key]})
                    </button>
                  ))}
                </div>
                <p className="clm-history__scope">Current page only · {logs.length} events loaded</p>
                {isLoading || isFetching ? <div className="clm-history__state" role="status">Loading claim history…</div>
                  : error ? (
                    <div className="clm-history__state clm-history__state--error" role="alert">
                      <p>{error.status === 403 ? 'You are not authorized to view this claim history.' : 'Claim history could not be loaded.'}</p>
                      <button type="button" onClick={refresh}>Retry</button>
                    </div>
                  ) : !visible.length ? (
                    <div className="clm-history__state" role="status">
                      {logs.length ? 'No events match this filter on the current page.' : 'No log entries on this page.'}
                      {pageNumber > 1 && !logs.length ? <p><button type="button" onClick={() => changePage(1)}>Go to first page</button></p> : null}
                    </div>
                  ) : groups.map(([day, rows]) => (
                    <section className="clm-history__day" key={day} aria-label={dayLabel(day)}>
                      <h3>{dayLabel(day)}</h3>
                      <ol>
                        {rows.map(row => {
                          const op = describeOperation(row.operation)
                          const itemComparison = comparisons.get(row.id)
                          return (
                            <li key={row.id} className={`clm-history__event clm-history__event--${op.tone}`}>
                              <span className="clm-history__dot"><OperationIcon operation={row.operation} /></span>
                              <button type="button" className={`clm-history__event-card${selected?.id === row.id ? ' is-selected' : ''}`}
                                aria-pressed={selected?.id === row.id} aria-controls="clm-history-details"
                                onClick={() => { setSelectedId(row.id); detailsRef.current?.scrollTo?.(0, 0) }}>
                                <span className="clm-history__event-top">
                                  <b>{row.userName ?? '—'}</b>
                                  <span className={`clm-history__badge clm-history__badge--${op.tone}`}>{row.operation} · {row.operation === 'GET' ? 'READ' : row.operation === 'UPDATE' ? 'SNAPSHOT' : 'EVENT'}</span>
                                  <time dateTime={row.when || undefined}>{timeOf(row.when)}</time>
                                </span>
                                <span className="clm-history__event-label"><b>{op.label}</b> · Claim #{row.claimId}</span>
                                <span className="clm-history__event-caption">Log #{row.id}{row.operation === 'UPDATE'
                                  ? itemComparison ? ` · ${itemComparison.differences.length} displayed field differences · compared with #${itemComparison.previousId}` : ' · Comparison unavailable on this page'
                                  : ' · Audit event'}</span>
                              </button>
                            </li>
                          )
                        })}
                      </ol>
                    </section>
                  ))}
              </section>
              <aside id="clm-history-details" className="clm-history__details" ref={detailsRef} aria-label="Event details" tabIndex={0}>
                <div className="clm-history__section-head"><h3>Event details</h3>{selected && !isFetching ? <span className="clm-history__log-id">LOG #{selected.id}</span> : null}</div>
                {!isFetching && !error && selected ? (
                  <>
                    <div className="clm-history__identity">
                      <span className="clm-history__avatar" aria-hidden="true">{selected.userName ? selected.userName.slice(0, 2).toUpperCase() : '—'}</span>
                      <div><b>{selected.userName ?? '—'}</b><time dateTime={selected.when || undefined}>{timestamp(selected.when)}</time></div>
                    </div>
                    <p className="clm-history__notice">{selected.operation === 'UPDATE' ? 'UPDATE snapshot · displayed differences are derived from available snapshots.' : `${selected.operation} · ${describeOperation(selected.operation).label}`}</p>
                    <p className="clm-history__scope">Timestamps shown as supplied by the API; no timezone conversion.</p>
                    <SnapshotDetails row={selected} comparison={comparison} />
                  </>
                ) : <p className="clm-history__scope">{isFetching ? 'Loading event details…' : 'Select an available event to see its details.'}</p>}
              </aside>
            </div>
            <footer className="clm-history__footer">
              <span aria-live="polite">Showing <b>{from}–{to}</b> of <b>{page ? total : '—'}</b> logs</span>
              <nav aria-label="Claim history pages">
                <button type="button" onClick={() => changePage(pageNumber - 1)} disabled={isFetching || pageNumber <= 1}>← Previous</button>
                <span>Page {page?.totalPages === 0 ? 0 : pageNumber} of {page?.totalPages ?? '—'}</span>
                <button type="button" onClick={() => changePage(pageNumber + 1)} disabled={isFetching || !page || pageNumber >= page.totalPages}>Next →</button>
              </nav>
            </footer>
          </>
        )}
      </div>
    </Dialog>
  )
}
