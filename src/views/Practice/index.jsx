import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Plus, RefreshCw } from "react-feather";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "../../context/AuthContext";
import { getErrorMessage, notify } from "../../utils/notifications";
import { Alert, Dialog, PageHeader } from "../../components/sn";
import PracticeFilters from "./components/PracticeFilters";
import PracticeTable from "./components/PracticeTable";
import PracticeForm, { PRACTICE_FIELD_PREFIX } from "./components/PracticeForm";
import { EMPTY_PRACTICE, FIELD_BY_NAME, FORM_GROUPS } from "./constants";
import {
  EMPTY_LIST_CRITERIA,
  filterPracticeRows,
  buildAddPayload,
  buildUpdatePayload,
  hasCriteria,
  isDirty,
  recordToForm,
  rowToForm,
  validatePractice,
} from "./practiceHelpers";
import { getPracticeById } from "./practiceApi";
import {
  useAddPractice,
  useDeletePractice,
  usePracticeList,
  useSetPracticeStatus,
  useUpdatePractice,
} from "../../query/hooks/usePractices";
import "./practice.css";
import PracticePager from "./components/PracticePager";

function userMessage(error, fallback) {
  /* 1. the API's own sentence (PracticeApiError.serverMessage)
     2. the shared resolver (status copy)   3. the caller's fallback */
  if (error?.serverMessage) return error.serverMessage;
  return getErrorMessage(error && !error.response ? error : null, fallback);
}

function sectionOfField(name) {
  const group = FORM_GROUPS.find((item) =>
    item.fields.some((field) => field.name === name),
  );
  return group ? group.key : null;
}

function firstSectionWithError(errors) {
  const failing = new Set(
    Object.keys(errors || {}).filter((name) => Boolean(errors[name])),
  );
  if (!failing.size) return null;

  const order = FORM_GROUPS.map((group) => group.key);
  for (const key of order) {
    if ([...failing].some((name) => sectionOfField(name) === key)) return key;
  }
  return null;
}
const DEFAULT_PAGE_SIZE = 10

