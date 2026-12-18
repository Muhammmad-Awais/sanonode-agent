import { Field, FiltersBar } from '../../../components/sn'
import PatientSelect from './PatientSelect'

/**
 * Diagnosis filters — Code · Description (· Patient) on the shared bar.
 *   • Code / Description → GET SearchDiagnosis
 *   • Patient picked     → GET GetDiagnosisbypatientId (code/description then filter locally)
 *   • nothing            → GET getDiagnosis
 */
const FIELDS = [
  { name: 'code', label: 'Code', type: 'text', maxLength: 10, placeholder: 'e.g. J06', autoComplete: 'off' },
  { name: 'description', label: 'Description', type: 'text', maxLength: 60, placeholder: 'Any part of the description', autoComplete: 'off' }
]

export default function DiagnosisFilters({ draft, onChange, onSubmit, onClear, total, shown, loading, hasFilters }) {
  const set = (name, value) => onChange({ ...draft, [name]: value })
  const status = hasFilters ? `${shown} code${shown === 1 ? '' : 's'} found` : `${total} code${total === 1 ? '' : 's'}`

  return (
    <FiltersBar ariaLabel="Find a diagnosis" onSubmit={onSubmit} onClear={onClear} canClear={hasFilters} loading={loading} status={status} columns={3}>
      {FIELDS.map(field => (
        <Field key={field.name} idPrefix="dx-filter-" field={field} value={draft[field.name]} onChange={set} guard={false} />
      ))}
      {/* <div className="sn-ui sn-field">
        <label className="sn-field__label" htmlFor="dx-filter-patient">
          Patient
        </label>
        <PatientSelect id="dx-filter-patient" value={draft.patient} onChange={patient => onChange({ ...draft, patient, patientId: patient?.id || 0 })} />
      </div> */}
    </FiltersBar>
  )
}
