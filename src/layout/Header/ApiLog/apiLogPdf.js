/* ══════════════════════════════════════════════════════════════════════════
   apiLogPdf.js — API Log ka PDF report (browser mein, koi library nahi)

   Kyun apna writer: project mein koi PDF library (jsPDF waghera) maujood nahi
   aur CDN par bharosa nahi kiya ja sakta. Ye file minimal PDF 1.4 likhti hai —
   Helvetica (base-14 font, embed karne ki zaroorat nahi), A4 landscape,
   multiple pages, colour, rect fill, text, header/footer.

   Report mein sab kuch aata hai (scroll nahi):
     1. Summary + timing rules + speed bands
     2. Percentiles (p50/p95/p99) + target
     3. Endpoint-wise speed analysis (calls, p50, p95, max, TTFB p95)
     4. Saari API calls (time, method, endpoint, status, ms, band, TTFB, error)
     5. Call flow (sequence) — kaunsi call kis ke baad chali
     6. Field breakdown — kis field ne kitna time liya (kis page/flow ka slow hissa)
     7. Failures — errors, endpoint-wise

   PII: shape ke ilawa kuch nahi (values/tokens/headers kabhi nahi).
   ══════════════════════════════════════════════════════════════════════════ */

import { SPEED_BANDS, bandMeta, percentiles, speedBand } from './apiLogStore'

/* ── Page + layout (points) ─────────────────────────────────────────────── */
const PAGE_W = 842 // A4 landscape
const PAGE_H = 595
const M = 28 // page margin
const HEADER_H = 34
const FOOTER_H = 22
const BODY_TOP = PAGE_H - M - HEADER_H - 16
const BODY_BOTTOM = M + FOOTER_H

const COLORS = {
  text: [0.11, 0.16, 0.13],
  muted: [0.42, 0.46, 0.44],
  line: [0.88, 0.89, 0.87],
  head: [0.98, 0.95, 0.93],
  zebra: [0.985, 0.98, 0.975],
  white: [1, 1, 1],
  fast: [0.12, 0.48, 0.30],
  good: [0.25, 0.49, 0.13],
  slow: [0.71, 0.38, 0.06],
  slowest: [0.76, 0.25, 0.05],
  critical: [0.71, 0.14, 0.09],
  ok: [0.12, 0.48, 0.30],
  warn: [0.71, 0.38, 0.06],
  bad: [0.71, 0.14, 0.09],
  pending: [0.36, 0.25, 0.70]
}

const BAND_COLOR = {
  fast: COLORS.fast,
  good: COLORS.good,
  slow: COLORS.slow,
  slowest: COLORS.slowest,
  critical: COLORS.critical
}

/* ── PDF string helpers ─────────────────────────────────────────────────── */
const round = (value) => Math.round(value * 100) / 100
const f = (value) => String(round(value))

/** PDF text string: sirf ASCII (Latin-1) + escaping. */
function pdfText(input) {
  const text = String(input == null ? '' : input)
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2022\u00B7]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, '')
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/** Helvetica advance width (per 1000 units) — sirf wrap/truncate ke liye. */
function charWidth(code, bold) {
  if (code === 32) return bold ? 278 : 278
  if (code >= 48 && code <= 57) return 556
  if (code === 46 || code === 44 || code === 58 || code === 59 || code === 39 || code === 124) return 278
  if (code === 45) return bold ? 333 : 333
  if (code === 47) return 278
  if (code === 95) return 556
  if (code >= 65 && code <= 90) return bold ? 722 : 667
  if (code >= 97 && code <= 122) return bold ? 556 : 500
  if (code === 63 || code === 33) return 556
  if (code === 40 || code === 41) return 333
  return bold ? 556 : 500
}

function textWidth(text, size, bold = false) {
  let total = 0
  for (let i = 0; i < text.length; i += 1) total += charWidth(text.charCodeAt(i), bold)
  return (total / 1000) * size
}

