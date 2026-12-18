import { useEffect, useMemo, useRef, useState } from 'react'

import { Alert, Field, FormGrid, FormSection, Icon, Pill } from '../../../components/sn'
import Select from '../../../components/sn/Select'
import { FIELD_GROUPS, fieldsOf } from '../constants'
import BillingRulesPanel from './BillingRulesPanel'

export const INSURANCE_FIELD_PREFIX = 'ins-field-'

function withCurrentValue(field, value) {
  if (!field?.options) return field
  const text = String(value ?? '')
  if (!text) return field
  if (field.options.some(option => option.value === text)) return field
  return { ...field, options: [...field.options, { value: text, label: text }] }
}

function visibleFields(fields, values) {
  return (fields || []).filter(field => {
    if (!field.showWhen) return true
    return values?.[field.showWhen.field] === field.showWhen.equals
  })
}

function InsuranceFormField({ field, value, error, onChange, onBlur, disabled }) {
  const id = `${INSURANCE_FIELD_PREFIX}${field.name}`
  const [menuPlacement, setMenuPlacement] = useState('auto')

  const measureMenuPlacement = () => {
    const input = document.getElementById(id)
    const control = input?.closest('.sn-field')?.querySelector('.sn-select__control')
    if (!control) {
      setMenuPlacement('auto')
      return
    }

    const controlRect = control.getBoundingClientRect()
    // The menu is portalled to document.body, so it can extend over the dialog
    // footer. Measure against the visible browser viewport, not the scrollable
    // dialog body; otherwise lower form fields are incorrectly forced upward.
    const viewportBottom = document.documentElement.clientHeight || window.innerHeight
    const spaceBelow = viewportBottom - controlRect.bottom
    const expectedMenuHeight = Math.min(240, (field.options || []).length * 38 + 8)
    setMenuPlacement(spaceBelow >= expectedMenuHeight ? 'bottom' : 'top')
  }

  if (field.type !== 'select') {
    return (
      <Field
        field={field}
        idPrefix={INSURANCE_FIELD_PREFIX}
        value={value}
        error={error}
        onChange={onChange}
        onBlur={onBlur}
        disabled={disabled}
      />
    )
  }

  const errorId = `${id}-error`
  const invalid = Boolean(error)
  const classes = [
    'sn-ui',
    'sn-field',
    field.half ? 'sn-field--half' : '',
    field.wide ? 'sn-field--wide' : '',
    invalid ? 'sn-field--invalid' : ''
  ].filter(Boolean).join(' ')

  return (
    <div className={classes}>
      <label className="sn-field__label" htmlFor={id}>
        {field.label}
        {field.required ? <span className="sn-field__required" aria-hidden="true">*</span> : null}
      </label>
      <Select
        id={id}
        name={field.name}
        options={field.options || []}
        value={value ?? ''}
        onChange={(next, option) => onChange?.(field.name, next, option)}
        onBlur={() => onBlur?.(field.name)}
        onFocus={measureMenuPlacement}
        onMenuOpen={measureMenuPlacement}
        placeholder={field.placeholder || 'Select…'}
        disabled={disabled}
        isClearable={field.isClearable ?? !field.required}
        isSearchable={field.isSearchable ?? true}
        invalid={invalid}
        ariaDescribedBy={invalid ? errorId : undefined}
        menuPlacement={menuPlacement}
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

export default function InsuranceForm({
  mode,
  values,
  errors,
  onChange,
  onBlur,
  onSubmit,
  onCancel,
  onReset,
  saving,
  loading,
  banner,
  dirty,
  submitAttempt = 0,
  /* Controlled by the page so a newly created plan can hand off to Billing
     Rules without the dialog closing. Falls back to local state if omitted. */
  activeTab: activeTabProp,
  onTabChange
}) {
  const [innerTab, setInnerTab] = useState('info')
  const activeTab = activeTabProp ?? innerTab
  const selectTab = next => {
    setInnerTab(next)
    onTabChange?.(next)
  }
  const group = FIELD_GROUPS[0]
  const sections = useMemo(
    () => group.sections || [{ key: group.key, title: group.label, subtitle: group.subtitle, fields: group.fields || [] }],
    [group]
  )

  const errorCount = Object.keys(errors || {}).filter(name => Boolean(errors[name])).length
  const errorsIn = section => (section.fields || []).filter(field => errors?.[field.name]).length

  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt) return
    if (!errorCount) {
      handledAttempt.current = submitAttempt
      return
    }
    // All current fields live in Info. Switch back to that tab before focusing
    // the first invalid field after a submit from the future Billing Rules tab.
    if (activeTab !== 'info') {
      selectTab('info')
      return
    }
    handledAttempt.current = submitAttempt

    const firstError = fieldsOf(group).find(field => errors[field.name])
    if (!firstError) return

    const element = document.getElementById(`${INSURANCE_FIELD_PREFIX}${firstError.name}`)
    if (!element) return
    if (document.activeElement !== element) {
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [submitAttempt, errors, errorCount, group, activeTab])

  return (
    <form
      className="sn-form"
      noValidate
      onSubmit={event => {
        event.preventDefault()
        onSubmit()
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
      }}
    >
      <div className="sn-dialog__body">
        {banner ? <Alert tone={banner.tone}>{banner.text}</Alert> : null}

        {errorCount > 0 ? (
          <Alert tone="error">{errorCount === 1 ? 'One field needs attention.' : `${errorCount} fields need attention.`}</Alert>
        ) : null}

        <nav className="sn-tabs" aria-label="Insurance form tabs">
          <div className="sn-tabs__list" role="tablist">
            <button
              type="button"
              role="tab"
              id="ins-tab-info"
              aria-controls="ins-panel-info"
              aria-selected={activeTab === 'info'}
              className={`sn-tabs__tab${activeTab === 'info' ? ' sn-tabs__tab--active' : ''}`}
              onClick={() => selectTab('info')}
            >
              Info
            </button>
            <button
              type="button"
              role="tab"
              id="ins-tab-billing-rules"
              aria-controls="ins-panel-billing-rules"
              aria-selected={activeTab === 'billing-rules'}
              className={`sn-tabs__tab${activeTab === 'billing-rules' ? ' sn-tabs__tab--active' : ''}`}
              onClick={() => selectTab('billing-rules')}
            >
              Billing Rules
            </button>
          </div>
        </nav>

        <div
          className="insurance-form-tabpanel"
          role="tabpanel"
          id="ins-panel-info"
          aria-labelledby="ins-tab-info"
          hidden={activeTab !== 'info'}
        >
          {sections.map(section => (
            <FormSection key={section.key} id={section.key} idPrefix="ins-section" title={section.title || 'Plan details'} count={errorsIn(section)}>
              <FormGrid columns={3}>
                {visibleFields(section.fields, values).map(field => (
                  <InsuranceFormField
                    key={field.name}
                    field={withCurrentValue(field, values?.[field.name])}
                    value={values?.[field.name]}
                    error={errors?.[field.name]}
                    onChange={onChange}
                    onBlur={onBlur}
                    disabled={saving || loading}
                  />
                ))}
              </FormGrid>
            </FormSection>
          ))}
        </div>

        <div
          className="insurance-form-tabpanel"
          role="tabpanel"
          id="ins-panel-billing-rules"
          aria-labelledby="ins-tab-billing-rules"
          hidden={activeTab !== 'billing-rules'}
        >
          <BillingRulesPanel
            insuranceId={values?.id}
            practiceId={values?.practiceId}
            createdBy={values?.createdBy}
            updatedBy={values?.updatedBy}
            enabled={activeTab === 'billing-rules'}
            disabled={saving || loading}
          />
        </div>
      </div>

      <footer className="sn-dialog__foot">
        <div className="me-auto d-flex align-items-center">{dirty ? <Pill tone="warn">Unsaved changes</Pill> : null}</div>

        <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onReset} disabled={saving || !dirty}>
          Reset
        </button>
        <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving || loading}>
          {saving ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
              Saving…
            </>
          ) : (
            <>{mode === 'create' ? 'Add plan' : 'Save changes'}</>
          )}
        </button>
      </footer>
    </form>
  )
}
