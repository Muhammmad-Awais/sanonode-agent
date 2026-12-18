import { useState, useEffect, useMemo } from 'react'
import { Button, Form } from 'react-bootstrap'
import { Download } from 'react-feather'

// ── UI Components (Bilkul Facilities wale) ──
import { PageHeader, Icon, Field, FiltersBar } from '/src/components/sn'
import HkDataTable from '../../../components/@hk-data-table'
import HkBadge from '../../../components/@hk-badge/@hk-badge'
import PrimaryCell from '../../../components/sn/PrimaryCell'

// ── CSS ──
import '../Reports.css'

export default function ClinicalNotes() {
  useEffect(() => {
    document.title = 'Clinical Notes Report - SanoNode Healthcare';
  }, [])

   // ── Filters State ──
  const [draft, setDraft] = useState({ dateRange: '', practice: '', provider: '', patient: '', status: '', form: '' })
  const [filters, setFilters] = useState(draft)

  // ── Dummy Data (Zero Stats & 5 Rows as requested) ──
  const summaryStats = {
    total: 0,
    completed: 0,
    draft: 0,
    needsReview: 0,
  }

  const reportRows = [
    { id: 1, patient: 'A. Patient', provider: 'Dr. Smith', noteType: 'Progress', serviceDate: 'Oct 18', created: 'Oct 18', status: 'Completed' },
    { id: 2, patient: 'B. Patient', provider: 'N. Jones', noteType: 'Visit', serviceDate: 'Oct 18', created: 'Oct 18', status: 'Draft' },
    { id: 3, patient: 'C. Patient', provider: 'Dr. Lee', noteType: 'Progress', serviceDate: 'Oct 19', created: 'Oct 20', status: 'Review' },
    { id: 4, patient: 'D. Patient', provider: 'N. Jones', noteType: 'Follow-up', serviceDate: 'Oct 20', created: 'Oct 20', status: 'Completed' },
    { id: 5, patient: 'E. Patient', provider: 'Dr. Smith', noteType: 'Visit', serviceDate: 'Oct 21', created: 'Oct 21', status: 'Completed' },
  ]

  // ── Table Columns ──
  const rowById = useMemo(() => new Map(reportRows.map(row => [row.id, row])), [])

  const rowData = useMemo(() => reportRows.map(row => ({
    patient: row.patient,
    provider: row.provider,
    noteType: row.noteType,
    serviceDate: row.serviceDate,
    created: row.created,
    status: row.status,
    id: row.id
  })), [])

  const columns = useMemo(() => [
    {
      accessor: 'patient',
      title: 'Patient',
      sort: true,
      cellFormatter: (id) => {
        const row = rowById.get(id)
        return (
          <PrimaryCell onClick={() => {}} title="Open note">
            <span className="fw-semibold text-high-em">{row?.patient || '—'}</span>
          </PrimaryCell>
        )
      }
    },
    { accessor: 'provider', title: 'Provider', sort: true },
    { accessor: 'noteType', title: 'Note Type', sort: true },
    { accessor: 'serviceDate', title: 'Service Date', sort: true },
    { accessor: 'created', title: 'Created', sort: true },
    {
      accessor: 'status',
      title: 'Status',
      sort: true,
      cellFormatter: (val) => {
        const colorMap = {
          'Completed': 'success',
          'Draft': 'secondary',
          'Review': 'warning',
        }
        return <HkBadge bg={colorMap[val] || 'muted'} soft>{val}</HkBadge>
      }
    },
  ], [rowById])

  return (
    <div className="sn-page sn-prov">
      {/* HEADER */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <div>
          <h1 className="fs-3 fw-bold mb-1" style={{ color: 'var(--brand-primary-text, #004d40)' }}>
            Clinical Notes Report
          </h1>
          <p className="text-secondary mb-0">
            Review notes created for patients and their current status.
          </p>
        </div>
      </div>

            {/* FILTERS */}
      <section className="sn-card mb-4">
        <div className="sn-card__body pt-4 px-4 pb-4">
          <div className="row g-3 w-100 m-0">
                   {/* ROW 1 - 3 Boxes */}
            <div className="col-md-4">
              <Field idPrefix="cn-filter-" name="dateRange" label="Date range" type="date" value={draft.dateRange} onChange={(v) => setDraft({ ...draft, dateRange: v })} />
            </div>
            <div className="col-md-4">
              {/* FIX: Practice ko wapis dropdown bana diya */}
              <Field idPrefix="cn-filter-" name="practice" label="Practice" type="select" options={[{value:'1', label:'Practice #1'}]} placeholder="All Practices" value={draft.practice} onChange={(v) => setDraft({ ...draft, practice: v })} />
            </div>
            <div className="col-md-4">
              <Field idPrefix="cn-filter-" name="provider" label="Provider" type="select" options={[{value:'1', label:'Dr. Smith'}]} placeholder="All Providers" value={draft.provider} onChange={(v) => setDraft({ ...draft, provider: v })} />
            </div>

            {/* ROW 2 - 3 Boxes */}
            <div className="col-md-4">
              {/* FIX 2: Form ko sab se pehle (left) le aaye hain */}
              <Field idPrefix="cn-filter-" name="form" label="Form" type="select" options={[{value:'1', label:'Form 1'}, {value:'2', label:'Form 2'}]} placeholder="All Forms" value={draft.form} onChange={(v) => setDraft({ ...draft, form: v })} />
            </div>
            <div className="col-md-4">
              <Field idPrefix="cn-filter-" name="status" label="Note status" type="select" options={[{value:'all', label:'All Status'}, {value:'completed', label:'Completed'}, {value:'draft', label:'Draft'}, {value:'review', label:'Review'}]} placeholder="All Statuses" value={draft.status} onChange={(v) => setDraft({ ...draft, status: v })} />
            </div>
            <div className="col-md-4">
              {/* FIX 3: Patient ko sab se aakhir (right) mein le aaye hain */}
              <Field idPrefix="cn-filter-" name="patient" label="Patient" type="text" placeholder="Search patient..." value={draft.patient} onChange={(v) => setDraft({ ...draft, patient: v })} />
            </div>

            {/* ROW 3 - Buttons (Only Clear & Search) */}
            <div className="col-12 d-flex justify-content-end align-items-center gap-2 mt-4">
              <button 
                type="button" 
                className="btn btn-outline-light d-flex align-items-center gap-2" 
                onClick={() => { setDraft({ dateRange: '', practice: '', provider: '', patient: '', status: '', form: '' }); setFilters({ dateRange: '', practice: '', provider: '', patient: '', status: '', form: '' }); }}
              >
                <Icon icon="x" size={15} /> Clear
              </button>
              <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={() => setFilters(draft)}>
                <Icon icon="search" size={15} /> Search
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* KPI CARDS */}
      <div className="row mb-4">
        {[
          { title: 'Total Notes', value: summaryStats.total, color: 'text-primary' },
          { title: 'Completed', value: summaryStats.completed, color: 'text-success' },
          { title: 'Draft', value: summaryStats.draft, color: 'text-secondary' },
          { title: 'Needs Review', value: summaryStats.needsReview, color: 'text-warning' },
        ].map((card, i) => (
          <div className="col-md-3" key={i}>
            <div className="sn-card p-3 h-100">
              <p className="text-muted mb-1" style={{ fontSize: '13px', fontWeight: 600 }}>{card.title}</p>
              <h2 className={`mb-0 fw-bold ${card.color}`} style={{ fontSize: '28px' }}>{card.value}</h2>
            </div>
          </div>
        ))}
      </div>

      {/* CONTENT: SUMMARY CHART & TABLE */}
      <div className="row">
        {/* Left: Summary Chart */}
        <div className="col-md-3 mb-4">
          <div className="sn-card p-4 h-100">
            <h5 className="fw-bold mb-4">Summary</h5>
            
            <div className="d-flex align-items-center justify-content-between">
              {/* Pure CSS Donut Chart */}
              <div className="cn-donut-chart">
                <div className="cn-donut-hole"></div>
              </div>
              
              {/* Legend */}
              <div className="d-flex flex-column gap-2">
                <div className="d-flex align-items-center gap-2">
                  <span className="cn-dot" style={{ background: '#047857' }}></span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>Complete</span>
                </div>
                <div className="d-flex align-items-center gap-2">
                  <span className="cn-dot" style={{ background: '#f59e0b' }}></span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>Pending</span>
                </div>
                <div className="d-flex align-items-center gap-2">
                  <span className="cn-dot" style={{ background: '#94a3b8' }}></span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>Other</span>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* Right: Table */}
        <div className="col-md-9 mb-4">
          <div className="sn-card h-100">
            <div className="sn-card__head">
              <h2 className="sn-card__title">Report Details</h2>
            </div>
            
            <HkDataTable column={columns} rowData={rowData} rowsPerPage={10} paginatorSize="sm" hover responsive classes="align-middle" />
            
            <div className="p-3 border-top text-muted" style={{ fontSize: '12px' }}>
              <span>Example data only • Export</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}