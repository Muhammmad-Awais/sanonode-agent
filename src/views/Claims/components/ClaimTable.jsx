import { useEffect, useMemo, useState } from 'react'
import { Button, Form } from 'react-bootstrap'
import { Edit2, Trash2 } from 'react-feather'

import HkDataTable from '../../../components/@hk-data-table'
import { Select } from '../../../components/sn'
import HkBadge from '../../../components/@hk-badge/@hk-badge'
import HkTooltip from '../../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../../components/sn/PrimaryCell'
import { PAGE_SIZE_OPTIONS } from '../constants'
import { ageBucket, formatDate, formatMoney } from '../claimsHelpers'

const ROWS_PER_PAGE = 10


const STATUS_BG = {
  Pending: 'warning',
  Submitted: 'info',
  Accepted: 'success',
  Rejected: 'danger',
  Denied: 'danger',
  'Partially Paid': 'secondary',
  Paid: 'success'
}

const dash = value => (value === '' || value === null || value === undefined ? '—' : value)

function pageItems(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)

  const values = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach(value => values.add(value))
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach(value => values.add(value))

  const sorted = [...values].filter(value => value >= 1 && value <= total).sort((a, b) => a - b)
  const result = []
  sorted.forEach((value, index) => {
    if (index && value - sorted[index - 1] > 1) result.push('…')
    result.push(value)
  })
  return result
}

/** Claims-local pagination and sorting; the shared HkDataTable stays untouched. */
/** Register column key → API `sortBy` value. */
const SORT_BY = { id: 'id', patientName: 'patientName', providerName: 'providerName', dateofservice: 'dateofservice', totalCharges: 'totalCharges', amountPaid: 'amountPaid', balance: 'balance', ageDays: 'age', claimStatus: 'status' }

/**
 * Server-paged register. `page` = `{ totalRecords, pageNumber, pageSize, totalPages }`
 * from SearchClaims; `onPageChange / onPageSizeChange / onSortChange` push the
 * next request. Without `page` it falls back to paging the given rows locally.
 * `scrubById` — `{ [claimId]: { errors, warnings, at } }` filled by the dialog's scrubber.
 */
