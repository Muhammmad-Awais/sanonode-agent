import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Form } from 'react-bootstrap'
import { Edit2, Trash2 } from 'react-feather'

// ── UI Components (Claims style) ──
import { Alert, ConfirmDialog, Dialog, Icon, Pill, Field, FiltersBar, FormGrid, AccordionSection } from '/src/components/sn'
import HkDataTable from '../../components/@hk-data-table'
import HkTooltip from '../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../components/sn/PrimaryCell'

// ── Validation Helpers ──
import { email as validateEmail } from '/src/utils/validation'

// ── Toasts ──
import { notify } from '/src/utils/notifications'

// ── API (delete only; the list and save calls go through React Query hooks) ──
import { deleteFacility } from './facilitiesApi'
import FacilitiesPager from './FacilitiesPager'

// ── Custom Hooks (React Query) ──
import { 
  useFacilitiesList, 
  usePracticeOptions, 
  useFacility, 
  useSaveFacility 
} from '/src/query/hooks/useFacilities'

import './facility.css'

/* ═══════════════════════════════════════════
   OPTIONS & CONSTANTS
   ═══════════════════════════════════════════ */

const FACILITY_TYPE = [
  { value: 'Clinic', label: 'Clinic' },
  { value: 'Hospital', label: 'Hospital' },
  { value: 'Pharmacy', label: 'Pharmacy' },
  { value: 'Lab', label: 'Lab' },
]

const STATES = [
  { value: 'AL', label: 'Alabama' }, { value: 'AK', label: 'Alaska' },
  { value: 'AZ', label: 'Arizona' }, { value: 'AR', label: 'Arkansas' },
  { value: 'CA', label: 'California' }, { value: 'CO', label: 'Colorado' },
  { value: 'CT', label: 'Connecticut' }, { value: 'DE', label: 'Delaware' },
  { value: 'FL', label: 'Florida' }, { value: 'GA', label: 'Georgia' },
  { value: 'HI', label: 'Hawaii' }, { value: 'ID', label: 'Idaho' },
  { value: 'IL', label: 'Illinois' }, { value: 'IN', label: 'Indiana' },
  { value: 'IA', label: 'Iowa' }, { value: 'KS', label: 'Kansas' },
  { value: 'KY', label: 'Kentucky' }, { value: 'LA', label: 'Louisiana' },
  { value: 'ME', label: 'Maine' }, { value: 'MD', label: 'Maryland' },
  { value: 'MA', label: 'Massachusetts' }, { value: 'MI', label: 'Michigan' },
  { value: 'MN', label: 'Minnesota' }, { value: 'MS', label: 'Mississippi' },
  { value: 'MO', label: 'Missouri' }, { value: 'MT', label: 'Montana' },
  { value: 'NE', label: 'Nebraska' }, { value: 'NV', label: 'Nevada' },
  { value: 'NH', label: 'New Hampshire' }, { value: 'NJ', label: 'New Jersey' },
  { value: 'NM', label: 'New Mexico' }, { value: 'NY', label: 'New York' },
  { value: 'NC', label: 'North Carolina' }, { value: 'ND', label: 'North Dakota' },
  { value: 'OH', label: 'Ohio' }, { value: 'OK', label: 'Oklahoma' },
  { value: 'OR', label: 'Oregon' }, { value: 'PA', label: 'Pennsylvania' },
  { value: 'RI', label: 'Rhode Island' }, { value: 'SC', label: 'South Carolina' },
  { value: 'SD', label: 'South Dakota' }, { value: 'TN', label: 'Tennessee' },
  { value: 'TX', label: 'Texas' }, { value: 'UT', label: 'Utah' },
  { value: 'VT', label: 'Vermont' }, { value: 'VA', label: 'Virginia' },
  { value: 'WA', label: 'Washington' }, { value: 'WV', label: 'West Virginia' },
  { value: 'WI', label: 'Wisconsin' }, { value: 'WY', label: 'Wyoming' },
]

