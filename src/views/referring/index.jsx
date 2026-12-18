import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccordionSection, Alert, ConfirmDialog, Dialog, Icon, PageHeader, Pill } from '/src/components/sn'
import { useAuth } from '/src/context/AuthContext'
import ReferringFilters from './components/ReferringFilters'
import ReferringForm from './components/ReferringForm'
import ReferringTable from './components/ReferringTable'

// ── Validation Helpers ──
import { 
  email as validateEmail, 
  dateOfBirth as validateDob, 
  dateNotInFuture 
} from '/src/utils/validation'

// ── Date Helpers (Imported from dates.js) ──
import { 
  toDateInput, 
  toIsoDate, 
  todayIso, 
  dateYearBlocked, 
  dateYearPasteBlocked 
} from '/src/utils/dates'

// ── Custom Hooks (React Query only) ──
import { 
  useReferringList, 
  useReferringPracticeOptions, 
  useReferring, 
  useSaveReferring,
  useDeleteReferring 
} from '/src/query/hooks/useReferring'

import { responseLooksLikeError } from './referringApi'
import { notify } from '/src/utils/notifications'
import ReferringPager from './ReferringPager'
import './referring.css'

/* ═══════════════════════════════════════════
   OPTIONS & CONSTANTS
   ═══════════════════════════════════════════ */

const GENDER = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'Other', label: 'Other' },
]

const PROVIDER_TYPE = [
  { value: 'Referring', label: 'Referring' },
  { value: 'Referring provider', label: 'Referring provider' },
]

const LICENSE = [
  { value: 'LICSW', label: 'LICSW' },
  { value: 'PHD', label: 'PHD' },
  { value: 'LPCC', label: 'LPCC' },
]

const CAREGIVER_ROLES = [
  { value: 'RN', label: 'RN (Registered Nurse)' },
  { value: 'LPN', label: 'LPN (Licensed Practical Nurse)' },
  { value: 'CNA', label: 'CNA (Certified Nursing Assistant)' },
  { value: 'HHA', label: 'HHA (Home Health Aide)' },
  { value: 'PCA', label: 'PCA (Personal Care Assistant)' },
  { value: 'Therapist', label: 'Therapist' },
  { value: 'Other', label: 'Other' },
]

const LICENSE_TYPE_OPTIONS = [...LICENSE, ...CAREGIVER_ROLES]

