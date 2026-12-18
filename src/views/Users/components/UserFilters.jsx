import { useMemo, useState } from 'react' // <--- useState add kiya
import { ChevronDown } from 'react-feather' // <--- ChevronDown add kiya

import { Field, FiltersBar } from '../../../components/sn'
import { usePracticeOptions } from '../../../query/hooks/usePractices'
import { LIMITS } from '../constants'

/**
 * Filter bar for the Users list.
 *
 * Practice is selected from the real practice list.
 * The API continues receiving the same filter values.
 */
export default function UserFilters({
  draft,
  onChange,
  onSubmit,
  onReset,
  loading,
  hasSearched,
  resultCount
}) {
  const [expanded, setExpanded] = useState(true)

  const { options: practices, isLoading: practicesLoading } =
    usePracticeOptions()

  const set = (value, name) => onChange({ ...draft, [name]: value })

  const empty =
    !draft.fullName &&
    !draft.practiceName &&
    !draft.userName &&
    draft.showInactive === false

  const practiceOptions = useMemo(() => {
    const seen = new Set()

    return (practices ?? [])
      .map(practice => String(practice?.name ?? '').trim())
      .filter(name => {
        if (!name || seen.has(name.toLowerCase())) return false

        seen.add(name.toLowerCase())
        return true
      })
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ value: name, label: name }))
  }, [practices])

  const status = hasSearched
    ? `${resultCount} ${resultCount === 1 ? 'user' : 'users'} match.`
    : ''

  return (
    <FiltersBar
      ariaLabel="Filters"
      className="usr-filters"
      onSubmit={onSubmit}
      onClear={onReset}
      canClear={!loading && !empty}
      loading={loading}
      status={status}
      columns={4}
      before={
        <button
          id="usr-search-title"
          type="button"
          className="usr-filters__toggle"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} filters`}
          onClick={() => setExpanded(previous => !previous)}
        >
          <span>Filters</span>

          <ChevronDown
            size={18}
            className={`usr-filters__chevron${expanded ? ' is-open' : ''}`}
          />
        </button>
      }
      foot={expanded}
    >
      {expanded && (
        <>
          <Field
            idPrefix="usr-filter-"
            name="fullName"
            label="Full Name"
            maxLength={LIMITS.NAME_MAX}
            placeholder="Enter Full Name"
            autoComplete="off"
            value={draft.fullName}
            onChange={set}
            guard={false}
          />

          <Field
            idPrefix="usr-filter-"
            name="userName"
            label="User Name"
            maxLength={LIMITS.USERNAME_MAX}
            placeholder="Enter User Name"
            autoComplete="off"
            value={draft.userName}
            onChange={set}
            guard={false}
          />

          <Field
            idPrefix="usr-filter-"
            name="practiceName"
            label="Practice"
            type="select"
            options={practiceOptions}
            placeholder={
              practicesLoading ? 'Loading practices' : 'Any practice'
            }
            isLoading={practicesLoading}
            isClearable
            value={draft.practiceName}
            onChange={set}
          />

          <Field
            idPrefix="usr-filter-"
            name="showInactive"
            label="Status"
            type="checkbox"
            heading="Status"
            checkLabel="Include inactive users"
            value={Boolean(draft.showInactive)}
            onChange={set}
          />
        </>
      )}
    </FiltersBar>
  )
}