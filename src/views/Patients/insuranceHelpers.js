import { LIMITS, NAME_PATTERN } from './constants'
import { toDateInput, toInt, toIso, toRawText } from './patientsHelpers'
import {
  COVERAGE_CHANGE_KEYS,
  INSURANCE_EXTRA_FIELDS,
  AUTH_FIELDS,
  AUTH_WRITE_FIELDS,
  AUTH_EXTENSION_FIELDS,
  INSURANCE_FIELDS,
  INSURANCE_WRITE_FIELDS,
  emptyAuthorization,
  emptyInsurance
} from './insuranceConstants'

const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key)
const knownRoot = (object, key) => own(object, key) && !(key === 'inactive' && object[key] == null)
const knownAuthorization = (object, key) => own(object, key) && !(['status', 'inactive'].includes(key) && object[key] == null)
const asText = value => value == null ? '' : String(value)
const bool = value => value === true || value === 1 || String(value).toLowerCase() === 'true' || value === '1'
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const copy = value => JSON.parse(JSON.stringify(value))

function arrayResponse(payload) {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return null
  if (payload.success === false || payload.isSuccess === false) return null
  for (const key of ['data', 'result', 'items', 'records']) {
    if (Array.isArray(payload[key])) return payload[key]
    if (payload[key] && typeof payload[key] === 'object') {
      for (const nested of ['data', 'result', 'items', 'records']) {
        if (Array.isArray(payload[key][nested])) return payload[key][nested]
      }
    }
  }
  return null
}

export function normalizeInsurancePlans(payload) {
  const list = arrayResponse(payload)
  if (!list) throw new Error('The payer list could not be read.')
  const byId = new Map()
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const id = toInt(item.id) || toInt(item.insuranceId)
    const payer = toRawText(item.payer ?? item.payerName)
    const payerId = toRawText(item.payerId)
    const planName = toRawText(item.name ?? item.planName)
    if (!id || !payer || payer.length > 200 || payerId.length > 200 || byId.has(id)) continue
    byId.set(id, { value: String(id), label: payer, payer, payerId, planName: planName.length <= 200 ? planName : '' })
  }
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label))
}

/* ── Coverage extras → `/PatientInsurance/save` ka `changes` ─────────────────
 *  Server ka `changes` schema swagger mein khali hai, is liye:
 *   - sirf wohi keys jati hain jo user ne badli hain (baseline se compare),
 *   - select/text khaali ho to null (explicit clear), checkbox hamesha boolean,
 *   - kuch na badla ho to null (call hi nahi karni chahiye).
 */
export function buildCoverageChanges(values = {}, baseline = {}) {
  const changes = {}
  for (const key of COVERAGE_CHANGE_KEYS) {
    const field = INSURANCE_EXTRA_FIELDS.find(item => item.name === key)
    if (!field) continue
    const normalize = value => {
      if (field.type === 'checkbox') return value === true || value === 'true' || value === 1
      return toRawText(value)
    }
    const next = normalize(values?.[key])
    const prev = normalize(baseline?.[key])
    if (next === prev) continue
    changes[key] = field.type === 'checkbox' ? next : (next === '' ? null : next)
  }
  return Object.keys(changes).length ? changes : null
}

export function normalizePatientInsuranceList(payload, patientId) {
  const list = arrayResponse(payload)
  const owner = toInt(patientId)
  if (!list || !owner) throw new Error('The patient insurance list could not be read.')
  const byId = new Map()
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('The patient insurance list could not be read.')
    const itemOwner = toInt(item.patientId)
    const id = toInt(item.id)

    if (!itemOwner || !id) throw new Error('The patient insurance list could not be read.')
    if (itemOwner !== owner) continue
    byId.set(id, {
      id,
      patientId: owner,
      insuranceId: toInt(item.insuranceId),
      planName: asText(item.planName),
      type: asText(item.type),
      inactive: item.inactive == null ? null : bool(item.inactive),
      startDate: item.startDate ?? null,
      endDate: item.endDate ?? null
    })
  }
  return [...byId.values()].sort((a, b) => {
    const priority = type => ({ primary: 0, secondary: 1, tertiary: 2 }[type.toLowerCase()] ?? 3)
    return priority(a.type) - priority(b.type) || a.type.localeCompare(b.type) || a.id - b.id
  })
}

