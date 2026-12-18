import { Fragment, useMemo, useState } from 'react'

import PrimaryCell from '../../../components/sn/PrimaryCell'
import Icon from '../../../components/sn/Icon'
import { formatDate, formatPhone, fullName } from '../patientsHelpers'
import PatientDetailRow from './PatientDetailRow'

/* Column sort internal id par nahi — jo number screen par dikhta hai
   (practicePatientNo) usi par. Missing → sab se neeche, dono directions mein. */
const practiceNoOf = row => {
  const value = Number(row?.practicePatientNo)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
const byPracticeNo = (a, b) => {
  const left = practiceNoOf(a)
  const right = practiceNoOf(b)
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  return left - right
}

const SORTS = {
  id: byPracticeNo,
  name: (a, b) => fullName(a).localeCompare(fullName(b)),
  status: (a, b) => Number(a.inActive) - Number(b.inActive)
}

const COLUMNS = [
  { key: 'select', label: 'Select', selector: true },
  { key: 'expand', label: 'Expand', expander: true },
  { key: 'id', label: 'Patient No', sortable: true, numeric: true },
  { key: 'name', label: 'Patient', sortable: true, primary: true },
  { key: 'dob', label: 'Date of birth' },
  { key: 'phone', label: 'Phone' },
  { key: 'provider', label: 'Provider' },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', align: 'end' }
]

export default function PatientTable({
  rows,
  providers,
  loading,
  onEdit,
  /* false → the name opens the record read-only (edit_patient missing). */
  canEdit = true,
  onToggleStatus,
  onDelete,
  hasSearched,
  isOpen,
  onToggleRowExpand,
  onToggleAll,
  detailOf,
  onRetryDetail,
  selectedKeys,
  onOpenSettings,
  selectedIds = [],
  onToggleSelect,
  onToggleSelectAll,
  /* Optional: parent se sort control (Results header ka Sort button). */
  sortState = null,
  onSortChange
}) {
  /* Default: practice number DESC — sab se naya patient (bara number) sab se
     pehle (1011, 1010, 1009 … 1001). Header par click se direction badalti hai. */
  /* Sort bahar se bhi control ho sakta hai (Results header ka Sort button).
     Andar ka state default hai — jab tak parent kuch na bheje. */
  const [internalSort, setInternalSort] = useState({ key: 'id', asc: false })
  const sort = sortState || internalSort
  const applySort = next => {
    if (!sortState) setInternalSort(next)
    onSortChange?.(next)
  }

  const providerName = useMemo(() => {
    const map = new Map((providers || []).map(provider => [provider.id, provider.name]))
    return id => map.get(id) || (id ? `Provider #${id}` : '—')
  }, [providers])

  const sorted = useMemo(() => {
    const compare = SORTS[sort.key] || SORTS.name
    const copy = [...(rows || [])]
    copy.sort((a, b) => compare(a, b) * (sort.asc ? 1 : -1))
    return copy
  }, [rows, sort])

  const open = id => (isOpen ? isOpen(id) : false)
  const allOpen = sorted.length > 0 && sorted.every(row => open(row.id))

  const toggleSort = key => {
    applySort(sort.key === key ? { key, asc: !sort.asc } : { key, asc: true })
  }

  const allSelected = sorted.length > 0 && sorted.every(row => selectedIds.includes(row.id))

  const headerCell = column => {
    if (column.selector) {
      return (
        <th key={column.key} scope="col" className="pat-col--select">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={() => onToggleSelectAll?.(sorted.map(r => r.id))}
            aria-label="Select all patients on page"
          />
        </th>
      )
    }
    if (column.expander) {
      return (
        <th
          key={column.key}
          scope="col"
          className={`pat-col--expand${allOpen ? ' pat-col--expand-all-open' : ''}`}
        >
          <button
            type="button"
            className={`pat-expand-all${allOpen ? ' pat-expand-all--open' : ''}`}
            onClick={() => onToggleAll?.(sorted.map(row => row.id))}
            aria-expanded={allOpen}
            aria-controls="pat-results-table"
            aria-label={allOpen ? 'Collapse every patient' : 'Expand every patient'}
            title={allOpen ? 'Collapse every patient' : 'Expand every patient'}
          >
            <Icon icon={allOpen ? 'ChevronsUp' : 'ChevronsDown'} size={15} />
          </button>
        </th>
      )
    }

    if (!column.sortable) {
      return (
        <th key={column.key} scope="col" className={column.align === 'end' ? 'text-end' : undefined}>
          <span className="d-flex">
            <span className="flex-grow-1">{column.label}</span>
          </span>
        </th>
      )
    }

    const active = sort.key === column.key

    return (
      <th
        key={column.key}
        scope="col"
        className={column.primary ? 'sn-col--primary' : undefined}
        aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}
      >
        <span className="d-flex">
          <span className="flex-grow-1">{column.label}</span>
          <button
            type="button"
            className={`sn-th__sort${active ? ' sn-th__sort--active' : ''}`}
            onClick={() => toggleSort(column.key)}
            aria-label={`Sort by ${column.label}`}
            title={`Sort by ${column.label}`}
          >
            <Icon icon={active ? (sort.asc ? 'chevronUp' : 'chevronDown') : 'chevronDown'} size={13} />
          </button>
        </span>
      </th>
    )
  }

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading patients…</span>
        {[0, 1, 2, 3, 4].map(index => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    )
  }

  if (!rows?.length) {
    return (
      <div className="sn-empty">
        <p className="sn-empty__title">{hasSearched ? 'No patients matched' : 'No patients to show'}</p>
        <p className="sn-empty__text">
          {hasSearched
            ? 'Widen the criteria — clear the date of birth or switch the status filter to “All patients”.'
            : 'Search for a patient, or register a new one.'}
        </p>
      </div>
    )
  }

  return (
    <div className="table-responsive">
      <table className="table align-middle" id="pat-results-table">
        <caption className="visually-hidden">
          Patient search results. {rows.length} {rows.length === 1 ? 'row' : 'rows'}.
        </caption>
        <thead>
          <tr>{COLUMNS.map(headerCell)}</tr>
        </thead>
        <tbody>
          {sorted.map(row => {
            const rowOpen = open(row.id)
            const panelId = `pat-detail-${row.id}`
            const detailState = detailOf ? detailOf(row.id) : null

            return (
              <Fragment key={row.id}>
                <tr className={`${row.inActive ? 'sn-row--inactive' : ''}${rowOpen ? ' pat-row--open' : ''}`.trim() || undefined}>
                  <td className="pat-col--select">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(row.id)}
                      onChange={() => onToggleSelect?.(row.id)}
                      aria-label={`Select ${fullName(row)}`}
                    />
                  </td>
                  <td className="pat-col--expand">
                    <button
                      type="button"
                      className={`pat-expand${rowOpen ? ' pat-expand--open' : ''}`}
                      onClick={() => onToggleRowExpand?.(row.id)}
                      aria-expanded={rowOpen}
                      aria-controls={panelId}
                      aria-label={`${rowOpen ? 'Hide' : 'Show'} details for ${fullName(row)}`}
                      title={`${rowOpen ? 'Hide' : 'Show'} details`}
                    >
                      <Icon icon="chevronDown" size={14} />
                    </button>
                  </td>
                  <td className="sn-num">{practiceNoOf(row) ?? '—'}</td>
                  <td className="sn-col--primary">
                    <PrimaryCell onClick={() => onEdit(row)} title={canEdit ? 'Open this patient' : 'View this patient (read-only)'}>
                      <span>{fullName(row)}</span>
                    </PrimaryCell>
                  </td>
                  <td>{formatDate(row.dateOfBirth)}</td>
                  <td className="sn-num">{row.patientPhoneNumber ? formatPhone(row.patientPhoneNumber) : '—'}</td>
                  <td>{providerName(row.providerId)}</td>
                  <td>
                    <span className={`sn-pill ${row.inActive ? 'sn-pill--muted' : 'sn-pill--ok'}`}>
                      <span className="sn-pill__dot" aria-hidden="true" />
                      {row.inActive ? 'Inactive' : 'Active'}
                    </span>
                  </td>
                  <td className="text-end">
                    <div className="d-inline-flex align-items-center gap-1">
                      {onToggleStatus ? (
                      <button
                        type="button"
                        className="btn btn-icon"
                        onClick={() => onToggleStatus(row)}
                        aria-label={`${row.inActive ? 'Reactivate' : 'Mark inactive'} ${fullName(row)}`}
                        title={row.inActive ? 'Reactivate' : 'Mark inactive'}
                      >
                        <Icon icon={row.inActive ? 'check' : 'x'} size={15} />
                      </button>
                      ) : null}
                      {onDelete ? (
                      <button
                        type="button"
                        className="btn btn-icon sn-icon-danger"
                        onClick={() => onDelete(row)}
                        aria-label={`Permanently delete ${fullName(row)} (Patient No ${practiceNoOf(row) ?? '—'})`}
                        title="Permanently delete patient"
                      >
                        <Icon icon="trash" size={15} />
                      </button>
                      ) : null}
                      {!onToggleStatus && !onDelete ? <span className="text-muted small">—</span> : null}
                    </div>
                  </td>
                </tr>

                {rowOpen ? (
                  <PatientDetailRow
                    patientId={row.id}
                    row={row}
                    detail={detailState?.data ?? null}
                    loading={Boolean(detailState?.loading)}
                    error={detailState?.error ?? null}
                    onRetry={() => onRetryDetail?.(row.id)}
                    selectedKeys={selectedKeys || []}
                    onOpenSettings={onOpenSettings}
                    colSpan={COLUMNS.length}
                  />
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
