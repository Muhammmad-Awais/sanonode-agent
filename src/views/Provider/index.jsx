import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccordionSection, Alert, ConfirmDialog, Dialog, Icon, PageHeader, Pill } from '/src/components/sn'
import { useAuth } from '/src/context/AuthContext'
import ProviderFilters from './components/ProviderFilters'
import ProviderForm from './components/ProviderForm'
import ProviderTable from './components/ProviderTable'


// ── Custom Hooks (React Query only) ──
import { 
  useProvidersList, 
  usePracticeOptions, 
  useProvider, 
  useSaveProvider,
  useDeleteProvider 
} from '/src/query/hooks/useProviders'

import { responseLooksLikeError } from './providerApi'
import { notify } from '/src/utils/notifications'
import ProviderPager from './ProviderPager'
import './provider.css'


import {
  DEFAULTS, EMPTY_FILTERS, FORM_SECTIONS, LIMITS, STATUS_FILTERS,
  currentPracticeIdFromUser, denormalize, fullName, mapPracticeOptions, normalizeIncoming,
  providerFiltersForPractice, validate
} from './providerFormModel'

const DEFAULT_PROVIDER_PAGE_SIZE = 10


/* ═══════════════════════════════════════════
   MAIN
   ═══════════════════════════════════════════ */

