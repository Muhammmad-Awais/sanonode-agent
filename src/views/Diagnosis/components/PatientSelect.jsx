import { useEffect, useState } from 'react'

import { Select } from '../../../components/sn'
import { usePatientHits } from '../../../query/hooks/useClaims'
import { formatDate } from '../../Claims/claimsHelpers'

/**
 * PatientSelect — type a last name, pick a patient (same search the Claims
 * form uses: `/Patient/searchPatients`, debounced 400 ms). Reports
 * `{ id, name }` or null. No "All patients" entry: clearing the box means any.
 */
export default function PatientSelect({ id, value, onChange, disabled, placeholder = 'Type the patient’s last name…' }) {
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 400)
    return () => clearTimeout(timer)
  }, [input])

  const { hits, isFetching } = usePatientHits(term)
  const options = hits.map(hit => ({ value: String(hit.id), label: hit.dob ? `${hit.name} · ${formatDate(hit.dob)}` : hit.name, hit }))
  if (value && !options.some(option => option.value === String(value.id))) options.unshift({ value: String(value.id), label: value.name, hit: value })

  return (
    <Select
      id={id}
      name="patient"
      options={options}
      value={value ? String(value.id) : ''}
      onChange={next => {
        const option = options.find(item => item.value === next)
        onChange(option ? { id: Number(option.value), name: option.hit.name || option.label } : null)
      }}
      onInputChange={setInput}
      filterOption={() => true}
      loading={isFetching}
      isClearable
      placeholder={placeholder}
      noOptionsMessage={() => (term ? 'No patients matched.' : 'Type a last name to search.')}
      disabled={disabled}
      aria-label="Patient"
    />
  )
}
