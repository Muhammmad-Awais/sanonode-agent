import { Field, FiltersBar, Select } from '/src/components/sn'

/* ══ Practice filter ════════════════════════════════════════════════════════
   A plain react-select over the WHOLE practice list.

   The page loads every practice up front (usePracticeOptions →
   getPracticeListAll), so this control has nothing to page: no scroll handler,
   no open-guard, no cooldown, and no "scroll to load more" hint. Type-to-search
   now searches the complete list, not just the first page.

   "All practices" is the empty value and stays a real option — without it the
   filter could not be set back to "every practice" except by clearing the
   control. The practice the user signed in with is already selected by the page
   (draft.practiceId starts as their practiceId), and it is guaranteed to be in
   the options because the page adds it if the API ever leaves it out.

   This is a direct `Select`, not a `Field`: it needs minMenuHeight/maxMenuHeight
   to keep a usable menu height, and `Field` renders from a fixed prop list.
   `Field` itself is untouched.
   ══════════════════════════════════════════════════════════════════════════ */
function PracticeFilterField({
  value,
  onChange,
  options = [],
  loading = false,
  inputId = 'prov-filter-practiceId',
  label = 'Practice',
  placeholder = 'Any practice',
  disabled = false
}) {
  const list = [{ value: '', label: 'All practices' }, ...options]

  return (
    <div className='sn-ui sn-field'>
      <label className='sn-field__label' htmlFor={inputId}>
        {label}
      </label>
      <Select
        inputId={inputId}
        name='practiceId'
        options={list}
        value={value ?? ''}
        onChange={next => onChange?.(next)}
        placeholder={placeholder}
        isSearchable
        isClearable
        disabled={disabled || loading}
        isLoading={loading}
        menuPlacement='auto'
        minMenuHeight={240}
        maxMenuHeight={240}
      />
      {/* the same reserved lane Field keeps, so the filter grid never jumps */}
      <p className='sn-field__error' aria-hidden='true' />
    </div>
  )
}

/* ══ Referring filters ═══════════════════════════════════════════════════════
   Same contract as the Practice module's filters: the page owns `draft`, this
   file only renders, and every control reports the whole next draft through
   `onChange` — so index.jsx keeps a single place where filter state changes.

   The five controls, in the order the page has always shown them:
     Provider ID (digits) · Full Name · NPI (digits) · Practice (whole list)
     · Status (tri-state, not searchable, not clearable).

   Field ids are unchanged (`prov-filter-*`). Nothing about `Field` or `Select`
   was modified.
   ══════════════════════════════════════════════════════════════════════════ */
export default function ReferringFilters({
  draft,
  onChange,
  onSubmit,
  onReset,
  loading = false,
  draftEmpty = false,
  statusOptions = [],
  npiMaxLength,
  practiceOptions = [],
  practicesLoading = false
}) {
  /* one handler for all five controls: patch, never replace */
  const set = (patch) => onChange({ ...draft, ...patch })

  return (
    <FiltersBar
      ariaLabel="Referring filters"
      columns={3}
      loading={loading}
      loadingStatus="Loading…"
      canClear={!loading && !draftEmpty}
      onSubmit={onSubmit}
      onClear={onReset}
    >
      <Field idPrefix="prov-filter-" name="id" label="Provider ID" type="text" mask="digits" placeholder="e.g. 1024" value={draft.id} onChange={(value) => set({ id: value })} guard={false} />
      <Field idPrefix="prov-filter-" name="fullName" label="Full Name" placeholder="Enter Full Name" value={draft.fullName} onChange={(value) => set({ fullName: value })} guard={false} />
      <Field idPrefix="prov-filter-" name="nPI" label="NPI" type="text" mask="digits" maxLength={npiMaxLength} placeholder="Enter NPI" value={draft.nPI} onChange={(value) => set({ nPI: value })} guard={false} />
      {/* Practice — the whole list, loaded once by usePracticeOptions(). */}
      <PracticeFilterField
        value={draft.practiceId}
        onChange={(value) => set({ practiceId: value })}
        options={practiceOptions}
        loading={practicesLoading}
        placeholder="Any practice"
      />
      <Field
        idPrefix="prov-filter-"
        name="status"
        label="Status"
        type="select"
        options={statusOptions}
        isSearchable={false}
        isClearable={false}
        value={draft.status || 'all'}
        onChange={(value) => set({ status: value || 'all' })}
      />
    </FiltersBar>
  )
}
