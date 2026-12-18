import { ENCOUNTER_TEMPLATES, ENCOUNTER_TEMPLATE_FIELDS } from './encounterTemplates.js'

// Real saved forms come from the Form Builder API; do not seed example records.
export const FORM_LIBRARY = []

// Only the encounter workflow starters are offered in the Templates filter.
export const FORM_TEMPLATES = ENCOUNTER_TEMPLATES.map(template => ({ ...template }))

export const FIELD_LIBRARY = [
  { type: 'displayText', label: 'Text / Note', description: 'Static label, instructions or colored note — no answer', group: 'Essentials', icon: 'AlignLeft' },
  {
    type: 'shortText',
    label: 'Short text',
    description: 'Names, IDs or one-line answers',
    group: 'Essentials',
    icon: 'Type'
  },
  {
    type: 'longText',
    label: 'Long text',
    description: 'Notes or detailed responses',
    group: 'Essentials',
    icon: 'AlignLeft'
  },
  {
    type: 'singleChoice',
    label: 'Single choice',
    description: 'Choose one from a list',
    group: 'Essentials',
    icon: 'List'
  },
  {
    type: 'multiChoice',
    label: 'Multiple choice',
    description: 'Choose one or more options',
    group: 'Essentials',
    icon: 'CheckSquare'
  },
  {
    type: 'date',
    label: 'Date / time',
    description: 'Calendar or time response',
    group: 'Essentials',
    icon: 'Calendar'
  },
  {
    type: 'number',
    label: 'Number',
    description: 'Numeric response with bounds',
    group: 'Essentials',
    icon: 'Hash'
  },
  {
    type: 'vitalTemperature',
    label: 'Temperature',
    description: 'Body temperature with unit and usual range',
    group: 'Vitals & measurements',
    icon: 'Thermometer'
  },
  {
    type: 'vitalPulse',
    label: 'Pulse rate',
    description: 'Heart / pulse rate in beats per minute',
    group: 'Vitals & measurements',
    icon: 'Heart'
  },
  {
    type: 'vitalRespiratoryRate',
    label: 'Respiratory rate',
    description: 'Breaths per minute',
    group: 'Vitals & measurements',
    icon: 'Wind'
  },
  {
    type: 'vitalSystolicBP',
    label: 'Systolic BP',
    description: 'Top blood-pressure number (mmHg)',
    group: 'Vitals & measurements',
    icon: 'Activity'
  },
  {
    type: 'vitalDiastolicBP',
    label: 'Diastolic BP',
    description: 'Bottom blood-pressure number (mmHg)',
    group: 'Vitals & measurements',
    icon: 'Activity'
  },
  {
    type: 'vitalOxygenSaturation',
    label: 'Oxygen saturation (SpO₂)',
    description: 'Oxygen saturation percentage',
    group: 'Vitals & measurements',
    icon: 'Percent'
  },
  {
    type: 'vitalBloodGlucose',
    label: 'Blood glucose',
    description: 'Blood sugar with unit and usual range',
    group: 'Vitals & measurements',
    icon: 'Droplet'
  },
  {
    type: 'vitalHeight',
    label: 'Height',
    description: 'Height for BMI / BSA formulas',
    group: 'Vitals & measurements',
    icon: 'Maximize2'
  },
  {
    type: 'vitalWeight',
    label: 'Weight',
    description: 'Weight for BMI / BSA formulas',
    group: 'Vitals & measurements',
    icon: 'Package'
  },
  {
    type: 'vitalBloodPressure',
    label: 'Blood pressure (BP)',
    description: 'Systolic + diastolic side by side',
    group: 'Vitals & measurements',
    icon: 'Activity'
  },
  {
    type: 'vitalPainScore',
    label: 'Pain score (0–10)',
    description: 'Pain rating from 0 to 10',
    group: 'Vitals & measurements',
    icon: 'BarChart2'
  },
  {
    type: 'yesNo',
    label: 'Yes / no',
    description: 'A clear binary answer',
    group: 'Essentials',
    icon: 'ToggleLeft'
  },
  {
    type: 'dropdown',
    label: 'Dropdown',
    description: 'Choose one from a compact menu',
    group: 'Essentials',
    icon: 'ChevronDown'
  },
  {
    type: 'radio',
    label: 'Radio buttons',
    description: 'Show all single-choice answers',
    group: 'Essentials',
    icon: 'Circle'
  },
  {
    type: 'checkbox',
    label: 'Checkboxes',
    description: 'Select one or more answers',
    group: 'Essentials',
    icon: 'CheckSquare'
  },
  {
    type: 'email',
    label: 'Email',
    description: 'Validate an email address',
    group: 'Contact & demographics',
    icon: 'Mail'
  },
  {
    type: 'phone',
    label: 'Phone number',
    description: 'Capture a formatted phone number',
    group: 'Contact & demographics',
    icon: 'Phone'
  },
  {
    type: 'address',
    label: 'Address',
    description: 'Collect a structured mailing address',
    group: 'Contact & demographics',
    icon: 'MapPin'
  },
  {
    type: 'zipCode',
    label: 'ZIP code',
    description: 'US ZIP code — length set in Field Settings',
    group: 'Contact & demographics',
    icon: 'MapPin'
  },
  {
    type: 'usState',
    label: 'US state',
    description: 'Search and select one of the 50 US states',
    group: 'Contact & demographics',
    icon: 'Map'
  },
  {
    type: 'dateOfBirth',
    label: 'Date of birth',
    description: 'Patient date of birth with no-future-date validation',
    group: 'Contact & demographics',
    icon: 'Calendar'
  },
  {
    type: 'dateTime',
    label: 'Date & time',
    description: 'Capture a complete appointment time',
    group: 'Scheduling',
    icon: 'Clock'
  },
  {
    type: 'time',
    label: 'Time',
    description: 'Capture a time without a date',
    group: 'Scheduling',
    icon: 'Clock'
  },
  {
    type: 'formulaBmi',
    label: 'BMI formula',
    description: 'Auto BMI from weight + height fields',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'formulaMap',
    label: 'MAP formula',
    description: 'Mean arterial pressure from systolic + diastolic',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'formulaPulsePressure',
    label: 'Pulse pressure formula',
    description: 'Systolic − diastolic',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'formulaBsa',
    label: 'BSA formula',
    description: 'Body surface area (Mosteller) from height + weight',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'formulaTempFToC',
    label: 'Temperature °F → °C',
    description: 'Convert a temperature field from °F to °C',
    group: 'Formulas',
    icon: 'Thermometer'
  },
  {
    type: 'formulaTempCToF',
    label: 'Temperature °C → °F',
    description: 'Convert a temperature field from °C to °F',
    group: 'Formulas',
    icon: 'Thermometer'
  },
  {
    type: 'formulaKgToLb',
    label: 'Weight kg → lb',
    description: 'Convert a weight field from kg to lb',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'formulaLbToKg',
    label: 'Weight lb → kg',
    description: 'Convert a weight field from lb to kg',
    group: 'Formulas',
    icon: 'Hash'
  },
  {
    type: 'medicineSection',
    label: 'Medicines section',
    description: 'Ready-made full medicines section (name, dose, route, frequency…)',
    group: 'Clinical & compliance',
    icon: 'Layers'
  },
  {
    type: 'diagnosisSection',
    label: 'Diagnosis (ICD-10) section',
    description: 'Ready-made diagnosis section with ICD-10 code search',
    group: 'Clinical & compliance',
    icon: 'Layers'
  },
  {
    type: 'icd10Code',
    label: 'ICD-10 code',
    description: 'Search and select an ICD-10 diagnosis code',
    group: 'Clinical & compliance',
    icon: 'Search'
  },
  {
    type: 'newClaim',
    label: 'New claim',
    description: 'Place a New claim button; its action will be added later',
    group: 'Layout',
    icon: 'PlusCircle'
  },
  {
    type: 'statusPrinted',
    label: 'Printed',
    description: 'Form status: Printed',
    group: 'Status flags',
    icon: 'Print'
  },
  {
    type: 'statusFiled',
    label: 'Filed',
    description: 'Form status: Filed',
    group: 'Status flags',
    icon: 'FileText'
  },
  {
    type: 'statusReady',
    label: 'Ready',
    description: 'Form status: Ready',
    group: 'Status flags',
    icon: 'CheckCircle'
  },
  {
    type: 'statusInactive',
    label: 'Inactive',
    description: 'Form status: Inactive (soft-deletes form from library)',
    group: 'Status flags',
    icon: 'XCircle'
  },
  {
    type: 'statusAuditReady',
    label: 'Audit ready',
    description: 'Form status: Audit ready (signed)',
    group: 'Status flags',
    icon: 'Shield'
  },
  {
    type: 'statusLocked',
    label: 'Lock',
    description: 'Form status: Locked (read-only after this)',
    group: 'Status flags',
    icon: 'Lock'
  },
  {
    type: 'section',
    label: 'Section heading',
    description: 'Break a long form into steps',
    group: 'Layout',
    icon: 'Layers'
  },
  {
    type: 'signature',
    label: 'Signature',
    description: 'Capture an e-signature and consent',
    group: 'Clinical & compliance',
    icon: 'Edit3'
  },
  {
    type: 'file',
    label: 'File upload',
    description: 'Request a document or image',
    group: 'Clinical & compliance',
    icon: 'UploadCloud'
  },
  {
    type: 'score',
    label: 'Score / scale',
    description: 'Map a response to a score',
    group: 'Clinical & compliance',
    icon: 'BarChart2'
  },
  {
    type: 'bodyDiagram',
    label: 'Body diagram',
    description: 'Let patients mark a body location',
    group: 'Clinical & compliance',
    icon: 'Activity'
  },
  {
    type: 'table',
    label: 'Table / matrix',
    description: 'Capture repeated row-and-column answers',
    group: 'Clinical & compliance',
    icon: 'Grid'
  },
  {
    type: 'repeatGroup',
    label: 'Repeat group',
    description: 'Repeat a set of questions as needed',
    group: 'Layout',
    icon: 'Repeat'
  },
  {
    type: 'multiColumnRow',
    label: 'Multi-column row',
    description: 'Flexible row with 1, 2, or 3 columns',
    group: 'Layout',
    icon: 'LayoutGrid'
  },
  {
    type: 'consent',
    label: 'Consent acknowledgement',
    description: 'Capture acknowledgement with audit evidence',
    group: 'Clinical & compliance',
    icon: 'Shield'
  },
  {
    type: 'calculated',
    label: 'Calculated value',
    description: 'Compute a read-only result from answers',
    group: 'Logic & automation',
    icon: 'Hash'
  },
  {
    type: 'hidden',
    label: 'Hidden value',
    description: 'Store a non-visible workflow value',
    group: 'Logic & automation',
    icon: 'EyeOff'
  }
]