/** Width ke andar fit karo — aakhir mein "..." */
function clip(text, maxWidth, size, bold = false) {
  let value = String(text == null ? '' : text)
  if (textWidth(value, size, bold) <= maxWidth) return value
  while (value.length > 1 && textWidth(`${value}...`, size, bold) > maxWidth) {
    value = value.slice(0, -1)
  }
  return `${value}...`
}

/** Word-wrap — max lines ke baad "..." */
function wrap(text, maxWidth, size, maxLines = 99, bold = false) {
  const words = String(text == null ? '' : text).split(/\s+/).filter(Boolean)
  const lines = []
  let current = ''
  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word
    if (textWidth(next, size, bold) <= maxWidth) {
      current = next
    } else {
      if (current) lines.push(current)
      current = word
    }
  })
  if (current) lines.push(current)
  if (!lines.length) return ['']
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = clip(`${kept[maxLines - 1]} ...`, maxWidth, size, bold)
    return kept
  }
  return lines
}

/* ── Document builder ───────────────────────────────────────────────────── */
function createDoc() {
  const pages = []
  let ops = null
  let page = 0

  const startPage = () => {
    ops = []
    page += 1
    pages.push(ops)
  }

  const rect = (x, y, w, h, color) => {
    ops.push(`${f(color[0])} ${f(color[1])} ${f(color[2])} rg ${f(x)} ${f(y)} ${f(w)} ${f(h)} re f`)
  }

  const line = (x1, y1, x2, y2, color, width = 0.6) => {
    ops.push(
      `${f(color[0])} ${f(color[1])} ${f(color[2])} RG ${f(width)} w ${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`
    )
  }

  const text = (value, x, y, { size = 8, bold = false, color = COLORS.text, align = 'left' } = {}) => {
    const safe = pdfText(value)
    if (!safe) return
    let drawX = x
    if (align === 'right') drawX = x - textWidth(safe, size, bold)
    else if (align === 'center') drawX = x - textWidth(safe, size, bold) / 2
    ops.push(
      `${f(color[0])} ${f(color[1])} ${f(color[2])} rg BT /${bold ? 'F2' : 'F1'} ${f(size)} Tf ${f(drawX)} ${f(y)} Td (${safe}) Tj ET`
    )
  }

  return { pages, startPage, rect, line, text, get page() { return page } }
}

/** Table renderer: header repeat + page break + zebra rows. */
function table(doc, { x, y, width, columns, rows, rowHeight = 13, headerHeight = 15, zebra = true, onBreak }) {
  const drawHeader = () => {
    doc.rect(x, y - headerHeight + 4, width, headerHeight, COLORS.head)
    let cx = x
    columns.forEach((col) => {
      if (col.width < 10) {
        cx += col.width
        return
      }
      const label = clip(col.label, col.width - 8, 7, true)
      if (col.align === 'right') doc.text(label, cx + col.width - 4, y - headerHeight + 9, { size: 7, bold: true, color: COLORS.muted, align: 'right' })
      else doc.text(label, cx + 4, y - headerHeight + 9, { size: 7, bold: true, color: COLORS.muted })
      cx += col.width
    })
    doc.line(x, y - headerHeight + 4, x + width, y - headerHeight + 4, COLORS.line)
    y -= headerHeight + 1
  }

  drawHeader()

  rows.forEach((row, index) => {
    if (y - rowHeight < BODY_BOTTOM) {
      if (onBreak) onBreak()
      doc.startPage()
      y = BODY_TOP
      drawHeader()
    }
    if (zebra && index % 2 === 1) doc.rect(x, y - rowHeight + 4, width, rowHeight, COLORS.zebra)
    let cx = x
    columns.forEach((col) => {
      const cell = row[col.key]
      const value = typeof cell === 'object' && cell !== null ? cell.text : cell
      const color = typeof cell === 'object' && cell !== null && cell.color ? cell.color : COLORS.text
      const bold = typeof cell === 'object' && cell !== null ? Boolean(cell.bold) : false
      const size = col.size || 7.5
      const label = clip(value == null ? '' : value, col.width - 8, size, bold)
      if (col.align === 'right') doc.text(label, cx + col.width - 4, y - rowHeight + 8, { size, bold, color, align: 'right' })
      else doc.text(label, cx + 4, y - rowHeight + 8, { size, bold, color })
      cx += col.width
    })
    doc.line(x, y - rowHeight + 4, x + width, y - rowHeight + 4, COLORS.line, 0.4)
    y -= rowHeight
  })

  return y
}

