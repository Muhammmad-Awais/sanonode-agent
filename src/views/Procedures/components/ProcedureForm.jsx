import { useEffect, useRef } from 'react'

import { Alert, Field, FormGrid, FormSection, Pill } from '../../../components/sn'
import { FORM_FIELDS, FORM_SECTIONS } from '../constants'

export const PROCEDURE_FIELD_PREFIX = 'proc-field-'

/**
 * Procedure form — two sections, two columns, the Patients field styling.
 *   Procedure details: Code* · Charges* · Units · Description* (full width)
 *   Default modifiers: Modifier 1–4
 * Footer: Marked as active · Reset · Cancel · Save.
 */
export default function ProcedureForm({ mode, values, errors, onChange, onBlur, onSubmit, onCancel, onReset, saving, loading, banner, dirty, submitAttempt = 0 }) {
  const errorCount = Object.keys(errors || {}).filter(name => Boolean(errors[name])).length
  const errorsIn = section => section.fields.filter(field => errors?.[field.name]).length

  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt) return
    handledAttempt.current = submitAttempt
    if (!errorCount) return
    const first = FORM_FIELDS.find(field => errors[field.name])
    const element = first ? document.getElementById(`${PROCEDURE_FIELD_PREFIX}${first.name}`) : null
    if (element && document.activeElement !== element) {
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [submitAttempt, errors, errorCount])

  const busy = saving || loading

  return (
    <form
      className="sn-form proc-form"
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
        {errorCount > 0 ? <Alert tone="error">{errorCount === 1 ? 'One field needs attention.' : `${errorCount} fields need attention.`}</Alert> : null}

        {FORM_SECTIONS.map(section => (
          <FormSection key={section.key} id={section.key} idPrefix="proc-section" title={section.title} count={errorsIn(section)}>
            <FormGrid columns={section.key === 'modifiers' ? 4 : 2}>
              {section.fields.map(field => (
                <Field key={field.name} idPrefix={PROCEDURE_FIELD_PREFIX} field={field} value={values?.[field.name]} error={errors?.[field.name]} onChange={onChange} onBlur={onBlur} disabled={busy} />
              ))}
            </FormGrid>
          </FormSection>
        ))}
      </div>

      <footer className="sn-dialog__foot">
        <div className="me-auto d-flex align-items-center gap-3">
          <Field idPrefix={PROCEDURE_FIELD_PREFIX} field={{ name: 'active', type: 'checkbox', checkLabel: 'Marked as active' }} value={values?.active !== false} onChange={onChange} disabled={busy} />
          {dirty ? <Pill tone="warn">Unsaved changes</Pill> : null}
        </div>
        <button type="button" className="btn btn-outline-light" onClick={onReset} disabled={saving || !dirty}>
          Reset
        </button>
        <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {saving ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
              Saving…
            </>
          ) : mode === 'create' ? (
            'Add procedure'
          ) : (
            'Save changes'
          )}
        </button>
      </footer>
    </form>
  )
}
