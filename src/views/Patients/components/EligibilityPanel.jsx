/* EligibilityPanel.jsx — the Eligibility accordion.
 *
 *   read   GetEligibilitybyId            { pId }                  → the patient's list
 *   read   getEligibilityAndBenefitsById { patientEligibilityId }  → one record + benefits
 *   write  Eligibility/sendRequest       RequestEligDto            → the payer check
 *
 * The request is a short form: payer, provider, policy number, date of birth, date
 * of service and the procedure code. The payer list is the same catalog the
 * insurance form uses; the provider list is read for the patient's practice.
 * Everything else in RequestEligDto is derived from those records.
 *
 * `Check eligibility` sits inside the accordion, on an action row above the
 * request card — the same place Authorizations puts `Add authorization`. The
 * header carries the status pill only.
 */

import { useEffect, useMemo, useState } from 'react'

import { AccordionSection, Field, Icon } from '../../../components/sn'
import { SearchSelect, SearchSelectStyles } from './SearchSelect'
import { formatDate, toInt, toRawText } from '../patientsHelpers'
import {
  pickLatestEligibility,
  buildEligibilityRequest,
  eligibilityRequestProblems,
  finalizeEligibilityPayload
} from '../eligibilityConstants'
import {
  usePatientEligibilityList,
  useEligibilityBenefits,
  useSendEligibilityRequest,
  usePatientInsurancePlans,
  useProviders
} from '../patientsHooks'
import { currentPracticeId } from '../currentPractice'

/* Dropdowns inside the dialog paint their list in a portal on document.body.
   The dialog card clips its overflow and its body scrolls, so an inline
   react-select menu never receives the click. (Same helper as the patient form
   and the insurance tab.) */
const DIALOG_SELECT = Object.freeze({
  isMenuPortalTarget: typeof document === 'undefined' ? null : document.body,
  menuPosition: 'fixed'
})

const dialogSelect = field =>
  field?.type === 'select' || field?.type === 'react-select' ? { ...field, ...DIALOG_SELECT } : field

const DIGITS_ONLY = /^\d*$/

const text = value => (value === null || value === undefined || value === '' ? '—' : String(value))

const RECORD_FIELDS = [
  ['Subscriber', r => text([r.sub_firstName, r.sub_lastName].filter(Boolean).join(' '))],
  ['Date of birth', r => formatDate(r.sub_dateOfBirth) || text(r.sub_dateOfBirth)],
  ['Payer', r => text(r.payer_name)],
  ['Payer ID', r => text(r.payerId || r.payer_payorIdentification)],
  ['Plan', r => text(r.plan_planDetails)],
  ['Plan status', r => text(r.plan_status)],
  ['Member ID', r => text(r.ins_number)],
  ['Network', r => (r.ppo === true ? 'PPO' : r.hmo === true ? 'HMO' : '—')],
  ['Checked', r => formatDate(r.elig_result_date) || formatDate(r.createdDate) || text(r.elig_result_date)],
  ['Reference', r => text(r.controlNumber)]
]

const BENEFIT_COLUMNS = [
  ['Benefit', b => text(b.benefitName || b.benefit)],
  ['Coverage', b => text(b.planCoverage || b.benefit)],
  ['Level', b => text(b.coverageLevel || b.coverageLevelCode)],
  ['Insurance type', b => text(b.insuranceType || b.insurance_type_code)],
  ['From', b => formatDate(b.benefitStartDate) || text(b.benefitStartDate)],
  ['To', b => formatDate(b.benefitEndDate) || text(b.benefitEndDate)]
]