/* ── Report content ─────────────────────────────────────────────────────── */
const timeOf = (value) => {
  try {
    return new Date(value).toLocaleTimeString('en-GB', { hour12: false })
  } catch {
    return ''
  }
}
const dateOf = (value) => {
  try {
    return new Date(value).toLocaleDateString('en-GB')
  } catch {
    return ''
  }
}
const num = (value) => (value == null || !isFinite(Number(value)) ? '-' : String(Math.round(Number(value))))
const statusText = (entry) => (entry.cancelled ? 'CANCEL' : entry.done ? String(entry.status || 'ERR') : 'PENDING')

function statusColor(entry) {
  if (!entry.done) return COLORS.pending
  if (entry.cancelled) return COLORS.muted
  if (entry.status >= 500) return COLORS.bad
  if (entry.status >= 400) return COLORS.warn
  if (entry.status >= 200 && entry.status < 300) return COLORS.ok
  return COLORS.muted
}

function summarize(entries) {
  const finished = entries.filter((e) => e.done && !e.cancelled)
  const times = finished.map((e) => Number(e.ms) || 0)
  const bands = SPEED_BANDS.reduce((acc, band) => {
    acc[band.key] = entries.filter((e) => e.category === band.key).length
    return acc
  }, {})
  return {
    total: entries.length,
    failed: entries.filter((e) => e.done && !e.cancelled && (e.status >= 400 || e.status === 0)).length,
    pending: entries.filter((e) => !e.done).length,
    cancelled: entries.filter((e) => e.cancelled).length,
    bands,
    timed: times.length,
    ...percentiles(times),
    slow: times.filter((t) => t >= 300).length,
    verySlow: times.filter((t) => t > 1000).length,
    critical: times.filter((t) => t >= 3000).length,
    ttfb: percentiles(finished.map((e) => e.ttfbMs).filter((v) => v != null))
  }
}

