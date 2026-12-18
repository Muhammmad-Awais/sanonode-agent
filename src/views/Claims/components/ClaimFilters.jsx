import { useEffect, useState } from 'react'
import { Field, FiltersBar } from '../../../components/sn'
import { usePatientHits } from '../../../query/hooks/useClaims'
import { formatDate } from '../claimsHelpers'
import { AGING_OPTIONS, PLACE_OF_SERVICE_OPTIONS, SCRUB_STATUS_OPTIONS, STATUS_OPTIONS } from '../constants'

/**
 * Claim filters — patient name, payer, date-of-service range, status, claim
 * number, Provider, Aging and Scrub status — all sent to SearchClaims.
 */
export default function ClaimFilters({
  draft,
  onChange,
  onSubmit,
  onClear,
  payers = [],
  payersLoading = false,
  providers = [],
  providersLoading = false,
  assignees = [],
  assigneesLoading = false,
  total,
  loading,
  hasFilters,
  hasSearched
}) {
  /* Patient — type to search `GET /Patient/GetPatientList` (debounced 350 ms,
     2+ letters). Picking a hit sends patientId + name; a free-typed value
     ("Use “smi”") is sent as the name only. */
  const [patientTerm, setPatientTerm] = useState('')
  const [patientQuery, setPatientQuery] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setPatientQuery(patientTerm.trim()), 350); return () => window.clearTimeout(t) }, [patientTerm])
  const patientHits = usePatientHits(patientQuery)
  const patientOptions = (() => {
    const list = patientHits.hits.map(hit => ({ value: `id:${hit.id}`, label: [hit.name, hit.dob ? formatDate(hit.dob) : '', hit.mrn ? `MRN ${hit.mrn}` : ''].filter(Boolean).join(' · '), hit }))
    const current = draft.patientId ? `id:${draft.patientId}` : draft.patientName ? `name:${draft.patientName}` : ''
    if (current && !list.some(option => option.value === current)) list.unshift({ value: current, label: draft.patientName })
    return list
  })()
  const patientValue = draft.patientId ? `id:${draft.patientId}` : draft.patientName ? `name:${draft.patientName}` : ''

  const set = (name, value, option) => {
    if (name === 'patient') {
      if (!value) return onChange({ ...draft, patientName: '', patientId: '' })
      if (option?.hit) return onChange({ ...draft, patientName: option.hit.name, patientId: String(option.hit.id) })
      const typed = String(value).replace(/^(id|name):/, '')
      return onChange({ ...draft, patientName: typed, patientId: '' })
    }
    if (name === 'payerName') {
      /* payer select carries Insurance.id → sent as insuranceId next to payerName */
      const found = payers.find(option => option.value === value)
      return onChange({ ...draft, payerName: value || '', insuranceId: found?.id ? String(found.id) : '' })
    }
    onChange({ ...draft, [name]: value })
  }

  const fields = [
    {
      name: 'patient', label: 'Patient Name', type: 'creatable', options: patientOptions, isClearable: true, loading: patientHits.isFetching,
      placeholder: 'Type 2+ letters to search patients…',
      selectProps: {
        onInputChange: (textValue, meta) => { if (meta?.action === 'input-change') setPatientTerm(textValue); else if (meta?.action === 'menu-close') setPatientTerm('') },
        filterOption: null,
        formatCreateLabel: input => `Search name “${input}”`,
        noOptionsMessage: () => (patientQuery.length < 2 ? 'Type at least 2 letters' : patientHits.isFetching ? 'Searching…' : `No patients match “${patientQuery}”`)
      }
    },
    { name: 'payerName', label: 'Payer Name', type: 'select', options: payers, isClearable: true, placeholder: 'Search payer by name…', loading: payersLoading },
    { name: 'pos', label: 'Place of Service', type: 'select', options: PLACE_OF_SERVICE_OPTIONS, isClearable: true, placeholder: 'Any' },
    { name: 'dosFrom', label: 'DOS From', type: 'date' },
    { name: 'dosTo', label: 'DOS To', type: 'date', min: draft.dosFrom || undefined },
    { name: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS, isClearable: true, isSearchable: false, placeholder: 'All' },
    { name: 'fromDate', label: 'Created From', type: 'date' },
    { name: 'toDate', label: 'Created To', type: 'date', min: draft.fromDate || undefined },
    { name: 'claimNumber', label: 'Claim Number', type: 'text', digitsOnly: true, inputMode: 'numeric', maxLength: 10, placeholder: 'Search by claim number…', autoComplete: 'off' },
    /* v2 — sent to SearchClaims as providerId / agingBucket / scrubStatus */
    { name: 'providerId', label: 'Provider', type: 'provider', isClearable: true, placeholder: 'Any provider' },
    { name: 'aging', label: 'Aging', type: 'select', options: AGING_OPTIONS, isClearable: true, isSearchable: false, placeholder: 'Any age' },
    { name: 'scrubStatus', label: 'Scrub Status', type: 'select', options: SCRUB_STATUS_OPTIONS, isClearable: true, isSearchable: false, placeholder: 'Any' },
    { name: 'assignedToUserId', label: 'Assigned To', type: 'select', options: assignees, isClearable: true, loading: assigneesLoading, placeholder: 'Anyone' },
  ]

  const status = !hasSearched
    ? ''
    : hasFilters
      ? `${total} claim${total === 1 ? '' : 's'} found`
      : `${total} claim${total === 1 ? '' : 's'}`

  return (
    <FiltersBar
      ariaLabel="Claim search filters"
      onSubmit={onSubmit}
      onClear={onClear}
      canClear={hasFilters}
      loading={loading}
      status={status}
      columns={3}
    >
      {fields.map(field => (
        <Field key={field.name} idPrefix="clm-filter-" field={field} value={field.name === 'patient' ? patientValue : draft[field.name]} onChange={set} guard={field.name === 'claimNumber'} providers={providers} isLoading={field.type === 'provider' ? providersLoading : undefined} />
      ))}
    </FiltersBar>
  )
}
