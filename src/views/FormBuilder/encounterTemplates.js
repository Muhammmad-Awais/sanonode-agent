// Editable documentation starters. These fields do not themselves submit orders,
// connect devices, generate AI, sign notes, or make clinical/billing decisions.
const question = (prefix, id, type, label, extra = {}) => {
  const key = `${prefix}-${id}`
  return { id: key, key, type, label, help: '', required: false, repeatable: false,
    mapping: `QuestionnaireResponse.item[${key}]`, mappingCode: key, ...extra }
}
const group = (prefix, id, label, children) => ({
  id: `${prefix}-section-${id}`, key: `${prefix}-section-${id}`, type: 'section', label,
  help: '', required: false, repeatable: false, accordion: true,
  accordionDefaultOpen: true, children,
})
const build = (prefix, sections) => sections.map(([id, label, rows]) => group(prefix, id, label,
  rows.map(([fieldId, type, title, extra]) => question(prefix, fieldId, type, title, extra))))
const choice = options => ({ options })

export const ENCOUNTER_TEMPLATES = [
  { id: 'template-encounter-chart', name: 'Encounter Chart', description: 'Structured clinical encounter note with assessment, plan and instructions.', accent: 'teal', icon: 'FileText' },
  { id: 'template-vitals-measurements', name: 'Vitals and Measurements', description: 'Record vital signs, measurements and BMI for a clinical encounter.', accent: 'violet', icon: 'Activity' },
  { id: 'template-clinical-orders', name: 'Orders', description: 'Document requested orders, order sets, routing and follow-up.', accent: 'amber', icon: 'Clipboard' },
  { id: 'template-results-review', name: 'Results Review', description: 'Document result review, acknowledgement, patient notification and follow-up.', accent: 'teal', icon: 'CheckCircle' },
  { id: 'template-clinical-decision-support', name: 'Clinical Decision Support', description: 'Record alerts, care gaps, evidence and clinician override rationale.', accent: 'violet', icon: 'AlertTriangle' },
  { id: 'template-procedures-injections', name: 'Procedures and Injections', description: 'Document consent, procedure, administration and supplies.', accent: 'amber', icon: 'Activity' },
  { id: 'template-ambient-documentation', name: 'Ambient Documentation', description: 'Record consent, source references and clinician review of a draft note.', accent: 'teal', icon: 'Mic' },
  { id: 'template-signing-cosigning', name: 'Signing and Cosigning', description: 'Document signature, cosign, addendum and amendment details.', accent: 'violet', icon: 'Edit3' },
  { id: 'template-superbill-charge-capture', name: 'Superbill / Charge Capture', description: 'Document diagnoses, services, modifiers and billing review.', accent: 'amber', icon: 'FileText' },
]

