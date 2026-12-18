import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw } from "react-feather";

import {
  AccordionSection,
  Alert,
  ConfirmDialog,
  Dialog,
  PageHeader,
  Pill,
} from "../../components/sn";
import { getErrorMessage, notify } from "../../utils/notifications";
import { FIELD_GROUPS } from "./constants";
import { insuranceApi } from "./insuranceApi";
import {
  buildAddInsurancePayload,
  buildStatusPayload,
  emptyRecord,
  trimFieldValue,
  validateField,
  validateInsurance,
} from "./insuranceHelpers";
import {
  useDeleteInsurance,
  useInsuranceList,
  useInsuranceRecord,
  useSaveInsurance,
} from "../../query/hooks/useInsurance";
import InsuranceFilters from "./components/InsuranceFilters";
import InsuranceForm from "./components/InsuranceForm";
import InsurancePager from "./components/InsurancePager";
import InsuranceTable from "./components/InsuranceTable";
import "./insurance.css";

const EMPTY_FILTERS = Object.freeze({
  planName: "",
  payerName: "",
  status: "active",
});

/* The API answers 10 rows per page by default; the footer offers 10 / 50 / 100. */
const DEFAULT_PAGE_SIZE = 10;

const DEPENDENTS = Object.freeze({
  name: ["payer"],
  payer: ["name"],
});

/** Read the saved plan id out of the shapes AddInsurance may return. */
function savedPlanId(response) {
  const candidates = [
    response?.id,
    response?.data?.id,
    response?.data?.data?.id,
    response?.insuranceId,
    response?.data?.insuranceId,
    response?.record?.id,
    response?.data?.record?.id,
  ];
  for (const value of candidates) {
    const id = Number(String(value ?? "").trim());
    if (Number.isSafeInteger(id) && id > 0) return id;
  }
  return 0;
}

function describeError(error, fallback) {
  if (!error) return null;
  return {
    tone: "error",
    text: getErrorMessage(error.response ? null : error, fallback),
    hint: error.correlationId ? `Reference ${error.correlationId}` : "",
  };
}