function detailCandidate(payload, expectedId) {
  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value)) {
      if (expectedId) return value.find(item => toInt(item?.id) === expectedId) || null
      return value.length === 1 ? value[0] : null
    }
    if (!value || typeof value !== 'object') return null
    if (value.success === false || value.isSuccess === false) return null
    if (own(value, 'id')) return value
    value = value.data ?? value.result ?? null
  }
  return null
}

export function pickInsuranceDetail(payload, patientId, type, expectedId) {
  const id = toInt(expectedId)
  const owner = toInt(patientId)
  const raw = detailCandidate(payload, id)
  if (!id || !owner || !raw || toInt(raw.id) !== id || toInt(raw.patientId) !== owner ||
      !type || asText(raw.type).trim().toLowerCase() !== String(type).trim().toLowerCase()) {
    throw new Error('The requested insurance details could not be verified. Reload the list and try again.')
  }
  const picked = { id, patientId: owner }
  for (const name of INSURANCE_WRITE_FIELDS) if (own(raw, name)) picked[name] = raw[name]
  if (own(raw, 'patientAuthorization')) {
    if (Array.isArray(raw.patientAuthorization)) {
      const authorizationIds = new Set()
      picked.patientAuthorization = raw.patientAuthorization.map(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('The authorization details could not be read safely.')
        /* Round 34: authorizations load from their own endpoint, so an embedded
           row may legitimately have no id yet, or no parent link. It is still
           refused if two rows claim the same id. */
        const authorizationId = toInt(item.id)
        if (authorizationId) {
          if (authorizationIds.has(authorizationId)) {
            throw new Error('The authorization details could not be verified for this insurance record.')
          }
          authorizationIds.add(authorizationId)
        }
        const record = {}
        for (const name of AUTH_WRITE_FIELDS) if (own(item, name)) record[name] = item[name]
        return record
      })
    } else {

      picked.patientAuthorization = null
    }
  }
  return picked
}

export function normalizePatientInsuranceByType(payload, patientId, type) {
  const owner = toInt(patientId)
  const wanted = toRawText(type)
  if (!owner || !['Primary', 'Secondary', 'Other'].includes(wanted)) {
    throw new Error('The requested insurance details could not be verified.')
  }

  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value) || !value || typeof value !== 'object') break
    if (value.success === false || value.isSuccess === false) {
      throw new Error('The patient insurance response could not be read.')
    }
    if (own(value, 'id')) break
    /* Server ka list envelope `{ items: [...] }` — pehle isay unwrap nahi kiya
       jata tha, is liye har saved insurance 'could not be read' dikhti thi. */
    if (Array.isArray(value.items)) { value = value.items; break }
    if (own(value, 'data')) value = value.data
    else if (own(value, 'result')) value = value.result
    else break
  }

  const items = Array.isArray(value) ? value : (value && typeof value === 'object' && own(value, 'id') ? [value] : null)
  if (!items) throw new Error('The patient insurance response could not be read.')

  const ids = new Set()
  return items.map(item => {
    const id = toInt(item?.id)
    if (!id || ids.has(id)) throw new Error('The requested insurance details could not be verified.')
    const record = pickInsuranceDetail(item, owner, wanted, id)
    ids.add(id)
    return record
  })
}

function dateCandidates(value) {
  const raw = asText(value).trim()
  if (!raw) return []
  if (/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(raw)) {
    const date = toDateInput(raw)
    return date ? [date] : []
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw)
  if (slash) {

    const [, month, day, year] = slash
    const two = part => String(part).padStart(2, '0')
    const date = `${year}-${two(month)}-${two(day)}`
    return toDateInput(date) === date ? [date] : []
  }
  const other = toDateInput(raw)
  return other ? [other] : []
}

export function resolveInsuranceDate(value, reference) {
  const candidates = dateCandidates(value)
  const referenceCandidates = dateCandidates(reference)
  const hasValue = Boolean(asText(value).trim())
  if (!hasValue) return { value: '', unresolved: false }
  if (!candidates.length) return { value: '', unresolved: true }
  if (referenceCandidates.length === 1) {
    if (candidates.includes(referenceCandidates[0])) return { value: referenceCandidates[0], unresolved: false }
    return { value: '', unresolved: true }
  }
  return candidates.length === 1
    ? { value: candidates[0], unresolved: false }
    : { value: '', unresolved: true }
}