export default function Practice() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [applied, setApplied] = useState(EMPTY_LIST_CRITERIA);
  const [draft, setDraft] = useState(EMPTY_LIST_CRITERIA);

  /* The current page is part of the query: every page change calls
     getPracticeList { inactive, name, pageNumber, pageSize }. */
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE })
  const listCriteria = useMemo(() => ({ ...applied, ...paging }), [applied, paging])
  const list = usePracticeList(listCriteria);
  const add = useAddPractice();
  const update = useUpdatePractice();
  const setStatus = useSetPracticeStatus();
  const remove = useDeletePractice();



   /* The current page is part of the query. `all` mode asks the server for it;
       search / patient mode slice an already-fetched set, so paging there costs
       no request. Either way `list.page` describes the page the table shows. */
    /* `asRows` — never `rows.filter` on something that is not an array. A page
       object, an `{ data: [] }` wrapper or a hook that has not been swapped yet
       must degrade to an empty list, not crash the screen. */
    /* The server's own counts in `all` mode, the sliced counts otherwise. */
    const page = list.page

  const [formOpen, setFormOpen] = useState(false);
  /* The filter card is an accordion: open by default, collapses to one row. */
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [mode, setMode] = useState("create");
  const [editingRow, setEditingRow] = useState(null);
  const [editingRecord, setEditingRecord] = useState(null);
  const [values, setValues] = useState(EMPTY_PRACTICE);
  const [baseline, setBaseline] = useState("");
  const [errors, setErrors] = useState({});
  const [openSections, setOpenSections] = useState({ identity: true });

  const [statusId, setStatusId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  const currentPracticeId = useMemo(() => {
    const raw =
      user?.practiceId ??
      user?.PracticeId ??
      user?.defaultpracticeId ??
      user?.practice?.id;
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }, [user]);

  const rows = useMemo(
    () => (list.error ? [] : filterPracticeRows(list.rows, applied)),
    [list.error, list.rows, applied],
  );
  const hasFiltered = useMemo(() => hasCriteria(applied), [applied]);

  useEffect(() => {
    if (draft.id === applied.id && draft.name === applied.name) return;
    const timer = setTimeout(() => {
      setApplied((current) => ({ ...current, id: draft.id, name: draft.name }));
      setPaging((current) => ({ ...current, pageNumber: 1 }));
    }, 350);
    return () => clearTimeout(timer);
  }, [draft.id, draft.name, applied.id, applied.name]);

  const changeFilters = useCallback(
    (next) => {
      setDraft(next);
      if (next.inactive !== draft.inactive)
        { setApplied((current) => ({ ...current, inactive: next.inactive })); setPaging((current) => ({ ...current, pageNumber: 1 })) }
    },
    [draft.inactive],
  );

  const openForm = useCallback(() => {
    setMode("create");
    setEditingRow(null);
    setEditingRecord(null);
    setValues(EMPTY_PRACTICE);
    setBaseline(JSON.stringify(EMPTY_PRACTICE));
    setErrors({});
    setOpenSections({ identity: true });
    setFormOpen(true);
  }, []);

  const openEdit = useCallback((row, record = null) => {
    const form = record ? recordToForm(record) : rowToForm(row);
    setMode("edit");
    setEditingRow(row);
    setEditingRecord(
      record
        ? record.data && typeof record.data === "object"
          ? record.data
          : record
        : null,
    );
    setValues({ ...EMPTY_PRACTICE, ...form });
    setBaseline(JSON.stringify(form));
    setErrors({});
    setOpenSections({ identity: true });
    setFormOpen(true);
  }, []);

  const openRecord = useCallback(
    async (row) => {
      if (!row || openingId !== null) return;

      setOpeningId(row.id);
      try {
        const record = await queryClient.fetchQuery({
          queryKey: ["practice", "record", row.id],
          queryFn: () => getPracticeById(row.id),
          staleTime: 0,
          retry: false,
        });
        openEdit(row, record);
      } catch (error) {
        notify.error(
          userMessage(
            error,
            "That practice could not be loaded. Nothing was changed.",
          ),
        );
      } finally {
        setOpeningId(null);
      }
    },
    [openEdit, openingId, queryClient],
  );

  const saving = add.isPending || update.isPending;

  const closeForm = useCallback(() => {
    if (saving) return;
    setFormOpen(false);
    setValues(EMPTY_PRACTICE);
    setErrors({});
    setOpenSections({ identity: true });
    setMode("create");
    setEditingRow(null);
    setEditingRecord(null);
    setBaseline("");
  }, [saving]);

  const dirty = useMemo(() => {
    if (mode !== "edit" || !baseline) return false;
    const parsed = JSON.parse(baseline);
    const current = Object.fromEntries(
      Object.keys(parsed).map((key) => [key, values[key]]),
    );
    return isDirty(parsed, current);
  }, [mode, baseline, values]);

  const toggleSection = useCallback(
    (key) => {
      setOpenSections((current) => {
        const open = Boolean(current[key]);
        const ownsError = Object.keys(errors || {}).some(
          (name) => Boolean(errors[name]) && sectionOfField(name) === key,
        );
        if (open && ownsError) return current;
        return { ...current, [key]: !open };
      });
    },
    [errors],
  );

  /* `blur` can fire in the same tick as a select's `change` (react-select blurs
     the control when an option is picked). If it validated the `values` from
     the render closure it would still see the OLD, empty value and put the
     message straight back. So the latest values live in a ref that `change`
     updates synchronously, and `blur` validates THAT. */
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  const change = useCallback((name, value) => {
    valuesRef.current = { ...valuesRef.current, [name]: value };
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) =>
      current[name] ? { ...current, [name]: undefined } : current,
    );
  }, []);

  const blur = useCallback(
    (name) => {
      const field = FIELD_BY_NAME[name];
      if (!field) return;
      const found = validatePractice(valuesRef.current, { mode });
      setErrors((current) => {
        if (current[name] === found[name]) return current;
        return { ...current, [name]: found[name] };
      });
    },
    [mode],
  );

  const focusFirstError = useCallback((found) => {
    const names = Object.keys(found).filter((name) => Boolean(found[name]));
    if (!names.length) return;

    const ordered = FORM_GROUPS.flatMap((group) =>
      group.fields.map((field) => field.name),
    ).filter((name) => names.includes(name));

    const element = document.getElementById(
      `${PRACTICE_FIELD_PREFIX}${ordered[0] || names[0]}`,
    );
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);

  const submit = useCallback(async () => {
    const found = validatePractice(values, { mode });
    const cleaned = Object.fromEntries(
      Object.entries(found).filter(([, message]) => Boolean(message)),
    );
    setErrors(cleaned);

    if (Object.keys(cleaned).length) {
      const target = firstSectionWithError(cleaned);
      if (target) setOpenSections({ [target]: true });
      setTimeout(() => focusFirstError(cleaned), 0);
      return;
    }

    try {
      if (mode === "edit") {
        const payload = buildUpdatePayload(editingRecord || editingRow, values);
        if (!payload) throw new Error("This practice could not be identified.");
        await update.mutateAsync(payload);
        notify.success("Practice updated.");
      } else {
        await add.mutateAsync(buildAddPayload(values));
        notify.success("Practice created.");
      }

      setValues(EMPTY_PRACTICE);
      setBaseline("");
      setFormOpen(false);
      setOpenSections({ identity: true });
      setMode("create");
      setEditingRow(null);
      setEditingRecord(null);
    } catch (error) {
      notify.error(
        userMessage(
          error,
          mode === "edit"
            ? "The practice could not be updated. Nothing was changed — please try again in a moment."
            : "The practice could not be saved. Nothing was changed — please try again in a moment.",
        ),
      );
    }
  }, [add, editingRecord, editingRow, focusFirstError, mode, update, values]);

  /* Active ⇄ Inactive — addPractice { id, inActive } */
  const onToggleStatus = useCallback(
    async (row) => {
      if (!row) return;

      if (row.id === currentPracticeId) {
        notify.warning("Switch to another practice before changing this one.");
        return;
      }

      const activating = Boolean(row.inactive);
      const confirmed = await notify.confirm({
        title: activating
          ? "Activate this practice?"
          : "Mark this practice inactive?",
        text: activating
          ? `${row.label || row.name} will be available again and users linked to it can switch into it.`
          : `${row.label || row.name} keeps all of its records and can be reactivated later, but nobody will be able to switch into it.`,
        confirmText: activating ? "Activate" : "Mark inactive",
      });
      if (!confirmed) return;

      setStatusId(row.id);
      try {
        await setStatus.mutateAsync({ id: row.id, inactive: !activating });
        notify.success(
          activating ? "Practice activated." : "Practice marked inactive.",
        );
      } catch (error) {
        notify.error(
          userMessage(
            error,
            "The practice could not be changed. Nothing was changed.",
          ),
        );
      } finally {
        setStatusId(null);
      }
    },
    [currentPracticeId, setStatus],
  );

  /* Delete — addPractice { id, isDeleted: true } */
  const onDelete = useCallback(
    async (row) => {
      if (!row) return;

      if (row.id === currentPracticeId) {
        notify.warning("Switch to another practice before deleting this one.");
        return;
      }

      const confirmed = await notify.confirm({
        title: "Delete this practice?",
        text: `${row.label || row.name} will be removed from the list. This cannot be undone from here.`,
        confirmText: "Delete",
      });
      if (!confirmed) return;

      setDeletingId(row.id);
      try {
        await remove.mutateAsync(row.id);
        notify.success("Practice deleted.");
      } catch (error) {
        notify.error(
          userMessage(
            error,
            "The practice could not be deleted. Nothing was changed.",
          ),
        );
      } finally {
        setDeletingId(null);
      }
    },
    [currentPracticeId, remove],
  );

  const activeCount = rows.filter((row) => !row.inactive && row.valid).length;
  const inactiveCount = rows.filter((row) => row.inactive).length;

  return (
    <div className="sn-page">
      <PageHeader title="Practices">
        <button
          type="button"
          className="btn btn-outline-light d-flex align-items-center gap-2"
          onClick={() => list.refetch()}
          disabled={list.isFetching}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
        <button
          type="button"
          className="btn btn-primary d-flex align-items-center gap-2"
          onClick={openForm}
        >
          <Plus size={15} />
          New practice
        </button>
      </PageHeader>

      <div className="sn-stack">
        <section
          className={`sn-card prc-filter-card${filtersOpen ? " is-open" : ""}`}
          aria-labelledby="prc-filter-title"
        >
          <button
            type="button"
            className="prc-filter-card__toggle"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
            aria-controls="prc-filter-body"
          >
            <span className="prc-filter-card__title" id="prc-filter-title">
              Filters
            </span>
            <span className="prc-filter-card__meta">
              {hasFiltered || applied.inactive !== EMPTY_LIST_CRITERIA.inactive
                ? "Filters applied"
                : "All active practices"}
            </span>
            <ChevronDown
              size={18}
              className="prc-filter-card__chevron"
              aria-hidden="true"
            />
          </button>
          <div
            className="sn-card__body prc-filter-card__body"
            id="prc-filter-body"
            hidden={!filtersOpen}
          >
            <PracticeFilters
              draft={draft}
              onChange={changeFilters}
              onSubmit={() => {
                const same =
                  draft.id === applied.id &&
                  draft.name === applied.name &&
                  draft.inactive === applied.inactive;
                if (same) list.refetch();
                else setApplied({ ...draft });
              }}
              onReset={() => {
                setDraft(EMPTY_LIST_CRITERIA);
                setApplied(EMPTY_LIST_CRITERIA);
              }}
              loading={list.isFetching}
              resultCount={rows.length}
              hasFilters={
                hasFiltered || applied.inactive !== EMPTY_LIST_CRITERIA.inactive
              }
            />
          </div>
       
        </section>

        {list.error ? (
          <Alert tone="error">
            {userMessage(list.error, "The practice list could not be loaded.")}
          </Alert>
        ) : null}

        <section className="sn-card" aria-labelledby="prc-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="prc-results-title">
                Results
              </h2>
              <p className="sn-card__hint">
                {list.isLoading
                  ? "Loading…"
                  : hasFiltered
                    ? `${rows.length} matching · ${activeCount} active · ${inactiveCount} inactive`
                    : `${rows.length} shown · ${activeCount} active · ${inactiveCount} inactive`}
              </p>
            </div>
            <div className="d-flex gap-2" aria-hidden="true">
              <span className="sn-pill sn-pill--ok">Active</span>
              <span className="sn-pill sn-pill--muted">Inactive</span>
            </div>
          </div>

          <PracticeTable
            rows={rows}
            currentPracticeId={currentPracticeId}
            loading={list.isLoading}
            statusId={statusId}
            deletingId={deletingId}
            openingId={openingId}
            hasFiltered={hasFiltered}
            onEdit={openRecord}
            onToggleStatus={onToggleStatus}
            onDelete={onDelete}
          />
          <PracticePager
            page={page}
            loading={list.isLoading}
            fetching={list.isFetching}
            onPage={(pageNumber) =>
              setPaging((current) => ({ ...current, pageNumber }))
            }
            onPageSize={(pageSize) => setPaging({ pageNumber: 1, pageSize })}
          />
        </section>

      </div>

      {formOpen ? (
        <Dialog
          title={
            mode === "edit"
              ? `Edit ${editingRow?.name || "practice"}`
              : "New practice"
          }
          labelledBy="prc-dialog-title"
          onClose={closeForm}
          busy={saving}
          size="lg"
        >
          <PracticeForm
            mode={mode}
            record={editingRecord}
            dirty={dirty}
            values={values}
            errors={errors}
            openSections={openSections}
            onSectionToggle={toggleSection}
            onChange={change}
            onBlur={blur}
            onSubmit={submit}
            onCancel={closeForm}
            saving={saving}
          />
        </Dialog>
      ) : null}
    </div>
  );
}