export const ENCOUNTER_TEMPLATE_FIELDS = {
  'template-encounter-chart': build('encounter', [
    ['visit', 'Encounter information', [
      ['date', 'date', 'Encounter date'], ['visit-type', 'singleChoice', 'Note template or visit type', choice(['SOAP', 'History and physical', 'Progress note', 'Procedure note', 'Well-child visit', 'Annual wellness visit', 'Behavioral health', 'Other'])],
      ['reason', 'longText', 'Chief complaint / reason for visit'], ['hpi', 'longText', 'History of present illness']]],
    ['history', 'History', [
      ['ros', 'longText', 'Review of systems'], ['pmh', 'longText', 'Past medical and surgical history'], ['medications', 'longText', 'Current medications'], ['allergies', 'longText', 'Allergies and reactions'], ['family-social', 'longText', 'Family and social history']]],
    ['findings', 'Findings and assessment', [
      ['exam', 'longText', 'Physical examination / mental status examination'], ['assessment', 'longText', 'Assessment and diagnoses'], ['risk', 'longText', 'Risk, safety or relevant screening findings']]],
    ['plan', 'Plan and follow-up', [
      ['plan', 'longText', 'Treatment plan'], ['orders', 'longText', 'Orders requested / discussed'], ['instructions', 'longText', 'Patient instructions and education'], ['followup', 'longText', 'Follow-up and return precautions']]],
  ]),
  'template-vitals-measurements': build('measurement', [
    ['context', 'Measurement context', [
      ['date', 'dateTime', 'Measurement date and time'], ['source', 'singleChoice', 'Measurement source', choice(['Manual', 'Device', 'Patient reported', 'Other'])], ['device', 'shortText', 'Device name / identifier, if applicable'], ['context', 'longText', 'Position, site and measurement context']]],
    ['vitals', 'Vital signs', [
      ['temperature', 'vitalTemperature', 'Temperature', { unit: '°F' }], ['pulse', 'vitalPulse', 'Pulse', { unit: 'bpm' }], ['respiratory-rate', 'vitalRespiratoryRate', 'Respiratory rate', { unit: 'breaths/min' }],
      ['systolic', 'vitalSystolicBP', 'Systolic blood pressure', { unit: 'mmHg' }], ['diastolic', 'vitalDiastolicBP', 'Diastolic blood pressure', { unit: 'mmHg' }], ['spo2', 'vitalOxygenSaturation', 'Oxygen saturation', { unit: '%' }], ['pain', 'vitalPainScore', 'Pain score', { unit: '/10' }]]],
    ['growth', 'Growth and measurements', [
      ['height', 'vitalHeight', 'Height (cm)', { unit: 'cm' }], ['weight', 'vitalWeight', 'Weight (kg)', { unit: 'kg' }],
      ['bmi', 'calculated', 'BMI', { help: 'Calculated from weight in kg and height in cm. Confirm units before use.', calculationPreset: 'bmi', calcSources: { weight: 'measurement-weight', height: 'measurement-height' }, calculation: '', resultUnit: 'kg/m²', decimalPlaces: 1 }],
      ['head-circumference', 'number', 'Head circumference (cm), if applicable'], ['pediatric-percentiles', 'longText', 'Pediatric growth percentiles and reference source, if applicable'], ['flags', 'longText', 'Abnormal findings, repeat measurements and clinician review']]],
  ]),
  'template-clinical-orders': build('order', [
    ['request', 'Order request', [
      ['type', 'singleChoice', 'Order type', choice(['Laboratory', 'Imaging', 'Referral', 'DME', 'Procedure', 'Immunization', 'Other'])], ['description', 'longText', 'Requested service, test or item'], ['order-set', 'shortText', 'Order set name, if used'], ['indication', 'longText', 'Clinical indication / relevant diagnoses'], ['priority', 'singleChoice', 'Priority', choice(['Routine', 'Urgent', 'Stat', 'Other'])]]],
    ['details', 'Order details and routing', [
      ['details', 'longText', 'Specimen, body site, laterality, instructions or other details'], ['destination', 'shortText', 'Performing laboratory, facility, specialty or supplier'], ['requested-date', 'date', 'Requested date'], ['ordering-clinician', 'shortText', 'Ordering clinician'], ['routing', 'longText', 'Result recipient / routing instructions'], ['interface-id', 'shortText', 'External order / interface reference, if available'], ['status', 'singleChoice', 'Order status', choice(['Draft', 'Requested', 'Sent', 'Completed', 'Cancelled', 'Unknown'])]]],
  ]),
  'template-results-review': build('result', [
    ['result', 'Result details', [
      ['test', 'shortText', 'Test or result name'], ['result-date', 'dateTime', 'Result date and time'], ['value', 'shortText', 'Result value and units'], ['reference-range', 'shortText', 'Reference range / laboratory interpretation'], ['abnormal', 'singleChoice', 'Result flag', choice(['Normal', 'Abnormal', 'Critical', 'Unknown'])], ['source', 'shortText', 'Result source / external reference']]],
    ['review', 'Review and communication', [
      ['interpretation', 'longText', 'Clinician interpretation and comparison with prior results'], ['acknowledged-by', 'shortText', 'Reviewed / acknowledged by'], ['acknowledged-at', 'dateTime', 'Review / acknowledgement time'], ['notification', 'singleChoice', 'Patient notification status', choice(['Not yet notified', 'Notified', 'Attempted', 'Not applicable'])], ['notification-details', 'longText', 'Notification date, method and response'], ['followup', 'longText', 'Follow-up actions and responsible person']]],
  ]),
  'template-clinical-decision-support': build('cds', [
    ['prompt', 'Alert or care-gap prompt', [
      ['category', 'singleChoice', 'Prompt category', choice(['Safety alert', 'Care gap', 'Preventive reminder', 'Other'])], ['prompt', 'longText', 'Alert / care gap and relevant patient context'], ['source', 'shortText', 'Source or guideline title'], ['source-link', 'shortText', 'Evidence link or reference'], ['source-version', 'shortText', 'Source version / date'], ['review-date', 'dateTime', 'Review date and time']]],
    ['action', 'Clinician response', [
      ['decision', 'singleChoice', 'Decision', choice(['Accepted', 'Overridden', 'Deferred', 'Not applicable', 'Other'])], ['action', 'longText', 'Action taken / follow-up'], ['reason', 'longText', 'Override or deferral reason, if applicable'], ['reviewer', 'shortText', 'Reviewing clinician']]],
  ]),
  'template-procedures-injections': build('procedure', [
    ['consent', 'Procedure and consent', [
      ['name', 'shortText', 'Procedure / injection name'], ['indication', 'longText', 'Indication and assessment'], ['consent-status', 'singleChoice', 'Consent status', choice(['Obtained', 'Declined', 'Not obtained', 'Not applicable'])], ['consent-details', 'longText', 'Consent discussion, risks, benefits and alternatives'], ['date', 'dateTime', 'Procedure / administration date and time'], ['clinician', 'shortText', 'Performing clinician']]],
    ['administration', 'Administration details', [
      ['site', 'shortText', 'Site and laterality'], ['route-dose', 'shortText', 'Route, dose and units, if applicable'], ['product', 'shortText', 'Product / medication name'], ['manufacturer', 'shortText', 'Manufacturer'], ['lot', 'shortText', 'Lot / batch number'], ['expiry', 'date', 'Expiration date'], ['technique', 'longText', 'Procedure / technique and findings'], ['response', 'longText', 'Patient response, complications and aftercare'], ['supplies', 'longText', 'Supplies used and charge details']]],
  ]),
  'template-ambient-documentation': build('ambient', [
    ['consent', 'Consent and session', [
      ['consent-status', 'singleChoice', 'Ambient recording / processing consent status', choice(['Obtained', 'Declined', 'Withdrawn', 'Not obtained'])], ['consent-details', 'longText', 'Consent discussion, method and applicable policy'], ['consent-at', 'dateTime', 'Consent date and time'], ['participants', 'longText', 'Participants and session context'], ['source', 'shortText', 'Source / transcript reference (secure link or identifier)']]],
    ['draft', 'Draft and clinician review', [
      ['summary', 'longText', 'Source-linked summary or draft note'], ['references', 'longText', 'Source references supporting summary'], ['edits', 'longText', 'Clinician edits, corrections and verification'], ['reviewer', 'shortText', 'Reviewing clinician'], ['review-status', 'singleChoice', 'Review status', choice(['Draft', 'Reviewed', 'Needs correction', 'Signed in clinical record'])], ['review-date', 'dateTime', 'Review date and time']]],
  ]),
  'template-signing-cosigning': build('signing', [
    ['status', 'Signing and supervision', [
      ['document', 'shortText', 'Note / document reference'], ['author', 'shortText', 'Author name and role'], ['status', 'singleChoice', 'Document status', choice(['Draft', 'Pending signature', 'Signed', 'Pending cosign', 'Cosigned', 'Locked'])], ['signature', 'signature', 'Author signature / acknowledgement'], ['signed-at', 'dateTime', 'Author signature date and time'], ['supervisor', 'shortText', 'Supervising / cosigning clinician'], ['cosign', 'signature', 'Cosigner acknowledgement'], ['cosigned-at', 'dateTime', 'Cosign date and time'], ['supervision', 'longText', 'Supervision / attestation details']]],
    ['revision', 'Addendum or amendment', [
      ['change-type', 'singleChoice', 'Change type', choice(['None', 'Addendum', 'Amendment', 'Correction'])], ['reason', 'longText', 'Reason for addendum / amendment'], ['text', 'longText', 'Addendum / amendment text'], ['reference', 'shortText', 'Original document or revision reference'], ['changed-by', 'shortText', 'Change author'], ['changed-at', 'dateTime', 'Change date and time']]],
  ]),
  'template-superbill-charge-capture': build('charge', [
    ['encounter', 'Encounter and documentation', [
      ['date', 'date', 'Service date'], ['clinician', 'shortText', 'Rendering clinician'], ['place', 'shortText', 'Place of service'], ['documentation', 'longText', 'Documentation supporting services, medical necessity and E/M level'], ['missing', 'longText', 'Documentation gaps / follow-up']]],
    ['coding', 'Codes and billing review', [
      ['diagnoses', 'longText', 'ICD diagnosis codes and descriptions'], ['procedures', 'longText', 'CPT / HCPCS codes, descriptions and units'], ['pairing', 'longText', 'Service-to-diagnosis pairing'], ['modifiers', 'shortText', 'Modifiers'], ['em-level', 'shortText', 'Proposed E/M level (clinician / coder review)'], ['rationale', 'longText', 'E/M selection rationale and supporting documentation'], ['reviewer', 'shortText', 'Billing / coding reviewer'], ['review-status', 'singleChoice', 'Review status', choice(['Draft', 'Needs documentation', 'Ready for review', 'Reviewed'])]]],
  ]),
}
