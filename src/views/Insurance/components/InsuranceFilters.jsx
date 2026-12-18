import { Field, FiltersBar } from '../../../components/sn'

const STATUSES = [
  { value: 'all', label: 'All plans' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
]

const FIELDS = [
  { name: 'planName', label: 'Plan Name', type: 'text', maxLength: 60, placeholder: 'Search plan name', autoComplete: 'off' },
  { name: 'payerName', label: 'Payer Name', type: 'text', maxLength: 60, placeholder: 'Search payer name', autoComplete: 'off' },
  { name: 'status', label: 'Status', type: 'select', options: STATUSES, isSearchable: false, isClearable: false },
]

export default function InsuranceFilters({ draft, onChange, onSubmit, onClear, loading, hasFilters }) {
  const set = (name, value) => onChange({
    ...draft,
    [name]: name === 'status' ? value || 'active' : value,
  })

  return (
    <FiltersBar
      ariaLabel="Insurance plan filters"
      onSubmit={onSubmit}
      onClear={onClear}
      canClear={hasFilters}
      loading={loading}
      columns={3}
    >
      {FIELDS.map(field => (
        <Field
          key={field.name}
          idPrefix="ins-filter-"
          field={field}
          value={field.name === 'status' ? draft.status || 'active' : draft[field.name]}
          onChange={set}
          guard={false}
        />
      ))}
    </FiltersBar>
  )
}
