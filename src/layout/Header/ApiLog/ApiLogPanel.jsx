/* ══════════════════════════════════════════════════════════════════════════
   ApiLogPanel.jsx — API Log section for the navbar (Notifications + practice
   switcher ke bilkul saath).

   Patients / Scheduler / ProviderScheduler ke API Log se same behaviour, plus
   speed analysis:

     Total time = Network tab ka "Time" (TTFB + download), aur har call ke saath
     ek category:
        Fast      < 100 ms     instant feel
        Good      100–300 ms   normal CRUD
        Slow      300–1000 ms  noticeable — optimize
        Slowest   1000–3000 ms poor UX
        Critical  >= 3000 ms   timeout risk
     Target: p95 < 500 ms — is liye p50 / p95 / p99 (average nahi) dikhte hain.

   Speed analysis (endpoint-wise) batata hai kaunsi API slowest hai, kitni baar
   call hui, aur uska p95 kitna hai — yahi list optimize karwane ke liye hai.

   isolated: is file + apiLogStore.js + topnav.css ke .hk-apilog rules delete
   karo aur TopNav se <ApiLogNavItem /> hata do — baqi app untouched.
   ══════════════════════════════════════════════════════════════════════════ */
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Copy, Download, Trash2 } from 'react-feather'
import { Button, Dropdown } from 'react-bootstrap'
import {
  SPEED_BANDS,
  bandMeta,
  clearApiLog,
  percentiles,
  setApiLogDetailCapture,
  speedBand,
  subscribeApiLog
} from './apiLogStore'
import { downloadApiLogPdf } from './apiLogPdf'

/* Filter chips. "Slow" yahan 300 ms+ hai (category definition ke mutabiq), aur
   "Very slow" 1 s+ — pehle wala 500 ms tha, jo band ke saath match nahi karta tha. */
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'errors', label: 'Errors' },
  { key: 'slow', label: 'Slow (≥300 ms)' },
  { key: 'veryslow', label: 'Very slow (>1 s)' },
  { key: 'pending', label: 'Pending' }
]

/* Build marker — nayi file load hui ya nahi, footer mein nazar aata hai */
const BUILD = 'v4 · pdf · fix'

const SLOW_MS = 300
const VERY_SLOW_MS = 1000

const isFailed = (entry) => entry.done && (entry.status >= 400 || entry.status === 0) && !entry.cancelled
const isOk = (entry) => entry.done && entry.status >= 200 && entry.status < 300 && !entry.cancelled
const isTimed = (entry) => entry.done && !entry.cancelled

const toneOf = (entry) => {
  if (!entry.done) return 'pending'
  if (entry.cancelled) return 'neutral'
  if (entry.status >= 500) return 'bad'
  if (entry.status >= 400) return 'warn'
  if (isOk(entry)) return 'ok'
  return 'neutral'
}

const timeOf = (value) => {
  try {
    return new Date(value).toLocaleTimeString('en-GB', { hour12: false })
  } catch {
    return ''
  }
}

const msText = (value) => (value == null || !isFinite(Number(value)) ? '—' : `${Math.round(Number(value))} ms`)
const numText = (value) => (value == null || !isFinite(Number(value)) ? '—' : String(Math.round(Number(value))))
const sizeText = (bytes) => {
  const n = Number(bytes) || 0
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

/** % share bar ke liye — total calls ke hisaab se. */
const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0)

/* ── Ek row (memo) ─────────────────────────────────────────────────────────
   Memo zaroori hai: log mein har nayi call par poori list dobara render hoti
   thi — 60 rows × har 120 ms. Ab sirf wo row re-render hoti hai jo badli ho. */
