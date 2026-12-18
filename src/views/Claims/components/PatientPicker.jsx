import { useEffect, useState } from 'react'

import { Icon, Select } from '../../../components/sn'
import { usePatientHits } from '../../../query/hooks/useClaims'
import { formatDate } from '../claimsHelpers'

/**
 * Patient picker — type a last name, pick a patient, see the card.
 *
 *   • Typing is debounced (400 ms) and then asked of `/Patient/GetPatientList?firstName=` — 2+ letters, never cached.
 *   • Once a patient is chosen the field becomes a read-only card
 *     (name · DOB · primary insurance · policy no). On a new claim the card has
 *     a "Change" button; on an existing claim the patient is fixed.
 */
export default function PatientPicker({ patientId, card, insuranceLoading, error, locked, disabled, onPick, onClear }) {
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 400)
    return () => clearTimeout(timer)
  }, [input])

  const { hits, isFetching } = usePatientHits(term)
  const options = hits.map(hit => ({ value: String(hit.id), label: [hit.name, hit.dob ? formatDate(hit.dob) : '', hit.mrn ? `MRN ${hit.mrn}` : ''].filter(Boolean).join(' · '), hit }))

  if (card && Number(patientId) > 0) {
    return (
      <div className="clm-patient-card" aria-live="polite">
        <dl className="clm-patient-card__grid">
          <div>
            <dt>Patient Name</dt>
            <dd className="clm-patient-card__name">{card.name}</dd>
          </div>
          <div>
            <dt>Date of Birth</dt>
            <dd>{card.dob ? formatDate(card.dob) : '—'}</dd>
          </div>
          {locked && card.claimId ? (
            <div>
              <dt>Claim ID</dt>
              <dd className="sn-num">{card.claimId}</dd>
            </div>
          ) : null}
        </dl>
        {!locked ? (
          <button type="button" className="btn btn-icon clm-patient-card__change" onClick={onClear} disabled={disabled} title="Change patient" aria-label="Change patient">
            <Icon icon="x" size={16} />
          </button>
        ) : null}
      </div>
    )
  }

  const id = 'clm-field-patientId'
  return (
    <div className={`sn-ui sn-field sn-field--wide${error ? ' sn-field--invalid' : ''}`}>
      <label className="sn-field__label" htmlFor={id}>
        Patient <span className="sn-field__required" aria-hidden="true">*</span>
      </label>
      <Select
        id={id}
        name="patientId"
        options={options}
        value=""
        placeholder="Type the patient's first name (2+ letters)…"
        isClearable={false}
        loading={isFetching}
        disabled={disabled}
        invalid={Boolean(error)}
        filterOption={null}
        inputValue={input}
        onInputChange={(text, meta) => {
          if (meta.action === 'input-change') setInput(text)
          else if (meta.action === 'menu-close') setInput('')
        }}
        noOptionsMessage={() => (term ? 'No patient matches that name' : 'Start typing a last name')}
        onChange={(value, option) => {
          if (!option?.hit) return
          setInput('')
          setTerm('')
          onPick(option.hit)
        }}
        ariaDescribedBy={error ? `${id}-error` : undefined}
      />
      {error ? (
        <p className="sn-field__error" id={`${id}-error`} role="alert" title={error}>
          <Icon icon="alert" size={11} />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}
