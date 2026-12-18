export const ENDPOINTS = Object.freeze({
  list: '/Insurance/GetInsuranceList',
  byId: '/Insurance/GetInsuranceById',
  add: '/Insurance/AddInsurance',
  delete: '/Insurance/deleteInsurance'
})

export const BILLING_RULE_ENDPOINTS = Object.freeze({
  addEdit: '/BillingRules/AddEditBillingRule',
  byId: '/BillingRules/GetBillingRuleById',
  list: '/BillingRules/GetBillingRules',
  search: '/BillingRules/SearchBillingRules',
  delete: '/BillingRules/DeleteBillingRule'
})

export const LIMITS = Object.freeze({

  NAME_MIN_LENGTH: 2,
  NAME_MAX: 60,

  CODE_MAX: 20,

  EMAIL_MAX: 254,

  URL_MAX: 200,

  ADDRESS_MAX: 200,
  CITY_MAX: 60,
  ZIP_PATTERN: /^\d{5}$/,
  ZIP_MAX: 5,

  PHONE_DIGITS: 10,

  COPAY_MAX: 1000000,
  COPAY_DECIMALS: 2
})

const SHAPE = Object.freeze({

  name: /^[A-Za-z0-9\s'&.,()/+-]*$/,

  code: /^[A-Za-z0-9-]*$/,

  noSpace: /^\S*$/,

  zip: /^\d{0,5}$/,

  money: /^\d*(\.\d{0,2})?$/
})

const opt = (...values) => Object.freeze(values.map(value => ({ value, label: value })))

import { OPTIONS as PATIENT_OPTIONS } from '../Patients/constants'

export const OPTIONS = Object.freeze({
  state: PATIENT_OPTIONS.state,

  insuranceType: opt(
    'Commercial',
    'Medicare',
    'Medicaid',
    'Medicare Advantage',
    'TRICARE',
    'VA',
    'Workers Compensation',
    'Auto / Liability',
    'Self-pay',
    'Other'
  ),

  programType: opt(
    'HMO',
    'PPO',
    'POS',
    'EPO',
    'Indemnity',
    'Managed Medicaid',
    'Medicare Advantage',
    'Other'
  ),

  /* Claim Filing Indicator Codes (837 SBR09). The CODE is what is saved. */
  payerTypeCode: Object.freeze([
    { value: 'CI', label: 'CI – Commercial Insurance Co.' },
    { value: 'HM', label: 'HM – Health Maintenance Organization (HMO)' },
    { value: 'BL', label: 'BL – Blue Cross/Blue Shield' },
    { value: 'MB', label: 'MB – Medicare Part A / Part B' },
    { value: 'MC', label: 'MC – Medicaid' },
    { value: 'MP', label: 'MP – Medicare Primary' },
    { value: 'ZZ', label: "ZZ – Mutually Defined / Other / Self-Pay / Auto / Workers' Compensation" }
  ])
})

const F = (name, label, type, extra = {}) => ({ name, label, type, ...extra })

export const FIELD_GROUPS = Object.freeze([
  {
    key: 'insurance',
    label: 'Insurance',
    icon: 'shield',
    sections: [
      {
        key: 'plan',
        title: 'Plan & payer',
        fields: [
          F('name', 'Plan Name', 'text', {
            required: true,
            half: true,
            maxLength: LIMITS.NAME_MAX,
            shape: SHAPE.name,
            blockedHint: 'A plan name takes letters, digits, spaces and punctuation.',
            placeholder: 'Gold PPO 500'
          }),
          F('payer', 'Payer', 'text', {
            required: true,
            half: true,
            maxLength: LIMITS.NAME_MAX,
            shape: SHAPE.name,
            blockedHint: 'A payer name takes letters, digits, spaces and punctuation.',
            placeholder: 'Aetna',
          }),
          F('payerId', 'Payer ID', 'text', {
            required: true,
            half: true,
            maxLength: LIMITS.CODE_MAX,
            shape: SHAPE.code,
            blockedHint: 'A payer ID is letters, digits and hyphens only.',
          }),
          F('payerTypeCode', 'Payer Type', 'select', {
            half: true,
            options: OPTIONS.payerTypeCode,
            placeholder: 'Select a claim filing indicator'
          }),
          F('procedureCode', 'Procedure Code', 'text', {
            half: true,
            maxLength: LIMITS.CODE_MAX,
            shape: SHAPE.code,
            blockedHint: 'A procedure code is letters, digits and hyphens only.'
          }),
          F('payerProgram', 'Payer Program', 'text', {
            half: true,
            maxLength: LIMITS.NAME_MAX,
            shape: SHAPE.name,
            blockedHint: 'A program name takes letters, digits, spaces and punctuation.',
          })
        ]
      },
      {
        key: 'contact',
        title: 'Payer contact',
        fields: [
          // `tel` gets the phone mask implicitly (see components/sn/masks.js);
          // the value that reaches insuranceHelpers is still plain digits.
          F('phoneNo', 'Phone Number', 'tel', { half: true, mask: 'phone', placeholder: '(412) 555-0142' }),
          F('faxNo', 'Fax Number', 'tel', { half: true, mask: 'phone', placeholder: '(412) 555-0143' }),
          F('email', 'Email Address', 'email', {
            half: true,
            maxLength: LIMITS.EMAIL_MAX,
            shape: SHAPE.noSpace,
            blockedHint: 'An email address cannot contain a space.'
          }),
          F('webSite', 'Website', 'text', {
            half: true,
            maxLength: LIMITS.URL_MAX,
            shape: SHAPE.noSpace,
            blockedHint: 'A web address cannot contain a space.',
            placeholder: 'https://www.aetna.com',
          })
        ]
      },
      {
        key: 'address',
        title: 'Payer address',
        fields: [
          /* Expandable: starts one line tall, grows with the text, and can
             also be dragged taller. Spans the full row like every textarea. */
          F('address', 'Address Line', 'textarea', {
            rows: 1,
            autoGrow: true,
            maxLength: LIMITS.ADDRESS_MAX,
            placeholder: '151 Farmington Ave, Suite 200'
          }),
          F('city', 'City', 'text', { half: true, maxLength: LIMITS.CITY_MAX }),
          F('state', 'State', 'select', { half: true, options: OPTIONS.state, placeholder: 'Select a state' }),
          F('zipcode', 'ZIP Code', 'text', {
            half: true,
            maxLength: LIMITS.ZIP_MAX,
            mask: 'zip5',
            placeholder: '06156'
          })
        ]
      },
      {
        key: 'billing',
        title: 'Billing & program',
        fields: [
          F('copay', 'Copay', 'text', {
            half: true,
            maxLength: 12,
            shape: SHAPE.money,
            blockedHint: `A copay is an amount: digits, and at most ${LIMITS.COPAY_DECIMALS} decimal places.`,
            placeholder: '25.00',
          }),
          F('programType', 'Program Type', 'select', {
            half: true,
            options: OPTIONS.programType,
            placeholder: 'Select a program type'
          })
        ]
      }
    ]
  }
])

export const EMPTY_INSURANCE = Object.freeze({
  id: 0,
  payer: '',
  payerProgram: '',
  procedureCode: '',
  createdBy: '',
  updatedBy: '',
  inactive: false,
  practiceId: 0,
  name: '',
  payerId: '',
  phoneNo: '',
  payerTypeCode: '',
  faxNo: '',
  email: '',
  webSite: '',
  address: '',
  city: '',
  state: '',
  copay: '',
  zipcode: '',
  programType: '',
  insuranceType: '',
  active: true
})

export const PASSTHROUGH_FIELDS = Object.freeze([
  'createdBy',
  'updatedBy',
  'practiceId'
])

export function fieldsOf(group) {
  if (!group) return []
  if (Array.isArray(group.fields)) return group.fields
  return (group.sections || []).flatMap(section => section.fields || [])
}

export const FIELD_BY_NAME = Object.freeze(
  FIELD_GROUPS.reduce((map, group) => {
    for (const field of fieldsOf(group)) map[field.name] = field
    return map
  }, {})
)

export const LIST_COLUMNS = Object.freeze([
  { key: 'name', label: 'Plan' },
  { key: 'payer', label: 'Payer' },
  { key: 'type', label: 'Type' },
  { key: 'copay', label: 'Copay' },
  { key: 'status', label: 'Status' }
])
