import { createPortal } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ConfirmDialog, Field, Icon } from '../../components/sn'
import { getErrorMessage, notify as appNotify } from '../../utils/notifications'
import { queryKeys } from '../../query/queryKeys'
import { usePatientInsurancePlans, usePatientRecord, usePatientUserOptions, useProviders, useReferringProviders, useSavePatient, useSessionPractice, useSignedInProfile } from './patientsHooks'
import { EMPTY_PATIENT, FIELD_GROUPS } from './constants'
import { patientsApi, savePatientDisplayFields } from './patientsApi'
import { authStorage } from '../../services/authStorage'

const hasRightFlag = (key, defaultVal = true) => {
  const rights = authStorage?.getRights?.()
  if (!rights || !(key in rights)) return defaultVal
  return Boolean(rights[key])
}

const requireRight = (key, actionLabel = 'perform this action') => {
  if (hasRightFlag(key, false)) return true
  appNotify?.warning?.(`You do not have permission to ${actionLabel}.`)
  return false
}
import { buildAddPatientPayload, buildPatientUpdateChanges, fullName, normalizeConsents, toInt, trimFieldValue, validateField, validatePatient } from './patientsHelpers'
import PatientDetailSettings from './components/PatientDetailSettings'
import PatientFilters from './components/PatientFilters'
import AdvancedFilters from './components/AdvancedFilters'
import PatientForm from './components/PatientForm'
import PatientTable from './components/PatientTable'
import PatientPager from './components/PatientPager'
import BulkActionsBar from './components/BulkActionsBar'
import PatientsApiLog from './components/PatientsApiLog'
import DuplicateMergeDialog from './components/DuplicateMergeDialog'
import PatientMergeDrawer from './components/PatientMergeDrawer'
import { useDetailFieldKeys, usePatientDetailExpansion } from './usePatientDetailExpansion'
import {
  applyRules,
  completeRules,
  removeSavedFilter,
  toServerCriteria,
  upsertSavedFilter,
} from './filterRules'
import './patients.css'

/* Handoff §8 — merge ke jaane-jaane wale field groups. Value sirf 'target'. */
const MERGE_FIELD_KEYS = Object.freeze(['demographics', 'insurance', 'notes', 'medications', 'appointments'])

const EMPTY_CRITERIA = Object.freeze({
  id: '',
  firstName: '',
  lastName: '',
  middleName: '',
  dateOfBirth: '',
  email: '',
  phoneNumber: '',
  address: '',
  providerId: '0',
  status: 'active',
  insurancePlanId: '0',
  tags: '',
  lastVisitFrom: '',
  lastVisitTo: ''
})


const DEPENDENTS = Object.freeze({
  dOB: ['dateOfDeath', 'dateFirstConsultation', 'dateOfIllness'],
  sexualOrientation: ['sexualOrientationOther'],
  previousAddress: ['previousCity', 'previousState'],
  previousCity: ['previousAddress'],
  previousState: ['previousAddress']
})

function describeError(error, fallback) {
  if (!error) return null
  const shown = getErrorMessage(error, fallback)
  const generic = !shown || shown === 'Something went wrong.'
  return {
    text: generic ? fallback : shown,
    hint: error.correlationId ? `Reference ${error.correlationId}` : undefined
  }
}

/* Results header ka Sort dropdown — yahi keys PatientTable ke SORTS map mein hain. */
const SORT_LABELS = {
  id: 'Patient No',
  name: 'Patient Name',
  status: 'Status'
}

function usePagedPatientSearch(criteria, pageNumber, pageSize, enabled = true) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: [...queryKeys.patients.search(criteria), 'page', pageNumber, pageSize],
    queryFn: ({ signal }) => patientsApi.searchPatientsPage({ ...criteria, pageNumber, pageSize }, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled
  })
  return {
    rows: query.data?.rows ?? [],
    pagination: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    isPlaceholderData: query.isPlaceholderData,
    error: query.error,
    refetch: () => queryClient.invalidateQueries({ queryKey: queryKeys.patients.search(criteria) })
  }
}


/**
 * Advanced-rule search. The endpoint cannot evaluate rules, so when any rule
 * is active we ask the server for the (server-narrowed) full set once, apply
 * every rule here, and page locally. Same return shape as the paged hook so
 * the page does not care which one is live.
 */
function useRuleSearch(criteria, advanced, pageNumber, pageSize, enabled) {
  const queryClient = useQueryClient()
  const serverCriteria = useMemo(() => toServerCriteria(advanced.rules, criteria), [advanced, criteria])
  const query = useQuery({
    queryKey: [...queryKeys.patients.search(serverCriteria), 'all'],
    queryFn: ({ signal }) => patientsApi.searchPatients(serverCriteria, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled
  })
  const matched = useMemo(() => applyRules(query.data ?? [], advanced.rules), [query.data, advanced])
  const totalRecords = matched.length
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize))
  const page = Math.min(pageNumber, totalPages)
  const rows = matched.slice((page - 1) * pageSize, page * pageSize)
  return {
    rows,
    pagination: query.data ? { rows, pageNumber: page, pageSize, totalRecords, totalPages } : null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    isPlaceholderData: query.isPlaceholderData,
    error: query.error,
    refetch: () => queryClient.invalidateQueries({ queryKey: queryKeys.patients.search(serverCriteria) })
  }
}

const EMPTY_ADVANCED = Object.freeze({ rules: [] })

// Remove values written by older versions. This only deletes these two legacy
// keys; the updated module never reads from or writes to browser storage.
const LEGACY_PATIENT_STORAGE_KEYS = Object.freeze([
  'sn.patients.savedFilters.v1',
  'patients.detailFields.v3'
])

function clearLegacyPatientStorage() {
  if (typeof window === 'undefined') return
  try {
    for (const key of LEGACY_PATIENT_STORAGE_KEYS) window.localStorage.removeItem(key)
  } catch {
    // Storage may be blocked. No stored value is read or written by this module.
  }
}

/* ── Header help ─────────────────────────────────────────────────────────────
   The info card in the Results header. Same card as the patient form's own
   header help; the text is a short description of this screen's controls. */
const PATIENTS_HELP = Object.freeze([
  { icon: 'plus', label: '+ Add / Edit', text: 'Create or update patient demographics, insurance and contacts.' },
  { icon: 'filter', label: 'Filters & Advanced Filters', text: 'Search by name, DOB, MRN, status, or custom rules.' },
  { icon: 'sliders', label: 'Merge Tool', text: 'Combine duplicate patient records safely.' },
  { icon: 'download', label: 'Actions & Bulk Select', text: 'Export CSV, activate / deactivate, or bulk update patients.' },
  { icon: 'settings', label: 'Settings', text: 'Choose which patient detail fields appear in expanded rows.' }
])

