import { useMemo } from 'react'
import { Button, Spinner } from 'react-bootstrap'
import { Power, RotateCcw, Trash2 } from 'react-feather'

import HkDataTable from '../../../components/@hk-data-table'
import HkBadge from '../../../components/@hk-badge/@hk-badge'
import HkTooltip from '../../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../../components/sn/PrimaryCell'

import { LIST_COLUMNS } from '../constants'
import { formatEmployees } from '../practiceHelpers'

const STATUS_TONE = {
  Active: 'success',
  Inactive: 'secondary',
  Setup: 'warning'
}

const ROWS_PER_PAGE = 8

const SORTABLE = new Set(['id', 'name', 'status'])

const dash = value => (value === '' || value === null || value === undefined ? '—' : value)

function StatusBadge({ label }) {
  if (!label) return <span className="text-low-em">—</span>
  return (
    <HkBadge className="prc-status" bg={STATUS_TONE[label] || 'light'} soft={Boolean(STATUS_TONE[label])} text={STATUS_TONE[label] ? undefined : 'dark'}>
      {label}
    </HkBadge>
  )
}

export default function PracticeTable({
  rows = [],
  currentPracticeId = null,
  loading = false,
  retiringId = null,
  statusId = null,
  deletingId = null,
  openingId = null,
  hasFiltered = false,
  onEdit,
  onRetire,
  onToggleStatus,
  onDelete
}) {

  const rowData = useMemo(
    () =>
      rows.map(row => ({
        id: row.id,
        name: (
          <PrimaryCell onClick={() => onEdit?.(row)} title="Open this record" busy={openingId === row.id}>
            <span>{row.name || <span className="text-low-em">—</span>}</span>
          </PrimaryCell>
        ),
        nameSort: row.name || '',
        industry: row.industry,
        status: row.status,
        businessStatus: row.businessStatus,
        employees: row.employees,
        address: row.address,
        state: row.state,

        actions: row.id
      })),
    [rows, onEdit, openingId]
  )

  const rowById = useMemo(() => {
    const map = new Map()
    for (const row of rows) map.set(row.id, row)
    return map
  }, [rows])

  const columns = useMemo(() => {
    const formatters = {
      id: id => (
        <span className="d-inline-flex align-items-center gap-2">
          <span className="sn-num">{id}</span>
          {id === currentPracticeId ? (
            <HkBadge bg="primary" soft size="sm">
              Current
            </HkBadge>
          ) : null}
        </span>
      ),
      industry: value => dash(value),
      status: label => <StatusBadge label={label} />,
      /* The RAW business status the API stores — deliberately not the derived pill
         in the `status` column beside it. "Pending" here and "Setup" there are two
         different statements: the server's flag, and what it means for this row. */
      businessStatus: value => (value ? <span className="text-low-em">{value}</span> : <span className="text-low-em">—</span>),
      employees: value => <span className="sn-num">{formatEmployees(value)}</span>,
      address: value => dash(value),
      state: value => (value ? <span className="sn-num">{value}</span> : <span className="text-low-em">—</span>)
    }

    const dataColumns = LIST_COLUMNS.map(column => {
      const isPrimary = column.key === 'name'
      /* Every column is left-aligned (no right-aligned numbers) so the grid reads as one block. */
      const classes = [isPrimary ? 'sn-col--primary sn-col--primary--link' : '', `prc-col prc-col--${column.key}`]
        .filter(Boolean)
        .join(' ')

      return {
        accessor: column.key,
        title: column.label,
        sort: SORTABLE.has(column.key),
        sortValue: isPrimary ? (value, row) => row.nameSort : undefined,
        className: classes || undefined,
        tdClasses: classes || undefined,
        cellFormatter: isPrimary ? value => value : formatters[column.key]
      }
    })

    return [
      ...dataColumns,
      {
        accessor: 'actions',
        title: 'Actions',
        className: 'prc-col prc-col--actions',
        tdClasses: 'prc-col prc-col--actions',
        cellFormatter: id => {
          const row = rowById.get(id)
          if (!row) return null

          const statusBusy = statusId === row.id || retiringId === row.id
          const deleteBusy = deletingId === row.id
          const anyBusy = statusBusy || deleteBusy
          const blocked = row.isCurrent
          const toggleTitle = row.isCurrent
            ? 'This is the practice you are working in. Switch away from it first.'
            : row.inactive
              ? 'Activate — users will be able to switch into it again'
              : 'Mark inactive — the record is kept and can be reactivated'
          const deleteTitle = row.isCurrent
            ? 'This is the practice you are working in. Switch away from it first.'
            : 'Delete this practice'

          return (
            <div className="d-inline-flex align-items-center gap-1">
              {/* A disabled button fires no mouse events in some browsers, so the
                  tooltips are anchored on wrappers instead of the buttons. */}
              <HkTooltip id={`prc-status-${row.id}`} placement="top" title={toggleTitle}>
                <span className="d-inline-flex">
                  <Button
                    variant="flush-dark"
                    className={`btn-icon btn-rounded flush-soft-hover prc-status-button${row.inactive ? ' prc-status-button--activate' : ''}`}
                    onClick={() => (onToggleStatus ? onToggleStatus(row) : onRetire?.(row))}
                    disabled={anyBusy || blocked}
                    aria-label={row.inactive ? `Activate ${row.label || row.name}` : `Mark ${row.label || row.name} inactive`}
                  >
                    <span className="icon">
                      <span className="feather-icon">
                        {statusBusy ? <Spinner animation="border" size="sm" /> : row.inactive ? <RotateCcw size={15} /> : <Power size={15} />}
                      </span>
                    </span>
                  </Button>
                </span>
              </HkTooltip>

              <HkTooltip id={`prc-delete-${row.id}`} placement="top" title={deleteTitle}>
                <span className="d-inline-flex">
                  <Button
                    variant="flush-dark"
                    className="btn-icon btn-rounded flush-soft-hover del-button"
                    onClick={() => onDelete?.(row)}
                    disabled={anyBusy || blocked || !onDelete}
                    aria-label={`Delete ${row.label || row.name}`}
                  >
                    <span className="icon">
                      <span className="feather-icon">
                        {deleteBusy ? <Spinner animation="border" size="sm" /> : <Trash2 size={15} />}
                      </span>
                    </span>
                  </Button>
                </span>
              </HkTooltip>
            </div>
          )
        }
      }
    ]
  }, [currentPracticeId, deletingId, onDelete, onEdit, onRetire, onToggleStatus, retiringId, statusId, rowById])


  if (!rowData.length) {
    return (
      <p className="sn-empty">
        {hasFiltered
          ? 'No practice matches these criteria. Clear them to see the full list.'
          : 'No practices yet. Create the first one.'}
      </p>
    )
  }

  return (
    <HkDataTable
      column={columns}
      rowData={rowData}
      rowsPerPage={ROWS_PER_PAGE}
      paginatorSize="sm"
      hover
      responsive
      classes="align-middle practice-register"
    />
  )
}
