import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import * as Feather from 'react-feather'
import { RefreshCw } from 'react-feather'

import { DataTable, Field, PageHeader } from '../../components/sn'
import { getErrorMessage, notify } from '../../utils/notifications'
import { useDashboardOverview } from '../../query/hooks/useDashboard'
import { formatMoney, formatNumber, safeRoute, toFeatherName } from './dashboardHelpers'

const ROUTES = [
  { match: 'patient', to: '/patients' },
  { match: 'user', to: '/users' },
  { match: 'caregiver', to: '/provider' },
  { match: 'provider', to: '/provider' },
  { match: 'claim', to: '/claims' },
  // { match: 'payment', to: '/payments' },
  // { match: 'visit', to: '/visits' }
]

const getDefaultDateRange = () => {
  const to = new Date()
  const from = new Date()
  from.setDate(to.getDate() - 30)
  return { from: from.toISOString().split('T')[0], to: to.toISOString().split('T')[0] }
}

const getValidRoute = route => {
  if (!route) return '/dashboard'
  const clean = route.toLowerCase()
  const hit = ROUTES.find(item => clean.includes(item.match))
  return hit ? hit.to : '/dashboard'
}

const FeatherIcon = ({ name, size = 18 }) => {
  const Component = Feather[toFeatherName(name)] || Feather.Circle
  return <Component size={size} />
}

const formatStamp = value => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const formatRange = (from, to) => {
  const start = new Date(from)
  const end = new Date(to)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return ''
  const style = { month: 'short', day: 'numeric', year: 'numeric' }
  return `${start.toLocaleDateString('en-US', style)} – ${end.toLocaleDateString('en-US', style)}`
}

const CARD_TONE = {
  patients: 'blue',
  users: 'indigo',
  caregivers: 'green',
  claims: 'amber',
  payments: 'orange'
}

