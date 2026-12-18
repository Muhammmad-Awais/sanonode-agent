import { useEffect, useRef } from 'react'

import { Alert, Field, FormGrid, FormSection, Pill } from '../../../components/sn'
import { FORM_FIELDS } from '../constants'
import PatientSelect from './PatientSelect'

export const DIAGNOSIS_FIELD_PREFIX = 'dx-field-'

/**
 * Diagnosis form — one section, two columns, the Patients field styling.
 *   Code* · Short Description · Description* (full width) · Patient (optional)
 * Footer: Marked as active · Reset · Cancel · Save.
 */
export default function DiagnosisForm({ mode, values, errors, onChange, onBlur, onSubmit, onCancel, onReset, saving, loading, banner, dirty, submitAttempt = 0 }) {
  const errorCount = Object.keys(errors || {}).filter(name => Boolean(errors[name])).length

  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt) return
    handledAttempt.current = submitAttempt
    if (!errorCount) return
    const first = FORM_FIELDS.find(field => errors[field.name])
    const element = first ? document.getElementById(`${DIAGNOSIS_FIELD_PREFIX}${first.name}`) : null
    if (element && document.activeElement !== element) {
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [submitAttempt, errors, errorCount])

  const busy = saving || loading

  return (
    <form
      className="sn-form dx-form"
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

        <FormSection id="details" idPrefix="dx-section" title="Diagnosis details" count={errorCount}>
          <FormGrid columns={2}>
            {FORM_FIELDS.map(field => (
              <Field key={field.name} idPrefix={DIAGNOSIS_FIELD_PREFIX} field={field} value={values?.[field.name]} error={errors?.[field.name]} onChange={onChange} onBlur={onBlur} disabled={busy} />
            ))}
            
          </FormGrid>
        </FormSection>
      </div>

      <footer className="sn-dialog__foot">
        <div className="me-auto d-flex align-items-center gap-3">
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
            'Add diagnosis'
          ) : (
            'Save changes'
          )}
        </button>
      </footer>
    </form>
  )
}
