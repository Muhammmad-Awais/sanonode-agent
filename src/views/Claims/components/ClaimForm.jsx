import { useEffect, useMemo, useRef, useState } from 'react'

import { Alert, Field, FormGrid, Icon, Select } from '../../../components/sn'
import { useBillingProviders, useClaimActivity, useClaimBatches, useEligibilityBenefits, useEligibilityHistory, usePatientInsurance, usePayerSearch, usePrimaryInsurance, useReferringProviders } from '../../../query/hooks/useClaims'
import { ADJUSTMENT_GROUP_OPTIONS, CLAIM_SECTIONS, DX_KEYS, PAYER_TYPE_PAYMENT_OPTIONS, PAYMENT_METHOD_OPTIONS } from '../constants'
import { eligibilityPairs, emptyCoverage, emptyPayment, formatDate, formatMoney, lineTotal, lineUnits, scrubSummary, validatePayment } from '../claimsHelpers'
import PatientPicker from './PatientPicker'
import ClaimLogs from './ClaimLogs'
import ProcedureLines from './ProcedureLines'

export const CLAIM_FIELD_PREFIX = 'clm-field-'

/* Which form fields belong to which v2 section (for badges + "Fix" links). */
const SECTION_IDS = ['start', 'visit', 'insurance', 'diagnosis', 'procedures', 'payment', 'conditions', 'additional', 'attachments', 'payments']
const FIELD_SECTION = {
  patientId: 'start', appointmentdate: 'start', claimStatus: 'start', donotsend: 'start', formWithoutClaims: 'start', claimDisposition: 'start', claimOutcome: 'start', currency: 'start',
  providerId: 'visit', dateofservice: 'visit', startTime: 'visit', endTime: 'visit', useDateRange: 'visit', endofservice: 'visit', referringproviderId: 'visit', renderingproviderId: 'visit', supervisingprovider: 'visit', locationId: 'visit', placeofservice: 'visit',
  insuranceId: 'insurance', policyNumber: 'insurance', acceptassignment: 'insurance', groupNumber: 'insurance', relationshipToInsured: 'insurance', insuredFirstName: 'insurance', insuredLastName: 'insurance', insuredDob: 'insurance', insuredSex: 'insurance', releaseOfInformation: 'insurance', payerType: 'insurance',
  ...Object.fromEntries(DX_KEYS.map(k => [k, 'diagnosis'])),
  copay_due: 'payment', totalCharges: 'payment',
  accidentDate: 'conditions', initialTreatmentDate: 'conditions', lastSeenDate: 'conditions', disabilityFrom: 'conditions', disabilityTo: 'conditions', pregnancyIndicator: 'conditions', delayReasonCode: 'conditions',
  referralNumber: 'additional', claimFrequencyCode: 'additional', patientSignatureOnFile: 'additional', insuredSignatureOnFile: 'additional', mammographyCertNumber: 'additional', serviceAuthorizationException: 'additional', attachmentControlNumber: 'additional', attachmentReportType: 'additional', attachmentTransmission: 'additional', claimNote: 'additional',
  fromdate: 'conditions', todate: 'conditions', throughdate: 'conditions', hours: 'conditions', conditionEmployment: 'conditions', conditionAutoAccident: 'conditions', conditionOther: 'conditions', autoAccidentState: 'conditions', currentIllnessDate: 'conditions', currentIllnessQualifier: 'conditions', otherDate: 'conditions', otherDateQualifier: 'conditions', hospitalizedFrom: 'conditions',
  referringQualifier: 'additional', patientAccountNumber: 'additional', cliaNumber: 'additional', outsideLab: 'additional', outsideLabCharges: 'additional',
  prior_auth: 'additional', referringphysician: 'additional', casee: 'additional', submit_rea: 'additional', claim_code: 'additional', e_claimnote: 'additional', backofficenotes: 'additional', frontofficenotes: 'additional'
}
const EXTRA_SECTIONS = new Set(['conditions', 'additional', 'attachments', 'payments'])
const LOCKED_STATUSES = new Set(['Submitted', 'Accepted', 'Paid', 'Partially Paid'])
export const defaultLocked = (mode, status) => mode === 'edit' && LOCKED_STATUSES.has(status)

/* picking Diagnosis A..D fills pointer 1..4 on every line */
const DIAGNOSIS_POINTER_MAP = { diagnosiscode1: 'point1', diagnosiscode2: 'point2', diagnosiscode3: 'point3', diagnosiscode4: 'point4' }

const Chev = () => (
  <svg className="sec__chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="m18 15-6-6-6 6" />
  </svg>
)

/* One numbered v2 section (mockup `.sec`). Collapsible; red border when it holds errors. */
function Sec({ id, index, title, sub, errorCount = 0, open, onToggle, children, right }) {
  return (
    <section className={`sec${open ? '' : ' closed'}${errorCount ? ' inv' : ''}`} id={`clm-sec-${id}`} aria-labelledby={`clm-sec-${id}-title`}>
      <button type="button" className="sec__head" onClick={() => onToggle(id)} aria-expanded={open} aria-controls={`clm-sec-${id}-body`}>
        <span className="sec__idx" aria-hidden="true">{index}</span>
        <span>
          <span className="sec__title" id={`clm-sec-${id}-title`}>{title}</span>
          {sub ? <span className="sec__sub d-block">{sub}</span> : null}
        </span>
        <span className="sec__badge d-inline-flex align-items-center gap-2">
          {right}
          {errorCount ? <span className="pill danger">{errorCount} issue{errorCount === 1 ? '' : 's'}</span> : null}
        </span>
        <Chev />
      </button>
      <div className="sec__body" id={`clm-sec-${id}-body`}>{children}</div>
    </section>
  )
}

/* Right-rail accordion card (mockup `.rail`). */
function Rail({ id, title, pill, open, onToggle, children }) {
  return (
    <div className={`rail${open ? '' : ' closed'}`}>
      <button type="button" className="rail__head" onClick={() => onToggle(id)} aria-expanded={open}>
        {title}
        {pill}
        <svg className="cv" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m18 15-6-6-6 6" /></svg>
      </button>
      <div className="rail__body">{children}</div>
    </div>
  )
}

const KV = ({ pairs }) => (
  <div className="kv">
    {pairs.map(([k, v]) => (
      <div key={k}><small>{k}</small><b>{v || '—'}</b></div>
    ))}
  </div>
)

function EligibilityItem({ item, open, onToggle }) {
  const detail = useEligibilityBenefits(open ? item.id : 0)
  const tone = /active|eligible|yes|true/i.test(item.status) ? 'ok' : /inactive|not|denied|no|false/i.test(item.status) ? 'danger' : 'muted'
  return (
    <div className="elig-item">
      <button type="button" className="elig-item__head" onClick={onToggle} aria-expanded={open}>
        <span>
          <b>{item.payer || item.planName || 'Eligibility check'}</b>
          <small className="d-block text-muted">{item.checkedOn ? formatDate(item.checkedOn) : '—'}</small>
        </span>
        <span className={`pill ${tone}`}>{item.status || 'Result'}</span>
      </button>
      {open ? (
        detail.isLoading ? <p className="readonly-note">Loading benefits…</p>
          : detail.error ? <p className="readonly-note">Benefit detail could not be loaded.</p>
            : <KV pairs={eligibilityPairs(detail.benefits || item.raw)} />
      ) : null}
    </div>
  )
}

