import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AccordionSection, ConfirmDialog, Field, Icon } from '../../../components/sn'
import EligibilityPanel from './EligibilityPanel'
import { SearchSelect, SearchSelectStyles } from './SearchSelect'
import {
  usePatientAuthorizationList,
  useDeletePatientAuthorization,
  useSavePatientAuthorization,
  usePatientInsuranceByType,
  usePatientInsurancePlans,
  useSavePatientInsurance,
  useProviders,
  useInsuranceCoverage,
  useSaveInsuranceCoverage,
  useUploadInsuranceCardImages,
  useCancelInsuranceCardUpload
} from '../patientsHooks'
import patientsApi, { newIdempotencyKey } from '../patientsApi'
import { toDateInput, toInt, toRawText } from '../patientsHelpers'
import {
  AUTH_FIELDS,
  AUTH_EXTENSION_FIELDS,
  INSURANCE_FIELDS,
  INSURANCE_FIELD_BY_NAME,
  INSURANCE_SECTIONS,
  INSURANCE_SEARCH_MODES,
  INSURANCE_TYPES,
  emptyAuthorization,
  emptyInsurance
} from '../insuranceConstants'
import {
  authFieldKey,
  buildCoverageChanges,
  buildInsurancePayload,
  normalizeInsuranceDetail,
  authorizationRowFromRecord,
  savedInsuranceMatchesDraft,
  validateInsurance
} from '../insuranceHelpers'

const EDITOR_SECTIONS = INSURANCE_SECTIONS.filter(section => section.key !== 'insurance-status')

/* Coverage Profile / COB ke options — static list. Round 42: ye wapas native
   <select> hain (jaisa original design tha); koi autocomplete nahi. */
const COVERAGE_PROFILE_OPTIONS = [
  { value: 'commercial', label: 'Commercial / Standard' },
  { value: 'workers_comp', label: "Workers' Compensation" },
  { value: 'auto_accident', label: 'Auto Accident' },
  { value: 'self_pay', label: 'Self-Pay' }
]
const COB_OPTIONS = [
  { value: 'primary', label: 'Primary' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'tertiary', label: 'Tertiary' }
]
const DEFAULT_OPEN_SECTIONS = Object.freeze({ coverage: true, eligibility: false, authorizations: false })
/* Round 34 (task 4): Member ID is no longer collected — the payer already keys the
   patient by its own id — and Patient Relationship takes that slot. `memberId` is
   still in INSURANCE_WRITE_FIELDS, so an existing server value round-trips
   untouched through the payload. */
/* Payer pehle, phir us ka plan — plan ka naam payer ki API row se bharta hai. */
const COVERAGE_ORDER = [
  'insuranceId', 'planName', 'policyNumber', 'groupNumber',
  'pmi', 'startDate', 'endDate', 'copay',
  'deductible', 'relation'
]
const coverageFields = () => COVERAGE_ORDER.map(name => INSURANCE_FIELD_BY_NAME[name]).filter(Boolean)

/* ── Dropdown menus inside the dialog ─────────────────────────────────────────
   Same reason as PatientForm: the dialog card clips its overflow and the body
   scrolls, so an inline react-select menu can never receive the click. Every
   select in this form paints its list in a portal on document.body instead. */
const DIALOG_SELECT = Object.freeze({
  isMenuPortalTarget: typeof document === 'undefined' ? null : document.body,
  menuPosition: 'fixed'
})

const isSelect = field => ['select', 'react-select', 'provider', 'practice', 'creatable'].includes(field?.type)

const dialogSelect = field => (isSelect(field) ? { ...field, ...DIALOG_SELECT } : field)

/* Round 42: code se aane wale (static) dropdowns original jaisay hi hain —
   native/react-select, koi autocomplete nahi. Sirf API se aane wale Payer/Plan
   par search hai. */
function InsuranceSelect({ field, options, isClearable = true, loading = false, placeholder, ...rest }) {
  return (
    <Field
      {...rest}
      idPrefix="pat-field-"
      field={dialogSelect({ ...field, type: 'select', options, isClearable, loading, placeholder: placeholder || field.placeholder })}
    />
  )
}

const clearableDialogSelect = field => (isSelect(field) ? { ...dialogSelect(field), isClearable: true } : field)


/* Selects and dates are the shared Field (type 'select' / 'date'); the payer
   picker passes the chosen option through so `source` can follow it. */
const copy = value => JSON.parse(JSON.stringify(value))

/* A create is confirmed from the save itself. Waiting for the list endpoint to
   echo the new row kept the Authorization button disabled whenever that read was
   slow or answered without the row — the user had saved the insurance and still
   could not add an authorization. The id the save answers with is enough: the row
   exists, and the authorizations are posted against that id. */
const savedRecordId = result =>
  toInt(result?.id) || toInt(result?.data?.id) || toInt(result?.result?.id) || toInt(result?.patientInsuranceId)


const insuranceIdentityConflict = (values, records) => {
  if (!values || records.length !== 1) return false
  const id = toInt(values.id)
  return Boolean(id) && toInt(records[0].id) !== id
}

