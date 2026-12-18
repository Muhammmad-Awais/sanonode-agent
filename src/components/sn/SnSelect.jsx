import Select, { selectStyles as baseSelectStyles, stripWildcards } from './Select'

/**
 * SnSelect — the filter-bar / inline flavour of `Select`.
 * ============================================================================
 * Same control, same look (it IS `Select`), with the call shape the filter bars
 * and the Users practice links already use:
 *
 *   <SnSelect name="status" value={v} onChange={(value, name) => …} error="…" />
 *
 * • `onChange(value, name)` — value first, field name second.
 * • `error` renders the message under the control in the shared message style.
 * • `dropWildcardOptions` defaults ON here (no "All …" entries in a picker;
 *   clearing the box is how you get "all"). Pass `false` for a real tri-state.
 * • Clearable by default — a filter you can set, you can unset.
 *
 * Use `Select` directly inside `Field`; use this where a dropdown stands alone.
 */
export default function SnSelect({
  name,
  value,
  onChange,
  options = [],
  placeholder = 'Select…',
  error,
  isDisabled = false,
  isLoading = false,
  isClearable = true,
  isSearchable = true,
  isMulti = false,
  size = 'md',
  dropWildcardOptions = true,
  usePortal = true,
  inputId,
  className = '',
  menuPlacement = 'auto',
  noOptionsMessage,
  loadingMessage,
  onBlur,
  ...rest
}) {
  const invalid = Boolean(error)
  return (
    <div className={`sn-select sn-select--${size}${invalid ? ' sn-select--invalid' : ''} ${className}`.trim()}>
      <Select
        {...rest}
        inputId={inputId}
        name={name}
        value={value}
        options={options}
        placeholder={placeholder}
        disabled={isDisabled}
        loading={isLoading}
        isClearable={isClearable}
        isSearchable={isSearchable}
        isMulti={isMulti}
        size={size}
        invalid={invalid}
        dropWildcardOptions={dropWildcardOptions}
        usePortal={usePortal}
        menuPlacement={menuPlacement}
        noOptionsMessage={noOptionsMessage}
        loadingMessage={loadingMessage}
        onBlur={onBlur}
        onChange={(next, _option, fieldName) => onChange?.(next, fieldName ?? name)}
      />
      {invalid ? <p className="sn-field__error sn-select__error" role="alert">{error}</p> : null}
    </div>
  )
}

/** Kept for callers that styled a bare react-select with the shared tokens. */
export function selectStyles({ error = false, size = 'md' } = {}) {
  return baseSelectStyles({ invalid: Boolean(error), size })
}

export { stripWildcards }
