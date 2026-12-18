import Icon from './Icon'
import './sn-ui.css'

/**
 * FiltersBar — the search card's form: a grid of fields, a status line and
 * the Clear / Search buttons.
 *
 *   <FiltersBar onSubmit={runSearch} onClear={clear} loading={isFetching}
 *               canClear={hasFilters} status={`${n} plans`} columns={4}>
 *     <Field … />  <Field … />
 *   </FiltersBar>
 *
 * • Enter in any box submits; the Search button is the submit button.
 * • `status` is the text at the left of the foot ("Searching…" while loading).
 * • `extra` renders between the grid and the foot (Patients' "more" panel).
 * • `before` renders above the grid (Patients' title row).
 * • Set `foot={false}` to render only the grid.
 */
export default function FiltersBar({
  onSubmit,
  onClear,
  loading = false,
  canClear = true,
  status,
  loadingStatus = 'Searching…',
  searchLabel = 'Search',
  clearLabel = 'Clear',
  columns,
  gridClassName = '',
  before,
  extra,
  actions,
  foot = true,
  ariaLabel = 'Search',
  className = '',
  children
}) {
  const gridStyle = columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined
  return (
    <form
      className={`sn-ui sn-filters ${className}`.trim()}
      role="search"
      aria-label={ariaLabel}
      noValidate
      onSubmit={event => {
        event.preventDefault()
        onSubmit?.()
      }}
    >
      {before}
      <div className={`sn-filters__grid ${gridClassName}`.trim()} style={gridStyle}>
        {children}
      </div>
      {extra}
      {foot ? (
        <div className="sn-filters__foot">
          <p className="sn-filters__hint" aria-live="polite">
            {loading ? loadingStatus : status}
          </p>
          <div className="sn-filters__actions">
            {actions}
            {onClear ? (
              <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onClear} disabled={!canClear}>
                <Icon icon="x" size={14} />
                {clearLabel}
              </button>
            ) : null}
            <button type="submit" className="btn btn-primary d-flex align-items-center gap-2" disabled={loading}>
              <Icon icon="search" size={15} />
              {loading ? loadingStatus : searchLabel}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  )
}