export default function Provider() {
  const { user } = useAuth()
  const currentPracticeId = currentPracticeIdFromUser(user)
  const defaultFilters = useMemo(() => providerFiltersForPractice(currentPracticeId), [currentPracticeId])

 useEffect(() => {
        document.title = 'Provider - SanoNode Healthcare';
      }, [])

  const [view, setView] = useState('list')
  const [mode, setMode] = useState('create')
  const [editId, setEditId] = useState(null)

  const [form, setForm] = useState({ ...DEFAULTS })
  const [initialForm, setInitialForm] = useState({ ...DEFAULTS })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState(null)

  const [openSections, setOpenSections] = useState({ identity: true })
  const [submitAttempt, setSubmitAttempt] = useState(0)

  // Both applied and draft filters start at the user's active practice.
  const [filters, setFilters] = useState(() => providerFiltersForPractice(currentPracticeId))
  // Server paging is independent from draft/applied filters, matching Users.
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PROVIDER_PAGE_SIZE })
  // Draft state holds UI form inputs without auto-triggering API calls
  const [draft, setDraft] = useState(() => providerFiltersForPractice(currentPracticeId))
  const lastPracticeId = useRef(currentPracticeId)

  // If auth finishes loading after this page mounts, apply its current practice
  // only where the user has not already chosen a different filter.
  useEffect(() => {
    const nextId = Number(currentPracticeId) || 0
    const previousId = Number(lastPracticeId.current) || 0
    if (!nextId || nextId === previousId) return
    lastPracticeId.current = nextId
    const nextValue = String(nextId)
    const previousValue = previousId ? String(previousId) : ''
    setDraft(current => current.practiceId === previousValue ? { ...current, practiceId: nextValue } : current)
    setFilters(current => current.practiceId === previousValue ? { ...current, practiceId: nextValue } : current)
  }, [currentPracticeId])
  const [hasSearched, setHasSearched] = useState(false)
  const [filterAccordionOpen, setFilterAccordionOpen] = useState(false)

  const [confirm, setConfirm] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  /* ── Hooks fetching data ── */
  /* ONE read: getPracticeListAll() brings the whole practice list (page 1 of 100,
     plus any further page the API says exists). Nothing here pages on scroll, and
     nothing here fires a second request after mount. */
  const {
    practices: rawPractices = [],
    isLoading: practicesLoading,
    isError: practicesError
  } = usePracticeOptions()

  /* Name of the signed-in practice. The list normally contains it, so this is a
     safety net: it keeps the control from showing an empty value if the API ever
     leaves that practice out. */
  const currentPracticeName = useMemo(
    () =>
      user?.practiceName ??
      user?.defaultPracticeName ??
      user?.practice?.name ??
      user?.practice?.practiceName ??
      user?.practiceNameFromLogin ??
      '',
    [user]
  )

  const practiceOptions = useMemo(() => {
    const options = mapPracticeOptions(rawPractices)
    const currentId = String(currentPracticeId || '')
    if (!currentId) return options

    /* The list has it: the server's own name wins. */
    if (options.some(option => String(option.value) === currentId)) return options

    /* The API left it out: show the session's name rather than a blank control. */
    options.unshift({ value: currentId, label: currentPracticeName || `Practice #${currentId}` })
    return options
  }, [rawPractices, currentPracticeId, currentPracticeName])

  // Fetches one server page using the applied filters and page controls.
  const { rows: providersRaw, page, isLoading: listLoading, isFetching: listFetching, error: listError, refetch } =
    useProvidersList({ ...filters, ...paging })
  const providers = useMemo(() => (providersRaw || []).map(normalizeIncoming), [providersRaw])

  const { data: detailRes, isLoading: detailLoading, error: detailError } = useProvider(editId, {
    enabled: view === 'form' && editId != null,
  })

  useEffect(() => {
    if (view !== 'form' || mode !== 'edit' || !detailRes) return
    const raw = detailRes.normalized ?? detailRes.raw ?? detailRes
    const next = normalizeIncoming(raw)
    setForm(next)
    setInitialForm(next)
  }, [detailRes, view, mode])

  /* ── Save / Mutations Hooks ── */
  const saveMutation = useSaveProvider()
  const toggleStatusMutation = useSaveProvider()
  const deleteProviderMutation = useDeleteProvider()

  /* The server owns filtering and paging. Only sort the rows in the current page. */
  const sorted = useMemo(() => {
    const copy = [...providers]
    copy.sort((a, b) => fullName(a).localeCompare(fullName(b)))
    return copy
  }, [providers])

  const practiceName = useCallback(
    (id) => {
      if (id == null || id === '' || id === 0) return '—'
      const targetId = String(id)
      const hit = (rawPractices || []).find((p) => {
        const pVal = String(p?.id ?? p?.practiceId ?? p?.value ?? p?.Id ?? p?.PracticeId ?? '')
        return pVal === targetId
      })
      if (hit) {
        return hit.practiceName || hit.name || hit.label || hit.PracticeName || hit.Name || `N/A`
      }
      return `Practice #${id}`
    },
    [rawPractices],
  )

  /* ── Handlers ── */
  const backToList = useCallback(() => {
    setView('list')
    setMode('create')
    setEditId(null)
    setForm({ ...DEFAULTS })
    setInitialForm({ ...DEFAULTS })
    setErrors({})
    setBanner(null)
    setOpenSections({ identity: true })
  }, [])

  const openAdd = () => {
    setMode('create')
    setEditId(null)
    setForm({ ...DEFAULTS })
    setInitialForm({ ...DEFAULTS })
    setErrors({})
    setBanner(null)
    setOpenSections({ identity: true })
    setView('form')
  }

  const openEdit = (row) => {
    const id = row?.id ?? row?.Id
    if (!id) return
    setMode('edit')
    setEditId(id)
    const next = normalizeIncoming(row)
    setForm(next)
    setInitialForm(next)
    setErrors({})
    setBanner(null)
    setOpenSections({ identity: true })
    setView('form')
  }

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])

  const askCancel = () => {
    if (confirm || saveMutation.isPending) return
    if (!dirty) return backToList()
    setConfirm({
      title: 'Discard changes?',
      text: 'You have unsaved changes. Leaving will lose them.',
      confirmLabel: 'Discard',
      tone: 'warn',
      onConfirm: () => { setConfirm(null); backToList() },
    })
  }

 const askToggleStatus = (row) => {
  setConfirm({
    title: row.inactive ? 'Reactivate provider?' : 'Mark provider inactive?',
    text: row.inactive ? 'This provider will become available again.' : 'This provider will be hidden from active lists.',
    confirmLabel: row.inactive ? 'Reactivate' : 'Mark inactive',
    tone: 'warn',
    onConfirm: () => { 
      const base = normalizeIncoming(row)
      toggleStatusMutation.mutate(
        denormalize({ ...base, inactive: !base.inactive }),
        { 
          onSuccess: (response) => {
            const apiMessage =
              response?.message ||
              response?.Message ||
              response?.data?.message ||
              response?.data?.Message ||
              (typeof response === 'string' ? response : null) ||
              (base.inactive ? 'Provider reactivated.' : 'Provider marked inactive.')
            
            setBanner(null)
            notify.success(apiMessage)
            setConfirm(null)
          },
          onError: (err) => {
            const apiError =
              err?.serverMessage ||
              err?.response?.data?.message ||
              err?.response?.data?.Message ||
              err?.data?.message ||
              err?.message ||
              'Status update failed. Please try again.'
            
            setBanner({ tone: 'error', text: apiError })
            notify.error(apiError)
            setConfirm(null)
          }
        }
      ) 
    },
  })
}

  const askDeleteProvider = row => {
    if (!row?.id || deleteProviderMutation.isPending || saveMutation.isPending) return
    setDeleteTarget(row)
  }

  const confirmDeleteProvider = () => {
    if (!deleteTarget || deleteProviderMutation.isPending) return
    const target = deleteTarget
    deleteProviderMutation.mutate(target, {
      onSuccess: response => {
        const businessError = responseLooksLikeError(response)
        if (businessError) {
          setBanner({ tone: 'error', text: businessError })
          notify.error(businessError)
          setDeleteTarget(null)
          return
        }
        const message = response?.message || response?.Message || response?.data?.message || response?.data?.Message || `Provider ${target.id} deleted.`
        if (page && Number(page.totalRecords) > 0) {
          const pageSize = Math.max(1, Number(page.pageSize) || DEFAULT_PROVIDER_PAGE_SIZE)
          const pagesAfterDelete = Math.max(1, Math.ceil((Number(page.totalRecords) - 1) / pageSize))
          setPaging(current => current.pageNumber > pagesAfterDelete ? { ...current, pageNumber: pagesAfterDelete } : current)
        }
        setBanner(null)
        notify.success(message)
        setDeleteTarget(null)
      },
      onError: error => {
        const message = error?.serverMessage || error?.message || 'Provider could not be deleted. Please try again.'
        setBanner({ tone: 'error', text: message })
        notify.error(message)
        setDeleteTarget(null)
      },
    })
  }

  const handleChange = (name, value) => {
    setForm((p) => ({ ...p, [name]: value }))
    setErrors((p) => {
      if (!p[name]) return p
      const n = { ...p }
      delete n[name]
      return n
    })
  }

 const handleSubmit = () => {
  if (saveMutation.isPending || detailLoading || (mode === 'edit' && (!detailRes || detailError))) return
  const v = validate(form)
  setErrors(v)
  setSubmitAttempt((n) => n + 1)
  if (Object.keys(v).length) return
  setBanner(null)
  
  saveMutation.mutate(denormalize(form), {
    onSuccess: (response) => {
      /* HTTP 200 whose body is an error sentence ("Same Provider already
         exists.") is NOT a save — keep the form open and show it in red. */
      const businessError = responseLooksLikeError(response)
      if (businessError) {
        setBanner({ tone: 'error', text: businessError })
        notify.error(businessError)
        return
      }

      const apiMessage =
        response?.message ||
        response?.Message ||
        response?.data?.message ||
        response?.data?.Message ||
        (typeof response === 'string' ? response : null) ||
        (mode === 'create' ? 'Provider saved.' : 'Provider updated.')

      backToList()
      notify.success(apiMessage)
    },
    onError: (err) => {
      /* The API's own reason first (ProviderApiError.serverMessage), e.g.
         "Same Provider already exists." — then generic fallbacks. */
      const apiError =
        err?.serverMessage ||
        err?.response?.data?.message ||
        err?.response?.data?.Message ||
        err?.data?.message ||
        err?.message ||
        'Save failed. Please try again.'

      setBanner({ tone: 'error', text: apiError })
      notify.error(apiError) // same message as a toast alert
    }
  })
}

  const errorCount = Object.keys(errors).length

  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt || !errorCount) return
    handledAttempt.current = submitAttempt
    for (const sec of FORM_SECTIONS) {
      const first = sec.fields.find((f) => errors[f.name])
      if (first) {
        setOpenSections((p) => ({ ...p, [sec.key]: true }))
        requestAnimationFrame(() => {
          document.getElementById(`prov-field-${first.name}`)?.focus()
        })
        return
      }
    }
  }, [submitAttempt, errors, errorCount])

  const defaultPracticeValue = currentPracticeId ? String(currentPracticeId) : ''
  const draftEmpty =
    !draft.id && !draft.fullName && !draft.nPI &&
    String(draft.practiceId ?? '') === defaultPracticeValue && draft.status === 'active'

  /* ═══════════════════════════════════════════
     FORM VIEW
     ═══════════════════════════════════════════ */
  /* the form's controls are disabled while saving, while the record loads and
     until an edit has something real to edit */
  const formDisabled = saveMutation.isPending || detailLoading || (mode === 'edit' && (!detailRes || !!detailError))

  /* filters are submitted explicitly; a new search always starts on page 1 */
  const submitFilters = () => {
    const unchanged = JSON.stringify(draft) === JSON.stringify(filters)
    if (!unchanged) setFilters({ ...draft })
    if (paging.pageNumber !== 1) setPaging(current => ({ ...current, pageNumber: 1 }))
    else if (unchanged) refetch()
    setHasSearched(true)
  }

  const clearFilters = () => {
    setDraft({ ...defaultFilters })
    setFilters({ ...defaultFilters })
    setPaging(current => ({ ...current, pageNumber: 1 }))
    setHasSearched(false)
  }

  const providerForm = view === 'form' ? (
    <Dialog title={mode === 'create' ? 'New provider' : 'Edit provider'}
      onClose={askCancel} busy={saveMutation.isPending || !!confirm} size="xl"
      panelClassName="sn-dialog__panel--provider" labelledBy="prov-dialog-title">
      <ProviderForm
        mode={mode}
        editId={editId}
        sections={FORM_SECTIONS}
        form={form}
        errors={errors}
        openSections={openSections}
        onToggleSection={(key, isOpen) => setOpenSections((p) => ({ ...p, [key]: !isOpen }))}
        onChange={handleChange}
        onSubmit={handleSubmit}
        onCancel={askCancel}
        onReset={() => { setForm(initialForm); setErrors({}) }}
        banner={banner}
        dirty={dirty}
        saving={saveMutation.isPending}
        disabled={formDisabled}
        detailLoading={detailLoading}
        detailError={detailError}
        practiceOptions={practiceOptions}
        practicesLoading={practicesLoading}
        practicesError={practicesError}
      />
    </Dialog>
  ) : null

  /* ═══════════════════════════════════════════
     LIST VIEW
     ═══════════════════════════════════════════ */
  return (
    <div className="sn-page sn-prov">
      <PageHeader title="Providers">
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => refetch()} disabled={listLoading}>
          <Icon icon="refresh" size={15} /> Refresh
        </button>
        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openAdd}>
          <Icon icon="plus" size={15} /> Add provider
        </button>
      </PageHeader>

      <div className="sn-stack">
      <AccordionSection
        id="provider-search-filters"
        idPrefix="prov-filter-accordion"
        index={0}
        title="Filters"
        open={filterAccordionOpen}
        onToggle={() => setFilterAccordionOpen(open => !open)}
      >
        <ProviderFilters
          draft={draft}
          onChange={setDraft}
          onSubmit={submitFilters}
          onReset={clearFilters}
          loading={listLoading}
          draftEmpty={draftEmpty}
          statusOptions={STATUS_FILTERS}
          npiMaxLength={LIMITS.NPI_DIGITS}
          practiceOptions={practiceOptions}
          practicesLoading={practicesLoading}
        />
      </AccordionSection>

      {listError ? <Alert tone="error">Failed to load providers. Please refresh.</Alert> : null}
      {banner && view === 'list' ? <Alert tone={banner.tone}>{banner.text}</Alert> : null}

      <section className="sn-card" aria-labelledby="prov-results-title">
        <div className="sn-card__head">
          <div><h2 className="sn-card__title" id="prov-results-title">Providers</h2></div>
          <div className="d-flex align-items-center gap-2">
            {page?.totalRecords ? <Pill tone="info">{`${page.totalRecords} total`}</Pill> : null}
            {providers.some(row => row.inactive) ? <Pill tone="muted">{`${providers.filter(row => row.inactive).length} inactive on this page`}</Pill> : null}
          </div>
        </div>
        <ProviderTable rows={sorted} loading={listLoading} hasSearched={hasSearched}
          onOpen={openEdit} onToggleStatus={askToggleStatus} onDeleteProvider={askDeleteProvider}
          statusBusy={toggleStatusMutation.isPending} deleteBusy={deleteProviderMutation.isPending} practiceName={practiceName} />
        <ProviderPager
          page={page}
          loading={listLoading}
          fetching={listFetching}
          onPage={pageNumber => setPaging(current => ({ ...current, pageNumber }))}
          onPageSize={pageSize => setPaging({ pageNumber: 1, pageSize })}
        />
      </section>
      </div>

      {providerForm}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        text={confirm?.text}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone}
        busy={toggleStatusMutation.isPending}
        onConfirm={() => confirm?.onConfirm?.()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={!!deleteTarget}
        idPrefix="prov-delete-confirm"
        title="Delete provider?"
        text={deleteTarget ? `Do you want to delete ${fullName(deleteTarget)} permanently?` : ''}
        confirmLabel="Delete provider"
        busyLabel="Deleting…"
        tone="danger"
        busy={deleteProviderMutation.isPending}
        onConfirm={confirmDeleteProvider}
        onCancel={() => { if (!deleteProviderMutation.isPending) setDeleteTarget(null) }}
      />
    </div>
  )
}