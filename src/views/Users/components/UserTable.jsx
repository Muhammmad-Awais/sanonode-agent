import { useMemo } from 'react'
import { Check, Edit2, Trash2, X } from 'react-feather'

import HkDataTable from '../../../components/@hk-data-table'
import HkBadge from '../../../components/@hk-badge/@hk-badge'
import HkTooltip from '../../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../../components/sn/PrimaryCell'

import { LIST_COLUMNS } from '../constants'
import { formatPhone, fullName } from '../usersHelpers'

const SORTABLE = new Set(['id', 'name', 'status'])

const dash = value => (value === '' || value === null || value === undefined ? '—' : value)

/**
 * The Users register — the SAME rows, rendered twice, for two widths.
 *
 *   ≥ 768px  → HkDataTable, exactly as before: HkBadge, HkTooltip, PrimaryCell,
 *              sorting on id / name / status only. Paging is done by the
 *              server (see index.jsx + UsersPager) so the table shows every
 *              row of the current page and has NO pager of its own.
 *   < 768px  → a stack of cards. Eight columns cannot be read on a phone, and
 *              squeezing them produces one-word-per-line rows; the card keeps the
 *              same fields, the same order and the same type/colour, just laid
 *              out vertically with labelled values and full-width buttons.
 *
 * Which one you see is decided by CSS (`.usr-results__wide` / `.usr-results__narrow`
 * in users.css), not by a resize listener — so there is no flash on load, no
 * state to sync, and the layout survives a print or a screenshot.
 */
