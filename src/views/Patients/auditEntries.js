/**
 * auditEntries.js — GET /Patient/{id}/audit-history ka data report ke liye
 * samajhne ki jagah.
 * Path: src/views/Patients/auditEntries.js
 * ============================================================================
 * Response shape (asli):
 *
 *   { items: [ {
 *       id, operation: 'register' | 'update' | ...,
 *       actorUserId, actorUsername, changedAt, correlationId,
 *       changes: {                     // register
 *         created: true,
 *         patient: { ...full patient... },
 *         ssnSupplied: true
 *       } | {                          // update
 *         before: { ...patient... },
 *         after:  { ...patient... },
 *         ssnChanged: false
 *       }
 *   } ], page, pageSize, total }
 *
 * Pehle report mein `item.field` / `item.oldValue` jaisi keys dhoondhi ja rahi
 * thin — response mein woh nahi hain, is liye poora section khaali aa raha tha.
 * Ab `before`/`after` ka asli diff nikalta hai.
 *
 * Privacy: `ssn` ko value ke sath kabhi print nahi karte — sirf "changed" ya
 * "not changed" (audit report bhi ek sharing artifact hai).
 * ============================================================================
 */

const MAX_VALUE = 240

/* Ye fields kabhi value ke sath print nahi hote — sirf "changed" ka ishara.
   Audit report bhi share hoti hai; SSN us mein nahi jani chahiye. */
const MASKED_FIELDS = new Set(['ssn', 'password', 'token', 'identityFront', 'identityBack', 'photoBase64'])
const isMaskedField = field => {
  const leaf = String(field || '').split('.').pop()
  return MASKED_FIELDS.has(leaf)
}
const maskedText = value => (value === null || value === undefined || value === '' ? '—' : '•••• (hidden)')

/* Value → ek line ka text. Objects/arrays JSON mein, bohat lamba ho to cut. */
function valueText(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (Array.isArray(value)) return value.length ? JSON.stringify(value) : '—'
  if (typeof value === 'object') {
    const json = JSON.stringify(value)
    return json === '{}' ? '—' : json.length > MAX_VALUE ? `${json.slice(0, MAX_VALUE)}…` : json
  }
  const text = String(value)
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text
}

/* Do objects ka farq — nested objects (address, flags) aik level andar. */
export function diffObjects(before = {}, after = {}) {
  const changes = []
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})])
  for (const key of [...keys].sort()) {
    const oldValue = before ? before[key] : undefined
    const newValue = after ? after[key] : undefined
    const bothObjects = oldValue && newValue && typeof oldValue === 'object' && typeof newValue === 'object'
      && !Array.isArray(oldValue) && !Array.isArray(newValue)

    if (bothObjects) {
      const nestedKeys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)])
      for (const nested of [...nestedKeys].sort()) {
        const a = oldValue[nested]
        const b = newValue[nested]
        if (JSON.stringify(a) === JSON.stringify(b)) continue
        const nestedField = `${key}.${nested}`
        const masked = isMaskedField(nestedField)
        changes.push({ field: nestedField, from: masked ? maskedText(a) : valueText(a), to: masked ? maskedText(b) : valueText(b) })
      }
      continue
    }

    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue
    const masked = isMaskedField(key)
    changes.push({ field: key, from: masked ? maskedText(oldValue) : valueText(oldValue), to: masked ? maskedText(newValue) : valueText(newValue) })
  }
  return changes
}

const OPERATION_LABEL = {
  register: 'Registered',
  update: 'Updated',
  delete: 'Deleted',
  merge: 'Merged',
  sign: 'Signed',
  view: 'Viewed'
}

/* Ek audit item → { line, detail } — report ki table ke liye. */
export function auditRow(item, index = 0) {
  const source = item && typeof item === 'object' ? item : {}
  const changes = source.changes && typeof source.changes === 'object' ? source.changes : {}
  const operation = String(source.operation || 'change')

  let summary = ''
  let rows = []

  if (changes.before || changes.after) {
    rows = diffObjects(changes.before, changes.after)
    summary = rows.length
      ? `${rows.length} field${rows.length === 1 ? '' : 's'} changed: ${rows.slice(0, 4).map(change => change.field).join(', ')}${rows.length > 4 ? '…' : ''}`
      : 'Submitted with no field changes'
    /* SSN: value kabhi nahi, sirf flag. */
    if (changes.ssnChanged) summary += ' · SSN changed'
  } else if (changes.patient) {
    const patient = changes.patient
    const name = [patient.legalFirstName, patient.legalLastName].filter(Boolean).join(' ')
    summary = `${changes.created === false ? 'Registration record' : 'Patient registered'}${name ? ` — ${name}` : ''}`
    rows = Object.entries(patient)
      .map(([key, value]) => ({ field: key, from: '—', to: isMaskedField(key) ? maskedText(value) : valueText(value) }))
    if (changes.ssnSupplied) summary += ' · SSN supplied'
  } else {
    rows = Object.entries(changes).map(([key, value]) => ({ field: key, from: '—', to: valueText(value) }))
    summary = rows.length ? rows.map(row => row.field).join(', ') : '—'
  }

  return {
    index: index + 1,
    id: source.id ?? '',
    operation,
    operationLabel: OPERATION_LABEL[operation] || operation,
    when: String(source.changedAt || ''),
    actor: source.actorUsername || (source.actorUserId ? `User #${source.actorUserId}` : '—'),
    correlationId: String(source.correlationId || ''),
    summary,
    rows
  }
}

/* Poora response → report ke liye entries + totals. */
export function auditEntries(history) {
  const list = Array.isArray(history) ? history : []
  const entries = list.map((item, index) => auditRow(item, index))
  /* Sab se naya pehle (server purana-pehla bhejta hai). */
  entries.sort((a, b) => String(b.when).localeCompare(String(a.when)))
  return {
    entries,
    total: entries.length,
    fieldChanges: entries.reduce((sum, entry) => sum + entry.rows.length, 0),
    actors: [...new Set(entries.map(entry => entry.actor).filter(actor => actor && actor !== '—'))]
  }
}

/* Report ke liye safe text (HTML escape ke sath use hota hai). */
export const auditValueText = valueText