export default function Insurance() {

 useEffect(() => {
        document.title = 'Insurance - SanoNode Healthcare';
      }, [])

  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  /* The server does the searching AND the paging: the applied filters and the
     current page are both part of the query, so Next / Prev is a real request
     and paging back to a seen page paints from cache. */
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE });
  const list = useInsuranceList({ ...filters, ...paging });
  const rows = list.error ? [] : list.rows;
  /* The server's own counts for this page — never rows.length. */
  const page = list.page;

  /**
   * Search button / Enter in the box. Applying a new set of filters changes the
   * query key, which is itself the request. If the user presses Search again
   * without changing anything, the key is the same, so ask the server explicitly.
   */
  const runSearch = () => {
    const next = { ...draft };
    if (JSON.stringify(next) === JSON.stringify(filters)) {
      /* Same search: stay on this page and just ask the server again. */
      list.refetch();
      return;
    }
    setFilters(next);
    /* A new search always starts on page 1. */
    setPaging((current) => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }));
  };

  const clearSearch = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPaging((current) => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }));
  };

  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState("create");
  const [recordId, setRecordId] = useState(0);
  /* Which tab the dialog shows. Controlled here so a new plan can hand off to
     Billing Rules without closing the dialog. */
  const [formTab, setFormTab] = useState("info");

  const editingId = formOpen && mode === "edit" ? recordId : null;
  const record = useInsuranceRecord(editingId);

  const [values, setValues] = useState(null);
  const [baseline, setBaseline] = useState("");
  const [errors, setErrors] = useState({});
  const [formBanner, setFormBanner] = useState(null);
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [compliance, setCompliance] = useState({ noStoreMissing: false });
  const [statusBusy, setStatusBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const saveForm = useSaveInsurance();
  const deleteForm = useDeleteInsurance();

  useEffect(() => {
    if (!editingId) return;

    if (record.record && values === null) {
      setValues(record.record);
      setBaseline(JSON.stringify(record.record));
      return;
    }

    const banner = describeError(record.error, "The plan could not be loaded.");
    if (banner) setFormBanner(banner);
  }, [editingId, record.record, record.error, values]);

  useEffect(() => {
    setCompliance(insuranceApi.getComplianceWarnings());
  }, [list.isFetching, record.record, saveForm.isSuccess]);

  const openCreate = () => {
    const blank = emptyRecord();
    setMode("create");
    setRecordId(0);
    setValues(blank);
    setBaseline(JSON.stringify(blank));
    setErrors({});
    setFormBanner(null);
    setSubmitAttempt(0);
    setFormTab("info");
    setFormOpen(true);
  };

  const openEdit = (row) => {
    setMode("edit");
    setRecordId(row.id);
    setValues(null);
    setBaseline("");
    setErrors({});
    setFormBanner(null);
    setSubmitAttempt(0);
    setFormTab("info");
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setValues(null);
    setBaseline("");
    setErrors({});
    setFormBanner(null);
    setSubmitAttempt(0);
    setRecordId(0);
    setFormTab("info");
  };

  const dirty = useMemo(
    () => Boolean(values) && JSON.stringify(values) !== baseline,
    [values, baseline],
  );

  const requestClose = () => {
    if (!dirty) return closeForm();
    notify
      .confirm({
        title: "Discard unsaved changes?",
        text: "Anything you have typed on this form will be lost.",
        confirmText: "Discard",
      })
      .then((confirmed) => {
        if (confirmed) closeForm();
      });
  };

  /*
   * The newest values, readable from an event handler without waiting for a
   * render. Calling setErrors() from inside a setValues() updater works by luck:
   * an updater must be pure, and React may run it twice or defer it.
   */
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  const handleChange = (name, value) => {
    const current = valuesRef.current;
    if (!current) return;

    const next = { ...current, [name]: value };
    valuesRef.current = next;
    setValues(next);

    setErrors((previous) => {
      if (!Object.keys(previous).length) return previous;
      const updated = { ...previous };
      for (const target of [name, ...(DEPENDENTS[name] || [])]) {
        if (!updated[target]) continue;
        const message = validateField(target, next);
        if (message) updated[target] = message;
        else delete updated[target];
      }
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
    setErrors({});
    setFormBanner(null);
  };

  /**
   * A new plan has no id until it is saved, so Billing Rules cannot load before
   * that. On create we keep the dialog open, adopt the id the server returns and
   * move straight to the Billing Rules tab so rules can be added immediately.
   */
  const continueToBillingRules = async (response) => {
    let newId = savedPlanId(response);

    if (!newId) {
      // The response carried no id: look the fresh row up in the refetched list.
      try {
        const refreshed = await list.refetch();
        const planName = String(values?.name ?? "").trim().toLowerCase();
        const payerName = String(values?.payer ?? "").trim().toLowerCase();
        const matches = (refreshed?.data ?? [])
          .filter(
            (row) =>
              String(row.name ?? "").trim().toLowerCase() === planName &&
              String(row.payer ?? "").trim().toLowerCase() === payerName,
          )
          .sort((a, b) => Number(b.id) - Number(a.id));
        newId = Number(matches[0]?.id) || 0;
      } catch {
        newId = 0;
      }
    }

    if (!newId) {
      notify.success("Insurance plan added.");
      closeForm();
      return false;
    }

    const saved = { ...values, id: newId };
    valuesRef.current = saved;
    setValues(saved);
    setBaseline(JSON.stringify(saved));
    setRecordId(newId);
    setMode("edit");
    setFormTab("billing-rules");
    setFormBanner({
      tone: "ok",
      text: "Plan saved. Add its billing rules below, then close this dialog.",
    });
    return true;
  };

  const submit = async () => {
    if (!values || saveForm.isPending) return;

    const result = validateInsurance(values, FIELD_GROUPS);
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
      const response = await saveForm.mutateAsync(
        buildAddInsurancePayload(values, {
          id: mode === "edit" ? recordId : 0,
          /* The loaded record, so the edit can echo its creation date and
             deleted flag instead of sending them blank. */
          record: mode === "edit" ? record.raw : null,
        }),
      );

      if (mode === "create") {
        const moved = await continueToBillingRules(response);
        if (moved) {
          notify.success("Insurance plan added. Add its billing rules now.");
        }
        return;
      }

      notify.success("Insurance plan updated.");
      closeForm();
    } catch (error) {
      const banner = describeError(error, "The plan could not be saved.");
      setFormBanner(banner);
      notify.error(
        banner?.text || "The plan could not be saved. Nothing was changed.",
      );
    }
  };

  const toggleStatus = async (row) => {
    if (!row || statusBusy) return;

    const confirmed = await notify.confirm({
      title: row.active ? "Deactivate this plan?" : "Reactivate this plan?",
      text: row.active
        ? "The plan stays on record and every patient link is kept, but it can no longer be selected for a patient."
        : "The plan becomes selectable for patients again.",
      confirmText: row.active ? "Deactivate" : "Reactivate",
    });
    if (!confirmed) return;

    setStatusBusy(true);
    try {
      await saveForm.mutateAsync(buildStatusPayload(row, !row.active));
      notify.success(row.active ? "Plan deactivated." : "Plan reactivated.");
    } catch (error) {
      notify.error(
        getErrorMessage(
          error.response ? null : error,
          "The status could not be changed.",
        ),
      );
    } finally {
      setStatusBusy(false);
    }
  };

  /**
   * Delete is confirmed first, then the row is removed on the server and the
   * list is refetched so pagination and the total count stay correct.
   */
  const confirmDelete = async () => {
    if (!deleteTarget || deleteForm.isPending) return;
    const target = deleteTarget;

    try {
      const response = await deleteForm.mutateAsync(target.id);
      notify.success(
        response?.message || response?.data?.message || "Insurance plan deleted.",
      );
      /* Removing the only row of the last page would leave it blank — step back
         one page instead of stranding the user on an empty register. */
      if (page && Number(page.totalRecords) > 0) {
        const size = Math.max(1, Number(page.pageSize) || DEFAULT_PAGE_SIZE);
        const pagesAfterDelete = Math.max(1, Math.ceil((Number(page.totalRecords) - 1) / size));
        setPaging((current) =>
          current.pageNumber > pagesAfterDelete
            ? { ...current, pageNumber: pagesAfterDelete }
            : current,
        );
      }
      setDeleteTarget(null);
    } catch (error) {
      notify.error(
        getErrorMessage(
          error?.response ? null : error,
          "The plan could not be deleted. Nothing was changed.",
        ),
      );
    }
  };

  // No local filtering: what the server returned for the applied search is what is shown.
  const visibleRows = rows;

  const stats = useMemo(() => {
    /* `total` is the SERVER count now: `rows` only holds the current page, so
       counting it would report "10 total" for a 137-plan register. */
    const total = Number(page?.totalRecords ?? rows.length) || 0;
    const inactive = rows.filter((row) => !row.active).length;
    return { total, inactive, active: total - inactive };
  }, [rows, page]);

  const isFiltered = useCallback(
    value =>
      value.planName !== "" ||
      value.payerName !== "" ||
      value.status !== "active",
    [],
  );

  const filtered = useMemo(() => isFiltered(filters), [filters, isFiltered]);

  return (
    <div className="sn-page insurance-page">
      <PageHeader title="Insurance">
        <button
          type="button"
          className="btn btn-outline-light d-flex align-items-center gap-2"
          onClick={() => list.refetch()}
          disabled={list.isFetching || saveForm.isPending}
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
          New plan
        </button>
      </PageHeader>

      <div className="sn-stack">
        <AccordionSection
          id="insurance-filters"
          idPrefix="ins-filter-accordion"
          index={0}
          title="Filters"
          open={filtersOpen}
          onToggle={() => setFiltersOpen(open => !open)}
        >
          <InsuranceFilters
            draft={draft}
            onChange={setDraft}
            /* Enter in the search box or the Search button applies the draft */
            onSubmit={runSearch}
            onClear={clearSearch}
            hasFilters={filtered || isFiltered(draft)}
            /* `isFetching` (not `isLoading`) so the button reads "Searching…"
               on every server round-trip, not only the very first load. */
            loading={list.isFetching}
          />
        </AccordionSection>

        {list.error ? (
          <Alert tone="error">
            {getErrorMessage(null, "The insurance list could not be loaded.")}
          </Alert>
        ) : null}

        <section className="sn-card" aria-labelledby="ins-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="ins-results-title">Plans</h2>
            </div>
            <Pill tone="info">
              {list.isLoading ? "Loading…" : `${stats.total} total`}
            </Pill>
          </div>

          <InsuranceTable
            rows={visibleRows}
            loading={list.isLoading}
            filtered={filtered}
            hasRows={stats.total > 0}
            onEdit={openEdit}
            onToggleStatus={toggleStatus}
            onDelete={setDeleteTarget}
            statusBusy={statusBusy}
            deleteBusy={deleteForm.isPending}
          />

          <InsurancePager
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
          title={
            mode === "create" ? "Add an insurance plan" : "Edit insurance plan"
          }
          labelledBy="ins-dialog-title"
          onClose={requestClose}
          busy={saveForm.isPending}
          size="lg"
        >
          <InsuranceForm
            mode={mode}
            activeTab={formTab}
            onTabChange={setFormTab}
            values={values || {}}
            errors={errors}
            onChange={handleChange}
            onBlur={handleBlur}
            onSubmit={submit}
            submitAttempt={submitAttempt}
            onCancel={requestClose}
            onReset={handleReset}
            saving={saveForm.isPending}
            loading={record.isLoading}
            banner={formBanner}
            dirty={dirty}
          />
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        idPrefix="ins-delete-confirm"
        title="Delete insurance plan?"
        text={
          deleteTarget
            ? `${deleteTarget.name || "This plan"} will be deleted permanently. This cannot be undone.`
            : ""
        }
        confirmLabel="Delete plan"
        busyLabel="Deleting…"
        tone="danger"
        busy={deleteForm.isPending}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!deleteForm.isPending) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
