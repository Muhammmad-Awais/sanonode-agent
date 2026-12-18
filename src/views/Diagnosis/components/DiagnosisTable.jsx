import { useMemo } from "react";
import { Button } from "react-bootstrap";
import { Edit2, RotateCcw, Trash2 } from "react-feather";

import HkDataTable from "../../../components/@hk-data-table";
import HkTooltip from "../../../components/@hk-tooltip/HkTooltip";
import PrimaryCell from "../../../components/sn/PrimaryCell";
import { asRows } from "../diagnosisHelpers";

const dash = (value) =>
  value === "" || value === null || value === undefined ? "—" : value;

/** Diagnosis table — the project's HkDataTable, same shape as Claims / Insurance. */
export default function DiagnosisTable({
  rows = [],
  loading,
  filtered,
  hasRows,
  onEdit,
  onToggleStatus,
}) {
  /* Props come from the page, but never assume: a non-array renders as empty. */
  const safeRows = useMemo(() => asRows(rows), [rows]);

  const rowById = useMemo(
    () => new Map(safeRows.map((row) => [row.id, row])),
    [safeRows],
  );

  const rowData = useMemo(
    () =>
      safeRows.map((row) => ({
        code: (
          <PrimaryCell
            onClick={() => onEdit?.(row)}
            title="Open this diagnosis"
          >
            <span className="fw-semibold text-high-em dx-code">{row.code}</span>
          </PrimaryCell>
        ),
        codeSort: row.code,
        name: row.name,
        shortDescription: row.shortDescription,
        description: row.description,
        patientId: row.patientId,
        active: row.active,
        actions: row.id,
      })),
    [rows, onEdit],
  );

  const columns = useMemo(
    () => [
      {
        accessor: "code",
        title: "Code",
        sort: true,
        sortValue: (value, row) => row.codeSort,
        className: "sn-col--primary sn-col--primary--link",
        tdClasses: "sn-col--primary sn-col--primary--link",
        cellFormatter: (value) => value,
      },
      {
        accessor: "name",
        title: "Diagnosis Name",
        sort: true,
        cellFormatter: dash,
      },
      {
        accessor: "description",
        title: "Description",
        sort: true,
        tdClasses: "dx-desc",
        cellFormatter: dash,
      },
      {
        accessor: "actions",
        title: "Actions",
        sort: false,
        className: "dx-actions-column",
        tdClasses: "dx-actions-column",
        cellFormatter: (id) => {
          const row = rowById.get(id);
          if (!row) return null;

          return (
            <div className="d-inline-flex align-items-center justify-content-center gap-2 w-100">
              <HkTooltip
                id={`dx-edit-${row.id}`}
                placement="top"
                title="Edit"
              >
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover"
                  onClick={() => onEdit?.(row)}
                  aria-label={`Edit diagnosis ${row.code}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      <Edit2 size={15} />
                    </span>
                  </span>
                </Button>
              </HkTooltip>

              <HkTooltip
                id={`dx-status-${row.id}`}
                placement="top"
                title={row.active ? "Deactivate" : "Reactivate"}
              >
                <Button
                  variant="flush-dark"
                  className="btn-icon btn-rounded flush-soft-hover"
                  onClick={() => onToggleStatus?.(row)}
                  aria-label={`${row.active ? "Deactivate" : "Reactivate"} diagnosis ${row.code}`}
                >
                  <span className="icon">
                    <span className="feather-icon">
                      {row.active ? (
                        <Trash2 size={15} />
                      ) : (
                        <RotateCcw size={15} />
                      )}
                    </span>
                  </span>
                </Button>
              </HkTooltip>
            </div>
          );
        },
      },
    ],
    [rowById, onEdit, onToggleStatus],
  );

  if (loading) {
    return (
      <div className="sn-skeleton" role="status" aria-live="polite">
        <span className="visually-hidden">Loading diagnosis codes…</span>
        {[0, 1, 2, 3, 4].map((index) => (
          <span key={index} className="sn-skeleton__row" aria-hidden="true" />
        ))}
      </div>
    );
  }

  if (!rowData.length) {
    return (
      <p className="sn-empty">
        {filtered || hasRows
          ? "No diagnosis codes matched. Try a different code or description."
          : "No diagnosis codes yet. Add the first one."}
      </p>
    );
  }

  return (
    <HkDataTable
      column={columns}
      rowData={rowData}
      rowsPerPage={Math.max(rowData.length, 1)}
      paginatorSize="sm"
      hover
      responsive
      classes="align-middle dx-table"
    />
  );
}
