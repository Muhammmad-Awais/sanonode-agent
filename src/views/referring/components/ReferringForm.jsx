import { AccordionSection, Alert, Field, FormGrid, Icon, Select } from '/src/components/sn'

function ProviderDropdownField({ field, value, error, onChange, disabled, practiceOptions }) {
  const id = `prov-field-${field.name}`
  const errorId = `${id}-error`
  const invalid = Boolean(error)
  const options = field.type === 'practice' ? practiceOptions : field.options || []
  const placeholder = field.placeholder || (
    field.type === 'practice' ? 'Select practice…' :
      field.type === 'creatable' ? 'Select or type…' : 'Select…'
  )

  return (
    <div className={`sn-ui sn-field${invalid ? ' sn-field--invalid' : ''}`}>
      <label className="sn-field__label" htmlFor={id}>
        {field.label}
        {field.required ? <span className="sn-field__required" aria-hidden="true">*</span> : null}
      </label>
      <Select
        id={id}
        name={field.name}
        options={options}
        value={value ?? ''}
        onChange={next => onChange(field.name, next)}
        placeholder={placeholder}
        disabled={disabled}
        isClearable={field.isClearable ?? !field.required}
        isSearchable={field.isSearchable ?? true}
        creatable={field.type === 'creatable'}
        invalid={invalid}
        ariaDescribedBy={invalid ? errorId : undefined}
        menuPlacement="auto"
        minMenuHeight={240}
        maxMenuHeight={240}
      />
      {invalid ? (
        <p className="sn-field__error" id={errorId} role="alert" title={error}>
          <Icon icon="alert" size={11} />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}

/* ══ Referring form ══════════════════════════════════════════════════════════
   The Practice module's split, applied here: the <Dialog> wrapper, the title and
   onClose stay in index.jsx (exactly where Practice keeps them), and this file
   renders only the form inside it. All state — values, errors, open sections,
   dirty, saving — still lives in the page and arrives as props; nothing here
   keeps state of its own.

   Field ids are unchanged on purpose: `prov-field-<name>` for the controls and
   `prov-section-<key>` for the accordions, because index.jsx focuses the first
   invalid field by building `prov-field-<name>` after a failed submit.
   ══════════════════════════════════════════════════════════════════════════ */
export default function ReferringForm({
  mode = 'create',
  editId = null,
  sections = [],
  form = {},
  errors = {},
  openSections = {},
  onToggleSection,
  onChange,
  onSubmit,
  onCancel,
  onReset,
  banner = null,
  dirty = false,
  saving = false,
  disabled = false,
  detailLoading = false,
  detailError = null,
  practiceOptions = [],
  practicesLoading = false,
  practicesError = null
}) {
  return (
    <form
      className="prov-form"
      noValidate
      onSubmit={(e) => { e.preventDefault(); onSubmit?.() }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault() }}
    >
      <div className="sn-dialog__body">
        <div className="sn-card__body pb-0">
          {banner ? <Alert tone={banner.tone} className="mb-3">{banner.text}</Alert> : null}
        </div>

        {detailError && editId ? <Alert tone="error">The provider could not be loaded. Close and try again.</Alert> : null}
        {detailLoading && editId ? (
          <div className="sn-skeleton" role="status">
            <span className="visually-hidden">Loading provider…</span>
            {[0, 1, 2, 3].map((i) => <span key={i} className="sn-skeleton__row" aria-hidden="true" />)}
          </div>
        ) : (
          <div className="sn-accordion" style={{ overflow: 'visible' }}>
            {sections.map((section, index) => {
              const sectionErrors = section.fields.filter((f) => errors[f.name]).length
              const isOpen = openSections[section.key] ?? index === 0
              return (
                <AccordionSection
                  key={section.key}
                  id={section.key}
                  idPrefix="prov-section"
                  index={index}
                  title={section.title}
                  subtitle={section.subtitle}
                  count={sectionErrors}
                  open={isOpen}
                  onToggle={() => onToggleSection?.(section.key, isOpen)}
                >
                  <FormGrid style={{ overflow: 'visible' }}>
                    {section.fields.map((field) => {
                      const fieldProps = {
                        key: field.name,
                        field,
                        value: form[field.name],
                        error: errors[field.name],
                        onChange,
                        disabled: disabled || field.disabled, // field-level lock (Provider Type)
                      }
                      return field.type === 'select' || field.type === 'practice' || field.type === 'creatable'
                        ? <ProviderDropdownField {...fieldProps} practiceOptions={practiceOptions} />
                        : <Field {...fieldProps} idPrefix="prov-field-" practiceOptions={practiceOptions} />
                    })}
                  </FormGrid>
                </AccordionSection>
              )
            })}
          </div>
        )}

        {practicesError ? (
          <p className="sn-card__hint text-danger mb-0">
            Could not load practices list. Practice dropdown may be empty — refresh and try again.
          </p>
        ) : null}
        {!practicesLoading && !practicesError && practiceOptions.length === 0 ? (
          <p className="sn-card__hint mb-0">No practices returned from the server.</p>
        ) : null}
      </div>

      <div className="sn-dialog__foot">
        <div>
          {dirty ? (
            <span className="sn-dirty">
              <span className="sn-dirty__dot" aria-hidden="true" />
              Unsaved changes
            </span>
          ) : (
            <span className="sn-card__hint">No unsaved changes</span>
          )}
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className="btn btn-outline-light d-flex align-items-center gap-2"
            onClick={() => onReset?.()}
            disabled={saving || !dirty}
          >
            <Icon icon="refresh" size={15} />
            Reset
          </button>
          <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary d-flex align-items-center gap-2" disabled={saving || disabled}>
            {saving ? (
              <>
                <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                Saving…
              </>
            ) : (
              <>
                <Icon icon="check" size={15} />
                {mode === 'create' ? 'Register provider' : 'Save changes'}
              </>
            )}
          </button>
        </div>
      </div>
    </form>
  )
}
