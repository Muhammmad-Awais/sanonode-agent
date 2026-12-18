import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw } from "react-feather";

import {
  Alert,
  ConfirmDialog,
  Dialog,
  PageHeader,
  Pill,
} from "../../components/sn";
import {
  useProcedureList,
  useProcedureRecord,
  useSaveProcedure,
  useSetProcedureStatus,
} from "../../query/hooks/useProcedures";
import { getErrorMessage, notify } from "../../utils/notifications";
import ProcedureFilters from "./components/ProcedureFilters";
import ProcedureForm from "./components/ProcedureForm";
import ProcedureTable from "./components/ProcedureTable";
import ProceduresPager from "./components/ProceduresPager";
import { FORM_FIELDS } from "./constants";
import {
  EMPTY_FILTERS,
  buildSavePayload,
  emptyRecord,
  hasFilters,
  toFormValues,
  trimFieldValue,
  validateField,
  validateProcedure,
} from "./proceduresHelpers";
import "./procedures.css";

const FIELD_LABELS = Object.fromEntries(
  FORM_FIELDS.map((field) => [field.name, field.label]),
);
const labelFor = (name) =>
  FIELD_LABELS[name] ||
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
/** `ApiError.fields` (names the server rejected) → `{ name: message }` for the form. */
function serverFieldErrors(error) {
  const out = {};
  for (const name of error?.fields || [])
    out[name] = `${labelFor(name)} is not valid. Please check it.`;
  return out;
}

/**
 * Procedures — list / filter / add / edit / deactivate CPT codes.
 * Same page anatomy as the other modules: header → filters card →
 * results card → form dialog. Ids start with `proc-`.
 */
/* The API answers 10 rows per page; the footer offers 10 / 50 / 100. */
const DEFAULT_PAGE_SIZE = 10;

/* ── the filter card is OFF until the endpoint can filter ──────────────────
   GET /Procedures/GetProceduresList declares `pageNumber` and `pageSize` and
   nothing else, so the old behaviour — fetch everything, then narrow in the
   browser — cannot survive server paging: a search would only ever look at the
   10 rows on screen and report "no match" for a procedure on page 3.

   Flip this to `true` once the endpoint accepts a search/status parameter. The
   filter component, the draft state, `applyFilters` and `hasFilters` are all
   still here and untouched. */
const FILTERS_ENABLED = false;