/**
 * Claims v2 dialog body — one tall form (sections 0–5 always, 6–9 behind
 * "+ Additional options"), right rail (Issues · Eligibility · Activity) and
 * the footer (Lock · Print · Actions ▾ · Cancel · Save · Save & submit).
 *
 * Field rendering, validation and payload building are the existing
 * SanoNode pieces (`Field`, `PatientPicker`, `ProcedureLines`, helpers) — this
 * component only lays them out and adds lock / scrub / eligibility.
 */
export default function ClaimForm({
  mode,
  values,
  errors = {},
  onChange,
  onBlur,
  onSubmit,            // (readyToSubmit: boolean) => void
  onCancel,
  onReset,
  onPrint,
  onHcfaPdf,           // () => void — builds the editable CMS-1500 PDF (hcfaPdf.js)
  onDelete,
  onExport,
  onScrub,             // () => Promise<void>  — runs client + payer scrub, fills `issues`
  issues = [],         // [{ level, text, hint, section, source }]
  scrubBusy = false,
  scrubbedAt = null,
  locked,
  onToggleLock,
  onCheckEligibility,  // () => Promise<void>
  eligibilityBusy = false,
  onHold,              // (onHold: boolean, reason: string) => Promise<void>
  onAssign,            // (userId: number) => Promise<void>
  onClone,             // () => Promise<void>
  onVoid,              // () => Promise<void>
  onAddNote,           // (note: string) => Promise<void>
  assignees = [],      // [{ value, label }] staff users
  assigneesLoading = false,
  actionBusy = false,
  /* Combined condition, additional-info and payment data is saved after the claim exists. */
  onSaveCondition,        // () => Promise<void>
  conditionSaving = false,
  conditionLoading = false,
  combinedDataError = false,
  onRetryCombinedData,
  onSaveAdditional,       // () => Promise<void>
  additionalSaving = false,
  additionalLoading = false,
  payments = { rows: [], summary: null },
  paymentsLoading = false,
  onAddPayment,           // (form) => Promise<boolean>
  paymentSaving = false,
  saving,
  submitting = false,
  loading,
  banner,
  dirty,
  submitAttempt = 0,
  providers = [],
  providersLoading = false,
  lookups,
  payers = [],
  canSubmit = true
}) {
  const [open, setOpen] = useState(() => Object.fromEntries(SECTION_IDS.map(id => [id, true])))
  const toggle = id => setOpen(current => ({ ...current, [id]: !current[id] }))
  const [showExtra, setShowExtra] = useState(false)
  /* Combined Condition, Additional Info, or payment data opens sections 6–9;
     otherwise they stay behind the "+ Additional options" button. */
  const hasExtraData = Number(values?.conditionId) > 0 || Number(values?.additionalInfoId) > 0 || (payments?.rows?.length || 0) > 0
  const autoOpenedFor = useRef(0)
  useEffect(() => {
    const id = Number(values?.id) || 0
    if (!id || !hasExtraData || autoOpenedFor.current === id) return
    autoOpenedFor.current = id
    setShowExtra(true)
    setOpen(current => ({ ...current, conditions: Number(values?.conditionId) > 0, additional: Number(values?.additionalInfoId) > 0, payments: (payments?.rows?.length || 0) > 0 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values?.id, hasExtraData])
  const [rails, setRails] = useState({ issues: true, eligibility: true, activity: false })
  const [logsOpen, setLogsOpen] = useState(false)
  const toggleRail = id => setRails(current => ({ ...current, [id]: !current[id] }))
  const [menuOpen, setMenuOpen] = useState(false)
  const [eligOpenId, setEligOpenId] = useState(0)
  const [moreDx, setMoreDx] = useState(false)
  useEffect(() => { if (DX_KEYS.slice(4).some(k => values?.[k])) setMoreDx(true) }, [values?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [panel, setPanel] = useState(null) // 'hold' | 'assign' | 'note'
  const [panelText, setPanelText] = useState('')
  const [panelUser, setPanelUser] = useState('')
  const [payForm, setPayForm] = useState(() => emptyPayment())
  const [payErrors, setPayErrors] = useState({})
  const [payOpen, setPayOpen] = useState(false)
  const setPay = (name, value) => { setPayForm(f => ({ ...f, [name]: value })); setPayErrors(e => { if (!e[name]) return e; const n = { ...e }; delete n[name]; return n }) }
  const submitPayment = async () => {
    const found = validatePayment(payForm)
    if (Object.keys(found).length) return setPayErrors(found)
    const ok = await onAddPayment?.(payForm)
    if (ok) { setPayForm(emptyPayment()); setPayErrors({}); setPayOpen(false) }
  }

  /* Primary insurance for a freshly picked patient (not for a loaded claim). */
  const lookupFor = values?.insuranceLookup ? values.patientId : 0
  const insurance = usePrimaryInsurance(lookupFor)
  useEffect(() => {
    if (!lookupFor) return
    if (!insurance.data && !insurance.error) return
    const next = insurance.data || { insurance: '—', insuranceId: null, policyNo: '—' }
    onChange('patient', { ...(values?.patient || {}), ...next })
    if (next.insuranceId) onChange('insuranceId', String(next.insuranceId))
    if (next.insurance && next.insurance !== '—') onChange('insuranceName', next.insurance)
    if (next.policyNo && next.policyNo !== '—') onChange('policyNumber', next.policyNo)
    onChange('insuranceLookup', false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupFor, insurance.data, insurance.error])

  /* Insurance tabs — Primary (top-level fields) · Secondary · Other (nested coverage objects).
     Opening a tab for a picked patient loads what is on file for that type (the API
     takes `type`), unless the claim already carries that coverage. */
  const [insTab, setInsTab] = useState('primary')
  const COVERAGE = { secondary: { key: 'secondaryIns', type: 'Secondary', label: 'Secondary' }, other: { key: 'otherIns', type: 'Other', label: 'Tertiary / Other' } }
  const activeCoverage = COVERAGE[insTab]
  const coverageValue = activeCoverage ? values?.[activeCoverage.key] || emptyCoverage() : null
  const coverageLookupOn = Boolean(activeCoverage) && Number(values?.patientId) > 0 && !Number(coverageValue?.insuranceId) && !coverageValue?.policyNumber
  const coverageOnFile = usePatientInsurance(values?.patientId, activeCoverage?.type, coverageLookupOn)
  const appliedCoverage = useRef('')
  useEffect(() => {
    if (!activeCoverage || !coverageLookupOn || !coverageOnFile.isFetched) return
    const stamp = `${values?.patientId}:${activeCoverage.key}`
    if (appliedCoverage.current === stamp) return
    appliedCoverage.current = stamp
    if (coverageOnFile.data) onChange(activeCoverage.key, { ...emptyCoverage(), ...coverageOnFile.data })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCoverage?.key, coverageLookupOn, coverageOnFile.isFetched, coverageOnFile.data])
  useEffect(() => { appliedCoverage.current = '' }, [values?.patientId])
  const setCoverage = (name, value) => {
    if (!activeCoverage) return
    const current = values?.[activeCoverage.key] || emptyCoverage()
    const next = { ...current, [name]: value }
    if (name === 'relationshipToInsured') next.insuredIsOther = Boolean(value) && value !== '18'
    if (name === 'insuranceId') next.insuranceName = payerOptions.find(option => option.value === String(value))?.label || ''
    onChange(activeCoverage.key, next)
  }
  const clearCoverage = () => activeCoverage && onChange(activeCoverage.key, emptyCoverage())
  const coverageField = name => {
    const field = byName[name]
    if (!field) return null
    if (field.showWhen && coverageValue?.[field.showWhen.field] !== field.showWhen.equals) return null
    const spec = { ...specFor(field), required: name === 'policyNumber' ? Boolean(Number(coverageValue?.insuranceId)) : false }
    if (name === 'insuranceId') spec.label = `${activeCoverage.label} Payer`
    return <Field key={`${activeCoverage.key}.${name}`} idPrefix={`${CLAIM_FIELD_PREFIX}${activeCoverage.key}.`} field={spec} value={coverageValue?.[name]} onChange={setCoverage} disabled={disabled} />
  }

  const eligibility = useEligibilityHistory(values?.patientId)
  const batches = useClaimBatches(mode === 'edit' ? values?.id : 0)
  const serverActivity = useClaimActivity(mode === 'edit' ? values?.id : 0)

  /* Error bookkeeping per section (field errors + scrub errors). */
  const errorKeys = Object.keys(errors).filter(key => errors[key])
  const errorCount = errorKeys.length
  const countFor = id => errorKeys.filter(key => (key.startsWith('procedure') ? 'procedures' : FIELD_SECTION[key]) === id).length
    + issues.filter(issue => issue.level === 'error' && issue.section === id).length

  /* Auto-reveal the extras when they hold an error, then focus the first invalid control. */
  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt) return
    handledAttempt.current = submitAttempt
    if (!errorCount) return
    const first = errorKeys[0]
    const section = first.startsWith('procedure') ? 'procedures' : FIELD_SECTION[first]
    if (EXTRA_SECTIONS.has(section)) setShowExtra(true)
    if (section) setOpen(current => ({ ...current, [section]: true }))
    const id = first.startsWith('procedure.') ? `clm-proc-${first.split('.')[1]}-${first.split('.')[2]}` : `${CLAIM_FIELD_PREFIX}${first}`
    requestAnimationFrame(() => {
      const element = document.getElementById(id)
      if (element && document.activeElement !== element) {
        element.focus({ preventScroll: true })
        element.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitAttempt])

  const busy = saving || loading
  const disabled = busy || locked
  const claimSaved = mode === 'edit' && Number(values?.id) > 0

  /* Payer options carry the Insurance.id so the claim stores `insuranceid`. */
  /* Primary payer — type to search the payer register (debounced), not just the first page. */
  const [payerTerm, setPayerTerm] = useState('')
  const [payerQuery, setPayerQuery] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setPayerQuery(payerTerm.trim()), 300); return () => window.clearTimeout(t) }, [payerTerm])
  const payerSearch = usePayerSearch(payerQuery)
  /* Billing Provider has its own API; the other provider selects keep the practice provider list. */
  const [billingTerm, setBillingTerm] = useState('')
  const [billingQuery, setBillingQuery] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setBillingQuery(billingTerm.trim()), 300); return () => window.clearTimeout(t) }, [billingTerm])
  const billing = useBillingProviders(billingQuery)
  const billingProviders = useMemo(() => {
    /* while searching show only the API matches; otherwise fall back to the practice list if the call returned nothing */
    const list = billingQuery ? billing.providers : billing.providers.length ? billing.providers : providers
    const selected = Number(values?.providerId) || 0
    if (selected && !list.some(p => Number(p.id) === selected)) {
      const known = providers.find(p => Number(p.id) === selected)
      return [{ id: selected, name: known?.name || `Provider #${selected}` }, ...list]
    }
    return list
  }, [billing.providers, billingQuery, providers, values?.providerId])
  /* Referring Provider has its own API (POST /Providers/getReferringProviderList);
     the Rendering / Supervising selects keep the practice provider list. */
  const [referringTerm, setReferringTerm] = useState('')
  const [referringQuery, setReferringQuery] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setReferringQuery(referringTerm.trim()), 300); return () => window.clearTimeout(t) }, [referringTerm])
  const referring = useReferringProviders(referringQuery)
  const referringProviders = useMemo(() => {
    /* a saved claim may point at a provider the current search did not return */
    const list = referring.providers
    const selected = Number(values?.referringproviderId) || 0
    if (selected && !list.some(p => Number(p.id) === selected)) {
      const known = providers.find(p => Number(p.id) === selected)
      return [{ id: selected, name: known?.name || values?.referringphysician || `Provider #${selected}` }, ...list]
    }
    return list
  }, [referring.providers, providers, values?.referringproviderId, values?.referringphysician])
  const payerOptions = useMemo(() => {
    const source = payerQuery ? payerSearch.options : payers
    const list = source.filter(p => p.id).map(p => ({ value: String(p.id), label: p.label }))
    const selected = String(values?.insuranceId || '')
    if (selected && !list.some(option => option.value === selected)) {
      const fromAll = payers.find(p => String(p.id) === selected)
      list.unshift({ value: selected, label: fromAll?.label || values?.insuranceName || `Payer #${selected}` })
    }
    return list
  }, [payers, payerSearch.options, payerQuery, values?.insuranceId, values?.insuranceName])
  /* a loaded claim may carry insuranceid without a name → fill it from the payer list */
  useEffect(() => {
    if (!values || !Number(values.insuranceId) || values.insuranceName) return
    const found = payerOptions.find(option => option.value === String(values.insuranceId))
    if (found) onChange('insuranceName', found.label)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values?.insuranceId, values?.insuranceName, payerOptions])

  const byName = useMemo(() => Object.fromEntries(CLAIM_SECTIONS.flatMap(section => section.fields.map(field => [field.name, field]))), [])
  const specFor = field => {
    if (field.optionsKey === 'payers') {
      return {
        ...field,
        options: payerOptions,
        loading: (!payers.length && lookups?.isLoading) || payerSearch.isFetching,
        placeholder: 'Type to search payers…',
        selectProps: {
          onInputChange: (textValue, meta) => { if (meta?.action === 'input-change') setPayerTerm(textValue); else if (meta?.action === 'menu-close') setPayerTerm('') },
          filterOption: payerQuery ? null : undefined,
          noOptionsMessage: () => (payerQuery ? (payerSearch.isFetching ? 'Searching…' : `No payers match “${payerQuery}”`) : 'Type to search payers')
        }
      }
    }
    if (field.optionsKey) return { ...field, options: lookups?.[field.optionsKey] || [], loading: lookups?.isLoading }
    if (field.name === 'providerId') {
      return {
        ...field,
        placeholder: 'Type to search billing providers…',
        selectProps: {
          onInputChange: (textValue, meta) => { if (meta?.action === 'input-change') setBillingTerm(textValue); else if (meta?.action === 'menu-close') setBillingTerm('') },
          filterOption: billingQuery ? null : undefined,
          noOptionsMessage: () => (billing.isFetching ? 'Searching…' : billingQuery ? `No billing providers match “${billingQuery}”` : 'No billing providers')
        }
      }
    }
    if (field.name === 'referringproviderId') {
      return {
        ...field,
        placeholder: 'Type to search referring providers…',
        selectProps: {
          onInputChange: (textValue, meta) => { if (meta?.action === 'input-change') setReferringTerm(textValue); else if (meta?.action === 'menu-close') setReferringTerm('') },
          filterOption: referringQuery ? null : undefined,
          noOptionsMessage: () => (referring.isFetching ? 'Searching…' : referringQuery ? `No referring providers match “${referringQuery}”` : 'No referring providers')
        }
      }
    }
    return field
  }

  const change = (name, value) => {
    onChange(name, value)
    if (name === 'dateofservice') onChange('procedure', (values?.procedure || []).map(line => ({ ...line, dos1: value, dos2: value })))
    const ptrKey = DIAGNOSIS_POINTER_MAP[name]
    if (ptrKey) onChange('procedure', (values?.procedure || []).map(line => ({ ...line, [ptrKey]: value ? String(DX_KEYS.indexOf(name) + 1) : '' })))
    if (name === 'relationshipToInsured') onChange('insuredIsOther', Boolean(value) && value !== '18')
    if (name === 'insuranceId') {
      const found = payerOptions.find(option => option.value === String(value))
      onChange('insuranceName', found ? found.label : '')
      onChange('patient', { ...(values?.patient || {}), insurance: found ? found.label : '—', insuranceId: Number(value) || null })
    }
  }

  const F = name => {
    const field = byName[name]
    if (!field) return null
    if (field.showWhen && values?.[field.showWhen.field] !== field.showWhen.equals) return null
    return (
      <Field
        key={name}
        idPrefix={CLAIM_FIELD_PREFIX}
        field={specFor(field)}
        value={values?.[name]}
        error={errors[name]}
        onChange={change}
        onBlur={onBlur}
        disabled={disabled}
        providers={name === 'providerId' ? billingProviders : name === 'referringproviderId' ? referringProviders : providers}
        isLoading={field.type === 'provider' ? (name === 'providerId' ? billing.isLoading || billing.isFetching : name === 'referringproviderId' ? referring.isLoading || referring.isFetching : providersLoading) : undefined}
      />
    )
  }

  if (!values) return null

  const total = lineTotal(values.procedure)
  const units = lineUnits(values.procedure)
  const paid = Number(values.amountPaid) || 0
  const summary = scrubSummary(issues)
  const scrubTone = !scrubbedAt ? 'muted' : summary.errors ? 'err' : summary.warnings ? 'warn' : 'ok'
  const scrubLabel = !scrubbedAt ? 'Not scrubbed' : summary.errors ? `${summary.errors} error${summary.errors === 1 ? '' : 's'}` : summary.warnings ? `${summary.warnings} warning${summary.warnings === 1 ? '' : 's'}` : 'Clean'

  const toggleExtra = () => {
    const next = !showExtra
    setShowExtra(next)
    if (next) {
      setOpen(current => ({ ...current, conditions: true }))
      requestAnimationFrame(() => document.getElementById('clm-sec-conditions')?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
  }

  /* "Fix" → open the section, scroll to the exact field, paint ONLY that field red, focus it. */
  const jumpTo = (section, field = '') => {
    if (!section) return
    if (EXTRA_SECTIONS.has(section)) setShowExtra(true)
    setOpen(current => ({ ...current, [section]: true }))
    if (field && DX_KEYS.indexOf(field) >= 4) setMoreDx(true)
    const elementId = field
      ? field.startsWith('procedure.')
        ? `clm-proc-${field.split('.')[1]}-${field.split('.')[2]}`
        : `${CLAIM_FIELD_PREFIX}${field}`
      : ''
    let tries = 0
    const attempt = () => {
      const target = elementId ? document.getElementById(elementId) : null
      if (!target && tries++ < 10) return window.setTimeout(attempt, 50) // section may still be opening
      document.querySelectorAll('.clm-fix-flash').forEach(node => node.classList.remove('clm-fix-flash'))
      if (!target) { document.getElementById(`clm-sec-${section}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return }
      const box = target.closest('.sn-field, .clm-proc__cell') || target
      box.scrollIntoView({ block: 'center', behavior: 'smooth' })
      box.classList.add('clm-fix-flash')
      window.setTimeout(() => box.classList.remove('clm-fix-flash'), 4000)
      if (typeof target.focus === 'function') target.focus({ preventScroll: true })
    }
    window.setTimeout(attempt, 30)
  }

  const activity = serverActivity.activity.length ? serverActivity.activity.map(item => ({ when: item.when, what: [item.type, item.what].filter(Boolean).join(' · ') + (item.who ? ` — ${item.who}` : '') })) : [
    values.createdDate ? { when: values.createdDate, what: `Created${values.createdBy ? ` by ${values.createdBy}` : ''}` } : null,
    values.updatedDate ? { when: values.updatedDate, what: `Updated${values.updatedBy ? ` by ${values.updatedBy}` : ''}` } : null,
    values.statusDate ? { when: values.statusDate, what: `Status → ${values.claimStatus || '—'}` } : null,
    ...batches.batches.map(b => ({ when: b.uploadedDate || b.statusDate || '', what: `In batch ${b.name || b.id}${b.status ? ` · ${b.status}` : ''}` })),
    scrubbedAt ? { when: scrubbedAt, what: `Scrubbed · ${scrubLabel}` } : null
  ].filter(Boolean)

  return (
    <>
    <form
      className="sn-form clm-form clm-form--v2"
      noValidate
      onSubmit={event => { event.preventDefault(); onSubmit(false) }}
      onKeyDown={event => { if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault() }}
    >
      <div className={`clv2 clm-v2${locked ? ' locked' : ''}${showExtra ? ' showextra' : ''}`}>
        <div className="dlg__body">
          {/* ───────────────────────── main column ───────────────────────── */}
          <div className="dlg__main">
            {locked ? (
              <div className="lockbar" role="status">
                <Icon icon="Lock" size={15} />
                <span>This claim is <b>locked</b>{LOCKED_STATUSES.has(values.claimStatus) ? ` (status ${values.claimStatus})` : ''}. Unlock it to make changes.</span>
                <button type="button" className="vbtn sm" onClick={onToggleLock} disabled={busy || actionBusy}>Unlock</button>
              </div>
            ) : null}
            {values.onHold ? (
              <div className="lockbar" role="status" style={{ borderColor: '#f0dcb0', background: 'var(--warn-soft)', color: 'var(--warn)' }}>
                <Icon icon="PauseCircle" size={15} />
                <span>On <b>hold</b>{values.holdReason ? ` — ${values.holdReason}` : ''}.</span>
                <button type="button" className="vbtn sm" onClick={() => onHold?.(false, '')} disabled={busy || actionBusy}>Release hold</button>
              </div>
            ) : null}
            {banner ? <Alert tone={banner.tone}>{banner.text}</Alert> : null}
            {combinedDataError ? (
              <div className="alert" role="alert">
                <span>Condition, additional-info, and payment data could not be loaded. Retry before saving these sections.</span>
                <button type="button" className="vbtn sm" onClick={onRetryCombinedData} disabled={conditionLoading}>Retry</button>
              </div>
            ) : null}
            {loading ? (
              <div className="sn-skeleton" role="status" aria-live="polite">
                <span className="visually-hidden">Loading claim…</span>
                {[0, 1, 2].map(i => <span key={i} className="sn-skeleton__row" aria-hidden="true" />)}
              </div>
            ) : null}

            <fieldset disabled={locked} aria-disabled={locked}>
              {/* 0 · Start */}
              <Sec id="start" index={1} title="Patient Information" sub="Patient · claim type · status" errorCount={countFor('start')} open={open.start} onToggle={toggle}
                right={<span className="pill info">{values.e_claimtype || 'Professional'}</span>}>
                <div className="clm-form__patient">
                  <PatientPicker
                    patientId={values.patientId}
                    card={values.patient}
                    insuranceLoading={Boolean(lookupFor) && insurance.isLoading}
                    error={errors.patientId}
                    locked={mode === 'edit'}
                    disabled={disabled}
                    onPick={hit => {
                      onChange('patientId', hit.id)
                      onChange('patient', { name: hit.name, dob: hit.dob, insurance: '—', insuranceId: null, policyNo: '—' })
                      onChange('insuranceLookup', true)
                    }}
                    onClear={() => {
                      onChange('patientId', 0)
                      onChange('patient', null)
                      onChange('insuranceId', '')
                      onChange('insuranceName', '')
                      onChange('policyNumber', '')
                      onChange('insuranceLookup', false)
                    }}
                  />
                </div>
                <FormGrid columns={3}>
                  {F('appointmentdate')}
                  {F('claimStatus')}
                  {F('donotsend')}
                </FormGrid>
              </Sec>

              {/* 1 · Visit & Provider */}
              <Sec id="visit" index={2} title="Visit & Provider" sub="Provider · date · place of service" errorCount={countFor('visit')} open={open.visit} onToggle={toggle}>
                <FormGrid columns={2}>
                  {F('providerId')}
                  {F('dateofservice')}
                  {F('startTime')}
                  {F('endTime')}
                  {F('useDateRange')}
                  {F('endofservice')}
                  {F('renderingproviderId')}
                  {F('referringproviderId')}
                  {F('supervisingprovider')}
                  {F('locationId')}
                  {F('placeofservice')}
                </FormGrid>
              </Sec>

              {/* 2 · Insurance */}
              <Sec id="insurance" index={3} title="Insurance" sub="Primary · secondary · other coverage" errorCount={countFor('insurance')} open={open.insurance} onToggle={toggle}>
                <div className="clm-tabs" role="tablist" aria-label="Coverage">
                  {[['primary', 'Primary', Number(values.insuranceId) > 0], ['secondary', 'Secondary', Number(values.secondaryIns?.insuranceId) > 0], ['other', 'Tertiary / Other', Number(values.otherIns?.insuranceId) > 0]].map(([id, label, filled]) => (
                    <button key={id} type="button" role="tab" aria-selected={insTab === id} className={`clm-tab${insTab === id ? ' active' : ''}`} onClick={() => setInsTab(id)}>
                      {label}{filled ? <i className="clm-tab__dot" aria-label="has coverage" /> : null}
                    </button>
                  ))}
                </div>
                {insTab === 'primary' ? (
                  <FormGrid columns={2}>
                    {F('insuranceId')}
                    {F('policyNumber')}
                    {F('groupNumber')}
                    {F('relationshipToInsured')}
                    {F('insuredFirstName')}
                    {F('insuredLastName')}
                    {F('insuredDob')}
                    {F('insuredSex')}
                    {F('payerType')}
                    {F('releaseOfInformation')}
                    {F('acceptassignment')}
                  </FormGrid>
                ) : (
                  <>
                    {coverageOnFile.isLoading ? <p className="readonly-note">Looking up the patient's {activeCoverage.label.toLowerCase()} insurance…</p> : null}
                    <FormGrid columns={2}>
                      {coverageField('insuranceId')}
                      {coverageField('policyNumber')}
                      {coverageField('groupNumber')}
                      {coverageField('relationshipToInsured')}
                      {coverageField('insuredFirstName')}
                      {coverageField('insuredLastName')}
                      {coverageField('insuredDob')}
                      {coverageField('insuredSex')}
                      {coverageField('payerType')}
                    </FormGrid>
                  </>
                )}
                <div className="ffoot">
                  <span className="hint">
                    {insTab === 'primary'
                      ? (values.patient?.insurance && values.patient.insurance !== '—' ? `On file: ${values.patient.insurance}${values.patient.policyNo && values.patient.policyNo !== '—' ? ` · ${values.patient.policyNo}` : ''}` : 'No primary insurance on the patient record.')
                      : Number(coverageValue?.insuranceId) > 0
                        ? `${activeCoverage.label} coverage will be sent with the claim.`
                        : coverageOnFile.isFetched && !coverageOnFile.data ? `No ${activeCoverage.label.toLowerCase()} insurance on the patient record — optional.` : 'Optional.'}
                  </span>
                  {insTab !== 'primary' && Number(coverageValue?.insuranceId) > 0 ? (
                    <button type="button" className="vbtn sm" onClick={clearCoverage} disabled={disabled}>Remove {activeCoverage.label.toLowerCase()}</button>
                  ) : null}
                  <button type="button" className="vbtn sm" onClick={() => { setRails(r => ({ ...r, eligibility: true })); onCheckEligibility?.() }} disabled={busy || eligibilityBusy || !(Number(values.patientId) > 0)}>
                    {eligibilityBusy ? 'Checking…' : 'Check eligibility'}
                  </button>
                </div>
              </Sec>

              {/* 3 · Diagnosis */}
              <Sec id="diagnosis" index={4} title="Diagnosis" sub="ICD-10 codes A–L" errorCount={countFor('diagnosis')} open={open.diagnosis} onToggle={toggle}>
                <FormGrid columns={2}>
                  {DX_KEYS.slice(0, 4).map(F)}
                  {moreDx ? DX_KEYS.slice(4).map(F) : null}
                </FormGrid>
                <div className="ffoot">
                  <span className="hint">{moreDx ? 'Diagnoses E–L shown.' : 'Up to 12 diagnoses (A–L) per claim.'}</span>
                  <button type="button" className="vbtn sm" onClick={() => setMoreDx(v => !v)} disabled={busy}>{moreDx ? '− Fewer diagnoses' : '+ More diagnoses (E–L)'}</button>
                </div>
              </Sec>

              {/* 4 · Procedures */}
              <Sec id="procedures" index={5} title="Procedures" sub="CPT/HCPCS lines" errorCount={countFor('procedures')} open={open.procedures} onToggle={toggle}
                right={<span className="pill muted">{units} unit{units === 1 ? '' : 's'}</span>}>
                <ProcedureLines
                  lines={values.procedure || []}
                  errors={errors}
                  procedures={lookups?.procedures || []}
                  proceduresLoading={lookups?.isLoading}
                  dateOfService={values.dateofservice}
                  dateRange={Boolean(values.useDateRange)}
                  disabled={disabled}
                  onChange={lines => onChange('procedure', lines)}
                  insuranceId={Number(values.insuranceId) || values?.patient?.insuranceId || 0}
                  diagnoses={Object.fromEntries(DX_KEYS.map(k => [k, values[k]]))}
                />
                <div className="tot" aria-live="polite">
                  <span><small>Lines</small>{(values.procedure || []).filter(p => !p.inActive).length}</span>
                  <span><small>Units</small>{units}</span>
                  <span><small>Total charges</small>{formatMoney(total)}</span>
                </div>
              </Sec>

              {/* 5 · Payment */}
              <Sec id="payment" index={6} title="Payment" sub="Copay · total charges" errorCount={countFor('payment')} open={open.payment} onToggle={toggle}>
                <FormGrid columns={2}>
                  {F('copay_due')}
                  {F('totalCharges')}
                </FormGrid>
                {values.totalCharges !== '' && Math.abs(Number(values.totalCharges) - total) > 0.005 ? (
                  <p className="readonly-note">Lines add up to {formatMoney(total)} — <a href="#clm-field-totalCharges" onClick={event => { event.preventDefault(); change('totalCharges', total.toFixed(2)) }}>use that</a>.</p>
                ) : null}
              </Sec>

              {/* ── extras (revealed by "+ Additional options") ── */}
              <div className="extra">
                <Sec id="conditions" index={7} title="Condition & Dates" sub="Accident · illness · work · hospital dates" errorCount={countFor('conditions')} open={open.conditions} onToggle={toggle}>
                  <FormGrid columns={3}>
                    {F('conditionEmployment')}
                    {F('conditionAutoAccident')}
                    {F('conditionOther')}
                  </FormGrid>
                  <FormGrid columns={2}>
                    {F('autoAccidentState')}
                    {F('currentIllnessDate')}
                    {F('currentIllnessQualifier')}
                    {F('otherDate')}
                    {F('otherDateQualifier')}
                    {F('fromdate')}
                    {F('todate')}
                    {F('hospitalizedFrom')}
                    {F('throughdate')}
                    {F('initialTreatmentDate')}
                    {F('lastSeenDate')}
                    {F('disabilityFrom')}
                    {F('disabilityTo')}
                    {F('hours')}
                    {F('pregnancyIndicator')}
                    {F('delayReasonCode')}
                  </FormGrid>
                  <div className="ffoot">
                    <span className="hint">{combinedDataError ? 'Combined data unavailable' : conditionLoading ? 'Loading…' : values.conditionId || values.additionalInfoId ? `Saved (record ${values.additionalInfoId || values.conditionId}) · combined AddClaimAdditionalInfo` : 'Not saved yet · combined AddClaimAdditionalInfo'}</span>
                    <button type="button" className="vbtn sm pri" onClick={onSaveCondition} disabled={disabled || combinedDataError || conditionSaving || conditionLoading}>{conditionSaving ? 'Saving…' : 'Save Condition & Dates'}</button>
                  </div>
                </Sec>
                <Sec id="additional" index={8} title="Additional Claim Info" sub="Resubmission · authorization · notes" errorCount={countFor('additional')} open={open.additional} onToggle={toggle}>
                  <FormGrid columns={2}>
                    {F('prior_auth')}
                    {F('referringphysician')}
                    {F('casee')}
                    {F('submit_rea')}
                    {F('claim_code')}
                    {F('referringQualifier')}
                    {F('patientAccountNumber')}
                    {F('cliaNumber')}
                    {F('outsideLab')}
                    {F('outsideLabCharges')}
                    {F('referralNumber')}
                    {F('claimFrequencyCode')}
                    {F('patientSignatureOnFile')}
                    {F('insuredSignatureOnFile')}
                    {F('mammographyCertNumber')}
                    {F('serviceAuthorizationException')}
                    {F('attachmentControlNumber')}
                    {F('attachmentReportType')}
                    {F('attachmentTransmission')}
                  </FormGrid>
                  <FormGrid columns={1}>{F('e_claimnote')}{F('claimNote')}</FormGrid>
                  <div className="ffoot">
                    <span className="hint">{combinedDataError ? 'Combined data unavailable' : additionalLoading ? 'Loading…' : values.additionalInfoId ? `Saved (record ${values.additionalInfoId}) · POST AddClaimAdditionalInfo` : 'Not saved yet · POST AddClaimAdditionalInfo'}</span>
                    <button type="button" className="vbtn sm pri" onClick={onSaveAdditional} disabled={disabled || combinedDataError || additionalSaving || additionalLoading}>{additionalSaving ? 'Saving…' : 'Save Additional Info'}</button>
                  </div>
                  <FormGrid columns={2}>
                    {F('backofficenotes')}
                    {F('frontofficenotes')}
                  </FormGrid>
                  <p className="readonly-note">Back/front-office notes are saved with the main claim (Save button).</p>
                </Sec>
                <Sec id="attachments" index={9} title="Attachments" sub="Batch files this claim was sent in" errorCount={0} open={open.attachments} onToggle={toggle}
                  right={batches.batches.length ? <span className="pill muted">{batches.batches.length}</span> : null}>
                  {mode !== 'edit' ? <p className="readonly-note">Save the claim first — files appear here once it has been batched.</p>
                    : batches.isLoading ? <p className="readonly-note">Loading…</p>
                      : !batches.batches.length ? <p className="readonly-note">No files yet. Generate a batch from the register to create one.</p>
                        : (
                          <ul className="files">
                            {batches.batches.map(b => (
                              <li key={b.id}>
                                <Icon icon="FileText" size={14} />
                                <span>{b.name || `Batch ${b.id}`}<small className="d-block text-muted">{b.uploadedDate ? formatDate(b.uploadedDate) : ''}{b.status ? ` · ${b.status}` : ''}</small></span>
                                {b.url ? <button type="button" className="vbtn sm" onClick={() => onExport?.('batch', b.url)}>Download</button> : null}
                              </li>
                            ))}
                          </ul>
                        )}
                </Sec>
                <Sec id="payments" index={10} title="Payments & Adjustments" sub="Payment details are part of the combined additional-info record" errorCount={0} open={open.payments} onToggle={toggle}
                  right={payments.rows.length ? <span className="pill muted">{payments.rows.length}</span> : <span className="pill muted">none yet</span>}>
                  {(() => {
                    const supplied = payments.summary || {}
                    const totalCharges = Number(supplied.totalCharges) || Number(values.totalCharges) || total
                    const paidAmount = supplied.paid ?? paid
                    const adjustments = supplied.adjustments ?? 0
                    const sm = {
                      totalCharges,
                      allowed: supplied.allowed ?? 0,
                      paid: paidAmount,
                      adjustments,
                      patientResponsibility: supplied.patientResponsibility ?? 0,
                      balance: Number(supplied.totalCharges) ? supplied.balance : totalCharges - Number(paidAmount) - Number(adjustments)
                    }
                    return <KV pairs={[['Total charges', formatMoney(sm.totalCharges)], ['Allowed', formatMoney(sm.allowed)], ['Paid', formatMoney(sm.paid)], ['Adjustments', formatMoney(sm.adjustments)], ['Patient responsibility', formatMoney(sm.patientResponsibility)], ['Balance', formatMoney(sm.balance)]]} />
                  })()}
                  {paymentsLoading ? <p className="readonly-note">Loading payments…</p> : payments.rows.length ? (
                    <table className="mt-2" style={{ width: '100%' }}>
                      <thead><tr><th>Date</th><th>Payer</th><th>Line</th><th>Method / Ref</th><th className="r">Paid</th><th className="r">Adj.</th><th className="r">Pt. resp.</th><th>Codes</th></tr></thead>
                      <tbody>
                        {payments.rows.map(p => {
                          const line = (values.procedure || []).findIndex(l => Number(l.id) === p.claimProcedureId)
                          return (
                            <tr key={p.id}>
                              <td>{p.paymentDate ? formatDate(p.paymentDate) : '—'}</td>
                              <td>{p.payerName || p.payerType || '—'}<small className="d-block text-muted">{p.payerType}</small></td>
                              <td>{p.claimProcedureId ? (line >= 0 ? `Line ${line + 1} · ${values.procedure[line].code}` : `#${p.claimProcedureId}`) : 'Claim'}</td>
                              <td>{[p.paymentMethod, p.checkNumber].filter(Boolean).join(' · ') || '—'}</td>
                              <td className="r num">{formatMoney(p.amountPaid)}</td>
                              <td className="r num">{formatMoney(p.adjustmentAmount)}</td>
                              <td className="r num">{formatMoney(p.deductible + p.coinsurance + p.copay)}</td>
                              <td>{[p.adjustmentGroup && p.adjustmentReasonCode ? `${p.adjustmentGroup}-${p.adjustmentReasonCode}` : p.adjustmentReasonCode, p.remarkCode].filter(Boolean).join(' · ') || '—'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  ) : <p className="readonly-note">No payments posted on this claim yet.</p>}

                  {payOpen ? (
                    <div className="mt-3" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12, background: 'var(--surf)' }}>
                      <b className="d-block mb-2">Post a payment</b>
                      <FormGrid columns={3}>
                        <Field idPrefix="clm-pay-" field={{ name: 'claimProcedureId', label: 'Procedure line', type: 'select', isClearable: true, isSearchable: false, placeholder: 'Claim level (0)', options: (values.procedure || []).filter(l => !l.inActive && Number(l.id) > 0).map((l, i) => ({ value: String(l.id), label: `${l.code || 'Line'} · ${formatMoney(l.charges)}` })) }} value={payForm.claimProcedureId} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'payerType', label: 'Payer', type: 'select', options: PAYER_TYPE_PAYMENT_OPTIONS, isClearable: false, isSearchable: false }} value={payForm.payerType} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'paymentDate', label: 'Payment Date', type: 'date', required: true, maxDate: 'today' }} value={payForm.paymentDate} error={payErrors.paymentDate} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'paymentMethod', label: 'Method', type: 'select', options: PAYMENT_METHOD_OPTIONS, isClearable: false, isSearchable: false }} value={payForm.paymentMethod} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'checkNumber', label: 'Check / EFT trace #', type: 'text', maxLength: 30 }} value={payForm.checkNumber} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'amountPaid', label: 'Amount Paid', type: 'number', min: 0, step: '0.01', required: true }} value={payForm.amountPaid} error={payErrors.amountPaid} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'allowedAmount', label: 'Allowed', type: 'number', min: 0, step: '0.01' }} value={payForm.allowedAmount} error={payErrors.allowedAmount} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'deductible', label: 'Deductible (PR-1)', type: 'number', min: 0, step: '0.01' }} value={payForm.deductible} error={payErrors.deductible} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'coinsurance', label: 'Coinsurance (PR-2)', type: 'number', min: 0, step: '0.01' }} value={payForm.coinsurance} error={payErrors.coinsurance} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'copay', label: 'Copay (PR-3)', type: 'number', min: 0, step: '0.01' }} value={payForm.copay} error={payErrors.copay} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'adjustmentAmount', label: 'Adjustment', type: 'number', min: 0, step: '0.01' }} value={payForm.adjustmentAmount} error={payErrors.adjustmentAmount} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'adjustmentGroup', label: 'Adj. Group', type: 'select', options: ADJUSTMENT_GROUP_OPTIONS, isClearable: true, isSearchable: false }} value={payForm.adjustmentGroup} error={payErrors.adjustmentGroup} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'adjustmentReasonCode', label: 'CARC', type: 'text', maxLength: 5 }} value={payForm.adjustmentReasonCode} onChange={setPay} />
                        <Field idPrefix="clm-pay-" field={{ name: 'remarkCode', label: 'RARC', type: 'text', maxLength: 5 }} value={payForm.remarkCode} onChange={setPay} />
                      </FormGrid>
                      <FormGrid columns={1}><Field idPrefix="clm-pay-" field={{ name: 'note', label: 'Note', type: 'textarea', maxLength: 500, rows: 2 }} value={payForm.note} onChange={setPay} /></FormGrid>
                      <div className="ffoot">
                        <span className="hint">Saved through AddClaimAdditionalInfo · claimId {values.id} · claimProcedureId {Number(payForm.claimProcedureId) || 0}.</span>
                        <button type="button" className="vbtn sm" onClick={() => { setPayOpen(false); setPayErrors({}) }} disabled={paymentSaving}>Cancel</button>
                        <button type="button" className="vbtn sm pri" onClick={submitPayment} disabled={paymentSaving || combinedDataError}>{paymentSaving ? 'Saving…' : 'Save payment'}</button>
                      </div>
                    </div>
                  ) : (
                    <div className="ffoot">
                      <span className="hint">ERA postings land here automatically; use this for manual postings.</span>
                      <button type="button" className="vbtn sm" onClick={() => setPayOpen(true)} disabled={disabled || combinedDataError}>+ Add payment</button>
                    </div>
                  )}
                </Sec>
              </div>
            </fieldset>

            {!showExtra ? <p className="readonly-note">{claimSaved ? <>More sections (7 Condition &amp; Dates · 8 Additional Claim Info · 9 Attachments · 10 Payments) — use <b>＋ Additional options</b> in the footer.</> : <>Save the claim first to add Condition &amp; Dates, Additional Claim Info, Attachments and Payments.</>}</p> : null}
          </div>

          {/* ───────────────────────── right rail ───────────────────────── */}
          <aside className="dlg__side" aria-label="Claim checks">
            <Rail id="issues" title="Issues" open={rails.issues} onToggle={toggleRail}
              pill={<span className={`scrub ${scrubTone}`}><i>{scrubTone === 'ok' ? '✓' : scrubTone === 'muted' ? '·' : '!'}</i>{scrubLabel}</span>}>
              {!scrubbedAt && !errorCount ? <p className="readonly-note">Run the scrubber to check required fields, consistency and payer rules before you submit.</p> : null}
              {errorKeys.slice(0, 8).map(key => (
                <div className="iss" key={key}>
                  <span className="d" style={{ background: 'var(--dng)' }} />
                  <span><b>{errors[key]}</b><small>{key.startsWith('procedure') ? `Line ${Number(key.split('.')[1]) + 1}` : byName[key]?.label || key}</small></span>
                  <a onClick={() => jumpTo(key.startsWith('procedure') ? 'procedures' : FIELD_SECTION[key], key)}>Fix</a>
                </div>
              ))}
              {issues.filter(issue => !(issue.field && errors[issue.field])).map((issue, index) => (
                <div className="iss" key={`${issue.text}-${index}`}>
                  <span className="d" style={{ background: issue.level === 'error' ? 'var(--dng)' : 'var(--warn)' }} />
                  <span><b>{issue.text}</b>{issue.hint || issue.source ? <small>{[issue.hint, issue.source === 'payer' ? 'Payer rule' : ''].filter(Boolean).join(' · ')}</small> : null}</span>
                  {issue.section ? <a onClick={() => jumpTo(issue.section, issue.field)}>Fix</a> : null}
                </div>
              ))}
              <button type="button" className="vbtn sm" onClick={onScrub} disabled={busy || scrubBusy}>
                {scrubBusy ? 'Scrubbing…' : scrubbedAt ? 'Re-run scrubber' : 'Run scrubber'}
              </button>
            </Rail>

            <Rail id="eligibility" title="Eligibility" open={rails.eligibility} onToggle={toggleRail}
              pill={eligibility.history.length ? <span className="pill muted">{eligibility.history.length}</span> : null}>
              {!(Number(values.patientId) > 0) ? <p className="readonly-note">Pick a patient to see eligibility history.</p>
                : eligibility.isLoading ? <p className="readonly-note">Loading…</p>
                  : eligibility.error ? <p className="readonly-note">Eligibility history could not be loaded.</p>
                    : !eligibility.history.length ? <p className="readonly-note">No eligibility checks on file for this patient.</p>
                      : eligibility.history.slice(0, 6).map(item => (
                        <EligibilityItem key={item.id || item.checkedOn} item={item} open={eligOpenId === item.id} onToggle={() => setEligOpenId(current => (current === item.id ? 0 : item.id))} />
                      ))}
              <button type="button" className="vbtn sm" onClick={onCheckEligibility} disabled={busy || eligibilityBusy || !(Number(values.patientId) > 0)}>
                {eligibilityBusy ? 'Sending 270…' : 'Check now'}
              </button>
            </Rail>

            <button
              type="button"
              className="clm-history-trigger"
              aria-haspopup="dialog"
              onClick={() => setLogsOpen(true)}
            >
              <Icon icon="FileText" size={16} />
              <span>Logs</span>
              <span className="clm-history-trigger__arrow" aria-hidden="true">↗</span>
            </button>

           
          </aside>
        </div>

        {/* ───────────────────────── footer ───────────────────────── */}
        <div className="dlg__foot">
          <div className="left">
            <label className="d-inline-flex align-items-center gap-2 mb-0" title="Locked claims cannot be edited">
              <input type="checkbox" checked={Boolean(locked)} onChange={onToggleLock} disabled={busy || actionBusy} />
              <span>Lock</span>
            </label>
            <button type="button" className="vbtn sm" onClick={toggleExtra} aria-expanded={showExtra} aria-controls="clm-sec-conditions" disabled={!claimSaved} title={claimSaved ? 'Condition & dates · additional claim info · attachments · payments' : 'Save the claim first — additional information is stored against the claim ID'}>
              {showExtra ? '－ Hide additional options' : '＋ Additional options'}
            </button>
            <button type="button" className="vbtn sm" onClick={onPrint} disabled={busy}><Icon icon="Printer" size={14} />Print</button>
            <button type="button" className="vbtn sm" onClick={() => setMenuOpen(v => !v)} aria-haspopup="menu" aria-expanded={menuOpen}>Actions ▾</button>
            {values.assignedToUserId ? <span className="pill info" title="Assigned to">{assignees.find(a => a.value === String(values.assignedToUserId))?.label || `User ${values.assignedToUserId}`}</span> : null}
            {dirty ? <span className="pill warn">Unsaved changes</span> : null}
          </div>
          <div className={`menu${menuOpen ? ' show' : ''}`} role="menu" onMouseLeave={() => setMenuOpen(false)}>
            <div role="menuitem" onClick={() => { setMenuOpen(false); onScrub?.() }}>Run scrubber (client + payer rules)</div>
            <div role="menuitem" onClick={() => { setMenuOpen(false); onReset?.() }}>{mode === 'edit' ? 'Revert to saved' : 'Clear form'}</div>
            <div role="menuitem" onClick={() => { setMenuOpen(false); onExport?.('csv') }}>Export this claim (CSV)</div>
            <div role="menuitem" onClick={() => { setMenuOpen(false); onHcfaPdf?.() }}>Download CMS-1500 / HCFA (editable PDF)</div>
            {mode === 'edit' ? (
              <>
                <hr />
                <div role="menuitem" onClick={() => { setMenuOpen(false); setPanelUser(values.assignedToUserId ? String(values.assignedToUserId) : ''); setPanel('assign') }}>Assign to…</div>
                <div role="menuitem" onClick={() => { setMenuOpen(false); if (values.onHold) onHold?.(false, ''); else { setPanelText(''); setPanel('hold') } }}>{values.onHold ? 'Release hold' : 'Put on hold…'}</div>
                <div role="menuitem" onClick={() => { setMenuOpen(false); setPanelText(''); setPanel('note') }}>Add note…</div>
                <div role="menuitem" onClick={() => { setMenuOpen(false); onClone?.() }}>Clone claim</div>
                <hr />
                <div role="menuitem" className="dz" onClick={() => { setMenuOpen(false); onVoid?.() }}>Void claim…</div>
                <div role="menuitem" className="dz" onClick={() => { setMenuOpen(false); onDelete?.() }}>Delete claim…</div>
              </>
            ) : null}
          </div>
          {panel ? (
            <div className="menu show" role="dialog" aria-label={panel === 'assign' ? 'Assign claim' : panel === 'hold' ? 'Put on hold' : 'Add note'} style={{ minWidth: 320, padding: 12 }}>
              <b className="d-block mb-2">{panel === 'assign' ? 'Assign to' : panel === 'hold' ? 'Hold reason' : 'Note'}</b>
              {panel === 'assign' ? (
                <Select id="clm-assign-user" name="assignedToUserId" options={assignees} value={panelUser} loading={assigneesLoading} isClearable={false} placeholder="Select a user…" onChange={value => setPanelUser(value || '')} />
              ) : (
                <textarea className="ctl" rows={3} value={panelText} maxLength={500} onChange={event => setPanelText(event.target.value)} placeholder={panel === 'hold' ? 'Why is this claim on hold?' : 'Type the note…'} style={{ width: '100%' }} />
              )}
              <div className="d-flex justify-content-end gap-2 mt-2">
                <button type="button" className="vbtn sm" onClick={() => setPanel(null)}>Cancel</button>
                <button
                  type="button"
                  className="vbtn sm pri"
                  disabled={actionBusy || (panel === 'assign' ? !panelUser : !panelText.trim())}
                  onClick={async () => {
                    if (panel === 'assign') await onAssign?.(Number(panelUser))
                    else if (panel === 'hold') await onHold?.(true, panelText.trim())
                    else await onAddNote?.(panelText.trim())
                    setPanel(null)
                  }}
                >
                  {actionBusy ? 'Working…' : panel === 'assign' ? 'Assign' : panel === 'hold' ? 'Put on hold' : 'Add note'}
                </button>
              </div>
            </div>
          ) : null}
          <button type="button" className="vbtn" onClick={onCancel} disabled={saving || submitting}>Cancel</button>
          <button type="submit" className="vbtn" disabled={disabled || submitting}>{saving || submitting ? 'Saving…' : 'Save'}</button>
          <button type="button" className="vbtn pri" onClick={() => onSubmit(true)} disabled={disabled || submitting || !canSubmit} title={canSubmit ? 'Save and queue for submission' : 'Fix the scrub errors first'}>
            {saving ? 'Saving…' : submitting ? 'Submitting…' : 'Save & submit'}
          </button>
        </div>
      </div>
    </form>
    {logsOpen ? (
      <ClaimLogs
        key={claimSaved ? values.id : 'unsaved'}
        claimId={claimSaved ? values.id : 0}
        onClose={() => setLogsOpen(false)}
      />
    ) : null}
    </>
  )
}
