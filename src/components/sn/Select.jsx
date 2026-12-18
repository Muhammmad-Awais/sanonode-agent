import { useId, useMemo } from 'react'
import ReactSelect from 'react-select'
import CreatableSelect from 'react-select/creatable'

/**
 * Select — the one dropdown for the whole app (react-select underneath).
 * ============================================================================
 *   <Select options={…} value={v} onChange={(value, option) => …} />
 *
 * • Looks exactly like the Patients dropdown (same tokens as `.form-control`
 *   in sn-ui.css), including the invalid state.
 * • Type-to-search is ON by default. Pass `isSearchable={false}` only for a
 *   genuine tri-state (All / Active / Inactive).
 * • `value` is the stored primitive (or an array for `isMulti`), never the
 *   option object. `onChange` hands back the primitive first, then the option,
 *   then the field name — so it drops into either call shape used in the app:
 *       onChange={value => set('state', value)}
 *       onChange={(value, _option, name) => setField(name, value)}
 * • A stored value whose option is missing (a removed practice, a role the API
 *   no longer returns) is still shown, not silently dropped.
 * • `creatable` lets the user type a value that is not in the list.
 * • The menu is portalled to <body> so it is never clipped by a dialog.
 */

const MENU_Z_INDEX = 6000
const portalTarget = () => (typeof document === 'undefined' ? undefined : document.body)

const T = {
  height: 'var(--sn-ui-control-height, 2.55rem)',
  border: 'var(--sn-ui-control-border, #d8d4cb)',
  hover: 'var(--sn-ui-control-hover, #bdb8ae)',
  surface: 'var(--sn-ui-control-surface, #fffefc)',
  disabled: 'var(--sn-ui-control-disabled, #f5f3ef)',
  focus: 'var(--sn-ui-control-focus, #b64b20)',
  focusRing: '0 0 0 0.2rem rgba(182, 75, 32, 0.12)',
  danger: 'var(--sn-ui-danger, #b83a32)',
  dangerSoft: 'var(--sn-ui-danger-soft, #fff8f6)',
  dangerRing: '0 0 0 0.2rem rgba(184, 58, 50, 0.12)',
  text: 'var(--sn-ui-label, #263a35)',
  muted: 'var(--sn-ui-muted, #65736f)'
}

/** react-select `styles` for the SanoNode look. `invalid` paints the red state. */
export function selectStyles({ invalid = false, size = 'md' } = {}) {
  const height = size === 'sm' ? '2.15rem' : T.height
  return {
    control: (base, state) => ({
      ...base,
      minHeight: height,
      height,
      border: `1px solid ${invalid ? T.danger : state.isFocused ? T.focus : T.border}`,
      borderRadius: '0.6rem',
      backgroundColor: state.isDisabled ? T.disabled : invalid ? T.dangerSoft : T.surface,
      boxShadow: state.isFocused ? (invalid ? T.dangerRing : T.focusRing) : 'none',
      fontSize: '0.85rem',
      cursor: state.isDisabled ? 'not-allowed' : 'pointer',
      transition: 'border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease',
      ':hover': { borderColor: invalid ? T.danger : state.isFocused ? T.focus : T.hover }
    }),
    valueContainer: base => ({ ...base, padding: '0 0.75rem', height: '100%', flexWrap: 'nowrap', overflow: 'hidden' }),
    singleValue: base => ({ ...base, margin: 0, color: T.text, fontWeight: 500 }),
    placeholder: base => ({ ...base, margin: 0, color: T.muted, opacity: 1 }),
    input: base => ({ ...base, margin: 0, padding: 0, color: T.text }),
    indicatorsContainer: base => ({ ...base, height: '100%' }),
    indicatorSeparator: () => ({ display: 'none' }),
    dropdownIndicator: base => ({ ...base, padding: '0 0.6rem', color: T.muted, ':hover': { color: T.text } }),
    clearIndicator: base => ({ ...base, padding: '0 0.35rem', color: T.muted, ':hover': { color: T.danger } }),
    loadingIndicator: base => ({ ...base, color: T.muted }),
    menuPortal: base => ({ ...base, zIndex: MENU_Z_INDEX }),
    menu: base => ({
      ...base,
      zIndex: MENU_Z_INDEX,
      marginTop: 4,
      marginBottom: 4,
      overflow: 'hidden',
      border: `1px solid ${T.border}`,
      borderRadius: '0.65rem',
      backgroundColor: '#fffefc',
      boxShadow: '0 0.65rem 1.5rem rgba(34, 72, 62, 0.14)'
    }),
    menuList: base => ({ ...base, padding: 4, maxHeight: 240 }),
    option: (base, state) => ({
      ...base,
      borderRadius: 5,
      paddingTop: 7,
      paddingBottom: 7,
      fontSize: '0.85rem',
      color: state.isDisabled ? T.muted : state.isSelected ? '#fff' : T.text,
      backgroundColor: state.isSelected ? 'var(--action-primary, #b64b20)' : state.isFocused ? 'rgba(214, 83, 27, 0.1)' : 'transparent',
      cursor: state.isDisabled ? 'not-allowed' : 'pointer'
    }),
    noOptionsMessage: base => ({ ...base, color: T.muted, fontSize: '0.82rem' }),
    loadingMessage: base => ({ ...base, color: T.muted, fontSize: '0.82rem' }),
    multiValue: base => ({ ...base, borderRadius: '0.4rem', backgroundColor: '#eef1f7' }),
    multiValueLabel: base => ({ ...base, color: '#46566f', fontWeight: 600 }),
    multiValueRemove: base => ({ ...base, color: '#46566f', ':hover': { backgroundColor: '#dfe4ee', color: '#2f3d52' } })
  }
}