// The 50 US states (DC and territories are not states).
export const US_STATES = [
  { name: 'Alabama', code: 'AL' },
  { name: 'Alaska', code: 'AK' },
  { name: 'Arizona', code: 'AZ' },
  { name: 'Arkansas', code: 'AR' },
  { name: 'California', code: 'CA' },
  { name: 'Colorado', code: 'CO' },
  { name: 'Connecticut', code: 'CT' },
  { name: 'Delaware', code: 'DE' },
  { name: 'Florida', code: 'FL' },
  { name: 'Georgia', code: 'GA' },
  { name: 'Hawaii', code: 'HI' },
  { name: 'Idaho', code: 'ID' },
  { name: 'Illinois', code: 'IL' },
  { name: 'Indiana', code: 'IN' },
  { name: 'Iowa', code: 'IA' },
  { name: 'Kansas', code: 'KS' },
  { name: 'Kentucky', code: 'KY' },
  { name: 'Louisiana', code: 'LA' },
  { name: 'Maine', code: 'ME' },
  { name: 'Maryland', code: 'MD' },
  { name: 'Massachusetts', code: 'MA' },
  { name: 'Michigan', code: 'MI' },
  { name: 'Minnesota', code: 'MN' },
  { name: 'Mississippi', code: 'MS' },
  { name: 'Missouri', code: 'MO' },
  { name: 'Montana', code: 'MT' },
  { name: 'Nebraska', code: 'NE' },
  { name: 'Nevada', code: 'NV' },
  { name: 'New Hampshire', code: 'NH' },
  { name: 'New Jersey', code: 'NJ' },
  { name: 'New Mexico', code: 'NM' },
  { name: 'New York', code: 'NY' },
  { name: 'North Carolina', code: 'NC' },
  { name: 'North Dakota', code: 'ND' },
  { name: 'Ohio', code: 'OH' },
  { name: 'Oklahoma', code: 'OK' },
  { name: 'Oregon', code: 'OR' },
  { name: 'Pennsylvania', code: 'PA' },
  { name: 'Rhode Island', code: 'RI' },
  { name: 'South Carolina', code: 'SC' },
  { name: 'South Dakota', code: 'SD' },
  { name: 'Tennessee', code: 'TN' },
  { name: 'Texas', code: 'TX' },
  { name: 'Utah', code: 'UT' },
  { name: 'Vermont', code: 'VT' },
  { name: 'Virginia', code: 'VA' },
  { name: 'Washington', code: 'WA' },
  { name: 'West Virginia', code: 'WV' },
  { name: 'Wisconsin', code: 'WI' },
  { name: 'Wyoming', code: 'WY' },
]


