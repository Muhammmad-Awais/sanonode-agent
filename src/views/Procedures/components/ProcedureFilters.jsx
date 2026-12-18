import { Field, FiltersBar } from '../../../components/sn'
import { STATUS_OPTIONS } from '../constants'

/**
 * Procedure filters — Search · Status on the shared bar. The API has no search
 * endpoint, so the list is fetched once and narrowed here (code, description,
 * or an exact modifier).
 */
const FIELDS = [
  { name: 'q', label: 'Search', type: 'text', maxLength: 60, placeholder: 'Code, description or modifier', autoComplete: 'off' },
]

export default function ProcedureFilters({ draft, onChange, onSubmit, onClear, total, shown, loading, hasFilters }) {
  const set = (name, value) => onChange({ ...draft, [name]: name === 'status' ? value || 'all' : value })
  const status = hasFilters ? `${shown} procedure${shown === 1 ? '' : 's'} found` : `${total} procedure${total === 1 ? '' : 's'}`

  return (
    <FiltersBar ariaLabel="Find a procedure" onSubmit={onSubmit} onClear={onClear} canClear={hasFilters} loading={loading} status={status} columns={3}>
      {FIELDS.map(field => (
        <Field key={field.name} idPrefix="proc-filter-" field={field} value={field.name === 'status' ? draft.status || 'all' : draft[field.name]} onChange={set} guard={false} />
      ))}
    </FiltersBar>
  )
}
