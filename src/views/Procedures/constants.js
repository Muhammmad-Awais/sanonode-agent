/**
 * Procedures — constants. Paths are relative to the API base (`/api` is in the
 * base URL, as for Claims / Diagnosis). Every id on this screen starts with `proc-`.
 */
export const ENDPOINTS = Object.freeze({
  list: '/Procedures/GetProceduresList', // GET
  byId: '/Procedures/getProceduresById', // GET ?id=
  save: '/Procedures/AddProcedures' // POST Procedures (id 0 = new, id > 0 = edit)
})

export const LIMITS = Object.freeze({
  CODE_MAX: 10,
  DESCRIPTION_MAX: 250,
  MODIFIER_MAX: 2,
  CHARGES_MAX: 999999,
  CHARGES_DECIMALS: 2,
  UNITS_MAX: 999,
  ID_MAX: 2147483647
})

export const STATUS_OPTIONS = Object.freeze([
  { value: 'all', label: 'All procedures' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' }
])

const modifier = n => ({ name: `modifier${n}`, label: `Modifier ${n}`, type: 'text', maxLength: LIMITS.MODIFIER_MAX, alphanumeric: true, uppercase: true, autoComplete: 'off' })

/** The form: two sections, two columns each (Patients styling via the shared Field). */
export const FORM_SECTIONS = Object.freeze([
  {
    key: 'details',
    title: 'Procedure details',
    fields: [
      { name: 'code', label: 'Code', type: 'text', required: true, maxLength: LIMITS.CODE_MAX, placeholder: 'e.g. 99213', autoComplete: 'off' },
      { name: 'charges', label: 'Charges', type: 'number', required: true, min: 0, max: LIMITS.CHARGES_MAX, step: 0.01, placeholder: '0.00' },
      { name: 'units', label: 'Units', type: 'number', min: 0, max: LIMITS.UNITS_MAX, step: 1, placeholder: '1' },
      { name: 'description', label: 'Description', type: 'textarea', required: true, rows: 3, maxLength: LIMITS.DESCRIPTION_MAX, wide: true }
    ]
  },
  {
    key: 'modifiers',
    title: 'Default modifiers',
    fields: [modifier(1), modifier(2), modifier(3), modifier(4)]
  }
])

export const FORM_FIELDS = Object.freeze(FORM_SECTIONS.flatMap(section => section.fields))