/** One stored authorization record → one editor row.
 *
 *  Every counter the server returns is carried across. It used to copy a fixed
 *  whitelist that `AUTH_EXTENSION_FIELDS` had been widened to, and
 *  `totalVisits` / `remainingVisits` were added to that list *after* this mapper
 *  was written — so both numbers silently fell back to the empty default and the
 *  editor showed 0 while the server held 12 and 18. Copying an explicit list is
 *  what caused it, so the list is now the record's own visit counters. */
export function authorizationRowFromRecord(record, fallbackInsuranceId = 0) {
  const id = toInt(record?.id)
  const row = emptyAuthorization(`loaded-${id}`)
  row.id = id
  row.patientInsuranceId = toInt(record?.patientInsuranceId) || toInt(fallbackInsuranceId)
  for (const name of ['authorizationNumber', 'noOfAuthorizations', 'totalVisits', 'remainingVisits', 'code']) {
    if (own(record, name)) row[name] = asText(record[name])
  }
  for (const name of ['createdDate', 'updatedDate', 'createdBy', 'updatedBy', 'practiceId']) {
    if (own(record, name)) row[name] = record[name]
  }
  /* the server spells this `authorization_type`; the editor calls it `authorizationType` */
  row.authorizationType = asText(record?.authorization_type || record?.authorizationType || '')
  row.status = own(record, 'status') ? bool(record.status) : record?.inactive !== true
  row.inactive = bool(record?.inactive)
  row.startDate = resolveInsuranceDate(record?.startDate, null).value
  row.endDate = resolveInsuranceDate(record?.endDate, null).value
  return row
}

export function normalizeInsuranceDetail(raw, listRow) {
  const values = emptyInsurance()
  values.id = toInt(raw.id)
  for (const name of INSURANCE_WRITE_FIELDS) {
    if (!own(raw, name)) continue
    if (name === 'insuranceId') values[name] = toInt(raw[name]) ? String(toInt(raw[name])) : ''
    else if (name === 'inactive') values[name] = bool(raw[name])
    else if (name === 'copay' || name === 'deductible') {
      values[name] = raw[name] == null ? '' : asText(raw[name])
    }
    else if (name !== 'startDate' && name !== 'endDate') values[name] = asText(raw[name])
  }
  let unresolvedDates = false
  for (const name of ['startDate', 'endDate']) {
    const resolved = resolveInsuranceDate(raw[name], listRow?.[name])
    values[name] = resolved.value
    unresolvedDates ||= resolved.unresolved
  }
  /* The insurance endpoint may legitimately omit `patientAuthorization` when the
     record has none — real responses do exactly that. An absent array means
     "no authorizations", not "authorizations could not be read": the editor must
     stay usable so a new row can still be added for this insurance. */
  const authKnown = true
  if (Array.isArray(raw.patientAuthorization)) {
    values.patientAuthorization = raw.patientAuthorization.map((item, index) => {
      const row = authorizationRowFromRecord(item, raw.id)
      if (!row.id) row._key = `loaded-${index}`
      if (own(item, 'startDate') || own(item, 'endDate')) {
        unresolvedDates ||= [item.startDate, item.endDate].some(value => value != null && !row.startDate && !row.endDate)
      }
      return row
    })
  }
  const dateReferences = Object.fromEntries(['startDate', 'endDate'].map(name => {
    const reference = listRow?.[name]
    const usable = typeof reference === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(reference) && toDateInput(reference) === values[name]
    return [name, usable ? reference : null]
  }))
  const missing = INSURANCE_WRITE_FIELDS.filter(name => !knownRoot(raw, name))
  if (Array.isArray(raw.patientAuthorization)) {
    for (const item of raw.patientAuthorization) {
      if (AUTH_WRITE_FIELDS.some(name => !knownAuthorization(item, name))) {
        missing.push('authorization details')
        break
      }
    }
  }
  return { values, original: { raw: copy(raw), values: copy(values), authKnown, missing, unresolvedDates, dateReferences } }
}

