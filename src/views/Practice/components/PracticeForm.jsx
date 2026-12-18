import { useMemo, useRef, useState } from 'react'

import { AccordionSection, Alert, Field, FormGrid, Pill } from '../../../components/sn'
import { useFacilityOptions } from '../../../query/hooks/usePractices'
import { LIMITS } from '../constants'
import { FORM_GROUPS } from '../constants'

export const PRACTICE_FIELD_PREFIX = 'prc-field-'

function buildSections() {
  return [
    ...FORM_GROUPS.map(group => ({
      key: group.key,
      title: group.title,
      fields: group.fields,
      kind: 'fields'
    }))
  ]
}

/* The read-only "Record" accordion (ids, created/updated audit) was removed:
   the form shows only the editable sections, in create and edit alike. */
function sectionsFor() {
  return buildSections()
}

export default function PracticeForm({
  mode = 'create',
  record = null,
  values,
  errors,
  openSections,
  onSectionToggle,
  onChange,
  onBlur,
  onSubmit,
  onCancel,
  saving,
  dirty = false
}) {
  const committed = mode === 'edit'
  const practiceId = Number(record?.id ?? values?.id) || 0
  const facilities = useFacilityOptions(practiceId)

  /* Service Location is a select over the practice's facilities. A stored
     value that is not in the list is kept as an extra option, never dropped. */
  const sections = useMemo(() => {
    const current = String(values?.serviceLocation || '').trim()
    const options = facilities.options.some(option => option.value === current) || !current
      ? facilities.options
      : [{ value: current, label: current }, ...facilities.options]
    return sectionsFor().map(section => ({
      ...section,
      fields: section.fields.map(field =>
        field.name === 'serviceLocation'
          ? { ...field, options, placeholder: facilities.isLoading ? 'Loading service locations…' : options.length ? 'Select a service location' : 'No facilities for this practice' }
          : field
      )
    }))
  }, [facilities.options, facilities.isLoading, values?.serviceLocation])

  const [logoError, setLogoError] = useState('')
  const logoInputRef = useRef(null)
  const logo = String(values?.practiceLogo || '')

  const [dragging, setDragging] = useState(false)
  const [logoMeta, setLogoMeta] = useState(null) // { name, size } of the last picked file

  const acceptFile = file => {
    if (!file) return
    if (!/^image\/(png|jpe?g|svg\+xml|webp)$/i.test(file.type)) {
      setLogoError('Use a PNG, JPG, SVG or WebP image.')
      return
    }
    if (file.size > LIMITS.LOGO_MAX_BYTES) {
      setLogoError(`The logo must be ${Math.round(LIMITS.LOGO_MAX_BYTES / 1024)} KB or smaller.`)
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setLogoError('')
      setLogoMeta({ name: file.name, size: file.size })
      onChange?.('practiceLogo', String(reader.result || ''))
    }
    reader.onerror = () => setLogoError('The image could not be read. Try another file.')
    reader.readAsDataURL(file)
  }

  const pickLogo = event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    acceptFile(file)
  }
  const onDrop = event => {
    event.preventDefault()
    setDragging(false)
    if (saving) return
    acceptFile(event.dataTransfer?.files?.[0])
  }
  const onDragOver = event => { event.preventDefault(); if (!dragging && !saving) setDragging(true) }
  const onDragLeave = event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }
  const clearLogo = () => { setLogoError(''); setLogoMeta(null); onChange?.('practiceLogo', '') }
  const logoKb = logoMeta ? Math.max(1, Math.round(logoMeta.size / 1024)) : logo ? Math.max(1, Math.round((logo.length * 3) / 4 / 1024)) : 0
  const logoPct = Math.min(100, Math.round((logoKb * 1024 / LIMITS.LOGO_MAX_BYTES) * 100))

  const errorCounts = useMemo(() => {
    const counts = {}
    for (const section of sections) {
      counts[section.key] = (section.fields || []).reduce((total, field) => total + (errors?.[field.name] ? 1 : 0), 0)
    }
    return counts
  }, [errors, sections])

  const totalErrors = useMemo(() => Object.keys(errors || {}).filter(name => Boolean(errors[name])).length, [errors])

  return (
    <form
      className="sn-form"
      noValidate
      onSubmit={event => {
        event.preventDefault()
        onSubmit?.()
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
      }}
    >
      <div className="sn-dialog__body">
        {/* Practice logo — drag-and-drop card; stored as a data URL in `practiceLogo`. */}
        <div
          className={`prc-dropzone${dragging ? ' is-dragging' : ''}${logo ? ' has-logo' : ''}${logoError ? ' has-error' : ''}`}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragEnter={onDragOver}
          onDragLeave={onDragLeave}
        >
          <button
            type="button"
            className="prc-dropzone__preview"
            onClick={() => logoInputRef.current?.click()}
            disabled={saving}
            aria-label={logo ? 'Change practice logo' : 'Upload practice logo'}
            title={logo ? 'Change logo' : 'Upload logo'}
          >
            {logo ? <img src={logo} alt="" /> : <span className="prc-dropzone__initial">{String(values?.practiceName || 'P').trim().charAt(0).toUpperCase()}</span>}
            <span className="prc-dropzone__camera" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
            </span>
          </button>

          <div className="prc-dropzone__body">
            <div className="prc-dropzone__title-row">
              <span className="sn-field__label">Practice logo</span>
              <span className="prc-dropzone__badge">{logo ? 'Set' : 'Optional'}</span>
            </div>
            {logo ? (
              <>
                <p className="prc-dropzone__text">
                  <strong>{logoMeta?.name || 'Current logo'}</strong> · {logoKb} KB
                </p>
                <div className="prc-dropzone__meter" aria-hidden="true"><span style={{ width: `${logoPct}%` }} /></div>
                <p className="prc-dropzone__hint">{logoPct}% of the {Math.round(LIMITS.LOGO_MAX_BYTES / 1024)} KB limit · shown in the top bar and on printed documents.</p>
              </>
            ) : (
              <>
                <p className="prc-dropzone__text">
                  <strong>Drag &amp; drop</strong> an image here, or <button type="button" className="prc-dropzone__link" onClick={() => logoInputRef.current?.click()} disabled={saving}>browse</button>
                </p>
                <p className="prc-dropzone__hint">PNG, JPG, SVG or WebP · up to {Math.round(LIMITS.LOGO_MAX_BYTES / 1024)} KB · square images look best.</p>
              </>
            )}
            <div className="prc-dropzone__actions">
              <button type="button" className="btn btn-outline-light btn-sm" onClick={() => logoInputRef.current?.click()} disabled={saving}>
                {logo ? 'Change logo' : 'Upload logo'}
              </button>
              {logo ? <button type="button" className="btn btn-outline-light btn-sm prc-dropzone__remove" onClick={clearLogo} disabled={saving}>Remove</button> : null}
            </div>
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={pickLogo} />
            {logoError ? <p className="sn-field__error" role="alert">{logoError}</p> : null}
          </div>
          {dragging ? <div className="prc-dropzone__overlay" aria-hidden="true">Drop to use this image</div> : null}
        </div>

        {totalErrors > 0 ? (
          <Alert tone="error">{totalErrors === 1 ? 'One field needs attention.' : `${totalErrors} fields need attention.`}</Alert>
        ) : null}

        <div className="sn-accordion">
          {sections.map((section, index) => (
            <AccordionSection
              key={section.key}
              id={section.key}
              idPrefix="prc-section"
              index={index}
              title={section.title}
              count={errorCounts[section.key] || 0}
              open={Boolean(openSections?.[section.key])}
              onToggle={() => onSectionToggle?.(section.key)}
            >
              {(
                <FormGrid>
                  {section.fields.map(field => (
                    <Field
                      key={field.name}
                      idPrefix={PRACTICE_FIELD_PREFIX}
                      field={field}
                      value={values?.[field.name]}
                      error={errors?.[field.name]}
                      onChange={onChange}
                      onBlur={name => onBlur?.(name)}
                      disabled={saving}
                    />
                  ))}
                </FormGrid>
              )}
            </AccordionSection>
          ))}
        </div>
      </div>

      <footer className="sn-dialog__foot">
        <div className="me-auto d-flex align-items-center">{dirty ? <Pill tone="warn">Unsaved changes</Pill> : null}</div>

        <button type="button" className="btn btn-outline-light" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
              {committed ? 'Saving…' : 'Creating…'}
            </>
          ) : (
            <>{committed ? 'Save changes' : 'Create practice'}</>
          )}
        </button>
      </footer>
    </form>
  )
}
