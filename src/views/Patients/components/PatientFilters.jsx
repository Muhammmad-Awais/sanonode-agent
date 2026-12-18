import { useState } from 'react'
import { completeRules } from '../filterRules'
import AdvancedFilters from './AdvancedFilters'
import { Field, FiltersBar, Icon } from '../../../components/sn'
import { LIMITS } from '../constants'

const STATUSES = [
  { value: 'all', label: 'All patients' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
  { value: 'deceased', label: 'Deceased only' }
]

export default function PatientFilters({
  draft,
  onChange,
  onSubmit,
  onReset,
  loading,
  providers,
  insurancePlans = [],
  resultCount,
  hasSearched,
  onOpenDetailSettings,
  detailFieldCount = 0,
  onRefresh,
  onNewPatient,
  onClearAll,
  title = 'Patients',
  subtitle = '',
  /* The advanced rule panel. It is the ONLY secondary control now that the
     "More Filters" section is gone. */
  advanced
}) {
  const set = (name, value) => onChange({ ...draft, [name]: name === 'id' ? value.replace(/[^\d]/g, '') : value })
  const empty =
    !draft.id &&
    !draft.firstName &&
    !draft.lastName &&
    !draft.dateOfBirth &&
    (!draft.insurancePlanId || draft.insurancePlanId === '0') &&
    !draft.tags &&
    !draft.lastVisitFrom &&
    !draft.lastVisitTo &&
    /* `status: 'active'` is this screen's default, so it does not count as a
       filter the user applied — otherwise the bar opened with Clear enabled.
       The other two statuses do narrow the list and still count. */
    (String(draft.status || '') === 'active') &&
    completeRules(advanced?.rules).length === 0
  /* The controls on the bar. The four read from the quick search, the two
     selects narrow it — nothing else: the "More Filters" section (email, phone,
     address, middle name) is gone; the advanced rules are the way to filter on
     anything else. */
  const fields = [
    { id: 'pat-filter-id', name: 'id', label: 'Patient ID', type: 'text', maxLength: 10, placeholder: 'Enter patient ID', inputMode: 'numeric' },
    { id: 'pat-filter-firstName', name: 'firstName', label: 'First Name', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter first name' },
    { id: 'pat-filter-lastName', name: 'lastName', label: 'Last Name', type: 'text', maxLength: LIMITS.NAME_MAX, placeholder: 'Enter last name' },
    { id: 'pat-filter-dateOfBirth', name: 'dateOfBirth', label: 'Date Of Birth', type: 'date', placeholder: 'mm/dd/yyyy' },
    {
      id: 'pat-filter-providerId',
      name: 'providerId',
      label: 'Provider',
      type: 'select',
      placeholder: 'All providers',
      options: [{ value: '0', label: 'All providers' }, ...(providers || []).map(provider => ({ value: String(provider.id), label: provider.name }))]
    },
    { id: 'pat-filter-status', name: 'status', label: 'Status', type: 'select', options: STATUSES.map(status => ({ ...status, label: status.label.replace('patients', 'Patients') })) }
  ]
  const nameFields = fields.slice(0, 4)
  const coverageFields = fields.slice(4)

  /* Every control is the shared Field; selects keep their fixed option lists
     (the "All providers" / "All patients" rows are real values here). */
  const renderField = field => (
    <Field
      key={field.name}
      idPrefix="pat-filter-"
      field={{ ...field, autoComplete: 'off', isClearable: false, isSearchable: field.name !== 'status' }}
      value={draft[field.name]}
      onChange={set}
      disabled={field.type === 'select' ? loading : false}
      guard={false}
      className="patient-field"
    />
  )

  const head = (
    <div className="sn-filters__head">
        <div className="sn-filters__title-block">
          <div className="sn-filters__title-row">
            <span className="sn-filters__title-icon" aria-hidden="true">
              <Icon icon="user" size={16} />
            </span>
            <h1 className="sn-filters__title">{title}</h1>
          </div>
          {subtitle ? <p className="sn-filters__subtitle">{subtitle}</p> : null}
        </div>

        <div className="sn-filters__head-actions d-flex align-items-center gap-2">
          <button
            type="button"
            className="btn btn-outline-light btn-sm d-flex align-items-center justify-content-center"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh"
            style={{ width: 32, height: 32, padding: 0 }}
          >
            <Icon icon="refresh" size={15} />
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm d-flex align-items-center gap-1"
            onClick={onNewPatient}
            style={{ height: 32 }}
          >
            <Icon icon="plus" size={14} />
            Add
          </button>
        </div>
      </div>

  )

  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)

  const secondary = (
    <>
      <div className="sn-filters__grid sn-filters__grid--secondary">
        {coverageFields.map(renderField)}
      </div>

      <div className="border rounded-3 p-2 my-2 bg-white">
        <button
          type="button"
          className="btn btn-link btn-sm p-0 text-decoration-none fw-medium w-100 text-start"
          onClick={() => setMoreFiltersOpen(o => !o)}
          aria-expanded={moreFiltersOpen}
        >
          {moreFiltersOpen ? '− Fewer filters' : '+ More filters (Insurance, Tags, Last Visit)'}
        </button>

        {moreFiltersOpen && (
          <div className="sn-filters__grid sn-filters__grid--secondary pt-2">
            {renderField({
              name: 'insurancePlanId',
              label: 'Insurance',
              type: 'select',
              options: [
                { value: '0', label: 'All insurances' },
                ...(insurancePlans || []).map(plan => ({
                  value: String(plan.id),
                  label: `${plan.name || plan.payer || ''}${plan.payerId ? ` (${plan.payerId})` : ''}`
                }))
              ]
            })}
            {renderField({ name: 'tags', label: 'Tags', type: 'text', placeholder: 'e.g. VIP, Diabetes' })}
            {renderField({ name: 'lastVisitFrom', label: 'Last Visit From', type: 'date' })}
            {renderField({ name: 'lastVisitTo', label: 'Last Visit To', type: 'date' })}
          </div>
        )}
      </div>

      {advanced ? <AdvancedFilters {...advanced} providers={providers} disabled={loading} /> : null}
    </>
  )

  return (
    <div>
      {head}
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary w-100 d-flex align-items-center justify-content-between mt-2 mb-2"
        onClick={() => setFiltersOpen((v) => !v)}
        aria-expanded={filtersOpen}
      >
        <span className="d-flex align-items-center gap-1">
          <Icon icon="filter" size={14} />
          Filters
        </span>
        <Icon icon={filtersOpen ? 'chevron-up' : 'chevron-down'} size={14} />
      </button>
      {filtersOpen && (
        <FiltersBar
          ariaLabel="Find a patient"
          onSubmit={onSubmit}
          onClear={onClearAll || onReset}
          canClear={!loading && !empty}
          loading={loading}
          status={hasSearched ? `${resultCount} ${resultCount === 1 ? 'patient' : 'patients'} matched.` : 'Choose any combination of criteria.'}
          gridClassName="sn-filters__grid--primary"
          extra={secondary}
        >
          {nameFields.map(renderField)}
        </FiltersBar>
      )}
    </div>
  )
}