/**
 * Drops entries that mean "no filter at all": an empty value, or a label like
 * "All roles", "Any provider", "— All —". `^all\b` does NOT match "Allied
 * Health", so a real option is never eaten by accident.
 */
export function stripWildcards(options = []) {
  return options.filter(option => {
    if (!option) return false
    if (option.value === '' || option.value === null || option.value === undefined) return false
    const label = String(option.label ?? '').trim()
    if (!label) return false
    return !/^(all|any|none|—|-)\b/i.test(label) && !/^[—–-]+\s*(all|any|none)\b/i.test(label)
  })
}

export default function Select({
  id,
  inputId,
  instanceId,
  name,
  options = [],
  value,
  onChange,
  onBlur,
  placeholder = 'Select…',
  disabled = false,
  isDisabled,
  loading = false,
  isLoading,
  isClearable = false,
  isSearchable = true,
  isMulti = false,
  creatable = false,
  invalid = false,
  size = 'md',
  dropWildcardOptions = false,
  usePortal = true,
  menuPlacement = 'auto',
  noOptionsMessage,
  loadingMessage,
  formatCreateLabel,
  ariaDescribedBy,
  ariaErrorMessage,
  className,
  classNamePrefix = 'sn-select',
  ...rest
}) {
  const generated = useId()
  const resolvedId = inputId || id || (name ? `sn-select-${name}` : `sn-select-${generated}`)
  const off = Boolean(disabled || isDisabled)
  const busy = Boolean(loading || isLoading)

  const list = useMemo(() => {
    const normalized = (options || []).map(option => ({ ...option, value: option.value, label: option.label ?? String(option.value) }))
    return dropWildcardOptions ? stripWildcards(normalized) : normalized
  }, [options, dropWildcardOptions])

  const selected = useMemo(() => {
    if (isMulti) {
      const wanted = new Set((Array.isArray(value) ? value : []).map(String))
      return list.filter(option => wanted.has(String(option.value)))
    }
    if (value === '' || value === null || value === undefined) return null
    const match = list.find(option => String(option.value) === String(value))
    return match || { value, label: String(value) }
  }, [list, value, isMulti])

  const styles = useMemo(() => selectStyles({ invalid, size }), [invalid, size])

  const Component = creatable ? CreatableSelect : ReactSelect

  return (
    <Component
      {...rest}
      inputId={resolvedId}
      instanceId={instanceId || resolvedId}
      name={name}
      className={className}
      classNamePrefix={classNamePrefix}
      options={list}
      value={selected}
      styles={styles}
      isDisabled={off}
      isLoading={busy}
      isClearable={isClearable}
      isSearchable={isSearchable}
      isMulti={isMulti}
      closeMenuOnSelect={!isMulti}
      blurInputOnSelect={!isMulti}
      placeholder={placeholder}
      onChange={option => {
        if (isMulti) onChange?.((option || []).map(item => item.value), option || [], name)
        else onChange?.(option ? option.value : '', option || null, name)
      }}
      onCreateOption={creatable ? input => onChange?.(input, { value: input, label: input, __isNew__: true }, name) : undefined}
      formatCreateLabel={creatable ? formatCreateLabel || (input => `Use “${input}”`) : undefined}
      onBlur={() => onBlur?.(name)}
      aria-label={rest['aria-label'] || placeholder}
      aria-describedby={ariaDescribedBy}
      aria-errormessage={ariaErrorMessage}
      aria-invalid={invalid ? 'true' : undefined}
      menuPlacement={menuPlacement}
      menuPortalTarget={usePortal ? portalTarget() : undefined}
      menuPosition={usePortal ? 'fixed' : 'absolute'}
      menuShouldScrollIntoView={false}
      getOptionValue={option => String(option.value)}
      getOptionLabel={option => String(option.label)}
      isOptionDisabled={option => Boolean(option.disabled)}
      noOptionsMessage={noOptionsMessage || (() => 'No matches')}
      loadingMessage={loadingMessage || (() => 'Loading…')}
    />
  )
}