export default function InsuranceForm({
  patientId,
  patientName = '',
  patientDateOfBirth = '',
  patientProviderId = 0,
  active,
  onCancel,
  onSaved = null,
  onDirtyChange,
  onSavingChange,
  onErrorCountChange,
  notify
}) {
  const [extrasOpen, setExtrasOpen] = useState(false)
  /* Card images — asli upload (stub nahi). `cardFiles` = user ka chuna File,
     `cardUrls` = server se aayi image ka blob URL, `cardBusy`/`cardError` per side. */
  const [cardFiles, setCardFiles] = useState({ front: null, back: null })
  /* Round 56 — card image ka base64 (save payload ke `insurancecardfront` /
     `insurancecardback` ke liye). Image na ho to '' rehta hai aur payload mein
     field jati hi nahi. */
  const [cardBase64, setCardBase64] = useState({ front: '', back: '' })
  const [cardUrls, setCardUrls] = useState({ front: '', back: '' })
  const [cardIds, setCardIds] = useState({ front: '', back: '' })
  const [cardBusy, setCardBusy] = useState({ front: false, back: false })
  const [cardError, setCardError] = useState({ front: '', back: '' })
  /* Coverage extras — POST /PatientInsurance/save ke `changes` ke liye. */
  const [extras, setExtras] = useState({ coverageProfile: '', cob: '', medicaidId: '', workersCompClaimNumber: '', mspCompleted: false })
  const [extrasBaseline, setExtrasBaseline] = useState({ coverageProfile: '', cob: '', medicaidId: '', workersCompClaimNumber: '', mspCompleted: false })
  const [extrasError, setExtrasError] = useState('')
  const [selectedType, setSelectedType] = useState('Primary')
  const noInsuranceToastKeys = useRef(new Set())
  const [values, setValues] = useState(null)
  const [baseline, setBaseline] = useState('')
  /* the baseline values (not just their string form) so the merge above can tell an
     untouched server row from one the user has edited */
  const baselineRef = useRef(null)
  const [original, setOriginal] = useState(null)
  const [touched, setTouched] = useState({})
  const [errors, setErrors] = useState({})
  const [attempt, setAttempt] = useState(0)

  const [openSections, setOpenSections] = useState(() => ({ ...DEFAULT_OPEN_SECTIONS }))
  const [focusRequest, setFocusRequest] = useState(null)
  const [banner, setBanner] = useState(null)

  useEffect(() => {
    if (!banner) return
    const tone = banner.tone === 'warn' ? 'warn' : 'error'
    notify?.(tone, banner.text, banner.hint)
  }, [banner, notify])
  const [writeLocked, setWriteLocked] = useState(false)
  const [savedLookup, setSavedLookup] = useState(null)
  const [pendingAction, setPendingAction] = useState(null)
  const [removedAuthIds, setRemovedAuthIds] = useState([])
  const [authToDelete, setAuthToDelete] = useState(null)
  const cancelPendingAction = useCallback(() => setPendingAction(null), [])

  const hasPatient = Boolean(toInt(patientId))

  const insurance = usePatientInsuranceByType(patientId, selectedType, active && hasPatient)
  const catalog = usePatientInsurancePlans(active && hasPatient && Boolean(selectedType))
  const saveInsurance = useSavePatientInsurance(patientId, selectedType)
  /* Round 34 — authorizations save on their own endpoint. Eligibility is read
     from its own two endpoints inside EligibilityPanel and never saved here. */
  const authorizationSave = useSavePatientAuthorization(patientId, selectedType)
  /* Coverage record + cards (swagger: PatientInsurance). Record id = values.id. */
  const insuranceRecordId = toInt(values?.id)
  const coverage = useInsuranceCoverage(insuranceRecordId, Boolean(active && insuranceRecordId > 0))
  const coverageSave = useSaveInsuranceCoverage(insuranceRecordId)
  const cardUpload = useUploadInsuranceCardImages(insuranceRecordId)
  const cardCancel = useCancelInsuranceCardUpload(insuranceRecordId)
  const coverageSaving = coverageSave.isPending
  const extrasChanges = useMemo(() => buildCoverageChanges(extras, extrasBaseline), [extras, extrasBaseline])

  const authorizationDelete = useDeletePatientAuthorization(patientId, selectedType)
  const records = insurance.records
  /* Round 34 — re-read every stored authorization by its own id as soon as the
     insurance record (and with it the authorization ids) is known. */
  /* The rows currently in the table — this is the id list the planner works from,
     so a warm open costs one or two reads instead of a sweep. */
  /* The authorization ids come from the list endpoint, keyed by the insurance
     record's own id (`values.id`, e.g. 19). No guessing, no seeds, no storage. */
  const authorizationList = usePatientAuthorizationList(toInt(values?.id), Boolean(active && hasPatient))
  const authorizationReads = authorizationList
  const saving = saveInsurance.isPending
  const plans = catalog.plans
  const planLoading = catalog.isFetching

  /* `insuranceSaved` is derived below (it needs the record id and the list), but
     the error reconciliation above needs the same answer. One definition, read
     through a ref so the order of the component does not matter. */
  const insuranceSavedRef = useRef(false)

  const valuesRef = useRef(values)
  valuesRef.current = values
  const mounted = useRef(false)
  const installedType = useRef('')
  const saveBusy = useRef(false)
  const authCounter = useRef(0)
  const handledAttempt = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const dirty = Boolean(values) && JSON.stringify(values) !== baseline
  const errorCount = Object.keys(errors).length
  useEffect(() => { onDirtyChange?.(dirty || writeLocked) }, [dirty, writeLocked, onDirtyChange])
  useEffect(() => { onSavingChange?.(saving) }, [saving, onSavingChange])
  useEffect(() => { onErrorCountChange?.(errorCount) }, [errorCount, onErrorCountChange])

  /* A write that lands is reported to the dialog, which keeps the user where they
     are and shows the outcome. The panel never closes the form by itself: an
     insurance save must not throw away the demographics the user was editing. */
  const reportSaved = useCallback(
    (message, { created = false, deleted = false } = {}) => {
      onDirtyChange?.(false)
      onSavingChange?.(false)
      onSaved?.({ message, created, deleted, type: selectedType })
    },
    [onDirtyChange, onSavingChange, onSaved, selectedType]
  )

  const installValues = useCallback((next, source = null) => {
    const snapshot = copy(next)
    valuesRef.current = snapshot
    baselineRef.current = snapshot
    setValues(snapshot)
    setBaseline(JSON.stringify(snapshot))
    setOriginal(source)
    setTouched({})
    setErrors({})
  }, [])

  const openNew = useCallback(() => {
    setBanner(null)
    const next = emptyInsurance()
    next.type = selectedType
    installValues(next)
  }, [selectedType, installValues])

  const openRecord = useCallback(row => {
    const normalized = normalizeInsuranceDetail(row, row)

    normalized.values.type = selectedType
    normalized.original.values.type = selectedType
    installValues(normalized.values, normalized.original)
    setBanner(
      normalized.original.unresolvedDates
        ? { tone: 'warn', text: 'Some dates could not be interpreted safely.', hint: 'Check and enter the missing dates before saving.' }
        : null
    )
  }, [selectedType, installValues])

  const applyType = useCallback(next => {
    if (!INSURANCE_TYPES.some(option => option.value === next)) return
    installedType.current = ''
    valuesRef.current = null
    setValues(null)
    baselineRef.current = null
    setBaseline('')
    setOriginal(null)
    setTouched({})
    setErrors({})
    setBanner(null)
    setWriteLocked(false)
    setSavedLookup(null)
    setFocusRequest(null)
    setOpenSections({ ...DEFAULT_OPEN_SECTIONS })
    setSelectedType(next)
  }, [])

  useEffect(() => {
    if (!active && selectedType !== 'Primary' && !dirty && !saving && !writeLocked) applyType('Primary')
  }, [active, selectedType, dirty, saving, writeLocked, applyType])

  const requestType = next => {
    if (!hasPatient || !next || next === selectedType || saving || writeLocked) return
    if (dirty) setPendingAction({ kind: 'type', value: next })
    else applyType(next)
  }

  const handleTypeTabKeys = event => {
    if (!hasPatient || saving || writeLocked || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const current = Math.max(0, INSURANCE_TYPES.findIndex(option => option.value === selectedType))
    const nextIndex =
      event.key === 'Home' ? 0
        : event.key === 'End' ? INSURANCE_TYPES.length - 1
          : event.key === 'ArrowRight' ? (current + 1) % INSURANCE_TYPES.length
            : (current - 1 + INSURANCE_TYPES.length) % INSURANCE_TYPES.length
    const next = INSURANCE_TYPES[nextIndex].value
    event.preventDefault()
    requestType(next)

    if (!dirty) requestAnimationFrame(() => document.getElementById(`pat-ins-type-${next.toLowerCase()}`)?.focus())
  }

  useEffect(() => {
    if (!active || !selectedType || !hasPatient || !insurance.isSuccess || insurance.isFetching) return
    const key = `${patientId}:${selectedType}`

    if (records.length > 1) {
      if (installedType.current !== key) {
        setValues(null)
        valuesRef.current = null
        baselineRef.current = null
        setBaseline('')
        setOriginal(null)
        setBanner(null)
      }
      return
    }
    if (installedType.current === key) return
    installedType.current = key
    if (records.length === 1) openRecord(records[0])
    else openNew()
  }, [active, selectedType, hasPatient, patientId, insurance.isSuccess, insurance.isFetching, records, openRecord, openNew])

  /* Errors are computed from the record ON SCREEN, tagged with the coverage type
     it belongs to. Without the tag, a cleared control would be reported as
     "Select a payer." — pointing at a dropdown that is, in fact, filled. */
  const recordForValidation = useCallback(() => {
    const base = records.length === 1 ? records[0] : {}
    return [{ ...base, type: base.type || selectedType }]
  }, [records, selectedType])

  const validateOf = useCallback(next => {
    const list = recordForValidation()
    const found = validateInsurance(next, list)
    const type = String(list[0]?.type || selectedType || '')
    /* Only a record that already exists can be "missing": while the form is still
       being filled in for a new coverage, an empty payer is exactly what it looks
       like — a field to fill. */
    if (found.insuranceId && type && insuranceSavedRef.current) {
      found.insuranceId = `${type} insurance is required for this patient. Add the insurance first.`
    }
    return found
  }, [recordForValidation, selectedType])

  const refreshShownErrors = next => {
    setErrors(previous => {
      if (!Object.keys(previous).length) return previous
      const current = validateOf(next)
      /* A field of a record that exists is never a required-field problem: the
         value belongs to the stored row, so the error is cleared rather than
         re-shown on a control nobody can satisfy. */
      const record = insuranceSavedRef.current
      return Object.fromEntries(
        Object.keys(previous)
          .filter(key => current[key] && !(record && INSURANCE_FIELD_BY_NAME[key]?.kind === 'insurance'))
          .map(key => [key, current[key]])
      )
    })
  }

  /* A payer the user picks wins over an error raised before it was picked. The
     field is re-validated here, in the same tick, so "Select a payer." cannot
     outlive the selection it complains about. */
  const reconcilePayerError = next => {
    setErrors(previous => {
      if (!previous.insuranceId) return previous
      const updated = { ...previous }
      if (toInt(next?.insuranceId)) delete updated.insuranceId
      else if (!insuranceSavedRef.current) updated.insuranceId = validateOf(next).insuranceId || 'Select a payer.'
      return updated
    })
  }

  const changeFields = changes => {
    const current = valuesRef.current
    if (!current) return
    const next = { ...current, ...changes }
    valuesRef.current = next
    setValues(next)
    setTouched(previous => ({ ...previous, ...Object.fromEntries(Object.keys(changes).map(name => [name, true])) }))
    refreshShownErrors(next)
  }

  /* Payer badalne par plan ka naam API ke payer row se aata hai (option.planName).
     Payer clear karne par planName bhi khali — warna purana plan chipka reh jata
     hai aur user ko lagta hai wo naye payer ka plan hai. */
  const changeField = (name, value, option) => {
    if (name === 'insuranceId') {
      const nextPlan = String(option?.planName || '')
      changeFields({ insuranceId: value, source: option?.payer || '', planName: nextPlan })
      reconcilePayerError({ ...(valuesRef.current || {}), insuranceId: value, source: option?.payer || '' })
    } else if (name === 'planName') {
      /* Plan Name SearchSelect hai (payer ki API row ke naam se
         bharti hai). Jo select kiya us ka `value` plan ka NAAM hai, form ki
         `planName` key wohi text rakhti hai. */
      changeFields({ planName: String(option?.label ?? value ?? '') })
    } else changeFields({ [name]: value })
  }

  /* ── cards ────────────────────────────────────────────────────────────── */
  const objectUrlOf = file => {
    try { return globalThis.URL?.createObjectURL ? globalThis.URL.createObjectURL(file) : '' } catch { return '' }
  }
  /* File → base64 (dataURL ka sirf base64 hissa). Fail ho to khaali: image ke
     baghair field payload mein nahi jayegi. */
  const readCardBase64 = file => new Promise(resolve => {
    try {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result || '')
        const comma = result.indexOf(',')
        resolve(comma >= 0 ? result.slice(comma + 1) : result)
      }
      reader.onerror = () => resolve('')
      reader.readAsDataURL(file)
    } catch {
      resolve('')
    }
  })
  const pickCardFile = async (side, file) => {
    setCardError(previous => ({ ...previous, [side]: '' }))
    setCardFiles(previous => ({ ...previous, [side]: file }))
    setCardBase64(previous => ({ ...previous, [side]: '' }))
    if (!file) return
    /* Sirf image — warna base64 bhi nahi banega. */
    if (!/^image\/(png|jpe?g|webp)$/i.test(String(file.type || ''))) {
      setCardError(previous => ({ ...previous, [side]: 'Use a PNG, JPEG or WEBP image.' }))
      return
    }
    const base64 = await readCardBase64(file)
    if (!base64) {
      setCardError(previous => ({ ...previous, [side]: 'The image could not be read. Try another file.' }))
      return
    }
    setCardBase64(previous => ({ ...previous, [side]: base64 }))
  }
  /* Remove = server se upload cancel (agar ho chuka hai) + local clear. */
  const clearCardFile = side => {
    setCardFiles(previous => ({ ...previous, [side]: null }))
    setCardBase64(previous => ({ ...previous, [side]: '' }))
    setCardUrls(previous => ({ ...previous, [side]: '' }))
    setCardError(previous => ({ ...previous, [side]: '' }))
    if (cardIds[side]) {
      cardCancel.mutate({ idempotencyKey: newIdempotencyKey() }, {
        onError: () => notify?.('warn', 'The card image could not be removed from the server. It may still be on file.')
      })
    }
    setCardIds(previous => ({ ...previous, [side]: '' }))
  }
  const uploadCard = async side => {
    const file = cardFiles[side]
    if (!file || !insuranceRecordId) return
    setCardBusy(previous => ({ ...previous, [side]: true }))
    setCardError(previous => ({ ...previous, [side]: '' }))
    try {
      const result = await cardUpload.mutateAsync({
        files: { [side]: file },
        expectedVersion: coverage.version || ''
      })
      /* Response shape swagger mein khali hai: jo cardId mile usay yaad rakhte
         hain (preview/remove ke liye), warna sirf local file dikhti hai. */
      const cardId = String(result?.cardId || result?.data?.cardId || result?.id || '')
      setCardIds(previous => ({ ...previous, [side]: cardId }))
      setCardFiles(previous => ({ ...previous, [side]: null }))
      notify?.('success', 'Insurance card image uploaded.')
      if (cardId && /^[0-9a-f-]{36}$/i.test(cardId)) {
        try {
          const blob = await patientsApi.getInsuranceCardImage(cardId)
          const url = globalThis.URL?.createObjectURL ? globalThis.URL.createObjectURL(blob) : ''
          if (url) setCardUrls(previous => ({ ...previous, [side]: url }))
        } catch {
          /* Preview na aaye to upload fail nahi — image server par hai. */
        }
      }
    } catch (error) {
      const message = describeCardError(error)
      setCardError(previous => ({ ...previous, [side]: message }))
      notify?.('error', message)
    } finally {
      setCardBusy(previous => ({ ...previous, [side]: false }))
    }
  }

  /* ── coverage extras ──────────────────────────────────────────────────── */
  const changeExtra = (key, value) => {
    setExtrasError('')
    setExtras(previous => ({ ...previous, [key]: value }))
  }
  const saveExtras = async () => {
    if (!insuranceRecordId || !extrasChanges) return
    setExtrasError('')
    try {
      await coverageSave.mutateAsync({ changes: extrasChanges, expectedVersion: coverage.version || '' })
      setExtrasBaseline(extras)
      notify?.('success', 'Coverage profile and COB saved.')
      coverage.refetch?.()
    } catch (error) {
      const message = error?.name === 'AbortError'
        ? ''
        : (error?.message && !/^Some fields/.test(error.message)
            ? error.message
            : 'The coverage profile could not be saved. The server did not accept these fields.')
      setExtrasError(message)
      notify?.('error', message || 'The coverage profile could not be saved.')
    }
  }

  /* error → saaf message (stack/DB details kabhi nahi) */
  const describeCardError = error => {
    if (error?.name === 'AbortError') return ''
    if (error?.status === 413) return 'The image is too large for the server. Try a smaller file.'
    if (error?.status === 415) return 'The server does not accept this image type. Use PNG or JPEG.'
    if (error?.status === 409 || error?.status === 428) return 'The insurance record changed. Reopen the patient and try again.'
    return error?.message ? String(error.message).slice(0, 200) : 'The card image could not be uploaded.'
  }

  const changeAuth = (key, changes) => {
    const current = valuesRef.current
    if (!current) return
    const next = {
      ...current,
      patientAuthorization: current.patientAuthorization.map(row => (row._key === key ? { ...row, ...changes } : row))
    }
    valuesRef.current = next
    setValues(next)
    setTouched(previous => ({ ...previous, ...Object.fromEntries(Object.keys(changes).map(name => [authFieldKey(key, name), true])) }))
    refreshShownErrors(next)
  }

  const blurField = name => {
    const current = valuesRef.current
    if (!current) return
    const field = INSURANCE_FIELD_BY_NAME[name]
    let next = current
    if (field?.type === 'text') {
      const tidied = toRawText(current[name])
      if (tidied !== current[name]) {
        next = { ...current, [name]: tidied }
        valuesRef.current = next
        setValues(next)
        setTouched(previous => ({ ...previous, [name]: true }))
      }
    }
    const message = validateInsurance(next, records)[name]
    setErrors(previous => {
      const updated = { ...previous }
      if (message) updated[name] = message
      else delete updated[name]
      return updated
    })
  }

  const blurAuth = (key, name) => {
    const current = valuesRef.current
    if (!current) return
    let next = current
    const field = AUTH_FIELDS.find(item => item.name === name)
    const row = current.patientAuthorization.find(item => item._key === key)
    if (!row) return
    if (field?.type === 'text') {
      const tidied = toRawText(row[name])
      if (tidied !== row[name]) {
        next = {
          ...current,
          patientAuthorization: current.patientAuthorization.map(item => (item._key === key ? { ...item, [name]: tidied } : item))
        }
        valuesRef.current = next
        setValues(next)
        setTouched(previous => ({ ...previous, [authFieldKey(key, name)]: true }))
      }
    }
    const fieldKey = authFieldKey(key, name)
    const message = validateInsurance(next, records)[fieldKey]
    setErrors(previous => {
      const updated = { ...previous }
      if (message) updated[fieldKey] = message
      else delete updated[fieldKey]
      return updated
    })
  }

  /* The stored rows come from the list endpoint for this insurance record. They are
     merged into the editor, so the table shows what the server holds even though the
     insurance payload itself carries no authorization ids.

     Two rules make this safe to re-run:
       · a row already on screen is updated in place, never added twice;
       · a row the user has edited is left alone — the server value must not
         overwrite a change that has not been saved yet. */
  useEffect(() => {
    const current = valuesRef.current
    if (!current || authorizationReads.isLoading || !authorizationReads.records.length) return

    const rows = [...(current.patientAuthorization || [])]
    const byId = new Map(
      rows.map((row, index) => [toInt(row.id), index]).filter(([id]) => Boolean(id))
    )
    let changed = false

    for (const record of authorizationReads.records) {
      const id = toInt(record?.id)
      if (!id) continue
      const serverRow = authorizationRowFromRecord(record, current.id)
      const at = byId.get(id)

      if (at === undefined) {
        /* the server reports an inactive authorization as an inactive row, not a hidden one */
        rows.push(serverRow)
        byId.set(id, rows.length - 1)
        changed = true
        continue
      }

      const onScreen = rows[at]
      const baselineRow = (baselineRef.current?.patientAuthorization || []).find(row => toInt(row.id) === id)
      const pristine = JSON.stringify(onScreen) === JSON.stringify(baselineRow)
      if (!pristine) continue

      /* keep the React key (and anything the editor added) — refresh the server fields only */
      const merged = { ...serverRow, _key: onScreen._key }
      if (JSON.stringify(merged) !== JSON.stringify(onScreen)) {
        rows[at] = merged
        changed = true
      }
    }

    if (!changed) return
    const next = { ...current, patientAuthorization: rows }
    valuesRef.current = next
    setValues(next)

    /* Rows that came from the server are not edits. The baseline has to move with
       them, otherwise filling the table would make the form look dirty and closing
       the dialog would ask the user to discard changes they never made. */
    const nextBaseline = JSON.stringify(next)
    baselineRef.current = next
    setBaseline(nextBaseline)
  }, [authorizationReads.isLoading, authorizationReads.records])

  /* A field the write list does not carry (or the server normalises) shows up
     here rather than being written back over what the user typed. */
  /* Round 34 — Authorizations (and the Eligibility accordion's Run button) need a
     saved insurance record: the authorization POST sends its patientInsuranceId,
     and eligibility reads the stored payer and coverage type. */
  /* The section needs the id of the record on screen — not a particular shape of
     the list read. It counts as stored when
       · the id is known, and
       · the list confirms that id, or the list answered empty (a save whose row the
         read has not returned yet).
     `records.length === 1` was the old rule, and it kept the Authorization button
     disabled after a perfectly good save whenever that read lagged, answered
     blank, or carried a second row for the same coverage type. */
  const savedRecordKey = toInt(values?.id)
  const savedRecordConfirmed = records.some(row => toInt(row?.id) === savedRecordKey)
  const insuranceSaved =
    Boolean(savedRecordKey) &&
    !insuranceIdentityConflict(values, records) &&
    (savedRecordConfirmed || records.length === 0)
  const insuranceGuard = () => {
    if (insuranceSaved) return true
    setBanner({ tone: 'error', text: 'Fill in the insurance form first.', hint: 'Save the insurance details, then come back to this section.' })
    return false
  }

  /* Round 34 · task 5 — each authorization row saves on its own endpoint, so the
     insurance POST no longer has to carry them. The row is only enabled once the
     insurance record exists (it needs patientInsuranceId). */
  const saveAuthorizationRow = async row => {
    if (!insuranceGuard()) return
    const current = valuesRef.current
    if (!current || !row) return

    const rowErrors = Object.fromEntries(
      Object.entries(validateInsurance(current, records)).filter(([key]) => key.startsWith(`auth-${row._key}-`))
    )
    if (Object.keys(rowErrors).length) {
      setErrors(previous => ({ ...previous, ...rowErrors }))
      /* Pehle kuch bhi nahi batata tha — button dabane par khamosh kuch na hota.
         Ab row ke missing/ghalat fields ke naam saaf batate hain. */
      const names = Object.entries(rowErrors)
        .map(([key, message]) => `${message}`)
        .filter(Boolean)
      setBanner({
        tone: 'error',
        text: 'This authorization is not ready to save.',
        hint: names.length ? names.slice(0, 3).join(' · ') : ''
      })
      return
    }

    setBanner(null)
    const now = new Date().toISOString()
    try {
      /* Round 34 (fix) — the whole server record goes out, every documented key
         present. `createdDate` / `createdBy` are kept from the loaded row on an
         edit and set once on a create; `updatedDate` is stamped on both. */
      await authorizationSave.mutateAsync({
        patientInsuranceId: toInt(current.id),
        values: {
          id: toInt(row.id),
          patientInsuranceId: toInt(current.id),
          authorizationNumber: row.authorizationNumber,
          noOfAuthorizations: toInt(row.noOfAuthorizations) || (toInt(row.totalVisits) || 0),
          startDate: row.startDate || null,
          endDate: row.endDate || null,
          createdDate: row.createdDate || now,
          updatedDate: now,
          createdBy: row.createdBy || '',
          updatedBy: row.updatedBy || '',
          totalVisits: toInt(row.totalVisits) || 0,
          remainingVisits: toInt(row.remainingVisits) || 0,
          authorization_type: row.authorizationType || '',
          status: row.inactive !== true,
          inactive: row.inactive === true,
          code: toInt(row.code) || 0,
          /* The insurance record does not always carry practiceId; take it from
             the loaded row when the API returns it. */
          practiceId: toInt(current.practiceId ?? records[0]?.practiceId) || 0
        }
      })
      /* The write returns no id we can trust, so the row list is re-read by id on
         the next insurance reload; drop the cached reads so it is not stale. */
      notify?.('success', toInt(row.id) ? 'Authorization updated.' : 'Authorization saved.')
    } catch (error) {
      if (error?.name === 'AbortError') return
      const text = 'The authorization could not be saved. Please try again.'
      setBanner({ tone: 'error', text })
    }
  }

  const addAuthorization = () => {
    const current = valuesRef.current
    if (!current) return

    setOpenSections(previous => ({ ...previous, authorizations: true }))
    const row = emptyAuthorization(`new-${++authCounter.current}`)
    const next = { ...current, patientAuthorization: [...current.patientAuthorization, row] }
    valuesRef.current = next
    setValues(next)
  }

  const dropAuthorizationRow = key => {
    const current = valuesRef.current
    if (!current) return
    const next = { ...current, patientAuthorization: current.patientAuthorization.filter(row => row._key !== key) }
    valuesRef.current = next
    setValues(next)
    refreshShownErrors(next)
  }

  /* A row that exists on the server is deleted through its endpoint, and only after
     the user confirms. A row that was never saved is simply dropped from the editor
     — there is nothing on the server to delete. */
  const requestRemoveAuthorization = key => {
    const row = (valuesRef.current?.patientAuthorization || []).find(item => item._key === key)
    if (!row) return
    const authorizationId = toInt(row.id)
    if (!authorizationId) {
      dropAuthorizationRow(key)
      return
    }
    setAuthToDelete({ key, id: authorizationId, number: row.authorizationNumber })
  }

  const confirmRemoveAuthorization = async () => {
    const target = authToDelete
    setAuthToDelete(null)
    if (!target) return
    setBanner(null)
    try {
      await authorizationDelete.mutateAsync(target.id)
      setRemovedAuthIds(previous => (previous.includes(target.id) ? previous : [...previous, target.id]))
      dropAuthorizationRow(target.key)
      notify?.('success', 'Authorization deleted.')
    } catch (error) {
      setBanner({
        tone: 'error',
        text: 'The authorization could not be deleted.',
        hint: 'Please try again, or reopen the patient to reload the authorizations.'
      })
    }
  }

  useEffect(() => {
    if (!attempt || handledAttempt.current === attempt) return
    handledAttempt.current = attempt
    const names = [
      ...INSURANCE_FIELDS.map(field => field.name),
      ...(values?.patientAuthorization || []).flatMap(row => AUTH_FIELDS.map(field => authFieldKey(row._key, field.name)))
    ]
    const first = names.find(name => errors[name])
    if (!first) return
    const sectionKey = first.startsWith('auth-')
      ? 'authorizations'
      : EDITOR_SECTIONS.find(section => section.fields.some(field => field.name === first))?.key
    if (sectionKey) setOpenSections(previous => ({ ...previous, [sectionKey]: true }))

    setFocusRequest({ name: first, attempt })
  }, [attempt, errors, values])

  useEffect(() => {
    if (!focusRequest) return undefined
    const frame = requestAnimationFrame(() => {
      const element = focusRequest.name === 'type'
        ? document.getElementById(`pat-ins-type-${selectedType.toLowerCase()}`)
        : document.getElementById(`pat-field-${focusRequest.name}`)
      if (element) {
        if (document.activeElement !== element) element.focus({ preventScroll: true })
        element.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
      setFocusRequest(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest, selectedType])

  useEffect(() => {
    if (!savedLookup || insurance.isFetching) return
    if (insurance.error) {
      setSavedLookup(null)
      setWriteLocked(false)
      reportSaved('Insurance was saved. Reopen the patient to see the stored details.')
      return
    }
    if (!insurance.isSuccess || records.length > 1) return

    if (savedLookup.deleted && records.length === 0) {
      setSavedLookup(null)
      setWriteLocked(false)
      openNew()
      reportSaved('Insurance marked inactive.', { deleted: true })
      return
    }
    let row = savedLookup.id ? records.find(item => toInt(item.id) === savedLookup.id) : null
    if (!row && !savedLookup.id) {
      const candidates = records.filter(
        item => !savedLookup.beforeIds.includes(toInt(item.id)) && toInt(item.insuranceId) === savedLookup.insuranceId
      )
      if (candidates.length === 1) row = candidates[0]
    }
    const confirmed = row && savedInsuranceMatchesDraft(row, savedLookup.draft, savedLookup.touched, savedLookup.beforeAuthorizationIds)
    setSavedLookup(null)
    setWriteLocked(false)
    if (row) openRecord(row)

    if (savedLookup.deleted) reportSaved('Insurance marked inactive.', { deleted: true })
    else if (confirmed) reportSaved('Insurance updated.')
    else notify?.('warn', 'Insurance was saved. Reopen the patient to check the stored details.')
  }, [savedLookup, insurance.isFetching, insurance.error, insurance.isSuccess, insurance.dataUpdatedAt, records, openRecord, openNew, notify, reportSaved])

  const submit = async event => {
    event?.preventDefault()
    const current = valuesRef.current
    if (
      !current ||
      saveBusy.current ||
      saving ||
      insurance.isFetching ||
      !insurance.isSuccess ||
      writeLocked ||
      insuranceIdentityConflict(current, records)
    ) return

    const nextErrors = validateOf(current)
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors)
      setAttempt(value => value + 1)
      setBanner(null)
      return
    }

    setErrors({})
    setBanner(null)
    saveBusy.current = true
    const beforeIds = records.map(row => toInt(row.id))
    try {
      /* Round 56: jo card image chuni gayi hai uska base64 save payload mein jata
         hai (`insurancecardfront` / `insurancecardback`); koi image na ho to fields
         payload mein aate hi nahi. */
      const cardImages = {
        insurancecardfront: cardBase64.front,
        insurancecardback: cardBase64.back
      }
      const payload = buildInsurancePayload(current, patientId, original, touched, cardImages)

      const submittedTouched = { ...touched }
      for (const name of ['insuranceId', 'planName', 'source']) {
        if (Object.prototype.hasOwnProperty.call(payload, name)) submittedTouched[name] = true
      }
      ;(current.patientAuthorization || []).forEach((row, index) => {
        const sentRow = payload.patientAuthorization?.[index]
        for (const name of AUTH_EXTENSION_FIELDS) {
          const key = authFieldKey(row._key, name)
          if (sentRow && Object.prototype.hasOwnProperty.call(sentRow, name)) submittedTouched[key] = true
          else delete submittedTouched[key]
        }
      })
      const result = await saveInsurance.mutateAsync(payload)
      if (!mounted.current) return
      const lookup = {
        created: !toInt(current.id),
        id: toInt(current.id) || toInt(result?.id ?? result?.data?.id ?? result?.result?.id),
        insuranceId: toInt(current.insuranceId),
        beforeIds,
        draft: copy(current),
        touched: submittedTouched,
        beforeAuthorizationIds: (original?.raw?.patientAuthorization || []).map(row => toInt(row.id))
      }

      /* Round 56: image save ho gayi — local base64 clear, warna agle save par
         wohi image dobara chali jati. */
      setCardBase64({ front: '', back: '' })
      setCardFiles({ front: null, back: null })

      baselineRef.current = current
      setBaseline(JSON.stringify(current))
      setTouched({})
      setWriteLocked(true)
      if (lookup.created) {
        const newId = lookup.id || savedRecordId(result)
        if (!mounted.current) return
        if (!newId) {
          /* No id came back: the record may still exist, so nothing local is claimed. */
          setWriteLocked(false)
          reportSaved('Insurance saved. Reopen the patient if the details look unchanged.')
          return
        }
        /* The record exists from here on, so the form can adopt it immediately:
           authorizations, eligibility and a second save all address this id. */
        const adopted = { ...current, id: newId }
        if (!Array.isArray(adopted.patientAuthorization)) adopted.patientAuthorization = []
        valuesRef.current = adopted
        baselineRef.current = adopted
        setValues(adopted)
        setBaseline(JSON.stringify(adopted))
        setOriginal({ ...(original || {}), raw: { ...(original?.raw || {}), ...copy(adopted) } })
        setWriteLocked(false)
        reportSaved('Insurance added.', { created: true })
        /* Bring the stored lists in line in the background; the user does not wait. */
        Promise.resolve(saveInsurance.waitForRefresh()).catch(() => {})
        return
      }
      await Promise.resolve(saveInsurance.waitForRefresh()).catch(() => {})
      if (!mounted.current) return
      setSavedLookup(lookup)
    } catch (error) {
      if (!mounted.current || error?.name === 'AbortError') return
      if (error?.outcomeUnknown || error?.status >= 500) {
        setWriteLocked(true)
        setSavedLookup(null)
        setBanner({ tone: 'warn', text: 'The save outcome is unknown.', hint: 'The server may have saved the insurance. Close and reopen the patient to check before trying again.' })
      } else {
        const text = 'Insurance could not be saved. Your entries are still here; please try again.'
        setBanner({ tone: 'error', text, hint: error?.correlationId ? `Reference ${error.correlationId}` : 'Your entries are still here.' })
        }
    } finally {
      saveBusy.current = false
    }
  }

  const deleteInsurance = async expectedId => {
    const current = valuesRef.current
    const id = toInt(current?.id)
    if (
      !id ||
      id !== expectedId ||
      id !== toInt(original?.raw?.id) ||
      saveBusy.current ||
      saving ||
      insurance.isFetching ||
      !insurance.isSuccess ||
      writeLocked ||
      insuranceIdentityConflict(current, records) ||
      original?.values?.inactive
    ) return

    setBanner(null)
    saveBusy.current = true
    try {
      const snapshot = copy(original.values)
      snapshot.inactive = true
      const payload = buildInsurancePayload(snapshot, patientId, original, { inactive: true })

      const preserveUnresolvedDates = (output, raw, normalized) => {
        for (const name of ['startDate', 'endDate']) {
          if (raw && Object.prototype.hasOwnProperty.call(raw, name) && raw[name] != null && !normalized?.[name]) {
            output[name] = raw[name]
          }
        }
      }
      const preserveNonFinite = (output, raw, names) => {
        for (const name of names) {
          if (typeof output?.[name] === 'number' && !Number.isFinite(output[name])) output[name] = raw[name]
        }
      }
      preserveUnresolvedDates(payload, original.raw, snapshot)
      preserveNonFinite(payload, original.raw, ['copay', 'deductible'])
      if (Object.prototype.hasOwnProperty.call(original.raw, 'insuranceId') && !toInt(original.raw.insuranceId)) {
        payload.insuranceId = original.raw.insuranceId
      }
      const verificationFields = { inactive: true }
      if (Array.isArray(payload.patientAuthorization)) {
        payload.patientAuthorization.forEach((row, index) => {
          const raw = original.raw.patientAuthorization[index]
          const snapshotRow = snapshot.patientAuthorization[index]
          preserveUnresolvedDates(row, raw, snapshotRow)
          preserveNonFinite(row, raw, ['noOfAuthorizations', 'code', 'totalVisits', 'remainingVisits'])
          for (const name of AUTH_EXTENSION_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(row, name)) verificationFields[authFieldKey(snapshotRow._key, name)] = true
          }
        })
      }

      await saveInsurance.mutateAsync(payload)
      if (!mounted.current) return
      setWriteLocked(true)
      await Promise.resolve(saveInsurance.waitForRefresh()).catch(() => {})
      if (!mounted.current) return
      setSavedLookup({
        id,
        deleted: true,
        draft: snapshot,
        touched: verificationFields,
        beforeAuthorizationIds: (original.raw.patientAuthorization || []).map(row => toInt(row.id))
      })
    } catch (error) {
      if (!mounted.current || error?.name === 'AbortError') return
      if (error?.outcomeUnknown || error?.status >= 500) {
        setWriteLocked(true)
        setSavedLookup(null)
        setBanner({ tone: 'warn', text: 'The delete outcome is unknown.', hint: 'The server may have marked the insurance inactive. Close and reopen the patient to check before trying again.' })
      } else {
        const text = error?.name === 'PatientWriteNotReplayedError'
          ? 'Your session was refreshed. Please confirm the deletion again.'
          : 'Insurance could not be deleted. Please try again.'
        setBanner({ tone: 'error', text, hint: error?.correlationId ? `Reference ${error.correlationId}` : 'Your entries are still here.' })
        }
    } finally {
      saveBusy.current = false
    }
  }

  /* Providers power both the billing-provider block below and nothing else today. */
  const providerList = useProviders()

  /* The billing provider block the eligibility request needs. Providers are already
     loaded for the form; the billing one wins, otherwise the first active one. */
  const billingProvider = useMemo(() => {
    const list = Array.isArray(providerList.providers) ? providerList.providers : []
    if (!list.length) return {}
    return list.find(item => item.isBillingProvider && item.inactive !== true) ||
      list.find(item => item.inactive !== true) ||
      {}
  }, [providerList.providers])

  const selectedPayer = useMemo(() => {
    const currentId = String(values?.insuranceId || '')
    const source = toRawText(values?.source)
    if (!currentId) return null
    const matching = plans.find(option => option.value === currentId)
    if (matching && (!source || matching.payer === source)) return matching
    return { value: `existing-${currentId}`, label: source || 'Payer unavailable', payer: source, payerId: '', legacy: true }
  }, [plans, values?.insuranceId, values?.source])
  const payerOptions = selectedPayer?.legacy ? [selectedPayer, ...plans] : plans

  /* ── Search-autocomplete modes (round 38) ─────────────────────────────────
     Har dropdown ke top par chips: All + us field ki API keys. Filtering
     client-side hai (list wohi jo API/static options de rahe hain). */
  const [modes, setModes] = useState({})
  const modeOf = name => modes[name] || 'all'
  const setModeOf = (name, next) => setModes(previous => ({ ...previous, [name]: next }))

  /* Payer options mein wohi keys jo `normalizeInsurancePlans` deta hai:
     label = payer ka naam, payerId, planName (plan ka naam hint ke tor par). */
  const payerSearchOptions = useMemo(
    () => payerOptions.map(option => ({
      value: option.value,
      label: option.label,
      payerId: option.payerId || '',
      /* `payer` + `planName` changeField ko chahiye (source + plan auto-fill) — */
      /* SearchSelect ka `hint` sirf dikhane ke liye hai. */
      payer: option.payer || '',
      planName: option.planName || '',
      /* List mein payer ke saath un ka Payer ID aur plan bhi (API row se). */
      hint: [
        option.payerId ? `Payer ID ${option.payerId}` : '',
        option.planName || ''
      ].filter(Boolean)
    })),
    [payerOptions]
  )

  /* Coverage record server se aaye to extras ko usi par set karte hain (read-only
     truth) — baseline bhi wohi, taake `changes` sirf badle hue keys bheje. */
  useEffect(() => {
    const record = coverage.coverage
    if (!record) return
    const next = {
      coverageProfile: String(record.coverageProfile ?? record.coverage_profile ?? ''),
      cob: String(record.cob ?? record.coordinationOfBenefits ?? ''),
      medicaidId: String(record.medicaidId ?? record.medicaidID ?? ''),
      workersCompClaimNumber: String(record.workersCompClaimNumber ?? record.claimNumber ?? ''),
      mspCompleted: record.mspCompleted === true || record.msp_completed === true
    }
    setExtras(next)
    setExtrasBaseline(next)
  }, [coverage.coverage])
  useEffect(() => { insuranceSavedRef.current = insuranceSaved }, [insuranceSaved])

  const recordConflict = insuranceIdentityConflict(values, records)

  useEffect(() => {
    if (selectedType && insurance.error) {
      notify?.('error', 'The patient insurance could not be loaded. Retry before adding or editing insurance.', insurance.error?.correlationId ? `Reference ${insurance.error.correlationId}` : undefined)
    }
    if (selectedType && catalog.error) {
      notify?.('warn', 'The payer list could not be loaded. Existing payer details remain visible; retry before selecting a different payer.')
    }
    if (selectedType && hasPatient && insurance.isSuccess && !saving && !writeLocked && records.length === 0 && !recordConflict) {
      const warningKey = `${patientId}:${selectedType}`
      if (!noInsuranceToastKeys.current.has(warningKey)) {
        noInsuranceToastKeys.current.add(warningKey)
        notify?.('warn', `This patient does not have ${selectedType.toLowerCase()} insurance yet. Add it before continuing.`)
      }
    }
    if (selectedType && insurance.isSuccess && records.length > 1) {
      notify?.('error', `More than one ${selectedType.toLowerCase()} insurance record was returned. Resolve the duplicate records before editing.`)
    }
    if (selectedType && insurance.isSuccess && records.length <= 1 && recordConflict && !saving && !writeLocked) {
      notify?.('error', 'The insurance record changed while this form was open. Reopen the patient to load the current details before saving.')
    }
    if (authorizationReads.error) notify?.('warn', 'Stored authorizations could not be listed. Reopen the patient to reload them.')
  }, [selectedType, patientId, hasPatient, insurance.error, insurance.isSuccess, insurance.dataUpdatedAt, catalog.error, saving, writeLocked, records.length, recordConflict, authorizationReads.error, notify])
  const controlsDisabled = saving || insurance.isFetching || !insurance.isSuccess || writeLocked || records.length > 1 || recordConflict

  /* An absent `patientAuthorization` array means "none yet", never "unavailable":
     the authorization endpoints are the source of truth, so the editor must stay
     reachable. (insuranceHelpers also reports authKnown: true; this keeps the
     guard safe if an older helper build is in the tree.) */
  const authKnown = true
  const authErrorCount = Object.keys(errors).filter(key => key.startsWith('auth-')).length

  /* Authorization ko dobara active karna — server ka `status`/`inactive` pair.
     Purani inactive authorization wapas chalane ka koi control nahi tha, is liye
     row hamesha inactive hi rehti thi. Save usi endpoint se hota hai. */
  const reactivateAuthorization = row => {
    if (!row?.id) return
    changeAuth(row._key, { status: true, inactive: false })
  }

  const renderAuthorizationField = (row, field) => {
    const key = authFieldKey(row._key, field.name)
    /* Authorization Type ek select hai. Saved record ki value list mein na ho
       (purani free-text entry) to use display ke liye options mein add karte hain,
       warna select us value ko dikhata hi nahi. */
    let { options } = field
    if (Array.isArray(options)) {
      const current = String(row[field.name] ?? '')
      if (current && !options.some(option => option.value === current)) {
        options = [...options, { value: current, label: current }]
      }
    }
    /* Round 42: Authorization Type ke options code/static hain — original control
       (select) hi rehta hai, autocomplete nahi. */
    if (field.type === 'select') {
      return (
        <Field
          key={key}
          idPrefix="pat-field-"
          field={dialogSelect({ ...field, name: key, options })}
          value={row[field.name]}
          error={errors[key]}
          onChange={(_, value) => changeAuth(row._key, { [field.name]: value })}
          onBlur={() => blurAuth(row._key, field.name)}
          disabled={controlsDisabled}
        />
      )
    }
    return (
      <Field
        key={key}
        idPrefix="pat-field-"
        field={dialogSelect({ ...field, name: key, options })}
        value={row[field.name]}
        error={errors[key]}
        onChange={(_, value) => changeAuth(row._key, { [field.name]: value })}
        onBlur={() => blurAuth(row._key, field.name)}
        disabled={controlsDisabled}
      />
    )
  }

  return (
    <>
      <div className="pat-ins__col">
      <div className="pat-ins__scroll">
      <form
        className="insurance-form"
        id="pat-insurance-form"
        noValidate
        onSubmit={submit}
        onKeyDown={event => {
          if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
        }}
      >
        <SearchSelectStyles />
        <div className="sn-card__body sn-stack pat-ins__panel" role="tabpanel" id="pat-tabpanel-insurance" aria-labelledby="pat-tab-insurance" tabIndex={0}>
          <div className="sn-tabs sn-tabs--sub" role="tablist" aria-label="Insurance coverage type" onKeyDown={handleTypeTabKeys}>
            <div className="sn-tabs__list">
              {INSURANCE_TYPES.map(option => {
                const selected = option.value === selectedType
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    id={`pat-ins-type-${option.value.toLowerCase()}`}
                    aria-selected={selected}
                    aria-controls="pat-ins-selected-panel"
                    tabIndex={selected ? 0 : -1}
                    className={`sn-tabs__tab${selected ? ' sn-tabs__tab--active' : ''}`}
                    onClick={() => requestType(option.value)}
                    disabled={!hasPatient || saving || writeLocked}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div role="tabpanel" id="pat-ins-selected-panel" aria-labelledby={`pat-ins-type-${selectedType.toLowerCase()}`}>
            {!hasPatient ? (
              <p className="sn-card__hint mb-0">Register the patient first, then open the patient from Results to add insurance.</p>
            ) : null}
            {/* No placeholder rows while the lookups run: the tab opened on a
                blank panel and the grey bars read as fields already rendered
                underneath the dialog. The panel shows the banner, then the form.
                Nothing else is painted in between. */}
            {selectedType && insurance.isFetching && !values ? (
              <div className="pat-ins__loading" role="status" aria-live="polite">
                <div className="pat-ins__loading-head">
                  <span className="pat-ins__spinner" aria-hidden="true" />
                  <span>Loading insurance details</span>
                </div>
                {/* The tab keeps its shape while it waits: placeholder rows sit
                    in the same grid the fields will use, so the card does not
                    shrink and then grow when the record arrives. */}
                <div className="pat-ins__loading-grid" aria-hidden="true">
                  {Array.from({ length: 9 }).map((_, index) => (
                    <span className="pat-ins__loading-row" key={index} />
                  ))}
                </div>
              </div>
            ) : null}
            {selectedType && insurance.error ? (
              <div className="sn-ins__problem">
                <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" disabled={insurance.isFetching || saving} onClick={() => insurance.refetch()}>
                  <Icon icon="refresh" size={15} /> Retry
                </button>
              </div>
            ) : null}
            {selectedType && catalog.error ? (
              <div className="sn-ins__problem">
                <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" disabled={catalog.isFetching || saving} onClick={() => catalog.refetch()}>
                  <Icon icon="refresh" size={15} /> Retry payers
                </button>
              </div>
            ) : null}
            {selectedType && insurance.isSuccess && records.length > 1 ? (
              <div className="sn-ins__problem">
                <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" disabled={insurance.isFetching || saving} onClick={() => insurance.refetch()}>
                  <Icon icon="refresh" size={15} /> Retry insurance lookup
                </button>
              </div>
            ) : null}

            {values ? (
              <>
                <div className="sn-form-grid sn-ins__coverage">
                  {EDITOR_SECTIONS.map(section => (
                    section.key === 'coverage-dates' ? null : (
                    <div className="sn-form-grid sn-ins__coverage-grid" key={section.key}>
                      {(section.key === 'coverage' ? coverageFields() : section.fields).map(field => {
                        if (field.name === 'type') return null
                        /* Payer pehle: user payer chunta hai, phir us ka plan.
                           Plan Name ka input insi payer ki row se bharta hai. */
                        if (field.type === 'plan') {
                          return (
                            <Fragment key="payer-plan">
                              <div className="sn-field sn-field--half">
                                <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>{field.label}</label>
                                <SearchSelect
                                  id={`pat-field-${field.name}`}
                                  value={selectedPayer?.label || ''}
                                  options={payerSearchOptions}
                                  modes={INSURANCE_SEARCH_MODES.insuranceId}
                                  mode={modeOf(field.name)}
                                  onModeChange={next => setModeOf(field.name, next)}
                                  disabled={controlsDisabled || planLoading}
                                  loading={planLoading}
                                  placeholder="Select a payer"
                                  emptyText="No payer matches"
                                  onSelect={(value, option) => changeField(field.name, value, option)}
                                  onBlur={() => blurField(field.name)}
                                />
                                {errors[field.name] ? <div className="small text-danger mt-1">{errors[field.name]}</div> : null}
                              </div>
                              {/* Payer ID sirf tab dikhta hai jab payer chuna ho —
                                  khali field kuch batati nahi. */}
                              {selectedPayer ? (
                                <div className="sn-field sn-field--half">
                                  <label className="sn-field__label" htmlFor="pat-field-payerId">
                                    Payer ID
                                  </label>
                                  <input id="pat-field-payerId" className="form-control" type="text" value={selectedPayer.payerId || ''} readOnly disabled={controlsDisabled} />
                                </div>
                              ) : null}
                            </Fragment>
                          )
                        }
                        if (field.type === 'react-select') {
                          /* Round 42: Coverage Type / Patient Relationship static list
                             hain — original InsuranceSelect (design wohi, search
                             control ka built-in filter) wapas. */
                          let options = field.options || []
                          const current = String(values[field.name] ?? '')
                          if (current && !options.some(option => option.value === current)) options = [...options, { value: current, label: current }]
                          return (
                            <InsuranceSelect
                              key={field.name}
                              field={field}
                              value={values[field.name]}
                              options={options}
                              error={errors[field.name]}
                              onChange={changeField}
                              onBlur={blurField}
                              disabled={controlsDisabled}
                            />
                          )
                        }
                        /* Plan Name: payer chunna zaroori hai. Payer khali ho to field
                           khali rehti hai (koi purana plan carry nahi hota). */
                        /* Plan Name: payer chunna zaroori hai. Payer khali ho to field
                           khali + disabled. Payer chune par API row ka plan naam list
                           mein aata hai (SearchSelect) — typing filter + highlight.
                           Free text bhi allowed hai, kyunke pehle native input tha aur
                           legacy records ka plan list mein na ho sakta hai. */
                        if (field.name === 'planName') {
                          const planChoices = []
                          const seen = new Set()
                          const push = label => {
                            const text = String(label || '').trim()
                            if (!text || seen.has(text)) return
                            seen.add(text)
                            planChoices.push({ value: text, label: text })
                          }
                          push(values[field.name])
                          payerOptions.forEach(option => push(option.planName))
                          push(selectedPayer?.planName)
                          return (
                            <div className="sn-field sn-field--half" key={field.name}>
                              <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>{field.label}</label>
                              <SearchSelect
                                id={`pat-field-${field.name}`}
                                value={selectedPayer ? String(values[field.name] ?? '') : ''}
                                options={planChoices}
                                modes={INSURANCE_SEARCH_MODES.planName}
                                mode={modeOf(field.name)}
                                onModeChange={next => setModeOf(field.name, next)}
                                disabled={controlsDisabled || !selectedPayer}
                                placeholder={selectedPayer ? 'Plan name from the payer' : 'Select a payer first'}
                                emptyText="No plan matches — type the plan name"
                                onSelect={(value, option) => changeField(field.name, value, option)}
                                onBlur={() => blurField(field.name)}
                              />
                              {errors[field.name] ? <div className="small text-danger mt-1">{errors[field.name]}</div> : null}
                            </div>
                          )
                        }
                        if (field.name === 'endDate') return null
                        if (field.name === 'startDate') {
                          /* Start and End are one grid cell wide pair: they share a
                             single row inside the three-column layout, so the row
                             reads PMI · Start | End and Copay starts the next row. */
                          return (
                            <div className="sn-ins__dates" key="coverage-dates">
                              {['startDate', 'endDate'].map(name => {
                                const dateField = INSURANCE_FIELD_BY_NAME[name]
                                return dateField ? (
                                  <Field
                                    key={name}
                                    idPrefix="pat-field-"
                                    field={dateField}
                                    value={values[name]}
                                    error={errors[name]}
                                    onChange={changeField}
                                    onBlur={blurField}
                                    disabled={controlsDisabled}
                                  />
                                ) : null
                              })}
                            </div>
                          )
                        }
                        return (
                          <Field
                            key={field.name}
                            idPrefix="pat-field-"
                            field={field}
                            value={values[field.name]}
                            error={errors[field.name]}
                            onChange={changeField}
                            onBlur={blurField}
                            disabled={controlsDisabled}
                          />
                        )
                      })}
                      {/* "Active Insurance" control hata diya — coverage hamesha active
                          hoti hai. Record ka `inactive` flag chhua nahi jata: jo saved
                          value aayi hai wohi payload mein wapas jati hai. */}
                    </div>
                    )
                  ))}
                </div>

                {/* Card Images, Special Profiles & COB — asli API ke sath.
                    Card front/back: POST /PatientInsurance/{id}/card-images (multipart)
                    + GET /PatientInsurance/card-images/{cardId} (preview) + cancel.
                    Extras (profile / COB / Medicaid / WC claim / MSP):
                    POST /PatientInsurance/save { patientInsuranceId, expectedVersion,
                    idempotencyKey, changes }. */}
                {/* Card Images — round 56: yahan halat saaf hai. Image chunte hi
                    base64 ban jata hai aur Insurance save ke payload mein
                    `insurancecardfront` / `insurancecardback` ke saath jata hai
                    (image na ho to field payload mein aati hi nahi). Pehle ye
                    accordion ke andar tha, is liye user ko lagta tha ke image save
                    nahi hui — ab bahar, heading "Insurance Card Images". */}
                <div className="pat-ins__cards">
                  <div className="fw-semibold small mb-2">Insurance Card Images</div>
                  <div className="row g-3">
                    {['front', 'back'].map(side => {
                      const existing = side === 'front' ? cardUrls.front : cardUrls.back
                      const picked = side === 'front' ? cardFiles.front : cardFiles.back
                      const busy = side === 'front' ? cardBusy.front : cardBusy.back
                      return (
                        <div className="col-md-6" key={side}>
                          <label className="form-label small fw-medium mb-1" htmlFor={`pat-card-${side}`}>
                            Card Image ({side === 'front' ? 'Front' : 'Back'})
                          </label>
                          <input
                            id={`pat-card-${side}`}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="form-control form-control-sm"
                            disabled={controlsDisabled || busy}
                            onChange={event => pickCardFile(side, event.target.files?.[0] || null)}
                          />
                          {/* Round 56: image chuniye — Save par base64 payload mein
                              jati hai; image na ho to field bhejti hi nahi. */}
                          <div className="small text-muted mt-1">
                            {(side === 'front' ? cardBase64.front : cardBase64.back)
                              ? 'Image ready — it is sent as base64 (insurancecardfront / insurancecardback) when you save.'
                              : 'Choose an image — it is sent as base64 with the insurance save.'}
                          </div>
                          {(existing || picked) ? (
                            <div className="position-relative d-inline-block mt-2">
                              <img
                                src={picked ? objectUrlOf(picked) : existing}
                                alt={`Card ${side} preview`}
                                className="rounded border"
                                style={{ maxHeight: 110, maxWidth: '100%', objectFit: 'contain' }}
                              />
                              <button
                                type="button"
                                className="btn btn-sm btn-danger rounded-circle position-absolute top-0 end-0 translate-middle p-0"
                                style={{ width: 20, height: 20, lineHeight: 1 }}
                                disabled={controlsDisabled || busy}
                                onClick={() => clearCardFile(side)}
                                aria-label={`Remove ${side} card image`}
                                title="Remove"
                              >
                                ×
                              </button>
                            </div>
                          ) : null}
                          <div className="d-flex align-items-center gap-2 mt-2">
                            {/* Server upload (multipart) sirf saved record par — save ke
                                saath base64 ka rasta upar wala hai. */}
                            {(toInt(values?.id) && picked) ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary"
                                disabled={controlsDisabled || busy}
                                onClick={() => uploadCard(side)}
                              >
                                {busy ? 'Uploading…' : 'Also upload to server'}
                              </button>
                            ) : null}
                            {cardError[side] ? <span className="small text-danger">{cardError[side]}</span> : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <AccordionSection
                  id="coverage-extras"
                  title="Special Profiles & COB"
                  subtitle="Workers' Comp, Auto Accident, Self-Pay, MSP & Medicaid."
                  open={extrasOpen}
                  onToggle={() => setExtrasOpen(o => !o)}
                >
                  <div className="row g-3">
                    <div className="col-md-4">
                      <label className="form-label small fw-medium mb-1" htmlFor="pat-ins-profile">Coverage Profile</label>
                      <select
                        id="pat-ins-profile"
                        className="form-select form-select-sm"
                        value={String(extras.coverageProfile || '')}
                        disabled={controlsDisabled}
                        onChange={event => changeExtra('coverageProfile', event.target.value)}
                      >
                        <option value="">Not set</option>
                        {COVERAGE_PROFILE_OPTIONS.map(option => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-medium mb-1" htmlFor="pat-ins-cob">Coordination of Benefits (COB)</label>
                      <select
                        id="pat-ins-cob"
                        className="form-select form-select-sm"
                        value={String(extras.cob || '')}
                        disabled={controlsDisabled}
                        onChange={event => changeExtra('cob', event.target.value)}
                      >
                        <option value="">Not set</option>
                        {COB_OPTIONS.map(option => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-medium mb-1" htmlFor="pat-ins-medicaid">Medicaid ID / Managed Care Plan</label>
                      <input
                        id="pat-ins-medicaid"
                        type="text"
                        className="form-control form-control-sm"
                        maxLength={64}
                        placeholder="Medicaid ID or MCO Plan"
                        value={String(extras.medicaidId || '')}
                        disabled={controlsDisabled}
                        onChange={event => changeExtra('medicaidId', event.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-medium mb-1" htmlFor="pat-ins-wc">Workers&apos; Comp / Auto Claim #</label>
                      <input
                        id="pat-ins-wc"
                        type="text"
                        className="form-control form-control-sm"
                        maxLength={64}
                        placeholder="Claim number & injury/accident date"
                        value={String(extras.workersCompClaimNumber || '')}
                        disabled={controlsDisabled}
                        onChange={event => changeExtra('workersCompClaimNumber', event.target.value)}
                      />
                    </div>
                    <div className="col-md-6 d-flex align-items-end pb-1">
                      <label className="sn-check" htmlFor="ins-msp-flag" style={{ cursor: 'pointer', margin: 0 }}>
                        <input
                          id="ins-msp-flag"
                          type="checkbox"
                          checked={extras.mspCompleted === true}
                          disabled={controlsDisabled}
                          onChange={event => changeExtra('mspCompleted', event.target.checked)}
                        />
                        <span>Medicare Secondary Payer (MSP) Questionnaire Completed</span>
                      </label>
                    </div>
                    <div className="col-12 d-flex flex-wrap align-items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-2"
                        disabled={controlsDisabled || coverageSaving || !toInt(values?.id) || !extrasChanges}
                        onClick={saveExtras}
                      >
                        <Icon icon={coverageSaving ? 'refresh' : 'save'} size={15} />
                        {coverageSaving ? 'Saving…' : 'Save profile & COB'}
                      </button>
                      <span className="small text-muted">
                        {coverage.version ? `Coverage version ${coverage.version}` : 'Coverage version not returned by the server.'}
                      </span>
                      {extrasError ? <span className="small text-danger">{extrasError}</span> : null}
                    </div>
                  </div>
                </AccordionSection>

                <EligibilityPanel
                  index={1}
                  open={Boolean(openSections.eligibility)}
                  onToggle={() => setOpenSections(previous => ({ ...previous, eligibility: !previous.eligibility }))}
                  patient={{
                    id: toInt(patientId),
                    firstName: values?.patientFirstName,
                    lastName: values?.patientLastName,
                    dOB: patientDateOfBirth,
                    patienrGender: values?.patienrGender,
                    patientAddressLine1: values?.patientAddressLine1,
                    patientCity: values?.patientCity,
                    patientState: values?.patientState,
                    patientZip: values?.patientZip
                  }}
                  insurance={{
                    id: toInt(values?.id),
                    source: values?.source,
                    policyNumber: values?.policyNumber,
                    memberId: values?.memberId,
                    groupNumber: values?.groupNumber,
                    relation: values?.relation,
                    subsFirtName: values?.subsFirtName,
                    subsLastName: values?.subsLastName
                  }}
                  payer={{ payerId: selectedPayer?.payerId || '', procedureCode: selectedPayer?.procedureCode || '' }}
                  provider={billingProvider}
                  procedureCode={String(values?.patientAuthorization?.find(row => toInt(row.code))?.code || selectedPayer?.procedureCode || '')}
                  patientPracticeId={toInt(values?.practiceId ?? records[0]?.practiceId)}
                  patientInsuranceId={toInt(values?.id)}
                  patientProviderId={toInt(patientProviderId)}
                  userId={values?.createdBy || values?.updatedBy || ''}
                  notify={notify}
                />

                <AccordionSection
                  id="authorizations"
                  idPrefix="pat-section"
                  index={2}
                  title="Authorizations"
                  subtitle="Authorization records are saved with this insurance. Existing records can be marked inactive."
                  count={authErrorCount}
                  open={Boolean(openSections.authorizations)}
                  onToggle={() => setOpenSections(previous => ({ ...previous, authorizations: !previous.authorizations }))}
                >
                  {authKnown ? (
                    <div className="sn-ins__auth-toolbar">
                      <button
                        type="button"
                        className="btn btn-outline-light d-flex align-items-center gap-2 sn-ins__auth-add"
                        disabled={controlsDisabled}
                        aria-disabled={!insuranceSaved}
                        onClick={() => { if (insuranceGuard()) addAuthorization() }}
                        title={insuranceSaved ? 'Add an authorization' : 'Fill in the insurance form first'}
                      >
                        <Icon icon="plus" size={15} /> Add authorization
                      </button>
                    </div>
                  ) : null}
                  {authKnown && values.patientAuthorization.length === 0 && !authorizationReads.isLoading ? (
                    <p className="sn-card__hint mb-0">No authorization records yet.</p>
                  ) : null}
                  {!authKnown ? (
                    <p className="sn-card__hint mb-0">
                      Authorization details could not be read for this insurance — save the insurance and reopen the patient.
                    </p>
                  ) : values.patientAuthorization.length === 0 ? null : (
                    values.patientAuthorization.map((row, index) => (
                      <div className="sn-ins__authorization" key={row._key}>
                        <div className="sn-ins__authorization-head">
                          <h5 className="sn-ins__authorization-title">Authorization {index + 1}</h5>
                          {toInt(row.id) ? (
                            <span className="sn-card__hint sn-ins__auth-badge">Existing record</span>
                          ) : null}
                        </div>
                        <div className="sn-ins__authorization-fields">
                          <div className="sn-form-grid sn-ins__auth-grid">
                            {AUTH_FIELDS.map(field => renderAuthorizationField(row, field))}
                            {row.inactive ? (
                              <div className="d-flex align-items-center gap-2 small text-muted">
                                <span>This authorization is inactive.</span>
                                <button
                                  type="button"
                                  className="btn btn-link btn-sm p-0 text-decoration-none"
                                  disabled={controlsDisabled}
                                  onClick={() => reactivateAuthorization(row)}
                                >
                                  Mark active
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                        {/* Round 34 — the row's Save sits after the fields, at the
                            end of the authorization, not up in its header. */}
                        {insuranceSaved ? (
                          <div className="sn-ins__authorization-foot">
                            <button
                              type="button"
                              className="btn btn-outline-light d-flex align-items-center gap-2 sn-ins__auth-delete"
                              disabled={controlsDisabled || authorizationDelete.isPending}
                              onClick={() => requestRemoveAuthorization(row._key)}
                              aria-label={`Delete authorization ${index + 1}`}
                              title={toInt(row.id) ? 'Delete this authorization' : 'Remove this authorization'}
                            >
                              <Icon icon="trash" size={15} />
                              Delete
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-light d-flex align-items-center gap-2"
                              disabled={saving || authorizationSave.isPending}
                              onClick={() => saveAuthorizationRow(row)}
                              aria-label={`Save authorization ${index + 1}`}
                            >
                              <Icon icon={authorizationSave.isPending ? 'refresh' : 'save'} size={15} />
                              {authorizationSave.isPending ? 'Saving…' : toInt(row.id) ? 'Save changes' : 'Save authorization'}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </AccordionSection>
              </>
            ) : null}
          </div>
        </div>

      </form>
      </div>

        <div className="sn-form-foot">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-outline-danger d-flex align-items-center gap-2"
              disabled={controlsDisabled || !toInt(values?.id) || !original?.raw || Boolean(original?.values?.inactive)}
              onClick={() => setPendingAction({ kind: 'delete', id: toInt(values?.id) })}
            >
              <Icon icon="trash" size={15} /> Delete
            </button>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              form="pat-insurance-form"
              className="btn btn-primary d-flex align-items-center gap-2"
              disabled={controlsDisabled || !values}
              onMouseDown={event => { if (event.button === 0) event.preventDefault() }}
            >
              {saving ? (
                <>
                  <span className="spinner-border spinner-border-sm" aria-hidden="true" /> Saving…
                </>
              ) : (
                <>
                  <Icon icon="check" size={15} /> Save
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={authToDelete !== null}
        title="Delete this authorization?"
        text={`Authorization${authToDelete?.number ? ` ${authToDelete.number}` : ''} will be removed from this insurance and cannot be undone.`}
        confirmLabel={authorizationDelete.isPending ? 'Deleting…' : 'Delete'}
        tone="danger"
        onConfirm={confirmRemoveAuthorization}
        onCancel={() => setAuthToDelete(null)}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === 'delete' ? 'Delete insurance?' : 'Discard insurance changes?'}
        text={
          pendingAction?.kind === 'delete'
            ? `This marks the insurance inactive; it does not permanently remove it.${dirty ? ' Unsaved insurance changes will be discarded.' : ''}`
            : 'The insurance details you entered will be lost. Nothing has been sent to the API yet.'
        }
        confirmLabel={pendingAction?.kind === 'delete' ? 'Delete' : 'Discard'}
        tone="danger"
        onConfirm={() => {
          const target = pendingAction
          setPendingAction(null)
          if (target?.kind === 'type') applyType(target.value)
          else if (target?.kind === 'delete') void deleteInsurance(target.id)
        }}
        onCancel={cancelPendingAction}
      />
    </>
  )
}
