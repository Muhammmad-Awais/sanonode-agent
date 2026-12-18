import React, { useState, useRef } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'react-feather'
import formBuilderApi from './FormBuilder/formBuilderApi.js'
import clinicalNotesApi from './ClinicalNotes/clinicalNotesApi.js'
import './FormBuilder/form-builder.css'
import '../ClinicalNotes/form-builder.css'

const ClinicalNoteModal = ({ form, patient, formDate, initialAnswers = {}, initialRepeatEntries = {}, readOnly = false, onSaveClinicalNote, onClose }) => {
  const [answers, setAnswers] = useState(initialAnswers)
  const [repeatEntries, setRepeatEntries] = useState(initialRepeatEntries)
  const [isLoading, setIsLoading] = useState(false)
  const [errors, setErrors] = useState([])
  const [expandedSections, setExpandedSections] = useState(new Set())

  const modalRef = useRef(null)

  const validateForm = () => {
    const fieldErrors = []

    function traverse(fields, path = '') {
      fields.forEach(field => {
        if (field.type === 'section' && field.repeatable) {
          if (repeatEntries[field.id] && repeatEntries[field.id].length > 0) {
            repeatEntries[field.id].forEach((entry, index) => {
              traverse(field.children, `${path}.${field.id}.${index}`)
            })
          }
          return
        }
        if (field.type === 'section' && !field.repeatable) {
          traverse(field.children, `${path}.${field.id}`)
          return
        }
        if (field.type === 'multiColumnRow') {
          traverse(field.children, `${path}.${field.id}`)
          return
        }
        if (field.required && !readOnly) {
          const value = answers[field.id]\n          if (!value || value === '' || (Array.isArray(value) && value.length === 0)) {
            fieldErrors.push(`The field "${field.label || field.name || field.id}" is required.`)\n          }
        }
      })
    }

    if (form?.fields) {
      traverse(form.fields)
    }

    setErrors(fieldErrors)
    return fieldErrors.length === 0
  }

  const renderField = (field, path = '') => {
    const fieldId = field.id || field.name
    const error = errors.find(err => err.includes(fieldId))

    switch (field.type) {
      case 'text':
      case 'email':
      case 'phone':
        return (
          <div key={fieldId} className="fb-form-group">
            <label className="fb-form-label">
              {field.label || field.name}
              {field.required && !readOnly && <span className="required-indicator"> *</span>}
            </label>
            <input
              type={field.type === 'email' ? 'email' : 'text'}
              className={`fb-input ${error ? 'error' : ''}`}
              value={answers[fieldId] || ''}
              onChange={(e) => setAnswers({...answers, [fieldId]: e.target.value})}
              disabled={readOnly}
              placeholder={field.placeholder}
            />
            {error && <div className="field-error">{error}</div>}
          </div>
        )

      case 'textarea':
        return (
          <div key={fieldId} className="fb-form-group">
            <label className="fb-form-label">
              {field.label || field.name}
              {field.required && !readOnly && <span className="required-indicator"> *</span>}
            </label>
            <textarea
              className={`fb-input ${error ? 'error' : ''}`}
              value={answers[fieldId] || ''}
              onChange={(e) => setAnswers({...answers, [fieldId]: e.target.value})}
              disabled={readOnly}
              placeholder={field.placeholder}
              rows={3}
            />
            {error && <div className="field-error">{error}</div>}
          </div>
        )

      case 'select':
        return (
          <div key={fieldId} className="fb-form-group">
            <label className="fb-form-label">
              {field.label || field.name}
              {field.required && !readOnly && <span className="required-indicator"> *</span>}
            </label>
            <select
              className={`fb-input ${error ? 'error' : ''}`}
              value={answers[fieldId] || ''}
              onChange={(e) => setAnswers({...answers, [fieldId]: e.target.value})}
              disabled={readOnly}
            >
              <option value="">Select...</option>
              {field.options?.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
            {error && <div className="field-error">{error}</div>}
          </div>
        )

      case 'checkbox':
        return (
          <div key={fieldId} className="fb-form-group">
            <label className="fb-checkbox-label">
              <input
                type="checkbox"
                checked={answers[fieldId] || false}
                onChange={(e) => setAnswers({...answers, [fieldId]: e.target.checked})}
                disabled={readOnly}
              />
              <span className="checkbox-text">{field.label || field.name}</span>
            </label>
          </div>
        )

      case 'section':
        if (field.repeatable) {
          return (
            <div key={fieldId} className="fb-repeatable-section">
              <div className="section-header">
                <h4>{field.label || field.name}</h4>
                {!readOnly && (
                  <button
                    type="button"
                    className="fb-button fb-button--small fb-button--outline"
                    onClick={() => {
                      const newEntries = [...(repeatEntries[fieldId] || [])]
                      newEntries.push({ id: Date.now(), values: {} })
                      setRepeatEntries({...repeatEntries, [fieldId]: newEntries})
                    }}
                  >
                    <Plus size={14} /> Add Entry
                  </button>
                )}
              </div>
              {(repeatEntries[fieldId] || []).map((entry, index) => (
                <div key={entry.id} className="repeatable-entry">
                  <div className="entry-header">
                    <span>Entry {index + 1}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        className="fb-button fb-button--quiet"
                        onClick={() => {
                          const newEntries = (repeatEntries[fieldId] || []).filter(e => e.id !== entry.id)
                          setRepeatEntries({...repeatEntries, [fieldId]: newEntries})
                        }}
                      >/test-image.././src/views/ClinicalNotes/clinical-notes.css 3>&1 | head -30</span>
                    )}
                  </div>
                  <div className="entry-content">
                    {field.children?.map(subField => renderField(subField, `${path}.${fieldId}.${index}`))}
                  </div>
                </div>
              ))}
            </div>
          )
        } else {
          return (
            <div key={fieldId} className="fb-section">
              <button
                type="button"
                className="section-header-btn"
                onClick={() => {
                  const newExpanded = new Set(expandedSections)
                  if (newExpanded.has(fieldId)) {
                    newExpanded.delete(fieldId)
                  } else {
                    newExpanded.add(fieldId)
                  }
                  setExpandedSections(newExpanded)
                }}
              >
                <span className="section-title">{field.label || field.name}</span>
                {expandedSections.has(fieldId) ? (
                  <ChevronUp size={16} />
                ) : (
                  <ChevronDown size={16} />
                )}
              </button>
              {expandedSections.has(fieldId) && (
                <div className="section-content">
                  {field.children?.map(subField => renderField(subField, `${path}.${fieldId}`))}
                </div>
              )}
            </div>
          )
        }

      case 'multiColumnRow':
        return (
          <div key={fieldId} className="fb-multi-column-row">
            <div className="row-header">
              <h4>{field.label || field.name}</h4>
            </div>
            <div className="row-content">
              {field.children?.map(subField => renderField(subField, `${path}.${fieldId}`))}
            </div>
          </div>
        )

      default:
        return null
    }
  }

  const handleSave = async () => {
    if (!validateForm()) {
      return
    }

    setIsLoading(true)
    setErrors([])

    try {
      const allAnswers = clinicalNotesApi.buildClinicalNoteAnswers(form, answers, repeatEntries)
      const savedNote = await clinicalNotesApi.createClinicalNote({
        patientId: patient.id,
        form,
        formDate,
        answers: allAnswers,
      })

      if (onSaveClinicalNote) {
        onSaveClinicalNote(savedNote)
      }

      notify(`Clinical note saved successfully for ${patient.fullName || patient.firstName + ' ' + patient.lastName}`)
    } catch (error) {
      setErrors([error.message || 'Failed to save clinical note'])
      notify(error.message || 'Failed to save clinical note')
    } finally {
      setIsLoading(false)
    }
  }

  const notify = (message) => {
    console.log('Notification:', message)
  }

  return (
    <div
      className="cn-modal-backdrop"
      ref={modalRef}
      onClick={(e) => {
        if (e.target === modalRef.current) onClose()
      }}
    >
      <div className="cn-modal cn-clinical-note-modal">
        <header className="cn-modal-header">
          <div>
            <h2>{form?.name || 'Clinical Note'}</h2>
            <p>Patient: {patient?.fullName || patient?.firstName + ' ' + patient?.lastName} | Date: {formDate}</p>
          </div>
          <button
            className="fb-icon-button"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </header>

        <div className="cn-modal-body">
          {errors.length > 0 && (
            <div className="error-summary">
              <h4>Please fix the following errors:</h4>
              <ul>
                {errors.map((error, index) => (
                  <li key={index}>{error}</li>
                ))}
              </ul>
            </div>
          )}

          {form?.fields?.map(field => renderField(field))}
        </div>

        <footer className="cn-modal-footer">
          <button
            type="button"
            className="fb-button fb-button--quiet"
            onClick={onClose}
            disabled={isLoading}
          >
            Cancel
          </button>
          {!readOnly && (
            <button
              type="button"
              className="fb-button fb-button--primary"
              onClick={handleSave}
              disabled={isLoading}
            >
              {isLoading ? 'Saving...' : 'Save Note'}
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

export { ClinicalNoteModal }