/**
 * dashboardHelpers.js — response normalisation for Dashboard/overview
 * ============================================================================
 * The dashboard is an AGGREGATE endpoint: one response, fourteen sections. Every
 * section is projected here into a fixed shape before it reaches React, so a
 * change on the server can never inject an unexpected field into the UI, a log or
 * a cache.
 *
 * Rules:
 *  - Numbers are coerced, never trusted. A `null`, `"2"` or `""` becomes 0, so
 *    `value.toLocaleString()` in the view cannot throw.
 *  - Strings are trimmed and capped. Nothing is rendered as raw HTML anywhere.
 *  - Arrays are capped (a 10,000-row activity feed is not a dashboard).
 *  - Unknown fields are dropped, not spread.
 *
 * No PHI is invented. Where the API returns an empty array, the shape stays
 * empty and the view shows its own empty state.
 * ============================================================================
 */

/* ───────────────────────────── primitives ──────────────────────────────── */

import { stripControlCharacters } from '../../utils/text'
export function toText(value, max = 120) {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return stripControlCharacters(value).trim().slice(0, max)
}

export function toNumber(value, fallback = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (!trimmed) return fallback
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : fallback
}

export function toInt(value, fallback = 0) {
  const n = toNumber(value, fallback)
  return Number.isInteger(n) ? n : Math.round(n)
}

export function toBool(value, fallback = false) {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1' || value === 'true') return true
  if (value === 0 || value === '0' || value === 'false') return false
  return fallback
}

const rows = (value, max = 50) => (Array.isArray(value) ? value.slice(0, max) : [])

const percent = (value, limit = 1000) => {
  const n = toNumber(value, 0)
  return Math.min(Math.max(n, -limit), limit)
}

const listOf = (value, max) => (Array.isArray(value) ? value.slice(0, max) : [])

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function toDateParam(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (text.length !== 10 || !DATE_RE.test(text)) return ''
  const date = new Date(`${text}T12:00:00.000Z`)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10) === text ? text : ''
}

export function buildOverviewQuery({ from, to }) {
  const start = toDateParam(from)
  const end = toDateParam(to)
  if (!start || !end) return ''
  if (start > end) return ''
  const params = new URLSearchParams({ from: start, to: end })
  return `?${params.toString()}`
}

const CARD_ORDER = ['totalPatients', 'totalUsers', 'totalCaregivers', 'totalClaims', 'totalPayments']

const CARD_KEY_ALIASES = Object.freeze({
  totalPatients: 'patients',
  totalUsers: 'users',
  totalCaregivers: 'caregivers',
  totalClaims: 'claims',
  totalPayments: 'payments'
})

function normalizeCard(raw, fallbackKey) {
  if (!raw || typeof raw !== 'object') return null
  const title = toText(raw.title, 60) || ''
  if (!title) return null
  return {
    key: toText(raw.key, 40) || CARD_KEY_ALIASES[fallbackKey] || fallbackKey,
    title,
    value: toNumber(raw.value, 0),
    displayValue: toText(raw.displayValue, 24) || String(toNumber(raw.value, 0)),
    percentageChange: percent(raw.percentageChange),
    isPositiveTrend: toBool(raw.isPositiveTrend, true),
    comparisonLabel: toText(raw.comparisonLabel, 40),
    route: toText(raw.route, 120)
  }
}

export function normalizeCards(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const ordered = []
  for (const key of CARD_ORDER) {
    const card = normalizeCard(source[key], key)
    if (card) ordered.push(card)
  }

  for (const [key, value] of Object.entries(source)) {
    if (CARD_ORDER.includes(key)) continue
    const card = normalizeCard(value, key)
    if (card) ordered.push(card)
  }
  return ordered
}

function normalizeSeriesPoint(raw) {
  if (!raw || typeof raw !== 'object') return null
  const label = toText(raw.label, 24)
  if (!label) return null
  return {
    label,
    date: toText(raw.date, 32),
    value: toNumber(raw.value, 0)
  }
}

export function normalizeVisits(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    series: rows(source.series, 400).map(normalizeSeriesPoint).filter(Boolean),
    totalVisits: toNumber(source.totalVisits, 0),
    completed: toNumber(source.completed, 0),
    pending: toNumber(source.pending, 0),
    route: toText(source.route, 120)
  }
}

export function normalizeClaims(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const items = rows(source.items, 20)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const status = toText(item.status, 40)
      if (!status) return null
      return {
        status,
        count: toNumber(item.count, 0),
        percentage: percent(item.percentage, 100)
      }
    })
    .filter(Boolean)

  return {
    totalClaims: toNumber(source.totalClaims, 0),
    items,
    route: toText(source.route, 120)
  }
}

export function normalizePayments(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const monthly = rows(source.monthly, 24)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const month = toText(item.month, 12)
      if (!month) return null
      return { month, amount: toNumber(item.amount, 0) }
    })
    .filter(Boolean)

  return {
    monthly,
    totalPayments: toNumber(source.totalPayments, 0),
    totalPaymentsChange: percent(source.totalPaymentsChange),
    pendingPayments: toNumber(source.pendingPayments, 0),
    pendingPaymentsChange: percent(source.pendingPaymentsChange),
    route: toText(source.route, 120)
  }
}