export function savedInsuranceMatchesDraft(raw, draft, touched = {}, beforeAuthorizationIds = []) {
  if (!raw || !draft) return false
  const equal = (name, returned, expected) => {
    if (returned === undefined) return false
    if (name === 'startDate' || name === 'endDate') {
      const resolved = resolveInsuranceDate(returned, null)
      return !resolved.unresolved && resolved.value === asText(expected)
    }
    if (name === 'totalVisits' || name === 'remainingVisits') {

      const actualText = toRawText(returned)
      const expectedText = toRawText(expected)
      if (!expectedText) return !actualText

      if (!/^\d+$/.test(expectedText)) return actualText === expectedText
      return /^\d+$/.test(actualText) && Number.isSafeInteger(Number(actualText)) && Number(actualText) === Number(expectedText)
    }
    if (['insuranceId', 'copay', 'deductible', 'noOfAuthorizations', 'code'].includes(name)) {
      if (returned === null || returned === '') return false
      return Number.isFinite(Number(returned)) && Number(returned) === Number(expected || 0)
    }
    if (['inactive', 'status'].includes(name)) {
      return returned != null && bool(returned) === Boolean(expected)
    }
    return toRawText(returned) === toRawText(expected)
  }

  for (const name of INSURANCE_WRITE_FIELDS) {

    if (touched[name] && (!own(raw, name) || !equal(name, raw[name], draft[name]))) return false
  }

  for (const draftRow of draft.patientAuthorization || []) {
    const edited = AUTH_WRITE_FIELDS.filter(name => touched[authFieldKey(draftRow._key, name)])
    if (!edited.length) continue
    if (!Array.isArray(raw.patientAuthorization)) return false
    const id = toInt(draftRow.id)
    const candidates = raw.patientAuthorization.filter(item => id
      ? toInt(item?.id) === id
      : !beforeAuthorizationIds.includes(toInt(item?.id)) && toRawText(item?.authorizationNumber) === toRawText(draftRow.authorizationNumber))
    if (candidates.length !== 1) return false
    for (const name of edited) {
      if (!own(candidates[0], name) || !equal(name, candidates[0][name], draftRow[name])) return false
    }
  }
  return true
}

/* A field carrying `kind: 'insurance'` is a field of a stored insurance record,
   not of one the user may create here. Its "required" message must name the
   missing record, not an empty control — every control on that card is owned by
   the record, so naming one of them points the user at the wrong place. */
const recordKindLabel = field => {
  if (field?.kind !== 'insurance') return ''
  const type = toRawText(field.coverageType)
  return type ? `${type} insurance` : 'Insurance'
}

function validationFor(field, value) {
  if (field.type === 'checkbox') return ''
  const text = toRawText(value)
  if (!text) {
    if (!field.required) return ''
    const record = recordKindLabel(field)
    return record ? `${record} is required for this patient. Add the insurance first.` : `${field.label} is required.`
  }
  if (field.type === 'plan') return toInt(text) ? '' : 'Select a payer.'
  if (field.type === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || toDateInput(text) !== text || text.startsWith('0000-')) {
      return `${field.label} is not a valid date.`
    }
    return ''
  }
  if (field.type === 'number') {
    if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) return `${field.label} must be a non-negative number.`
    if (field.step === '1' && (!/^\d+$/.test(text) || Number(text) > LIMITS.ID_MAX)) return `${field.label} must be a whole number from 0 to ${LIMITS.ID_MAX}.`
    if (field.step === '0.01' && !/^\d+(?:\.\d{1,2})?$/.test(text)) return `${field.label} can have at most two decimal places.`
    return ''
  }
  if (field.digits && !/^\d+$/.test(text)) return `${field.label} must contain digits only.`
  if (field.maxLength && text.length > field.maxLength) return `${field.label} must not exceed ${field.maxLength} characters.`
  if (['subsFirtName', 'subsLastName', 'guarranterName'].includes(field.name)) {
    if (text.length < LIMITS.NAME_MIN_LENGTH) return `${field.label} must be at least ${LIMITS.NAME_MIN_LENGTH} characters long.`
    if (!NAME_PATTERN.test(text)) return `${field.label} must contain letters, spaces, apostrophes or hyphens only.`
  }
  if (field.name === 'guarantorZip' && !LIMITS.ZIP_PATTERN.test(text)) return 'Enter a exact 5-digit ZIP'
  return ''
}