const DEFAULTS = {
  id: 0,
  practiceId: 0,
  name: '',
  shortName: '',
  type: '',
  phoneNo: '',
  fax: '',
  emailAddress: '',
  address: '',
  city: '',
  state: '',
  zipCode: '',
  defaultPOS: '',
  defaultFacility: '',
  npi: '',
}

const EMPTY_FILTERS = {
  id: '',
  name: '',
  npi: '',
  practiceId: '',
}

/* The API answers 10 rows per page; the footer offers 10 / 50 / 100. */
const DEFAULT_PAGE_SIZE = 10

/* ── the filter row is OFF until the endpoint can filter ──────────────────
   GET /Facilities/getFacilities declares `pageNumber` and `pageSize` and
   nothing else. With paging on the server, a client-side filter would only
   search the 10 rows currently loaded and report "no match" for a facility
   that is simply on page 3 — so the row stays hidden rather than lying.

   Flip this to `true` once the endpoint accepts name / id / npi / practiceId;
   every field, the draft state and the filtering below are still intact. */
const FILTERS_ENABLED = false

/* ── Accordion sections ── */
const FORM_SECTIONS = [
  {
    key: 'basic',
    title: 'Basic Information',
    fields: [
      { name: 'name', label: 'Facility Name', type: 'text', required: true, placeholder: 'Enter Facility Name' },
      { name: 'shortName', label: 'Short Name', type: 'text', placeholder: 'Enter Short Name' },
      { name: 'type', label: 'Type', type: 'select', options: FACILITY_TYPE },
      { name: 'npi', label: 'NPI', type: 'text', digitsOnly: true, maxLength: 10, placeholder: 'Enter 10-digit NPI' },
      { name: 'defaultPOS', label: 'Default POS', type: 'text', placeholder: 'Enter Default POS' },
      { name: 'defaultFacility', label: 'Default Facility', type: 'text', placeholder: 'Enter Default Facility' },
    ],
  },
  {
    key: 'contact',
    title: 'Contact Details',
    fields: [
      { name: 'phoneNo', label: 'Phone Number', type: 'tel', placeholder: 'Enter Phone Number' },
      { name: 'fax', label: 'Fax', type: 'tel', placeholder: 'Enter Fax' },
      { name: 'emailAddress', label: 'Email Address', type: 'email', placeholder: 'Enter Email Address' },
    ],
  },
  {
    key: 'address',
    title: 'Address',
    fields: [
      { name: 'address', label: 'Address', type: 'text', placeholder: 'Enter Street Address' },
      { name: 'city', label: 'City', type: 'text', placeholder: 'Enter City' },
      { name: 'state', label: 'State', type: 'select', options: STATES },
      { name: 'zipCode', label: 'ZIP Code', type: 'text', digitsOnly: true, maxLength: 5, placeholder: 'Enter 5-digit ZIP' },
    ],
  },
]

/* ═══════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════ */

const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '')