const LogRow = memo(function LogRow({ entry, isOpen, onToggle }) {
  const tone = toneOf(entry)
  const band = bandMeta(entry.category)
  return (
    <>
      <button
        type='button'
        className={`hk-apilog__row${isOpen ? ' is-open' : ''}`}
        onClick={onToggle}
        data-log-id={entry.id}
      >
        <span className='hk-apilog__time'>{timeOf(entry.at)}</span>
        <span className={`hk-apilog__method is-${entry.method.toLowerCase()}`}>{entry.method}</span>
        <span className='hk-apilog__path' title={entry.path}>{entry.path}</span>
        <span className={`hk-apilog__status is-${tone}`}>
          {entry.done ? (entry.cancelled ? '—' : entry.status || 'ERR') : '…'}
        </span>
        <span className={`hk-apilog__ms is-${band ? band.key : 'pending'}`} title={band ? band.hint : 'pending'}>
          {entry.done ? (entry.cancelled ? 'cancelled' : msText(entry.ms)) : '…'}
        </span>
      </button>
      {isOpen ? (
        <div className='hk-apilog__detail'>
          {entry.errorMessage ? (
            <div className='hk-apilog__detail-row'>
              <strong>Message</strong>
              <span>{entry.errorMessage}</span>
            </div>
          ) : null}
          <div className='hk-apilog__detail-row'>
            <strong>Category</strong>
            <span>
              {band ? <span className={`hk-apilog__bandtag is-${band.key}`}>{band.label}</span> : '—'}
              {band ? <span className='hk-apilog__detail-soft'> {band.hint}</span> : null}
            </span>
          </div>
          <div className='hk-apilog__detail-row'>
            <strong>Total</strong>
            <span>{entry.cancelled ? 'cancelled' : msText(entry.ms)}</span>
          </div>
          <div className='hk-apilog__detail-row'>
            <strong>TTFB</strong>
            <span>
              {entry.ttfbMs == null ? (
                <span className='hk-apilog__detail-soft'>not exposed (server needs Timing-Allow-Origin)</span>
              ) : (
                msText(entry.ttfbMs)
              )}
            </span>
          </div>
          <div className='hk-apilog__detail-row'>
            <strong>Download</strong>
            <span>
              {entry.downloadMs == null
                ? <span className='hk-apilog__detail-soft'>—</span>
                : `${msText(entry.downloadMs)} · ${sizeText(entry.transferSize)}`}
            </span>
          </div>
          {entry.correlationId ? (
            <div className='hk-apilog__detail-row'>
              <strong>Correlation</strong>
              <code>{entry.correlationId}</code>
            </div>
          ) : null}
          <div className='hk-apilog__detail-row'>
            <strong>Request shape</strong>
            <code>{entry.requestShape || 'no body'}</code>
          </div>
          <div className='hk-apilog__detail-row'>
            <strong>Response shape</strong>
            <code>{entry.responseShape || (entry.done ? 'open panel to capture' : 'pending…')}</code>
          </div>
          <div className='hk-apilog__hint'>
            Total = TTFB + download. Only the shape is stored — values, tokens and headers are never kept.
          </div>
        </div>
      ) : null}
    </>
  )
})

