import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CLAIM_SECTIONS } from './constants'
import { AccordionSection, Alert, ConfirmDialog, Dialog, Icon, PageHeader, Pill } from '../../components/sn'
import { getErrorMessage, notify } from '../../utils/notifications'
import { authStorage } from '../../services/authStorage'
import { useProviders } from '../../query/hooks/usePatients'
import {
  useAddClaimNote,
  useAssignClaim,
  useClaimAdditionalInfo,
  useSaveClaimAdditionalInfo,
  useAssignableUsers,
  useClaimLookups,
  useClaimRecord,
  useClaimSearch,
  useCloneClaim,
  useDeleteClaim,
  useHoldClaim,
  useLockClaim,
  usePayers,
  useSaveClaim,
  useScrubClaim,
  useSendEligibility,
  useVoidClaim
} from '../../query/hooks/useClaims'
import { claimsApi } from './claimsApi'
import {
  buildClaimAdditionalInfoPayload,
  buildClaimsCsv,
  buildEligibilityRequest,
  buildSavePayload,
  downloadBlob,
  emptyClaim,
  normalizeClaimAdditionalInfo,
  formatMoney,
  scrubClaim,
  scrubSummary,
  validateClaim,
  validateField
} from './claimsHelpers'
import ClaimFilters from './components/ClaimFilters'
import ClaimForm, { defaultLocked } from './components/ClaimForm'
import ClaimPrint from './components/ClaimPrint'
import ClaimTable from './components/ClaimTable'
import BatchDialog from './components/BatchDialog'
import ProviderEditDialog from '../Provider/components/ProviderEditDialog'
import './claims.css'
import './claims-v2.css'

const EMPTY_FILTERS = Object.freeze({
  patientName: '',
  patientId: '',
  payerName: '',
  fromDate: '',
  toDate: '',
  dosFrom: '',
  dosTo: '',
  insuranceId: '',
  pos: '',
  status: '',
  claimNumber: '',
  providerId: '',
  aging: '',
  scrubStatus: '',
  assignedToUserId: '',
  pageNumber: 1,
  pageSize: 10,
  sortBy: '',
  sortDir: '',
  allClaims: false
})

const NO_ROWS = Object.freeze([])
const FILTER_KEYS = ['patientName', 'patientId', 'payerName', 'fromDate', 'toDate', 'dosFrom', 'dosTo', 'pos', 'status', 'claimNumber', 'providerId', 'aging', 'scrubStatus', 'assignedToUserId']
/* API sortBy → register column key (inverse of ClaimTable.SORT_BY) */
const SORT_KEY = { id: 'id', patientName: 'patientName', providerName: 'providerName', dateofservice: 'dateofservice', totalCharges: 'totalCharges', amountPaid: 'amountPaid', balance: 'balance', age: 'ageDays', status: 'claimStatus' }
const EMPTY_PAYMENT_STATE = Object.freeze({ rows: [], summary: null })
const COMBINED_FORM_KEYS = Object.freeze([
  'conditionId', 'additionalInfoId', 'conditionEmployment', 'conditionAutoAccident', 'autoAccidentState', 'conditionOther',
  'accidentDate', 'currentIllnessDate', 'currentIllnessQualifier', 'otherDate', 'otherDateQualifier', 'fromdate', 'todate',
  'hospitalizedFrom', 'throughdate', 'initialTreatmentDate', 'lastSeenDate', 'disabilityFrom', 'disabilityTo', 'hours',
  'pregnancyIndicator', 'delayReasonCode', 'referringQualifier', 'e_claimnote', 'outsideLab', 'outsideLabCharges',
  'submit_rea', 'claim_code', 'prior_auth', 'referralNumber', 'cliaNumber', 'patientAccountNumber', 'acceptassignment',
  'releaseOfInformation', 'assignmentOfBenefits', 'patientSignatureOnFile', 'insuredSignatureOnFile', 'claimNote',
  'claimFrequencyCode', 'mammographyCertNumber', 'serviceAuthorizationException', 'attachmentControlNumber',
  'attachmentReportType', 'attachmentTransmission', 'claimAdditionalPayment', 'payments'
])
const isFiltered = value => FILTER_KEYS.some(key => value[key] !== '' && value[key] !== null && value[key] !== undefined)

const FIELD_LABELS = Object.fromEntries(CLAIM_SECTIONS.flatMap(section => section.fields.map(field => [field.name, field.label])))
const labelFor = name => FIELD_LABELS[name] || name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())

/** `ApiError.fields` (names the server rejected) → `{ name: message }` for the form. */
function serverFieldErrors(error) {
  const out = {}
  for (const name of error?.fields || []) out[name] = `${labelFor(name)} is not valid. Please check it.`
  return out
}

function describeError(error, fallback) {
  if (!error) return null
  return { tone: 'error', text: getErrorMessage(error, fallback) }
}

