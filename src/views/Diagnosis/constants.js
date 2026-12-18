/**
 * Diagnosis — constants.
 * ----------------------------------------------------------------------------
 * Paths are relative to the API base (`/api` is part of the base URL, exactly
 * as for Claims / Insurance). Every id on this screen starts with `dx-`.
 */
export const ENDPOINTS = Object.freeze({
  list: '/Diagnosis/getDiagnosis', // GET
  search: '/Diagnosis/SearchDiagnosis', // GET ?Code=&Description=
  byPatient: '/Diagnosis/GetDiagnosisbypatientId', // GET ?patientId=
  byId: '/Diagnosis/getDiagnosisById', // GET ?Id=
  save: '/Diagnosis/AddEditDiagnosis' // POST Diagnosis (id 0 = new)
})

export const LIMITS = Object.freeze({
  CODE_MAX: 10,
  NAME_MAX: 100,
  SHORT_MAX: 60,
  DESCRIPTION_MAX: 250,
  ID_MAX: 2147483647
})

/** The form, one section, two columns (Patients styling via the shared Field). */
export const FORM_FIELDS = Object.freeze([
  { name: 'code', label: 'Code', type: 'text', required: true, maxLength: LIMITS.CODE_MAX, placeholder: 'e.g. J06.9', autoComplete: 'off' },
  { name: 'name', label: 'Diagnosis Name', type: 'text', required: true, maxLength: LIMITS.NAME_MAX, autoComplete: 'off' },
  { name: 'shortDescription', label: 'Short Description', type: 'text', maxLength: LIMITS.SHORT_MAX, autoComplete: 'off' },
  { name: 'description', label: 'Description', type: 'textarea', required: true, rows: 3, maxLength: LIMITS.DESCRIPTION_MAX, wide: true }
])