export default function ApiLogPanel() {
  const [entries, setEntries] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [copied, setCopied] = useState(false)
  const [showAnalysis, setShowAnalysis] = useState(false)
  /* Panel ki max height: toggle button ke bottom se screen ke bottom tak.
     Hardcoded offset nahi — is liye navbar lamba ho (tablet) ya chhota, panel
     kabhi screen se neeche nahi jata aur footer (Copy JSON / Clear) nahi katta. */
  const [menuMax, setMenuMax] = useState(0)
  const [shiftX, setShiftX] = useState(0)
  /* Controlled open state: Toggle par apna onClick dena react-bootstrap ka
     toggle handler override kar deta hai (menu khulta hi nahi) — is liye
     Dropdown khud handle karta hai aur hum sirf naapte hain. */
  const [open, setOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)

  useEffect(() => subscribeApiLog(setEntries), [])

  /* Response body ka shape sirf tab padho jab panel khula ho — band hone par
     body reading bilkul band, is liye app par koi load nahi. */
  useEffect(() => {
    setApiLogDetailCapture(open)
    return () => setApiLogDetailCapture(false)
  }, [open])

  const measure = useCallback(() => {
    const node = document.querySelector('.hk-apilog .dropdown-toggle')
    if (!node) {
      setMenuMax(480)
      return
    }
    const rect = node.getBoundingClientRect()
    /* Height: toggle ke bottom se screen ke bottom tak */
    setMenuMax(Math.max(240, Math.round(window.innerHeight - rect.bottom - 24)))
  }, [])

  /* Viewport clamp: Popper menu ko anchor ke hisaab se rakhta hai; agar panel
     left/right se bahar nikle to usi farq ke barabar andar kheench lete hain. */
  const clampToViewport = useCallback(() => {
    const menu = document.querySelector('.hk-apilog__menu')
    if (!menu) return
    const box = menu.getBoundingClientRect()
    const overflowRight = box.right - (window.innerWidth - 8)
    const overflowLeft = 8 - box.left
    setShiftX((current) => {
      if (overflowRight > 0) return Math.round(current - overflowRight)
      if (overflowLeft > 0) return Math.round(current + overflowLeft)
      return current
    })
  }, [])

  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('orientationchange', measure)
    window.addEventListener('scroll', measure, true)
    /* Navbar apni height badal sakta hai (practice list / name wrap hone par) —
       us waqt bhi dobara naapo, warna panel purani height par khul jata hai. */
    let observer = null
    if (typeof ResizeObserver !== 'undefined') {
      const navbar = document.querySelector('.hk-navbar')
      if (navbar) {
        observer = new ResizeObserver(measure)
        observer.observe(navbar)
      }
    }
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('orientationchange', measure)
      window.removeEventListener('scroll', measure, true)
      if (observer) observer.disconnect()
    }
  }, [measure])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const isBandFilter = SPEED_BANDS.some((band) => band.key === filter)
    return entries.filter((entry) => {
      if (filter === 'errors' && !isFailed(entry)) return false
      if (filter === 'slow' && !(entry.done && !entry.cancelled && Number(entry.ms) >= SLOW_MS)) return false
      if (filter === 'veryslow' && !(entry.done && !entry.cancelled && Number(entry.ms) > VERY_SLOW_MS)) return false
      if (filter === 'pending' && entry.done) return false
      if (isBandFilter && entry.category !== filter) return false
      if (!q) return true
      return [entry.method, entry.path, entry.status, entry.category, entry.errorMessage, entry.correlationId]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [entries, filter, search])

  /* ── Stats ─────────────────────────────────────────────────────────────── */
  const stats = useMemo(() => {
    const finished = entries.filter(isTimed)
    const times = finished.map((e) => Number(e.ms) || 0)
    const bands = SPEED_BANDS.reduce((acc, band) => {
      acc[band.key] = entries.filter((e) => e.category === band.key).length
      return acc
    }, {})
    return {
      failed: entries.filter(isFailed).length,
      pending: entries.filter((e) => !e.done).length,
      cancelled: entries.filter((e) => e.cancelled).length,
      bands,
      timed: times.length,
      ...percentiles(times),
      slowCount: times.filter((t) => t >= SLOW_MS).length,
      critical: times.filter((t) => t >= 3000).length
    }
  }, [entries])

  /* Endpoint-wise rollup: kaunsi API slowest hai (p95 se rank). */
  const byEndpoint = useMemo(() => {
    const map = new Map()
    entries.filter(isTimed).forEach((entry) => {
      const key = `${entry.method} ${String(entry.path).split('?')[0]}`
      const bucket = map.get(key) || { key, method: entry.method, path: String(entry.path).split('?')[0], times: [], ttfb: [], failed: 0 }
      bucket.times.push(Number(entry.ms) || 0)
      if (entry.ttfbMs != null) bucket.ttfb.push(Number(entry.ttfbMs))
      if (entry.status >= 400 || entry.status === 0) bucket.failed += 1
      map.set(key, bucket)
    })
    return [...map.values()]
      .map((bucket) => {
        const p = percentiles(bucket.times)
        return {
          ...bucket,
          p50: p.p50,
          p95: p.p95,
          max: bucket.times.length ? Math.max(...bucket.times) : 0,
          count: bucket.times.length,
          ttfbP95: percentiles(bucket.ttfb).p95
        }
      })
      .sort((a, b) => (b.p95 || 0) - (a.p95 || 0))
  }, [entries])

  const copyJson = useCallback(async () => {
    const summary = {
      generatedAt: new Date().toISOString(),
      calls: entries.length,
      failed: stats.failed,
      pending: stats.pending,
      p50: stats.p50,
      p95: stats.p95,
      p99: stats.p99,
      target: 'p95 < 500 ms',
      bands: SPEED_BANDS.map((band) => ({ band: band.key, rule: band.hint, count: stats.bands[band.key] || 0 })),
      slowestEndpoints: byEndpoint.slice(0, 10).map((row) => ({
        endpoint: row.key,
        calls: row.count,
        p50: row.p50,
        p95: row.p95,
        max: row.max,
        ttfbP95: row.ttfbP95
      }))
    }
    const payload = JSON.stringify(
      {
        summary,
        calls: entries.map((e) => ({
          time: new Date(e.at).toISOString(),
          method: e.method,
          path: e.path,
          status: e.status,
          ms: e.ms,
          category: e.category,
          ttfbMs: e.ttfbMs,
          downloadMs: e.downloadMs,
          transferSize: e.transferSize,
          cancelled: e.cancelled,
          errorMessage: e.errorMessage,
          correlationId: e.correlationId,
          requestShape: e.requestShape,
          responseShape: e.responseShape
        }))
      },
      null,
      2
    )
    try {
      await navigator.clipboard.writeText(payload)
      setCopied(true)
    } catch {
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
  }, [entries, stats, byEndpoint])

  /* Dropdown khud band nahi karta (autoClose=false) — warna PDF/Copy/Clear par
     click bhi panel band kar deta tha ("click par open-close"). Band sirf:
     bahar click, Esc, ya toggle dobara. */
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      const wrap = document.querySelector('.hk-apilog')
      if (wrap && !wrap.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const exportPdf = useCallback((event) => {
    /* Bahut zaroori: download anchor ka click + ye click document tak bubble
       hone par react-bootstrap/react-aria dropdown BAND kar dete hain —
       user ko "click par open-close" mehsoos hota tha. */
    if (event) {
      event.preventDefault()
      event.stopPropagation()
      if (typeof event.nativeEvent?.stopImmediatePropagation === 'function') {
        event.nativeEvent.stopImmediatePropagation()
      }
    }
    if (!entries.length) return
    setPdfBusy(true)
    try {
      const result = downloadApiLogPdf(entries, { appName: 'SanoNode' })
      /* eslint-disable-next-line no-console */
      console.info(`API log PDF: ${result.name} (${Math.round(result.bytes / 1024)} KB, ${result.pages} pages)`)
    } catch (error) {
      /* eslint-disable-next-line no-console */
      console.error('API log PDF failed', error)
    } finally {
      setPdfBusy(false)
    }
  }, [entries])

  return (
    <Dropdown
      className='dropdown-apilog hk-apilog'
      show={open}
      autoClose={false}
      onToggle={(next) => {
        setOpen(Boolean(next))
        if (next) {
          /* khulte waqt + ek frame baad + layout settle hone par */
          setShiftX(0)
          measure()
          window.requestAnimationFrame(() => {
            measure()
            clampToViewport()
          })
          window.setTimeout(() => {
            measure()
            clampToViewport()
          }, 160)
        }
      }}
    >
      <Dropdown.Toggle
        variant='flush-dark'
        className='btn-icon btn-rounded flush-soft-hover no-caret'
        aria-label='API log'
        title='API log'
      >
        <span className='icon'>
          <span className='position-relative'>
            <span className='feather-icon'><Activity /></span>
            {stats.failed > 0 ? <span className='hk-apilog__dot' aria-hidden='true' /> : null}
          </span>
        </span>
      </Dropdown.Toggle>

      <Dropdown.Menu
        align='end'
        className='p-0 hk-apilog__menu'
        /* Panel ke andar jo bhi click ho (PDF / Copy / Clear / row), wo document
           tak na jaye — warna rootClose usi click par menu band kar deta tha.
           Bahar click aur Esc par menu pehle ki tarah band hota hai. */
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation()
        }}
        style={
          typeof window !== 'undefined' && window.innerWidth > 575 && menuMax
            ? { maxHeight: menuMax, ...(shiftX ? { marginLeft: shiftX } : {}) }
            : undefined
        }
      >
        <Dropdown.Header className='hk-apilog__head'>
          <div className='hk-apilog__head-row'>
            <div className='hk-apilog__title'>
              API Log
              <span className='hk-apilog__count'>{entries.length} calls</span>
            </div>
            <button
              type='button'
              className='hk-apilog__pdf-btn'
              onClick={exportPdf}
              disabled={pdfBusy || entries.length === 0}
              title='Poora log PDF mein — saari calls, flow aur analysis (bina scroll)'
            >
              <Download size={13} />
              {pdfBusy ? 'Preparing…' : 'Download PDF'}
            </button>
          </div>
          <div className='hk-apilog__stats'>
            {stats.failed} failed · {stats.pending} pending · {stats.slowCount} slow
            {stats.critical ? ` · ${stats.critical} critical` : ''}
          </div>
          <div className='hk-apilog__percentiles'>
            <span className='hk-apilog__pct-item'>
              p50 <strong>{msText(stats.p50)}</strong>
            </span>
            <span className='hk-apilog__pct-item'>
              p95 <strong className={Number(stats.p95) > 500 ? 'is-over' : ''}>{msText(stats.p95)}</strong>
            </span>
            <span className='hk-apilog__pct-item'>
              p99 <strong className={Number(stats.p99) > 1000 ? 'is-over' : ''}>{msText(stats.p99)}</strong>
            </span>
            <span className='hk-apilog__target' title='Target: p95 < 500 ms'>
              target p95 &lt; 500 ms
            </span>
          </div>
        </Dropdown.Header>

        {/* ── Speed categories: har band ki ginti + share, click par filter ── */}
        <div className='hk-apilog__bands' role='group' aria-label='Speed categories'>
          {SPEED_BANDS.map((band) => {
            const count = stats.bands[band.key] || 0
            const active = filter === band.key
            return (
              <button
                key={band.key}
                type='button'
                className={`hk-apilog__band is-${band.key}${active ? ' is-active' : ''}${count ? '' : ' is-zero'}`}
                onClick={() => setFilter(active ? 'all' : band.key)}
                title={`${band.label}: ${band.hint}`}
              >
                <span className='hk-apilog__band-count'>{count}</span>
                <span className='hk-apilog__band-label'>{band.label}</span>
                <span className='hk-apilog__band-rule'>{band.hint}</span>
                <span className='hk-apilog__band-bar' aria-hidden='true'>
                  <span style={{ width: `${pct(count, stats.timed)}%` }} />
                </span>
              </button>
            )
          })}
        </div>

        <div className='hk-apilog__toolbar'>
          <div className='hk-apilog__filters' role='group' aria-label='Filter API calls'>
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type='button'
                className={`hk-apilog__chip${filter === item.key ? ' is-active' : ''}`}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <input
            type='search'
            className='hk-apilog__search'
            placeholder='Search path, status, error…'
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label='Search API calls'
          />
        </div>

        <div className='hk-apilog__list'>
          {visible.length === 0 ? (
            <div className='hk-apilog__empty'>
              <Activity size={20} />
              <div>{entries.length === 0 ? 'No API calls yet.' : 'No call matches this filter.'}</div>
            </div>
          ) : (
            visible.map((entry) => (
              <LogRow
                key={entry.id}
                entry={entry}
                isOpen={expanded === entry.id}
                onToggle={() => setExpanded(expanded === entry.id ? null : entry.id)}
              />
            ))
          )}
        </div>

        {/* ── Speed analysis: endpoint-wise p50/p95/max (optimize karwane ke liye) ── */}
        <div className='hk-apilog__analysis'>
          <button
            type='button'
            className='hk-apilog__analysis-toggle'
            onClick={() => setShowAnalysis((value) => !value)}
            aria-expanded={showAnalysis}
          >
            <span>{showAnalysis ? '▾' : '▸'} Speed analysis by endpoint</span>
            <span className='hk-apilog__analysis-meta'>
              {byEndpoint.length ? `slowest p95: ${msText(byEndpoint[0].p95)}` : 'no data'}
            </span>
          </button>
          {showAnalysis ? (
            <div className='hk-apilog__analysis-body'>
              {byEndpoint.length === 0 ? (
                <div className='hk-apilog__detail-soft'>No finished calls yet.</div>
              ) : (
                <table className='hk-apilog__table'>
                  <thead>
                    <tr>
                      <th>Endpoint</th>
                      <th>Calls</th>
                      <th>p50</th>
                      <th>p95</th>
                      <th>Max</th>
                      <th>TTFB</th>
                      <th>Band</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byEndpoint.map((row) => {
                      const band = speedBand(row.p95)
                      const meta = bandMeta(band)
                      return (
                        <tr key={row.key}>
                          <td className='hk-apilog__table-path' title={row.key}>
                            <span className={`hk-apilog__method is-${row.method.toLowerCase()}`}>{row.method}</span>
                            <span className='hk-apilog__table-name'>{row.path}</span>
                          </td>
                          <td>{row.count}</td>
                          <td>{numText(row.p50)}</td>
                          <td className={band ? `is-${band}` : ''}>{numText(row.p95)}</td>
                          <td>{numText(row.max)}</td>
                          <td>{numText(row.ttfbP95)}</td>
                          <td>
                            {meta ? <span className={`hk-apilog__bandtag is-${meta.key}`}>{meta.short}</span> : null}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
              <div className='hk-apilog__hint'>
                All timings in ms · percentiles, not averages · target p95 &lt; 500 ms.
                List slowest p95 se sorted hai — top rows pehle optimize karo.
              </div>
            </div>
          ) : null}
        </div>

        <div className='hk-apilog__foot'>
          <span>{visible.length} shown · max 400 · in-memory only · build {BUILD}</span>
          <div className='d-flex gap-2'>
            <Button
              size='sm'
              variant='primary'
              disabled={pdfBusy || entries.length === 0}
              onClick={exportPdf}
              title='Poora log PDF mein — saari calls, flow aur analysis (bina scroll)'
            >
              <Download size={12} className='me-1' />
              {pdfBusy ? 'Preparing…' : 'Download PDF'}
            </Button>
            <Button size='sm' variant='outline-secondary' onClick={copyJson}>
              <Copy size={12} className='me-1' />
              {copied ? 'Copied' : 'Copy JSON'}
            </Button>
            <Button
              size='sm'
              variant='outline-danger'
              onClick={() => {
                clearApiLog()
                setExpanded(null)
              }}
            >
              <Trash2 size={12} className='me-1' />
              Clear
            </Button>
          </div>
        </div>
      </Dropdown.Menu>
    </Dropdown>
  )
}

/** Navbar ke liye ready-made item: <Nav.Item><ApiLogNavItem /></Nav.Item> */
export function ApiLogNavItem() {
  return <ApiLogPanel />
}