export default function Claims() {
  const me = useMemo(() => authStorage.getUser() || {}, [])

  /* ------------------------------ search ------------------------------- */
  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)

  const search = useClaimSearch(filters)
  const searchRows = search.rows
  const searchError = search.error
  /* Provider / aging / paging / sorting are all server-side now (SearchClaimsRequest). */
  const rows = useMemo(() => (searchError ? NO_ROWS : searchRows), [searchError, searchRows])
  const page = search.page
  const sort = useMemo(() => ({ key: SORT_KEY[filters.sortBy] || filters.sortBy || '', desc: filters.sortDir === 'desc' }), [filters.sortBy, filters.sortDir])
  const payers = usePayers()
  const providerList = useProviders()
  const providers = providerList.providers

  /* Every new search starts on page 1; the current page size / sort are kept. */
  const runSearch = () => {
    const next = { ...draft, pageNumber: 1, pageSize: filters.pageSize, sortBy: filters.sortBy, sortDir: filters.sortDir }
    if (JSON.stringify(next) === JSON.stringify(filters)) {
      search.refetch()
      return
    }
    setFilters(next)
  }
  const clearSearch = () => {
    const next = { ...EMPTY_FILTERS, allClaims: filters.allClaims, pageSize: filters.pageSize }
    setDraft(next)
    setFilters(next)
  }
  const goToPage = pageNumber => setFilters(current => ({ ...current, pageNumber: Math.max(1, Number(pageNumber) || 1) }))
  const changePageSize = pageSize => setFilters(current => ({ ...current, pageSize: Number(pageSize) || 10, pageNumber: 1 }))
  const changeSort = ({ sortBy, sortDir }) => setFilters(current => ({ ...current, sortBy, sortDir, pageNumber: 1 }))
  const toggleAll = checked => {
    const next = { ...filters, allClaims: checked }
    setDraft(current => ({ ...current, allClaims: checked }))
    setFilters(next)
  }

  /* ----------------------------- selection ----------------------------- */
  const [selectedIds, setSelectedIds] = useState([])
  useEffect(() => {
    setSelectedIds(current => {
      if (!current.length) return current
      const kept = current.filter(id => rows.some(row => row.id === id))
      return kept.length === current.length ? current : kept
    })
  }, [rows])

  /* ------------------------------- form -------------------------------- */
  const [formOpen, setFormOpen] = useState(false)
  const [mode, setMode] = useState('create')
  const [recordId, setRecordId] = useState(0)
  const editingId = formOpen && mode === 'edit' ? recordId : null
  const record = useClaimRecord(editingId)
  const lookups = useClaimLookups()
  /* Combined Condition · Additional Info · Payment record keyed by claim id. */
  const additional = useClaimAdditionalInfo(editingId)
  const saveAdditional = useSaveClaimAdditionalInfo()

  const [values, setValues] = useState(null)
  const [baseline, setBaseline] = useState('')
  const [combinedDataReady, setCombinedDataReady] = useState(false)
  const [errors, setErrors] = useState({})
  const [formBanner, setFormBanner] = useState(null)
  const [submitAttempt, setSubmitAttempt] = useState(0)
  const [printSnapshot, setPrintSnapshot] = useState(null)
  const [locked, setLocked] = useState(false)

  /* scrub results: live for the open dialog + a per-claim summary for the register */
  /* Payer-rule issues from the last API scrub. The client-side layer is NOT
     stored: it is recomputed from the live form values, so fixing a field
     removes its issue from the list immediately — no API call needed. */
  const [remoteIssues, setRemoteIssues] = useState([])
  const [scrubbedAt, setScrubbedAt] = useState(null)
  const [scrubById, setScrubById] = useState({})

  const saveClaim = useSaveClaim()
  const deleteClaim = useDeleteClaim()
  const lockClaim = useLockClaim()
  const holdClaim = useHoldClaim()
  const assignClaim = useAssignClaim()
  const cloneClaim = useCloneClaim()
  const voidClaim = useVoidClaim()
  const addNote = useAddClaimNote()
  const assignees = useAssignableUsers()
  const actionBusy = lockClaim.isPending || holdClaim.isPending || assignClaim.isPending || cloneClaim.isPending || voidClaim.isPending || addNote.isPending
  const scrubber = useScrubClaim()
  const eligibility = useSendEligibility()

  const valuesRef = useRef(values)
  /* signature of the last validation failure we spoke about (see notifyValidation) */
  const lastValidation = useRef({ key: '', at: 0 })
  useEffect(() => {
    valuesRef.current = values
  }, [values])
  useEffect(() => {
    setCombinedDataReady(false)
  }, [editingId])
  useEffect(() => {
    if (editingId && additional.isFetched && !additional.error) setCombinedDataReady(true)
  }, [editingId, additional.isFetched, additional.error])

  useEffect(() => {
    if (!editingId) return
    if (record.record && values === null) {
      /* Wait for the combined section call so the dirty-check baseline includes it. */
      if (!additional.isFetched) return
      const loaded = { ...record.record, ...additional.data, patient: { ...record.record.patient, claimId: record.record.id } }
      valuesRef.current = loaded
      setValues(loaded)
      setBaseline(JSON.stringify(loaded))
      setLocked(loaded.isLocked || defaultLocked('edit', loaded.claimStatus))
      return
    }
    const banner = describeError(record.error, 'The claim could not be loaded.')
    if (banner) setFormBanner(banner)
  }, [editingId, record.record, record.error, values, additional.isFetched, additional.data])

  const resetFormState = () => {
    setErrors({})
    setFormBanner(null)
    setSubmitAttempt(0)
    setRemoteIssues([])
    setScrubbedAt(null)
  }

  const openCreate = () => {
    const blank = emptyClaim()
    setMode('create')
    setRecordId(0)
    valuesRef.current = blank
    setValues(blank)
    setBaseline(JSON.stringify(blank))
    setLocked(false)
    resetFormState()
    setFormOpen(true)
  }

  const openEdit = row => {
    setMode('edit')
    setRecordId(row.id)
    valuesRef.current = null
    setValues(null)
    setBaseline('')
    setLocked(false)
    resetFormState()
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    valuesRef.current = null
    setValues(null)
    setBaseline('')
    setRecordId(0)
    setLocked(false)
    resetFormState()
    lastValidation.current = { key: '', at: 0 }
  }

  const dirty = useMemo(() => Boolean(values) && JSON.stringify(values) !== baseline, [values, baseline])

  const [discardAsk, setDiscardAsk] = useState(false)
  const requestClose = () => {
    if (!dirty) return closeForm()
    setDiscardAsk(true)
  }
  const confirmDiscard = () => {
    setDiscardAsk(false)
    closeForm()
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
      if (name === 'procedure') {
        for (const key of Object.keys(updated)) if (key.startsWith('procedure')) delete updated[key]
        return updated
      }
      const targets = name === 'useDateRange' || name === 'dateofservice' ? [name, 'endofservice']
        : name === 'fromdate' ? [name, 'todate']
          : name === 'submit_rea' ? [name, 'claim_code']
            : name === 'insuranceId' ? [name, 'policyNumber']
              : [name]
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
    const current = valuesRef.current
    if (!current) return
    const message = validateField(name, current)
    setErrors(previous => {
      const updated = { ...previous }
      if (message) updated[name] = message
      else delete updated[name]
      return updated
    })
  }

  const handleReset = () => {
    if (!values) return
    const restored = mode === 'edit' ? JSON.parse(baseline || '{}') : emptyClaim()
    valuesRef.current = restored
    setValues(restored)
    setErrors({})
    setFormBanner(null)
    setRemoteIssues([])
    setScrubbedAt(null)
  }

  /* Lock is persisted through POST /Claims/lock on saved claims; local-only on a new one. */
  const toggleLock = async () => {
    /* the checkbox and the Unlock button are disabled while the request is in
       flight (ClaimForm: `busy || actionBusy`); this guard is the belt-and-braces
       for a double-click/Enter pressed before that render lands. */
    if (lockClaim.isPending) return
    const next = !locked
    if (mode === 'edit' && recordId) {
      try {
        await lockClaim.mutateAsync({ id: recordId, locked: next })
        handleChange('isLocked', next)
        notifyOnce('success', next ? 'Claim locked.' : 'Claim unlocked.')
      } catch (error) {
        return notifyOnce('error', getErrorMessage(error, next ? 'The claim could not be locked.' : 'The claim could not be unlocked.'))
      }
    } else if (next && dirty) notifyOnce('info', 'Locked — your unsaved edits are kept; unlock to continue.')
    setLocked(next)
  }

  /* ---------------------- hold / assign / clone / void / note ---------------------- */
  const runAction = async (mutation, args, okText, failText, after) => {
    try {
      const result = await mutation.mutateAsync(args)
      notifyOnce('success', okText)
      after?.(result)
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, failText))
    }
  }
  const holdCurrent = (onHold, reason) => runAction(holdClaim, { id: recordId, onHold, reason }, onHold ? 'Claim put on hold.' : 'Hold released.', 'The hold could not be changed.', () => { handleChange('onHold', onHold); handleChange('holdReason', onHold ? reason : '') })
  const assignCurrent = userId => runAction(assignClaim, { id: recordId, assignedToUserId: userId }, 'Claim assigned.', 'The claim could not be assigned.', () => handleChange('assignedToUserId', userId))
  const addNoteCurrent = note => runAction(addNote, { claimId: recordId, note, type: 'General' }, 'Note added.', 'The note could not be added.')
  const cloneCurrent = () => runAction(cloneClaim, recordId, 'Claim cloned — it is now in the register.', 'The claim could not be cloned.', result => {
    const newId = Number(result?.id ?? result?.data?.id ?? result)
    closeForm()
    if (newId > 0) openEdit({ id: newId })
  })
  /* ---------------- combined claim data (needs a saved claim id) ---------------- */
  const combinedDataError = mode === 'edit' && Boolean(additional.error) && !combinedDataReady
  const sectionErrors = names => {
    const current = valuesRef.current
    const found = {}
    for (const name of names) { const message = validateField(name, current); if (message) found[name] = message }
    return found
  }
  const markCombinedDataSaved = (result, refreshed = null, additions = {}) => {
    const current = valuesRef.current || {}
    const id = Number(result?.id ?? result?.data?.id ?? result?.additionalInfoId ?? result?.data?.additionalInfoId) ||
      Number(refreshed?.additionalInfoId || refreshed?.conditionId) ||
      Number(current.additionalInfoId || current.conditionId) || 0
    const next = { ...current, ...additions, conditionId: id, additionalInfoId: id }
    valuesRef.current = next
    setValues(next)
    setCombinedDataReady(true)
    let previousBaseline = {}
    try { previousBaseline = JSON.parse(baseline || '{}') } catch { /* retain the empty baseline */ }
    const savedCombinedFields = Object.fromEntries(COMBINED_FORM_KEYS
      .filter(key => Object.prototype.hasOwnProperty.call(next, key))
      .map(key => [key, next[key]]))
    setBaseline(JSON.stringify({ ...previousBaseline, ...savedCombinedFields }))
    return id
  }
  const retryCombinedData = async () => {
    try {
      const refreshed = await additional.refetch()
      if (refreshed?.isError) throw refreshed.error
      markCombinedDataSaved({}, refreshed?.data || {})
      notifyOnce('success', 'Combined claim data loaded.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'Combined claim data could not be loaded.'))
    }
  }
  const saveConditionSection = async () => {
    if (combinedDataError) return notifyOnce('warning', 'Load the combined claim data before saving this section.')
    if (!recordId) return notifyOnce('warning', 'Save the claim first.')
    const bad = sectionErrors(['autoAccidentState', 'currentIllnessQualifier', 'otherDateQualifier', 'todate', 'hours'])
    if (Object.keys(bad).length) { setErrors(previous => ({ ...previous, ...bad })); setSubmitAttempt(a => a + 1); return notifyOnce('error', 'Please fix the highlighted fields in Condition & Dates.') }
    try {
      const result = await saveAdditional.mutateAsync(buildClaimAdditionalInfoPayload(valuesRef.current, recordId))
      const refreshed = await additional.refetch()
      markCombinedDataSaved(result, refreshed?.data)
      notifyOnce('success', 'Condition & Dates saved.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'Condition & Dates could not be saved.'))
    }
  }
  const saveAdditionalSection = async () => {
    if (combinedDataError) return notifyOnce('warning', 'Load the combined claim data before saving this section.')
    if (!recordId) return notifyOnce('warning', 'Save the claim first.')
    const bad = sectionErrors(['claim_code', 'outsideLabCharges', 'e_claimnote'])
    if (Object.keys(bad).length) { setErrors(previous => ({ ...previous, ...bad })); setSubmitAttempt(a => a + 1); return notifyOnce('error', 'Please fix the highlighted fields in Additional Claim Info.') }
    try {
      const result = await saveAdditional.mutateAsync(buildClaimAdditionalInfoPayload(valuesRef.current, recordId))
      const refreshed = await additional.refetch()
      markCombinedDataSaved(result, refreshed?.data)
      notifyOnce('success', 'Additional claim info saved.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'Additional claim info could not be saved.'))
    }
  }
  const postPayment = async form => {
    if (combinedDataError) { notifyOnce('warning', 'Load the combined claim data before saving a payment.'); return false }
    if (!recordId) { notifyOnce('warning', 'Save the claim first.'); return false }
    const current = valuesRef.current
    const payer = payers.options.find(option => option.id === Number(current.insuranceId))
    try {
      const payload = buildClaimAdditionalInfoPayload(current, recordId, {
        paymentForm: form,
        insuranceId: current.insuranceId,
        payerName: payer?.label || current.insuranceName
      })
      const result = await saveAdditional.mutateAsync(payload)
      const refreshed = await additional.refetch()
      const paymentState = !refreshed?.isError && refreshed?.data?.claimAdditionalPayment
        ? refreshed.data
        : normalizeClaimAdditionalInfo(payload)
      markCombinedDataSaved(result, refreshed?.data, {
        claimAdditionalPayment: paymentState.claimAdditionalPayment,
        payments: paymentState.payments || EMPTY_PAYMENT_STATE
      })
      notifyOnce('success', 'Payment saved with the combined claim details.')
      return true
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The payment could not be saved.'))
      return false
    }
  }

  const [voidAsk, setVoidAsk] = useState(false)
  const voidCurrent = () => runAction(voidClaim, recordId, 'Claim voided.', 'The claim could not be voided.', () => { setVoidAsk(false); closeForm() })

  /* ------------------------------- scrub ------------------------------- */
  const runScrub = useCallback(async () => {
    const current = valuesRef.current
    if (!current) return null
    /* layers 1–2: client; layer 3: payer rules from the API (best effort). */
    const local = scrubClaim(current, { diagnoses: lookups.diagnoses || [], procedures: lookups.procedures || [] })
    let remote = []
    let remoteFailed = false
    try {
      remote = await scrubber.mutateAsync(buildSavePayload({ ...current, id: mode === 'edit' ? recordId : 0 }))
    } catch (error) {
      remoteFailed = true
      if (error?.status && error.status !== 404 && error.status !== 405) notifyOnce('warning', getErrorMessage(error, 'Payer-rule scrub is unavailable; showing local checks only.'))
    }
    const seen = new Set(local.map(issue => issue.text.toLowerCase()))
    const remoteOnly = remote.filter(issue => !seen.has(issue.text.toLowerCase())).map(issue => ({ ...issue, source: issue.source || 'payer' }))
    const merged = [...local, ...remoteOnly]
    const at = new Date().toISOString()
    setRemoteIssues(remoteOnly)
    setScrubbedAt(at)
    const summary = scrubSummary(merged)
    if (mode === 'edit' && recordId) setScrubById(map => ({ ...map, [recordId]: { ...summary, at } }))
    if (!summary.errors && !summary.warnings) notifyOnce('success', remoteFailed ? 'No local issues found (payer rules not checked).' : 'Claim is clean.')
    return summary
  }, [lookups.diagnoses, lookups.procedures, mode, recordId, scrubber])

  /* ---------------------------- eligibility ---------------------------- */
  const checkEligibility = async () => {
    const current = valuesRef.current
    if (!current || !(Number(current.patientId) > 0)) return notifyOnce('warning', 'Pick a patient first.')
    if (!(Number(current.insuranceId) > 0)) return notifyOnce('warning', 'Select the primary payer before checking eligibility.')
    const payer = payers.options.find(option => option.id === Number(current.insuranceId)) || null
    const provider = providers.find(option => String(option.value) === String(current.providerId)) || null
    try {
      await eligibility.mutateAsync(buildEligibilityRequest(current, { payer, provider, user: me }))
      notifyOnce('success', 'Eligibility request sent. The result is listed under Eligibility.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The eligibility request could not be sent.'))
    }
  }

  /* One message = one toast — for exactly as long as that toast is on screen.
     react-toastify closes it after 3.5 s (autoClose in utils/notifications.js),
     so 4 s covers it: ten clicks in a burst give one toast, and the very next
     click after it fades speaks again. The toastId below is belt-and-braces so
     a hover-paused toast (pauseOnHover) still cannot be duplicated. */
  const TOAST_LIVE_MS = 4000
  const shownToasts = useRef(new Map())
  const notifyOnce = (level, message) => {
    const text = String(message || '')
    if (!text) return
    const key = `${level}|${text}`
    const now = Date.now()
    const last = shownToasts.current.get(key) || 0
    if (now - last < TOAST_LIVE_MS) return
    shownToasts.current.set(key, now)
    const fn = notify[level] || notify.info
    if (typeof fn === 'function') fn(text, { toastId: key })
  }
  const notifyErrorOnce = message => notifyOnce('error', message)

  /* The form already answers every click by itself: submitAttempt opens the
     offending section, scrolls to the first bad field and focuses it, and the
     fields + the section badge are red. The toast therefore only needs to speak
     when the user is told something NEW — not once per click, and never on a
     stopwatch. Same error set = silent (one reminder per 30 s). */
  const notifyValidation = (count, keys) => {
    const key = `${count}|${[...keys].sort().join(',')}`
    const now = Date.now()
    if (key === lastValidation.current.key && now - lastValidation.current.at < TOAST_LIVE_MS) return
    lastValidation.current = { key, at: now }
    notifyOnce('error', count === 1 ? 'Please fix the highlighted field before saving.' : `Please fix the ${count} highlighted fields before saving.`)
  }

  /* `saveClaim.isPending` only turns true at the final mutateAsync. The scrub in
     front of it can take a second, and during that window every extra click
     started another whole submit — 4 clicks meant 4 scrubs, 4 saves, 4 toasts.
     A ref is set SYNCHRONOUSLY, so a second click can never slip through; the
     state is only there so the buttons can grey out. */
  const submitBusy = useRef(false)
  const [submitting, setSubmitting] = useState(false)

  /* -------------------------------- save ------------------------------- */
  const submit = async readyToSubmit => {
    const current = valuesRef.current
    if (!current || submitBusy.current || saveClaim.isPending || locked) return
    const result = validateClaim(current)
    if (result.count > 0) {
      setErrors(result.errors)
      setSubmitAttempt(attempt => attempt + 1)
      setFormBanner(null)
      notifyValidation(result.count, Object.keys(result.errors))
      return
    }
    submitBusy.current = true
    setSubmitting(true)
    try {
      if (readyToSubmit) {
        const summary = await runScrub()
        if (summary?.errors) {
          setFormBanner({ tone: 'error', text: `The scrubber found ${summary.errors} error${summary.errors === 1 ? '' : 's'}. Fix them (see Issues) before submitting.` })
          notifyErrorOnce('Scrub errors must be fixed before the claim can be submitted.')
          return
        }
      }
      setErrors({})
      setFormBanner(null)
      await saveClaim.mutateAsync({ payload: buildSavePayload({ ...current, id: mode === 'edit' ? recordId : 0 }), readyToSubmit })
      notifyOnce('success', readyToSubmit ? 'Claim saved and queued for submission.' : mode === 'create' ? 'Claim saved.' : 'Claim updated.')
      closeForm()
    } catch (error) {
      const rejected = serverFieldErrors(error)
      if (Object.keys(rejected).length) {
        setErrors(rejected)
        setSubmitAttempt(attempt => attempt + 1)
        const labels = Object.keys(rejected).map(labelFor).join(', ')
        const banner = { tone: 'error', text: `The server rejected: ${labels}. Please check ${Object.keys(rejected).length === 1 ? 'it' : 'them'} and save again.` }
        setFormBanner(banner)
        notifyErrorOnce(banner.text)
        return
      }
      const banner = describeError(error, 'The claim could not be saved.')
      setFormBanner(banner)
      notifyErrorOnce(banner?.text || 'The claim could not be saved. Nothing was changed.')
    } finally {
      submitBusy.current = false
      setSubmitting(false)
    }
  }

  /* ------------------------- CMS-1500 / HCFA PDF ------------------------ */
  const handleHcfaPdf = async () => {
    const current = valuesRef.current
    if (!current) return
    try {
      const { buildHcfaPdf, downloadBlob, hcfaFileName } = await import('./hcfaPdf')
      const blob = await buildHcfaPdf(current, { providers, facilities: lookups.facilities, payers: payers.options })
      downloadBlob(blob, hcfaFileName(current))
      notifyOnce('success', 'CMS-1500 PDF downloaded — the fields stay editable.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The CMS-1500 PDF could not be generated.'))
    }
  }

  /* ------------------------------- print ------------------------------- */
  const handlePrint = () => setPrintSnapshot(valuesRef.current ? { ...valuesRef.current } : null)
  useEffect(() => {
    if (!printSnapshot) return undefined
    const timer = setTimeout(() => {
      window.print()
      setPrintSnapshot(null)
    }, 150)
    return () => clearTimeout(timer)
  }, [printSnapshot])

  /* ------------------------------- delete ------------------------------ */
  const [confirm, setConfirm] = useState(null)
  const askDelete = row => setConfirm(row)
  const confirmDelete = async () => {
    if (!confirm) return
    try {
      await deleteClaim.mutateAsync(confirm.id)
      notifyOnce('success', `Claim ${confirm.id} deleted.`)
      setConfirm(null)
      if (formOpen && recordId === confirm.id) closeForm()
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The claim could not be deleted.'))
    }
  }

  /* ------------------------------- batch ------------------------------- */
  const [batch, setBatch] = useState({ open: false, result: null, error: '' })
  const [batchBusy, setBatchBusy] = useState(false)

  const generateBatch = async () => {
    if (!selectedIds.length) return notifyOnce('warning', 'Select at least one claim.')
    setBatchBusy(true)
    try {
      const result = await claimsApi.generateBatch(selectedIds)
      setBatch({ open: true, result })
      notifyOnce('success', 'Batch generated.')
    } catch (error) {
      /* Server refusals (e.g. "providerId is not billing provider") open the
         batch dialog in its error state instead of a toast. */
      const message = getErrorMessage(error, 'The batch could not be generated.')
      setBatch({ open: true, result: null, error: message, fixProviders: await billingProvidersOfSelection() })
    } finally {
      setBatchBusy(false)
    }
  }

  /* ---- "Fix provider" shortcut for provider-related batch refusals ---- */
  const [fixProvider, setFixProvider] = useState(null) // { id, name, claimIds }
  /** Group the selected claims by billing provider (rows first, GetClaimsById as fallback). */
  const billingProvidersOfSelection = async () => {
    const groups = new Map()
    for (const claimId of selectedIds) {
      const row = rows.find(r => String(r.id) === String(claimId))
      let providerId = Number(row?.billingProviderId || row?.providerId) || 0
      if (!providerId) {
        try { const detail = await claimsApi.getClaimById(claimId); providerId = Number(detail?.providerId || detail?.billingProviderId) || 0 } catch { /* leave 0 */ }
      }
      if (!providerId) continue
      const entry = groups.get(providerId) || { id: providerId, name: providers.find(p => String(p.id ?? p.value) === String(providerId))?.name || providers.find(p => String(p.id ?? p.value) === String(providerId))?.label || row?.providerName || `Provider #${providerId}`, claimIds: [] }
      entry.claimIds.push(claimId)
      groups.set(providerId, entry)
    }
    return [...groups.values()]
  }
  const openProviderFix = provider => setFixProvider(provider)
  const afterProviderSaved = () => {
    setFixProvider(null)
    setBatch({ open: false, result: null, error: '', fixProviders: [] })
    notifyOnce('info', 'Provider updated — generating the batch again…')
    generateBatch()
  }

  const uploadBatch = async () => {
    if (typeof batch.result !== 'string' || !batch.result) return
    if (claimsApi.isEdiContent(batch.result)) return notifyOnce('info', 'Download the 837 file and upload it to the clearinghouse — the API returned the file content, not a server path.')
    setBatchBusy(true)
    try {
      const answer = await claimsApi.uploadBatch(batch.result)
      if (typeof answer === 'string' && answer.includes('ACK')) notifyOnce('success', 'Upload acknowledged.')
      else notifyOnce('info', 'The batch was uploaded.')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The upload failed.'))
    } finally {
      setBatchBusy(false)
    }
  }

  const downloadBatchFile = async path => {
    const target = typeof path === 'string' && path ? path : batch.result
    if (typeof target !== 'string' || !target) return
    /* The API may return the 837 content directly — save it as-is. */
    if (claimsApi.isEdiContent(target)) {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
      downloadBlob(new Blob([target], { type: 'text/plain' }), `batch-${stamp}.837`)
      return
    }
    setBatchBusy(true)
    try {
      const blob = await claimsApi.downloadBatch(target)
      downloadBlob(new Blob([blob], { type: 'text/plain' }), 'batch.txt')
    } catch (error) {
      notifyOnce('error', getErrorMessage(error, 'The download failed.'))
    } finally {
      setBatchBusy(false)
    }
  }

  /* ------------------------------- export ------------------------------ */
  const exportRows = (picked, label) => {
    if (!picked.length) return notifyOnce('warning', 'Select at least one claim to export.')
    const csv = buildClaimsCsv(picked)
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${label}_${new Date().toISOString().slice(0, 10)}.csv`)
    notifyOnce('success', `Exported ${picked.length} claim${picked.length === 1 ? '' : 's'}.`)
  }
  const exportSelected = () => exportRows(rows.filter(row => selectedIds.includes(row.id)), 'claims_export')
  const exportFromDialog = (kind, arg) => {
    if (kind === 'batch') return downloadBatchFile(arg)
    const row = rows.find(item => item.id === recordId)
    if (row) return exportRows([row], `claim_${recordId}`)
    notifyOnce('info', 'Save the claim first, then export it from the register.')
  }

  /* ------------------------------- render ------------------------------ */
  const loading = search.isFetching
  const hasFilters = isFiltered(filters) || isFiltered(draft)
  const activeFilterCount = FILTER_KEYS.filter(key => key !== 'patientId' && filters[key] !== '' && filters[key] !== null && filters[key] !== undefined).length
  const stats = useMemo(() => {
    const total = page?.totalRecords ?? rows.length
    const inactive = rows.filter(row => row.inactive).length
    const summary = page?.summary
    const balance = summary ? summary.balance : rows.reduce((sum, row) => sum + (Number(row.balance) || 0), 0)
    return { total, inactive, active: total - inactive, balance, billed: summary?.billed ?? null, paid: summary?.paid ?? null, scrubErrors: summary?.scrubErrors ?? 0 }
  }, [rows, page])
  /* Live issue list: client checks against the CURRENT values + payer issues from the last scrub. */
  const issues = useMemo(() => {
    if (!scrubbedAt || !values) return []
    const local = scrubClaim(values, { diagnoses: lookups.diagnoses || [], procedures: lookups.procedures || [] })
    const seen = new Set(local.map(issue => issue.text.toLowerCase()))
    return [...local, ...remoteIssues.filter(issue => !seen.has(issue.text.toLowerCase()))]
  }, [scrubbedAt, values, remoteIssues, lookups.diagnoses, lookups.procedures])
  const liveSummary = scrubSummary(issues)
  const canSubmit = !scrubbedAt || !liveSummary.errors

  return (
    <div className="sn-page claims-module">
      <PageHeader title="Claims">
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => search.refetch()} disabled={loading}>
          <Icon icon="refresh" size={15} />
          Refresh
        </button>
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={generateBatch} disabled={batchBusy || !selectedIds.length} title={selectedIds.length ? `Generate a batch from ${selectedIds.length} claim(s)` : 'Select claims first'}>
          {batchBusy ? <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" /> : <Icon icon="FileText" size={15} />}
          Generate batch
        </button>
        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={exportSelected} disabled={!selectedIds.length} title={selectedIds.length ? `Export ${selectedIds.length} selected claim(s)` : 'Select claims first'}>
          <Icon icon="Download" size={15} />
          Export{selectedIds.length ? ` (${selectedIds.length})` : ''}
        </button>
        <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={openCreate}>
          <Icon icon="plus" size={15} />
          New claim
        </button>
      </PageHeader>

      <div className="sn-stack">
        <AccordionSection
          id="claims-search-filters"
          idPrefix="clm-filter-accordion"
          index={0}
          title={activeFilterCount ? `Filters (${activeFilterCount} active)` : 'Filters'}
          open={filtersOpen}
          onToggle={() => setFiltersOpen(open => !open)}
        >
            <ClaimFilters
              draft={draft}
              onChange={setDraft}
              onSubmit={runSearch}
              onClear={clearSearch}
              onToggleAll={toggleAll}
              payers={payers.options}
              payersLoading={payers.isLoading}
              providers={providers}
              providersLoading={providerList.isLoading}
              assignees={assignees.options}
              assigneesLoading={assignees.isLoading}
              total={stats.total}
              loading={loading}
              hasFilters={hasFilters}
              hasSearched={search.isFetched}
            />
        </AccordionSection>

        {search.error ? <Alert tone="error">{getErrorMessage(search.error, 'The claims could not be loaded.')}</Alert> : null}

        <section className="sn-card" aria-labelledby="clm-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="clm-results-title">Claims</h2>
            </div>
            <div className="d-flex align-items-center gap-2">
              {stats.total ? <Pill tone="info">{`${stats.total} total`}</Pill> : null}
              {stats.billed != null ? <Pill tone="muted">{`Billed ${formatMoney(stats.billed)}`}</Pill> : null}
              {stats.paid != null ? <Pill tone="ok">{`Paid ${formatMoney(stats.paid)}`}</Pill> : null}
              {stats.balance > 0 ? <Pill tone="warn">{`Outstanding ${formatMoney(stats.balance)}`}</Pill> : null}
              {stats.scrubErrors ? <Pill tone="danger">{`${stats.scrubErrors} scrub error${stats.scrubErrors === 1 ? '' : 's'}`}</Pill> : null}
              {stats.inactive ? <Pill tone="muted">{`${stats.inactive} inactive`}</Pill> : null}
              {selectedIds.length ? (
                <>
                  <Pill tone="warn">{`${selectedIds.length} selected`}</Pill>
                  <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setSelectedIds([])}>Clear selection</button>
                </>
              ) : null}
            </div>
          </div>
          <ClaimTable
            rows={rows}
            page={page}
            sort={sort}
            onPageChange={goToPage}
            onPageSizeChange={changePageSize}
            onSortChange={changeSort}
            loading={search.isFetching}
            hasSearched={search.isFetched}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onOpen={openEdit}
            onDelete={askDelete}
            scrubById={scrubById}
            providers={providers}
          />
        </section>
      </div>

      {formOpen ? (
        <Dialog
          title={mode === 'create' ? 'New claim' : `Claim ${recordId}`}
          subtitle={mode === 'edit' && values ? [values.patient?.name, values.claimStatus].filter(Boolean).join(' · ') : 'Professional (CMS-1500)'}
          onClose={requestClose}
          busy={saveClaim.isPending}
          size="xl"
          panelClassName="sn-dialog__panel--claim sn-dialog__panel--claim-v2"
          labelledBy="clm-dialog-title"
        >
          <ClaimForm
            mode={mode}
            values={values}
            errors={errors}
            onChange={handleChange}
            onBlur={handleBlur}
            onSubmit={submit}
            onCancel={requestClose}
            onReset={handleReset}
            onPrint={handlePrint}
            onHcfaPdf={handleHcfaPdf}
            onDelete={() => (recordId ? askDelete({ id: recordId }) : null)}
            onExport={exportFromDialog}
            onScrub={runScrub}
            issues={issues}
            scrubBusy={scrubber.isPending}
            scrubbedAt={scrubbedAt}
            locked={locked}
            onToggleLock={toggleLock}
            onCheckEligibility={checkEligibility}
            eligibilityBusy={eligibility.isPending}
            onHold={holdCurrent}
            onAssign={assignCurrent}
            onClone={cloneCurrent}
            onVoid={() => setVoidAsk(true)}
            onAddNote={addNoteCurrent}
            assignees={assignees.options}
            assigneesLoading={assignees.isLoading}
            actionBusy={actionBusy}
            onSaveCondition={saveConditionSection}
            conditionSaving={saveAdditional.isPending}
            conditionLoading={additional.isLoading}
            combinedDataError={combinedDataError}
            onRetryCombinedData={retryCombinedData}
            onSaveAdditional={saveAdditionalSection}
            additionalSaving={saveAdditional.isPending}
            additionalLoading={additional.isLoading}
            payments={values?.payments || additional.data?.payments || EMPTY_PAYMENT_STATE}
            paymentsLoading={additional.isLoading}
            onAddPayment={postPayment}
            paymentSaving={saveAdditional.isPending}
            saving={saveClaim.isPending}
            submitting={submitting}
            loading={record.isLoading || (mode === 'edit' && values === null)}
            banner={formBanner}
            dirty={dirty}
            submitAttempt={submitAttempt}
            providers={providers}
            providersLoading={providerList.isLoading}
            lookups={lookups}
            payers={payers.options}
            canSubmit={canSubmit}
          />
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={Boolean(confirm)}
        title="Delete this claim?"
        text={confirm ? `Claim ${confirm.id} will be permanently deleted. This cannot be undone.` : ''}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        busy={deleteClaim.isPending}
        onConfirm={confirmDelete}
        onCancel={() => (deleteClaim.isPending ? null : setConfirm(null))}
      />

      <ConfirmDialog
        open={voidAsk}
        title="Void this claim?"
        text={`Claim ${recordId} will be voided (status Void). Use Clone first if you need a corrected copy.`}
        confirmLabel="Void claim"
        cancelLabel="Cancel"
        tone="danger"
        busy={voidClaim.isPending}
        onConfirm={voidCurrent}
        onCancel={() => (voidClaim.isPending ? null : setVoidAsk(false))}
        idPrefix="clm-void"
      />

      <ConfirmDialog
        open={discardAsk}
        title="Discard unsaved changes?"
        text="Anything you have typed on this form will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="warn"
        onConfirm={confirmDiscard}
        onCancel={() => setDiscardAsk(false)}
        idPrefix="clm-discard"
      />

      <BatchDialog open={batch.open} result={batch.result} error={batch.error} fixProviders={batch.fixProviders || []} onFixProvider={openProviderFix} busy={batchBusy} onUpload={uploadBatch} onDownload={() => downloadBatchFile()} onClose={() => (batchBusy ? null : setBatch({ open: false, result: null, error: "", fixProviders: [] }))} />

      {fixProvider ? (
        <ProviderEditDialog
          providerId={fixProvider.id}
          reason={`${batch.error || 'The batch was refused.'} — mark this provider as a Billing provider, then save to retry the batch.`}
          focusSection="identifiers"
          onSaved={afterProviderSaved}
          onClose={() => setFixProvider(null)}
        />
      ) : null}
      <ClaimPrint snapshot={printSnapshot} providers={providers} facilities={lookups.facilities} />
    </div>
  )
}