// Common ICD-10 codes for quick search. Full ICD-10 has ~70,000 codes, so the
// picker also accepts any valid ICD-10 code format typed manually.
export const ICD10_COMMON = [
  { code: 'A09', description: 'Infectious gastroenteritis and colitis, unspecified' },
  { code: 'B34.9', description: 'Viral infection, unspecified' },
  { code: 'E11.9', description: 'Type 2 diabetes mellitus without complications' },
  { code: 'E10.9', description: 'Type 1 diabetes mellitus without complications' },
  { code: 'E78.5', description: 'Hyperlipidemia, unspecified' },
  { code: 'E03.9', description: 'Hypothyroidism, unspecified' },
  { code: 'E66.3', description: 'Overweight' },
  { code: 'F32.9', description: 'Major depressive disorder, single episode, unspecified' },
  { code: 'F41.1', description: 'Generalized anxiety disorder' },
  { code: 'G43.909', description: 'Migraine, unspecified' },
  { code: 'G47.00', description: 'Insomnia, unspecified' },
  { code: 'I10', description: 'Essential (primary) hypertension' },
  { code: 'I25.9', description: 'Chronic ischemic heart disease, unspecified' },
  { code: 'J06.9', description: 'Acute upper respiratory infection, unspecified' },
  { code: 'J18.9', description: 'Pneumonia, unspecified organism' },
  { code: 'J20.9', description: 'Acute bronchitis, unspecified' },
  { code: 'J30.9', description: 'Allergic rhinitis, unspecified' },
  { code: 'J45.909', description: 'Unspecified asthma, uncomplicated' },
  { code: 'K21.9', description: 'Gastro-esophageal reflux disease without esophagitis' },
  { code: 'K52.9', description: 'Noninfective gastroenteritis and colitis, unspecified' },
  { code: 'K59.00', description: 'Constipation, unspecified' },
  { code: 'L30.9', description: 'Dermatitis, unspecified' },
  { code: 'M17.9', description: 'Osteoarthritis of knee, unspecified' },
  { code: 'M54.5', description: 'Low back pain' },
  { code: 'M79.3', description: 'Panniculitis, unspecified' },
  { code: 'N39.0', description: 'Urinary tract infection, site not specified' },
  { code: 'R05.9', description: 'Cough, unspecified' },
  { code: 'R07.9', description: 'Chest pain, unspecified' },
  { code: 'R10.9', description: 'Unspecified abdominal pain' },
  { code: 'R11.2', description: 'Nausea with vomiting, unspecified' },
  { code: 'R19.7', description: 'Diarrhea, unspecified' },
  { code: 'R42', description: 'Dizziness and giddiness' },
  { code: 'R50.9', description: 'Fever, unspecified' },
  { code: 'R51.9', description: 'Headache, unspecified' },
  { code: 'R53.83', description: 'Other fatigue' },
  { code: 'Z00.00', description: 'General adult medical examination without abnormal findings' },
]