const isoToday = () => {
  const now = new Date()
  const pad = value => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function providerOption(provider) {
  return { value: String(provider.id), label: provider.name }
}

export default function EligibilityPanel({
  index = 1,
  open = false,
  onToggle,
  patient = {},
  insurance = {},
  payer = {},
  provider = {},
  practice = {},
  patientInsuranceId = 0,
  patientPracticeId = 0,
  patientProviderId = 0,
  procedureCode = '',
  userId = '',
  notify,
  /* add_eligibility — false hides the "Check eligibility" button. */
  canCheck = true
}) {
  const hasPatient = Number(patient?.id) > 0

  /* ── the form ───────────────────────────────────────────────────────────── */
  const [form, setForm] = useState({
    payerValue: '',
    providerValue: '',
    policyNumber: '',
    dateOfBirth: '',
    dateOfService: isoToday(),
    procedureCode: ''
  })
  const [touched, setTouched] = useState({})
  /* Set once the user picks a payer, so the prefill below stops overwriting that
     choice when the underlying records refresh. The provider is not a choice —
     it comes from the patient record. */
  const [chosenPayer, setChosenPayer] = useState(false)

  const setField = (name, value) => setForm(previous => ({ ...previous, [name]: value }))
  const setPicked = (name, value) => {
    setField(name, value)
    if (name === 'payerValue') setChosenPayer(true)
  }

  /* Payer list — exactly the catalog the insurance form reads. */
  const catalog = usePatientInsurancePlans(open || hasPatient)
  /* The SAME plans the insurance form's Payer field lists — one hook, one endpoint
     (`usePatientInsurancePlans` → getInsurancePlans), one normaliser, one set of
     option values. The two dropdowns differ only in how a row is written. */
  const payerCatalog = useMemo(
    () => catalog.plans
      .filter(plan => plan.value)
      .map(plan => ({
        value: String(plan.value),
        label: plan.label,
        payer: plan.payer,
        payerId: plan.payerId,
        planName: plan.planName
      })),
    [catalog.plans]
  )
  /* What the Eligibility field shows: the payer's id next to its name, so the two
     numbers the request sends are both readable in one place. */
  /* Round 51 — Payer bhi wohi search-control hai (patient/insurance jaisa): list ke
     andar naam ke sath Payer ID aur plan, mode pill (All / Name / Payer ID) aur
     "List" option. Field ke andar sirf naam rehta hai (round 44 ka rule). */
  const payerOptions = useMemo(
    () => payerCatalog.map(plan => ({
      value: plan.value,
      label: plan.label,
      payerId: String(plan.payerId || ''),
      payer: plan.payer || '',
      planName: plan.planName || '',
      hint: [plan.payerId ? `Payer ID ${plan.payerId}` : '', plan.planName || ''].filter(Boolean)
    })),
    [payerCatalog]
  )
  const [payerMode, setPayerMode] = useState('all')
  /* Provider list — read for the practice the user is signed into, which is the
     practice claim in the access token (falling back to the profile's
     `defaultPracticeId`, then to the record on screen). */
  const practiceId = useMemo(
    () => currentPracticeId(toInt(patientPracticeId) || toInt(practice?.practiceId) || 0),
    [patientPracticeId, practice?.practiceId]
  )
  const providerList = useProviders(practiceId, Boolean(open && practiceId > 0))
  const providers = Array.isArray(providerList.providers) ? providerList.providers : []
  const providerOptions = useMemo(() => providers.map(providerOption), [providers])

  /* The patient record names its provider. That id picks the row, and the row's
     name is what the dropdown shows — read-only, because it is the patient's
     provider, not a choice made on this screen. */
  const assignedProvider = useMemo(() => {
    const id = toInt(patientProviderId) || toInt(patient?.providerId)
    if (!id) return null
    return providers.find(item => toInt(item.id) === id) || { id, name: `Provider #${id}` }
  }, [patientProviderId, patient?.providerId, providers])

  /* The provider the request names — read-only, straight from the record. */
  const selectedProvider = assignedProvider

  /* Prefill from the record on screen. Only fills what the user has not touched. */
  const derived = useMemo(
    () => buildEligibilityRequest({
      patient,
      insurance,
      payer,
      provider,
      practice,
      procedureCode,
      userId
    }),
    [patient, insurance, payer, provider, practice, procedureCode, userId]
  )

  const effective = {
    payerValue: chosenPayer ? form.payerValue : (form.payerValue || prefillPayer()),
    providerValue: assignedProvider ? String(assignedProvider.id) : '',
    policyNumber: form.policyNumber || toRawText(derived.ins_number),
    dateOfBirth: form.dateOfBirth || toRawText(derived.pat_dob),
    dateOfService: form.dateOfService,
    procedureCode: form.procedureCode || toRawText(derived.proc_code)
  }

  /* The payer shown in the field, and its own id — the value sent as `payerID`.
     Read from `effective` so the prefill and a manual choice behave the same. */
  const selectedPayer = useMemo(() => {
    const value = String(effective.payerValue || '')
    if (!value) return null
    return payerCatalog.find(plan => String(plan.value) === value) || null
  }, [payerCatalog, effective.payerValue])
  const payerId = toRawText(selectedPayer?.payerId)

  function prefillPayer() {
    const source = toRawText(insurance?.source)
    if (!source) return ''
    const match = payerCatalog.find(plan => plan.payer === source || plan.label === source)
    return match ? String(match.value) : ''
  }

  const problems = {
    payerValue: !effective.payerValue ? 'Payer is required.' : '',
    providerValue: !effective.providerValue ? 'Provider is required.' : '',
    policyNumber: !toRawText(effective.policyNumber)
      ? 'Policy number is required.'
      : /^\d+$/.test(toRawText(effective.policyNumber)) ? '' : 'Policy number must contain digits only.',
    dateOfBirth: !toRawText(effective.dateOfBirth) ? 'Date of birth is required.' : '',
    dateOfService: !toRawText(effective.dateOfService) ? 'Date of service is required.' : ''
  }
  const errorFor = name => (touched[name] ? problems[name] : '')
  const invalid = Object.values(problems).some(Boolean)
  const touchAll = () => setTouched({ payerValue: true, providerValue: true, policyNumber: true, dateOfBirth: true, dateOfService: true })

  /* ── reads ──────────────────────────────────────────────────────────────── */
  const list = usePatientEligibilityList(patient?.id, hasPatient)
  const record = useMemo(() => pickLatestEligibility(list.records), [list.records])
  const eligibilityId = Number(record?.id) || 0
  const benefits = useEligibilityBenefits(eligibilityId)
  const rows = benefits.record?.patientBenefits ?? benefits.benefits

  useEffect(() => {
    if (open && !hasPatient) notify?.('warn', 'Save the patient before checking eligibility.')
  }, [open, hasPatient, notify])
  useEffect(() => {
    if (providerList.error) notify?.('warn', 'The provider list could not be loaded. You can still continue without changing the provider.')
  }, [providerList.error, notify])
  useEffect(() => {
    if (hasPatient && list.error) notify?.('error', 'Eligibility details could not be loaded. Please try again later.')
  }, [hasPatient, list.error, notify])
  useEffect(() => {
    if (benefits.error) notify?.('warn', 'Benefit details could not be loaded.')
  }, [benefits.error, notify])

  const send = useSendEligibilityRequest(patient?.id)
  const sending = send.isPending

  const runCheck = async () => {
    touchAll()
    if (!hasPatient) {
      notify?.('warn', 'Save the patient before checking eligibility.')
      return
    }
    /* The check needs the fields, not a saved insurance record. It is sent with
       the patient id and whatever the user filled in here, so a patient whose
       insurance is not saved yet can still be checked. */
    if (invalid) return

    const payload = finalizeEligibilityPayload({
      ...derived,
      payerID: payerId || toRawText(derived.payerID),
      proc_code: toRawText(effective.procedureCode) || derived.proc_code,
      fdos: toRawText(effective.dateOfService) || derived.fdos,
      ins_number: toRawText(effective.policyNumber) || derived.ins_number,
      pat_dob: toRawText(effective.dateOfBirth) || derived.pat_dob,
      /* the provider the user picked replaces the derived one */
      prov_npi: toRawText(selectedProvider?.npi) || derived.prov_npi,
      prov_name_f: toRawText(selectedProvider?.firstName) || derived.prov_name_f,
      prov_name_l: toRawText(selectedProvider?.lastName) || derived.prov_name_l,
      prov_taxonomy: toRawText(selectedProvider?.taxonomy) || derived.prov_taxonomy,
      prov_taxid: toRawText(selectedProvider?.taxId) || derived.prov_taxid,
      prov_taxid_type: toRawText(selectedProvider?.taxIdType) || derived.prov_taxid_type,
      prov_addr_1: toRawText(selectedProvider?.address) || derived.prov_addr_1,
      prov_city: toRawText(selectedProvider?.city) || derived.prov_city,
      prov_state: toRawText(selectedProvider?.state) || derived.prov_state,
      prov_zip: toRawText(selectedProvider?.zipCode) || derived.prov_zip,
      provider: {
        ...derived.provider,
        npi: toRawText(selectedProvider?.npi) || derived.provider?.npi
      }
    })

    /* Missing fields par pehle chup-chaap return ho jata tha — user ko pata hi nahi
       chalta ke kya chhoot raha hai. Ab naam ke sath saaf message. */
    const missing = eligibilityRequestProblems(payload)
    if (missing.length) {
      notify?.('warn', `Fill in these fields first: ${missing.join(', ')}.`)
      return
    }
    /* Payer ID ke baghair check bekaar jata hai. */
    if (!toRawText(payload.payerID)) {
      notify?.('warn', 'Pick a payer from the saved insurance / payer list before checking eligibility.')
      return
    }
    try {
      const result = await send.mutateAsync(payload)
      const failed = result?.error || (typeof result === 'string' && result)
      if (failed) {
        const detail = typeof failed === 'string' ? failed : ''
        notify?.('error', detail
          ? `The payer rejected the check: ${detail}`
          : 'The eligibility check could not be sent. Please review the information and try again.')
        return
      }
      const reference = result?.controlNumber || result?.referenceNumber || ''
      notify?.('success', reference
        ? `Eligibility check sent. Reference ${reference}.`
        : 'Eligibility check sent.')
      /* Server record likhta hai to list/benefits dobara padh lo. */
      if (typeof list?.refetch === 'function') list.refetch()
      if (typeof benefits?.refetch === 'function') benefits.refetch()
    } catch (error) {
      if (error?.name === 'AbortError') return
      notify?.('error', 'The eligibility check could not be sent. Please try again.')
    }
  }

  const subtitle = !hasPatient
    ? 'Save the patient first.'
    : list.error
      ? ''
      : record
        ? `Last checked ${formatDate(record.elig_result_date) || formatDate(record.createdDate) || 'recently'}${record.createdBy ? ` by ${record.createdBy}` : ''}.`
        : 'No eligibility record was returned for this patient.'

  return (
    <AccordionSection
      id="eligibility"
      idPrefix="pat-section"
      index={index}
      title="Eligibility"
      subtitle={subtitle}
      count={Array.isArray(rows) ? rows.length : 0}
      open={open}
      onToggle={onToggle}
    >
      <div className="pat-el">
        <SearchSelectStyles />
        {hasPatient ? (
          <div className="pat-el__request">
            <div className="pat-el__request-head">
              <p className="pat-el__group-title mb-0">Request</p>
            </div>
            <div className="pat-el__request-grid">
              <div className="sn-field">
                <label className="sn-field__label" htmlFor="pat-field-el-payer">
                  Payer <span aria-hidden="true" className="sn-field__required">*</span>
                </label>
                <SearchSelect
                  id="pat-field-el-payer"
                  value={selectedPayer ? String(selectedPayer.payer || selectedPayer.label || '') : ''}
                  options={payerOptions}
                  modes={{ all: 'All', name: 'Name', payerId: 'Payer ID' }}
                  mode={payerMode}
                  onModeChange={setPayerMode}
                  disabled={sending}
                  loading={catalog.isLoading || catalog.isFetching}
                  placeholder="Select a payer"
                  emptyText="No payer matches"
                  onSelect={value => {
                    setPicked('payerValue', value || '')
                    setTouched(previous => ({ ...previous, payerValue: true }))
                  }}
                />
                {errorFor('payerValue') ? <div className="small text-danger mt-1">{errorFor('payerValue')}</div> : null}
              </div>
              <Field
                idPrefix="pat-field-"
                field={dialogSelect({
                  name: 'el_provider',
                  label: 'Provider',
                  type: 'select',
                  options: providerOptions,
                  loading: providerList.isLoading,
                  placeholder: providerList.isLoading ? 'Loading…' : 'No provider on this patient',
                  required: true
                })}
                value={effective.providerValue}
                error={errorFor('providerValue')}
                /* Read-only: the provider is the patient's own, taken from
                   `providerId` on the patient record. */
                disabled
                className="pat-el__provider-field"
              />
              <Field
                idPrefix="pat-field-"
                field={{ name: 'el_procedure', label: 'Procedure Code', type: 'text', maxLength: 20, placeholder: 'Please enter code' }}
                value={effective.procedureCode}
                onChange={(_, value) => setField('procedureCode', toRawText(value))}
                disabled={sending}
              />
              <Field
                idPrefix="pat-field-"
                field={{
                  name: 'el_policy',
                  label: 'Policy #',
                  type: 'text',
                  maxLength: 60,
                  required: true,
                  placeholder: 'Please enter policy #',
                  /* digits only, refused as you type — the same rule as the insurance tab */
                  inputMode: 'numeric',
                  shape: DIGITS_ONLY,
                  blockedHint: 'Digits only.'
                }}
                value={effective.policyNumber}
                error={errorFor('policyNumber')}
                onChange={(_, value) => setField('policyNumber', toRawText(value).replace(/\D/g, ''))}
                onBlur={() => setTouched(previous => ({ ...previous, policyNumber: true }))}
                disabled={sending}
              />
              <Field
                idPrefix="pat-field-"
                field={{ name: 'el_dob', label: 'DOB', type: 'date', required: true }}
                value={effective.dateOfBirth}
                error={errorFor('dateOfBirth')}
                onChange={(_, value) => setField('dateOfBirth', value)}
                onBlur={() => setTouched(previous => ({ ...previous, dateOfBirth: true }))}
                disabled={sending}
              />
              <Field
                idPrefix="pat-field-"
                field={{ name: 'el_dos', label: 'DOS', type: 'date', required: true }}
                value={effective.dateOfService}
                error={errorFor('dateOfService')}
                onChange={(_, value) => setField('dateOfService', value)}
                onBlur={() => setTouched(previous => ({ ...previous, dateOfService: true }))}
                disabled={sending}
              />
            </div>

            <div className="pat-el__request-meta">
              {canCheck ? (
              <button
                type="button"
                className="btn btn-outline-light d-flex align-items-center gap-2 pat-el__check"
                onClick={() => void runCheck()}
                disabled={sending}
                title="Send this patient's details to the payer"
              >
                <Icon icon={sending ? 'refresh' : 'shield'} size={15} />
                {sending ? 'Checking…' : 'Check eligibility'}
              </button>
              ) : null}
            </div>

          </div>
        ) : null}

        {hasPatient && list.isLoading ? (
          <p className="pat-el__stamp" role="status">Loading eligibility…</p>
        ) : null}


        {record ? (
          <>
            <div className="pat-el__grid">
              {RECORD_FIELDS.map(([label, read]) => (
                <div className="pat-el__pair" key={label}>
                  <p className="pat-el__label">{label}</p>
                  <p className="pat-el__value">{read(record)}</p>
                </div>
              ))}
            </div>

            <div className="pat-el__benefits">
              <p className="pat-el__label pat-el__label--section">
                Benefits {benefits.isLoading ? '· loading…' : `· ${Array.isArray(rows) ? rows.length : 0}`}
              </p>
              {!benefits.isLoading && !benefits.error && (!Array.isArray(rows) || rows.length === 0) ? (
                <p className="pat-el__stamp">No benefit records for this eligibility.</p>
              ) : null}
              {Array.isArray(rows) && rows.length ? (
                <div className="pat-el__table-wrap">
                  <table className="pat-el__table">
                    <thead>
                      <tr>
                        {BENEFIT_COLUMNS.map(([label]) => <th key={label} scope="col">{label}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((benefit, at) => (
                        <tr key={benefit?.id ?? at}>
                          {BENEFIT_COLUMNS.map(([label, read]) => (
                            <td key={label}>{read(benefit || {})}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>

            <div className="pat-el__foot">
              <p className="pat-el__stamp mb-0">Read-only · produced by the payer service</p>
              <button
                type="button"
                className="btn btn-outline-light d-flex align-items-center gap-2"
                onClick={() => { list.refetch() }}
                disabled={list.isFetching || benefits.isLoading}
              >
                Refresh
              </button>
            </div>
          </>
        ) : null}
      </div>
    </AccordionSection>
  )
}