export default function Patients() {
  const insurancePlansQuery = usePatientInsurancePlans()
  const [selectedIds, setSelectedIds] = useState([])
  const [sidebarHeight, setSidebarHeight] = useState(null)
  const [mergeModalOpen, setMergeModalOpen] = useState(false)
  /* Diagnostics modal (API log) — baad mein hatana ho to ye + button hata dein. */
  const [apiLogOpen, setApiLogOpen] = useState(false)
  /* Results header ka Sort control — table ke apne column-sort ke saath shared. */
  const [tableSort, setTableSort] = useState({ key: 'id', asc: false })
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const sortMenuRef = useRef(null)

  useEffect(() => {
    if (!sortMenuOpen) return undefined
    const onPointerDown = event => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target)) setSortMenuOpen(false)
    }
    const onKeyDown = event => {
      if (event.key === 'Escape') setSortMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [sortMenuOpen])

  const [mergeQueryA, setMergeQueryA] = useState('')
  const [mergeQueryB, setMergeQueryB] = useState('')
  const [mergePatientA, setMergePatientA] = useState(null)
  const [mergePatientB, setMergePatientB] = useState(null)
  const [mergeCompared, setMergeCompared] = useState(false)
  const [mergeMovedKeys, setMergeMovedKeys] = useState([])
  const [mergeOpenGroups, setMergeOpenGroups] = useState({})
  const [mergeTargetOpenGroups, setMergeTargetOpenGroups] = useState({ notes: true, clinical: true })
  const [advOpen, setAdvOpen] = useState(false)
  const [sidebarOrder, setSidebarOrder] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pat-sidebar-order') || 'null')
      if (Array.isArray(saved) && saved.length >= 2) {
        return saved.includes('merge') ? saved : [...saved, 'merge']
      }
    } catch {}
    return ['filters', 'advanced', 'merge']
  })
  const [draggedCard, setDraggedCard] = useState(null)

  const handleCardDragStart = (key) => setDraggedCard(key)
  const handleCardDrop = (targetKey) => {
    if (!draggedCard || draggedCard === targetKey) return
    setSidebarOrder((prev) => {
      const next = [...prev]
      const fromIdx = next.indexOf(draggedCard)
      const toIdx = next.indexOf(targetKey)
      if (fromIdx === -1 || toIdx === -1) return prev
      next.splice(fromIdx, 1)
      next.splice(toIdx, 0, draggedCard)
      try { localStorage.setItem('pat-sidebar-order', JSON.stringify(next)) } catch {}
      return next
    })
    setDraggedCard(null)
  }

  const startSidebarResize = e => {
    e.preventDefault()
    const startY = e.clientY
    const sidebarEl = e.currentTarget.parentElement
    const startH = sidebarEl.getBoundingClientRect().height
    const onMove = ev => {
      const next = Math.max(320, Math.min(window.innerHeight - 24, startH + (ev.clientY - startY)))
      setSidebarHeight(next)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
  const [mergePair, setMergePair] = useState(null)

  const handleBulkStatus = async (ids, status) => {
    try {
      const patients = ids.map(id => {
        const row = (rows || []).find(r => r.id === id)
        return { patientId: id, expectedVersion: row?.version || '' }
      })
      await patientsApi.bulkUpdatePatientRegistration({ patients, changes: { status } })
      appNotify.success(`Updated status to "${status}" for ${ids.length} patient(s).`)
      setSelectedIds([])
      search.refetch()
    } catch (err) {
      appNotify.error(getErrorMessage(err, 'Bulk status update failed.'))
    }
  }

  /* Tags — BulkUpdate ke `changes` mein tags ka field swagger mein nahi hai, is liye
     alag contract (patientsApi.updatePatientTags). Endpoint aane par LIVE.tags = true. */
  const handleBulkAddTag = async (ids, tag) => {
    try {
      const versions = Object.fromEntries(
        ids.map(id => [id, (rows || []).find(r => r.id === id)?.version || ''])
      )
      await patientsApi.updatePatientTags({ patientIds: ids, addTags: [tag], versions })
      appNotify.success(`Tag "${tag}" applied to ${ids.length} patient(s).`)
      search.refetch()
    } catch (err) {
      appNotify.error(getErrorMessage(err, 'Bulk tag update failed.'))
    }
  }

  const handleBulkExport = ids => {
    const selectedRows = (rows || []).filter(r => ids.includes(r.id))
    const csv = ['ID,MRN,Name,DOB,Phone,Status']
      .concat(selectedRows.map(r => `${r.id},"${r.mrn || ''}","${fullName(r)}","${r.dOB || ''}","${r.phoneNumber || ''}","${r.inActive ? 'Inactive' : 'Active'}"`))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'patients-export.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  /* Merge — endpoint abhi nahi, magar payload contract final hai (patientsApi.mergePatients).
     Backend endpoint de de → patientsApi.js mein LIVE.merge = true, bas. */
  const handleConfirmMerge = async (pair) => {
    const source = pair?.source || pair?.[0] || null
    const target = pair?.target || pair?.[1] || null
    /* Handoff §8: `fieldChoices` mein sirf `'target'` allowed hai — koi bhi `'source'`
       choice server reject karta hai (source-field copying implement nahi hai).
       UI ka "source se le lo" intent merge response se nahi banta, is liye hum
       sirf target-side choices bhejte hain (khali object = sab target ki values). */
    const fieldChoices = Object.fromEntries(
      MERGE_FIELD_KEYS.filter(key => !mergeMovedKeys.includes(key)).map(key => [key, 'target'])
    )
    try {
      await patientsApi.mergePatients({
        sourcePatientId: source?.id,
        targetPatientId: target?.id,
        sourceVersion: source?.version || '',
        targetVersion: target?.version || '',
        fieldChoices
      })
      appNotify.success(`Patient ${source?.id} merged into ${target?.id}.`)
      setMergePair(null)
      setSelectedIds([])
      search.refetch()
    } catch (err) {
      appNotify.error(getErrorMessage(err, 'Failed to merge patients.'))
    }
  }

   useEffect(() => {
        document.title = 'Patients - SanoNode Healthcare';
      }, [])


      
  useEffect(() => {
    clearLegacyPatientStorage()
  }, [])

  const [view, setView] = useState('list')

  const [criteria, setCriteria] = useState(EMPTY_CRITERIA)
  const [draft, setDraft] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pat-saved-draft') || 'null')
      if (saved && typeof saved === 'object') return { ...EMPTY_CRITERIA, ...saved }
    } catch {}
    return EMPTY_CRITERIA
  })
  useEffect(() => {
    try { localStorage.setItem('pat-saved-draft', JSON.stringify(draft)) } catch {}
  }, [draft])
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  // Advanced rules: what is being edited vs. what the list is showing.
  const [rules, setRules] = useState([])
  const [applied, setApplied] = useState(EMPTY_ADVANCED)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [savedFilters, setSavedFilters] = useState([])
  const [selectedSavedId, setSelectedSavedId] = useState('')
  const rulesActive = completeRules(applied.rules).length > 0

  const detailKeys = useDetailFieldKeys()
  const expansion = usePatientDetailExpansion()
  const [detailSettingsOpen, setDetailSettingsOpen] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  /* Hover close is delayed so the pointer can move from the circle to the card. */
  const infoTimerRef = useRef(null)
  useEffect(() => () => clearTimeout(infoTimerRef.current), [])
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false)

  const pagedSearch = usePagedPatientSearch(criteria, pageNumber, pageSize, !rulesActive)
  const ruleSearch = useRuleSearch(criteria, applied, pageNumber, pageSize, rulesActive)
  const search = rulesActive ? ruleSearch : pagedSearch
  const providerList = useProviders()
  /* Patient form ke naye reference fields: referring providers + assigned users.
     Dono practice scoped hain; practice sirf session se aati hai (koi fallback nahi). */
  const signedIn = useSignedInProfile(true)
  const sessionPractice = useSessionPractice(true, signedIn.userId, signedIn.practiceId)
  const referringList = useReferringProviders(sessionPractice.practiceId, Boolean(sessionPractice.practiceId))
  const userList = usePatientUserOptions(
    Boolean(sessionPractice.practiceId),
    sessionPractice.practiceName,
    Boolean(signedIn.isLoading || sessionPractice.isLoading),
    signedIn.userId,
    sessionPractice.practiceId,
    sessionPractice.rows
  )

  const rows = search.error ? [] : search.rows

  /* Round 34 — the settings dialog can expand individual patients, so it needs the
     rows that are on screen with a readable label. Memoised: rows is a new array
     on every fetch and the dialog should not re-render on every keystroke. */
  const detailPatientOptions = useMemo(
    () =>
      (rows || []).map(row => ({
        id: row.id,
        label: fullName(row) || `Patient ${row.id}`
      })),
    [rows]
  )
  const loading = search.isFetching
  const hasSearched = search.isFetched
  const pageData = search.error || search.isPlaceholderData ? null : search.pagination
  const providers = providerList.providers
  const listError = describeError(search.error, 'The patient search could not be completed.')

  const openDetailSettings = useCallback(async () => {
    if (!requireRight('patients_display_fields', 'configure patient display fields')) return
    try {
      const res = await patientsApi.getPatientDisplayFields?.()
      const fields = res?.selectedFields
      if (Array.isArray(fields) && fields.length > 0) {
        const revMap = {
          zipCode: 'zip',
          orientationPleaseSpecify: 'sexualOrientationOther',
          hispanicOrLatino: 'hispanicLatino',
          socialSecurityNumberMasked: 'ssn',
        }
        detailKeys.save(fields.map((k) => revMap[k] || k))
      }
    } catch {
      // keep current selection if GET fails
    } finally {
      setDetailSettingsOpen(true)
    }
  }, [])
  const closeDetailSettings = useCallback(() => setDetailSettingsOpen(false), [])
  const applyDetailSettings = useCallback(keys => {
    detailKeys.save(keys)
    setDetailSettingsOpen(false)
    const keyMap = {
      zip: 'zipCode',
      sexualOrientationOther: 'orientationPleaseSpecify',
      hispanicLatino: 'hispanicOrLatino',
      ssn: 'socialSecurityNumberMasked',
    }
    const mapped = [...new Set((keys || []).map(k => keyMap[k] || k))]
    savePatientDisplayFields(mapped)
      .then(() => {
        appNotify.success('Patient display fields saved.')
        search.refetch?.()
      })
      .catch((err) => appNotify.error(err?.message || 'Failed to save display fields.'))
  }, [detailKeys])

  useEffect(() => {
    if (pageData && pageNumber > Math.max(1, pageData.totalPages)) {
      setPageNumber(Math.max(1, pageData.totalPages))
    }
  }, [pageData, pageNumber])

  const savePatient = useSavePatient()
  const saveStatus = useSavePatient()
  const queryClient = useQueryClient()
  const deletePatient = useMutation({
    mutationFn: ({ id, version }) => patientsApi.deletePatientById(id, { expectedVersion: version || '' }),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }).catch(() => {})
    }
  })

  const [mode, setMode] = useState('create')
  const [patientId, setPatientId] = useState(0)
  const [patientUuid, setPatientUuid] = useState('')
  const [values, setValues] = useState(null)
  const [baseline, setBaseline] = useState('')
  const [errors, setErrors] = useState({})
  const [activeGroup, setActiveGroup] = useState('demographics')
  const [insuranceDirty, setInsuranceDirty] = useState(false)
  const [insuranceSaving, setInsuranceSaving] = useState(false)
  const [submitAttempt, setSubmitAttempt] = useState(0)

  const [confirm, setConfirm] = useState(null)

  const [compliance, setCompliance] = useState({ noStoreMissing: false })

  const notify = useCallback((tone, text, hint) => {
    if (!text) return
    const send =
      tone === 'error' ? appNotify.error : tone === 'warn' ? appNotify.warning : tone === 'success' ? appNotify.success : appNotify.info
    if (hint) send(text, hint)
    else send(text)
  }, [])


  const appliedFor = useRef(0)
  const deleteInFlight = useRef(false)

  const valuesRef = useRef(values)
  valuesRef.current = values

  const normalizeNameSearch = target => {
    const out = { ...target }
    const fn = (out.firstName || '').trim()
    const ln = (out.lastName || '').trim()

    if (fn && !ln && (fn.includes(',') || fn.includes(' '))) {
      const parts = fn.split(/[,\s]+/).filter(Boolean)
      if (parts.length >= 2) {
        out.firstName = parts[0]
        out.lastName = parts.slice(1).join(' ')
      }
    } else if (ln && !fn && ln.includes(',')) {
      const parts = ln.split(',').map(s => s.trim()).filter(Boolean)
      if (parts.length >= 2) {
        out.lastName = parts[0]
        out.firstName = parts.slice(1).join(' ')
      }
    }
    return out
  }

  const runSearch = (next, nextAdvanced, silent = false) => {
    const target = normalizeNameSearch({ ...EMPTY_CRITERIA, ...next })
    setCriteria(target)
    setDraft(target)
    setPageNumber(1)
    const adv = nextAdvanced ?? { rules }
    setApplied({ rules: completeRules(adv.rules) })
    if (!silent) appNotify.success('Search completed successfully.')
  }

  const clearFilters = () => {
    setDraft(EMPTY_CRITERIA)
    setPageNumber(1)
    expansion.clear()
    setRules([])
    setSelectedSavedId('')
    runSearch(EMPTY_CRITERIA, EMPTY_ADVANCED, true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    appNotify.success('Filters cleared successfully.')
  }

  /* ---- in-memory saved filters (current page session only) ---- */
  const setSavedFilterList = list => setSavedFilters(list)
  const loadSaved = id => {
    setSelectedSavedId(id)
    const item = savedFilters.find(entry => entry.id === id)
    if (!item) return
    const copy = item.rules.map(rule => ({ ...rule }))
    setRules(copy)
    setAdvancedOpen(true)
    runSearch(draft, { rules: copy })
  }
  const saveAs = name => {
    const list = upsertSavedFilter(savedFilters, { name, rules })
    setSavedFilterList(list)
    setSelectedSavedId(list[0]?.id || '')
  }
  const updateSaved = id => {
    const item = savedFilters.find(entry => entry.id === id)
    if (!item) return
    setSavedFilterList(upsertSavedFilter(savedFilters, { id, name: item.name, rules }))
  }
  const deleteSaved = id => {
    setSavedFilterList(removeSavedFilter(savedFilters, id))
    if (selectedSavedId === id) setSelectedSavedId('')
  }

  const advanced = {
    rules,
    onRulesChange: next => {
      setRules(next)
      setSelectedSavedId('')
    },
    open: advancedOpen,
    onToggle: () => setAdvancedOpen(open => !open),
    savedFilters,
    selectedSavedId,
    onLoadSaved: loadSaved,
    onSaveAs: saveAs,
    onUpdateSaved: updateSaved,
    onDeleteSaved: deleteSaved
  }

  const loadProviders = () => providerList.refetch()

  const openCreate = () => {
    setMode('create')
    setPatientId(0)
    setPatientUuid('')
    const fresh = { ...EMPTY_PATIENT }
    setValues(fresh)
    setBaseline(JSON.stringify(fresh))
    setErrors({})
    setActiveGroup('demographics')
    setInsuranceDirty(false)
    setInsuranceSaving(false)
    setView('form')
    if (!providers.length) loadProviders()
  }

  const [loadingPatient, setLoadingPatient] = useState(false)

  const openEdit = async row => {
    setLoadingPatient(true)
    try {
      const res = await patientsApi.getPatientById(row.id)
      const detail = res?.normalized || res?.raw
      if (!detail) throw new Error('Patient record not found.')
      appliedFor.current = row.id
      setMode('edit')
      setPatientId(row.id)
      setPatientUuid(res?.raw?.uuid || '')
      setErrors({})
      setActiveGroup('demographics')
      setInsuranceDirty(false)
      setInsuranceSaving(false)
      setView('form')

      const raw = res?.raw || {}
      const demo = raw.demographics || {}
      const addr = raw.address || {}
      const primaryPhone = Array.isArray(raw.phones) && raw.phones.length > 0 ? raw.phones[0] : {}
      const seed = {
        ...EMPTY_PATIENT,
        ...(res?.normalized || {}),
        id: raw.id ?? row.id,
        /* Display-only: table, detail panel aur form header — teeno ek hi number. */
        practicePatientNo: raw.practicePatientNo ?? row.practicePatientNo ?? null,
        mrn: raw.mrn ?? row.mrn ?? '',
        version: raw.version || demo.version || '',
        patientFirstName: raw.legalFirstName ?? detail.patientFirstName ?? row.patientFirstName ?? '',
        middleInitial: raw.legalMiddleName ?? detail.middleInitial ?? '',
        patientMiddleInitial: raw.legalMiddleName ?? detail.patientMiddleInitial ?? '',
        patientLastName: raw.legalLastName ?? detail.patientLastName ?? row.patientLastName ?? '',
        preferredName: raw.preferredName ?? '',
        sexAtBirth: raw.sexAtBirth ?? '',
        genderIdentity: raw.genderIdentity ?? '',
        pronouns: raw.pronouns ?? '',
        dOB: (raw.dateOfBirth ?? detail.dateOfBirth ?? row.dateOfBirth ?? '').slice(0, 10),
        dateOfBirth: (raw.dateOfBirth ?? detail.dateOfBirth ?? row.dateOfBirth ?? '').slice(0, 10),
        race: raw.race ?? '',
        ethnicity: raw.ethnicity ?? '',
        preferredLanguage: raw.preferredLanguage ?? '',
        interpreterNeeded: raw.interpreterNeeded ?? false,
        patientAddressLine1: addr.line1 ?? detail.patientAddressLine1 ?? '',
        addressLine1: addr.line1 ?? detail.addressLine1 ?? '',
        patientAddressLine2: addr.line2 ?? detail.patientAddressLine2 ?? '',
        addressLine2: addr.line2 ?? detail.addressLine2 ?? '',
        patientCity: addr.city ?? detail.patientCity ?? '',
        city: addr.city ?? detail.city ?? '',
        patientState: addr.state ?? detail.patientState ?? '',
        state: addr.state ?? detail.state ?? '',
        patientZip: addr.postalCode ?? detail.zipCode ?? '',
        zipCode: addr.postalCode ?? detail.zipCode ?? '',
        country: addr.country ?? detail.country ?? 'United States',
        preferredPharmacy: raw.preferredPharmacy?.name ?? detail.preferredPharmacy?.name ?? '',
        preferredPharmacyExternalId: raw.preferredPharmacy?.externalId ?? detail.preferredPharmacy?.externalId ?? '',
        preferredPharmacyPhone: raw.preferredPharmacy?.phone ?? detail.preferredPharmacy?.phone ?? '',
        emergencyContactNumber: raw.emergencyContacts?.[0]?.phone ?? detail.emergencyContacts?.[0]?.phone ?? '',
        maritalStatus: raw.maritalStatus ?? detail.maritalStatus ?? '',
        sexualOrientation: raw.sexualOrientation ?? detail.sexualOrientation ?? '',
        family: raw.family ?? detail.family ?? '',
        ssn: raw.ssn ?? detail.ssn ?? '',
        patientTimezone: raw.patientTimezone ?? detail.patientTimezone ?? 'America/New_York',
        mrn: raw.mrn ?? detail.mrn ?? '',
        insuranceName: raw.insuranceName ?? detail.insuranceName ?? '',
        policyNumber: raw.policyNumber ?? detail.policyNumber ?? '',
        patientPhoneNumber: primaryPhone.number ?? detail.patientPhoneNumber ?? row.patientPhoneNumber ?? '',
        patientPhoneType: (() => {
          const t = primaryPhone.type ?? detail.patientPhoneType ?? 'Mobile'
          return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : 'Mobile'
        })(),
        patientEmail: raw.email ?? detail.email ?? '',
        email: raw.email ?? detail.email ?? '',
        providerId: raw.providerId ?? row.providerId ?? 0,
        /* Naye patient-level references — server jo bheje wohi seed hota hai;
           `assignedUserIdsTouched` false, is liye bina badle save par clear nahi hota. */
        referringProviderId: raw.referringProviderId ?? '',
        assignedUserIds: Array.isArray(raw.assignedUserIds)
          ? raw.assignedUserIds.map(entry => toInt(entry?.userId ?? entry)).filter(id => id > 0)
          : (Array.isArray(raw.assigned) ? raw.assigned.map(entry => toInt(entry?.userId ?? entry)).filter(id => id > 0) : []),
        assignedUserIdsTouched: false,
        planName: raw.planName ?? raw.insuranceName ?? '',
        insuranceId: raw.insuranceId ?? 0,
        inActive: raw.status ? String(raw.status).toLowerCase() === 'inactive' : Boolean(row.inActive),
        sdohHousing: demo.sdohHousing ?? '',
        sdohFood: demo.sdohFood ?? '',
        sdohTransport: demo.sdohTransport ?? '',
        sdohFinancial: demo.sdohFinancial ?? '',
        preferredContactMethod: demo.preferredContactMethod ?? '',
        consentSms: demo.consentSms ?? null,
        consentEmail: demo.consentEmail ?? null,
        consentVoice: demo.consentVoice ?? null,
        pcpName: demo.pcpName ?? '',
        privacyRestriction: demo.privacyRestriction ?? 'none',
        advanceDirectiveStatus: demo.advanceDirectiveStatus ?? '',
      }
      setValues(seed)
      setBaseline(JSON.stringify(seed))
    } catch (err) {
      appNotify.error(err?.message || 'Could not load patient record.')
    } finally {
      setLoadingPatient(false)
    }
  }

  const closeForm = useCallback(() => {
    setView('list')

    setValues(null)
    setErrors({})
    setPatientId(0)
    setPatientUuid('')
    setInsuranceDirty(false)
    setInsuranceSaving(false)
  }, [])

  const changeGroup = useCallback(
    next => {
      if (next === 'insurance' && !(mode === 'edit' && toInt(patientId))) return
      setActiveGroup(next)
    },
    [mode, patientId]
  )

  const editingId = view === 'form' && mode === 'edit' ? patientId : 0
  const record = usePatientRecord(editingId)

  useEffect(() => {
    if (!record.record) return
    const detail = record.record
    if (appliedFor.current === editingId) {
      if (editingId && detail.normalized.id === editingId && detail.normalized.uuid) {
        setPatientUuid(detail.normalized.uuid)
      }
      return
    }
    appliedFor.current = editingId

    const next = {
      ...EMPTY_PATIENT,
      ...detail.normalized.values,

      inActive: detail.raw?.inActive == null ? Boolean(valuesRef.current?.inActive) : detail.normalized.values.inActive
    }
    setValues(next)
    setBaseline(JSON.stringify(next))
    setPatientUuid(detail.normalized.uuid || '')
  }, [record.record, editingId])

  useEffect(() => {
    if (!record.error) return

    notify('warn', 'The full patient record could not be loaded. Review the displayed details carefully before saving.')
  }, [record.error, notify])

  const requestClose = () => {
    if (insuranceSaving) return
    const dirty = insuranceDirty || (values && JSON.stringify(values) !== baseline)
    if (!dirty) return closeForm()
    setConfirm({
      kind: 'discard',
      title: 'Discard these changes?',
      text: insuranceDirty
        ? 'Unsaved insurance changes or an unverified save will be lost from this screen. If the save outcome was unknown, check the record before trying again.'
        : 'The details you entered will be lost. Nothing has been sent to the API yet.',
      confirmLabel: 'Discard',
      tone: 'danger'
    })
  }

  const handleChange = (name, value) => {
    const current = valuesRef.current
    if (!current) return

    const next = { ...current, [name]: value }
    valuesRef.current = next
    setValues(next)

    setErrors(previous => {
      if (!Object.keys(previous).length) return previous
      const updated = { ...previous }
      const targets = [name, ...(DEPENDENTS[name] || [])]
      for (const target of targets) {
        if (!updated[target]) continue
        const message = validateField(target, next)
        if (message) updated[target] = message
        else delete updated[target]
      }
      return updated
    })
  }

  const handleBlur = name => {
    if (!values) return

    const current = valuesRef.current || values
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
    const restored = mode === 'edit' ? JSON.parse(baseline) : { ...EMPTY_PATIENT }
    setValues(restored)
    setErrors({})
  }

  const submit = async () => {
    if (!values || savePatient.isPending || insuranceSaving) return

    if (insuranceDirty) {
      notify('error', 'Finish or check the insurance entry before saving demographics.')
      return
    }

    const result = validatePatient(values, FIELD_GROUPS)
    if (result.count > 0) {
      setErrors(result.errors)

      setSubmitAttempt(attempt => attempt + 1)
      if (result.groupKey) setActiveGroup(result.groupKey)
        return
    }

    setErrors({})

    /* Doc §3: "send only fields the user actually changed." Kuch bhi na badla ho
       to request bhejne ka koi matlab nahi — server par khali changes bhejna
       VALIDATION_ERROR de sakta hai. */
    if (mode === 'edit') {
      const pending = buildPatientUpdateChanges(values, mode === 'edit' ? JSON.parse(baseline || '{}') : null)
      if (!Object.keys(pending).length) {
        notify('info', 'No changes to save.')
        return
      }
    }

    try {
      const previousValues = mode === 'edit' ? JSON.parse(baseline || '{}') : null
      /* Handoff §3: update mein **sirf** wohi fields jayein jo user ne badle.
         `buildPatientUpdateChanges` pehle update-whitelist banata hai (legacy
         junk keys — sequenceID, practiceId, uuid, faceEmbedding, assigned,
         diagnoses, validUntil, balance, patienrGender, composed `address` —
         nikal deta hai), phir baseline se diff karta hai. */
      const changedOnly = () => (mode === 'edit' ? buildPatientUpdateChanges(values, previousValues) : {})
      /* Handoff: consent fields JSON booleans hain — `...values` se form ki string
         ("true"/"false") leak ho jati thi, is liye yahan normalize karke override. */
      /* changeTracking: update path ke liye `assignedUserIdsTouched` chahiye —
         doc ke mutabiq null/omitted = preserve, [] = clear. Baseline se compare
         karke hi "touched" maante hain, warna har save assignments clear kar deta. */
      const baselineValues = previousValues || {}
      const assignmentsChanged = mode === 'edit'
        ? JSON.stringify((values?.assignedUserIds || []).map(String).sort()) !==
          JSON.stringify((baselineValues.assignedUserIds || []).map(String).sort())
        : Array.isArray(values?.assignedUserIds) && values.assignedUserIds.length > 0
      const valuesForPayload = {
        ...values,
        assignedUserIdsTouched: assignmentsChanged
      }
      const payload = {
        ...values,
        ...normalizeConsents(values),
        ...buildAddPatientPayload(valuesForPayload, { id: patientId, uuid: patientUuid }),
        /* Patient-level references — create aur update dono mein (user ki hidayat:
           form ke badle hue fields payload mein jayein). */
        ...(toInt(values?.referringProviderId) > 0 ? { referringProviderId: toInt(values.referringProviderId) } : {}),
        ...(String(values?.planName || '').trim() ? { planName: String(values.planName).trim() } : {}),
        /* Round 54: assignment row mein sirf `userId` (id/patientId/inactive junk nahi). */
        ...(assignmentsChanged ? { assignedUserIds: (values?.assignedUserIds || []).map(userId => ({ userId: toInt(userId) })).filter(row => row.userId > 0) } : {}),
        version: values?.version || '',
        sexAtBirth: values?.sexAtBirth || null,
        ethnicity: values?.ethnicity || null,
        preferredLanguage: values?.preferredLanguage || null,
        pronouns: values?.pronouns || null,
        interpreterNeeded: Boolean(values?.interpreterNeeded),
      }

      const updateChanges = mode === 'edit' ? changedOnly() : null
      const response = await savePatient.mutateAsync(
        mode === 'edit' ? { ...payload, updateChanges } : payload
      )
      if (response?.success === false || response?.isSuccess === false) {
        throw new Error('The patient could not be saved.')
      }

      setCompliance(patientsApi.getComplianceWarnings())
      const savedId = toInt(response?.id) || toInt(response?.patientId) || toInt(patientId)

      if (mode === 'create') {
        if (!savedId) {
          closeForm()
          notify('warn', 'The patient save response did not include a valid patient ID. Check the patient list before trying again.')
          return
        }

        appliedFor.current = savedId
        setPatientId(savedId)
        setMode('edit')
        setInsuranceDirty(false)
        setInsuranceSaving(false)

        setBaseline(JSON.stringify(values))
        setErrors({})
        setActiveGroup('insurance')
        notify('success', 'Patient registered. Add the insurance for this patient now.')
        return
      }

      /* Save ke baad baseline = ab ka form state, warna agli save par wohi fields
         dobara "changed" lag kar jayenge (doc: sirf changed fields). */
      setBaseline(JSON.stringify(values))
      notify('success', 'Patient updated.')
      if (savedId) {
        try {
          const refreshed = await patientsApi.getPatientById(savedId)
          const freshRaw = refreshed?.raw || {}
          if (freshRaw.version) {
            setValues((prev) => ({ ...prev, version: freshRaw.version }))
          }
        } catch {
          // ignore refresh error
        }
      }
    } catch (error) {
      const banner = describeError(error, 'The patient could not be saved.')

      const backendMsg = error?.body?.error?.message || error?.message || banner?.hint
      notify('error', backendMsg || 'The patient could not be saved. Please review your entries and try again.')
      setCompliance(patientsApi.getComplianceWarnings())
    }
  }

  const askToggleStatus = row => {
    setConfirm({
      kind: 'status',
      row,
      title: row.inActive ? 'Reactivate this patient?' : 'Mark this patient inactive?',
      text: row.inActive
        ? 'The patient will appear in active searches again.'
        : 'The record is kept and can be reactivated. Inactive patients are excluded from active searches.',
      confirmLabel: row.inActive ? 'Reactivate' : 'Mark inactive',
      tone: row.inActive ? 'warn' : 'danger'
    })
  }

  const askDelete = row => {
    if (deleteInFlight.current) return
    setConfirm({
      kind: 'delete',
      row,
      title: `Delete ${fullName(row)} (Patient No ${row.practicePatientNo || '—'})?`,
      text: 'This marks the patient inactive (soft delete). The API has no permanent-delete endpoint.',
      confirmLabel: 'Yes',
      cancelLabel: 'No',
      tone: 'danger'
    })
  }

  const confirmAction = async () => {
    if (!confirm) return

    if (confirm.kind === 'discard') {
      setConfirm(null)
      closeForm()
      return
    }

    if (confirm.kind === 'delete') {
      if (deleteInFlight.current) return
      deleteInFlight.current = true
      const row = confirm.row
      try {
        await deletePatient.mutateAsync({ id: row.id, version: row?.version || row?.raw?.version || '' })
        setConfirm(null)
        notify('success', 'Patient marked inactive (soft delete).')
      } catch (error) {
        setConfirm(null)
        if (error?.writeNotRetried || error?.outcomeUnknown || error?.name === 'AbortError' || error?.status >= 500 || !error?.status) {
          notify(
            'warn',
            'The deletion could not be confirmed.',
            'Refresh and check the patient before trying again.'
          )
          void queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }).catch(() => {})
        } else {
          const banner = describeError(error, 'The patient could not be deleted.')
          if (banner) notify('error', 'The patient could not be deleted. Please try again.', banner.hint)
        }
      } finally {
        deleteInFlight.current = false
      }
      return
    }

    const row = confirm.row
    try {
      await saveStatus.mutateAsync({ ...row, version: row?.version || '', inActive: !row.inActive })
      notify('success', row.inActive ? 'Patient reactivated.' : 'Patient marked inactive.')
      setConfirm(null)
    } catch (error) {
      const banner = describeError(error, 'The status could not be changed.')
      if (banner) notify('error', 'The patient status could not be changed. Please try again.', banner.hint)
      setConfirm(null)
    }
  }

  const saving = savePatient.isPending
  const loadingRecord = record.isLoading
  const confirmBusy = saveStatus.isPending || deletePatient.isPending

  const dirty = useMemo(() => Boolean(values) && JSON.stringify(values) !== baseline, [values, baseline])

  const stats = useMemo(() => {
    const total = rows.length
    const inactive = rows.filter(row => row.inActive).length
    return { total, inactive, active: total - inactive }
  }, [rows])

  const reportedCompliance = useRef(false)

  useEffect(() => {
    if (!compliance.noStoreMissing || reportedCompliance.current) return
    reportedCompliance.current = true
    notify(
      'warn',
      'The server did not confirm that this response is uncacheable.',
      'Patient data may be cached by an intermediary — report this to your administrator.'
    )
  }, [compliance.noStoreMissing, notify])

  const reportedListError = useRef('')

  useEffect(() => {
    if (!listError) {
      reportedListError.current = ''
      return
    }
    const key = `${listError.text}|${listError.hint || ''}`
    if (reportedListError.current === key) return
    reportedListError.current = key
    notify('error', 'Patient search could not be completed. Please try again.', listError.hint)
  }, [listError, notify])

  const listView = (
    <div className="pat-split-layout">
      <aside
        className="pat-split-layout__sidebar"
        style={{ height: sidebarHeight ? `${sidebarHeight}px` : undefined }}
      >
        {sidebarOrder.map((cardKey) => {
          if (cardKey === 'filters') {
            return (
              <section
                key="filters"
                className="sn-card pat-search-card mb-3"
                aria-label="Patient search"
                draggable
                onDragStart={() => handleCardDragStart('filters')}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleCardDrop('filters')}
                style={{ cursor: 'grab' }}
              >
                <div className="sn-card__body">
                  <PatientFilters
                    draft={draft}
                    onChange={setDraft}
                    onSubmit={() => runSearch(draft)}
                    onReset={clearFilters}
                    onClearAll={clearFilters}
                    loading={loading}
                    providers={providers}
                    insurancePlans={insurancePlansQuery.plans || []}
                    referringProviders={referringList.referringProviders || []}
                    userOptions={userList.users || []}
          userListDebug={userList.debug}
          userListPractice={{ practiceName: sessionPractice.practiceName, practiceId: sessionPractice.practiceId }}
                    userListDebug={userList.debug}
                    userListPractice={{ practiceName: sessionPractice.practiceName, practiceId: sessionPractice.practiceId }}
                    referenceLoading={Boolean(referringList.isLoading || userList.isLoading)}
                    resultCount={pageData?.totalRecords ?? rows.length}
                    hasSearched={hasSearched}
                    onOpenDetailSettings={openDetailSettings}
                    detailFieldCount={detailKeys.keys.length}
                    onRefresh={() => {
                      search.refetch()
                      appNotify.success('Patients refreshed successfully.')
                    }}
                    onNewPatient={openCreate}
                    title="Patients"
                  />
                </div>
              </section>
            )
          }
          if (cardKey === 'advanced' && advanced) {
            return (
              <section
                key="advanced"
                className="sn-card mb-3"
                draggable
                onDragStart={() => handleCardDragStart('advanced')}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleCardDrop('advanced')}
                style={{ cursor: 'grab' }}
              >
                <div className="sn-card__body">
                  <AdvancedFilters
                    open={advOpen}
                    onToggle={() => setAdvOpen((v) => !v)}
                    rules={advanced.rules}
                    onChange={advanced.setRules}
                    onClear={advanced.clear}
                    onApply={() => runSearch(draft)}
                    disabled={loading}
                  />
                </div>
              </section>
            )
          }
          if (cardKey === "merge" && hasRightFlag('patients_merge', false)) {
            return (
              <section
                key="merge"
                className="sn-card mb-3"
                draggable
                onDragStart={() => handleCardDragStart("merge")}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleCardDrop("merge")}
                style={{ cursor: "grab" }}
              >
                <div className="sn-card__body">
                  <div className="d-flex align-items-center justify-content-between">
                    <span className="fw-semibold small d-flex align-items-center gap-2">
                      <Icon icon="git-merge" size={15} /> Merge Tool
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => {
                        if (!requireRight('patients_merge', 'use the Merge Tool')) return
                        setMergePair(null)
                        setMergePatientA(null)
                        setMergePatientB(null)
                        setMergeQueryA('')
                        setMergeQueryB('')
                        setMergeModalOpen(true)
                        setMergeCompared(false)
                        setMergeMovedKeys([])
                      }}
                    >
                      Open
                    </button>
                  </div>
                </div>
              </section>
            )
          }
          return null
        })}
        <div
          className="pat-resize-bar"
          onMouseDown={startSidebarResize}
          title="Drag to resize filters height"
          role="separator"
          aria-orientation="horizontal"
        >
          <span style={{ width: 40, height: 4, borderRadius: 999, backgroundColor: '#cbd5e1', display: 'block' }} />
        </div>
      </aside>
      <div className="pat-split-layout__main">

        <section className="sn-card" aria-labelledby="pat-results-title" style={{ overflow: 'visible' }}>
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="pat-results-title">
                Results
              </h2>
              <p className="sn-card__hint">
                {loading ? 'Loading…' : `${stats.total} shown · ${stats.active} active · ${stats.inactive} inactive`}
              </p>
            </div>
            <div className="d-flex flex-wrap gap-2 align-items-center position-relative">
              {/* Sort — Results header se ascending / descending (column par click
                  se bhi hota hai; dono ek hi state chalate hain). Pehle yahan
                  API Log button tha, wo hata diya. */}
              <div className="position-relative" ref={sortMenuRef}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1 text-nowrap"
                  aria-haspopup="true"
                  aria-expanded={sortMenuOpen}
                  onClick={() => setSortMenuOpen(v => !v)}
                  title={`Sorted by ${SORT_LABELS[tableSort.key] || 'Patient No'} (${tableSort.asc ? 'ascending' : 'descending'})`}
                >
                  <Icon icon="sliders" size={14} />
                  Sort
                  <span aria-hidden="true" style={{ fontSize: '0.72em' }}>{tableSort.asc ? '▲' : '▼'}</span>
                </button>
                {sortMenuOpen && (
                  <div
                    className="position-absolute end-0 mt-1 py-1 bg-white border rounded-3 shadow-sm"
                    style={{ zIndex: 1050, minWidth: '12rem' }}
                    role="menu"
                    aria-label="Sort patients"
                  >
                    <div className="px-2 pb-1 text-muted" style={{ fontSize: '0.72rem' }}>Sort by</div>
                    {Object.entries(SORT_LABELS).map(([key, label]) => {
                      const isActive = tableSort.key === key
                      return (
                        <button
                          key={key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isActive}
                          className="btn btn-sm w-100 d-flex align-items-center justify-content-between rounded-0 border-0"
                          style={{ background: isActive ? '#eef6f2' : 'transparent', color: 'inherit' }}
                          onClick={() => {
                            setTableSort(current => ({ key, asc: current.key === key ? !current.asc : true }))
                          }}
                        >
                          <span className="small">{label}</span>
                          {isActive ? (
                            <span className="small text-muted" aria-hidden="true">
                              {tableSort.asc ? 'asc ↑' : 'desc ↓'}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                    <div className="border-top mt-1 pt-1 px-2 d-flex gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary flex-fill"
                        onClick={() => { setTableSort({ key: 'id', asc: false }); setSortMenuOpen(false) }}
                      >
                        Newest
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary flex-fill"
                        onClick={() => { setTableSort({ key: 'id', asc: true }); setSortMenuOpen(false) }}
                      >
                        Oldest
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="position-relative">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                  onClick={() => {
                  const hasAnyAction =
                    hasRightFlag('patients_eligibility_add', false) ||
                    hasRightFlag('patients_appointments_view', false) ||
                    hasRightFlag('patients_export_csv', false) ||
                    hasRightFlag('fhir_view', false)
                  if (!hasAnyAction) {
                    appNotify?.warning?.('You do not have permission for bulk actions.')
                    return
                  }
                  setBulkMenuOpen((v) => !v)
                }}
                >
                  <Icon icon="sliders" size={14} />
                  Actions {selectedIds.length > 0 ? `(${selectedIds.length})` : ""}
                </button>
                {bulkMenuOpen && (
                  <div
                    className="card shadow-sm p-2 position-absolute end-0 mt-1"
                    style={{ minWidth: 210, zIndex: 1050, borderRadius: 10 }}
                  >
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                      disabled={selectedIds.length === 0}
                      onClick={async () => {
                        setBulkMenuOpen(false)
                        try {
                          await patientsApi.notifyPatients({
                            patientIds: [...selectedIds],
                            channel: 'portal',
                            subject: 'Message from your care team',
                            message: ''
                          })
                          appNotify.success(`${selectedIds.length} patient(s) ko notification bhej di.`)
                        } catch (err) {
                          appNotify.error(getErrorMessage(err, 'Bulk notification failed.'))
                        }
                      }}
                    >
                      <Icon icon="bell" size={14} /> Notification
                    </button>
                    {hasRightFlag('patients_eligibility_add', false) && (
                      <button
                        type="button"
                        className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                        disabled={selectedIds.length === 0}
                        onClick={async () => {
                          setBulkMenuOpen(false)
                          /* Asli API: har selected patient par GET/POST /Eligibility — ek summary toast */
                          const ids = [...selectedIds]
                          let ok = 0
                          let failed = 0
                          let firstError = ''
                          for (const id of ids) {
                            try {
                              await patientsApi.getPatientEligibility(id)
                              ok += 1
                            } catch (error) {
                              failed += 1
                              if (!firstError) firstError = getErrorMessage(error, 'Eligibility check failed.')
                            }
                          }
                          if (!failed) {
                            appNotify.success(`Eligibility check complete for ${ok} patient(s).`)
                          } else if (!ok) {
                            appNotify.error(`Eligibility check failed for ${failed} patient(s).`, firstError)
                          } else {
                            appNotify.warning(`Eligibility: ${ok} checked · ${failed} failed.`, firstError)
                          }
                        }}
                      >
                        <Icon icon="shield" size={14} /> Bulk Eligibility
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                      disabled={selectedIds.length === 0}
                      onClick={async () => {
                        setBulkMenuOpen(false)
                        try {
                          await patientsApi.bulkScheduleAppointments({
                            patientIds: [...selectedIds],
                            startDate: new Date().toISOString(),
                            durationMinutes: 30
                          })
                          appNotify.success(`Appointment request sent for ${selectedIds.length} patient(s).`)
                          search.refetch()
                        } catch (err) {
                          appNotify.error(getErrorMessage(err, 'Bulk appointment failed.'))
                        }
                      }}
                    >
                      <Icon icon="calendar" size={14} /> Bulk Appointment
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                      disabled={selectedIds.length === 0}
                      onClick={() => {
                        setBulkMenuOpen(false)
                        /* Local CSV — iska koi server endpoint nahi (swagger mein export nahi).
                           Rows wohi hain jo screen par hain. */
                        if (!selectedIds.length) {
                          appNotify.warning('Select at least one row first.')
                          return
                        }
                        handleBulkExport([...selectedIds])
                        appNotify.success(`CSV downloaded for ${selectedIds.length} patient(s).`)
                      }}
                    >
                      <Icon icon="download" size={14} /> Export (CSV)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                      disabled={selectedIds.length === 0}
                      onClick={async () => {
                        setBulkMenuOpen(false)
                        try {
                          await patientsApi.exportPatientRecords({ patientIds: [...selectedIds], format: 'fhir' })
                          appNotify.success(`FHIR bundle ready for ${selectedIds.length} patient(s).`)
                        } catch (err) {
                          appNotify.error(getErrorMessage(err, 'FHIR export failed.'))
                        }
                      }}
                    >
                      <Icon icon="download" size={14} /> FHIR Export
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2 mb-1"
                      onClick={async () => {
                        setBulkMenuOpen(false)
                        /* File picker — bundle select hone par hi request jati hai.
                           Backend Network tab se payload utha sakta hai. */
                        const input = document.createElement('input')
                        input.type = 'file'
                        input.accept = '.json,application/json'
                        input.onchange = async () => {
                          const file = input.files?.[0]
                          if (!file) return
                          try {
                            const bundle = JSON.parse(await file.text())
                            await patientsApi.importFhir({ bundle })
                            appNotify.success('FHIR bundle imported.')
                            search.refetch()
                          } catch (err) {
                            appNotify.error(getErrorMessage(err, 'FHIR import failed.'))
                          }
                        }
                        input.click()
                      }}
                    >
                      <Icon icon="upload" size={14} /> FHIR Import
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-light text-start d-flex align-items-center gap-2"
                      disabled={selectedIds.length === 0}
                      onClick={async () => {
                        setBulkMenuOpen(false)
                        try {
                          await patientsApi.exportPatientRecords({ patientIds: [...selectedIds], format: 'ccda' })
                          appNotify.success(`C-CDA ready for ${selectedIds.length} patient(s).`)
                        } catch (err) {
                          appNotify.error(getErrorMessage(err, 'C-CDA export failed.'))
                        }
                      }}
                    >
                      <Icon icon="file" size={14} /> C-CDA Export
                    </button>
                  </div>
                )}
              </div>
              {criteria.status !== 'inactive' ? (
                <span className="sn-pill sn-pill--ok">
                  <span className="sn-pill__dot" />
                  Active
                </span>
              ) : null}
              {criteria.status !== 'active' ? (
                <span className="sn-pill sn-pill--muted">
                  <span className="sn-pill__dot" />
                  Inactive
                </span>
              ) : null}
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm btn-icon pat-filters__settings"
                onClick={openDetailSettings}
                aria-haspopup="dialog"
                aria-label={`Choose which patient details to show, ${detailKeys.keys.length} selected`}
                title="Choose which patient details to show"
              >
                <Icon icon="settings" size={16} />
              </button>
              <div
                className="position-relative"
                style={{ display: 'inline-flex', alignItems: 'center' }}
                onMouseEnter={() => {
                  clearTimeout(infoTimerRef.current)
                  setShowInfo(true)
                }}
                onMouseLeave={() => {
                  clearTimeout(infoTimerRef.current)
                  infoTimerRef.current = setTimeout(() => setShowInfo(false), 160)
                }}
              >
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    width: 30,
                    height: 30,
                    padding: 0,
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    color: '#6d28d9'
                  }}
                  aria-label="Patients Guide"
                  aria-haspopup="true"
                  aria-expanded={showInfo}
                  onFocus={() => setShowInfo(true)}
                  onBlur={() => setShowInfo(false)}
                >
                  <Icon icon="info" size={15} />
                </button>
                {showInfo && (
                  <div
                    className="position-absolute end-0"
                    role="tooltip"
                    style={{
                      top: '100%',
                      marginTop: 8,
                      width: 520,
                      maxHeight: 430,
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      zIndex: 9999,
                      background: '#fff',
                      border: '1px solid #e9e6f5',
                      borderRadius: 14,
                      boxShadow: '0 18px 44px rgba(76, 29, 149, .16), 0 2px 8px rgba(17, 24, 39, .06)',
                      fontSize: 12.5,
                      lineHeight: 1.45,
                      textAlign: 'left'
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: -6,
                        right: 11,
                        width: 11,
                        height: 11,
                        background: '#f6f4ff',
                        borderLeft: '1px solid #e9e6f5',
                        borderTop: '1px solid #e9e6f5',
                        transform: 'rotate(45deg)',
                        borderRadius: 2
                      }}
                    />
                    <div
                      className="d-flex align-items-center gap-2"
                      style={{
                        padding: '9px 14px',
                        background: 'linear-gradient(180deg, #f6f4ff 0%, #f3f0ff 100%)',
                        borderBottom: '1px solid #ece9f8',
                        flex: '0 0 auto'
                      }}
                    >
                      <span
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          background: '#ede9fe',
                          color: '#6d28d9',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flex: '0 0 auto'
                        }}
                      >
                        <Icon icon="info" size={13} />
                      </span>
                      <span style={{ fontWeight: 600, fontSize: 13, color: '#4c1d95', letterSpacing: '.01em' }}>
                        How Patients Module Works
                      </span>
                    </div>
                    <div style={{ overflowY: 'auto', padding: '10px 14px' }}>
                      {PATIENTS_HELP.map(item => (
                        <div
                          key={item.label}
                          className="d-flex gap-2"
                          style={{ padding: '7px 0', borderTop: item === PATIENTS_HELP[0] ? 'none' : '1px solid #f3f4f6' }}
                        >
                          <span
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 7,
                              background: '#f5f3ff',
                              color: '#7c3aed',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flex: '0 0 auto',
                              marginTop: 1
                            }}
                          >
                            <Icon icon={item.icon} size={13} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, color: '#111827', fontSize: 12.5 }}>{item.label}</div>
                            <div style={{ color: '#4b5563', marginTop: 1 }}>{item.text}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

                    <PatientTable
            selectedIds={selectedIds}
            onToggleSelect={id => setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])}
            onToggleSelectAll={ids => setSelectedIds(prev => ids.every(id => prev.includes(id)) ? [] : ids)}
            rows={rows}
            sortState={tableSort}
            onSortChange={setTableSort}
            providers={providers}
            loading={loading}
            hasSearched={hasSearched}
            onEdit={openEdit}
            onToggleStatus={askToggleStatus}
            onDelete={askDelete}
            isOpen={expansion.isOpen}
            onToggleRowExpand={expansion.toggleRow}
            onToggleAll={expansion.toggleAll}
            detailOf={expansion.detailOf}
            onRetryDetail={expansion.retry}
            selectedKeys={detailKeys.keys}
            onOpenSettings={openDetailSettings}
          />

          <PatientPager
            pageNumber={pageNumber}
            pageSize={pageSize}
            rowCount={rows.length}
            totalRecords={search.error ? 0 : (search.pagination?.totalRecords || rows.length)}
            totalPages={search.error ? 1 : (search.pagination?.totalPages || Math.max(1, Math.ceil((search.pagination?.totalRecords || rows.length) / pageSize)))}
            disabled={search.isLoading || search.isFetching}
            onPageChange={setPageNumber}
            onPageSizeChange={size => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
      </section>
      </div>
    </div>
  )

  if (view === 'form') {
    /* The form is an overlay dialog now, so the list keeps rendering behind it
       instead of being unmounted. Nothing about the list's data changes: the same
       hooks, the same query cache and the same scroll position are still there
       when the dialog closes. */
    return (
      <div className="sn-page patient-module">
        <PatientForm
          inline
          mode={mode}
          values={values || {}}
          errors={errors}
          activeGroup={activeGroup}
          onGroupChange={changeGroup}
          onChange={handleChange}
          onBlur={handleBlur}
          onSubmit={submit}
          submitAttempt={submitAttempt}
          onCancel={requestClose}
          onReset={handleReset}
          saving={saving}
          loading={loadingRecord}
          providers={providers}
          referringProviders={referringList.referringProviders || []}
          userOptions={userList.users || []}
          referenceLoading={Boolean(referringList.isLoading || userList.isLoading)}
          dirty={dirty}
          patientId={patientId}
          insuranceSaving={insuranceSaving}
          onInsuranceDirtyChange={setInsuranceDirty}
          onInsuranceSavingChange={setInsuranceSaving}
          notify={notify}
          hasRecord={Boolean(patientId)}
        />

        <ConfirmDialog
          open={Boolean(confirm)}
          title={confirm?.title || ''}
          text={confirm?.text || ''}
          confirmLabel={confirm?.confirmLabel || 'Confirm'}
          cancelLabel={confirm?.cancelLabel || 'Cancel'}
          tone={confirm?.tone || 'warn'}
          busy={confirmBusy}
          onConfirm={confirmAction}
          onCancel={() => (confirmBusy ? null : setConfirm(null))}
        />
      </div>
    )
  }

  return (
    <div className="sn-page patient-module">
      {listView}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title || ''}
        text={confirm?.text || ''}
        confirmLabel={confirm?.confirmLabel || 'Confirm'}
        cancelLabel={confirm?.cancelLabel || 'Cancel'}
        tone={confirm?.tone || 'warn'}
        busy={confirmBusy}
        onConfirm={confirmAction}
        onCancel={() => (confirmBusy ? null : setConfirm(null))}
      />

      <PatientDetailSettings
        open={detailSettingsOpen}
        value={detailKeys.keys}
        onApply={applyDetailSettings}
        onCancel={closeDetailSettings}
        patients={detailPatientOptions}
        openIds={expansion.openIdsForSettings}
        onApplyExpansion={expansion.setOpen}
      />

      <PatientsApiLog open={apiLogOpen} onClose={() => setApiLogOpen(false)} />

      <DuplicateMergeDialog
        /* Fallback: sirf tab jab drawer band ho (drawer khula ho to wohi kaafi hai). */
        open={Boolean(mergePair) && !mergeModalOpen}
        primaryCandidate={mergePair?.[0]}
        secondaryCandidate={mergePair?.[1]}
        onCancel={() => setMergePair(null)}
        onConfirmMerge={() => handleConfirmMerge({ source: mergePair?.[0], target: mergePair?.[1] })}
      />

      {/* Merge Tool — bada modal hata kar side drawer (Scheduler settings jaisa).
          Poora merge kaam drawer ke andar hai: search → compare → drag/drop →
          confirm. State aur `handleConfirmMerge` bilkul wohi hain. */}
      <PatientMergeDrawer
        open={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        /* List par 2 patients select karke "Merge 2 patients" dabaya ho to wohi
           drawer mein pehle se bhare aate hain. */
        defaultSource={mergePair?.[0] || null}
        defaultTarget={mergePair?.[1] || null}
        onApplyDefaults={({ source, target }) => {
          if (source) {
            setMergePatientA(source)
            setMergeQueryA(`${fullName(source) || source.name || 'Patient'} (No: ${source.practicePatientNo || '—'})`)
          }
          if (target) {
            setMergePatientB(target)
            setMergeQueryB(`${fullName(target) || target.name || 'Patient'} (No: ${target.practicePatientNo || '—'})`)
          }
          if (source && target) setMergeCompared(true)
        }}
        patientA={mergePatientA}
        patientB={mergePatientB}
        queryA={mergeQueryA}
        queryB={mergeQueryB}
        onQueryAChange={(value) => { setMergeQueryA(value); setMergePatientA(null); setMergeCompared(false) }}
        onQueryBChange={(value) => { setMergeQueryB(value); setMergePatientB(null); setMergeCompared(false) }}
        onSelectA={(row) => { setMergePatientA(row); setMergeQueryA(`${fullName(row) || row.name || 'Patient'} (No: ${row.practicePatientNo || '—'})`) }}
        onSelectB={(row) => { setMergePatientB(row); setMergeQueryB(`${fullName(row) || row.name || 'Patient'} (No: ${row.practicePatientNo || '—'})`) }}
        compared={mergeCompared}
        onCompare={(value) => setMergeCompared(Boolean(value))}
        movedKeys={mergeMovedKeys}
        setMovedKeys={setMergeMovedKeys}
        openGroups={mergeOpenGroups}
        setOpenGroups={setMergeOpenGroups}
        targetOpenGroups={mergeTargetOpenGroups}
        setTargetOpenGroups={setMergeTargetOpenGroups}
        onConfirmMerge={async () => {
          const pair = { source: mergePatientA, target: mergePatientB }
          setMergeModalOpen(false)
          setMergePair(null)
          await handleConfirmMerge(pair)
        }}
      />

      {loadingPatient && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(15, 23, 42, 0.35)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 18,
              padding: '28px 36px',
              boxShadow: '0 24px 50px rgba(15, 23, 42, 0.22)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
              border: '1px solid #ede9fe',
            }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                border: '3.5px solid #ede9fe',
                borderTopColor: '#6d28d9',
                animation: 'spin 0.75s linear infinite',
              }}
            />
            <span style={{ fontSize: 15, fontWeight: 600, color: '#1e293b' }}>
              Loading patient record...
            </span>
          </div>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>,
        document.body
      )}
    </div>
  )
}