export const authFieldKey = (key, name) => `auth-${key}-${name}`

const todayIso = () => {
  const now = new Date()
  const pad = value => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function validateInsurance(values, records = []) {
  const errors = {}
  for (const field of INSURANCE_FIELDS) {
    const message = validationFor(field, values?.[field.name])
    if (message) errors[field.name] = message
  }
  if (!toInt(values?.insuranceId)) errors.insuranceId = 'Select a payer.'
  const today = todayIso()
  const start = toDateInput(values?.startDate)
  const end = toDateInput(values?.endDate)
  if (start && end && end < start) errors.endDate = 'End date cannot be before start date.'
  /* The insurance coverage cannot begin after today — the same rule the patient
     dates already use, applied to the coverage start date. */
  if (start && start > today) errors.startDate = 'Start date cannot be in the future.'

  for (const row of values?.patientAuthorization || []) {
    for (const field of AUTH_FIELDS) {
      const message = validationFor(field, row[field.name])
      if (message) errors[authFieldKey(row._key, field.name)] = message
    }
    const authStart = toDateInput(row.startDate)
    const authEnd = toDateInput(row.endDate)
    if (authStart && authEnd && authEnd < authStart) {
      errors[authFieldKey(row._key, 'endDate')] = 'Authorization end date cannot be before its start date.'
    }
    if (authStart && authStart > today) {
      errors[authFieldKey(row._key, 'startDate')] = 'Authorization start date cannot be in the future.'
    }
  }
  return errors
}

function serializedDate(value, raw, baseline, reference, changed = false) {

  if (same(value, baseline) && raw != null && resolveInsuranceDate(raw, reference).unresolved) {
    return changed ? toIso(value) : raw
  }
  if (same(value, baseline) && typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw)) return raw

  if (same(value, baseline) && typeof reference === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(reference) && toDateInput(reference) === value) return reference
  return toIso(value)
}

function serializeField(name, value, raw, baseline, known, reference, changed) {
  if (name === 'startDate' || name === 'endDate') return serializedDate(value, raw, baseline, reference, changed)
  if (name === 'insuranceId') return toInt(value)
  if (name === 'inactive') return Boolean(value)
  if (name === 'copay' || name === 'deductible') {
    if (known && same(value, baseline) && raw === null) return null
    return value === '' || value == null ? 0 : Number(value)
  }
  if (known && same(value, baseline) && (raw === null || typeof raw === 'string')) return raw
  return toRawText(value)
}

function serializeAuthorization(row, parentId, original, touched) {
  const raw = original?.raw
  const baseline = original?.values
  const isNew = !raw
  const result = {}
  for (const name of AUTH_WRITE_FIELDS) {
    const known = knownAuthorization(raw, name)
    const changed = Boolean(touched[authFieldKey(row._key, name)])
    const value = row[name]

    if (AUTH_EXTENSION_FIELDS.includes(name) && !known && !toRawText(value)) continue
    if (!known && !changed && (!isNew || AUTH_EXTENSION_FIELDS.includes(name))) continue

    if (AUTH_EXTENSION_FIELDS.includes(name) && known && same(value, baseline?.[name])) {
      result[name] = raw[name]
      continue
    }
    if (name === 'id') result.id = toInt(value)
    else if (name === 'patientInsuranceId') result.patientInsuranceId = isNew ? toInt(parentId) : toInt(value)
    else if (name === 'startDate' || name === 'endDate') result[name] = serializedDate(value, raw?.[name], baseline?.[name], undefined, changed)
    else if (name === 'status' || name === 'inactive') result[name] = Boolean(value)
    else if (name === 'totalVisits' || name === 'remainingVisits') result[name] = toRawText(value) ? Number(value) : null
    else if (name === 'noOfAuthorizations' || name === 'code') {
      result[name] = known && same(value, baseline?.[name]) && raw[name] === null ? null : (value === '' ? 0 : Number(value))
    } else if (known && same(value, baseline?.[name]) && (raw[name] === null || typeof raw[name] === 'string')) result[name] = raw[name]
    else result[name] = toRawText(value)
  }
  return result
}

