import { useMemo } from 'react'
import { Button } from 'react-bootstrap'
import { Edit2, RotateCcw, Trash2 } from 'react-feather'

import HkDataTable from '../../../components/@hk-data-table'
import HkTooltip from '../../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../../components/sn/PrimaryCell'
import { formatMoney } from '../proceduresHelpers'

const dash = value => (value === '' || value === null || value === undefined ? '—' : value)
const modifiers = row => [row.modifier1, row.modifier2, row.modifier3, row.modifier4].filter(Boolean).join(' · ')

export default function ProcedureTable({ rows = [], loading, filtered, hasRows, onEdit, onToggleStatus }) {
  const rowById = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows])

  const rowData = useMemo(
    () =>
      rows.map(row => ({
        code: (
          <PrimaryCell onClick={() => onEdit?.(row)} title="Open this procedure">
            <span className="fw-semibold text-high-em proc-code">{row.code}</span>
          </PrimaryCell>
        ),
        codeSort: row.code,
        description: row.description,
        charges: row.charges,
        units: row.units,
        modifiers: modifiers(row),
        active: row.active,
        actions: row.id
      })),
    [rows, onEdit]
  )

  const columns = useMemo(
    () => [
      {
        accessor: 'code',
        title: 'Code',
        sort: true,
        sortValue: (value, row) => row.codeSort,
        className: 'sn-col--primary sn-col--primary--link',
        tdClasses: 'sn-col--primary sn-col--primary--link',
        cellFormatter: value => value
      },
      { accessor: 'description', title: 'Description', sort: true, tdClasses: 'proc-desc', cellFormatter: dash },
      { accessor: 'charges', title: 'Charges', sort: true, sortValue: value => Number(value || 0), tdClasses: 'sn-num', cellFormatter: formatMoney },
      { accessor: 'units', title: 'Units', sort: true, sortValue: value => Number(value || 0), tdClasses: 'sn-num', cellFormatter: dash },
      { accessor: 'modifiers', title: 'Modifiers', sort: true, tdClasses: 'proc-mods', cellFormatter: dash }, // Yahan sort: true add kiya hai
      {
  accessor: 'actions',
  title: 'Actions',
  sort: false,
  cellFormatter: id => {
          const row = rowById.get(id)
          if (!row) return null
          return (
            <div className="d-inline-flex align-items-center gap-1">
              <HkTooltip id={`proc-edit-${row.id}`} placement="top" title="Edit">
                <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" onClick={() => onEdit?.(row)} aria-label={`Edit procedure ${row.code}`}>
                  <span className="icon">
                    <span className="feather-icon">
                      <Edit2 size={15} />
                    </span>
                  </span>
                </Button>
              </HkTooltip>
              <HkTooltip id={`proc-status-${row.id}`} placement="top" title={row.active ? 'Deactivate' : 'Reactivate'}>
                <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" onClick={() => onToggleStatus?.(row)} aria-label={`${row.active ? 'Deactivate' : 'Reactivate'} procedure ${row.code}`}>
                  <span className="icon">
                    <span className="feather-icon">{row.active ? <Trash2 size={15} /> : <RotateCcw size={15} />}</span>
                  </span>
                </Button>
              </HkTooltip>
            </div>
          )
        }
      }
    ],
    [rowById, onEdit, onToggleStatus]
  )

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading procedures…</span>
        {[0, 1, 2, 3, 4].map(index => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    )
  }

  if (!rowData.length) {
    return <p className="sn-empty">{filtered || hasRows ? 'No procedures matched. Try a different code or description.' : 'No procedures yet. Add the first one.'}</p>
  }

  /* The API already paged this result, so the table must not page it again:
     handing it every row it received leaves exactly one page, and the footer
     under the card owns the navigation. */
  return <HkDataTable column={columns} rowData={rowData} rowsPerPage={Math.max(rowData.length, 1)} paginatorSize="sm" hover responsive classes="align-middle proc-table" />
}