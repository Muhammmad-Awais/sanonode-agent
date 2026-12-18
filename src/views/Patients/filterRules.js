/**
 * Advanced patient filters — the rule model.
 * ----------------------------------------------------------------------------
 * A rule is { id, field, op, value, value2, conj }. `conj` ('and' | 'or') says
 * how the rule joins the one above it (ignored on the first rule). AND binds
 * tighter than OR, like SQL:  a AND b OR c AND d  →  (a AND b) OR (c AND d).
 *
 * The search endpoint only understands id / firstName / lastName / dOB /
 * providerId / status and only returns those columns (plus phone), so:
 *
 *  • RULE_FIELDS lists exactly what the API can be asked or filtered on.
 *  • `toServerCriteria` pushes every rule the server can express into the
 *    request so the server narrows the set first — only while every rule is
 *    joined with AND; as soon as an OR appears the server returns the superset.
 *  • `applyRules` then evaluates ALL rules on the rows that came back, so
 *    "not equal", "starts with", "before / after / between", "is any of" and
 *    phone rules work exactly, independent of what the server did.
 *
 * Everything here is pure — see tests/filterRules.test.mjs.
 */

export const RULE_FIELDS = Object.freeze([
  { key: 'id', label: 'Patient ID', type: 'number', row: 'id' },
  { key: 'firstName', label: 'First Name', type: 'text', row: 'patientFirstName' },
  { key: 'lastName', label: 'Last Name', type: 'text', row: 'patientLastName' },
  { key: 'dateOfBirth', label: 'Date Of Birth', type: 'date', row: 'dateOfBirth' },
  { key: 'providerId', label: 'Provider', type: 'provider', row: 'providerId' },
  { key: 'phoneNumber', label: 'Phone Number', type: 'phone', row: 'patientPhoneNumber' },
  { key: 'status', label: 'Status', type: 'status', row: 'inActive' }
])

export const FIELD_BY_KEY = Object.freeze(Object.fromEntries(RULE_FIELDS.map(field => [field.key, field])))

export const STATUS_OPTIONS = Object.freeze([
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' }
])

/** Operators per field type. `arity` = how many values the operator needs. */
export const OPERATORS = Object.freeze({
  text: [
    { value: 'contains', label: 'Contains', arity: 1 },
    { value: 'notContains', label: 'Does not contain', arity: 1 },
    { value: 'eq', label: 'Equals', arity: 1 },
    { value: 'neq', label: 'Not equal', arity: 1 },
    { value: 'startsWith', label: 'Starts with', arity: 1 },
    { value: 'empty', label: 'Is empty', arity: 0 },
    { value: 'notEmpty', label: 'Is not empty', arity: 0 }
  ],
  number: [
    { value: 'eq', label: 'Equals', arity: 1 },
    { value: 'neq', label: 'Not equal', arity: 1 },
    { value: 'gt', label: 'Greater than', arity: 1 },
    { value: 'lt', label: 'Less than', arity: 1 },
    { value: 'between', label: 'Between', arity: 2 }
  ],
  date: [
    { value: 'eq', label: 'On', arity: 1 },
    { value: 'before', label: 'Before', arity: 1 },
    { value: 'after', label: 'After', arity: 1 },
    { value: 'between', label: 'Between', arity: 2 },
    { value: 'empty', label: 'Is empty', arity: 0 },
    { value: 'notEmpty', label: 'Is not empty', arity: 0 }
  ],
  provider: [
    { value: 'in', label: 'Is any of', arity: 'many' },
    { value: 'notIn', label: 'Is none of', arity: 'many' },
    { value: 'empty', label: 'Not assigned', arity: 0 }
  ],
  phone: [
    { value: 'contains', label: 'Contains', arity: 1 },
    { value: 'eq', label: 'Equals', arity: 1 },
    { value: 'startsWith', label: 'Starts with', arity: 1 },
    { value: 'empty', label: 'Is empty', arity: 0 },
    { value: 'notEmpty', label: 'Is not empty', arity: 0 }
  ],
  status: [{ value: 'eq', label: 'Is', arity: 1 }]
})

export const CONJUNCTIONS = Object.freeze([
  { value: 'and', label: 'AND' },
  { value: 'or', label: 'OR' }
])

let counter = 0
const nextId = () => `r${Date.now().toString(36)}${(counter += 1).toString(36)}`

export function operatorsFor(fieldKey) {
  const field = FIELD_BY_KEY[fieldKey]
  return field ? OPERATORS[field.type] : []
}

export function operatorOf(rule) {
  return operatorsFor(rule?.field).find(op => op.value === rule?.op) || null
}

export function emptyRule(field = '') {
  const ops = operatorsFor(field)
  return { id: nextId(), field, op: ops[0]?.value || '', value: '', value2: '', conj: 'and' }
}

