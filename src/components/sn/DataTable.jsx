import { useMemo } from 'react'

import HkDataTable from '../@hk-data-table'
import PrimaryCell from './PrimaryCell'

const isActionColumn = column => column.accessor === 'actions' || column.actions === true

export default function DataTable({
  columns = [],
  rows = [],
  loading = false,
  emptyText = 'Nothing to show yet.',
  rowsPerPage = 8,
  paginatorSize = 'sm',
  className = '',
  onRowClick,
  primaryColumn
}) {
  const interactive = typeof onRowClick === 'function'

  const primaryAccessor = useMemo(() => {
    if (!interactive) return undefined
    if (primaryColumn) return primaryColumn
    const explicit = columns.find(column => column.primary)
    if (explicit) return explicit.accessor
    const first = columns.find(column => column.accessor && !isActionColumn(column) && !column.cell)
    return first?.accessor
  }, [columns, primaryColumn, interactive])

  const { tableColumns, rowData } = useMemo(() => {
    const rendered = rows.map(row => {
      const copy = { ...row }
      for (const column of columns) {
        const isPrimary = column.accessor === primaryAccessor
        const value = column.cell ? column.cell(row[column.accessor], row) : row[column.accessor]

        if (!isPrimary) {
          if (column.cell) copy[column.accessor] = value
          continue
        }

        copy[column.accessor] = (
          <PrimaryCell onClick={() => onRowClick(row)} title="Open this record">
            {value}
          </PrimaryCell>
        )
      }
      return copy
    })

    return {
      rowData: rendered,
      tableColumns: columns.map(column => {
        const isPrimary = column.accessor === primaryAccessor
        const primaryClasses = isPrimary ? 'sn-col--primary sn-col--primary--link' : ''
        const cellClasses = [column.className, primaryClasses].filter(Boolean).join(' ')

        return {
          accessor: column.accessor,
          title: column.label,
          sort: Boolean(column.sort && !column.cell),
          className: cellClasses || undefined,
          tdClasses: cellClasses || undefined,
          cellFormatter: (column.cell || isPrimary) ? value => value : undefined
        }
      })
    }
  }, [columns, rows, onRowClick, primaryAccessor, interactive])

  if (loading) {
    return (
      <div className="py-5 text-center text-muted">
        <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
        Loading…
      </div>
    )
  }

  if (!rowData.length) {
    return <p className="sn-empty">{emptyText}</p>
  }

  return (
    <HkDataTable
      column={tableColumns}
      rowData={rowData}
      rowsPerPage={rowsPerPage}
      paginatorSize={paginatorSize}
      hover
      responsive
      classes={`align-middle ${className}`.trim()}
    />
  )
}