export function normalizeActivity(raw) {
  return rows(raw, 50)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const activity = toText(item.activity, 120)
      if (!activity) return null
      return {
        activityTime: toText(item.activityTime, 40),
        activity,
        module: toText(item.module, 40) || '—',
        performedBy: toText(item.performedBy, 120) || '—'
      }
    })
    .filter(Boolean)
}

export function normalizeQuickLinks(raw) {
  return rows(raw, 12)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const title = toText(item.title, 40)
      if (!title) return null
      return {
        title,
        icon: toText(item.icon, 40) || 'circle',
        route: toText(item.route, 120)
      }
    })
    .filter(Boolean)
}

function normalizeTrend(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    value: toNumber(source.value, 0),
    percentageChange: percent(source.percentageChange),
    isPositiveTrend: toBool(source.isPositiveTrend, true)
  }
}

export function normalizeKpi(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    totalVisitsToday: normalizeTrend(source.totalVisitsToday),
    activeCaregivers: normalizeTrend(source.activeCaregivers),
    completedVisits: normalizeTrend(source.completedVisits),
    missedVisits: normalizeTrend(source.missedVisits),
    totalVisits: toNumber(source.totalVisits, 0),
    totalClaims: toNumber(source.totalClaims, 0)
  }
}

export function normalizeLiveVisits(raw) {
  return rows(raw, 30)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const patient = toText(item.patientName ?? item.patientDisplayName ?? item.patient, 80)
      const caregiver = toText(item.caregiverName ?? item.providerName ?? item.caregiver, 80)
      const status = toText(item.status, 40)
      const startTime = toText(item.startTime ?? item.visitTime ?? item.activityTime, 40)
      if (!patient && !caregiver && !status) return null
      return { patient, caregiver, status, startTime }
    })
    .filter(Boolean)
}

export function normalizeLateCheckIns(raw) {
  return rows(raw, 30)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const caregiver = toText(item.caregiverName ?? item.providerName ?? item.caregiver, 80)
      const patient = toText(item.patientName ?? item.patient, 80)
      const minutesLate = toNumber(item.minutesLate ?? item.delayMinutes, 0)
      const scheduledTime = toText(item.scheduledTime ?? item.startTime, 40)
      if (!caregiver && !patient) return null
      return { caregiver, patient, minutesLate, scheduledTime }
    })
    .filter(Boolean)
}

export function normalizeCaregivers(raw) {
  return rows(raw, 50)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const name = toText(item.name ?? item.caregiverName, 80)
      const id = toNumber(item.caregiverId ?? item.id, 0)
      if (!name && !id) return null
      const initials =
        toText(item.initials, 4) ||
        name
          .split(/[\s,]+/)
          .filter(Boolean)
          .slice(0, 2)
          .map(part => part[0].toUpperCase())
          .join('')
      return {
        caregiverId: id,
        name: name || `Caregiver #${id}`,
        initials,
        todayVisitCount: toNumber(item.todayVisitCount, 0),
        status: toText(item.status, 24) || 'unknown'
      }
    })
    .filter(Boolean)
}

export function normalizeCompliance(raw) {
  return rows(raw, 20)
    .map(item => {
      if (!item || typeof item !== 'object') return null
      const categoryName = toText(item.categoryName, 60)
      if (!categoryName) return null
      return {
        categoryName,
        percentage: Math.min(Math.max(toNumber(item.percentage, 0), 0), 100)
      }
    })
    .filter(Boolean)
}

export function normalizePerformance(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    overallComplianceRate: Math.min(Math.max(toNumber(source.overallComplianceRate, 0), 0), 100),
    totalVisits: toNumber(source.totalVisits, 0),
    caregiversCount: toNumber(source.caregiversCount, 0)
  }
}

export function normalizeDateRange(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    from: toText(source.from, 40),
    to: toText(source.to, 40)
  }
}

export function normalizeOverview(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    dateRange: normalizeDateRange(source.dateRange),
    cards: normalizeCards(source.cards),
    visits: normalizeVisits(source.visitsOverview),
    claims: normalizeClaims(source.claimsStatus),
    payments: normalizePayments(source.paymentsOverview),
    recentActivity: normalizeActivity(source.recentActivity),
    quickLinks: normalizeQuickLinks(source.quickLinks),
    kpi: normalizeKpi(source.kpiSummary),
    liveVisits: normalizeLiveVisits(source.liveVisits),
    caregivers: normalizeCaregivers(source.activeCaregivers),
    compliance: normalizeCompliance(source.complianceMetrics),
    lateCheckIns: normalizeLateCheckIns(source.lateCheckIns),
    performance: normalizePerformance(source.todayPerformance)
  }
}

export function formatNumber(value) {
  try {
    return toNumber(value, 0).toLocaleString('en-US')
  } catch {
    return String(toNumber(value, 0))
  }
}

export function formatMoney(value) {
  return `$${formatNumber(value)}`
}

export function toFeatherName(name) {
  const text = toText(name, 40)
  if (!text) return 'Circle'
  return text
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

export function safeRoute(route, fallback = '/dashboard') {
  const text = toText(route, 120)
  if (!/^\/[A-Za-z0-9\-/_.]*$/.test(text)) return fallback
  if (text.startsWith('//')) return fallback
  return text
}

export { listOf }