export default function ClaimTable({ rows = [], page: serverPage = null, loading, hasSearched, selectedIds = [], onSelectionChange, onOpen, onDelete, onPageChange, onPageSizeChange, onSortChange, sort: serverSort, scrubById = {}, providers = [] }) {
  /* renderingProviderName is null on the API today → resolve from the providers list by id. */
  const providerName = row => row.providerName || providers.find(option => String(option.value) === String(row.providerId ?? ''))?.label || ''
  const server = Boolean(serverPage)
  const [localPage, setLocalPage] = useState(1)
  const [localSize, setLocalSize] = useState(ROWS_PER_PAGE)
  const [localSort, setLocalSort] = useState({ key: '', desc: false })
  const page = server ? serverPage.pageNumber : localPage
  const pageSize = server ? serverPage.pageSize : localSize
  const sort = server ? (serverSort || { key: '', desc: false }) : localSort
  const setPage = next => {
    const value = typeof next === 'function' ? next(page) : next
    if (server) onPageChange?.(value)
    else setLocalPage(value)
  }
  const setPageSize = size => (server ? onPageSizeChange?.(size) : setLocalSize(size))

  const rowById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows])
  const selected = useMemo(() => new Set(selectedIds), [selectedIds])
  const allSelected = rows.length > 0 && rows.every(row => selected.has(row.id))
  const someSelected = !allSelected && rows.some(row => selected.has(row.id))

  useEffect(() => {
    if (!server) setLocalPage(1)
  }, [rows, server])

  const sortedRows = useMemo(() => {
    if (server || !sort.key) return rows

    const compare = (left, right) => {
      const a = left?.[sort.key]
      const b = right?.[sort.key]
      if (sort.key === 'id' || sort.key === 'totalCharges' || sort.key === 'amountPaid' || sort.key === 'balance' || sort.key === 'ageDays') {
        return (Number(a) || 0) - (Number(b) || 0)
      }
      return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    }

    return [...rows].sort((left, right) => {
      const result = compare(left, right)
      return sort.desc ? -result : result
    })
  }, [rows, sort, server])

  const totalRecords = server ? serverPage.totalRecords : sortedRows.length
  const pageCount = server ? Math.max(1, serverPage.totalPages) : Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  useEffect(() => {
    if (!server && page !== currentPage) setLocalPage(currentPage)
  }, [page, currentPage, server])

  const pageRows = useMemo(
    () => (server ? rows : sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)),
    [server, rows, sortedRows, currentPage, pageSize]
  )

  const toggleOne = (id, checked) => {
    const next = new Set(selected)
    if (checked) next.add(id)
    else next.delete(id)
    onSelectionChange?.([...next])
  }

  const toggleAll = checked => onSelectionChange?.(checked ? rows.map(row => row.id) : [])

  const changeSort = key => {
    const next = sort.key === key ? { key, desc: !sort.desc } : { key, desc: false }
    if (server) onSortChange?.({ ...next, sortBy: SORT_BY[key] || key, sortDir: next.desc ? 'desc' : 'asc' })
    else {
      setLocalSort(next)
      setLocalPage(1)
    }
  }

  const sortTitle = (label, key) => (
    <button
      type="button"
      className="clm-table-sort"
      onClick={() => changeSort(key)}
      aria-label={`Sort by ${label}`}
    >
      <span>{label}</span>
      <span className="clm-table-sort__indicator" aria-hidden="true">
        {sort.key === key ? (sort.desc ? '↓' : '↑') : '↕'}
      </span>
    </button>
  )

  const rowData = useMemo(
    () => pageRows.map(row => ({
      select: row.id,
      id: (
        <PrimaryCell onClick={() => onOpen?.(row)} title="Open this claim">
          <span className="fw-semibold text-high-em">{row.id}</span>
        </PrimaryCell>
      ),
      patientName: row.patientName,
      providerName: providerName(row),
      dateofservice: row.dateofservice,
      insurance: row.insurance,
      totalCharges: row.totalCharges,
      amountPaid: row.amountPaid,
      balance: row.balance,
      scrub: row.id,
      ageDays: row.ageDays,
      claimStatus: row.id,
      assignedToName: row.assignedToName,
      actions: row.id
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageRows, onOpen, providers]
  )

  const columns = useMemo(
    () => [
      {
        accessor: 'select',
        title: (
          <Form.Check
            type="checkbox"
            className="fs-6 mb-0"
            aria-label="Select every claim"
            checked={allSelected}
            ref={element => {
              if (element) element.indeterminate = someSelected
            }}
            onChange={event => toggleAll(event.target.checked)}
          />
        ),
        className: 'clm-col--select',
        tdClasses: 'clm-col--select',
        cellFormatter: id => (
          <Form.Check
            type="checkbox"
            className="fs-6 mb-0"
            aria-label={`Select claim ${id}`}
            checked={selected.has(id)}
            onChange={event => toggleOne(id, event.target.checked)}
          />
        )
      },
      {
        accessor: 'id',
        title: sortTitle('Claim Number', 'id'),
        className: 'sn-col--primary sn-col--primary--link',
        tdClasses: 'sn-col--primary sn-col--primary--link sn-num',
        cellFormatter: value => value
      },
      { accessor: 'patientName', title: sortTitle('Patient', 'patientName'), cellFormatter: dash },
      { accessor: 'providerName', title: sortTitle('Provider', 'providerName'), cellFormatter: dash },
      { accessor: 'dateofservice', title: sortTitle('DOS', 'dateofservice'), cellFormatter: formatDate },
      { accessor: 'insurance', title: 'Payer', cellFormatter: dash },
      {
        accessor: 'totalCharges',
        title: sortTitle('Charges', 'totalCharges'),
        tdClasses: 'sn-num',
        cellFormatter: value => (value === '' || value == null ? '—' : formatMoney(value))
      },
      {
        accessor: 'amountPaid',
        title: sortTitle('Paid', 'amountPaid'),
        tdClasses: 'sn-num',
        cellFormatter: value => (value === '' || value == null ? '—' : formatMoney(value))
      },
      {
        accessor: 'balance',
        title: sortTitle('Balance', 'balance'),
        tdClasses: 'sn-num',
        cellFormatter: value => (value === '' || value == null ? '—' : <span className={Number(value) > 0 ? 'fw-semibold' : ''}>{formatMoney(value)}</span>)
      },
      {
        accessor: 'scrub',
        title: 'Scrub',
        cellFormatter: id => {
          const row = rowById.get(id)
          /* prefer the API's counts; fall back to the dialog's last run */
          const result = row && (row.scrubStatus || row.scrubErrorCount || row.scrubWarningCount)
            ? { errors: row.scrubErrorCount, warnings: row.scrubWarningCount, at: row.statusDate }
            : scrubById[id]
          if (!result) return <span className="clv2"><span className="scrub"><i style={{ background: '#b9b3a7' }}>·</i>—</span></span>
          const tone = result.errors ? 'err' : result.warnings ? 'warn' : 'ok'
          const label = result.errors ? `${result.errors} err` : result.warnings ? `${result.warnings} warn` : 'Clean'
          return <span className="clv2"><span className={`scrub ${tone}`} title={`Scrubbed ${formatDate(result.at)}`}><i>{tone === 'ok' ? '✓' : '!'}</i>{label}</span></span>
        }
      },
      {
        accessor: 'claimStatus',
        title: sortTitle('Status', 'claimStatus'),
        cellFormatter: id => {
          const row = rowById.get(id)
          const label = row?.claimStatus || '—'
          return (
            <span className="d-inline-flex align-items-center gap-1">
              <HkBadge bg={STATUS_BG[label] || 'warning'} soft>{label}</HkBadge>
              {row?.isLocked ? <span title="Locked" aria-label="Locked">🔒</span> : null}
              {row?.onHold ? <HkBadge bg="secondary" soft>Hold</HkBadge> : null}
            </span>
          )
        }
      },
      {
        accessor: 'ageDays',
        title: sortTitle('Age', 'ageDays'),
        tdClasses: 'sn-num',
        cellFormatter: days => (days == null ? '—' : <span className="clv2"><span className={`age ${ageBucket(days)}`}>{days}d</span></span>)
      },
      { accessor: 'assignedToName', title: 'Assigned', cellFormatter: dash },
      {
        accessor: 'actions',
        title: 'Actions',
        className: 'text-end',
        tdClasses: 'text-end',
        cellFormatter: id => {
          const row = rowById.get(id)
          if (!row) return null
          return (
            <div className="d-inline-flex align-items-center gap-1">
              <HkTooltip id={`clm-edit-${row.id}`} placement="top" title="Edit">
                <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" onClick={() => onOpen?.(row)} aria-label={`Edit claim ${row.id}`}>
                  <span className="icon">
                    <span className="feather-icon"><Edit2 size={15} /></span>
                  </span>
                </Button>
              </HkTooltip>
              <HkTooltip id={`clm-del-${row.id}`} placement="top" title="Delete permanently">
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover"
                  onClick={() => onDelete?.(row)}
                  aria-label={`Delete claim ${row.id} permanently`}
                >
                  <span className="icon">
                    <span className="feather-icon"><Trash2 size={15} /></span>
                  </span>
                </Button>
              </HkTooltip>
            </div>
          )
        }
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowById, selected, allSelected, someSelected, onOpen, onDelete, pageRows, sort, scrubById, providers]
  )

  if (loading && !rows.length) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading claims…</span>
        {[0, 1, 2, 3, 4].map(index => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    )
  }

  if (!rowData.length && !rows.length) {
    return <p className="sn-empty">{hasSearched ? 'No claims matched. Try adjusting the search criteria.' : 'Search for a claim, or add a new one.'}</p>
  }

  const from = totalRecords ? (currentPage - 1) * pageSize + 1 : 0
  const to = totalRecords ? Math.min(from + pageRows.length - 1, totalRecords) : 0

  return (
    <>
      <HkDataTable
        column={columns}
        rowData={rowData}
        hover
        responsive
        classes="align-middle claims-register"
      />
      <nav className="clm-pagination" aria-label="Claims table pagination">
        <p className="clm-pagination__summary" aria-live="polite">
          Showing <strong>{from}–{to}</strong> of <strong>{totalRecords}</strong> claims{server && pageCount > 1 ? <> · page <strong>{currentPage}</strong> of <strong>{pageCount}</strong></> : null}
        </p>

        <div className="clm-pagination__controls">
          <label className="clm-pagination__rows">
            <span>Rows per page</span>
            <Select
              id="clm-page-size"
              name="pageSize"
              className="clm-pagination__select"
              size="md"
              options={PAGE_SIZE_OPTIONS}
              value={String(pageSize)}
              isClearable={false}
              isSearchable={false}
              aria-label="Rows per page"
              onChange={value => setPageSize(Number(value))}
            />
          </label>

          <div className="clm-pagination__pages" role="group" aria-label="Page navigation">
            <button type="button" className="clm-pagination__button clm-pagination__button--nav" onClick={() => setPage(current => Math.max(1, current - 1))} disabled={currentPage <= 1 || loading} aria-label="Previous page">
              <span aria-hidden="true">‹</span> Prev
            </button>
            {pageItems(currentPage, pageCount).map((item, index) => item === '…' ? (
              <span key={`gap-${index}`} className="clm-pagination__ellipsis" aria-hidden="true">…</span>
            ) : (
              <button key={item} type="button" className={`clm-pagination__button${item === currentPage ? ' is-current' : ''}`} onClick={() => setPage(item)} aria-current={item === currentPage ? 'page' : undefined} aria-label={`Page ${item}`}>
                {item}
              </button>
            ))}
            <button type="button" className="clm-pagination__button clm-pagination__button--nav" onClick={() => setPage(current => Math.min(pageCount, current + 1))} disabled={currentPage >= pageCount || loading} aria-label="Next page">
              Next <span aria-hidden="true">›</span>
            </button>
          </div>
        </div>
      </nav>
    </>
  )
}