export default function Procedures() {

 useEffect(() => {
        document.title = 'Procedures - SanoNode Healthcare';
      }, [])

  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  /* The server pages the register: the current page is part of the query, so
     Next / Prev is a real request and paging back paints from cache. */
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE });
  const list = useProcedureList({ ...filters, ...paging });
  const rows = list.error ? [] : list.rows;
  /* The server's own counts for this page — never rows.length. */
  const page = list.page;

  const runSearch = () => {
    const next = { ...draft };
    if (JSON.stringify(next) === JSON.stringify(filters)) return list.refetch();
    setFilters(next);
    setPaging((current) => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }));
  };
  const clearSearch = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPaging((current) => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }));
  };

  /* ------------------------------ form ------------------------------ */
  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState("create");
  const [recordId, setRecordId] = useState(0);
  const [values, setValues] = useState(null);
  const [baseline, setBaseline] = useState("");
  const [errors, setErrors] = useState({});
  const [formBanner, setFormBanner] = useState(null);
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [discardAsk, setDiscardAsk] = useState(false);
  const [statusAsk, setStatusAsk] = useState(null);

  const editingId = formOpen && mode === "edit" ? recordId : null;
  const record = useProcedureRecord(editingId);
  const save = useSaveProcedure();
  const setStatus = useSetProcedureStatus();

  const valuesRef = useRef(values);
  valuesRef.current = values;

  useEffect(() => {
    if (!editingId) return;
    if (record.record && values === null) {
      const next = toFormValues(record.record);
      setValues(next);
      setBaseline(JSON.stringify(next));
      return;
    }
    if (record.error)
      setFormBanner({
        tone: "error",
        text: getErrorMessage(
          record.error,
          "The procedure could not be loaded.",
        ),
      });
  }, [editingId, record.record, record.error, values]);

  const resetFormState = () => {
    setErrors({});
    setFormBanner(null);
    setSubmitAttempt(0);
  };
  const openCreate = () => {
    const blank = emptyRecord();
    setMode("create");
    setRecordId(0);
    setValues(blank);
    setBaseline(JSON.stringify(blank));
    resetFormState();
    setFormOpen(true);
  };
  const openEdit = (row) => {
    setMode("edit");
    setRecordId(row.id);
    setValues(null);
    setBaseline("");
    resetFormState();
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    setValues(null);
    setBaseline("");
    setRecordId(0);
    resetFormState();
  };

  const dirty = useMemo(
    () => Boolean(values) && JSON.stringify(values) !== baseline,
    [values, baseline],
  );
  const requestClose = () => {
    if (!dirty) return closeForm();
    setDiscardAsk(true);
  };

  const handleChange = (name, value) => {
    const current = valuesRef.current;
    if (!current) return;
    const next = { ...current, [name]: value };
    valuesRef.current = next;
    setValues(next);
    setErrors((previous) => {
      if (!previous[name]) return previous;
      const message = validateField(name, next);
      const updated = { ...previous };
      if (message) updated[name] = message;
      else delete updated[name];
      return updated;
    });
  };
  const handleBlur = (name) => {
    const current = valuesRef.current;
    if (!current) return;
    const tidied = trimFieldValue(name, current[name]);
    const next =
      tidied === current[name] ? current : { ...current, [name]: tidied };
    if (next !== current) {
      valuesRef.current = next;
      setValues(next);
    }
    const message = validateField(name, next);
    setErrors((previous) => {
      const updated = { ...previous };
      if (message) updated[name] = message;
      else delete updated[name];
      return updated;
    });
  };
  const handleReset = () => {
    if (!values) return;
    const restored =
      mode === "edit" ? JSON.parse(baseline || "{}") : emptyRecord();
    valuesRef.current = restored;
    setValues(restored);
    resetFormState();
  };

  const submit = async () => {
    if (!values || save.isPending) return;
    const result = validateProcedure(values);
    if (result.count > 0) {
      setErrors(result.errors);
      setSubmitAttempt((attempt) => attempt + 1);
      setFormBanner(null);
      notify.error("Please fix the highlighted fields before saving.");
      return;
    }
    setErrors({});
    setFormBanner(null);
    try {
      await save.mutateAsync(
        buildSavePayload(values, { id: mode === "edit" ? recordId : 0 }),
      );
      notify.success(
        mode === "create" ? "Procedure added." : "Procedure updated.",
      );
      closeForm();
    } catch (error) {
      const rejected = serverFieldErrors(error);
      if (Object.keys(rejected).length) {
        setErrors(rejected);
        setSubmitAttempt((attempt) => attempt + 1);
        const labels = Object.keys(rejected).map(labelFor).join(", ");
        const text = `The server rejected: ${labels}. Please check ${Object.keys(rejected).length === 1 ? "it" : "them"} and save again.`;
        setFormBanner({ tone: "error", text });
        notify.error(text);
        return;
      }
      const text = getErrorMessage(error, "The procedure could not be saved.");
      setFormBanner({ tone: "error", text });
      notify.error(text);
    }
  };

  const confirmStatus = async () => {
    const row = statusAsk;
    setStatusAsk(null);
    if (!row) return;
    try {
      await setStatus.mutateAsync({ id: row.id, active: !row.active });
      notify.success(
        row.active ? "Procedure deactivated." : "Procedure reactivated.",
      );
    } catch (error) {
      notify.error(getErrorMessage(error, "The status could not be changed."));
    }
  };

  /* ----------------------------- derived ---------------------------- */
  /* `total` is the SERVER count now: `rows` only holds the current page, so
     counting it would report "10 total" for a four-page register. */
  const stats = useMemo(() => {
    const total = Number(page?.totalRecords ?? 0);
    const inactive = rows.filter((row) => !row.active).length;
    return { total, inactive, active: total - inactive };
  }, [rows, page]);
  /* No user filter can be applied while the card is hidden — without this the
     empty state would claim "No procedures matched" on a fresh load, because
     EMPTY_FILTERS.status is 'active'. */
  const filtered = FILTERS_ENABLED && hasFilters(filters);

  return (
    <div className="sn-page proc-page">
      <PageHeader title="Procedures">
        <button
          type="button"
          className="btn btn-outline-light d-flex align-items-center gap-2"
          onClick={() => list.refetch()}
          disabled={list.isFetching || save.isPending}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
        <button
          type="button"
          className="btn btn-primary d-flex align-items-center gap-2"
          onClick={openCreate}
        >
          <Plus size={15} />
          New procedure
        </button>
      </PageHeader>

      <div className="sn-stack">
        {/* Hidden while the endpoint cannot filter (see FILTERS_ENABLED).
            Nothing is deleted: flipping the flag brings the card back whole. */}
        {FILTERS_ENABLED ? (
        <section className="sn-card" style={{ overflow: 'hidden' }}>
          <details className="dx-filter-accordion">
            <summary className="dx-filter-accordion__summary sn-card__title">
              <span>Filters</span>
              <span className="dx-filter-accordion__icon"></span>
            </summary>
            <div className="sn-card__body pt-0 pb-4">
              <ProcedureFilters
                draft={draft}
                onChange={setDraft}
                onSubmit={runSearch}
                onClear={clearSearch}
                hasFilters={filtered || hasFilters(draft)}
                total={stats.total}
                shown={rows.length}
                loading={list.isFetching}
              />
            </div>
          </details>
        </section>
        ) : null}

        {list.error ? (
          <Alert tone="error">
            {getErrorMessage(
              list.error,
              "The procedures list could not be loaded.",
            )}
          </Alert>
        ) : null}

        <section className="sn-card" aria-labelledby="proc-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="proc-results-title">
                Procedures
              </h2>
              <p className="sn-card__hint">
                {list.isLoading ? "Loading…" : `${stats.total} total`}
              </p>{" "}
            </div>
          </div>
          <ProcedureTable
            rows={rows}
            loading={list.isLoading}
            filtered={filtered}
            hasRows={stats.total > 0}
            onEdit={openEdit}
            onToggleStatus={(row) => setStatusAsk(row)}
          />

          <ProceduresPager
            page={page}
            loading={list.isLoading}
            fetching={list.isFetching}
            onPage={(pageNumber) => setPaging((current) => ({ ...current, pageNumber }))}
            onPageSize={(pageSize) => setPaging({ pageNumber: 1, pageSize })}
          />
        </section>
      </div>

      {formOpen ? (
        <Dialog
          title={mode === "create" ? "New procedure" : "Edit procedure"}
          labelledBy="proc-dialog-title"
          onClose={requestClose}
          busy={save.isPending}
          size="lg"
        >
          <ProcedureForm
            mode={mode}
            values={values || {}}
            errors={errors}
            onChange={handleChange}
            onBlur={handleBlur}
            onSubmit={submit}
            submitAttempt={submitAttempt}
            onCancel={requestClose}
            onReset={handleReset}
            saving={save.isPending}
            loading={record.isLoading}
            banner={formBanner}
            dirty={dirty}
          />
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={discardAsk}
        title="Discard unsaved changes?"
        text="Anything you have typed on this form will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="warn"
        onConfirm={() => {
          setDiscardAsk(false);
          closeForm();
        }}
        onCancel={() => setDiscardAsk(false)}
        idPrefix="proc-discard"
      />

      <ConfirmDialog
        open={Boolean(statusAsk)}
        title={
          statusAsk?.active
            ? "Deactivate this procedure?"
            : "Reactivate this procedure?"
        }
        text={
          statusAsk?.active
            ? `${statusAsk.code} stays on record but can no longer be picked on a claim.`
            : `${statusAsk?.code || ""} becomes selectable on claims again.`
        }
        confirmLabel={statusAsk?.active ? "Deactivate" : "Reactivate"}
        cancelLabel="Cancel"
        tone={statusAsk?.active ? "danger" : "warn"}
        onConfirm={confirmStatus}
        onCancel={() => setStatusAsk(null)}
        idPrefix="proc-status"
      />
    </div>
  );
}