/** Switching the field resets operator + values (types differ). */
export function withField(rule, field) {
  const ops = operatorsFor(field)
  return { ...rule, field, op: ops[0]?.value || '', value: '', value2: '' }
}

/** Switching the operator keeps the first value when the shape still fits. */
export function withOperator(rule, op) {
  const next = operatorsFor(rule.field).find(item => item.value === op)
  if (!next) return rule
  const many = next.arity === 'many'
  const wasMany = Array.isArray(rule.value)
  return {
    ...rule,
    op,
    value: next.arity === 0 ? '' : many === wasMany ? rule.value : many ? [] : '',
    value2: next.arity === 2 ? rule.value2 : ''
  }
}

const isBlank = value => value === '' || value === null || value === undefined || (Array.isArray(value) && value.length === 0)

/** A rule takes part in the search only when it has what it needs. */
export function ruleComplete(rule) {
  const op = operatorOf(rule)
  if (!op) return false
  if (op.arity === 0) return true
  if (op.arity === 2) return !isBlank(rule.value) && !isBlank(rule.value2)
  return !isBlank(rule.value)
}

export function completeRules(rules) {
  return (rules || []).filter(ruleComplete)
}

/* ---------------------------------------------------------------------------
   Server mapping
   --------------------------------------------------------------------------- */

const digits = value => String(value ?? '').replace(/\D/g, '')

/**
 * Builds the criteria object `searchPatients` understands. Only rules the
 * endpoint can honour exactly are forwarded, and only in "all" mode (in "any"
 * mode the server must return the superset). Everything else is left to
 * `applyRules`.
 */
const conjOf = rule => (rule?.conj === 'or' ? 'or' : 'and')

/** True when at least one rule (after the first) is joined with OR. */
export function hasOr(rules) {
  const active = completeRules(rules)
  return active.slice(1).some(rule => conjOf(rule) === 'or')
}

export function toServerCriteria(rules, base) {
  const criteria = { ...base }
  if (hasOr(rules)) {
    // OR across rules: ask for the whole set, then decide client-side.
    return { ...criteria, id: '', firstName: '', lastName: '', dateOfBirth: '', providerId: '0', status: 'all' }
  }
  const statusRule = completeRules(rules).find(rule => rule.field === 'status')
  if (statusRule) criteria.status = statusRule.value
  // Rules the endpoint can honour exactly are forwarded as well; the quick
  // fields stay as typed. Every rule is re-checked client-side regardless.
  for (const rule of completeRules(rules)) {
    if (rule.field === 'id' && rule.op === 'eq') criteria.id = String(digits(rule.value))
    if (rule.field === 'firstName' && (rule.op === 'contains' || rule.op === 'eq' || rule.op === 'startsWith')) criteria.firstName = String(rule.value)
    if (rule.field === 'lastName' && (rule.op === 'contains' || rule.op === 'eq' || rule.op === 'startsWith')) criteria.lastName = String(rule.value)
    if (rule.field === 'dateOfBirth' && rule.op === 'eq') criteria.dateOfBirth = String(rule.value)
    if (rule.field === 'providerId' && rule.op === 'in' && Array.isArray(rule.value) && rule.value.length === 1) criteria.providerId = String(rule.value[0])
  }
  return criteria
}

/* ---------------------------------------------------------------------------
   Client evaluation
   --------------------------------------------------------------------------- */

const norm = value => String(value ?? '').trim().toLowerCase()

function matchText(actual, op, value) {
  const a = norm(actual)
  const v = norm(value)
  switch (op) {
    case 'contains': return a.includes(v)
    case 'notContains': return !a.includes(v)
    case 'eq': return a === v
    case 'neq': return a !== v
    case 'startsWith': return a.startsWith(v)
    case 'empty': return a === ''
    case 'notEmpty': return a !== ''
    default: return true
  }
}

function matchNumber(actual, op, value, value2) {
  const a = Number(actual)
  const v = Number(digits(value))
  const w = Number(digits(value2))
  if (!Number.isFinite(a)) return false
  switch (op) {
    case 'eq': return a === v
    case 'neq': return a !== v
    case 'gt': return a > v
    case 'lt': return a < v
    case 'between': return a >= Math.min(v, w) && a <= Math.max(v, w)
    default: return true
  }
}

function matchDate(actual, op, value, value2) {
  const a = String(actual || '') // ISO yyyy-mm-dd — string compare is correct
  switch (op) {
    case 'empty': return a === ''
    case 'notEmpty': return a !== ''
    default:
      if (!a) return false
  }
  switch (op) {
    case 'eq': return a === value
    case 'before': return a < value
    case 'after': return a > value
    case 'between': {
      const [lo, hi] = [value, value2].sort()
      return a >= lo && a <= hi
    }
    default: return true
  }
}