const formatPhone = (v) => {
  const d = onlyDigits(v)
  if (d.length !== 10) return v || '—'
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

function mapPracticeOptions(list) {
  return (list || [])
    .map((p) => {
      const value = p?.value ?? p?.id ?? p?.practiceId ?? p?.Id ?? p?.PracticeId
      const label = p?.label ?? p?.practiceName ?? p?.name ?? p?.PracticeName ?? p?.Name ?? (value != null ? `Practice #${value}` : '')
      if (value == null || value === '') return null
      return { value: String(value), label: String(label) }
    })
    .filter(Boolean)
}

function validate(f) {
  const e = {}
  if (!f.name?.trim()) e.name = 'Facility name is required'

  const emailMsg = validateEmail(f.emailAddress, 'Email Address')
  if (emailMsg) e.emailAddress = emailMsg

  return e
}

function denormalize(f) {
  return {
    id: Number(f.id) || 0,
    practiceId: Number(f.practiceId) || 0,
    name: (f.name || '').trim(),
    shortName: (f.shortName || '').trim(),
    type: f.type || '',
    phoneNo: onlyDigits(f.phoneNo),
    fax: onlyDigits(f.fax),
    emailAddress: (f.emailAddress || '').trim(),
    address: (f.address || '').trim(),
    city: (f.city || '').trim(),
    state: f.state || '',
    zipCode: onlyDigits(f.zipCode),
    defaultPOS: (f.defaultPOS || '').trim(),
    defaultFacility: (f.defaultFacility || '').trim(),
    npi: onlyDigits(f.npi),
  }
}

function normalizeIncoming(raw = {}) {
  return {
    ...DEFAULTS,
    id: raw.id ?? raw.Id ?? 0,
    practiceId: raw.practiceId ?? raw.PracticeId ?? 0,
    name: raw.name ?? raw.Name ?? '',
    shortName: raw.shortName ?? raw.ShortName ?? '',
    type: raw.type ?? raw.Type ?? '',
    phoneNo: raw.phoneNo ?? raw.PhoneNo ?? '',
    fax: raw.fax ?? raw.Fax ?? '',
    emailAddress: raw.emailAddress ?? raw.EmailAddress ?? '',
    address: raw.address ?? raw.Address ?? '',
    city: raw.city ?? raw.City ?? '',
    state: raw.state ?? raw.State ?? '',
    zipCode: raw.zipCode ?? raw.ZipCode ?? '',
    defaultPOS: raw.defaultPOS ?? raw.DefaultPOS ?? '',
    defaultFacility: raw.defaultFacility ?? raw.DefaultFacility ?? '',
    npi: raw.npi ?? raw.NPI ?? '',
  }
}

/* ═══════════════════════════════════════════
   MAIN
   ═══════════════════════════════════════════ */

export default function Facility() {

   useEffect(() => {
        document.title = 'Facilities - SanoNode Healthcare';
      }, [])


  const [formOpen, setFormOpen] = useState(false)
  const [mode, setMode] = useState('create')
  const [editId, setEditId] = useState(null)

  const [form, setForm] = useState({ ...DEFAULTS })
  const [initialForm, setInitialForm] = useState({ ...DEFAULTS })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState(null)

  const [openSections, setOpenSections] = useState({ basic: true })
  const [submitAttempt, setSubmitAttempt] = useState(0)

  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [hasSearched, setHasSearched] = useState(false)

  const [confirm, setConfirm] = useState(null)

  /* ── Hooks fetching data ── */
  const { practices: rawPractices = [], isLoading: practicesLoading, isError: practicesError } = usePracticeOptions()
  const practiceOptions = useMemo(() => mapPracticeOptions(rawPractices), [rawPractices])

  /* The server pages the register: the current page is part of the query, so
     Next / Prev is a real request and paging back paints from cache. */
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE })
  const {
    rows: facilitiesRaw,
    page,
    isLoading: listLoading,
    isFetching: listFetching,
    error: listError,
    refetch,
  } = useFacilitiesList(paging)

  /* A failed list load is news, not layout: it goes to a toast instead of an
     inline Alert, so it does not push the register down and reappear on every
     render. The ref keeps one toast per error — a re-render must not re-fire it,
     while a fresh failure after a retry must. */
  const announcedListError = useRef(null)
  useEffect(() => {
    if (!listError) {
      announcedListError.current = null
      return
    }
    if (announcedListError.current === listError) return
    announcedListError.current = listError
    notify.error(listError?.message || 'Failed to load facilities. Please refresh.')
  }, [listError])

  const facilities = useMemo(() => (facilitiesRaw || []).map(normalizeIncoming), [facilitiesRaw])

  const { data: detailRes, isLoading: detailLoading } = useFacility(editId, {
    enabled: formOpen && editId != null,
  })

  useEffect(() => {
    if (!detailRes) return
    const raw = detailRes.normalized ?? detailRes.raw ?? detailRes
    const next = normalizeIncoming(raw)
    setForm(next)
    setInitialForm(next)
  }, [detailRes])

  /* ── Save / delete ── */
  const saveMutation = useSaveFacility()

  /* Delete is not a React Query hook yet — DELETEFACILITY is its own endpoint
     (POST /Facilities/deleteFacility with `{ id }`), so it is called directly
     and the list is refetched. Nothing else on the page changes shape. */
  const [deletingId, setDeletingId] = useState(null)

  /* ── Client-side filtering logic ── */
  const filtered = useMemo(() => {
    let rows = facilities || []
    if (filters.id) rows = rows.filter((r) => String(r.id) === String(filters.id))
    if (filters.npi) rows = rows.filter((r) => onlyDigits(r.npi).includes(onlyDigits(filters.npi)))
    if (filters.name) {
      const q = filters.name.toLowerCase()
      rows = rows.filter((r) => (r.name || '').toLowerCase().includes(q))
    }
    if (filters.practiceId) {
      rows = rows.filter((r) => String(r.practiceId) === String(filters.practiceId))
    }

    return rows
  }, [facilities, filters])

  const sorted = useMemo(() => {
    const copy = [...filtered]
    copy.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    return copy
  }, [filtered])

  const practiceName = useCallback(
    (id) => {
      if (id == null || id === '' || id === 0) return '—'
      const targetId = String(id)
      const hit = (rawPractices || []).find((p) => {
        const pVal = String(p?.id ?? p?.practiceId ?? p?.value ?? p?.Id ?? p?.PracticeId ?? '')
        return pVal === targetId
      })
      if (hit) return hit.practiceName || hit.name || hit.label || `Practice #${id}`
      return `Practice #${id}`
    },
    [rawPractices],
  )

  /* ── Handlers ── */
  const closeForm = useCallback(() => {
    setFormOpen(false)
    setMode('create')
    setEditId(null)
    setForm({ ...DEFAULTS })
    setInitialForm({ ...DEFAULTS })
    setErrors({})
    setBanner(null)
    setOpenSections({ basic: true })
  }, [])

  const openAdd = () => {
    setMode('create')
    setEditId(null)
    setForm({ ...DEFAULTS })
    setInitialForm({ ...DEFAULTS })
    setErrors({})
    setBanner(null)
    setOpenSections({ basic: true })
    setFormOpen(true)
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
    setOpenSections({ basic: true })
    setFormOpen(true)
  }

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])

  const requestClose = () => {
    if (!dirty) return closeForm()
    setConfirm({
      title: 'Discard changes?',
      text: 'You have unsaved changes. Leaving will lose them.',
      confirmLabel: 'Discard',
      tone: 'warn',
      onConfirm: () => { setConfirm(null); closeForm() },
    })
  }

  const handleDelete = async (row) => {
    if (!row?.id) return
    setDeletingId(row.id)
    try {
      await deleteFacility(row.id)
      setConfirm(null)
      notify.success('Facility deleted.')
      /* Removing the only row of the last page would leave it blank — step back
         one page instead of stranding the user on an empty register. */
      if (page && Number(page.totalRecords) > 0) {
        const size = Math.max(1, Number(page.pageSize) || DEFAULT_PAGE_SIZE)
        const pagesAfterDelete = Math.max(1, Math.ceil((Number(page.totalRecords) - 1) / size))
        setPaging((current) =>
          current.pageNumber > pagesAfterDelete
            ? { ...current, pageNumber: pagesAfterDelete }
            : current,
        )
      }
      await Promise.resolve(refetch?.())
    } catch (error) {
      setConfirm(null)
      /* Toast, not an inline alert: a failed delete is transient news, and an
         Alert above the table would also shift the whole register down. */
      notify.error(error?.message || 'The facility could not be deleted. Please try again.')
    } finally {
      setDeletingId(null)
    }
  }

  const askDelete = (row) => {
    if (!row?.id) return
    setConfirm({
      title: 'Delete this facility?',
      text: `${row.name || 'This facility'} will be removed. This cannot be undone.`,
      confirmLabel: 'Delete',
      tone: 'danger',
      onConfirm: () => handleDelete(row),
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
    const v = validate(form)
    setErrors(v)
    setSubmitAttempt((n) => n + 1)
    if (Object.keys(v).length) return
    setBanner(null)
    
    saveMutation.mutate(denormalize(form), {
      onSuccess: () => {
        setBanner({ tone: 'ok', text: mode === 'create' ? 'Facility saved.' : 'Facility updated.' })
        setTimeout(() => closeForm(), 400)
      },
      onError: (err) => {
        setBanner({ tone: 'error', text: err?.message || 'Save failed. Please try again.' })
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

  const draftEmpty = !draft.id && !draft.name && !draft.npi && !draft.practiceId

  /* Counts the filters actually APPLIED to the table, not the draft. */
  const activeFilterCount = useMemo(
    () =>
      ['id', 'name', 'npi', 'practiceId'].filter((key) => filters[key]).length,
    [filters]
  )

  /* ═══════════════════════════════════════════
     HkDataTable Columns & Rows
     ═══════════════════════════════════════════ */
  const rowById = useMemo(() => new Map(sorted.map(row => [row.id, row])), [sorted])

  /* `id` and `name` are two columns now, so each carries its own value. */
  const rowData = useMemo(() => sorted.map(row => ({
    id: row.id,
    name: row.id,
    npi: row.npi || '—',
    phoneNo: row.phoneNo ? formatPhone(row.phoneNo) : '—',
    practice: practiceName(row.practiceId),
    type: row.type || '—',
    actions: row.id
  })), [sorted, practiceName])

  const columns = useMemo(() => [
    {
      accessor: 'id',
      title: 'ID',
      sort: true,
      className: 'fac-col--id',
      tdClasses: 'fac-col--id',
      cellFormatter: (id) => <span className="sn-num">{id ?? '—'}</span>
    },
    {
      accessor: 'name',
      title: 'Facility Name',
      sort: true,
      /* NO `sn-col--primary` here. That class is the theme's "highlight the
         primary column" treatment and it tints the whole cell, which is what
         made FACILITY NAME stand out from its neighbours. The chip look comes
         from PrimaryCell itself. */
      cellFormatter: (id) => {
        const safeRow = rowById.get(id);
        return (
          <PrimaryCell onClick={() => openEdit(safeRow)} title="Open this facility">
            <span className="fw-semibold text-high-em">{safeRow?.name || '—'}</span>
          </PrimaryCell>
        )
      }
    },
    { accessor: 'npi', title: 'NPI', sort: true, cellFormatter: (v) => v || '—' },
    { accessor: 'phoneNo', title: 'Phone', sort: true, cellFormatter: (v) => v || '—' },
    { accessor: 'practice', title: 'Practice', sort: true },
    { accessor: 'type', title: 'Type', sort: true, cellFormatter: (v) => v || '—' },

    {
      accessor: 'actions',
      title: 'Actions',
      className: 'text-end',
      tdClasses: 'text-end',
      cellFormatter: (id) => {
        const row = rowById.get(id)
        if (!row) return null
        return (
          <div className="d-inline-flex align-items-center gap-1">
            <HkTooltip id={`fac-edit-${row.id}`} placement="top" title="Edit">
              <Button variant="flush-dark" className="btn-icon btn-rounded flush-soft-hover" onClick={() => openEdit(row)}>
                <span className="icon"><span className="feather-icon"><Edit2 size={15} /></span></span>
              </Button>
            </HkTooltip>
            <HkTooltip id={`fac-del-${row.id}`} placement="top" title="Delete">
              <Button
                variant="flush-dark"
                className="btn-icon btn-rounded flush-soft-hover sn-icon-danger"
                disabled={deletingId === row.id}
                aria-label={`Delete ${row.name || 'facility'}`}
                onClick={() => askDelete(row)}
              >
                <span className="icon"><span className="feather-icon"><Trash2 size={15} /></span></span>
              </Button>
            </HkTooltip>
          </div>
        )
      }
    }
  ], [rowById, deletingId])

  return (
    <div className="sn-page sn-prov fac-page">
      {/* HEADER */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <div>
          <h1 className="fs-3 fw-bold mb-1" style={{ color: 'var(--brand-primary-text, #004d40)' }}>
            Facilities
          </h1>
        </div>
        <div className="d-flex align-items-center gap-2">
          <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => refetch()} disabled={listLoading}>
            <Icon icon="refresh" size={15} />
            Refresh
          </button>
          <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openAdd}>
            <Icon icon="plus" size={15} />
            New Facility
          </button>
        </div>
      </div>

      {/* FILTERS — hidden while the endpoint cannot filter (see FILTERS_ENABLED).
          Nothing is deleted: flipping the flag brings this whole block back. */}
      {FILTERS_ENABLED ? <div className="fac-filters mb-4">
        {/* No standing hint under "Filters": the line below only appears once
            filters are actually applied. */}
        <AccordionSection
          id="facility-filters"
          idPrefix="fac-filter-accordion"
          index={0}
          title="Filters"
          subtitle={
            activeFilterCount
              ? `${activeFilterCount} ${activeFilterCount === 1 ? 'filter' : 'filters'} applied`
              : undefined
          }
          open={filtersOpen}
          onToggle={() => setFiltersOpen((open) => !open)}
        >
          <div className="fac-filters__body">
            <FiltersBar
              ariaLabel="Find a facility"
              columns={4}
              loading={listLoading}
              loadingStatus="Loading…"
              status={hasSearched ? `${filtered.length} ${filtered.length === 1 ? 'facility' : 'facilities'} matched.` : ''}
              canClear={!listLoading && !draftEmpty}
              onSubmit={() => { setFilters(draft); setHasSearched(true); }}
              onClear={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setHasSearched(false); }}
            >
              <Field idPrefix="prov-filter-" name="id" label="Facility ID" type="text" mask="digits" placeholder="e.g. 1024" value={draft.id} onChange={(value) => setDraft({ ...draft, id: value })} guard={false} />
              <Field idPrefix="prov-filter-" name="name" label="Facility Name" placeholder="Enter Facility Name" value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} guard={false} />
              <Field idPrefix="prov-filter-" name="npi" label="NPI" type="text" mask="digits" placeholder="Enter NPI" value={draft.npi} onChange={(value) => setDraft({ ...draft, npi: value })} guard={false} />
              <Field idPrefix="prov-filter-" name="practiceId" label="Practice" type="select" options={practiceOptions} placeholder="Select Practice" disabled={practicesLoading} isLoading={practicesLoading} isClearable value={draft.practiceId} onChange={(value) => setDraft({ ...draft, practiceId: value })} />
            </FiltersBar>
          </div>
        </AccordionSection>
      </div> : null}


      {/* TABLE */}
      <section className="sn-card">
        <div className="sn-card__head">
          <h2 className="sn-card__title">All facilities</h2>
          <Pill tone="info">{listLoading ? 'Loading…' : `${page?.totalRecords ?? 0} total`}</Pill>
        </div>

        {listLoading ? (
          <div className="sn-card__body">
            <div className="sn-skeleton" role="status">
              <span className="visually-hidden">Loading facilities…</span>
              {[0, 1, 2, 3, 4].map((i) => <span key={i} className="sn-skeleton__row" aria-hidden="true" />)}
            </div>
          </div>
        ) : !sorted.length && !(page?.totalRecords > 0) ? (
          <div className="sn-card__body">
            <div className="sn-empty">
              <p className="sn-empty__title">{hasSearched ? 'No facilities matched' : 'No facilities to show'}</p>
              <p className="sn-empty__text">{hasSearched ? 'Widen the criteria — clear a filter to see more facilities.' : 'Search for a facility, or register a new one.'}</p>
            </div>
          </div>
        ) : (
          <div className="facilities-table-scroll">
            {/* Same wrapper the Insurance page uses, so the scrollbar lands
                under the rows and the table keeps its fixed widths. */}
            <HkDataTable column={columns} rowData={rowData} rowsPerPage={Math.max(rowData.length, 1)} paginatorSize="sm" hover responsive classes="align-middle facilities-register" />
          </div>
        )}

        <FacilitiesPager
          page={page}
          loading={listLoading}
          fetching={listFetching}
          onPage={(pageNumber) => setPaging((current) => ({ ...current, pageNumber }))}
          onPageSize={(pageSize) => setPaging({ pageNumber: 1, pageSize })}
        />
      </section>

      {/* ═══════════════════════════════════════════
          FORM DIALOG (POPUP)
          ═══════════════════════════════════════════ */}
      {formOpen ? (
        <Dialog 
          title={mode === 'create' ? 'New Facility' : 'Edit Facility'} 
          onClose={requestClose} 
          busy={saveMutation.isPending} 
          size="lg" 
          labelledBy="fac-dialog-title"
        >
          <form noValidate onSubmit={(e) => { e.preventDefault(); handleSubmit() }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault() }}>
            <div className="sn-dialog__body">
              {banner ? <Alert tone={banner.tone} className="mb-3">{banner.text}</Alert> : null}
              {errorCount > 0 ? (
                <Alert tone="error" className="mb-3">
                  {errorCount === 1 ? 'One field needs attention.' : `${errorCount} fields need attention.`}
                </Alert>
              ) : null}

              {detailLoading && editId ? (
                <div className="sn-skeleton" role="status">
                  <span className="visually-hidden">Loading facility…</span>
                  {[0, 1, 2, 3].map((i) => <span key={i} className="sn-skeleton__row" aria-hidden="true" />)}
                </div>
              ) : (
                <div className="sn-accordion" style={{ overflow: 'visible' }}>
                  {FORM_SECTIONS.map((section, index) => {
                    const sectionErrors = section.fields.filter((f) => errors[f.name]).length
                    const isOpen = openSections[section.key] ?? index === 0
                    return (
                      <AccordionSection
                        key={section.key}
                        id={section.key}
                        idPrefix="prov-section"
                        index={index}
                        title={section.title}
                        subtitle={section.subtitle}
                        count={sectionErrors}
                        open={isOpen}
                        onToggle={() => setOpenSections((p) => ({ ...p, [section.key]: !isOpen }))}
                      >
                        <FormGrid style={{ overflow: 'visible' }}>
                          {section.fields.map((field) => (
                            <Field
                              key={field.name}
                              idPrefix="prov-field-"
                              field={field}
                              value={form[field.name]}
                              error={errors[field.name]}
                              onChange={handleChange}
                              disabled={saveMutation.isPending || detailLoading}
                              practiceOptions={practiceOptions}
                            />
                          ))}
                        </FormGrid>
                      </AccordionSection>
                    )
                  })}
                </div>
              )}

              {practicesError ? <p className="sn-card__hint text-danger mb-0 mt-3">Could not load practices list.</p> : null}
              {!practicesLoading && !practicesError && practiceOptions.length === 0 ? <p className="sn-card__hint mb-0 mt-3">No practices returned from the server.</p> : null}
            </div>

            <footer className="sn-dialog__foot">
              {/* There is no status on this page any more: a facility is either
                  there or deleted. */}
              <div className="me-auto d-flex align-items-center gap-3">
                {dirty ? <Pill tone="warn">Unsaved changes</Pill> : null}
              </div>
              <button type="button" className="btn btn-outline-light" onClick={() => { setForm(initialForm); setErrors({}) }} disabled={saveMutation.isPending || !dirty}>
                Reset
              </button>
              <button type="button" className="btn btn-outline-light" onClick={requestClose} disabled={saveMutation.isPending}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saveMutation.isPending || detailLoading}>
                {saveMutation.isPending ? (
                  <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Saving…</>
                ) : mode === 'create' ? 'Save Facility' : 'Save changes'}
              </button>
            </footer>
          </form>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        text={confirm?.text}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone}
        busy={deletingId != null}
        onConfirm={() => confirm?.onConfirm?.()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}