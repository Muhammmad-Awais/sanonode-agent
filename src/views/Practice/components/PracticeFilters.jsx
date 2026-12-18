import { Field, FiltersBar } from '../../../components/sn'
import { LIMITS, PRACTICE_STATUS_FILTERS } from '../constants'

const ID_MAX_LENGTH = 10

/**
 * Practice filters — the same three controls and the same `draft`/`onChange`
 * contract, rendered on the shared FiltersBar:
 *
 *  • **Practice ID** is a digits-only masked field.
 *  • **Status** is the three real tri-state values; it is deliberately not
 *    searchable and not clearable — "Active and inactive" IS the empty filter.
 */
const FIELDS = [
  { name: 'name', label: 'Practice Name', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter Practice Name', autoComplete: 'off' },
  { name: 'id', label: 'Practice ID', type: 'text', mask: 'digits', maxLength: ID_MAX_LENGTH, placeholder: 'Enter Practice ID' },
  {
    name: 'inactive',
    label: 'Status',
    type: 'select',
    options: PRACTICE_STATUS_FILTERS,
    isSearchable: false,
    isClearable: false,
    placeholder: 'Active and inactive'
  }
]

export default function PracticeFilters({ draft, onChange, onSubmit, onReset, loading, resultCount, hasFilters }) {
  const set = (name, value) => onChange({ ...draft, [name]: name === 'inactive' ? value || 'all' : value })

  const status =
    typeof resultCount === 'number' ? `${resultCount} practice${resultCount === 1 ? '' : 's'}${hasFilters ? ' found' : ''}` : undefined

  return (
    <FiltersBar ariaLabel="Find a practice" onSubmit={onSubmit} onClear={onReset} canClear={hasFilters && !loading} loading={loading} status={status} columns={3}>
      {FIELDS.map(field => (
        <Field
          key={field.name}
          idPrefix="prc-filter-"
          field={field}
          value={field.name === 'inactive' ? draft.inactive || 'all' : draft[field.name]}
          onChange={set}
          guard={false}
        />
      ))}
    </FiltersBar>
  )
}
