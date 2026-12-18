import { useMemo } from "react";
import { Button } from "react-bootstrap";
import { Edit2, Trash2, UserCheck, UserX } from "react-feather";

import HkDataTable from "../../../components/@hk-data-table";
import HkBadge from "../../../components/@hk-badge/@hk-badge";
import HkTooltip from "../../../components/@hk-tooltip/HkTooltip";
import PrimaryCell from "../../../components/sn/PrimaryCell";
import { LIST_COLUMNS } from "../constants";
import { formatCopay } from "../insuranceHelpers";

const dash = (value) =>
  value === "" || value === null || value === undefined ? "—" : value;

export default function InsuranceTable({
  rows = [],
  loading = false,
  filtered = false,
  hasRows = false,
  onEdit,
  onToggleStatus,
  onDelete,
  statusBusy = false,
  deleteBusy = false,
}) {
  const rowById = useMemo(() => {
    const map = new Map();
    for (const row of rows) map.set(row.id, row);
    return map;
  }, [rows]);

  const rowData = useMemo(
    () =>
      rows.map((row) => ({
        id: row.id,
        name: (
          <PrimaryCell onClick={() => onEdit?.(row)} title="Open this record">
            <span className="fw-semibold text-high-em">{dash(row.name)}</span>
          </PrimaryCell>
        ),
        nameSort: row.name,
        payer: row.payer,
        type: row.payerTypeCode,
        copay: formatCopay(row.copay),
        status: row.active ? "Active" : "Inactive",
        actions: row.id,
      })),
    [rows, onEdit],
  );

  const columns = useMemo(() => {
    const formatters = {
      payer: (value) => dash(value),
      type: (value) => dash(value),
      copay: (value) => <span className="sn-num">{dash(value)}</span>,
      status: (label) => (
        <HkBadge bg={label === "Active" ? "success" : "secondary"} soft>
          {label}
        </HkBadge>
      ),
    };

    const dataColumns = LIST_COLUMNS.map((column) => {
      const isPrimary = column.key === "name";
      const classes = [
        isPrimary ? "sn-col--primary sn-col--primary--link" : "",
        column.key === "status" ? "insurance-status-cell" : "",
      ].filter(Boolean).join(" ");

      return {
        accessor: column.key,
        title: column.label,
        sort: true,
        sortValue: isPrimary ? (value, row) => row.nameSort : undefined,
        className: classes || undefined,
        tdClasses: classes || undefined,
        cellFormatter: isPrimary ? (value) => value : formatters[column.key],
      };
    });

    return [
      ...dataColumns,
      {
        accessor: "actions",
        title: "Actions",
        className: "text-end",
        tdClasses: "text-end",
        cellFormatter: (id) => {
          const row = rowById.get(id);
          if (!row) return null;

          return (
            <div className="d-inline-flex align-items-center gap-1">
              <HkTooltip id={`ins-edit-${row.id}`} placement="top" title="Edit">
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover"
                  onClick={() => onEdit?.(row)}
                  aria-label={`Edit ${row.name}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      <Edit2 size={15} />
                    </span>
                  </span>
                </Button>
              </HkTooltip>

              <HkTooltip
                id={`ins-status-${row.id}`}
                placement="top"
                title={row.active ? "Deactivate" : "Reactivate"}
              >
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover ins-status-action"
                  disabled={statusBusy}
                  onClick={() => onToggleStatus?.(row)}
                  aria-label={`${row.active ? "Deactivate" : "Reactivate"} ${row.name}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      {row.active ? <UserX size={15} /> : <UserCheck size={15} />}
                    </span>
                  </span>
                </Button>
              </HkTooltip>

              <HkTooltip id={`ins-delete-${row.id}`} placement="top" title="Delete">
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover ins-delete-action"
                  disabled={deleteBusy}
                  onClick={() => onDelete?.(row)}
                  aria-label={`Delete ${row.name}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      <Trash2 size={15} />
                    </span>
                  </span>
                </Button>
              </HkTooltip>
            </div>
          );
        },
      },
    ];
  }, [deleteBusy, onDelete, onEdit, onToggleStatus, rowById, statusBusy]);

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading insurance plans…</span>
        {[0, 1, 2, 3, 4].map((index) => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    );
  }

  if (!rowData.length) {
    return (
      <p className="sn-empty">
        {filtered
          ? "No plan matches these filters. Clear them to see the full list."
          : hasRows
            ? "No plans to show."
            : "No insurance plans yet. Add the first one."}
      </p>
    );
  }

  /* The API already paged this result, so the table must not page it again.
     Handing it every row it received leaves exactly one page; the footer under
     the card owns the navigation. */
  return (
    <div className="insurance-table-scroll insurance-table-scroll--server-paged">
      <HkDataTable
        column={columns}
        rowData={rowData}
        rowsPerPage={Math.max(rowData.length, 1)}
        paginatorSize="sm"
        hover
        responsive
        classes="align-middle insurance-register"
      />
    </div>
  );
}