export const FIELD_TYPE_LABELS = {
  displayText: 'Text / Note',
  newClaim: 'New claim',
  statusPrinted: 'Printed',
  statusFiled: 'Filed',
  statusReady: 'Ready',
  statusInactive: 'Inactive',
  statusAuditReady: 'Audit ready',
  statusLocked: 'Lock',
  medicineSection: 'Medicines section',
  diagnosisSection: 'Diagnosis (ICD-10) section',
  icd10Code: 'ICD-10 code',
  vitalTemperature: 'Temperature',
  vitalPulse: 'Pulse rate',
  vitalRespiratoryRate: 'Respiratory rate',
  vitalSystolicBP: 'Systolic BP',
  vitalDiastolicBP: 'Diastolic BP',
  vitalOxygenSaturation: 'Oxygen saturation (SpO₂)',
  vitalBloodGlucose: 'Blood glucose',
  vitalHeight: 'Height',
  vitalWeight: 'Weight',
  vitalBloodPressure: 'Blood pressure (BP)',
  vitalPainScore: 'Pain score (0–10)',
  formulaBmi: 'BMI formula',
  formulaMap: 'MAP formula',
  formulaPulsePressure: 'Pulse pressure formula',
  formulaBsa: 'BSA formula',
  formulaTempFToC: 'Temperature °F → °C',
  formulaTempCToF: 'Temperature °C → °F',
  formulaKgToLb: 'Weight kg → lb',
  formulaLbToKg: 'Weight lb → kg',
  shortText: 'Short text',
  longText: 'Long text',
  singleChoice: 'Single choice',
  multiChoice: 'Multiple choice',
  date: 'Date / time',
  number: 'Number',
  yesNo: 'Yes / no',
  dropdown: 'Dropdown',
  radio: 'Radio buttons',
  checkbox: 'Checkboxes',
  email: 'Email',
  phone: 'Phone number',
  address: 'Address',
  zipCode: 'ZIP code',
  usState: 'US state',
  dateOfBirth: 'Date of birth',
  dateTime: 'Date & time',
  time: 'Time',
  section: 'Section heading',
  signature: 'Signature',
  file: 'File upload',
  score: 'Score / scale',
  bodyDiagram: 'Body diagram',
  table: 'Table / matrix',
  repeatGroup: 'Repeat group',
  multiColumnRow: 'Multi-column row',
  consent: 'Consent acknowledgement',
  calculated: 'Calculated value',
  hidden: 'Hidden value'
}

