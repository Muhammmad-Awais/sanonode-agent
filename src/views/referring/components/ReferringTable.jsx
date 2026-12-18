import { useMemo } from 'react'
import { Button } from 'react-bootstrap'
import { Edit2, Trash2, UserCheck, UserX } from 'react-feather'

import { PrimaryCell } from '/src/components/sn'
import HkDataTable from '/src/components/@hk-data-table'
import HkBadge from '/src/components/@hk-badge/@hk-badge'
import HkTooltip from '/src/components/@hk-tooltip/HkTooltip'

/* Display helpers: the same three functions index.jsx keeps for its toasts and
   sorting. Copied (not imported) so this file stays self-contained — the output
   is identical, which is why the columns below render exactly as before. */
const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '')

const fullName = (row) =>
  `${row?.firstName || ''} ${row?.lastName || ''}`.trim() || '—'

const formatPhone = (v) => {
  const d = onlyDigits(v)
  if (d.length !== 10) return v || '—'
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

/* ══ Referring results table ═════════════════════════════════════════════════
   The shared HkDataTable — no hand-rolled <table> and no local sorting: the page
   sorts the rows before they arrive and the server owns paging, so HkDataTable is
   told rowsPerPage = rows.length. Moved here verbatim from index.jsx, so the
   anatomy is the one already on screen: PrimaryCell for the ID, HkBadge for
   Status, HkTooltip + icon buttons for Edit / Mark inactive / Delete.
   ══════════════════════════════════════════════════════════════════════════ */
export default function ReferringTable({ rows, loading, hasSearched, onOpen, onToggleStatus, onDeleteProvider, statusBusy, deleteBusy, practiceName }) {
  const rowById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows])
  const rowData = useMemo(() => rows.map(row => ({
    id: (
      <PrimaryCell onClick={() => onOpen(row)} title="Open this provider">
        <span className="fw-semibold text-high-em">{row.id}</span>
      </PrimaryCell>
    ),
    idSort: row.id,
    provider: fullName(row), nPI: row.nPI, phoneNumber: row.phoneNumber,
    practice: practiceName(row.practiceId), license: row.typeOfLicense,
    status: row.inactive ? 'Inactive' : 'Active', actions: row.id,
  })), [rows, onOpen, practiceName])
  const columns = useMemo(() => [
    { accessor: 'id', title: 'ID', sort: true,
      sortValue: (value, row) => row.idSort,
      className: 'sn-col--primary sn-col--primary--link',
      tdClasses: 'sn-col--primary sn-col--primary--link sn-num', cellFormatter: value => value },
    { accessor: 'provider', title: 'Full Name', sort: true, cellFormatter: value => (
      <span className="prov-provider-name" title={value || ''}>{value || '—'}</span>
    ) },
    { accessor: 'nPI', title: 'NPI', sort: true, tdClasses: 'sn-num', cellFormatter: value => value || '—' },
    { accessor: 'phoneNumber', title: 'Phone', tdClasses: 'sn-num', cellFormatter: formatPhone },
    { accessor: 'practice', title: 'Practice', sort: true, cellFormatter: value => value || '—' },
    { accessor: 'license', title: 'License', cellFormatter: value => value || '—' },
    { accessor: 'status', title: 'Status', sort: true, tdClasses: 'prov-status-cell',
      cellFormatter: value => <HkBadge bg={value === 'Active' ? 'success' : 'secondary'} soft>{value}</HkBadge> },
    { accessor: 'actions', title: 'Actions', className: 'text-end', tdClasses: 'text-end', cellFormatter: id => {
      const row = rowById.get(id)
      if (!row) return null
      const statusAction = row.inactive ? 'Reactivate' : 'Mark inactive'
      return (
        <div className="d-inline-flex align-items-center gap-1">
          <HkTooltip id={`prov-edit-${row.id}`} placement="top" title="Edit">
            <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" onClick={() => onOpen(row)} aria-label={`Edit ${fullName(row)}`}>
              <span className="icon"><span className="feather-icon"><Edit2 size={15} /></span></span>
            </Button>
          </HkTooltip>
          <HkTooltip id={`prov-status-${row.id}`} placement="top" title={statusAction}>
            <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" disabled={statusBusy} onClick={() => onToggleStatus(row)} aria-label={`${statusAction} ${fullName(row)}`}>
              <span className="icon"><span className="feather-icon">{row.inactive ? <UserCheck size={15} /> : <UserX size={15} />}</span></span>
            </Button>
          </HkTooltip>
          <HkTooltip id={`prov-delete-${row.id}`} placement="top" title="Delete provider">
            <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover prov-delete-action" disabled={deleteBusy} onClick={() => onDeleteProvider(row)} aria-label={`Delete provider ${fullName(row)}`}>
              <span className="icon"><span className="feather-icon"><Trash2 size={15} /></span></span>
            </Button>
          </HkTooltip>
        </div>
      )
    } },
  ], [rowById, onOpen, onToggleStatus, onDeleteProvider, statusBusy, deleteBusy])
  if (loading) return (
    <div className="sn-skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">Loading providers…</span>
      {[0, 1, 2, 3, 4].map(i => <span key={i} className="sn-skeleton__row" aria-hidden="true" />)}
    </div>
  )
  if (!rows.length) return <p className="sn-empty">{hasSearched ? 'No providers matched. Widen the criteria or clear a filter.' : 'Search for a provider, or add a new one.'}</p>
  return (
    <div className="prov-results__wide--server-paged">
      <HkDataTable column={columns} rowData={rowData} rowsPerPage={Math.max(rows.length, 1)} paginatorSize="sm" hover responsive classes="align-middle providers-register" />
    </div>
  )
}
