import React from 'react'
import { ClinicalNoteModal as FormBuilderPreviewModal } from '../FormBuilder/index.jsx'

/**
 * Clinical-note wrapper around FormBuilder's patient-preview renderer.
 * Keeping one renderer ensures field controls, conditional logic, validation,
 * print layout, and patient details stay visually consistent with Form Preview.
 */
export function ClinicalNoteModal(props) {
  return <FormBuilderPreviewModal {...props} />
}

export default ClinicalNoteModal