// New forms start empty. Template fields are only added when selected explicitly.
export const INITIAL_FIELDS = []
export const TEMPLATE_FIELDS = { ...ENCOUNTER_TEMPLATE_FIELDS }

const countTemplateQuestions = fields => fields.reduce((count, field) => (
  count + (field.type === 'section' || field.type === 'multiColumnRow'
    ? countTemplateQuestions(field.children || [])
    : 1)
), 0)
FORM_TEMPLATES.forEach(template => {
  template.items = countTemplateQuestions(TEMPLATE_FIELDS[template.id] || [])
})

export const SURFACE_TABS = [
  { id: 'build', label: 'Build', icon: 'Layout' },
  { id: 'logic', label: 'Logic', icon: 'GitBranch', count: 4 },
  { id: 'mapping', label: 'Mapping', icon: 'Database', count: 16 },
  { id: 'distribution', label: 'Distribution', icon: 'Send' },
  { id: 'submissions', label: 'Submissions', icon: 'Inbox', count: 1284 }
]

// Sidebar pages (from SidebarMenu.jsx) — offered as the "open this page" target
// for the New claim button's Field Settings.
export const SIDEBAR_PAGES = [
  { id: 'dashboard', name: 'Dashboard', path: '/dashboard' },
  { id: 'patients', name: 'Patients', path: '/patients' },
  { id: 'scheduler', name: 'Scheduler', path: '/scheduler' },
  { id: 'insurance', name: 'Insurance', path: '/insurance' },
  { id: 'form-builder', name: 'Form Builder', path: '/form-builder' },
]

// Maps each sidebar page id to its real JSX component.
// Paths are relative to this file (src/views/FormBuilder/data.js),
// so each target lives one level up in src/views/.
export const PAGE_COMPONENTS = {
  dashboard: () => import('../Dashboard/index.jsx'),
  patients: () => import('../Patients/index.jsx'),
  scheduler: () => import('../Scheduler/index.jsx'),
  insurance: () => import('../Insurance/index.jsx'),
  'form-builder': () => import('./index.jsx'),
}

export const FORM_STATUS_FILTERS = ['All forms', 'Drafts', 'Published', 'Archived', 'Templates']

export const METADATA_DEFAULTS = {
  version: '2.4',
  status: 'Draft',
  canonical: 'https://forms.sanonode.example/questionnaire/adult-intake',
  subjectType: 'Patient',
  language: 'en-US',
  purpose: 'Collect baseline information before a new patient visit.',
  supportedLanguages: ['English (US)', 'Spanish (US)'],
  signatureRequired: true,
  pdfEnabled: true,
  publicLink: false,
  portalDelivery: true,
  staffDelivery: true,
  reminderEnabled: true
}