function endpointRollup(entries) {
  const map = new Map()
  entries
    .filter((e) => e.done && !e.cancelled)
    .forEach((entry) => {
      const path = String(entry.path).split('?')[0]
      const key = `${entry.method} ${path}`
      const bucket = map.get(key) || { key, method: entry.method, path, times: [], ttfb: [], failed: 0, calls: [] }
      bucket.times.push(Number(entry.ms) || 0)
      if (entry.ttfbMs != null) bucket.ttfb.push(Number(entry.ttfbMs))
      if (entry.status >= 400 || entry.status === 0) bucket.failed += 1
      bucket.calls.push(entry)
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
}

/** Field breakdown: kis field/wrapper ne kitna time liya (path segment wise). */
function fieldRollup(entries) {
  const map = new Map()
  entries
    .filter((e) => e.done && !e.cancelled)
    .forEach((entry) => {
      /* pehle do segment: controller + action (e.g. /api/Claims/SearchClaims) */
      const parts = String(entry.path).split('?')[0].split('/').filter(Boolean)
      /* 'api' wrapper segment ko chhodo — field ka asli naam doosre segment se */
      const body = parts[0] && parts[0].toLowerCase() === 'api' ? parts.slice(1) : parts
      const head = body[0] || '(root)'
      const second = body[1] || ''
      const key = second ? `${head}/${second}` : head
      const bucket = map.get(key) || { key, times: [], count: 0, methods: new Set() }
      bucket.times.push(Number(entry.ms) || 0)
      bucket.count += 1
      bucket.methods.add(entry.method)
      map.set(key, bucket)
    })
  return [...map.values()]
    .map((bucket) => {
      const p = percentiles(bucket.times)
      const total = bucket.times.reduce((a, b) => a + b, 0)
      return { ...bucket, p50: p.p50, p95: p.p95, total, methods: [...bucket.methods].join('/') }
    })
    .sort((a, b) => b.total - a.total)
}

/* ── Main: build PDF ───────────────────────────────────────────────────── */
export function buildApiLogPdf(entries, options = {}) {
  const doc = createDoc()
  const appName = options.appName || 'SanoNode'
  const generatedAt = new Date()
  const stats = summarize(entries)
  const endpoints = endpointRollup(entries)
  const fields = fieldRollup(entries)
  const failures = entries.filter((e) => e.done && !e.cancelled && (e.status >= 400 || e.status === 0) || e.cancelled)
  const contentW = PAGE_W - M * 2

  /* ── Page 1: summary ─────────────────────────────────────────────────── */
  doc.startPage()

  let y = BODY_TOP
  doc.text('API Log report', M, y, { size: 20, bold: true })
  doc.text(
    `${appName} · generated ${dateOf(generatedAt)} ${timeOf(generatedAt)} · ${stats.total} calls · browser session`,
    M,
    y - 15,
    { size: 8, color: COLORS.muted }
  )
  y -= 34

  /* KPI row */
  const kpis = [
    ['Calls', String(stats.total)],
    ['Failed', String(stats.failed)],
    ['Pending', String(stats.pending)],
    ['Slow (>=300 ms)', String(stats.slow)],
    ['Very slow (>1 s)', String(stats.verySlow)],
    ['Critical (>=3 s)', String(stats.critical)]
  ]
  const kpiW = (contentW - 5 * 8) / 6
  kpis.forEach((kpi, index) => {
    const x = M + index * (kpiW + 8)
    doc.rect(x, y - 34, kpiW, 34, COLORS.head)
    doc.text(kpi[1], x + 8, y - 10, { size: 15, bold: true })
    doc.text(kpi[0], x + 8, y - 24, { size: 6.5, color: COLORS.muted })
  })
  y -= 46

  /* Percentiles */
  doc.text('Percentiles (average nahi)', M, y, { size: 10, bold: true })
  y -= 4
  const pcts = [
    ['p50', stats.p50],
    ['p95', stats.p95],
    ['p99', stats.p99],
    ['TTFB p95', stats.ttfb.p95]
  ]
  const pctW = (contentW - 3 * 8) / 4
  y -= 30
  pcts.forEach((item, index) => {
    const x = M + index * (pctW + 8)
    const over = (item[0] === 'p95' && Number(item[1]) > 500) || (item[0] === 'p99' && Number(item[1]) > 1000)
    doc.rect(x, y, pctW, 26, COLORS.zebra)
    doc.text(`${item[0]}: ${num(item[1])} ms`, x + 8, y + 15, { size: 10, bold: true, color: over ? COLORS.bad : COLORS.text })
    doc.text(over ? 'target se upar' : 'target ke andar', x + 8, y + 5, { size: 6.5, color: COLORS.muted })
  })
  y -= 12
  doc.text('Target: p95 < 500 ms · p99 < 1000 ms · local 20-50 ms aur production 200+ ms normal hai', M, y, {
    size: 7,
    color: COLORS.muted
  })
  y -= 20

  /* Bands */
  doc.text('Speed categories', M, y, { size: 10, bold: true })
  y -= 22
  const bandW = (contentW - 4 * 8) / 5
  SPEED_BANDS.forEach((band, index) => {
    const x = M + index * (bandW + 8)
    const count = stats.bands[band.key] || 0
    const share = stats.timed ? Math.round((count / stats.timed) * 100) : 0
    doc.rect(x, y - 30, bandW, 30, COLORS.zebra)
    doc.rect(x, y - 30, 3, 30, BAND_COLOR[band.key])
    doc.text(`${count}`, x + 10, y - 8, { size: 13, bold: true, color: BAND_COLOR[band.key] })
    doc.text(band.label.toUpperCase(), x + 10, y - 19, { size: 7, bold: true })
    doc.text(band.hint, x + 10, y - 27, { size: 6, color: COLORS.muted })
    doc.text(`${share}%`, x + bandW - 6, y - 8, { size: 8, bold: true, color: BAND_COLOR[band.key], align: 'right' })
  })
  y -= 44

  /* Measurement note */
  doc.rect(M, y - 30, contentW, 30, COLORS.zebra)
  wrap(
    'Total time = Network tab "Time" (TTFB + download). TTFB browser ke Resource Timing API se aata hai; cross-origin API par server Timing-Allow-Origin bheje warna TTFB "-" rehta hai. Is report mein sirf request/response ka shape hota hai - values, tokens ya headers kabhi record nahi hote.',
    contentW - 16,
    7,
    3
  ).forEach((textLine, index) => {
    doc.text(textLine, M + 8, y - 11 - index * 9, { size: 7, color: COLORS.muted })
  })
  y -= 44

  /* Top slow endpoints (pehli page par hi) */
  doc.text('Slowest endpoints (p95 se sorted)', M, y, { size: 10, bold: true })
  y -= 8
  const topColumns = [
    { key: 'endpoint', label: 'Endpoint', width: 300 },
    { key: 'calls', label: 'Calls', width: 46, align: 'right' },
    { key: 'p50', label: 'p50', width: 58, align: 'right' },
    { key: 'p95', label: 'p95', width: 58, align: 'right' },
    { key: 'max', label: 'Max', width: 58, align: 'right' },
    { key: 'ttfb', label: 'TTFB', width: 58, align: 'right' },
    { key: 'band', label: 'Band', width: contentW - 300 - 46 - 58 * 4 - 0, align: 'right' }
  ]
  const topRows = endpoints.slice(0, 12).map((row) => {
    const band = speedBand(row.p95)
    return {
      endpoint: `${row.method} ${row.path}`,
      calls: String(row.count),
      p50: num(row.p50),
      p95: { text: num(row.p95), color: band ? BAND_COLOR[band] : COLORS.text, bold: true },
      max: num(row.max),
      ttfb: num(row.ttfbP95),
      band: { text: band ? bandMeta(band).label : '-', color: band ? BAND_COLOR[band] : COLORS.muted, bold: true }
    }
  })
  y = table(doc, { x: M, y, width: contentW, columns: topColumns, rows: topRows })

  /* ── Page N: saari calls ─────────────────────────────────────────────── */
  doc.startPage()
  y = BODY_TOP
  doc.text('All API calls', M, y, { size: 14, bold: true })
  doc.text(`${entries.length} calls · newest first · ${stats.failed} failed · ${stats.pending} pending`, M, y - 14, {
    size: 8,
    color: COLORS.muted
  })
  y -= 30

  const callColumns = [
    { key: 'n', label: '#', width: 28 },
    { key: 'time', label: 'Time', width: 56 },
    { key: 'method', label: 'Method', width: 48 },
    { key: 'path', label: 'Endpoint', width: 300 },
    { key: 'status', label: 'Status', width: 44, align: 'right' },
    { key: 'ms', label: 'ms', width: 46, align: 'right' },
    { key: 'band', label: 'Band', width: 56 },
    { key: 'ttfb', label: 'TTFB', width: 42, align: 'right' },
    { key: 'err', label: 'Error', width: contentW - 28 - 56 - 48 - 300 - 44 - 46 - 56 - 42 }
  ]
  const ordered = [...entries].reverse()
  const callRows = ordered.map((entry, index) => {
    const band = entry.category
    return {
      n: String(index + 1),
      time: timeOf(entry.at),
      method: entry.method,
      path: entry.path,
      status: { text: statusText(entry), color: statusColor(entry), bold: true },
      ms: { text: entry.done ? (entry.cancelled ? '-' : num(entry.ms)) : '-', color: band ? BAND_COLOR[band] : COLORS.muted, bold: true },
      band: { text: band ? bandMeta(band).label : '-', color: band ? BAND_COLOR[band] : COLORS.muted },
      ttfb: entry.ttfbMs == null ? '-' : num(entry.ttfbMs),
      err: entry.errorMessage || ''
    }
  })
  y = table(doc, { x: M, y, width: contentW, columns: callColumns, rows: callRows, rowHeight: 12 })

  if (y - 16 > BODY_BOTTOM) {
    doc.text(
      `Total ${entries.length} calls · ${stats.timed} timed · p50 ${num(stats.p50)} ms · p95 ${num(stats.p95)} ms · p99 ${num(stats.p99)} ms · slowest ${num(endpoints[0] ? endpoints[0].max : null)} ms`,
      M,
      y - 8,
      { size: 7.5, bold: true, color: COLORS.muted }
    )
  }

  /* ── Page N: call flow (sequence) ────────────────────────────────────── */
  doc.startPage()
  y = BODY_TOP
  doc.text('Call flow (sequence)', M, y, { size: 14, bold: true })
  doc.text(
    'Kaunsi call kis ke baad chali (chronological). Gap = pichli call ke khatam hone se is call ke shuru hone tak ka waqt.',
    M,
    y - 14,
    { size: 8, color: COLORS.muted }
  )
  y -= 28

  const flowColumns = [
    { key: 'n', label: '#', width: 26 },
    { key: 'at', label: 'Started', width: 96 },
    { key: 'gap', label: 'Gap', width: 44, align: 'right' },
    { key: 'ms', label: 'Took', width: 46, align: 'right' },
    { key: 'method', label: 'Method', width: 46 },
    { key: 'path', label: 'Endpoint', width: 330 },
    { key: 'status', label: 'Status', width: 44, align: 'right' },
    { key: 'step', label: 'Step', width: contentW - 26 - 96 - 44 - 46 - 46 - 330 - 44 }
  ]

  let previousEnd = null
  const flowRows = ordered.map((entry, index) => {
    const start = entry.at
    const end = entry.at + (Number(entry.ms) || 0)
    const gap = previousEnd == null ? null : Math.max(0, Math.round(start - previousEnd))
    previousEnd = entry.done ? Math.max(previousEnd || 0, end) : previousEnd
    const band = entry.category
    return {
      n: String(index + 1),
      at: new Date(entry.at).toLocaleTimeString('en-GB', { hour12: false }),
      gap: gap == null ? '-' : `${gap}`,
      ms: entry.done ? (entry.cancelled ? '-' : num(entry.ms)) : '-',
      method: entry.method,
      path: entry.path,
      status: { text: statusText(entry), color: statusColor(entry), bold: true },
      step: {
        text: !entry.done
          ? 'in progress'
          : entry.cancelled
            ? 'cancelled'
            : Number(entry.ms) > 1000
              ? 'blocking (user waited)'
              : 'completed',
        color: band ? BAND_COLOR[band] : COLORS.muted
      }
    }
  })
  y = table(doc, { x: M, y, width: contentW, columns: flowColumns, rows: flowRows, rowHeight: 12 })

  /* ── Page N: field / module breakdown ────────────────────────────────── */
  doc.startPage()
  y = BODY_TOP
  doc.text('Field breakdown (kis hisse ne kitna waqt liya)', M, y, { size: 14, bold: true })
  doc.text(
    'Har module/controller ka total time (sum) aur p95 - is se pata chalta hai kaunsa page ya feature slow hai.',
    M,
    y - 14,
    { size: 8, color: COLORS.muted }
  )
  y -= 30

  const totalTime = fields.reduce((sum, row) => sum + row.total, 0) || 1
  const fieldColumns = [
    { key: 'field', label: 'Field / controller', width: 220 },
    { key: 'methods', label: 'Methods', width: 80 },
    { key: 'calls', label: 'Calls', width: 50, align: 'right' },
    { key: 'total', label: 'Total ms', width: 70, align: 'right' },
    { key: 'share', label: 'Share', width: 56, align: 'right' },
    { key: 'p50', label: 'p50', width: 56, align: 'right' },
    { key: 'p95', label: 'p95', width: 56, align: 'right' },
    { key: 'note', label: 'Kya dekhna hai', width: contentW - 220 - 80 - 50 - 70 - 56 - 56 - 56 }
  ]
  const fieldRows = fields.map((row) => {
    const band = speedBand(row.p95)
    const share = `${Math.round((row.total / totalTime) * 100)}%`
    return {
      field: row.key,
      methods: row.methods,
      calls: String(row.count),
      total: num(row.total),
      share,
      p50: num(row.p50),
      p95: { text: num(row.p95), color: band ? BAND_COLOR[band] : COLORS.text, bold: true },
      note:
        Number(row.p95) >= 1000
          ? 'heavy - background job ya caching'
          : Number(row.p95) >= 300
            ? 'optimize - index/query check karo'
            : 'theek hai'
    }
  })
  y = table(doc, { x: M, y, width: contentW, columns: fieldColumns, rows: fieldRows, rowHeight: 13 })

  if (y - 40 > BODY_BOTTOM) {
    doc.text('Note', M, y - 8, { size: 9, bold: true })
    wrap(
      'Share = us field ka total time / saari calls ka total time. p95 per-endpoint hai, is liye ek hi field mein 3 slow endpoints ho to p95 un mein se sab se slow wale ko dikhata hai.',
      contentW,
      7,
      3
    ).forEach((textLine, index) => doc.text(textLine, M, y - 20 - index * 9, { size: 7, color: COLORS.muted }))
  }

  /* ── Page N: failures ────────────────────────────────────────────────── */
  doc.startPage()
  y = BODY_TOP
  doc.text('Failures', M, y, { size: 14, bold: true })
  doc.text(`${failures.length} failed / cancelled calls · endpoint-wise`, M, y - 14, { size: 8, color: COLORS.muted })
  y -= 30

  const failColumns = [
    { key: 'n', label: '#', width: 26 },
    { key: 'time', label: 'Time', width: 56 },
    { key: 'method', label: 'Method', width: 48 },
    { key: 'path', label: 'Endpoint', width: 250 },
    { key: 'status', label: 'Status', width: 46, align: 'right' },
    { key: 'ms', label: 'ms', width: 42, align: 'right' },
    { key: 'msg', label: 'Message', width: contentW - 26 - 56 - 48 - 250 - 46 - 42 }
  ]
  const failRows = failures.map((entry, index) => ({
    n: String(index + 1),
    time: timeOf(entry.at),
    method: entry.method,
    path: entry.path,
    status: { text: statusText(entry), color: statusColor(entry), bold: true },
    ms: entry.done ? num(entry.ms) : '-',
    msg: entry.errorMessage || (entry.status === 404 ? 'Endpoint not implemented' : entry.cancelled ? 'Cancelled' : '')
  }))

  if (!failRows.length) {
    doc.rect(M, y - 24, contentW, 24, COLORS.zebra)
    doc.text('Koi failed call nahi - saari requests 2xx/3xx rahin.', M + 8, y - 16, { size: 8, color: COLORS.muted })
  } else {
    y = table(doc, { x: M, y, width: contentW, columns: failColumns, rows: failRows, rowHeight: 13 })
  }

  /* ── Header / footer har page par ────────────────────────────────────── */
  const total = doc.pages.length
  doc.pages.forEach((pageOps, index) => {
    const pageNo = index + 1
    const headerOps = []
    headerOps.push(
      `${f(COLORS.head[0])} ${f(COLORS.head[1])} ${f(COLORS.head[2])} rg ${f(M)} ${f(PAGE_H - M - 22)} ${f(contentW)} 22 re f`
    )
    const title = pdfText(`API Log report - ${appName}`)
    headerOps.push(
      `${f(COLORS.text[0])} ${f(COLORS.text[1])} ${f(COLORS.text[2])} rg BT /F2 9 Tf ${f(M + 8)} ${f(PAGE_H - M - 15)} Td (${title}) Tj ET`
    )
    const stamp = pdfText(`${dateOf(generatedAt)} ${timeOf(generatedAt)}`)
    headerOps.push(
      `${f(COLORS.muted[0])} ${f(COLORS.muted[1])} ${f(COLORS.muted[2])} rg BT /F1 8 Tf ${f(PAGE_W - M - 8 - textWidth(stamp, 8))} ${f(PAGE_H - M - 15)} Td (${stamp}) Tj ET`
    )
    const footer = pdfText(
      `Page ${pageNo} of ${total}  |  ${stats.total} calls  |  p95 ${num(stats.p95)} ms  |  target p95 < 500 ms  |  in-memory session data - share freely, no tokens or values`
    )
    headerOps.push(
      `${f(COLORS.line[0])} ${f(COLORS.line[1])} ${f(COLORS.line[2])} RG 0.6 w ${f(M)} ${f(M + FOOTER_H - 6)} m ${f(PAGE_W - M)} ${f(M + FOOTER_H - 6)} l S`
    )
    headerOps.push(
      `${f(COLORS.muted[0])} ${f(COLORS.muted[1])} ${f(COLORS.muted[2])} rg BT /F1 7 Tf ${f(M)} ${f(M + 6)} Td (${footer}) Tj ET`
    )
    pageOps.unshift(...headerOps)
  })

  return assemblePdf(doc.pages)
}

/* ── PDF assembly ───────────────────────────────────────────────────────── */
function assemblePdf(pages) {
  const objects = []
  const addObject = (body) => {
    objects.push(body)
    return objects.length // object number
  }

  /* 1 catalog (baad mein bhara jata hai), 2 pages tree, 3-4 fonts */
  addObject('<< /Type /Catalog /Pages 2 0 R >>')
  addObject(null) // pages tree placeholder
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')

  const pageNumbers = []
  pages.forEach((ops) => {
    const content = ops.join('\n')
    const contentObj = addObject(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
    const pageObj = addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>`
    )
    pageNumbers.push(pageObj)
  })

  objects[1] = `<< /Type /Pages /Count ${pageNumbers.length} /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(' ')}] >>`

  /* Byte offsets: string ko latin1 (1 char = 1 byte) samajh kar naapo,
     warna xref pointer ghalat ho jata hai. */
  const parts = ['%PDF-1.4\n']
  let byteLength = parts[0].length
  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(byteLength)
    const chunk = `${index + 1} 0 obj\n${body}\nendobj\n`
    parts.push(chunk)
    byteLength += chunk.length
  })
  const xrefStart = byteLength
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((offset) => {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  parts.push(xref)
  return parts.join('')
}

/* ── Browser download ──────────────────────────────────────────────────── */
export function downloadApiLogPdf(entries, options = {}) {
  const pdf = buildApiLogPdf(entries, options)
  /* Har char 1 byte (latin1) — PDF ke offsets isi hisaab se bane hain */
  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const stamp = new Date()
  const name = `api-log-${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}.pdf`
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  /* Anchor ka click document tak na jaye: anchor body par hota hai, is ka click
     bubble ho kar react-bootstrap ka rootClose chala deta hai aur API Log panel
     band ho jata hai ("click par open-close"). stopPropagation default download
     ko nahi roktA. */
  const swallow = (event) => {
    event.stopPropagation()
    if (typeof event.nativeEvent?.stopImmediatePropagation === 'function') {
      event.nativeEvent.stopImmediatePropagation()
    }
  }
  link.addEventListener('click', swallow)
  link.addEventListener('mousedown', swallow)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  return { name, bytes: blob.size, pages: (pdf.match(/\/Type \/Page[^s]/g) || []).length }
}