export default function UserTable({ rows = [], loading = false, hasSearched = false, busyId = 0, onEdit, onToggleStatus, onDelete }) {
  const rowById = useMemo(() => {
    const map = new Map()
    for (const row of rows) map.set(row.id, row)
    return map
  }, [rows])

  const rowData = useMemo(
    () =>
      rows.map(row => ({
        id: row.id,
        name: (
          <PrimaryCell onClick={() => onEdit?.(row)} title="Open this user">
            <span className="d-inline-flex flex-column">
              <span>{fullName(row)}</span>
            </span>
          </PrimaryCell>
        ),
        nameSort: fullName(row),
        practiceName: row.practiceName,
        userName: row.userName,
        email: row.email,
        contactNo: row.contactNo ? formatPhone(row.contactNo) : '',
        role: row.roleName || row.userType,
        status: row.active ? 'Active' : 'Inactive',
        actions: row.id
      })),
    [rows, onEdit]
  )

  const columns = useMemo(() => {
    const formatters = {
      practiceName: value => (value ? dash(value) : <span className="text-low-em">No practice linked</span>),
      userName: value => (value ? <span className="sn-mono">{value}</span> : <span className="text-low-em">—</span>),
      email: value => (value ? <span className="sn-ellipsis d-inline-block" title={value}>{value}</span> : <span className="text-low-em">—</span>),
      contactNo: value => (value ? <span className="sn-num">{value}</span> : <span className="text-low-em">—</span>),
      role: value => dash(value),
      status: label => (
        <HkBadge bg={label === 'Active' ? 'success' : 'secondary'} soft>
          {label}
        </HkBadge>
      )
    }

    /* One class per column kind, so the narrow-table rules in users.css do not
       have to guess column positions: free text may wrap, ids and numbers never. */
    const cellClasses = {
      name: 'sn-col--primary sn-col--primary--link',
      practiceName: 'usr-col--wrap',
      userName: 'usr-col--mono',
      email: 'usr-col--wrap usr-col--email',
      contactNo: 'usr-col--num',
      role: 'usr-col--wrap'
    }

    const dataColumns = LIST_COLUMNS.map(column => {
      const isPrimary = column.key === 'name'
      const classes = cellClasses[column.key] || ''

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
        className: 'text-end usr-col--actions',
        tdClasses: 'text-end usr-col--actions',
        cellFormatter: id => {
          const row = rowById.get(id)
          if (!row) return null
          const busy = busyId === row.id

          return (
            <div className="d-inline-flex align-items-center gap-1">
              <HkTooltip id={`usr-status-${row.id}`} placement="top" title={row.active ? 'Deactivate user' : 'Reactivate user'}>
                <button
                  type="button"
                  className="btn btn-icon btn-rounded flush-soft-hover"
                  onClick={() => onToggleStatus?.(row)}
                  disabled={busy}
                  aria-label={`${row.active ? 'Deactivate' : 'Reactivate'} ${fullName(row)}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      {busy ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : row.active ? <X size={15} /> : <Check size={15} />}
                    </span>
                  </span>
                </button>
              </HkTooltip>

              <HkTooltip id={`usr-remove-${row.id}`} placement="top" title="Remove user — the account is deactivated, never erased">
                <button
                  type="button"
                  className="btn btn-icon btn-rounded flush-soft-hover del-button"
                  onClick={() => onDelete?.(row)}
                  disabled={busy}
                  aria-label={`Remove ${fullName(row)} (ID ${row.id})`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      <Trash2 size={15} />
                    </span>
                  </span>
                </button>
              </HkTooltip>
            </div>
          )
        }
      }
    ]
  }, [busyId, onDelete, onToggleStatus, rowById])

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading users…</span>
        {[0, 1, 2, 3, 4].map(index => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    )
  }

  if (!rowData.length) {
    return (
      <p className="sn-empty">
        {hasSearched
          ? 'No users matched. Clear the name or practice filters, or tick “Include inactive users” to widen the search.'
          : 'No users to show. Register the first user for this practice with “New user”.'}
      </p>
    )
  }

  const detail = (label, value, className = '') => (
    <div>
      <dt>{label}</dt>
      <dd className={className}>{value || <span className="text-low-em">—</span>}</dd>
    </div>
  )

  return (
    <>
      {/* ── ≥ 768px: the register, unchanged ──────────────────────────────── */}
      <div className="usr-results__wide usr-results__wide--server-paged">
        {/* The server already paged the rows, so HkDataTable gets ONE page that
            holds every row it was given (a positive pageSize is required —
            leaving it out can make the grid render zero rows). Its own
            footer is hidden by users.css. */}
        <HkDataTable
          key={`page-${rowData.length}`}
          column={columns}
          rowData={rowData}
          rowsPerPage={Math.max(rowData.length, 1)}
          paginatorSize="sm"
          hover
          responsive
          classes="align-middle user-register"
        />
      </div>

      {/* ── < 768px: the same row, stacked ────────────────────────────────── */}
      <div className="usr-results__narrow">
        <ul className="usr-cards">
          {rows.map(row => {
            const busy = busyId === row.id
            return (
              <li className="usr-card" key={row.id}>
                <div className="usr-card__top">
                  <button
                    type="button"
                    className="usr-card__name"
                    onClick={() => onEdit?.(row)}
                    title="Open this user"
                  >
                    {fullName(row)}
                    <span className="usr-card__id">ID {row.id}</span>
                  </button>
                  <HkBadge bg={row.active ? 'success' : 'secondary'} soft>
                    {row.active ? 'Active' : 'Inactive'}
                  </HkBadge>
                </div>

                <dl className="usr-card__meta">
                  {detail('Practice', row.practiceName || 'No practice linked')}
                  {detail('User name', row.userName, 'sn-mono')}
                  {detail('Email', row.email, 'usr-card__break')}
                  {detail('Contact', row.contactNo ? formatPhone(row.contactNo) : '', 'sn-num')}
                  {detail('Role', row.roleName || row.userType)}
                </dl>

                <div className="usr-card__actions">
                  <button
                    type="button"
                    className="btn btn-outline-light btn-sm d-flex align-items-center gap-2"
                    onClick={() => onEdit?.(row)}
                    disabled={busy}
                  >
                    <Edit2 size={14} />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-light btn-sm d-flex align-items-center gap-2"
                    onClick={() => onToggleStatus?.(row)}
                    disabled={busy}
                    aria-label={`${row.active ? 'Deactivate' : 'Reactivate'} ${fullName(row)}`}
                  >
                    {busy ? (
                      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                    ) : row.active ? (
                      <X size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                    {row.active ? 'Deactivate' : 'Reactivate'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-light btn-sm d-flex align-items-center gap-2 usr-card__danger"
                    onClick={() => onDelete?.(row)}
                    disabled={busy}
                    aria-label={`Remove ${fullName(row)} (ID ${row.id})`}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