export default function Dashboard() {

   useEffect(() => {
        document.title = 'Dashboard - SanoNode Healthcare';
      }, [])

  const [dateRange, setDateRange] = useState(getDefaultDateRange)
  const navigate = useNavigate()

  const overview = useDashboardOverview(dateRange)
  const data = overview.overview
  const loading = overview.isLoading

  useEffect(() => {
    if (!overview.error) return
    notify.error(getErrorMessage(overview.error, 'The dashboard could not be loaded.'))
  }, [overview.error])

  const cards = useMemo(
    () => (data?.cards || []).map(card => ({ ...card, tone: CARD_TONE[card.key] || 'orange' })),
    [data]
  )

  const visitsChart = useMemo(() => {
    const series = data?.visits?.series || []
    if (!series.length) return null

    const max = Math.max(...series.map(point => point.value), 100)
    const stepX = series.length > 1 ? 100 / (series.length - 1) : 0
    const points = series.map((point, index) => ({
      ...point,
      x: index * stepX,
      y: 100 - (point.value / max) * 80
    }))

    const path = points.reduce((acc, point, index) => (index ? `${acc} L ${point.x},${point.y}` : `M ${point.x},${point.y}`), '')
    const labelStep = Math.max(1, Math.floor(series.length / 5))
    const labels = series.filter((_, index) => index % labelStep === 0 || index === series.length - 1).slice(0, 6)

    return { path, areaPath: `${path} L 100,100 L 0,100 Z`, labels }
  }, [data])

  const claimsChart = useMemo(() => {
    const items = data?.claims?.items || []
    const total = data?.claims?.totalClaims || 1
    const colors = { Approved: 'var(--stat-policies)', Pending: '#d08b00', Rejected: 'var(--status-audit)' }

    let offset = 0
    const circles = items.map(item => {
      const dash = (item.count / total) * 377
      const circle = { ...item, dash, offset: -offset, color: colors[item.status] || 'var(--text-secondary)' }
      offset += dash
      return circle
    })

    return { total: data?.claims?.totalClaims ?? 0, circles, items }
  }, [data])

  const paymentsChart = useMemo(() => {
    const monthly = data?.payments?.monthly || []
    return { monthly, max: Math.max(...monthly.map(item => item.amount), 1) }
  }, [data])

  const kpiTiles = useMemo(() => {
    const kpi = data?.kpi
    if (!kpi) return []
    return [
      { key: 'visitsToday', title: 'Visits today', ...kpi.totalVisitsToday },
      { key: 'caregiversActive', title: 'Active caregivers', ...kpi.activeCaregivers },
      { key: 'completed', title: 'Completed visits', ...kpi.completedVisits },
      { key: 'missed', title: 'Missed visits', ...kpi.missedVisits },
      { key: 'totalVisits', title: 'Total visits', value: kpi.totalVisits },
      { key: 'totalClaims', title: 'Total claims', value: kpi.totalClaims }
    ]
  }, [data])

  const rangeLabel = useMemo(() => formatRange(data?.dateRange?.from, data?.dateRange?.to), [data])

  const openRoute = route => {
    try {
      navigate({ to: getValidRoute(safeRoute(route)) })
    } catch {
      notify.error('That page is not available yet.')
    }
  }

  const recentActivity = useMemo(
    () =>
      (data?.recentActivity || []).map((row, index) => ({
        id: index,
        activityTime: formatStamp(row.activityTime),
        activity: row.activity || '—',
        module: row.module || '—',
        performedBy: row.performedBy || '—'
      })),
    [data]
  )

  const liveVisits = useMemo(
    () =>
      (data?.liveVisits || []).map((visit, index) => ({
        id: index,
        patient: visit.patient || '—',
        caregiver: visit.caregiver || '—',
        status: visit.status || '—'
      })),
    [data]
  )

  const lateCheckIns = useMemo(
    () =>
      (data?.lateCheckIns || []).map((row, index) => ({
        id: index,
        caregiver: row.caregiver || '—',
        patient: row.patient || '—',
        minutesLate: `${formatNumber(row.minutesLate)} min`
      })),
    [data]
  )

  return (
    <div className="sn-page">
      <PageHeader
        title="Dashboard"
        subtitle={new Date().toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric'
        })}
      >
        <Field idPrefix="dash-" name="from" label="From" type="date" style={{ minWidth: '9rem' }} value={dateRange.from} onChange={value => setDateRange(current => ({ ...current, from: value }))} />
        <Field idPrefix="dash-" name="to" label="To" type="date" style={{ minWidth: '9rem' }} value={dateRange.to} onChange={value => setDateRange(current => ({ ...current, to: value }))} />
        <button
          type="button"
          className="btn btn-outline-light d-flex align-items-center gap-2"
          onClick={async () => {
            const result = await overview.refetch()
            if (!result.error) notify.success('Dashboard refreshed.')
          }}
          disabled={overview.isFetching}
          aria-label="Refresh dashboard"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </PageHeader>

      {loading ? (
        <div className="sn-card">
          <div className="sn-skeleton">
            {[0, 1, 2, 3].map(index => (
              <span key={index} className="sn-skeleton__row" aria-hidden="true" />
            ))}
          </div>
        </div>
      ) : null}

      {!loading && cards.length ? (
        <div className="sn-kpi-grid">
          {cards.map(card => (
            <button key={card.key} type="button" className={`sn-kpi sn-kpi--${card.tone}`} onClick={() => openRoute(card.route)}>
              <span className="sn-kpi__icon" aria-hidden="true"><FeatherIcon name={card.icon} /></span>
              <span className="sn-kpi__title">{card.title}</span>
              <span className="sn-kpi__value">{card.displayValue}</span>
              <span className={`sn-kpi__trend${card.isPositiveTrend ? ' sn-kpi__trend--up' : ' sn-kpi__trend--down'}`}>
                {card.isPositiveTrend ? '↑' : '↓'} {Math.abs(card.percentageChange ?? 0)}%
              </span>
              {card.comparisonLabel ? <span className="sn-kpi__hint">{card.comparisonLabel}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="sn-grid sn-grid--3">
        <section className="sn-card" aria-labelledby="dash-visits">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-visits">Visits overview</h2>
            <button type="button" className="btn btn-outline-light" onClick={() => openRoute(data?.visits?.route)}>
              View all
            </button>
          </div>
          <div className="sn-card__body">
            {visitsChart ? (
              <>
                <div style={{ width: '100%', height: '190px' }}>
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
                    <path d={visitsChart.areaPath} fill="rgba(214, 83, 27, 0.12)" />
                    <path
                      d={visitsChart.path}
                      fill="none"
                      stroke="var(--action-primary)"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <div className="sn-chart-labels">
                  {visitsChart.labels.map((label, index) => (
                    <span key={index}>{label.label}</span>
                  ))}
                </div>
                <div className="sn-stat-row">
                  {[
                    { label: 'Total', value: data?.visits?.totalVisits },
                    { label: 'Completed', value: data?.visits?.completed },
                    { label: 'Pending', value: data?.visits?.pending }
                  ].map(stat => (
                    <div key={stat.label}>
                      <span className="sn-kpi__title">{stat.label}</span>
                      <span className="sn-stat-row__value">{formatNumber(stat.value)}</span>
                    </div>
                  ))}
                </div>
                {rangeLabel ? <p className="sn-card__hint text-center mt-2 mb-0">{rangeLabel}</p> : null}
              </>
            ) : (
              <p className="sn-empty">No visits in this range.</p>
            )}
          </div>
        </section>

        <section className="sn-card" aria-labelledby="dash-claims">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-claims">Claims status</h2>
            <button type="button" className="btn btn-outline-light" onClick={() => openRoute(data?.claims?.route)}>
              View all
            </button>
          </div>
          <div className="sn-card__body">
            <div className="sn-donut">
              <svg width="160" height="160" viewBox="0 0 160 160" aria-hidden="true">
                <circle cx="80" cy="80" r="60" fill="none" stroke="var(--card-border)" strokeWidth="20" />
                {claimsChart.circles.map((circle, index) => (
                  <circle
                    key={index}
                    cx="80"
                    cy="80"
                    r="60"
                    fill="none"
                    stroke={circle.color}
                    strokeWidth="20"
                    strokeDasharray={`${circle.dash} 377`}
                    strokeDashoffset={circle.offset}
                  />
                ))}
              </svg>
              <div className="sn-donut__center">
                <strong>{formatNumber(claimsChart.total)}</strong>
                <span>Total</span>
              </div>
            </div>
            <ul className="sn-legend">
              {claimsChart.items.map((item, index) => (
                <li key={index}>
                  <span className="sn-legend__dot" style={{ background: claimsChart.circles[index]?.color }} />
                  <span>{item.status}</span>
                  <span className="ms-auto sn-num">{formatNumber(item.count)} ({item.percentage}%)</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="sn-card" aria-labelledby="dash-payments">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-payments">Payments overview</h2>
            <button type="button" className="btn btn-outline-light" onClick={() => openRoute(data?.payments?.route)}>
              View all
            </button>
          </div>
          <div className="sn-card__body">
            <div className="sn-bars">
              {paymentsChart.monthly.map((item, index) => (
                <div key={index} className="sn-bars__item">
                  <div
                    className="sn-bars__fill"
                    style={{ height: `${(item.amount / paymentsChart.max) * 100}%` }}
                    title={formatMoney(item.amount)}
                  />
                  <span className="sn-bars__label">{item.month}</span>
                </div>
              ))}
            </div>
            <div className="sn-stat-row">
              <div>
                <span className="sn-kpi__title">Total payments</span>
                <span className="sn-stat-row__value">{formatMoney(data?.payments?.totalPayments)}</span>
                <span className="sn-pill sn-pill--ok">{data?.payments?.totalPaymentsChange}% vs last month</span>
              </div>
              <div>
                <span className="sn-kpi__title">Pending payments</span>
                <span className="sn-stat-row__value">{formatMoney(data?.payments?.pendingPayments)}</span>
                <span className="sn-pill sn-pill--warn">{data?.payments?.pendingPaymentsChange}% vs last month</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="sn-card" aria-labelledby="dash-kpi">
        <div className="sn-card__head">
          <h2 className="sn-card__title" id="dash-kpi">Today at a glance</h2>
          {rangeLabel ? <span className="sn-card__hint">{rangeLabel}</span> : null}
        </div>
        <div className="sn-card__body">
          <div className="sn-kpi-grid sn-kpi-grid--compact">
            {kpiTiles.map(tile => (
              <div key={tile.key} className="sn-kpi sn-kpi--flat">
                <span className="sn-kpi__title">{tile.title}</span>
                <span className="sn-kpi__value">{formatNumber(tile.value)}</span>
                {typeof tile.percentageChange === 'number' ? (
                  <span className={`sn-kpi__trend${tile.isPositiveTrend ? ' sn-kpi__trend--up' : ' sn-kpi__trend--down'}`}>
                    {tile.isPositiveTrend ? '↑' : '↓'} {Math.abs(tile.percentageChange)}%
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="sn-grid sn-grid--2">
        <section className="sn-card" aria-labelledby="dash-performance">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-performance">Today&apos;s performance</h2>
          </div>
          <div className="sn-card__body">
            <div className="sn-stat-row">
              <div>
                <span className="sn-kpi__title">Overall compliance</span>
                <span className="sn-stat-row__value">{data?.performance?.overallComplianceRate ?? 0}%</span>
              </div>
              <div>
                <span className="sn-kpi__title">Total visits</span>
                <span className="sn-stat-row__value">{formatNumber(data?.performance?.totalVisits)}</span>
              </div>
              <div>
                <span className="sn-kpi__title">Caregivers</span>
                <span className="sn-stat-row__value">{formatNumber(data?.performance?.caregiversCount)}</span>
              </div>
            </div>
            <div className="sn-progress mt-3">
              <div
                className="sn-progress__value"
                style={{ width: `${Math.min(Math.max(data?.performance?.overallComplianceRate ?? 0, 0), 100)}%` }}
              />
            </div>
          </div>
        </section>

        <section className="sn-card" aria-labelledby="dash-compliance">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-compliance">Compliance metrics</h2>
          </div>
          <div className="sn-card__body">
            {(data?.compliance || []).length === 0 ? (
              <p className="sn-empty">No compliance data yet.</p>
            ) : (
              data.compliance.map(metric => (
                <div key={metric.categoryName} className="mb-3">
                  <div className="d-flex justify-content-between">
                    <span className="sn-kpi__title">{metric.categoryName}</span>
                    <span className="sn-num fw-semibold">{metric.percentage}%</span>
                  </div>
                  <div className="sn-progress">
                    <div
                      className={`sn-progress__value${metric.percentage < 50 ? ' sn-progress__value--low' : metric.percentage < 80 ? ' sn-progress__value--mid' : ''}`}
                      style={{ width: `${Math.min(Math.max(metric.percentage, 0), 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <div className="sn-grid sn-grid--2">
        <section className="sn-card" aria-labelledby="dash-caregivers">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-caregivers">Active caregivers</h2>
          </div>
          <div className="sn-card__body">
            {(data?.caregivers || []).length === 0 ? (
              <p className="sn-empty">No active caregivers.</p>
            ) : (
              <ul className="sn-people">
                {data.caregivers.map(caregiver => (
                  <li key={caregiver.caregiverId}>
                    <span className="sn-avatar">{caregiver.initials}</span>
                    <span className="sn-people__text">
                      <strong>{caregiver.name}</strong>
                      <small>{formatNumber(caregiver.todayVisitCount)} visits today</small>
                    </span>
                    <span className={`sn-pill${caregiver.status === 'active' ? ' sn-pill--ok' : ' sn-pill--muted'}`}>
                      {caregiver.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="sn-card" aria-labelledby="dash-links">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-links">Quick links</h2>
          </div>
          <div className="sn-card__body">
            <div className="sn-quick-links">
              {(data?.quickLinks || []).map((link, index) => (
                <button key={index} type="button" className="sn-quick-links__item" onClick={() => openRoute(link.route)}>
                  <FeatherIcon name={link.icon} />
                  <span>{link.title}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="sn-grid sn-grid--2">
        <section className="sn-card" aria-labelledby="dash-live">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-live">Live visits</h2>
          </div>
          <DataTable
            rows={liveVisits}
            emptyText="No visits in progress."
            columns={[
              { accessor: 'patient', label: 'Patient', sort: true },
              { accessor: 'caregiver', label: 'Caregiver', sort: true },
              { accessor: 'status', label: 'Status' }
            ]}
          />
        </section>

        <section className="sn-card" aria-labelledby="dash-late">
          <div className="sn-card__head">
            <h2 className="sn-card__title" id="dash-late">Late check-ins</h2>
          </div>
          <DataTable
            rows={lateCheckIns}
            emptyText="No late check-ins."
            columns={[
              { accessor: 'caregiver', label: 'Caregiver', sort: true },
              { accessor: 'patient', label: 'Patient', sort: true },
              { accessor: 'minutesLate', label: 'Late' }
            ]}
          />
        </section>
      </div>

      <section className="sn-card" aria-labelledby="dash-activity">
        <div className="sn-card__head">
          <h2 className="sn-card__title" id="dash-activity">Recent activity</h2>
        </div>
        <DataTable
          rows={recentActivity}
          emptyText="No recent activity."
          rowsPerPage={10}
          columns={[
            { accessor: 'activityTime', label: 'Date & time', sort: true },
            { accessor: 'activity', label: 'Activity' },
            { accessor: 'module', label: 'Module' },
            { accessor: 'performedBy', label: 'Performed by' }
          ]}
        />
      </section>
    </div>
  )
}
