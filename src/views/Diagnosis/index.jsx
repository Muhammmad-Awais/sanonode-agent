import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, RefreshCw } from 'react-feather'

import { Alert, ConfirmDialog, Dialog, PageHeader, Pill } from '../../components/sn'
import { useDiagnosisList, useDiagnosisRecord, useSaveDiagnosis, useSetDiagnosisStatus } from '../../query/hooks/useDiagnosis'
import { getErrorMessage, notify } from '../../utils/notifications'
import DiagnosisFilters from './components/DiagnosisFilters'
import DiagnosisForm from './components/DiagnosisForm'
import DiagnosisPager from './components/DiagnosisPager'
import DiagnosisTable from './components/DiagnosisTable'
import { EMPTY_FILTERS, asRows, buildSavePayload, emptyRecord, hasFilters, toFormValues, trimFieldValue, validateDiagnosis, validateField } from './diagnosisHelpers'
import './diagnosis.css'

/**
 * Diagnosis — list / search / add / edit / deactivate ICD codes.
 * Same page anatomy as Insurance and Claims: header → filters card →
 * results card → form dialog. Ids start with `dx-`.
 */
/* The API answers 10 rows per page; the footer offers 10 / 50 / 100. */
const DEFAULT_PAGE_SIZE = 10

export default function Diagnosis() {

 useEffect(() => {
        document.title = 'Diagnosis - SanoNode Healthcare';
      }, [])

  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)

  /* The current page is part of the query. `all` mode asks the server for it;
     search / patient mode slice an already-fetched set, so paging there costs
     no request. Either way `list.page` describes the page the table shows. */
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE })
  const list = useDiagnosisList({ ...filters, ...paging })
  /* `asRows` — never `rows.filter` on something that is not an array. A page
     object, an `{ data: [] }` wrapper or a hook that has not been swapped yet
     must degrade to an empty list, not crash the screen. */
  const rows = list.error ? [] : asRows(list.rows)
  /* The server's own counts in `all` mode, the sliced counts otherwise. */
  const page = list.page

  const runSearch = () => {
    const next = { ...draft }
    if (JSON.stringify(next) === JSON.stringify(filters)) return list.refetch()
    setFilters(next)
    setPaging(current => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }))
  }
  const clearSearch = () => {
    setDraft(EMPTY_FILTERS)
    setFilters(EMPTY_FILTERS)
    setPaging(current => (current.pageNumber === 1 ? current : { ...current, pageNumber: 1 }))
  }

  /* ------------------------------ form ------------------------------ */
  const [formOpen, setFormOpen] = useState(false)
  const [mode, setMode] = useState('create')
  const [recordId, setRecordId] = useState(0)
  const [values, setValues] = useState(null)
  const [baseline, setBaseline] = useState('')
  const [errors, setErrors] = useState({})
  const [formBanner, setFormBanner] = useState(null)
  const [submitAttempt, setSubmitAttempt] = useState(0)
  const [discardAsk, setDiscardAsk] = useState(false)
  const [statusAsk, setStatusAsk] = useState(null)

  const editingId = formOpen && mode === 'edit' ? recordId : null
  const record = useDiagnosisRecord(editingId)
  const save = useSaveDiagnosis()
  const setStatus = useSetDiagnosisStatus()

  const valuesRef = useRef(values)
  valuesRef.current = values

  useEffect(() => {
    if (!editingId) return
    if (record.record && values === null) {
      const next = toFormValues(record.record)
      setValues(next)
      setBaseline(JSON.stringify(next))
      return
    }
    if (record.error) setFormBanner({ tone: 'error', text: getErrorMessage(record.error, 'The diagnosis could not be loaded.') })
  }, [editingId, record.record, record.error, values])

  const resetFormState = () => {
    setErrors({})
    setFormBanner(null)
    setSubmitAttempt(0)
  }
  const openCreate = () => {
    const blank = emptyRecord()
    setMode('create')
    setRecordId(0)
    setValues(blank)
    setBaseline(JSON.stringify(blank))
    resetFormState()
    setFormOpen(true)
  }
  const openEdit = row => {
    setMode('edit')
    setRecordId(row.id)
    setValues(null)
    setBaseline('')
    resetFormState()
    setFormOpen(true)
  }
  const closeForm = () => {
    setFormOpen(false)
    setValues(null)
    setBaseline('')
    setRecordId(0)
    resetFormState()
  }

  const dirty = useMemo(() => Boolean(values) && JSON.stringify(values) !== baseline, [values, baseline])
  const requestClose = () => {
    if (!dirty) return closeForm()
    setDiscardAsk(true)
  }

  const handleChange = (name, value) => {
    const current = valuesRef.current
    if (!current) return
    const next = { ...current, [name]: value }
    valuesRef.current = next
    setValues(next)
    setErrors(previous => {
      if (!previous[name]) return previous
      const message = validateField(name, next)
      const updated = { ...previous }
      if (message) updated[name] = message
      else delete updated[name]
      return updated
    })
  }
  const handleBlur = name => {
    const current = valuesRef.current
    if (!current) return
    const tidied = trimFieldValue(name, current[name])
    const next = tidied === current[name] ? current : { ...current, [name]: tidied }
    if (next !== current) {
      valuesRef.current = next
      setValues(next)
    }
    const message = validateField(name, next)
    setErrors(previous => {
      const updated = { ...previous }
      if (message) updated[name] = message
      else delete updated[name]
      return updated
    })
  }
  const handleReset = () => {
    if (!values) return
    const restored = mode === 'edit' ? JSON.parse(baseline || '{}') : emptyRecord()
    valuesRef.current = restored
    setValues(restored)
    resetFormState()
  }

  const submit = async () => {
    if (!values || save.isPending) return
    const result = validateDiagnosis(values)
    if (result.count > 0) {
      setErrors(result.errors)
      setSubmitAttempt(attempt => attempt + 1)
      setFormBanner(null)
      notify.error('Please fix the highlighted fields before saving.')
      return
    }
    setErrors({})
    setFormBanner(null)
    try {
      await save.mutateAsync(buildSavePayload(values, { id: mode === 'edit' ? recordId : 0 }))
      notify.success(mode === 'create' ? 'Diagnosis added.' : 'Diagnosis updated.')
      closeForm()
    } catch (error) {
      const text = getErrorMessage(error, 'The diagnosis could not be saved.')
      setFormBanner({ tone: 'error', text })
      notify.error(text)
    }
  }

  const confirmStatus = async () => {
    const row = statusAsk
    setStatusAsk(null)
    if (!row) return
    try {
      await setStatus.mutateAsync({ id: row.id, active: !row.active })
      notify.success(row.active ? 'Diagnosis deactivated.' : 'Diagnosis reactivated.')
    } catch (error) {
      notify.error(getErrorMessage(error, 'The status could not be changed.'))
    }
  }

  /* ----------------------------- derived ---------------------------- */
  /* `total` is the count for the WHOLE result, not the rows on screen: in `all`
     mode it is totalRecords from the server, in search/patient mode the length
     of the fetched set. */
  const stats = useMemo(() => {
    const total = Number(page?.totalRecords ?? 0)
    const inactive = asRows(rows).filter(row => row && row.active === false).length
    return { total, inactive, active: total - inactive }
  }, [rows, page])
  const filtered = hasFilters(filters)

  return (
    <div className="sn-page dx-page">
      <PageHeader title="Diagnosis">
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => list.refetch()} disabled={list.isFetching || save.isPending}>
          <RefreshCw size={15} />
          Refresh
        </button>
        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openCreate}>
          <Plus size={15} />
          New diagnosis
        </button>
      </PageHeader>

      <div className="sn-stack">
       <details className="sn-card dx-filter-accordion">
  <summary className="sn-card__head dx-filter-accordion__summary">
    <span className="sn-card__title">Filters</span>
    <span className="dx-filter-accordion__icon" aria-hidden="true" />
  </summary>

  <div className="sn-card__body">
    <DiagnosisFilters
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

        {list.error ? <Alert tone="error">{getErrorMessage(list.error, 'The diagnosis list could not be loaded.')}</Alert> : null}

        <section className="sn-card" aria-labelledby="dx-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="dx-results-title">
                Diagnosis codes
              </h2>
            </div>
          
          </div>
          <DiagnosisTable rows={rows} loading={list.isLoading} filtered={filtered} hasRows={stats.total > 0} onEdit={openEdit} onToggleStatus={row => setStatusAsk(row)} />

          <DiagnosisPager
            page={page}
            loading={list.isLoading}
            fetching={list.isFetching}
            onPage={pageNumber => setPaging(current => ({ ...current, pageNumber }))}
            onPageSize={pageSize => setPaging({ pageNumber: 1, pageSize })}
          />
        </section>

      </div>

      {formOpen ? (
        <Dialog title={mode === 'create' ? 'New diagnosis' : 'Edit diagnosis'} labelledBy="dx-dialog-title" onClose={requestClose} busy={save.isPending} size="lg">
          <DiagnosisForm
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
          setDiscardAsk(false)
          closeForm()
        }}
        onCancel={() => setDiscardAsk(false)}
        idPrefix="dx-discard"
      />

      <ConfirmDialog
        open={Boolean(statusAsk)}
        title={statusAsk?.active ? 'Deactivate this diagnosis?' : 'Reactivate this diagnosis?'}
        text={statusAsk?.active ? `${statusAsk.code} stays on record but can no longer be picked on a claim.` : `${statusAsk?.code || ''} becomes selectable on claims again.`}
        confirmLabel={statusAsk?.active ? 'Deactivate' : 'Reactivate'}
        cancelLabel="Cancel"
        tone={statusAsk?.active ? 'danger' : 'warn'}
        onConfirm={confirmStatus}
        onCancel={() => setStatusAsk(null)}
        idPrefix="dx-status"
      />
    </div>
  )
}