const ENTITY_TYPE = [
  { value: 'Individual', label: 'Individual' },
  { value: 'Organization', label: 'Organization' },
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

const STATUS_FILTERS = [
  { value: 'all', label: 'All referring providers' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
]

const LIMITS = {
  NAME_MAX: 60,
  PHONE_DIGITS: 10,
  SSN_DIGITS: 9,
  NPI_DIGITS: 10,
  TAX_DIGITS: 9,
  ZIP_DIGITS: 5,
  DEA_MAX: 9,
  TAXONOMY_MAX: 10,
  LICENSE_MAX: 20,
  STATE_REG_MAX: 20,
}

const DEFAULTS = {
  id: 0,
  practiceId: '',
  inactive: false,
  firstName: '',
  middleInitial: '',
  lastName: '',
  dateOfBirth: '',
  gender: '',
  ssn: '',
  phoneNumber: '',
  emailAddress: '',
  address: '',
  city: '',
  state: '',
  zipCode: '',
  aptUnit: '',
  type: '',
  positionTitle: '',
  hireDate: '',
  caregiverType: 'Referring',
  typeOfLicense: '',
  licenseNumber: '',
  stateRegistrationId: '',
  nPI: '',
  taxonomy: '',
  deaNumber: '',
  taxID: '',
  billingSupervisor: '',
  clinicalSupervisor: '',
}

const EMPTY_FILTERS = {
  id: '',
  fullName: '',
  nPI: '',
  practiceId: '',
  status: 'all',
}

function providerFiltersForPractice(practiceId) {
  const id = Number(practiceId)
  return { ...EMPTY_FILTERS, practiceId: Number.isSafeInteger(id) && id > 0 ? String(id) : '' }
}

function currentPracticeIdFromUser(user) {
  const candidates = [
    user?.defaultPracticeId,
    user?.activePracticeId,
    user?.practiceId,
    user?.PracticeId,
    user?.defaultpracticeId,
    user?.practice?.id,
  ]
  for (const candidate of candidates) {
    const id = Number(candidate)
    if (Number.isSafeInteger(id) && id > 0) return id
  }
  return 0
}

/* ── Accordion sections ── */
const FORM_SECTIONS = [
  {
    key: 'identity',
    title: 'Basic Information',
    fields: [
      { name: 'firstName', label: 'First Name', type: 'text', required: true, maxLength: LIMITS.NAME_MAX, placeholder: 'Enter First Name' },
      { name: 'middleInitial', label: 'Middle Initial', type: 'text', maxLength: 1, uppercase: true, placeholder: 'Enter Middle Initial' },
      { name: 'lastName', label: 'Last Name', type: 'text', required: true, maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Last Name' },
      { name: 'dateOfBirth', label: 'Date Of Birth', type: 'date', maxDate: 'today' },
      { name: 'gender', label: 'Gender', type: 'select', options: GENDER },
      { name: 'ssn', label: 'SSN', type: 'ssn' },
    ],
  },
  {
    key: 'supervisors',
    title: 'Supervisors & Practice',
    fields: [
      { name: 'billingSupervisor', label: 'Billing Supervisor', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Billing Supervisor' },
      { name: 'clinicalSupervisor', label: 'Clinical Supervisor', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Clinical Supervisor' },
      { name: 'practiceId', label: 'Practice', type: 'practice', required: true },
      { name: 'inactive', label: 'Mark as active', type: 'checkbox', inverted: true, checkLabel: (value) => (value ? 'Mark as active' : 'Marked as active') },
    ],
  },
  {
    key: 'identifiers',
    title: 'Professional Identifier',
    fields: [
      { name: 'taxonomy', label: 'Taxonomy', type: 'text', maxLength: LIMITS.TAXONOMY_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. 207Q00000X' },
      { name: 'deaNumber', label: 'DEA Number', type: 'text', maxLength: LIMITS.DEA_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. AB1234567' },
      { name: 'taxID', label: 'Tax ID', type: 'text', maxLength: LIMITS.TAX_DIGITS, digitsOnly: true, placeholder: 'Enter 9-digit Tax ID' },
      { name: 'hireDate', label: 'Hire Date', type: 'date', maxDate: 'today' },
      { name: 'caregiverType', label: 'Provider Type', type: 'select', options: PROVIDER_TYPE, disabled: true },
      {
        name: 'typeOfLicense',
        label: 'Type Of License',
        type: 'creatable',
        options: LICENSE_TYPE_OPTIONS,
        placeholder: 'Select or type…',
      },
      { name: 'licenseNumber', label: 'License Number', type: 'text', maxLength: LIMITS.LICENSE_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. MD123456' },
      { name: 'stateRegistrationId', label: 'State Registration ID', type: 'text', maxLength: LIMITS.STATE_REG_MAX, alphanumeric: true, uppercase: true, placeholder: 'e.g. SR-998877' },
      { name: 'nPI', label: 'NPI', type: 'text', maxLength: LIMITS.NPI_DIGITS, digitsOnly: true, placeholder: 'Enter 10-digit NPI' },
    ],
  },
  {
    key: 'contact',
    title: 'Contact Details',
    fields: [
      { name: 'phoneNumber', label: 'Phone Number', type: 'tel' },
      { name: 'emailAddress', label: 'Email Address', type: 'email', placeholder: 'Enter Email Address' },
      { name: 'address', label: 'Address', type: 'text', placeholder: 'Enter Address' },
      { name: 'city', label: 'City', type: 'text', placeholder: 'Enter City' },
      { name: 'state', label: 'State', type: 'select', options: STATES },
      { name: 'zipCode', label: 'ZIP Code', type: 'text', maxLength: LIMITS.ZIP_DIGITS, digitsOnly: true, placeholder: 'Enter 5-digit ZIP' },
      { name: 'aptUnit', label: 'Apt / Unit', type: 'text', placeholder: 'Enter Apt / Unit' },
      { name: 'type', label: 'Type', type: 'select', options: ENTITY_TYPE },
      { name: 'positionTitle', label: 'Position Title', type: 'text', placeholder: 'Enter Position Title' },
    ],
  },
]

/* ═══════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════ */

const NAME_RE = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/
const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '')

const fullName = (row) => {
  const combined = `${row?.firstName || ''} ${row?.lastName || ''}`.trim()
  return combined || row?.name || row?.providerName || row?.fullName || '—'
}

function mapPracticeOptions(list) {
  return (list || [])
    .map((p) => {
      const value = p?.value ?? p?.id ?? p?.practiceId ?? p?.Id ?? p?.PracticeId
      const label =
        p?.label ?? p?.practiceName ?? p?.name ?? p?.PracticeName ?? p?.Name ??
        (value != null ? `Practice #${value}` : '')
      if (value == null || value === '') return null
      return { value: String(value), label: String(label) }
    })
    .filter(Boolean)
}

function validate(f) {
  const e = {}

  if (!String(f.practiceId ?? '').trim() || String(f.practiceId).trim() === '0') {
    e.practiceId = 'Practice is required'
  }

  if (!f.firstName?.trim()) e.firstName = 'First name is required'
  else if (!NAME_RE.test(f.firstName.trim())) e.firstName = 'Alphabets only'
  else if (f.firstName.trim().length < 2) e.firstName = 'At least 2 characters'

  if (!f.lastName?.trim()) e.lastName = 'Last name is required'
  else if (!NAME_RE.test(f.lastName.trim())) e.lastName = 'Alphabets only'
  else if (f.lastName.trim().length < 2) e.lastName = 'At least 2 characters'

  const emailMsg = validateEmail(f.emailAddress, 'Email Address')
  if (emailMsg) e.emailAddress = emailMsg

  const dobMsg = validateDob(f.dateOfBirth, 'Date Of Birth')
  if (dobMsg) e.dateOfBirth = dobMsg

  const hireMsg = dateNotInFuture(f.hireDate, 'Hire Date')
  if (hireMsg) e.hireDate = hireMsg

  return e
}

function denormalize(f) {
  // Agar ID exist karti hai to wahi number jayega, warna new record ke liye 0 jayega
  const recordId = Number(f?.id)
  const resolvedId = Number.isSafeInteger(recordId) && recordId > 0 ? recordId : 0

  return {
    id: resolvedId,
    practiceId: Number(f.practiceId) || null,
    inactive: !!f.inactive,
    firstName: (f.firstName || '').trim(),
    middleName: (f.middleInitial || '').trim(),
    lastName: (f.lastName || '').trim(),
    dateOfBirth: toIsoDate(f.dateOfBirth),
    gender: f.gender || '',
    ssn: f.ssn || '',
    phoneNumber: onlyDigits(f.phoneNumber),
    emailAddress: (f.emailAddress || '').trim(),
    address: (f.address || '').trim(),
    city: (f.city || '').trim(),
    state: f.state || '',
    zipCode: onlyDigits(f.zipCode),
    aptUnit: (f.aptUnit || '').trim(),
    type: f.type || '',
    positionTitle: (f.positionTitle || '').trim(),
    hireDate: toIsoDate(f.hireDate),
    caregiverType: 'Referring provider',
    isReferringProvider: true,
    typeOfLicense: (f.typeOfLicense || '').trim(),
    licenseNumber: (f.licenseNumber || '').trim(),
    stateRegistrationId: (f.stateRegistrationId || '').trim(),
    nPI: onlyDigits(f.nPI),
    taxonomy: (f.taxonomy || '').trim(),
    deAno: (f.deaNumber || '').trim(),
    taxID: onlyDigits(f.taxID),
    billingSupervisor: (f.billingSupervisor || '').trim(),
    clinicalSupervisor: (f.clinicalSupervisor || '').trim(),
  }
}

function normalizeIncoming(raw = {}) {
  const pId = raw.practiceId ?? raw.practiceID ?? raw.PracticeId ?? raw.PracticeID ?? raw.practice ?? ''
  
  let first = raw.firstName ?? raw.FirstName ?? ''
  let last = raw.lastName ?? raw.LastName ?? ''
  if (!first && !last && (raw.name || raw.providerName)) {
    const parts = String(raw.name || raw.providerName).trim().split(' ')
    first = parts[0] || ''
    last = parts.slice(1).join(' ') || ''
  }

  return {
    ...DEFAULTS,
    id: raw.id ?? raw.Id ?? raw.providerId ?? raw.referringProviderId ?? 0,
    practiceId: pId != null && pId !== '' ? String(pId) : '',
    _rawRecord: raw._rawRecord ?? raw,
    inactive: !!(raw.inactive ?? raw.isInactive ?? (raw.isActive === false)),
    firstName: first,
    middleInitial: raw.middleName ?? raw.middleInitial ?? '',
    lastName: last,
    dateOfBirth: toDateInput(raw.dateOfBirth ?? raw.dOB ?? raw.DOB),
    gender: raw.gender ?? '',
    ssn: raw.ssn ?? '',
    phoneNumber: onlyDigits(raw.phoneNumber ?? raw.phone),
    emailAddress: raw.emailAddress ?? raw.email ?? '',
    address: raw.address ?? '',
    city: raw.city ?? '',
    state: raw.state ?? '',
    zipCode: onlyDigits(raw.zipCode ?? raw.zip),
    aptUnit: raw.aptUnit ?? raw.apartmentUnit ?? '',
    type: raw.type ?? '',
    positionTitle: raw.positionTitle ?? '',
    hireDate: toDateInput(raw.hireDate),
    caregiverType: 'Referring provider',
    typeOfLicense: raw.typeOfLicense ?? '',
    licenseNumber: raw.licenseNumber ?? '',
    stateRegistrationId: raw.stateRegistrationId ?? '',
    nPI: onlyDigits(raw.nPI ?? raw.NPI ?? raw.npi),
    taxonomy: raw.taxonomy ?? '',
    deaNumber: raw.deaNumber ?? raw.deAno ?? '',
    taxID: onlyDigits(raw.taxID ?? raw.taxId),
    billingSupervisor: raw.billingSupervisor ?? '',
    clinicalSupervisor: raw.clinicalSupervisor ?? raw.clinical ?? '',
  }
}

const DEFAULT_PROVIDER_PAGE_SIZE = 50

/* ═══════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════ */

export default function Referring() {
  const { user } = useAuth()
  const currentPracticeId = currentPracticeIdFromUser(user)
  const defaultFilters = useMemo(() => providerFiltersForPractice(currentPracticeId), [currentPracticeId])

  useEffect(() => {
    document.title = 'Referring - SanoNode Healthcare'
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

  const [filters, setFilters] = useState(() => providerFiltersForPractice(currentPracticeId))
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PROVIDER_PAGE_SIZE })
  const [draft, setDraft] = useState(() => providerFiltersForPractice(currentPracticeId))
  const lastPracticeId = useRef(currentPracticeId)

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

  /* ── Practice Options Hook ── */
  const {
    practices: rawPractices = [],
    isLoading: practicesLoading,
    isError: practicesError
  } = useReferringPracticeOptions()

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

    if (options.some(option => String(option.value) === currentId)) return options
    options.unshift({ value: currentId, label: currentPracticeName || `Practice #${currentId}` })
    return options
  }, [rawPractices, currentPracticeId, currentPracticeName])

  /* ── Data Fetch Hook with Safe Fallbacks ── */
  const queryResult = useReferringList({ ...filters, ...paging })
  const { 
    isLoading: listLoading, 
    isFetching: listFetching, 
    error: listError, 
    refetch 
  } = queryResult

  // Auto-detect response structure (rows | data.rows | data.items | data.data | data)
  const providersRaw = useMemo(() => {
    if (Array.isArray(queryResult?.data?.data)) return queryResult.data.data
    if (Array.isArray(queryResult?.data)) return queryResult.data
    if (Array.isArray(queryResult?.rows) && queryResult.rows.length > 0) return queryResult.rows
    if (Array.isArray(queryResult?.data?.rows)) return queryResult.data.rows
    if (Array.isArray(queryResult?.data?.items)) return queryResult.data.items
    if (Array.isArray(queryResult?.rows)) return queryResult.rows
    return []
  }, [queryResult])

  const page = useMemo(() => {
    const rawPage = queryResult?.page ?? queryResult?.data?.page ?? queryResult?.data?.pagination
    if (rawPage && typeof rawPage === 'object') return rawPage

    const source = queryResult?.data ?? queryResult
    if (source && (source.totalRecords !== undefined || source.total !== undefined)) {
      return {
        totalRecords: Number(source.totalRecords ?? source.total ?? 0),
        pageNumber: Number(source.pageNumber ?? source.page ?? 1),
        pageSize: Number(source.pageSize ?? DEFAULT_PROVIDER_PAGE_SIZE),
        totalPages: Number(source.totalPages ?? 1),
      }
    }
    return null
  }, [queryResult])

  const providers = useMemo(() => (providersRaw || []).map(normalizeIncoming), [providersRaw])

  const { data: detailRes, isLoading: detailLoading, error: detailError } = useReferring(editId, {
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
  const saveMutation = useSaveReferring()
  const toggleStatusMutation = useSaveReferring()
  const deleteProviderMutation = useDeleteReferring()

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
        // Ensure that the real record id is maintained
        toggleStatusMutation.mutate(
          denormalize({ ...base, id: row?.id ?? row?.Id ?? base.id, inactive: !base.inactive }),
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
    
    // Agar mode edit hai to editId lazmi assign karein taake id: 0 na jaye
    const payload = denormalize({
      ...form,
      id: mode === 'edit' && editId ? editId : form.id,
    })

    saveMutation.mutate(payload, {
      onSuccess: (response) => {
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
          (mode === 'create' ? 'Referring provider saved.' : 'Referring provider updated.')

        backToList()
        notify.success(apiMessage)
      },
      onError: (err) => {
        const apiError =
          err?.serverMessage ||
          err?.response?.data?.message ||
          err?.response?.data?.Message ||
          err?.data?.message ||
          err?.message ||
          'Save failed. Please try again.'

        setBanner({ tone: 'error', text: apiError })
        notify.error(apiError)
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
    String(draft.practiceId ?? '') === defaultPracticeValue && draft.status === 'all'

  const formDisabled = saveMutation.isPending || detailLoading || (mode === 'edit' && (!detailRes || !!detailError))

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
    <Dialog title={mode === 'create' ? 'New referring provider' : 'Edit referring provider'}
      onClose={askCancel} busy={saveMutation.isPending || !!confirm} size="xl"
      panelClassName="sn-dialog__panel--provider" labelledBy="prov-dialog-title">
      <ReferringForm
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
      <PageHeader title="Referring">
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => refetch()} disabled={listLoading}>
          <Icon icon="refresh" size={15} /> Refresh
        </button>
        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openAdd}>
          <Icon icon="plus" size={15} /> Add referring provider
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
        <ReferringFilters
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

      {listError ? <Alert tone="error">Failed to load referring providers. Please refresh.</Alert> : null}
      {banner && view === 'list' ? <Alert tone={banner.tone}>{banner.text}</Alert> : null}

      <section className="sn-card" aria-labelledby="prov-results-title">
        <div className="sn-card__head">
          <div><h2 className="sn-card__title" id="prov-results-title">Referring</h2></div>
          <div className="d-flex align-items-center gap-2">
            {page?.totalRecords ? <Pill tone="info">{`${page.totalRecords} total`}</Pill> : null}
            {providers.some(row => row.inactive) ? <Pill tone="muted">{`${providers.filter(row => row.inactive).length} inactive on this page`}</Pill> : null}
          </div>
        </div>
        <ReferringTable rows={sorted} loading={listLoading} hasSearched={hasSearched}
          onOpen={openEdit} onToggleStatus={askToggleStatus} onDeleteProvider={askDeleteProvider}
          statusBusy={toggleStatusMutation.isPending} deleteBusy={deleteProviderMutation.isPending} practiceName={practiceName} />
        <ReferringPager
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
        title="Delete referring provider?"
        text={deleteTarget ? `Do you want to delete ${fullName(deleteTarget)} permanently?` : ''}
        confirmLabel="Delete referring provider"
        busyLabel="Deleting…"
        tone="danger"
        busy={deleteProviderMutation.isPending}
        onConfirm={confirmDeleteProvider}
        onCancel={() => { if (!deleteProviderMutation.isPending) setDeleteTarget(null) }}
      />
    </div>
  )
}