/* ── Round 56 — insurance card images (base64) ────────────────────────────────
   Aap ki hidayat: card ki image **upload hui ho to base64** save payload mein jaye,
   aur image **na ho to field payload mein aaye hi na** (khaali string / null kabhi
   nahi). Keys swagger ke naam se: `insurancecardfront` / `insurancecardback`.

   Value do jagah se aa sakti hai:
     · `values.insurancecardfront` — form ne image chuni aur base64 ready hai
     · `cardImages` argument      — save ke waqt bana hua base64 (File → dataURL)
   Khaali / data-URL prefix wali / na-padhne wali value = key nahi jati. */
export const INSURANCE_CARD_IMAGE_KEYS = ['insurancecardfront', 'insurancecardback']

/* "data:image/png;base64,AAAA" → "AAAA"; sirf base64 rehne de; warna ''. */
export function normalizeCardImageBase64(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!text) return ''
  const comma = text.indexOf(',')
  const base64 = /^data:[^;,]*;base64,/i.test(text) && comma >= 0 ? text.slice(comma + 1) : text
  const cleaned = base64.replace(/\s+/g, '')
  /* base64 charset + kam az kam 16 chars (aik chhota string image nahi hoti). */
  if (cleaned.length < 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return ''
  return cleaned
}

export function cardImagePayload(values = {}, cardImages = {}) {
  const out = {}
  for (const key of INSURANCE_CARD_IMAGE_KEYS) {
    const base64 = normalizeCardImageBase64(cardImages?.[key] ?? values?.[key])
    if (base64) out[key] = base64
  }
  return out
}

export function buildInsurancePayload(values, patientId, original, touched = {}, cardImages = {}) {
  const id = toInt(values?.id)
  const owner = toInt(patientId)
  if (!owner || (id && !original?.raw)) throw new Error('The insurance record is not ready to save.')
  const raw = original?.raw
  const baseline = original?.values
  const payload = { id, patientId: owner }
  for (const name of INSURANCE_WRITE_FIELDS) {
    const known = knownRoot(raw, name)
    if (id && !known && !touched[name]) continue
    payload[name] = serializeField(name, values[name], raw?.[name], baseline?.[name], known, original?.dateReferences?.[name], Boolean(touched[name]))
  }
  /* Round 56: card image base64 — sirf tab jab image waqai ho (khaali field gayab). */
  Object.assign(payload, cardImagePayload(values, cardImages))
  /* Round 34 · task 5 — authorizations have their own endpoint
     (AddUpdatePatientAuthorization). The insurance POST must not carry them as
     well, or every save would write the same row twice. */
  return payload
}

/* ── round 34 — one authorization record, read by its own id ──────────────
 *
 * GetPatientAuthorizationById is now the ONLY source of a stored authorization
 * (the insurance payload carries none), so its response is normalised here into
 * the same row shape the editor already uses. Handles a bare object and the
 * usual { success, data } / { result } envelopes, and returns null for anything
 * that is not a record.
 */
export function normalizeAuthorizationRecord(payload) {
  let value = payload
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value)) { value = value[0]; continue }
    if (!value || typeof value !== 'object') return null
    if (value.success === false || value.isSuccess === false) return null
    if (own(value, 'id')) break
    if (own(value, 'data')) value = value.data
    else if (own(value, 'result')) value = value.result
    else break
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || !own(value, 'id')) return null

  const row = {}
  for (const name of ['id', 'patientInsuranceId', 'practiceId', 'code', 'totalVisits', 'remainingVisits', 'noOfAuthorizations']) {
    if (own(value, name)) row[name] = toInt(value[name])
  }
  for (const name of ['authorizationNumber', 'createdBy', 'updatedBy', 'createdDate', 'updatedDate']) {
    if (own(value, name)) row[name] = value[name] === null ? '' : value[name]
  }
  row.authorization_type = own(value, 'authorization_type')
    ? (value.authorization_type ?? '')
    : (own(value, 'authorizationType') ? (value.authorizationType ?? '') : '')
  row.status = value.status !== false && value.inactive !== true
  row.inactive = value.inactive === true
  for (const name of ['startDate', 'endDate']) {
    row[name] = resolveInsuranceDate(value[name], null).value
    row[`${name}Raw`] = value[name] ?? null
  }
  return row
}