function matchProvider(actual, op, value) {
  const a = String(actual || '0')
  const list = (Array.isArray(value) ? value : [value]).map(String)
  switch (op) {
    case 'in': return list.includes(a)
    case 'notIn': return !list.includes(a)
    case 'empty': return a === '0' || a === ''
    default: return true
  }
}

function matchPhone(actual, op, value) {
  return matchText(digits(actual), op, digits(value))
}

function matchStatus(inActive, op, value) {
  const actual = inActive ? 'inactive' : 'active'
  return op === 'eq' ? actual === value : true
}

export function ruleMatches(row, rule) {
  const field = FIELD_BY_KEY[rule.field]
  if (!field) return true
  const actual = row?.[field.row]
  switch (field.type) {
    case 'text': return matchText(actual, rule.op, rule.value)
    case 'number': return matchNumber(actual, rule.op, rule.value, rule.value2)
    case 'date': return matchDate(actual, rule.op, rule.value, rule.value2)
    case 'provider': return matchProvider(actual, rule.op, rule.value)
    case 'phone': return matchPhone(actual, rule.op, rule.value)
    case 'status': return matchStatus(actual, rule.op, rule.value)
    default: return true
  }
}

/** Splits the chain into OR-separated groups of AND-ed rules. */
export function ruleGroups(rules) {
  const groups = []
  completeRules(rules).forEach((rule, index) => {
    if (index === 0 || conjOf(rule) === 'or') groups.push([rule])
    else groups[groups.length - 1].push(rule)
  })
  return groups
}

export function applyRules(rows, rules) {
  const groups = ruleGroups(rules)
  if (!groups.length) return rows || []
  return (rows || []).filter(row => groups.some(group => group.every(rule => ruleMatches(row, rule))))
}

/* ---------------------------------------------------------------------------
   Display + saved filters
   --------------------------------------------------------------------------- */

export function describeRule(rule, providers = []) {
  const field = FIELD_BY_KEY[rule.field]
  const op = operatorOf(rule)
  if (!field || !op) return ''
  let value = ''
  if (op.arity === 'many') {
    value = (Array.isArray(rule.value) ? rule.value : []).map(id => providers.find(p => String(p.id) === String(id))?.name || `#${id}`).join(', ')
  } else if (op.arity === 2) {
    value = `${rule.value} and ${rule.value2}`
  } else if (op.arity === 1) {
    value = field.type === 'status' ? STATUS_OPTIONS.find(s => s.value === rule.value)?.label || rule.value : String(rule.value)
  }
  return `${field.label} ${op.label.toLowerCase()}${value ? ` ${value}` : ''}`
}

export const SAVED_FILTERS_KEY = 'sn.patients.savedFilters.v1'

/** Normalize saved-filter entries before adding them to page state. */
export function sanitizeSavedFilters(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(item => item && typeof item === 'object' && typeof item.name === 'string' && Array.isArray(item.rules))
    .map(item => ({
      id: String(item.id || nextId()),
      name: item.name.slice(0, 60),
      rules: item.rules
        .filter(rule => FIELD_BY_KEY[rule?.field] && operatorsFor(rule.field).some(op => op.value === rule.op))
        .map(rule => ({
          id: nextId(),
          field: rule.field,
          op: rule.op,
          value: rule.value ?? '',
          value2: rule.value2 ?? '',
          conj: rule.conj === 'or' || (rule.conj === undefined && item.match === 'any') ? 'or' : 'and'
        })),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : ''
    }))
    .slice(0, 50)
}

export function readSavedFilters(storage) {
  try {
    const raw = storage?.getItem(SAVED_FILTERS_KEY)
    return sanitizeSavedFilters(raw ? JSON.parse(raw) : [])
  } catch {
    return []
  }
}

export function writeSavedFilters(storage, list) {
  try {
    storage?.setItem(SAVED_FILTERS_KEY, JSON.stringify(sanitizeSavedFilters(list)))
  } catch {
    // Storage unavailable: saved filters simply do not persist.
  }
}

export function upsertSavedFilter(list, { id, name, rules }) {
  const entry = {
    id: id || nextId(),
    name: String(name || '').trim().slice(0, 60),
    rules: completeRules(rules).map(({ field, op, value, value2, conj }) => ({ field, op, value, value2, conj: conjOf({ conj }) })),
    createdAt: new Date().toISOString()
  }
  const without = (list || []).filter(item => item.id !== entry.id && item.name.toLowerCase() !== entry.name.toLowerCase())
  return sanitizeSavedFilters([entry, ...without])
}

export function removeSavedFilter(list, id) {
  return (list || []).filter(item => item.id !== id)
}
