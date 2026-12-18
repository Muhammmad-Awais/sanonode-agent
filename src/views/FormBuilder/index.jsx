import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as Feather from 'react-feather'
import {
  FIELD_LIBRARY,
  FIELD_TYPE_LABELS,
  FORM_STATUS_FILTERS,
  FORM_TEMPLATES,
  INITIAL_FIELDS,
  METADATA_DEFAULTS,
  SURFACE_TABS,
  SIDEBAR_PAGES,
  PAGE_COMPONENTS,
  ICD10_COMMON,
  TEMPLATE_FIELDS,
  US_STATES
} from './data'
import { formBuilderApi } from './formBuilderApi'
import { useAuth } from '../../context/AuthContext'
import './form-builder.css'

const Icon = ({ name = 'HelpCircle', size = 16, ...props }) => {
  const Component = Feather[name] || Feather.HelpCircle
  return <Component size={size} strokeWidth={1.9} aria-hidden='true' focusable='false' {...props} />
}

function useLocalFormBuilderDetail(formId, versionId) {
  const [form, setForm] = useState(null)
  const [isLoading, setIsLoading] = useState(Boolean(formId))
  const [error, setError] = useState(null)
  const requestId = useRef(0)

  const fetchDetail = useCallback(async signal => {
    if (!formId) { setForm(null); setError(null); setIsLoading(false); return { data: null } }
    const currentRequest = ++requestId.current
    setIsLoading(true)
    setError(null)
    try {
      const result = await formBuilderApi.getForm({ formId, versionId }, signal)
      if (currentRequest === requestId.current && !signal?.aborted) setForm(result)
      return { data: result }
    } catch (caught) {
      if (signal?.aborted || currentRequest !== requestId.current) return { error: caught }
      setError(caught)
      return { error: caught }
    } finally {
      if (currentRequest === requestId.current) setIsLoading(false)
    }
  }, [formId, versionId])

  useEffect(() => {
    const controller = new AbortController()
    void fetchDetail(controller.signal)
    return () => controller.abort()
  }, [fetchDetail])

  const refetch = useCallback(() => fetchDetail(), [fetchDetail])
  return { form, isLoading, error, refetch }
}

function useLocalMutation(mutationFn) {
  const [isPending, setIsPending] = useState(false)
  const pendingCount = useRef(0)
  const mutateAsync = async variables => {
    pendingCount.current += 1
    setIsPending(true)
    try { return await mutationFn(variables) }
    finally {
      pendingCount.current = Math.max(0, pendingCount.current - 1)
      setIsPending(pendingCount.current > 0)
    }
  }
  return { mutateAsync, isPending }
}

function useLocalFormBuilderResponseSearch(formId, versionId, filters) {
  const [responses, setResponses] = useState([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!formId || !filters.fieldKey) {
      setResponses([])
      setTotal(0)
      setIsLoading(false)
      setError(null)
      return undefined
    }
    const controller = new AbortController()
    setIsLoading(true)
    setError(null)
    formBuilderApi.searchResponses({ formId, versionId, ...filters }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setResponses(result.items || []); setTotal(Number(result.total) || 0) } })
      .catch(caught => { if (!controller.signal.aborted) setError(caught) })
      .finally(() => { if (!controller.signal.aborted) setIsLoading(false) })
    return () => controller.abort()
  }, [formId, versionId, filters.fieldKey, filters.value, filters.page, filters.pageSize])
  return { responses, total, isLoading, error }
}

function useLocalFormBuilderList(filters) {
  const [forms, setForms] = useState([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isFetching, setIsFetching] = useState(false)
  const [error, setError] = useState(null)
  const hasLoaded = useRef(false)
  const requestId = useRef(0)

  const fetchList = useCallback(async signal => {
    const currentRequest = ++requestId.current
    setError(null)
    setIsLoading(!hasLoaded.current)
    setIsFetching(true)
    try {
      const page = await formBuilderApi.getFormList(filters, signal)
      if (currentRequest !== requestId.current || signal?.aborted) return { data: page }
      setForms(page.items || [])
      setTotal(Number(page.total) || 0)
      hasLoaded.current = true
      return { data: page }
    } catch (caught) {
      if (signal?.aborted || currentRequest !== requestId.current) return { error: caught }
      setError(caught)
      return { error: caught }
    } finally {
      if (currentRequest === requestId.current) {
        setIsLoading(false)
        setIsFetching(false)
      }
    }
  }, [filters])

  useEffect(() => {
    const controller = new AbortController()
    void fetchList(controller.signal)
    return () => controller.abort()
  }, [fetchList])

  const refetch = useCallback(() => fetchList(), [fetchList])
  return { forms, total, isLoading, isFetching, error, refetch }
}

// Error boundary so a crashing sidebar page (e.g. Dashboard reading .length
// on undefined state) does not break the whole patient preview.
class ErrorBoundary extends React.Component {
  state = { hasError: false, error: null }
  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }
  componentDidCatch(error, errorInfo) {
    if (this.props.onError) this.props.onError(error, errorInfo)
  }
  render() {
    if (this.state.hasError) {
      return <div style={{ padding: 24, color: '#b91c1c', fontFamily: 'system-ui, sans-serif' }}>
        <h2>Sidebar page failed to load</h2>
        <p>{this.state.error?.message || 'An unexpected error occurred while rendering this page.'}</p>
        <small>Check the page component (e.g. src/views/Dashboard/index.jsx) — it may be reading .length on undefined state.</small>
      </div>
    }
    return this.props.children
  }
}

const cloneFields = fields => fields.map(field => ({
  ...field,
  options: field.options ? [...field.options] : undefined,
  optionScores: Array.isArray(field.optionScores) ? [...field.optionScores] : undefined,
  bodyAreas: field.bodyAreas ? [...field.bodyAreas] : undefined,
  columns: field.columns ? [...field.columns] : undefined,
  columnWidths: Array.isArray(field.columnWidths) ? [...field.columnWidths] : undefined,
  rows: field.rows ? [...field.rows] : undefined,
  children: field.children ? cloneFields(field.children) : undefined
}))

// Sections are included as headings, while their children participate in all
// validation, mapping, search, preview and comparison workflows.
const flattenFields = fields => fields.flatMap(field => field.type === 'multiColumnRow' ? flattenFields(field.children || []) : field.type === 'section' ? [field, ...flattenFields(field.children || [])] : [field])
const flattenTree = fields => fields.flatMap(field => [field, ...flattenTree(field.children || [])])
const findParentField = (fields, id) => {
  for (const field of fields) {
    if ((field.children || []).some(child => child.id === id)) return field
    const parent = findParentField(field.children || [], id)
    if (parent) return parent
  }
  return null
}


const findFieldById = (fields, id) => {
  for (const field of fields) {
    if (field.id === id) return field
    if (field.children) {
      const nested = findFieldById(field.children, id)
      if (nested) return nested
    }
  }
  return null
}

const fieldSubtreeIds = field => new Set([field?.id, ...(field?.children || []).flatMap(child => [...fieldSubtreeIds(child)])].filter(Boolean))

const findFieldByKey = (fields, key) => {
  for (const field of fields) {
    if (field.key === key) return field
    if (field.children) {
      const nested = findFieldByKey(field.children, key)
      if (nested) return nested
    }
  }
  return null
}

const updateFieldTree = (fields, id, patch) => fields.map(field => {
  if (field.id === id) return { ...field, ...patch }
  if (field.children) return { ...field, children: updateFieldTree(field.children, id, patch) }
  return field
})

const replaceFieldTree = (fields, id, replacement) => fields.map(field => field.id === id ? replacement : field.children ? { ...field, children: replaceFieldTree(field.children, id, replacement) } : field)

// Widths are integer shares of the available row width. Every column keeps a
// 10% minimum, and the sum is always exactly 100%; grid gaps are separate.
const MIN_COLUMN_WIDTH = 10
const getRowColumnCount = row => Math.max(1, Math.min(3, (row.children || []).length || Number(row.columnCount) || 1))

const allocateColumnWidths = (weights, total = 100) => {
  const n = weights.length
  if (!n) return []
  const safe = weights.map(value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 1)
  const result = Array(n).fill(0)
  let active = safe.map((_, index) => index)
  let remaining = total
  while (active.length) {
    const sum = active.reduce((acc, index) => acc + safe[index], 0)
    const constrained = active.filter(index => remaining * safe[index] / sum < MIN_COLUMN_WIDTH)
    if (!constrained.length) {
      active.forEach(index => { result[index] = remaining * safe[index] / sum })
      break
    }
    constrained.forEach(index => { result[index] = MIN_COLUMN_WIDTH; remaining -= MIN_COLUMN_WIDTH })
    active = active.filter(index => !constrained.includes(index))
  }
  const rounded = result.map(value => Math.floor(value))
  let left = total - rounded.reduce((sum, value) => sum + value, 0)
  const ranking = result.map((value, index) => ({ index, fraction: value - rounded[index] })).sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  for (let i = 0; i < left; i += 1) rounded[ranking[i % ranking.length].index] += 1
  return rounded
}

const readColumnWidths = row => {
  const count = getRowColumnCount(row)
  if (count === 1) return [100]
  const widths = row.columnWidths
  if (!Array.isArray(widths) || widths.length !== count || widths.some(value => !Number.isFinite(Number(value)) || Number(value) <= 0)) return allocateColumnWidths(Array(count).fill(1))
  return allocateColumnWidths(widths)
}

const widthsForNewCount = (row, count) => {
  if (count === 1) return [100]
  const current = readColumnWidths(row)
  if (count <= current.length) return allocateColumnWidths(current.slice(0, count))
  const added = count - current.length
  const addedShare = 100 / count
  return allocateColumnWidths([...current.map(width => width * (100 - added * addedShare) / 100), ...Array(added).fill(addedShare)])
}

const setOneColumnWidth = (row, index, requested) => {
  const widths = readColumnWidths(row)
  if (index < 0 || index >= widths.length || widths.length === 1 || !Number.isFinite(requested)) return widths
  const bounded = Math.max(MIN_COLUMN_WIDTH, Math.min(100 - MIN_COLUMN_WIDTH * (widths.length - 1), Math.round(requested)))
  const others = allocateColumnWidths(widths.filter((_, i) => i !== index), 100 - bounded)
  let otherIndex = 0
  return widths.map((_, i) => i === index ? bounded : others[otherIndex++])
}

const rowGridStyle = row => ({ gridTemplateColumns: readColumnWidths(row).map(width => `minmax(0, ${width}fr)`).join(' ') })

const removeFieldTree = (fields, id) => fields.flatMap(field => {
  if (field.id === id) return []
  if (!field.children) return [field]
  const children = removeFieldTree(field.children, id)
  if (field.type === 'multiColumnRow' && children.length < 1) return children
  if (field.type === 'multiColumnRow' && children.length !== field.children.length) {
    const previous = readColumnWidths(field)
    const retained = field.children.map((child, index) => children.some(item => item.id === child.id) ? previous[index] : null).filter(value => value !== null && value !== undefined)
    const count = Math.min(3, children.length)
    const weights = retained.length === count ? retained : Array(count).fill(1)
    return [{ ...field, children, columnCount: children.length, columnWidths: count === 1 ? [100] : allocateColumnWidths(weights) }]
  }
  return [{ ...field, children }]

})

const cloneChildrenForDuplicate = (children, suffix) => children.map(child => {
  const key = `${child.key}-copy-${suffix}`
  return {
    ...child,
    id: `${child.id}-copy-${suffix}`,
    key,
    mapping: child.mapping ? child.mapping.replace(child.key, key) : undefined,
    mappingCode: child.mappingCode ? key : undefined,
    options: child.options ? [...child.options] : undefined,
    bodyAreas: child.bodyAreas ? [...child.bodyAreas] : undefined,
    columns: child.columns ? [...child.columns] : undefined,
    rows: child.rows ? [...child.rows] : undefined,
    children: child.children ? cloneChildrenForDuplicate(child.children, suffix) : undefined
  }
})

const duplicateFieldTree = (fields, id) => fields.flatMap(field => {
  if (field.id === id) {
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const copy = {
      ...field,
      id: `${field.type}-${suffix}`,
      label: `${field.label} copy`,
      key: `${field.key}-copy-${suffix}`,
      mapping: field.mapping ? field.mapping.replace(field.key, `${field.key}-copy-${suffix}`) : undefined,
      mappingCode: field.mappingCode ? `${field.key}-copy-${suffix}` : undefined,
      options: field.options ? [...field.options] : undefined,
      bodyAreas: field.bodyAreas ? [...field.bodyAreas] : undefined,
      columns: field.columns ? [...field.columns] : undefined,
      rows: field.rows ? [...field.rows] : undefined,
      children: field.children ? cloneChildrenForDuplicate(field.children, suffix) : undefined
    }
    return [field, copy]
  }
  if (field.children) {
    const isMultiColumnRow = field.type === 'multiColumnRow'
    const targetIsChild = Boolean(findFieldById(field.children, id))
    if (isMultiColumnRow && targetIsChild && field.children.length >= 1) return [field]
    return [{ ...field, children: duplicateFieldTree(field.children, id) }]
  }
  return [field]
})

const moveFieldInTree = (fields, id, targetIndex) => {
  const sourceIndex = fields.findIndex(field => field.id === id)
  if (sourceIndex >= 0) {
    const boundedIndex = Math.max(0, Math.min(targetIndex, fields.length - 1))
    if (sourceIndex === boundedIndex) return fields
    const next = [...fields]
    const [moved] = next.splice(sourceIndex, 1)
    next.splice(boundedIndex, 0, moved)
    return next
  }
  return fields.map(field => field.children ? { ...field, children: moveFieldInTree(field.children, id, targetIndex) } : field)
}

// Auto-organize: buckets fields into a logical sequence while preserving the
// relative order inside each bucket. Name → demographics → contact → consent
// → clinical → everything else, so related answers sit next to each other.
const AUTO_GROUP_PRIORITY = ['identity', 'demographics', 'contact', 'consent', 'clinical', 'other']

const classifyField = field => {
  const text = `${field.label || ''} ${field.key || ''}`.toLowerCase()
  if (/(^|[\s_-])(first|last|middle|full|preferred|legal|patient|maiden|nick|common)([\s_-]*name)|\bname\b/.test(text)) return 'identity'
  if (/(date of birth|birth ?date|date[- ]of[- ]birth|\bdob\b|\bbirth\b|age|gender|\bsex\b|pronoun|ethnicity|\brace\b|language|marital|demographic|preferred language)/i.test(text)) return 'demographics'
  if (/(email|e-mail|phone|\bmobile\b|address|mail(ing)?|street|avenue|city|state|zip|postal|contact)/i.test(text)) return 'contact'
  if (/(signature|consent|acknowledg|agree|authoriz|approval)/i.test(text)) return 'consent'
  if (/(medicat|allerg|condition|diagnos|surgery|immuniz|vaccine|smok|alcohol|substance|symptom|pain|\bvital\b|bmi|weight|height|blood pressure|glucose|mental|depress|body diagram|chief complaint|reason for visit)/i.test(text)) return 'clinical'
  return 'other'
}

const autoOrganizeFields = fields => {
  const buckets = {}
  fields.forEach((field, index) => {
    const group = classifyField(field)
    if (!buckets[group]) buckets[group] = []
    buckets[group].push({ field, index })
  })
  return AUTO_GROUP_PRIORITY.flatMap(group => (buckets[group] || []).map(item => item.field))
}

const createDraft = (form, fields = null) => {
  const persisted = Boolean(form._server?.formId || form.formId)
  const metadata = { ...(form.metadata || {}) }
  if (!persisted && metadata.title === undefined) metadata.title = form.name
  if (form.scoringEnabled && (!Array.isArray(metadata.scoreThresholds) || !metadata.scoreThresholds.length)) metadata.scoreThresholds = readScoreThresholds(form)
  const legacyScoreItems = Array.isArray(form.scoreItems) ? form.scoreItems : []
  const hydrateLegacyScores = nodes => nodes.map(field => {
    const children = Array.isArray(field.children) ? hydrateLegacyScores(field.children) : field.children
    if (!CHOICE_FIELD_TYPES.includes(field.type) || Array.isArray(field.optionScores)) return { ...field, children }
    let foundLegacyScore = false
    const optionScores = (field.options || []).map(option => {
      const legacy = legacyScoreItems.find(item => String(item.fieldId) === String(field.id) && String(item.value) === String(option))
      if (legacy) foundLegacyScore = true
      return legacy && Number.isFinite(Number(legacy.points)) ? Number(legacy.points) : 0
    })
    return { ...field, optionScores, scoreEnabled: field.scoreEnabled ?? foundLegacyScore, children }
  })

  return {
    ...form,
    fields: hydrateLegacyScores(cloneFields(fields || form.fields || INITIAL_FIELDS)), 
    metadata,
    logicRules: form.logicRules ?? [],
    scoringEnabled: form.scoringEnabled ?? false,
    scoreItems: form.scoreItems ?? [],
    versions: form.versions ?? []
  }
}

const formIdentity = form => String(form?.formId || form?.publicId || form?.id || '')
const PANEL_HEIGHT_MIN = 360
const PANEL_HEIGHT_MAX = 1000
const readPanelHeight = (key, fallback = 720) => {
  if (typeof window === 'undefined') return fallback
  try {
    const value = Number(window.localStorage.getItem(key))
    return Number.isFinite(value) && value >= PANEL_HEIGHT_MIN && value <= PANEL_HEIGHT_MAX ? value : fallback
  } catch { return fallback }
}
const isUsableFormTitle = value => {
  const title = String(value || '').trim()
  return title.length >= 2 && title.toLowerCase() !== 'untitled clinical form'
}

const DEFAULT_SCORE_THRESHOLDS = [
  { id: 'low', tone: 'low', min: 0, max: 1, label: 'Routine', description: 'Standard care pathway' },
  { id: 'mid', tone: 'mid', min: 2, max: 3, label: 'Review', description: 'Route to care team' },
  { id: 'high', tone: 'high', min: 4, max: null, label: 'Priority', description: 'Same-day follow-up' },
]

const readScoreThresholds = form => {
  const saved = form?.metadata?.scoreThresholds || form?.scoreThresholds
  const source = Array.isArray(saved) && saved.length ? saved : DEFAULT_SCORE_THRESHOLDS
  return source.map((threshold, index) => ({
    ...threshold,
    id: String(threshold.id || `threshold-${index + 1}`),
    tone: String(threshold.tone || ['low', 'mid', 'high'][index] || 'mid'),
    min: Number.isFinite(Number(threshold.min)) ? Number(threshold.min) : 0,
    max: threshold.max === null || threshold.max === undefined || threshold.max === '' ? null : Number(threshold.max),
    label: String(threshold.label || `Level ${index + 1}`),
    description: String(threshold.description || ''),
  }))
}

const formatScoreRange = threshold => threshold.max === null ? `${threshold.min}+` : `${threshold.min}–${threshold.max}`

// Rules target later answer fields only. This makes dependencies acyclic and
// ensures that hidden answers cannot trigger later rules or contribute points.
const CHOICE_FIELD_TYPES = ['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'dropdown', 'score']
const LOGIC_SOURCE_TYPES = [...CHOICE_FIELD_TYPES, 'shortText', 'longText', 'email', 'phone', 'number', 'vitalTemperature', 'vitalPulse', 'vitalRespiratoryRate', 'vitalSystolicBP', 'vitalDiastolicBP', 'vitalOxygenSaturation', 'vitalBloodGlucose', 'vitalHeight', 'vitalWeight', 'date', 'dateOfBirth', 'dateTime', 'time', 'zipCode', 'usState', 'icd10Code', 'address']

// ---- Healthcare vitals + calculated formulas ----
const VITAL_TYPES = ['vitalTemperature', 'vitalPulse', 'vitalRespiratoryRate', 'vitalSystolicBP', 'vitalDiastolicBP', 'vitalOxygenSaturation', 'vitalBloodGlucose', 'vitalHeight', 'vitalWeight', 'vitalPainScore']
const isVitalType = type => VITAL_TYPES.includes(type)
const isNumericFieldType = type => type === 'number' || isVitalType(type) || type === 'calculated'
// Reference ranges are guidance for adults; they are editable per field and
// only flag the entry in preview — they never block a response by themselves.
const VITAL_CONFIG = {
  vitalTemperature: { label: 'Temperature', keyBase: 'temperature', unitOptions: ['°F', '°C'], defaultUnit: '°F', step: '0.1', decimals: 1, placeholderByUnit: { '°F': 'e.g. 98.6', '°C': 'e.g. 37.0' }, referenceByUnit: { '°F': { low: 97, high: 99.1 }, '°C': { low: 36.1, high: 37.2 } } },
  vitalPulse: { label: 'Pulse rate', keyBase: 'pulse-rate', unitOptions: ['bpm'], defaultUnit: 'bpm', step: '1', decimals: 0, placeholderByUnit: { bpm: 'e.g. 72' }, referenceByUnit: { bpm: { low: 60, high: 100 } } },
  vitalRespiratoryRate: { label: 'Respiratory rate', keyBase: 'respiratory-rate', unitOptions: ['breaths/min'], defaultUnit: 'breaths/min', step: '1', decimals: 0, placeholderByUnit: { 'breaths/min': 'e.g. 16' }, referenceByUnit: { 'breaths/min': { low: 12, high: 20 } } },
  vitalSystolicBP: { label: 'Systolic BP', keyBase: 'systolic-bp', unitOptions: ['mmHg'], defaultUnit: 'mmHg', step: '1', decimals: 0, placeholderByUnit: { mmHg: 'e.g. 120' }, referenceByUnit: { mmHg: { low: 90, high: 120 } } },
  vitalDiastolicBP: { label: 'Diastolic BP', keyBase: 'diastolic-bp', unitOptions: ['mmHg'], defaultUnit: 'mmHg', step: '1', decimals: 0, placeholderByUnit: { mmHg: 'e.g. 80' }, referenceByUnit: { mmHg: { low: 60, high: 80 } } },
  vitalOxygenSaturation: { label: 'Oxygen saturation (SpO₂)', keyBase: 'oxygen-saturation', unitOptions: ['%'], defaultUnit: '%', step: '1', decimals: 0, placeholderByUnit: { '%': 'e.g. 98' }, referenceByUnit: { '%': { low: 95, high: 100 } } },
  vitalBloodGlucose: { label: 'Blood glucose', keyBase: 'blood-glucose', unitOptions: ['mg/dL', 'mmol/L'], defaultUnit: 'mg/dL', step: '1', decimals: 0, placeholderByUnit: { 'mg/dL': 'e.g. 100', 'mmol/L': 'e.g. 5.6' }, referenceByUnit: { 'mg/dL': { low: 70, high: 140 }, 'mmol/L': { low: 3.9, high: 7.8 } } },
  vitalHeight: { label: 'Height', keyBase: 'height', unitOptions: ['cm', 'in'], defaultUnit: 'cm', step: '0.1', decimals: 1, placeholderByUnit: { cm: 'e.g. 170', in: 'e.g. 67' }, referenceByUnit: { cm: { low: null, high: null }, in: { low: null, high: null } } },
  vitalPainScore: { label: 'Pain score (0–10)', keyBase: 'pain-score', unitOptions: ['/10'], defaultUnit: '/10', step: '1', decimals: 0, placeholderByUnit: { '/10': 'e.g. 3' }, referenceByUnit: { '/10': { low: 0, high: 10 } } },
  vitalWeight: { label: 'Weight', keyBase: 'weight', unitOptions: ['kg', 'lb'], defaultUnit: 'kg', step: '0.1', decimals: 1, placeholderByUnit: { kg: 'e.g. 70', lb: 'e.g. 154' }, referenceByUnit: { kg: { low: null, high: null }, lb: { low: null, high: null } } },
}
const vitalUnit = field => field.unit || VITAL_CONFIG[field.type]?.defaultUnit || ''
const vitalReference = field => {
  const config = VITAL_CONFIG[field.type]
  if (!config) return { low: null, high: null }
  const fallback = config.referenceByUnit[vitalUnit(field)] || {}
  return {
    low: field.referenceLow === undefined ? (fallback.low ?? null) : field.referenceLow,
    high: field.referenceHigh === undefined ? (fallback.high ?? null) : field.referenceHigh,
  }
}
const CALCULATION_PRESETS = [
  { id: 'bmi', label: 'BMI — weight (kg) ÷ height (m)²', slots: [{ id: 'weight', label: 'Weight field (kg)' }, { id: 'height', label: 'Height field (cm)' }], resultUnit: 'kg/m²', decimals: 1 },
  { id: 'bsa', label: 'Body surface area — Mosteller √(height × weight ÷ 3600)', slots: [{ id: 'height', label: 'Height field (cm)' }, { id: 'weight', label: 'Weight field (kg)' }], resultUnit: 'm²', decimals: 2 },
  { id: 'map', label: 'Mean arterial pressure (MAP) — diastolic + (systolic − diastolic) ÷ 3', slots: [{ id: 'systolic', label: 'Systolic BP field' }, { id: 'diastolic', label: 'Diastolic BP field' }], resultUnit: 'mmHg', decimals: 0 },
  { id: 'pulsePressure', label: 'Pulse pressure — systolic − diastolic', slots: [{ id: 'systolic', label: 'Systolic BP field' }, { id: 'diastolic', label: 'Diastolic BP field' }], resultUnit: 'mmHg', decimals: 0 },
  { id: 'tempFToC', label: 'Temperature °F → °C', slots: [{ id: 'source', label: 'Temperature field (°F)' }], resultUnit: '°C', decimals: 1 },
  { id: 'tempCToF', label: 'Temperature °C → °F', slots: [{ id: 'source', label: 'Temperature field (°C)' }], resultUnit: '°F', decimals: 1 },
  { id: 'kgToLb', label: 'Weight kg → lb', slots: [{ id: 'source', label: 'Weight field (kg)' }], resultUnit: 'lb', decimals: 1 },
  { id: 'lbToKg', label: 'Weight lb → kg', slots: [{ id: 'source', label: 'Weight field (lb)' }], resultUnit: 'kg', decimals: 1 },
  { id: 'custom', label: 'Custom formula — use field keys like {weight}', slots: [], resultUnit: '', decimals: 2 },
]
const calculationPreset = field => CALCULATION_PRESETS.find(preset => preset.id === field?.calculationPreset) || CALCULATION_PRESETS.find(preset => preset.id === 'custom')
const presetCalculationText = (field, fields) => {
  const preset = calculationPreset(field)
  if (!preset || preset.id === 'custom') return field?.calculation || ''
  const keyOf = slot => { const source = (fields || []).find(item => item.id === field?.calcSources?.[slot]); return source ? `{${source.key}}` : `{${slot}}` }
  if (preset.id === 'bmi') return `${keyOf('weight')} / ((${keyOf('height')} / 100) ^ 2)`
  if (preset.id === 'bsa') return `sqrt((${keyOf('height')} * ${keyOf('weight')}) / 3600)`
  if (preset.id === 'map') return `${keyOf('diastolic')} + ((${keyOf('systolic')} - ${keyOf('diastolic')}) / 3)`
  if (preset.id === 'pulsePressure') return `${keyOf('systolic')} - ${keyOf('diastolic')}`
  if (preset.id === 'tempFToC') return `(${keyOf('source')} - 32) * 5 / 9`
  if (preset.id === 'tempCToF') return `${keyOf('source')} * 9 / 5 + 32`
  if (preset.id === 'kgToLb') return `${keyOf('source')} * 2.20462`
  if (preset.id === 'lbToKg') return `${keyOf('source')} / 2.20462`
  return field?.calculation || ''
}
// Safe formula evaluator: numbers, + - * / % ^, brackets and sqrt/round/abs/min/max.
// Field values are referenced with {field-key}; no arbitrary code ever runs.
const evaluateFormula = (expression, resolve) => {
  const text = String(expression || '')
  if (!text.trim()) return null
  let pos = 0
  const skip = () => { while (text[pos] === ' ' || text[pos] === '\t') pos += 1 }
  const parseExpression = () => {
    let value = parseTerm()
    for (;;) { skip(); if (text[pos] === '+') { pos += 1; value += parseTerm() } else if (text[pos] === '-') { pos += 1; value -= parseTerm() } else return value }
  }
  const parseTerm = () => {
    let value = parsePower()
    for (;;) { skip(); if (text[pos] === '*') { pos += 1; value *= parsePower() } else if (text[pos] === '/') { pos += 1; const divisor = parsePower(); if (divisor === 0) throw new Error('divide'); value /= divisor } else if (text[pos] === '%') { pos += 1; value %= parsePower() } else return value }
  }
  const parsePower = () => {
    const base = parseUnary()
    skip()
    if (text[pos] === '^') { pos += 1; return Math.pow(base, parsePower()) }
    return base
  }
  const parseUnary = () => { skip(); if (text[pos] === '-') { pos += 1; return -parseUnary() } if (text[pos] === '+') { pos += 1; return parseUnary() } return parsePrimary() }
  const parsePrimary = () => {
    skip()
    if (text[pos] === '(') { pos += 1; const value = parseExpression(); skip(); if (text[pos] !== ')') throw new Error('paren'); pos += 1; return value }
    if (text[pos] === '{') {
      const end = text.indexOf('}', pos)
      if (end < 0) throw new Error('brace')
      const name = text.slice(pos + 1, end).trim()
      pos = end + 1
      const value = resolve(name)
      if (value === null || value === undefined || !Number.isFinite(Number(value))) throw new Error('missing')
      return Number(value)
    }
    const numberMatch = /^[0-9]*\.?[0-9]+/.exec(text.slice(pos))
    if (numberMatch) { pos += numberMatch[0].length; return Number(numberMatch[0]) }
    const nameMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(pos))
    if (nameMatch) {
      const name = nameMatch[0]
      pos += name.length
      skip()
      if (text[pos] === '(') {
        pos += 1
        const args = []
        skip()
        if (text[pos] !== ')') { args.push(parseExpression()); skip(); while (text[pos] === ',') { pos += 1; args.push(parseExpression()); skip() } }
        if (text[pos] !== ')') throw new Error('paren')
        pos += 1
        const fn = { sqrt: Math.sqrt, round: Math.round, abs: Math.abs, min: Math.min, max: Math.max }[name.toLowerCase()]
        if (!fn) throw new Error('fn')
        return fn(...args)
      }
      const value = resolve(name)
      if (value === null || value === undefined || !Number.isFinite(Number(value))) throw new Error('missing')
      return Number(value)
    }
    throw new Error('token')
  }
  try {
    const value = parseExpression()
    skip()
    return pos >= text.length && Number.isFinite(value) ? value : null
  } catch { return null }
}
const roundCalculated = (value, decimals) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null
  const places = Math.max(0, Math.min(4, Number.isFinite(Number(decimals)) ? Number(decimals) : 2))
  return Number(Number(value).toFixed(places))
}
// Computes every calculated field from an answers-by-field-id map. Iterates so
// a calculated field can feed another calculated field.
const evaluateCalculatedFields = (fields, answers) => {
  const all = flattenFields(fields || [])
  const calculated = all.filter(field => field.type === 'calculated')
  const byKey = {}
  all.forEach(field => { if (field.key && !(field.key in byKey)) byKey[field.key] = field })
  const computed = {}
  const numericValue = id => {
    if (computed[id] !== undefined) return computed[id]
    const raw = answers?.[id]
    return raw === '' || raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? null : Number(raw)
  }
  for (let pass = 0; pass <= calculated.length; pass += 1) {
    let progressed = false
    calculated.forEach(field => {
      if (computed[field.id] !== undefined) return
      const preset = calculationPreset(field)
      const sources = field.calcSources || {}
      const sourceValue = slot => sources[slot] ? numericValue(sources[slot]) : null
      let value = null
      if (preset && preset.id !== 'custom') {
        const values = preset.slots.map(slot => sourceValue(slot.id))
        if (values.every(item => item !== null)) {
          if (preset.id === 'bmi') value = values[0] / Math.pow(values[1] / 100, 2)
          else if (preset.id === 'bsa') value = Math.sqrt(values[0] * values[1] / 3600)
          else if (preset.id === 'map') value = values[1] + (values[0] - values[1]) / 3
          else if (preset.id === 'pulsePressure') value = values[0] - values[1]
          else if (preset.id === 'tempFToC') value = (values[0] - 32) * 5 / 9
          else if (preset.id === 'tempCToF') value = values[0] * 9 / 5 + 32
          else if (preset.id === 'kgToLb') value = values[0] * 2.20462
          else if (preset.id === 'lbToKg') value = values[0] / 2.20462
        }
      } else {
        value = evaluateFormula(field.calculation, name => {
          const target = byKey[name] || all.find(item => item.id === name)
          return target ? numericValue(target.id) : null
        })
      }
      const rounded = roundCalculated(value, field.decimalPlaces ?? preset?.decimals)
      if (rounded !== null) { computed[field.id] = rounded; progressed = true }
    })
    if (!progressed) break
  }
  return computed
}
const formulaIssue = (field, fields) => {
  if (!field || field.type !== 'calculated') return ''
  const preset = calculationPreset(field)
  if (preset && preset.id !== 'custom') {
    for (const slot of preset.slots) {
      const source = (fields || []).find(item => item.id === field.calcSources?.[slot.id])
      if (!source) return `Choose the ${slot.label.toLowerCase()} for “${field.label}”.`
      if (source.id === field.id || !isNumericFieldType(source.type)) return `“${field.label}” can only use numeric or vital fields.`
    }
    return ''
  }
  if (!String(field.calculation || '').trim()) return `Add a formula for “${field.label}”.`
  const known = new Set((fields || []).flatMap(item => [item.key, item.id].filter(Boolean)))
  const refs = [...String(field.calculation).matchAll(/\{([^}]+)\}/g)].map(match => match[1].trim())
  const unknown = refs.find(name => !known.has(name))
  if (unknown) return `Formula for “${field.label}” uses unknown field “${unknown}”. Use a field key in {curly braces}.`
  return ''
}

const logicFieldsFor = fields => {
  const visit = (items, repeatOwner = null) => (items || []).flatMap(field => {
    if (field.type === 'section') return visit(field.children, field.repeatable ? field.id : repeatOwner)
    if (field.type === 'multiColumnRow') return visit(field.children, repeatOwner)
    return ['hidden', 'calculated', 'newClaim'].includes(field.type) ? [] : [{ ...field, __repeatOwner: repeatOwner }]
  })
  return visit(fields)
}
const findICD10 = value => { const text = String(value || '').trim().toLowerCase(); if (!text) return null; return ICD10_COMMON.find(item => item.code.toLowerCase() === text || `${item.code} — ${item.description}`.toLowerCase() === text || `${item.code} - ${item.description}`.toLowerCase() === text) || null }
const isICD10Format = value => /^[A-TV-Z][0-9][0-9AB]?(\.[0-9A-TV-Z]{1,4})?$/i.test(String(value || '').trim())
const answerOptionsFor = field => field?.type === 'usState' ? US_STATES.map(state => state.name) : CHOICE_FIELD_TYPES.includes(field?.type) ? (field.options || (field.type === 'yesNo' ? ['Yes', 'No'] : [])) : null
const answerMatches = (answer, value) => {
  if (!previewHasValue(answer)) return false
  return Array.isArray(answer) ? answer.some(item => String(item) === String(value)) : String(answer) === String(value)
}
let configSequence = 0
const configId = prefix => `${prefix}-${Date.now().toString(36)}-${++configSequence}`
const repeatFieldStorageKey = fieldId => `__repeatFieldEntries:${fieldId}`
const repeatContainerStorageKey = containerId => `__repeatContainerEntries:${containerId}`

const logicRuleIssue = (rule, fields) => {
  const source = fields.find(field => field.id === rule.sourceFieldId)
  const target = fields.find(field => field.id === rule.targetFieldId)
  if (!source || !LOGIC_SOURCE_TYPES.includes(source.type)) return 'Choose an existing supported source question.'
  if (!target) return 'Choose an existing target question.'
  if (source.__repeatOwner && source.__repeatOwner !== target.__repeatOwner) return 'A question inside a repeatable section can only control another question in the same section.'
  if (fields.indexOf(target) <= fields.indexOf(source)) return 'The target question must come after the source question.'
  if (!['is', 'isNot'].includes(rule.operator)) return 'Choose a condition.'
  if (!['show', 'hide'].includes(rule.action)) return 'Choose show or hide.'
  if (rule.value === undefined || rule.value === null || !String(rule.value).trim()) return 'Choose or enter an answer.'
  const options = answerOptionsFor(source)
  if (options && !options.some(option => String(option) === String(rule.value))) return 'The answer no longer exists on the source question.'
  return ''
}
const scoringItemIssue = (item, fields) => {
  const field = fields.find(candidate => candidate.id === item.fieldId)
  if (!field || !CHOICE_FIELD_TYPES.includes(field.type)) return 'Choose an existing choice question.'
  const options = answerOptionsFor(field) || []
  if (item.value === undefined || item.value === null || !options.some(option => String(option) === String(item.value))) return 'Choose an answer from the question.'
  if (item.points === '' || item.points === null || item.points === undefined || !Number.isFinite(Number(item.points))) return 'Enter valid points.'
  return ''
}
const duplicateScoringItems = items => {
  const seen = new Set(), duplicate = new Set()
  items.forEach(item => {
    if (!item.fieldId || item.value === undefined || item.value === '') return
    const key = JSON.stringify([item.fieldId, String(item.value)])
    if (seen.has(key)) duplicate.add(key)
    seen.add(key)
  })
  return duplicate
}
const thresholdIssues = thresholds => {
  const errors = []
  thresholds.forEach((item, index) => {
    const min = Number(item.min), max = item.max === null || item.max === '' ? null : Number(item.max)
    if (item.min === '' || item.min === null || item.min === undefined || !Number.isFinite(min) || (max !== null && (!Number.isFinite(max) || max < min))) errors.push(`Score range ${index + 1} is invalid.`)
    if (!String(item.label || '').trim()) errors.push(`Score range ${index + 1} needs a label.`)
    thresholds.slice(0, index).forEach(previous => {
      const previousMax = previous.max === null || previous.max === '' ? Infinity : Number(previous.max)
      const thisMax = max === null ? Infinity : max
      if (Number(previous.min) <= thisMax && min <= previousMax) errors.push('Score ranges must not overlap.')
    })
  })
  return [...new Set(errors)]
}
const calculateVisibility = (form, answers) => {
  const fields = logicFieldsFor(form.fields), result = {}
  const validRules = (form.logicRules || []).filter(rule => rule.enabled && !logicRuleIssue(rule, fields))
  fields.forEach(field => {
    const targetRules = validRules.filter(rule => rule.targetFieldId === field.id)
    const showRules = targetRules.filter(rule => rule.action === 'show')
    const matches = rule => {
      const answer = result[rule.sourceFieldId] === false ? undefined : answers[rule.sourceFieldId]
      if (!previewHasValue(answer)) return false
      const equal = answerMatches(answer, rule.value)
      return rule.operator === 'isNot' ? !equal : equal
    }
    result[field.id] = (!showRules.length || showRules.some(matches)) && !targetRules.some(rule => rule.action === 'hide' && matches(rule))
  })
  return result
}
const calculatePreviewScore = (form, answers, visibility) => {
  const fields = logicFieldsFor(form.fields)
  return (form.scoreItems || []).reduce((sum, item) => !scoringItemIssue(item, fields) && visibility[item.fieldId] !== false && answerMatches(answers[item.fieldId], item.value) ? sum + Number(item.points) : sum, 0)
}

const makeNewForm = (template = false) => ({
  id: `new-form-${Date.now()}`,
  name: '',
  description: '',
  status: 'Draft',
  version: '1.0',
  responses: null,
  completion: null,
  updated: 'Not saved yet',
  owner: '',
  tags: template ? ['Template'] : ['Draft'],
  accent: template ? 'violet' : 'teal'
})

const slugify = value => String(value || 'field').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'field'

const RESPONSE_LENGTH_LIMITS = Object.freeze({
  shortText: { minLength: 0, maxLength: 120, hardMax: 500, unit: 'characters' },
  longText: { minLength: 0, maxLength: 4000, hardMax: 10000, unit: 'characters' },
  email: { minLength: 0, maxLength: 254, hardMax: 254, unit: 'characters' },
  phone: { minLength: 10, maxLength: 12, hardMax: 12, unit: 'digits' },
  address: { minLength: 0, maxLength: 300, hardMax: 2000, unit: 'characters' },
  number: { minLength: 0, maxLength: 20, hardMax: 32, unit: 'characters' },
  usState: { minLength: 0, maxLength: 50, hardMax: 50, unit: 'characters' },
  icd10Code: { minLength: 0, maxLength: 100, hardMax: 100, unit: 'characters' },
  repeatGroup: { minLength: 0, maxLength: 500, hardMax: 2000, unit: 'characters' },
  ...Object.fromEntries(VITAL_TYPES.map(type => [type, { minLength: 0, maxLength: 20, hardMax: 32, unit: 'characters' }])),
})

const responseLimitsFor = field => {
  const base = RESPONSE_LENGTH_LIMITS[field?.type]
  if (!base) return null
  const minValue = Number(field?.minLength)
  const maxValue = Number(field?.maxLength)
  const minLength = Number.isInteger(minValue) && minValue >= 0 ? Math.min(minValue, base.hardMax) : base.minLength
  const maxLength = Number.isInteger(maxValue) && maxValue > 0 ? Math.min(maxValue, base.hardMax) : base.maxLength
  return { ...base, minLength, maxLength }
}

const regeneratedFieldKey = (field, nextType, nextLabel) => {
  const parts = String(field?.id || '').split('-')
  if (parts.length < 3) return String(field?.key || '')
  const suffix = parts.slice(-2).join('-')
  const previousIdType = parts[0]
  const previousIdLabel = FIELD_TYPE_LABELS[previousIdType]
  const currentTypeLabel = FIELD_TYPE_LABELS[field?.type]
  const currentKey = String(field?.key || '')
  const oldGeneratedKey = previousIdLabel ? `${slugify(previousIdLabel)}-${suffix}` : ''
  const currentGeneratedKey = currentTypeLabel ? `${slugify(currentTypeLabel)}-${suffix}` : ''
  const isAutoKey = currentKey === currentGeneratedKey || (field?.type !== previousIdType && currentKey === oldGeneratedKey)
  return isAutoKey ? `${slugify(nextLabel || FIELD_TYPE_LABELS[nextType] || nextType)}-${suffix}` : currentKey
}

const updateFormulaFieldKeys = (fields, oldKey, newKey) => (fields || []).map(field => ({
  ...field,
  calculation: typeof field.calculation === 'string' ? field.calculation.split(`{${oldKey}}`).join(`{${newKey}}`) : field.calculation,
  children: updateFormulaFieldKeys(field.children, oldKey, newKey),
}))

const validateForm = form => {
  const errors = []
  if (!isUsableFormTitle(form.name)) errors.push('Form title is required before saving or publishing.')
  const keys = new Set()
  const visit = field => {
    if (field.type === 'multiColumnRow') {
      ;(field.children || []).forEach(visit)
      return
    }
    if (field.type === 'section' && !String(field.label || '').trim()) errors.push('Every section needs a title.')
    if (!['section', 'displayText'].includes(field.type) && !String(field.label || '').trim()) errors.push('Every answer field needs a question label.')
    if (field.key && keys.has(field.key)) errors.push(`Field key “${field.key}” is used more than once.`)
    if (field.key) keys.add(field.key)
    const responseLimit = RESPONSE_LENGTH_LIMITS[field.type]
    if (responseLimit) {
      const minLength = Number(field.minLength ?? responseLimit.minLength)
      const maxLength = Number(field.maxLength ?? responseLimit.maxLength)
      if (!Number.isInteger(minLength) || minLength < 0 || minLength > responseLimit.hardMax) errors.push(`“${field.label}” has an invalid minimum ${responseLimit.unit} limit.`)
      if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > responseLimit.hardMax) errors.push(`“${field.label}” may accept at most ${responseLimit.hardMax} ${responseLimit.unit}.`)
      if (Number.isFinite(minLength) && Number.isFinite(maxLength) && minLength > maxLength) errors.push(`Minimum ${responseLimit.unit} cannot exceed maximum ${responseLimit.unit} for “${field.label}”.`)
    }
    if (field.type === 'table' && ((field.columns || []).length < 2 || (field.rows || []).length < 1 || [...(field.columns || []), ...(field.rows || [])].some(value => !String(value || '').trim()))) errors.push(`Table “${field.label}” needs at least two named columns and one named row.`)
    if (['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'dropdown', 'score'].includes(field.type) && (field.options || []).some(option => !String(option || '').trim())) errors.push(`Remove empty answer options from “${field.label}”.`)
    if (field.type === 'section') (field.children || []).forEach(visit)
  }
  form.fields.forEach(visit)
  flattenFields(form.fields).forEach(field => {
    if (isVitalType(field.type)) {
      const reference = vitalReference(field)
      if (reference.low !== null && reference.low !== '' && reference.high !== null && reference.high !== '' && Number(reference.low) > Number(reference.high)) errors.push(`Usual range for “${field.label}” has a low value above the high value.`)
    }
    if (field.type === 'calculated') { const issue = formulaIssue(field, flattenFields(form.fields)); if (issue) errors.push(issue) }
  })
  const answerFields = logicFieldsFor(form.fields)
  ;(form.logicRules || []).forEach((rule, index) => {
    if (rule.enabled) { const issue = logicRuleIssue(rule, answerFields); if (issue) errors.push(`Logic rule ${index + 1}: ${issue}`) }
  })
  return [...new Set(errors)]
}

let fieldSequence = 0

// Choice layout is independent of whether one or multiple answers are allowed.
const getChoiceLayout = field => field.choiceLayout === 'horizontal' || field.choiceLayout === 'vertical' ? field.choiceLayout : (['radio', 'checkbox'].includes(field.type) ? 'horizontal' : 'vertical')

const createField = type => {
  const definition = FIELD_LIBRARY.find(item => item.type === type) || FIELD_LIBRARY[0]
  const sequence = `${Date.now().toString(36)}-${fieldSequence += 1}`
  const id = `${type}-${Date.now()}-${sequence}`
  const defaultKey = `${slugify(definition.label)}-${sequence}`
  const base = {
    id,
    type,
    label: definition.label,
    key: defaultKey,
    help: definition.description,
    required: false,
    repeatable: false,
    ...(RESPONSE_LENGTH_LIMITS[type] ? { minLength: RESPONSE_LENGTH_LIMITS[type].minLength, maxLength: RESPONSE_LENGTH_LIMITS[type].maxLength } : {}),
    mapping: `QuestionnaireResponse.item[${defaultKey}]`,
    mappingCode: defaultKey
  }

  if (type === 'displayText') Object.assign(base, { label: '', help: '', noteText: 'Enter your note or instructions here.', textColor: '#334155', backgroundColor: '#ffffff', fontSize: 14, noteBold: false, mapping: '', mappingCode: '' })
  if (['singleChoice', 'radio', 'dropdown'].includes(type)) base.options = ['Option 1', 'Option 2', 'Option 3']
  if (['multiChoice', 'checkbox'].includes(type)) base.options = ['Option 1', 'Option 2', 'Option 3']
  if (['radio', 'checkbox'].includes(type)) base.choiceLayout = 'horizontal'
  if (type === 'yesNo') base.options = ['Yes', 'No']
  if (type === 'score') {
    base.options = ['Never', 'Sometimes', 'Often', 'Always']
    base.help = 'Assign a clinical score to each response.'
  }
  if (type === 'email') {
    base.label = 'Email address'
    base.key = `email-address-${sequence}`
    base.placeholder = 'name@example.com'
    base.validation = 'Email · standard format'
  }
  if (type === 'phone') {
    base.label = 'Best phone number'
    base.key = `phone-number-${sequence}`
    base.placeholder = '(555) 555-0123'
    base.validation = 'Phone · US format'
  }
  if (type === 'address') {
    base.label = 'Home address'
    base.key = `home-address-${sequence}`
    base.placeholder = 'Street, city, state, ZIP'
  }
  if (type === 'zipCode') {
    base.placeholder = '12345'
    base.validation = 'US ZIP code · exactly 5 digits'
    base.zipLength = '5'
    base.maxLength = 5
  }
  if (type === 'usState') base.placeholder = 'Search or select a US state'
  if (type === 'dateOfBirth') {
    base.label = 'Date of birth'
    base.key = `date-of-birth-${sequence}`
    base.placeholder = 'MM / DD / YYYY'
    base.validation = 'Date · no future dates'
    base.mapping = 'Patient.birthDate'
    base.mappingCode = 'birthDate'
  }
  if (type === 'dateTime') base.placeholder = 'MM / DD / YYYY · 00:00 AM'
  if (type === 'time') base.placeholder = '00:00 AM'
  if (type === 'icd10Code') {
    base.label = 'ICD-10 code'
    base.key = `icd-10-code-${sequence}`
    base.help = 'Search by code or diagnosis name.'
    base.placeholder = 'Search code or diagnosis (e.g. E11.9)'
    base.validation = 'ICD-10 code'
  }
  if (type === 'diagnosisSection') {
    const make = (childType, label, keyBase, extra = {}) => {
      const child = createField(childType)
      const suffix = String(child.key || child.id).split('-').pop()
      const key = `${keyBase}-${suffix}`
      return { ...child, label, key, mapping: `QuestionnaireResponse.item[${key}]`, mappingCode: key, ...extra }
    }
    const makeRow = children => ({ id: `multiColumnRow-${Date.now()}-${fieldSequence += 1}`, type: 'multiColumnRow', label: 'Multi-column row', key: `diagnosis-row-${fieldSequence}`, help: '', required: false, mapping: undefined, mappingCode: undefined, columnCount: children.length, columnWidths: allocateColumnWidths(children.map(() => 1)), children })
    return {
      ...base,
      type: 'section',
      label: 'Diagnosis (ICD-10)',
      key: `diagnosis-${sequence}`,
      help: 'Add one entry for each diagnosis. Use + to add another diagnosis.',
      accordion: false,
      accordionDefaultOpen: true,
      repeatable: true,
      mapping: undefined,
      mappingCode: undefined,
      children: [
        makeRow([
          make('shortText', 'Diagnosis', 'diagnosis-name', { required: true, placeholder: 'e.g. Type 2 diabetes mellitus' }),
          make('icd10Code', 'ICD-10 code', 'diagnosis-icd10', { required: true }),
        ]),
        makeRow([
          make('dropdown', 'Diagnosis type', 'diagnosis-type', { options: ['Primary', 'Secondary', 'Differential', 'Working', 'Final', 'Rule out'] }),
          make('dropdown', 'Status', 'diagnosis-status', { options: ['Active', 'Chronic', 'Resolved', 'Recurrent', 'In remission', 'ruled out'] }),
          make('date', 'Date of diagnosis', 'diagnosis-date', {}),
        ]),
        makeRow([
          make('dropdown', 'Severity', 'diagnosis-severity', { options: ['Mild', 'Moderate', 'Severe', 'Unspecified'] }),
          make('dropdown', 'Side (laterality)', 'diagnosis-laterality', { options: ['Not applicable', 'Left', 'Right', 'Bilateral'] }),
          make('dropdown', 'Course', 'diagnosis-course', { options: ['Acute', 'Chronic', 'Acute on chronic', 'Unspecified'] }),
        ]),
        make('longText', 'Clinical notes', 'diagnosis-notes', { placeholder: 'Notes about this diagnosis…' }),
      ],
    }
  }
  if (type === 'medicineSection') {
    const make = (childType, label, keyBase, extra = {}) => {
      const child = createField(childType)
      const suffix = String(child.key || child.id).split('-').pop()
      const key = `${keyBase}-${suffix}`
      return { ...child, label, key, mapping: `QuestionnaireResponse.item[${key}]`, mappingCode: key, ...extra }
    }
    const makeRow = children => ({ id: `multiColumnRow-${Date.now()}-${fieldSequence += 1}`, type: 'multiColumnRow', label: 'Multi-column row', key: `medicine-row-${fieldSequence}`, help: '', required: false, mapping: undefined, mappingCode: undefined, columnCount: children.length, columnWidths: allocateColumnWidths(children.map(() => 1)), children })
    const instructions = make('longText', 'Special instructions', 'medicine-instructions', { placeholder: 'e.g. Take after food. Stop and call the clinic if a rash appears.' })
    return {
      ...base,
      type: 'section',
      label: 'Medicines',
      key: `medicines-${sequence}`,
      help: 'Add one entry for each medicine. Use + to add another medicine.',
      accordion: false,
      accordionDefaultOpen: true,
      repeatable: true,
      mapping: undefined,
      mappingCode: undefined,
      children: [
        makeRow([
          make('shortText', 'Medicine name', 'medicine-name', { required: true, placeholder: 'e.g. Paracetamol' }),
          make('number', 'Strength / dose', 'medicine-strength', { placeholder: 'e.g. 500' }),
          make('dropdown', 'Unit', 'medicine-unit', { options: ['mg', 'mcg', 'g', 'mL', 'IU', 'tablet(s)', 'capsule(s)', 'drop(s)', 'puff(s)'] }),
        ]),
        makeRow([
          make('dropdown', 'Route', 'medicine-route', { options: ['Oral (by mouth)', 'Intravenous (IV)', 'Intramuscular (IM)', 'Subcutaneous (SC)', 'Topical (skin)', 'Inhalation', 'Sublingual (under tongue)', 'Rectal', 'Eye drops', 'Ear drops'] }),
          make('dropdown', 'Frequency', 'medicine-frequency', { options: ['Once daily', 'Twice daily', 'Three times daily', 'Four times daily', 'Every 4 hours', 'Every 6 hours', 'Every 8 hours', 'Every 12 hours', 'Once weekly', 'At bedtime', 'As needed (PRN)'] }),
          make('dropdown', 'Timing', 'medicine-timing', { options: ['Before food', 'After food', 'With food', 'On empty stomach', 'Any time'] }),
        ]),
        makeRow([
          make('number', 'Duration (days)', 'medicine-duration-days', { placeholder: 'e.g. 5' }),
          make('date', 'Start date', 'medicine-start-date', {}),
          make('number', 'Quantity', 'medicine-quantity', { placeholder: 'e.g. 10' }),
        ]),
        makeRow([
          make('number', 'Refills', 'medicine-refills', { placeholder: 'e.g. 0' }),
          make('shortText', 'Reason for medicine', 'medicine-reason', { placeholder: 'e.g. Fever' }),
        ]),
        instructions,
      ],
    }
  }
  if (type === 'section') {
    base.label = 'New section'
    base.key = `section-${sequence}`
    base.help = 'Add a short description to guide the respondent.'
    base.accordion = false
    base.accordionDefaultOpen = true
    base.repeatable = false
    base.children = []
    base.mapping = undefined
    base.mappingCode = undefined
  }
  if (type === 'newClaim') {
    base.label = 'New claim'
    base.help = 'Button action will be added later.'
    base.mapping = undefined
    base.mappingCode = undefined
    base.required = false
  }
  if (type === 'statusPrinted' || type === 'statusFiled' || type === 'statusReady' || type === 'statusInactive' || type === 'statusAuditReady' || type === 'statusLocked') {
    const statusLabels = {
      statusPrinted: 'Printed',
      statusFiled: 'Filed',
      statusReady: 'Ready',
      statusInactive: 'Inactive',
      statusAuditReady: 'Audit ready',
      statusLocked: 'Lock'
    }
    base.label = statusLabels[type]
    base.help = `Form status: ${statusLabels[type]}`
    base.mapping = undefined
    base.mappingCode = undefined
    base.required = false
    base.statusFlag = type.replace('status', '').toLowerCase()
  }
  if (type === 'signature') {
    base.label = 'Signature acknowledgement'
    base.key = `signature-acknowledgement-${sequence}`
    base.required = true
    base.signatureMethod = 'both'
    base.mapping = `QuestionnaireResponse.item[${base.key}]`
  }
  if (type === 'bodyDiagram') {
    base.label = 'Where is the concern located?'
    base.key = `body-location-${sequence}`
    base.bodyAreas = ['Head', 'Neck', 'Chest', 'Abdomen', 'Back', 'Left arm', 'Right arm', 'Left leg', 'Right leg']
  }
  if (type === 'table') {
    base.label = 'Health history matrix'
    base.key = `health-history-matrix-${sequence}`
    base.columns = ['Item', 'Yes', 'No', 'Notes']
    base.rows = ['Allergies', 'Medications', 'Prior surgery']
  }
  if (type === 'repeatGroup') {
    base.label = 'Additional household member'
    base.key = `household-member-${sequence}`
    base.help = 'Respondents can add another item when they need to repeat this group.'
    base.repeatLabel = 'Add another member'
  }
  if (type === 'consent') {
    base.label = 'Patient consent acknowledgement'
    base.key = `consent-acknowledgement-${sequence}`
    base.required = true
    base.consentText = 'I agree and acknowledge'
    base.mapping = `QuestionnaireResponse.item[${base.key}]`
  }
  if (isVitalType(type)) {
    const config = VITAL_CONFIG[type]
    base.label = config.label
    base.key = `${config.keyBase}-${sequence}`
    base.help = ''
    base.unit = config.defaultUnit
    base.step = config.step
    base.decimalPlaces = config.decimals
    base.placeholder = config.placeholderByUnit[config.defaultUnit] || ''
    const reference = config.referenceByUnit[config.defaultUnit] || {}
    base.referenceLow = reference.low ?? null
    base.referenceHigh = reference.high ?? null
    base.validation = `Number · ${config.defaultUnit}`
    base.mapping = `QuestionnaireResponse.item[${base.key}]`
    base.mappingCode = base.key
  }
  if (type === 'number') {
    base.placeholder = 'Enter a number'
  }
  const FORMULA_PALETTE = { formulaBmi: ['bmi', 'BMI'], formulaMap: ['map', 'Mean arterial pressure'], formulaPulsePressure: ['pulsePressure', 'Pulse pressure'], formulaBsa: ['bsa', 'Body surface area'], formulaTempFToC: ['tempFToC', 'Temperature (C)'], formulaTempCToF: ['tempCToF', 'Temperature (F)'], formulaKgToLb: ['kgToLb', 'Weight (lb)'], formulaLbToKg: ['lbToKg', 'Weight (kg)'] }
  if (FORMULA_PALETTE[type]) {
    const [presetId, label] = FORMULA_PALETTE[type]
    const preset = CALCULATION_PRESETS.find(item => item.id === presetId)
    base.type = 'calculated'
    base.label = label
    base.key = `${slugify(label)}-${sequence}`
    base.help = 'Calculated automatically from other answers.'
    base.calculationPreset = presetId
    base.calcSources = {}
    base.calculation = ''
    base.resultUnit = preset?.resultUnit || ''
    base.decimalPlaces = preset?.decimals ?? 2
    base.mapping = `QuestionnaireResponse.item[${base.key}]`
    base.mappingCode = base.key
  }
  if (type === 'vitalBloodPressure') {
    const systolic = createField('vitalSystolicBP')
    const diastolic = createField('vitalDiastolicBP')
    return { ...base, type: 'multiColumnRow', label: 'Blood pressure (BP)', key: `blood-pressure-${sequence}`, help: '', mapping: undefined, mappingCode: undefined, columnCount: 2, columnWidths: [50, 50], children: [systolic, diastolic] }
  }
  if (type === 'calculated') {
    base.label = 'Calculated result'
    base.key = `calculated-result-${sequence}`
    base.help = 'Calculated automatically from other answers.'
    base.calculationPreset = 'custom'
    base.calcSources = {}
    base.calculation = ''
    base.resultUnit = ''
    base.decimalPlaces = 2
    base.mapping = `QuestionnaireResponse.item[${base.key}]`
  }
  if (type === 'hidden') {
    base.label = 'Appointment source'
    base.key = `appointment-source-${sequence}`
    base.required = false
    base.value = 'patient-portal'
    base.mapping = `Encounter.extension[${base.key}]`
  }
  if (type === 'multiColumnRow') {
    const first = createField('shortText')
    first.label = 'Field'
    first.key = `field-${sequence}`
    first.mapping = `QuestionnaireResponse.item[${first.key}]`
    first.mappingCode = first.key
    return {
      ...base,
      label: 'Multi-column row',
      key: `multi-column-row-${sequence}`,
      mapping: undefined,
      mappingCode: undefined,
      columnCount: 1,
      columnWidths: [100],
      children: [first]
    }
  }
  return base
}

const formatNumber = value => value === null || value === undefined ? '—' : new Intl.NumberFormat('en-US').format(value)

const formatUpdated = value => {
  if (!value) return 'Not saved yet'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

const nextVersionLabel = value => {
  const [major, minor] = String(value || '1.0').split('.').map(Number)
  return `${Number.isFinite(major) ? major : 1}.${(Number.isFinite(minor) ? minor : 0) + 1}`
}

function StatusBadge({ status }) {
  const safeStatus = String(status || 'Draft')
  return <span className={`fb-status fb-status--${safeStatus.toLowerCase()}`}><span className='fb-status__dot' />{safeStatus}</span>
}

function Toast({ toast, onClose }) {
  if (!toast) return null
  return (
    <div className='fb-toast' role='status'>
      <span className='fb-toast__icon'><Icon name='CheckCircle' size={16} /></span>
      <span>{toast}</span>
      <button type='button' className='fb-icon-button fb-icon-button--small' onClick={onClose} aria-label='Dismiss notification'><Icon name='X' size={14} /></button>
    </div>
  )
}

function LibraryView({ forms, total, page = 1, pageSize = 10, onOpen, onCreate, onUseTemplate, onArchive, onRename, onDuplicate, onDelete, loading, error, onRetry, onFiltersChange }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All forms')
  const [view, setView] = useState('list')
  const [menuId, setMenuId] = useState(null)
  const [renameForm, setRenameForm] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const deleteInFlight = useRef(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [expandedFormId, setExpandedFormId] = useState(null)
  // A backend may return inactive rows; never show an explicitly inactive form.
  const activeForms = useMemo(() => forms.filter(form => form.inactive !== true), [forms])
  const filtered = useMemo(() => activeForms.filter(form => {
    const matchesSearch = String(form.name || '').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
    const matchesStatus = status === 'All forms' || (status === 'Drafts' && form.status === 'Draft') || (status === 'Published' && form.status === 'Published') || (status === 'Archived' && form.status === 'Archived')
    return matchesSearch && matchesStatus
  }), [activeForms, search, status])
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const templateFiltered = useMemo(() => FORM_TEMPLATES.filter(template => `${template.name} ${template.description}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [search])

  const toggleMenu = id => setMenuId(current => (current === id ? null : id))
  const selectStatus = nextStatus => {
    setExpandedFormId(null)
    setMenuId(null)
    setStatus(nextStatus)
    const statusValue = {
      'All forms': 'All',
      Drafts: 'Draft',
      Published: 'Published',
      Archived: 'Archived',
      Templates: 'All',
    }[nextStatus] || 'All'
    onFiltersChange({ status: statusValue, page: 1 })
  }
  const startRename = form => { setMenuId(null); setRenameForm(form) }
  const confirmRename = () => { if (renameForm) { onRename(renameForm); setRenameForm(null) } }
  const startDelete = form => { setMenuId(null); setDeleteError(''); setDeleteTarget(form) }
  const closeDelete = () => { if (!deleteInFlight.current) { setDeleteTarget(null); setDeleteError('') } }
  const confirmDelete = async () => {
    if (!deleteTarget || deleteInFlight.current) return
    deleteInFlight.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await onDelete(deleteTarget)
      setExpandedFormId(null)
      setDeleteTarget(null)
    } catch (error) {
      setDeleteError(error?.message || 'The form could not be deleted. Please try again.')
    } finally {
      deleteInFlight.current = false
      setDeleting(false)
    }
  }

  return (
    <div className='fb-page'>
      <div className='fb-library-shell'>
        <header className='fb-library-header'>
          <div className='fb-heading-row'>
            <div>
              <h1>Form library</h1>
              <p className='fb-subtitle'>Build patient-ready forms that stay connected to your EHR workflow.</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><button type='button' className='fb-button fb-button--outline' onClick={onRetry} disabled={loading} aria-label='Refresh form library' title='Refresh form library'><Icon name='RefreshCw' size={15} /> Refresh</button><button type='button' className='fb-button fb-button--primary' onClick={onCreate}><Icon name='Plus' size={16} /> New form</button></div>
          </div>
        </header>

        {error && (
          <div className='fb-inline-callout fb-inline-callout--amber' role='alert'>
            <Icon name='AlertCircle' size={16} />
            <span>Forms could not be loaded. Please try again.</span>
            <button type='button' className='fb-link-button' onClick={onRetry}>Retry</button>
          </div>
        )}

        {loading && (
          <div className='fb-inline-callout fb-inline-callout--teal' role='status'>
            <Icon name='Loader' size={16} />
            <span>Loading forms from the practice workspace…</span>
          </div>
        )}

        <section className='fb-library-stats' aria-label='Form library summary' style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
           <StatCard icon='FileText' label='Total forms' value={total} detail={search.trim() || status !== 'All forms' ? 'Matching server results' : 'Across this practice'} tone='teal' />
          <StatCard icon='Activity' label='Published' value={activeForms.filter(form => form.status === 'Published').length} detail='On this page' tone='green' />
          <StatCard icon='Edit3' label='In progress' value={activeForms.filter(form => form.status === 'Draft').length} detail='On this page' tone='amber' />
        </section>

        <section className='fb-library-card'>
          <div className='fb-section-heading fb-section-heading--library'>
            <div><h2>Your forms</h2><p>Keep reusable questionnaires, consents and screenings in one place.</p></div>
            <div className='fb-view-toggle' aria-label='View options'><button type='button' className={view === 'grid' ? 'is-active' : ''} aria-label='Grid view' onClick={() => setView('grid')}><Icon name='Grid' size={16} /></button><button type='button' className={view === 'list' ? 'is-active' : ''} aria-label='List view' onClick={() => setView('list')}><Icon name='List' size={16} /></button></div>
          </div>
          <div className='fb-library-toolbar'>
             <label className='fb-search'><Icon name='Search' size={16} /><span className='visually-hidden'>Search form titles</span><input value={search} onChange={event => { const value = event.target.value; setSearch(value); setExpandedFormId(null); setMenuId(null); onFiltersChange({ search: value.trim(), page: 1 }) }} placeholder='Search by form title' /></label>
             <div className='fb-filter-row' role='tablist' aria-label='Filter forms'>
               {FORM_STATUS_FILTERS.map(filter => <button type='button' key={filter} role='tab' aria-selected={status === filter} className={`fb-filter-button ${status === filter ? 'is-active' : ''}`} onClick={() => selectStatus(filter)}>{filter}</button>)}
            </div>
            <button type='button' className='fb-button fb-button--quiet' onClick={() => setFilterOpen(current => !current)} aria-expanded={filterOpen}><Icon name='Sliders' size={15} /> Filters {filterOpen ? <Icon name='ChevronUp' size={13} /> : <Icon name='ChevronDown' size={13} />}</button>
          </div>
           {filterOpen && <div className='fb-filter-panel'><span className='fb-muted-label'>Quick filters</span><div className='fb-filter-chips'><button type='button' className='fb-filter-chip' onClick={() => selectStatus('Drafts')}>Drafts</button><button type='button' className='fb-filter-chip' onClick={() => selectStatus('Published')}>Published</button><button type='button' className='fb-filter-chip' onClick={() => selectStatus('Archived')}>Archived</button><button type='button' className='fb-filter-chip' onClick={() => selectStatus('Templates')}>Templates</button><button type='button' className='fb-filter-chip' onClick={() => selectStatus('All forms')}>All forms</button></div></div>}
            {status === 'Templates'
              ? templateFiltered.length
                ? <div className='fb-template-grid'>{templateFiltered.map(template => <TemplateCard key={template.id} template={template} onUse={() => onUseTemplate(template.id)} />)}</div>
                : <div className='fb-empty-state' role='status'><h3>No templates match “{search}”</h3><p>Try another template title or clear the search.</p></div>
              : filtered.length
                ? <div className={view === 'list' ? 'fb-form-list' : 'fb-form-grid'}>{filtered.map(form => <FormCard key={formIdentity(form)} form={form} expanded={expandedFormId === formIdentity(form)} onToggle={() => { const id = formIdentity(form); setExpandedFormId(current => current === id ? null : id); setMenuId(null) }} onOpen={onOpen} onArchive={onArchive} onRename={startRename} onDuplicate={onDuplicate} onDelete={startDelete} menuId={menuId} onToggleMenu={toggleMenu} />)}</div>
                : <EmptyState search={search} status={status} onCreate={onCreate} />}
           {status !== 'Templates' && total > pageSize && <div className='fb-pagination'>
             <span>{search.trim() ? `${filtered.length} matching titles on this page` : `Showing ${filtered.length} of ${total} forms`}</span>
             <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>Rows per page<select className='fb-input' aria-label='Forms per page' value={pageSize} onChange={event => onFiltersChange({ pageSize: Number(event.target.value), page: 1 })} style={{ width: 76, padding: '5px 8px' }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label>
             <div><button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={page <= 1 || loading} aria-label='Previous form page' onClick={() => onFiltersChange({ page: Math.max(1, page - 1) })}><Icon name='ChevronLeft' size={14} /></button><span className='fb-page-number is-active' aria-current='page'>{page} / {pageCount}</span><button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={page >= pageCount || loading} aria-label='Next form page' onClick={() => onFiltersChange({ page: Math.min(pageCount, page + 1) })}><Icon name='ChevronRight' size={14} /></button></div>
           </div>}
        </section>

        {deleteTarget && <ModalShell title='Delete form' subtitle='Please confirm your choice.' onClose={closeDelete} busy={deleting}>
          <div className='fb-bulk-confirm'><span className='fb-bulk-confirm__icon' aria-hidden='true'><Icon name='Trash2' size={21} /></span><div><h3>Delete “{deleteTarget.name || 'Untitled form'}”?</h3><p>This sends a request to mark the form inactive.</p><p>Form ID: {formIdentity(deleteTarget) || 'Unavailable'}</p><p>Existing responses and recovery depend on the backend’s policy.</p>{deleteError && <p className='fb-library-delete-error' role='alert'>{deleteError}</p>}</div></div>
          <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' autoFocus disabled={deleting} onClick={closeDelete}>No</button><button type='button' className='fb-button fb-bulk-confirm__delete' disabled={deleting} onClick={confirmDelete}><Icon name='Trash2' size={15} /> {deleting ? 'Deleting…' : 'Yes, delete'}</button></div>
        </ModalShell>}
        {renameForm && <ModalShell title='Rename form' subtitle='Update the title shown in the library.' onClose={() => setRenameForm(null)}><div className='fb-modal-form'><label className='fb-form-label'>Form name<input className='fb-input' value={renameForm.name} onChange={event => setRenameForm(current => ({ ...current, name: event.target.value }))} /></label></div><div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={() => setRenameForm(null)}>Cancel</button><button type='button' className='fb-button fb-button--primary' onClick={confirmRename}><Icon name='Check' size={15} /> Save name</button></div></ModalShell>}
      </div>
    </div>
  )
}

function StatCard({ icon, label, value, detail, tone, trend }) {
  return <article className='fb-stat-card'><div className={`fb-stat-icon fb-stat-icon--${tone}`}><Icon name={icon} size={18} /></div><div><p>{label}</p><strong>{value}</strong><span className={trend ? 'fb-stat-trend' : ''}>{trend && <Icon name='TrendingUp' size={12} />}{detail}</span></div></article>
}

function FormCard({ form, expanded, onToggle, onOpen, onArchive, onRename, onDuplicate, onDelete, menuId, onToggleMenu }) {
  const identity = formIdentity(form)
  const detailsId = `fb-form-details-${encodeURIComponent(identity)}`
  const isOpen = menuId === identity
  const closeMenu = () => onToggleMenu(null)
  const openBuilder = () => { closeMenu(); onOpen(form) }
  const doRename = () => { closeMenu(); onRename(form) }
  const doDuplicate = () => { closeMenu(); onDuplicate(form) }
  const doArchive = () => { closeMenu(); onArchive(form) }
  const doDelete = () => { closeMenu(); onDelete(form) }
  return <article className={`fb-form-card fb-library-entry ${expanded ? 'is-expanded' : ''}`}>
    <h3 className='fb-library-entry__heading'><button type='button' className='fb-library-entry__trigger' aria-expanded={expanded} aria-controls={detailsId} onClick={onToggle}>
      <span className='fb-library-entry__icon' aria-hidden='true'><Icon name='FileText' size={16} /></span>
      <span className='fb-library-entry__title'>{form.name || 'Untitled form'}</span>
      <Icon name={expanded ? 'ChevronUp' : 'ChevronDown'} size={17} />
    </button></h3>
    <div className='fb-library-entry__details' id={detailsId} hidden={!expanded}>
      <div className='fb-library-entry__detail-head'><div><StatusBadge status={form.status} />{form.owner && <span className='fb-library-entry__owner'>Owner: {form.owner}</span>}</div>
        <div className='fb-form-card__menu'>
          <button type='button' className='fb-icon-button fb-icon-button--small' aria-label={`More actions for ${form.name || 'form'}`} aria-expanded={isOpen} onClick={() => onToggleMenu(identity)}><Icon name='MoreHorizontal' size={17} /></button>
          {isOpen && <div className='fb-popover' role='menu' onMouseDown={event => event.stopPropagation()}>
            <button type='button' role='menuitem' onClick={openBuilder}><Icon name='Layout' size={14} /> Open builder</button>
            <button type='button' role='menuitem' onClick={doRename}><Icon name='Type' size={14} /> Rename</button>
            <button type='button' role='menuitem' onClick={doDuplicate}><Icon name='Copy' size={14} /> Duplicate</button>
            <button type='button' role='menuitem' onClick={doArchive}><Icon name={form.status === 'Archived' ? 'RotateCcw' : 'Archive'} size={14} /> {form.status === 'Archived' ? 'Restore' : 'Archive'}</button>
            <button type='button' role='menuitem' className='fb-library-delete-menu' onClick={doDelete}><Icon name='Trash2' size={14} /> Delete form</button>
          </div>}
        </div>
      </div>
      {form.description && <p className='fb-library-entry__description'>{form.description}</p>}
      {Boolean(form.tags?.length) && <div className='fb-tag-row'>{form.tags.map(tag => <span className='fb-tag' key={tag}>{tag}</span>)}</div>}
      <div className='fb-form-card__metrics'><div><span>Version</span><strong>{form.version || '—'}</strong></div><div><span>Responses</span><strong>{formatNumber(form.responses)}</strong></div><div><span>Completion</span><strong>{form.completion == null ? '—' : `${form.completion}%`}</strong></div></div>
      <div className='fb-form-card__footer'><span><Icon name='Clock' size={13} /> Updated {formatUpdated(form.updated)}</span><button type='button' className='fb-button fb-button--outline fb-button--small' onClick={openBuilder}>{form.status === 'Archived' ? 'View form' : 'Open builder'} <Icon name='ArrowUpRight' size={13} /></button></div>
    </div>
  </article>
}

function TemplateCard({ template, onUse }) {
  return <article className={`fb-template-card fb-template-card--${template.accent}`}><div className='fb-template-card__top'><span className='fb-template-card__icon'><Icon name={template.icon} size={18} /></span><span>{template.items} fields</span></div><h3>{template.name}</h3><p>{template.description}</p><button type='button' className='fb-template-card__link' onClick={onUse}>Use template <Icon name='ArrowRight' size={14} /></button></article>
}

function EmptyState({ search, status, onCreate }) {
  const filtering = Boolean(search.trim()) || status !== 'All forms'
  return <div className='fb-empty-state'><span className='fb-empty-state__icon'><Icon name='Search' size={22} /></span><h3>{filtering ? 'No matching forms on this page' : 'No forms yet'}</h3><p>{filtering ? 'Try another title, change the status filter, or check another page.' : 'Create your first form to start collecting structured responses.'}</p>{!filtering && <button type='button' className='fb-button fb-button--primary' onClick={onCreate}><Icon name='Plus' size={15} /> Create form</button>}</div>
}

function findVisibleHostSidebar(page) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  const maxWidth = Math.min(360, window.innerWidth)
  const selectors = 'aside, nav, [class*="sidebar" i], [class*="sidenav" i], [class*="vertical-menu" i]'
  let bestNode = null
  let bestRight = 0
  for (const node of document.querySelectorAll(selectors)) {
    if (node.closest?.('.fb-page')) continue
    const rect = node.getBoundingClientRect()
    const style = window.getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue
    if (rect.left > 16 || rect.right <= 32 || rect.right > maxWidth || rect.height < window.innerHeight * 0.55) continue
    if (rect.right > bestRight) { bestNode = node; bestRight = rect.right }
  }
  return bestNode
}

function visibleHostSidebarWidth(page) {
  if (typeof window === 'undefined') return 0
  const sidebar = findVisibleHostSidebar(page)
  if (sidebar) return Math.round(sidebar.getBoundingClientRect().right)
  const contentLeft = page?.getBoundingClientRect().left || 0
  return Math.max(0, Math.min(Math.round(contentLeft), Math.min(360, window.innerWidth)))
}

function portalTheme(element) {
  const page = element?.closest('.fb-page')
  if (!page || typeof window === 'undefined') return undefined
  const css = window.getComputedStyle(page)
  // Match the portal's left edge to the host navigation's actual visible
  // width, whether that navigation is expanded, collapsed, or hidden.
  const sidebarWidth = visibleHostSidebarWidth(page)
  const theme = {
    fontFamily: css.fontFamily,
    position: 'fixed',
    inset: `0 0 0 ${sidebarWidth}px`,
    width: 'auto',
    '--fb-app-sidebar-width': `${sidebarWidth}px`,
  }
  for (let index = 0; index < css.length; index += 1) { const name = css.item(index); if (name?.startsWith('--fb-')) theme[name] = css.getPropertyValue(name) }
  theme['--fb-app-sidebar-width'] = `${sidebarWidth}px`
  return theme
}

// Find a visible host navigation bar at the top of the viewport. It can
// otherwise cover a perfectly positioned editor bar behind the application's header.
function visibleHostHeaderBottom(page, shellRect) {
  if (typeof document.elementsFromPoint !== 'function') return 0
  const left = Math.max(1, shellRect.left)
  const right = Math.min(window.innerWidth - 1, shellRect.right)
  if (right <= left) return 0
  const xs = [Math.max(1, Math.min(window.innerWidth - 1, (left + right) / 2)), Math.max(1, right - 12)]
  let bottom = 0
  const visited = new Set()
  for (const x of xs) for (const y of [4, 28, 60, 100]) {
    if (y >= window.innerHeight) continue
    for (const element of document.elementsFromPoint(x, y)) {
      if (element.closest?.('.fb-page')) continue
      for (let node = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        if (visited.has(node)) break
        visited.add(node)
        if (node.contains(page)) continue
        const rect = node.getBoundingClientRect()
        if (rect.top > 12 || rect.bottom <= 0 || rect.bottom > 240 || rect.height < 24 || rect.width < Math.min(300, window.innerWidth * .55)) continue
        const css = window.getComputedStyle(node)
        const isNavigation = node.tagName === 'HEADER' || node.tagName === 'NAV' || node.getAttribute('role') === 'banner'
        if (css.position === 'fixed' || css.position === 'sticky' || isNavigation) bottom = Math.max(bottom, rect.bottom)
      }
    }
  }
  return bottom
}

// A fixed copy keeps the action bar available even if a host layout has an
// overflow/transform ancestor that prevents CSS sticky from following the main scroll.
function EditorTopBar({ goalMode = false, goalSaveLabel = 'Save template', barRef, hidden = false, form, saving, titleReady, autosaveDirty, lastSavedAt, autosaveNextAt, autosaveFailed, onBack, onVersions, onPreview, onSave, onStartDraft, onPublish, onTitleChange, readOnly }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = autosaveNextAt ? Math.max(0, Math.ceil((autosaveNextAt - now) / 1000)) : 120
  const timerText = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  const savedDate = lastSavedAt ? new Date(lastSavedAt) : null
  const savedTime = savedDate && !Number.isNaN(savedDate.getTime()) ? savedDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
  const lastSavedText = savedTime ? `Last saved ${savedTime}` : 'Not saved yet'
  const state = String(form._server?.status || form.status || '').toLowerCase()
  const readOnlyPublished = state === 'published' && form._draftFromPublished !== true
  const locked = ['locked', 'signed'].includes(state)
  const autosaveText = !titleReady ? 'Add title to enable autosave' : saving ? `Saving… · ${lastSavedText}` : autosaveFailed ? `Save failed · retry in ${timerText}` : readOnlyPublished || locked ? 'Read-only · start a draft to edit' : autosaveDirty ? `Unsaved · autosave in ${timerText} · ${lastSavedText}` : `${savedTime ? `Saved ${savedTime}` : 'Draft loaded'} · next check ${timerText}`
  const autosaveTitle = `${autosaveDirty ? 'Unsaved changes' : savedTime ? `Last saved at ${savedTime}` : 'No save time available'} · ${readOnlyPublished || locked ? 'Autosave is unavailable while this form is read-only.' : `Next autosave check in ${timerText}.`}`
  const autosaveTone = autosaveFailed ? 'red' : saving ? 'blue' : readOnlyPublished || locked ? 'gray' : autosaveDirty || !titleReady ? 'amber' : 'green'
  const dotColor = autosaveTone === 'red' ? '#dc2626' : autosaveTone === 'amber' ? '#d97706' : autosaveTone === 'blue' ? '#2563eb' : autosaveTone === 'gray' ? '#6b7280' : 'var(--fb-green)'
  if (goalMode) return <div className='fb-editor-header__top' ref={barRef} aria-hidden={hidden || undefined} style={hidden ? { visibility:'hidden' } : undefined}><button type='button' className='fb-back-button' onClick={onBack}><Icon name='ArrowLeft' size={16}/> Goal templates</button><div className='fb-form-title-wrap'><Icon name='FileText' size={15}/><input className='fb-input fb-form-title-input' aria-label='Goal form title' value={form.name} onChange={event => onTitleChange(event.target.value)} placeholder='Enter a goal form title'/></div><div className='fb-editor-actions'><button type='button' className='fb-button fb-button--outline' onClick={onPreview} disabled={saving}>Preview</button><button type='button' className='fb-button fb-button--primary' onClick={onSave} disabled={saving || !titleReady}>{saving ? 'Saving…' : goalSaveLabel}</button></div></div>
  return <div className='fb-editor-header__top' ref={barRef} aria-hidden={hidden || undefined} style={hidden ? { visibility: 'hidden' } : undefined}><button type='button' className='fb-back-button' onClick={onBack}><Icon name='ArrowLeft' size={16} /> Form library</button><div className='fb-form-title-wrap'><Icon name='FileText' size={15} /><input className='fb-input fb-form-title-input' type='text' value={form.name} onChange={event => onTitleChange(event.target.value)} placeholder='Enter a form title' readOnly={readOnly} /></div><span className='fb-save-state' title={autosaveTitle} aria-live='polite'><span className='fb-save-dot' style={{ backgroundColor: dotColor }} /> {autosaveText}</span><div className='fb-editor-actions'><button type='button' className='fb-button fb-button--quiet' onClick={onVersions} disabled={saving}><Icon name='GitCommit' size={15} /> Version {form.version}<Icon name='ChevronDown' size={13} /></button><button type='button' className='fb-button fb-button--outline fb-action-preview' onClick={onPreview} disabled={saving}><Icon name='Eye' size={15} /> Preview</button><button type='button' className='fb-button fb-button--outline' onClick={onSave} disabled={saving || !titleReady}><Icon name='Save' size={15} /> Save draft</button><button type='button' className='fb-button fb-button--primary' onClick={onPublish} disabled={saving}><Icon name='Send' size={15} /> {saving ? 'Saving…' : 'Publish'}</button></div></div>
}

function PanelResizeGrip({ label, value, onPointerDown, onResizeKey }) {
  return <div className='fb-panel-resize-grip' role='separator' aria-orientation='horizontal' aria-label={`Resize ${label} height`} aria-valuemin={PANEL_HEIGHT_MIN} aria-valuemax={PANEL_HEIGHT_MAX} aria-valuenow={Math.round(value)} tabIndex={0} title={`Drag to resize ${label}; use arrow keys for 40-pixel steps`} onPointerDown={onPointerDown} onKeyDown={event => onResizeKey(event)} style={{ height: 14, minHeight: 14, flex: '0 0 14px', display: 'grid', placeItems: 'center', cursor: 'ns-resize', touchAction: 'none', userSelect: 'none', background: 'transparent' }}><span aria-hidden='true' style={{ width: 42, height: 3, borderRadius: 99, background: '#cbd5e1' }} /></div>
}

function EditorView({ goalMode = false, goalSaveLabel = 'Save template', form, onBack, onSave, onPublish, onStartDraft, onUpdateForm, toast, onNotify, saving = false, autosaveDirty = false, lastSavedAt = null, autosaveNextAt = null, autosaveFailed = false }) {
  const [activeSurface, setActiveSurface] = useState('build')
  const [selectedFieldId, setSelectedFieldId] = useState(form.fields[0]?.id || null)
  const [paletteHeight, setPaletteHeight] = useState(() => readPanelHeight('formBuilder.paletteHeight', 720))
  const [settingsHeight, setSettingsHeight] = useState(() => readPanelHeight('formBuilder.settingsHeight', 720))
  const [wideLayout, setWideLayout] = useState(() => typeof window === 'undefined' || window.innerWidth > 720)
  const [paletteSearch, setPaletteSearch] = useState('')
  const [addTargetId, setAddTargetId] = useState('')
  const [metadataOpen, setMetadataOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)

  useEffect(() => {
    if (!previewOpen || typeof document === 'undefined') return undefined
    const hostPage = document.querySelector('.fb-page:not(.fb-preview-portal)')
    const sidebar = findVisibleHostSidebar(hostPage)
    if (!sidebar) return undefined
    const originalPosition = { value: sidebar.style.getPropertyValue('position'), priority: sidebar.style.getPropertyPriority('position') }
    const originalZIndex = { value: sidebar.style.getPropertyValue('z-index'), priority: sidebar.style.getPropertyPriority('z-index') }
    if (window.getComputedStyle(sidebar).position === 'static') sidebar.style.setProperty('position', 'relative', 'important')
    // Let the app navigation stay interactive and expand over the preview while it is open.
    sidebar.style.setProperty('z-index', '2147483000', 'important')
    return () => {
      if (originalPosition.value) sidebar.style.setProperty('position', originalPosition.value, originalPosition.priority)
      else sidebar.style.removeProperty('position')
      if (originalZIndex.value) sidebar.style.setProperty('z-index', originalZIndex.value, originalZIndex.priority)
      else sidebar.style.removeProperty('z-index')
    }
  }, [previewOpen])
  const [dragOverIndex, setDragOverIndex] = useState(null)
  const [history, setHistory] = useState([])
  const [future, setFuture] = useState([])
  const [canvasDensity, setCanvasDensity] = useState('desktop')
  const [versionMenuId, setVersionMenuId] = useState(null)
  const [ruleMenuId, setRuleMenuId] = useState(null)
  const [formMenuId, setFormMenuId] = useState(null)
  const [fieldMenuId, setFieldMenuId] = useState(null)
  const [paletteHelpOpen, setPaletteHelpOpen] = useState(false)
  const [compareState, setCompareState] = useState(null)
  const [compareLoading, setCompareLoading] = useState(false)
  const [validationErrors, setValidationErrors] = useState([])
  const [validationErrorsOpen, setValidationErrorsOpen] = useState(false)
  const canvasRef = useRef(null)
  const editorToolbarRef = useRef(null)
  const toolbarAnchorRef = useRef(null)
  const [floatingToolbar, setFloatingToolbar] = useState(null)
  const pendingScrollFieldId = useRef(null)
  const widthDragSession = useRef(null)

  useEffect(() => {
    const updateLayout = () => setWideLayout(window.innerWidth > 720)
    window.addEventListener('resize', updateLayout)
    return () => window.removeEventListener('resize', updateLayout)
  }, [])

  const setPanelHeight = (kind, next) => {
    const value = Math.max(PANEL_HEIGHT_MIN, Math.min(PANEL_HEIGHT_MAX, Math.round(next)))
    if (kind === 'palette') setPaletteHeight(value)
    else setSettingsHeight(value)
    return value
  }
  const persistPanelHeight = (kind, value) => {
    try { window.localStorage.setItem(kind === 'palette' ? 'formBuilder.paletteHeight' : 'formBuilder.settingsHeight', String(value)) } catch { /* Storage may be disabled. */ }
  }
  const startPanelResize = (kind, event) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startY = event.clientY
    const startHeight = kind === 'palette' ? paletteHeight : settingsHeight
    let currentHeight = startHeight
    const move = moveEvent => {
      const max = Math.min(PANEL_HEIGHT_MAX, Math.max(PANEL_HEIGHT_MIN, window.innerHeight - 100))
      currentHeight = Math.max(PANEL_HEIGHT_MIN, Math.min(max, startHeight + moveEvent.clientY - startY))
      setPanelHeight(kind, currentHeight)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      persistPanelHeight(kind, currentHeight)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop, { once: true })
    window.addEventListener('pointercancel', stop, { once: true })
  }
  const resizePanelByKey = (kind, event) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const current = kind === 'palette' ? paletteHeight : settingsHeight
    const next = event.key === 'Home' ? PANEL_HEIGHT_MIN : event.key === 'End' ? PANEL_HEIGHT_MAX : current + (event.key === 'ArrowDown' ? 40 : -40)
    persistPanelHeight(kind, setPanelHeight(kind, next))
  }

  // Measure the sticky bar so the palette and settings can stay below it,
  // including when its buttons wrap or the host changes the available width.
  useLayoutEffect(() => {
    const bar = editorToolbarRef.current
    const shell = bar?.parentElement
    if (!bar || !shell) return undefined
    const measure = () => shell.style.setProperty('--fb-editor-toolbar-height', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(bar)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); shell.style.removeProperty('--fb-editor-toolbar-height') }
  }, [])

  // Listen in capture phase so both the page scroll and nested app scroll
  // containers are covered. Render outside clipping/transform ancestors.
  useLayoutEffect(() => {
    const bar = editorToolbarRef.current
    const anchor = toolbarAnchorRef.current
    const shell = bar?.parentElement
    const page = shell?.parentElement
    if (!bar || !anchor || !shell || !page) return undefined
    let frame = 0
    const update = () => {
      frame = 0
      const shellRect = shell.getBoundingClientRect()
      const anchorRect = anchor.getBoundingClientRect()
      let clipTop = 0
      let clipBottom = window.innerHeight
      let clipLeft = 0
      let clipRight = window.innerWidth
      for (let node = shell.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        const css = window.getComputedStyle(node)
        const rect = node.getBoundingClientRect()
        if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) { clipTop = Math.max(clipTop, rect.top + node.clientTop); clipBottom = Math.min(clipBottom, rect.top + node.clientTop + node.clientHeight) }
        if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) { clipLeft = Math.max(clipLeft, rect.left + node.clientLeft); clipRight = Math.min(clipRight, rect.left + node.clientLeft + node.clientWidth) }
      }
      // The host may use its own sticky header outside this scroll container.
      // Reserve only the portion not already accounted for by the clip top.
      const hostBottom = visibleHostHeaderBottom(page, shellRect)
      const hostOffset = Math.max(0, Math.ceil(hostBottom - Math.max(0, clipTop)))
      const hostOffsetValue = `${hostOffset}px`
      if (shell.style.getPropertyValue('--fb-detected-header-offset') !== hostOffsetValue) shell.style.setProperty('--fb-detected-header-offset', hostOffsetValue)
      const configured = parseFloat(window.getComputedStyle(shell).getPropertyValue('--fb-editor-sticky-top')) || 0
      const offset = Math.max(configured, hostOffset)
      const top = Math.max(0, clipTop) + offset
      const left = Math.max(clipLeft, shellRect.left)
      const right = Math.min(clipRight, shellRect.right)
      const modalOpen = Boolean(page.querySelector('.fb-modal-backdrop'))
      const visible = !modalOpen && anchorRect.top < top - 0.5 && shellRect.bottom > top + bar.getBoundingClientRect().height && top < clipBottom && right > left
      const pageCss = window.getComputedStyle(page)
      const theme = {}
      ;['--fb-bg', '--fb-surface', '--fb-surface-soft', '--fb-text', '--fb-text-soft', '--fb-text-muted', '--fb-primary', '--fb-primary-dark', '--fb-primary-soft', '--fb-green', '--fb-border', '--fb-border-strong', '--fb-radius-sm'].forEach(name => { theme[name] = pageCss.getPropertyValue(name) })
      const next = visible ? { top, left, width: right - left, fontFamily: pageCss.fontFamily, ...theme } : null
      setFloatingToolbar(current => {
        if (!current && !next) return current
        if (!current || !next) return next
        return Object.keys(next).every(key => current[key] === next[key]) ? current : next
      })
    }
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update) }
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    resizeObserver?.observe(bar)
    resizeObserver?.observe(shell)
    const mutationObserver = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null
    mutationObserver?.observe(page, { childList: true, subtree: true })
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    update()
    return () => { if (frame) window.cancelAnimationFrame(frame); resizeObserver?.disconnect(); mutationObserver?.disconnect(); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); shell.style.removeProperty('--fb-detected-header-offset') }
  }, [])

  // Only jump for programmatic selection (add, drop, or field-jump control),
  // not while the user is editing a field or clicking around the canvas.
  useEffect(() => {
    const id = pendingScrollFieldId.current
    if (!id || activeSurface !== 'build' || !canvasRef.current) return
    const card = Array.from(canvasRef.current.querySelectorAll('[data-field-id]')).find(node => node.dataset.fieldId === id)
    if (card) {
      pendingScrollFieldId.current = null
      card.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' })
    }
  }, [form.fields, selectedFieldId, activeSurface])

  const selectedField = findFieldById(form.fields, selectedFieldId)
  const allAnswerFields = flattenFields(form.fields)
  const selectedParent = selectedField ? findParentField(form.fields, selectedField.id) : null
  const sections = flattenTree(form.fields).filter(field => field.type === 'section')
  const activeAddTarget = sections.some(section => section.id === addTargetId) ? addTargetId : ''
  const goalExcludedTypes = ['newClaim','statusPrinted','statusFiled','statusReady','statusInactive','statusAuditReady','statusLocked']
  const availableFields = useMemo(() => goalMode ? FIELD_LIBRARY.filter(item => !goalExcludedTypes.includes(item.type)) : FIELD_LIBRARY, [goalMode])
  const visibleFields = useMemo(() => availableFields.filter(item => `${item.label} ${item.description} ${item.group}`.toLowerCase().includes(paletteSearch.toLowerCase())), [paletteSearch, availableFields])
  const titleReady = isUsableFormTitle(form.name)
  const isPublished = form.status === 'Published'
  const statusFlags = Array.isArray(form.metadata?.statusFlags) ? form.metadata.statusFlags : []
  // A signed or locked form cannot be edited — create a new draft to make changes.
  const isLocked = statusFlags.includes('Locked') || statusFlags.includes('Signed')

  const applyFormUpdate = updater => {
    if (isLocked) {
      onNotify('This form is read-only. Create a new draft to edit it.')
      return
    }
    onUpdateForm(updater)
  }

  const updateField = (id, patch) => applyFormUpdate(current => ({ ...current, fields: updateFieldTree(current.fields, id, patch) }))
  const setRepeatable = (id, enabled) => updateField(id, { repeatable: Boolean(enabled) })
  const sectionCandidates = sectionId => {
    const section = findFieldById(form.fields, sectionId)
    const excluded = fieldSubtreeIds(section)
    return flattenTree(form.fields).filter(item => {
      if (excluded.has(item.id)) return false
      const parent = findParentField(form.fields, item.id)
      return !parent || parent.type === 'section'
    }).map(item => ({ id: item.id, name: `${item.type === 'section' ? 'Section' : item.type === 'multiColumnRow' ? 'Row' : 'Field'}: ${item.label || FIELD_TYPE_LABELS[item.type] || item.type}` }))
  }

  const configureLogicForField = fieldId => {
    if (isLocked) { onNotify('This form is read-only because it is signed or locked.'); return }
    const existingRule = (form.logicRules || []).find(rule => rule.targetFieldId === fieldId && rule.enabled)
    if (!existingRule) {
      applyFormUpdate(current => ({ ...current, logicRules: [...(current.logicRules || []), { id: configId('rule'), sourceFieldId: '', operator: 'is', value: '', action: 'show', targetFieldId: fieldId, enabled: true }] }))
      onNotify('Show rule started. Choose the checkbox question, its option, and test in Preview.')
    } else {
      onNotify('Opening this field’s existing logic rule.')
    }
    setActiveSurface('logic')
  }

  const changeRowColumnCount = (rowId, count) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const row = findFieldById(form.fields, rowId)
    if (!row || row.type !== 'multiColumnRow' || ![1, 2, 3].includes(count)) return
    const children = row.children || []
    if (children.length === count && row.columnCount === count) return
    if (count < children.length && !window.confirm(`Reducing columns will remove ${children.length - count} field(s) from the end of this row. Continue?`)) return
    const nextChildren = children.slice(0, count)
    while (nextChildren.length < count) nextChildren.push(createField('shortText'))
    recordHistory()
    applyFormUpdate(current => ({ ...current, fields: updateFieldTree(current.fields, rowId, { columnCount: count, columnWidths: widthsForNewCount(row, count), children: nextChildren }) }))
    if (children.some(child => child.id === selectedFieldId) && !nextChildren.some(child => child.id === selectedFieldId)) setSelectedFieldId(nextChildren[0]?.id || null)
  }

  const startWidthDrag = rowId => { widthDragSession.current = { rowId, recorded: false } }
  const endWidthDrag = () => { widthDragSession.current = null }
  const changeColumnWidth = (rowId, columnIndex, value) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const row = findFieldById(form.fields, rowId)
    if (!row || row.type !== 'multiColumnRow' || !Number.isFinite(value)) return
    const widths = setOneColumnWidth(row, columnIndex, value)
    if (widths.every((width, index) => width === readColumnWidths(row)[index])) return
    const session = widthDragSession.current
    if (!session || session.rowId !== rowId || !session.recorded) {
      recordHistory()
      if (session && session.rowId === rowId) session.recorded = true
    }
    applyFormUpdate(current => ({ ...current, fields: updateFieldTree(current.fields, rowId, { columnWidths: widths }) }))
  }

  const changeFieldType = (id, type) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const field = findFieldById(form.fields, id)
    if (!field || field.type === type || !FIELD_LIBRARY.some(item => item.type === type && !['multiColumnRow', 'section', 'newClaim', 'statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked', 'vitalBloodPressure', 'medicineSection', 'diagnosisSection', 'formulaBmi', 'formulaMap', 'formulaPulsePressure', 'formulaBsa', 'formulaTempFToC', 'formulaTempCToF', 'formulaKgToLb', 'formulaLbToKg'].includes(item.type))) return
    const defaults = createField(type)
    const replacement = { ...field }
    const oldKey = String(field.key || '')
    const nextKey = regeneratedFieldKey(field, type, defaults.label)
    if (nextKey !== oldKey) {
      replacement.key = nextKey
      if (replacement.mapping === `QuestionnaireResponse.item[${oldKey}]`) replacement.mapping = `QuestionnaireResponse.item[${nextKey}]`
      if (replacement.mappingCode === oldKey) replacement.mappingCode = nextKey
    }
    // Remove type-specific settings so a previous field's options or validation
    // cannot accidentally be submitted for the new type.
    ;['options', 'placeholder', 'validation', 'minLength', 'maxLength', 'bodyAreas', 'columns', 'rows', 'view', 'multiple', 'repeatLabel', 'minItems', 'maxItems', 'calculation', 'calculationPreset', 'calcSources', 'resultUnit', 'decimalPlaces', 'unit', 'referenceLow', 'referenceHigh', 'step', 'value', 'config', 'tableColumnTypes', 'signatureMethod', 'choiceLayout'].forEach(key => { delete replacement[key] })
    ;['options', 'placeholder', 'validation', 'minLength', 'maxLength', 'bodyAreas', 'columns', 'rows', 'view', 'multiple', 'repeatLabel', 'minItems', 'maxItems', 'calculation', 'calculationPreset', 'calcSources', 'resultUnit', 'decimalPlaces', 'unit', 'referenceLow', 'referenceHigh', 'step', 'value', 'tableColumnTypes', 'signatureMethod', 'choiceLayout'].forEach(key => { if (defaults[key] !== undefined) replacement[key] = defaults[key] })
    replacement.type = type
    recordHistory()
    applyFormUpdate(current => {
      let fields = replaceFieldTree(current.fields, id, replacement)
      if (nextKey !== oldKey) fields = updateFormulaFieldKeys(fields, oldKey, nextKey)
      return { ...current, fields }
    })
  }

  const setSectionAccordion = (id, enabled) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const section = findFieldById(form.fields, id)
    if (!section || section.type !== 'section' || Boolean(section.accordion) === enabled) return
    recordHistory()
    applyFormUpdate(current => ({ ...current, fields: updateFieldTree(current.fields, id, { accordion: enabled }) }))
  }

  const addField = type => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    recordHistory()
    const field = createField(type)
    // Any section can contain fields, rows, or another section.
    const target = activeAddTarget
    applyFormUpdate(current => ({ ...current, fields: target
      ? updateFieldTree(current.fields, target, { children: [...(findFieldById(current.fields, target)?.children || []), field] })
      : [...current.fields, field] }))
    if (field.type === 'section') setAddTargetId(field.id)
    pendingScrollFieldId.current = type === 'multiColumnRow' ? field.children?.[0]?.id || field.id : field.id
    setSelectedFieldId(pendingScrollFieldId.current)
    onNotify(`${FIELD_TYPE_LABELS[type] || 'Field'} added ${target ? 'to the selected section' : 'to the form'}`)
  }

  const addAllFields = () => {
    recordHistory()
    let next = form
    let added = 0
    availableFields.forEach(item => {
      const field = createField(item.type)
      next = { ...next, fields: [...next.fields, field] }
      added++
    })
    applyFormUpdate(() => next)
    setSelectedFieldId(null)
    onNotify(`${added} fields added to the form`)
  }

  // Move whole fields or multi-column rows between the form and sections.
  const moveItemToSection = (sectionId, itemId) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const destination = findFieldById(form.fields, sectionId)
    const parent = findParentField(form.fields, itemId)
    const item = findFieldById(form.fields, itemId)
    if (!destination || destination.type !== 'section' || !item || item.id === sectionId) return
    // Only move complete siblings/containers; never move a section into itself
    // or one of its descendants, and don't detach a single column from its row.
    if (parent && !['section'].includes(parent.type)) return
    if (fieldSubtreeIds(item).has(sectionId)) return
    recordHistory()
    applyFormUpdate(current => {
      const without = removeFieldTree(current.fields, itemId)
      const target = findFieldById(without, sectionId)
      if (!target || target.type !== 'section') return current
      return { ...current, fields: updateFieldTree(without, sectionId, { children: [...(target.children || []), item] }) }
    })
    setAddTargetId(sectionId)
    const selected = item.type === 'multiColumnRow' ? item.children?.[0]?.id || item.id : item.id
    pendingScrollFieldId.current = selected
    setSelectedFieldId(selected)
    onNotify('Item moved into section')
  }

  const moveItemOutOfSection = (sectionId, itemId) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const section = findFieldById(form.fields, sectionId)
    const item = section?.children?.find(child => child.id === itemId)
    if (!section || section.type !== 'section' || !item) return
    const parentSection = findParentField(form.fields, sectionId)
    recordHistory()
    applyFormUpdate(current => {
      const without = removeFieldTree(current.fields, itemId)
      if (parentSection?.type === 'section') {
        const parent = findFieldById(without, parentSection.id)
        const at = (parent?.children || []).findIndex(child => child.id === sectionId)
        const children = [...(parent?.children || [])]
        children.splice(at < 0 ? children.length : at + 1, 0, item)
        return { ...current, fields: updateFieldTree(without, parentSection.id, { children }) }
      }
      const at = without.findIndex(root => root.id === sectionId)
      const fields = [...without]
      fields.splice(at < 0 ? fields.length : at + 1, 0, item)
      return { ...current, fields }
    })
    const selected = item.type === 'multiColumnRow' ? item.children?.[0]?.id || item.id : item.id
    pendingScrollFieldId.current = selected
    setSelectedFieldId(selected)
    onNotify('Item moved out of section')
  }

  const dropIntoSection = (sectionId, event) => {
    event.preventDefault()
    event.stopPropagation()
    setDragOverIndex(null)
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const sourceId = event.dataTransfer.getData('field/id')
    const type = event.dataTransfer.getData('field/type')
    if (sourceId) { moveItemToSection(sectionId, sourceId); return }
    if (!type || !FIELD_LIBRARY.some(item => item.type === type)) return
    const destination = findFieldById(form.fields, sectionId)
    if (!destination || destination.type !== 'section') return
    const field = createField(type)
    recordHistory()
    applyFormUpdate(current => ({ ...current, fields: updateFieldTree(current.fields, sectionId, {
      children: [...(findFieldById(current.fields, sectionId)?.children || []), field],
    }) }))
    setAddTargetId(sectionId)
    const selected = type === 'multiColumnRow' ? field.children?.[0]?.id || field.id : field.id
    pendingScrollFieldId.current = selected
    setSelectedFieldId(selected)
    onNotify(`${FIELD_TYPE_LABELS[type] || 'Field'} added to section`)
  }

  const removeField = id => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    recordHistory()
    const nextFields = removeFieldTree(form.fields, id)
    applyFormUpdate(current => ({ ...current, fields: nextFields }))
    setSelectedFieldId(flattenFields(nextFields)[0]?.id || nextFields[0]?.id || null)
    onNotify('Field removed from the form')
  }

  const bulkDeleteFields = ids => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const selectableItems = collectBulkFields(form.fields)
    const selectable = new Set(selectableItems.map(item => item.field.id))
    const selectedIds = new Set([...new Set(ids)].filter(id => selectable.has(id)))
    // If a container and its descendants are both selected, deleting the
    // container already removes those descendants, so count it only once.
    const selectedAncestors = new Map(selectableItems.map(item => [item.field.id, item.ancestorIds || []]))
    const actual = [...selectedIds].filter(id => !(selectedAncestors.get(id) || []).some(ancestorId => selectedIds.has(ancestorId)))
    if (!actual.length) return
    recordHistory()
    const nextFields = actual.reduce((fields, id) => removeFieldTree(fields, id), form.fields)
    applyFormUpdate(current => ({ ...current, fields: nextFields }))
    if (!findFieldById(nextFields, selectedFieldId)) setSelectedFieldId(flattenFields(nextFields)[0]?.id || nextFields[0]?.id || null)
    setBulkDeleteOpen(false)
    onNotify(`${actual.length} selected item${actual.length === 1 ? '' : 's'} removed with any contents. Save the draft to persist this change.`)
  }

  const duplicateField = id => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const source = findFieldById(form.fields, id)
    if (!source) return
    recordHistory()
    const nextFields = duplicateFieldTree(form.fields, id)
    const oldIds = new Set(flattenTree(form.fields).map(field => field.id))
    const copy = flattenTree(nextFields).find(field => !oldIds.has(field.id))
    if (!copy) {
      if (source.type === 'multiColumnRow') {
        onNotify('Multi-column row duplicated')
        applyFormUpdate(current => ({ ...current, fields: nextFields }))
        setSelectedFieldId(id)
      } else {
        onNotify('Row structure duplicated')
      }
      return
    }
    applyFormUpdate(current => ({ ...current, fields: nextFields }))
    setSelectedFieldId(copy?.id || id)
    onNotify('Field duplicated')
  }

  const reorderField = (sourceId, targetIndex) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    if (!sourceId) return
    const sourceIndex = form.fields.findIndex(field => field.id === sourceId)
    if (sourceIndex < 0 || sourceIndex === targetIndex || sourceIndex + 1 === targetIndex) return
    recordHistory()
    applyFormUpdate(current => {
      const next = [...current.fields]
      const [moved] = next.splice(sourceIndex, 1)
      const insertAt = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
      next.splice(insertAt, 0, moved)
      return { ...current, fields: next }
    })
  }

  const moveFieldToPosition = (fieldId, targetIndex) => {
    if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
    const parent = findParentField(form.fields, fieldId)
    const siblings = parent?.children || form.fields
    const sourceIndex = siblings.findIndex(field => field.id === fieldId)
    if (sourceIndex < 0 || sourceIndex === targetIndex || (parent && parent.type !== 'section')) return
    recordHistory()
    applyFormUpdate(current => ({ ...current, fields: moveFieldInTree(current.fields, fieldId, targetIndex) }))
  }

  const autoOrganize = () => {
    const nextFields = autoOrganizeFields(form.fields)
    const moved = nextFields.some((field, index) => field.id !== form.fields[index]?.id)
    if (!moved) {
      onNotify('Fields are already in an optimized order')
      return
    }
    recordHistory()
    applyFormUpdate(current => ({ ...current, fields: nextFields }))
    onNotify('Fields organized into a logical sequence')
  }

  const recordHistory = () => {
    setHistory(current => [...current, cloneFields(form.fields)].slice(-40))
    setFuture([])
  }

  const undo = () => {
    if (!history.length) return
    const previous = history[history.length - 1]
    setHistory(current => current.slice(0, -1))
    setFuture(current => [cloneFields(form.fields), ...current].slice(0, 40))
    applyFormUpdate(current => ({ ...current, fields: previous }))
    onNotify('Undo')
  }

  const redo = () => {
    if (!future.length) return
    const next = future[0]
    setFuture(current => current.slice(1))
    setHistory(current => [...current, cloneFields(form.fields)].slice(-40))
    applyFormUpdate(current => ({ ...current, fields: next }))
    onNotify('Redo')
  }

  const handleDrop = (event, targetIndex) => {
    event.preventDefault()
    event.stopPropagation()
    setDragOverIndex(null)
    const sourceId = event.dataTransfer.getData('field/id')
    const type = event.dataTransfer.getData('field/type')
    if (sourceId) reorderField(sourceId, targetIndex)
    else if (type) {
      if (isLocked) { onNotify('This form is read-only. Create a new draft to edit it.'); return }
      recordHistory()
      const field = createField(type)
      applyFormUpdate(current => ({ ...current, fields: [...current.fields.slice(0, targetIndex), field, ...current.fields.slice(targetIndex)] }))
      if (field.type === 'section') setAddTargetId(field.id)
      pendingScrollFieldId.current = type === 'multiColumnRow' ? field.children?.[0]?.id || field.id : field.id
      setSelectedFieldId(pendingScrollFieldId.current)
      onNotify(`${FIELD_TYPE_LABELS[type] || 'Field'} added to the form`)
    }
  }

  const updateMetadata = patch => applyFormUpdate(current => ({
    ...current,
    name: patch.title === undefined ? current.name : patch.title,
    description: patch.description === undefined ? current.description : patch.description,
    metadata: { ...current.metadata, ...patch },
  }))

  const save = () => {
    if (!titleReady) {
      onNotify('Enter a form title before saving this form.')
      return
    }
    if (goalMode) {
      const errors = validateForm(form)
      if (!form.fields.length) errors.unshift('Add at least one field to the goal template.')
      if (errors.length) { setValidationErrors(errors); setValidationErrorsOpen(true); return }
    }
    onSave(form)
  }

  const saveSurfaceForm = nextForm => {
    if (!titleReady) {
      onNotify('Enter a form title before saving this form.')
      return Promise.resolve(null)
    }
    if (isLocked) {
      onNotify('This form is read-only. Create a new draft to save changes.')
      return Promise.resolve(null)
    }
    onUpdateForm(nextForm)
    return onSave(nextForm)
  }

  const startDraft = () => onStartDraft(form)

  const publish = () => {
    const errors = validateForm(form)
    if (errors.length) {
      setValidationErrors(errors)
      setValidationErrorsOpen(true)
      return
    }
    onPublish(form)
  }

  const openSurface = tabId => {
    if (tabId !== 'build' && tabId !== 'logic' && !titleReady) {
      onNotify('Enter a form title to unlock Mapping, Distribution and Submissions.')
      return
    }
    setActiveSurface(tabId)
  }

  const compareVersion = async version => {
    setVersionsOpen(false)
    setCompareLoading(true)
    try {
      const versionId = version?.versionId || version?.publicId || null
      const loaded = versionId && (form._server?.formId || form.formId)
        ? await formBuilderApi.getForm({ formId: form._server?.formId || form.formId, versionId })
        : null
      setCompareState({ version, form: loaded })
    } catch {
      setCompareState({ version, form: null, error: true })
      onNotify('That version could not be loaded for comparison.')
    } finally {
      setCompareLoading(false)
    }
  }

  return (
    <div className='fb-page fb-page--editor'>
      <div className='fb-editor-shell'>
         <span className='fb-toolbar-anchor' aria-hidden='true' ref={toolbarAnchorRef} />
         <EditorTopBar goalMode={goalMode} goalSaveLabel={goalSaveLabel} barRef={editorToolbarRef} hidden={Boolean(floatingToolbar)} form={form} saving={saving} titleReady={titleReady} autosaveDirty={autosaveDirty} lastSavedAt={lastSavedAt} autosaveNextAt={autosaveNextAt} autosaveFailed={autosaveFailed} onBack={onBack} onVersions={() => setVersionsOpen(true)} onPreview={() => setPreviewOpen(true)} onSave={save} onStartDraft={startDraft} onPublish={publish} onTitleChange={value => applyFormUpdate(current => ({ ...current, name: value, metadata: { ...current.metadata, title: value } }))} readOnly={isLocked} />
         <header className='fb-editor-header'>
            <div className='fb-editor-title-row'><div className='fb-title-top-row'><label className='fb-title-label'>Form Title</label><div className='fb-title-input-wrap'><Icon name='FileText' size={19} /><input className='fb-input fb-editor-title-input' readOnly={isLocked} required aria-invalid={!titleReady} aria-label='Form title' value={form.name} onChange={event => applyFormUpdate(current => ({ ...current, name: event.target.value, metadata: { ...current.metadata, title: event.target.value } }))} placeholder='Enter a form title' /><span className='fb-edit-hint'>Required</span></div></div><div className='fb-title-details-row'><div className='fb-title-logo-wrap'><FormTitleLogo logo={form.metadata?.logoDataUrl} onUpdate={updateMetadata} onNotify={onNotify} disabled={isLocked} /></div><label className='fb-editor-description'><span>Form description <small>Optional</small></span><AutoGrowTextarea className='fb-editor-description__input' rows={2} value={form.description || ''} readOnly={isLocked} onChange={event => updateMetadata({ description: event.target.value })} placeholder='Add a short description so your team knows what this form collects.' /></label></div><div className='fb-editor-meta'><StatusBadge status={form.status} />{!goalMode && <><span className='fb-fhir-chip'><Icon name='Shield' size={13} /> FHIR R4 Questionnaire</span><button type='button' className='fb-button fb-button--quiet' disabled={isLocked} onClick={() => setMetadataOpen(true)}><Icon name='Settings' size={15} /> Form settings</button><button type='button' className='fb-button fb-button--quiet' onClick={() => setAppearanceOpen(true)}><Icon name='Type' size={15} /> Theme &amp; Fonts</button></>}</div></div>
           {!titleReady && !goalMode && <div className='fb-title-required' role='alert'><Icon name='AlertCircle' size={15} /><span>Add a form title to unlock Mapping, Distribution and Submissions. Logic can be configured while building.</span></div>}
           
        </header>

        <nav className='fb-surface-tabs' role='tablist' aria-label='Form builder surfaces'>
           {SURFACE_TABS.filter(tab => !goalMode || ['build','logic'].includes(tab.id)).map(tab => { const titleLocked = tab.id !== 'build' && tab.id !== 'logic' && !titleReady; return <button type='button' role='tab' aria-selected={activeSurface === tab.id} aria-disabled={titleLocked} key={tab.id} className={`fb-surface-tab ${activeSurface === tab.id ? 'is-active' : ''} ${titleLocked ? 'is-locked' : ''}`} onClick={() => openSurface(tab.id)} title={titleLocked ? 'Enter a form title first' : undefined}><Icon name={titleLocked ? 'Lock' : tab.icon} size={16} /><span>{tab.label}</span>{(tab.id === 'logic' ? (form.logicRules || []).length : tab.count) ? <em>{tab.id === 'logic' ? (form.logicRules || []).length : tab.count}</em> : null}</button> })}
        </nav>

        {activeSurface === 'build' && <div className='fb-builder-layout'>
          <aside className='fb-palette' style={wideLayout ? { height: `${paletteHeight}px`, maxHeight: 'calc(100vh - var(--fb-sidebar-sticky-top, 16px) - 16px)' } : undefined}>
            <div className='fb-panel-heading'>
  <div>
    <h2>Field palette</h2>
    <p>Drag or click to add</p>
  </div>
  <button type='button' className='fb-icon-button fb-icon-button--small' aria-label='Field palette help' aria-expanded={paletteHelpOpen} onClick={() => setPaletteHelpOpen(current => !current)}>
    <Icon name='HelpCircle' size={16} />
  </button>
  {paletteHelpOpen && (
    <div className='fb-popover fb-popover--right' role='dialog' aria-label='Field palette help' onMouseDown={event => event.stopPropagation()}>
      <h3>How to build this form</h3>
      <ul>
        <li><strong>Drag</strong> a field from the palette onto the canvas, or click it to add it to the end.</li>
        <li><strong>Select</strong> a field to open its settings and edit label, validation {goalMode ? 'and logic' : 'and FHIR mapping'}.</li>
        <li><strong>Reorder</strong> with the up/down arrows, the order dropdown, or by dragging the handle.</li>
        <li><strong>Multi-column row</strong> holds 1, 2, or 3 fields side by side. Click to add.</li>
      </ul>
      <button type='button' className='fb-link-button' onClick={() => setPaletteHelpOpen(false)}>Close help</button>
    </div>
  )}
</div>
            <label className='fb-search fb-search--compact'><Icon name='Search' size={15} /><span className='visually-hidden'>Search field types</span><input value={paletteSearch} onChange={event => setPaletteSearch(event.target.value)} placeholder='Find a field' /></label>
            <label className='fb-form-label fb-palette-target'>Add fields to<select className='fb-input' value={activeAddTarget} onChange={event => setAddTargetId(event.target.value)}><option value=''>Form (outside sections)</option>{sections.map(section => <option key={section.id} value={section.id}>{section.label || 'Untitled section'}</option>)}</select></label>
            <div className='fb-palette-list'>
              {['Essentials', 'Vitals & measurements', 'Formulas', 'Contact & demographics', 'Scheduling', 'Layout', 'Clinical & compliance', 'Logic & automation', 'Status flags'].map(group => {
                const items = visibleFields.filter(item => item.group === group)
                if (!items.length) return null
                return <div className='fb-palette-group' key={group}><h3>{group}</h3>{items.map(item => <button type='button' draggable key={item.type} className='fb-palette-item' onClick={() => addField(item.type)} onDragStart={event => { event.dataTransfer.setData('field/type', item.type); event.dataTransfer.effectAllowed = 'copy' }}><span className={`fb-palette-item__icon fb-palette-item__icon--${item.type}`}><Icon name={item.icon} size={15} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span><Icon name='Plus' size={14} className='fb-palette-item__plus' /></button>)}</div>
              })}

            </div>
            {wideLayout && <PanelResizeGrip label='Field palette' value={paletteHeight} onPointerDown={event => startPanelResize('palette', event)} onResizeKey={event => resizePanelByKey('palette', event)} />}
            
<button type='button' className='fb-button fb-button--primary fb-button--small fb-button--add-all' onClick={addAllFields}><Icon name='Copy' size={14} /> Add all fields</button>
          </aside>

          <main ref={canvasRef} className={`fb-canvas fb-canvas--${canvasDensity}`} onDragOver={event => event.preventDefault()} onDrop={event => handleDrop(event, form.fields.length)}>
            <div className='fb-canvas-toolbar'><div><span className='fb-canvas-label'>CANVAS</span><span className='fb-canvas-count'>{allAnswerFields.length} fields · {allAnswerFields.filter(field => field.required).length} required · {form.fields.filter(field => field.type === 'multiColumnRow').length} multi-column rows</span><span className='fb-auto-hint'><Icon name='Shuffle' size={12} /> Auto reorganizes name, demographics, address and consent into a logical sequence</span></div><div className='fb-canvas-toolbar__actions'><label className='fb-field-jump'><span>Selected field</span><select value={selectedFieldId || ''} onChange={event => { pendingScrollFieldId.current = event.target.value; setSelectedFieldId(event.target.value) }} aria-label='Select a field to edit'><option value='' disabled>Select field</option>{allAnswerFields.map((field, index) => <option key={field.id} value={field.id}>{String(index + 1).padStart(2, '0')} · {field.label}</option>)}</select></label><div className='fb-canvas-toolbar__primary-actions'><button type='button' className='fb-button fb-button--outline fb-button--small' onClick={() => addField('multiColumnRow')}><Icon name='LayoutGrid' size={14} /> Multi-column row</button><button type='button' className='fb-button fb-button--primary fb-button--small' onClick={autoOrganize} title='Auto-organize fields into a logical sequence'><Icon name='Shuffle' size={14} /> Auto</button></div><div className='fb-canvas-toolbar__secondary-actions'><button type='button' className='fb-icon-button fb-icon-button--small' aria-label='Undo' onClick={undo} disabled={!history.length} title='Undo (Ctrl+Z)'><Icon name='CornerUpLeft' size={15} /></button><button type='button' className='fb-icon-button fb-icon-button--small' aria-label='Redo' onClick={redo} disabled={!future.length} title='Redo (Ctrl+Y)'><Icon name='CornerUpRight' size={15} /></button><span className='fb-divider-vertical' /><div className='fb-density-control'><span className='fb-density-control__label'>View</span><button type='button' className='fb-button fb-button--quiet fb-button--small is-active' onClick={() => setCanvasDensity(current => current === 'desktop' ? 'compact' : 'desktop')} aria-pressed={canvasDensity === 'compact'} aria-label={`Canvas view: ${canvasDensity === 'desktop' ? 'Desktop' : 'Compact'}. Switch to ${canvasDensity === 'desktop' ? 'Compact' : 'Desktop'}`} title={`Switch to ${canvasDensity === 'desktop' ? 'Compact' : 'Desktop'} view`}><Icon name={canvasDensity === 'desktop' ? 'Layout' : 'List'} size={14} /> {canvasDensity === 'desktop' ? 'Desktop' : 'Compact'}</button></div></div></div></div>
            <div className='fb-form-canvas'>
              <div className='fb-canvas-intro'><div className='fb-canvas-intro__badge'><Icon name='Heart' size={17} /></div><div><h2>{form.name || 'Enter a form title'}</h2><p>{form.description || 'A clear, welcoming introduction helps patients know what to expect.'}</p><div className='fb-canvas-intro__meta'><span><Icon name='Clock' size={13} /> 5–7 minutes</span><span><Icon name='Globe' size={13} /> {form.metadata?.language || 'en-US'}</span><span><Icon name='Lock' size={13} /> Secure response</span></div></div></div>
              <div className='fb-drop-zone' onDragOver={event => { event.preventDefault(); setDragOverIndex(0) }} onDrop={event => handleDrop(event, 0)}><Icon name='Plus' size={14} /> Drop a field here to start</div>
              {form.fields.map((field, index) => <React.Fragment key={field.id}><div className={`fb-drop-indicator ${dragOverIndex === index ? 'is-visible' : ''}`} onDragOver={event => { event.preventDefault(); setDragOverIndex(index) }} onDrop={event => handleDrop(event, index)}><span>Drop field here</span></div>{field.type === 'section' ? <SectionCard section={field} sectionIndex={index} sectionCount={form.fields.length} selectedFieldId={selectedFieldId} onSelect={setSelectedFieldId} onOrderChange={moveFieldToPosition} onDragStart={event => { event.dataTransfer.setData('field/id', field.id); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => { event.preventDefault(); setDragOverIndex(index) }} onDrop={event => handleDrop(event, index)} menuId={fieldMenuId} onToggleMenu={setFieldMenuId} onDuplicate={duplicateField} onRemove={removeField} onNotify={onNotify} onColumnCountChange={changeRowColumnCount} onWidthChange={changeColumnWidth} onWidthDragStart={startWidthDrag} onWidthDragEnd={endWidthDrag} onRepeatableChange={setRepeatable} candidates={sectionCandidates(field.id)} getCandidates={sectionCandidates} onMoveInto={moveItemToSection} onMoveOut={moveItemOutOfSection} onDropInto={dropIntoSection} onAddHere={setAddTargetId} onAccordionChange={setSectionAccordion} isPublished={isPublished} isLocked={isLocked} /> : field.type === 'multiColumnRow' ? <MultiColumnRowCard row={field} rowIndex={index} rowCount={form.fields.length} selectedFieldId={selectedFieldId} onSelect={setSelectedFieldId} onOrderChange={moveFieldToPosition} onDragStart={event => { event.dataTransfer.setData('field/id', field.id); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => { event.preventDefault(); setDragOverIndex(index) }} onDrop={event => handleDrop(event, index)} menuId={fieldMenuId} onToggleMenu={setFieldMenuId} onDuplicate={duplicateField} onRemove={removeField} onNotify={onNotify} onColumnCountChange={changeRowColumnCount} onWidthChange={changeColumnWidth} onWidthDragStart={startWidthDrag} onWidthDragEnd={endWidthDrag} onRepeatableChange={setRepeatable} isPublished={isPublished} isLocked={isLocked} /> : <FieldCard field={field} selected={selectedFieldId === field.id} index={index} fieldCount={form.fields.length} onSelect={() => setSelectedFieldId(field.id)} onOrderChange={moveFieldToPosition} onDragStart={event => { event.dataTransfer.setData('field/id', field.id); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => { event.preventDefault(); setDragOverIndex(index) }} onDrop={event => handleDrop(event, index)} menuId={fieldMenuId} onToggleMenu={setFieldMenuId} onDuplicate={duplicateField} onRemove={removeField} onNotify={onNotify} />}</React.Fragment>)}
              <div className={`fb-drop-zone fb-drop-zone--bottom ${dragOverIndex === form.fields.length ? 'is-active' : ''}`} onDragOver={event => { event.preventDefault(); setDragOverIndex(form.fields.length) }} onDrop={event => handleDrop(event, form.fields.length)}><Icon name='Plus' size={14} /> Drop a field here or click any field from the palette</div>
            </div>
          </main>

            <aside className='fb-settings' style={wideLayout ? { height: `${settingsHeight}px`, maxHeight: 'calc(100vh - var(--fb-sidebar-sticky-top, 16px) - 16px)', display: 'flex', flexDirection: 'column' } : undefined}><div style={wideLayout ? { flex: '1 1 auto', minHeight: 0 } : undefined}><FieldSettings goalMode={goalMode} key={selectedField?.id || 'empty'} parentField={selectedParent} allFields={allAnswerFields} onTypeChange={type => selectedField && changeFieldType(selectedField.id, type)} field={selectedField} fieldIndex={(selectedParent?.type === 'section' ? selectedParent.children : form.fields).findIndex(field => field.id === selectedFieldId)} fieldCount={selectedParent?.type === 'section' ? selectedParent.children.length : form.fields.length} onOrderChange={moveFieldToPosition} onUpdate={patch => selectedField && updateField(selectedField.id, patch)} onRemove={() => selectedField && removeField(selectedField.id)} onDuplicate={() => selectedField && duplicateField(selectedField.id)} onNotify={onNotify} onConfigureLogic={() => selectedField && configureLogicForField(selectedField.id)} logicRuleCount={(form.logicRules || []).filter(rule => rule.targetFieldId === selectedField?.id).length} onClose={() => setSelectedFieldId(null)} onBulkDelete={() => setBulkDeleteOpen(true)} bulkDisabled={isLocked} readOnly={isLocked} /></div>{wideLayout && <PanelResizeGrip label='Field settings' value={settingsHeight} onPointerDown={event => startPanelResize('settings', event)} onResizeKey={event => resizePanelByKey('settings', event)} />}</aside>
        </div>}

         {activeSurface === 'logic' && <LogicSurface form={form} onUpdateForm={applyFormUpdate} onSaveForm={saveSurfaceForm} onNotify={onNotify} menuId={ruleMenuId} onToggleMenu={setRuleMenuId} readOnly={isLocked} />}
         {activeSurface === 'mapping' && <MappingSurface form={form} onUpdateForm={applyFormUpdate} onNotify={onNotify} />}
         {activeSurface === 'distribution' && <DistributionSurface form={form} onUpdateForm={applyFormUpdate} onSaveForm={saveSurfaceForm} onNotify={onNotify} />}
        {activeSurface === 'submissions' && <SubmissionsSurface form={form} onNotify={onNotify} />}
      </div>
      {floatingToolbar && !previewOpen && createPortal(<div className='fb-page fb-page--editor fb-toolbar-overlay' style={{ ...floatingToolbar, position: 'fixed' }}><EditorTopBar goalMode={goalMode} goalSaveLabel={goalSaveLabel} form={form} saving={saving} titleReady={titleReady} autosaveDirty={autosaveDirty} lastSavedAt={lastSavedAt} autosaveNextAt={autosaveNextAt} autosaveFailed={autosaveFailed} onBack={onBack} onVersions={() => setVersionsOpen(true)} onPreview={() => setPreviewOpen(true)} onSave={save} onStartDraft={startDraft} onPublish={publish} onTitleChange={value => applyFormUpdate(current => ({ ...current, name: value, metadata: { ...current.metadata, title: value } }))} readOnly={isLocked} /></div>, document.body)}
      <Toast toast={toast} onClose={() => onNotify(null)} />
      {bulkDeleteOpen && <BulkDeleteFieldsModal fields={form.fields} onClose={() => setBulkDeleteOpen(false)} onDelete={bulkDeleteFields} />}
       {appearanceOpen && <AppearanceModal form={form} readOnly={isLocked} onClose={() => setAppearanceOpen(false)} onApply={fields => { if (isLocked) return; applyFormUpdate(current => ({ ...current, fields })); setAppearanceOpen(false); onNotify('Appearance updated. Save draft or publish to persist changes.') }} />}
       {metadataOpen && <MetadataModal form={form} onClose={() => setMetadataOpen(false)} onUpdate={updateMetadata} onNotify={onNotify} />}
      {validationErrorsOpen && (
        <ValidationErrorsModal
          form={form}
          errors={validationErrors}
          onClose={() => setValidationErrorsOpen(false)}
          onRetry={() => {
            const remaining = validateForm(form)
            if (goalMode && !form.fields.length) remaining.unshift('Add at least one field to the goal template.')
            if (remaining.length) setValidationErrors(remaining)
            else {
              setValidationErrorsOpen(false)
              if (goalMode) onSave(form); else onPublish(form)
            }
          }}
          onFixField={fieldId => {
            pendingScrollFieldId.current = fieldId
            setSelectedFieldId(fieldId)
            setValidationErrorsOpen(false)
          }}
        />
      )}
      {previewOpen && createPortal(<div className='fb-page fb-page--editor fb-preview-portal' style={portalTheme(editorToolbarRef.current)}><PreviewModal form={form} onClose={() => setPreviewOpen(false)} /></div>, document.body)}
       {versionsOpen && <VersionsModal form={form} onClose={() => setVersionsOpen(false)} onUpdateForm={applyFormUpdate} onNotify={onNotify} onCompare={compareVersion} />}
       {compareLoading && <ModalShell title='Compare versions' subtitle='Loading the selected version…' onClose={() => setCompareLoading(false)}><div className='fb-compare-loading'><Icon name='Loader' size={18} /><span>Loading the saved version snapshot…</span></div></ModalShell>}
       {compareState && <VersionCompareModal current={form} previous={compareState.form} summary={compareState.version} error={compareState.error} onClose={() => setCompareState(null)} />}
    </div>
  )
}

function FieldCard({ field, selected, index, fieldCount, onSelect, onOrderChange, onDragStart, onDragOver, onDrop, showOrderControls = true, draggableField = true, menuId, onToggleMenu, onDuplicate, onRemove, onNotify }) {
  const moveUp = event => {
    event.stopPropagation()
    onOrderChange(field.id, index - 1)
  }
  const moveDown = event => {
    event.stopPropagation()
    onOrderChange(field.id, index + 1)
  }
  const closeMenu = () => onToggleMenu(null)
  const duplicate = () => onDuplicate(field.id)
  const remove = () => onRemove(field.id)
  const moveToTop = () => {
    onToggleMenu(null)
    onOrderChange(field.id, 0)
    onNotify('Field moved to top')
  }
  const isOpen = menuId === field.id
  const fieldIcon = FIELD_LIBRARY.find(item => item.type === field.type)?.icon || 'Circle'
  const typeLabel = FIELD_TYPE_LABELS[field.type]
  const cardClassName = [
    'fb-field-card',
    selected ? 'is-selected' : '',
    field.type === 'section' ? 'fb-field-card--section' : '',
    showOrderControls ? '' : 'fb-field-card--nested'
  ].filter(Boolean).join(' ')

  return (
    <article
      className={cardClassName}
      style={themeStyle(field)}
      data-field-id={field.id}
      draggable={draggableField}
      tabIndex={0}
      aria-current={selected ? 'true' : undefined}
      onKeyDown={event => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault()
          onSelect()
        }
      }}
      onClick={onSelect}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      aria-label={`${field.label}, ${typeLabel}`}
    >
      <div className='fb-field-card__handle' title='Drag to reorder'>
        <Icon name='GripVertical' size={17} />
      </div>
      <div className='fb-field-card__content'>
        <div className='fb-field-card__heading'>
          <span className={`fb-field-type fb-field-type--${field.type}`}>
            <Icon name={fieldIcon} size={14} /> <span className='fb-field-type__label'>{typeLabel}</span>
          </span>
          {field.required && <span className='fb-required-badge'>Required</span>}
          <span className='fb-field-number'>{String(index + 1).padStart(2, '0')}</span>
        </div>
        {field.type !== 'displayText' && <h3>{field.label}</h3>}
        {field.help && <p className='fb-field-help'>{field.help}</p>}
        <FieldPreview field={field} />
        {(field.mapping || field.logic) && (
          <div className='fb-field-footer'>
            {field.mapping && (
              <span className='fb-field-mapping' title={field.mapping}>
                <Icon name='Database' size={12} /><span className='fb-field-mapping__text'>{field.mapping}</span>
              </span>
            )}
            {field.logic && (
              <span className='fb-logic-badge'>
                <Icon name='GitBranch' size={12} /><span className='fb-logic-badge__text'>Logic</span>
              </span>
            )}
          </div>
        )}
        <div className='fb-field-card__menu' onClick={event => event.stopPropagation()}>
          <button
            type='button'
            className='fb-icon-button fb-icon-button--tiny'
            aria-label={`More actions for ${field.label}`}
            aria-expanded={isOpen}
            onClick={() => onToggleMenu(field.id)}
          >
            <Icon name='MoreHorizontal' size={13} />
          </button>
          {isOpen && (
            <div
              className='fb-popover fb-popover--right'
              role='menu'
              onMouseDown={event => event.stopPropagation()}
            >
              {showOrderControls && <button type='button' role='menuitem' onClick={duplicate}>
                <Icon name='Copy' size={13} /> Duplicate
              </button>}
              <button type='button' role='menuitem' onClick={remove}>
                <Icon name='Trash2' size={13} /> Delete
              </button>
              {showOrderControls && <button type='button' role='menuitem' onClick={moveToTop}>
                <Icon name='ArrowUp' size={13} /> Move to top
              </button>}
            </div>
          )}
        </div>
      </div>
      {showOrderControls && (
        <div className='fb-field-card__controls' onClick={event => event.stopPropagation()}>
          <label className='fb-order-control'>
            <span>Order</span>
            <select
              value={index + 1}
              onChange={event => onOrderChange(field.id, Number(event.target.value) - 1)}
              aria-label={`Order for ${field.label}`}
            >
              {Array.from({ length: fieldCount }, (_, order) => (
                <option key={order + 1} value={order + 1}>
                  {order + 1}
                </option>
              ))}
            </select>
          </label>
          <div className='fb-order-buttons'>
            <button
              type='button'
              className='fb-icon-button fb-icon-button--tiny'
              onClick={moveUp}
              disabled={index === 0}
              aria-label={`Move ${field.label} up`}
              title='Move up'
            >
              <Icon name='ChevronUp' size={14} />
            </button>
            <button
              type='button'
              className='fb-icon-button fb-icon-button--tiny'
              onClick={moveDown}
              disabled={index === fieldCount - 1}
              aria-label={`Move ${field.label} down`}
              title='Move down'
            >
              <Icon name='ChevronDown' size={14} />
            </button>
          </div>
        </div>
      )}
      {selected && <span className='fb-selected-label'>Selected</span>}
    </article>
  )
}


function SectionMovePicker({ sectionId, sectionLabel, candidates = [], disabled, onMove }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputId = `section-move-search-${sectionId}`
  const listId = `${inputId}-results`
  const normalizedQuery = query.trim().toLowerCase()
  const results = useMemo(() => {
    if (!normalizedQuery) return candidates
    return candidates.filter(item => String(item.name || '').toLowerCase().includes(normalizedQuery))
  }, [candidates, normalizedQuery])
  const choose = item => {
    onMove(item.id)
    setQuery('')
    setOpen(false)
    setActiveIndex(0)
  }
  const inputWrapStyle = { display: 'flex', alignItems: 'center', gap: 8, height: 38, boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: 8, padding: '0 10px', color: '#64748b', background: disabled ? '#f3f4f6' : '#fff' }
  const inputStyle = { flex: '1 1 auto', width: '100%', minWidth: 0, height: 34, border: 0, outline: 0, padding: 0, color: '#1f2937', background: 'transparent', font: 'inherit', fontSize: 12, boxShadow: 'none' }
  const menuStyle = { position: 'absolute', zIndex: 80, top: 'calc(100% + 4px)', right: 0, left: 0, display: 'grid', maxHeight: 220, overflowY: 'auto', border: '1px solid #d6dfe3', borderRadius: 8, padding: 4, background: '#fff', boxShadow: '0 8px 20px rgba(22,48,55,.16)' }
  return <div className='fb-section-move-picker' style={{ position: 'relative', display: 'grid', flex: '1 1 250px', minWidth: 180, gap: 4 }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <label className='fb-form-label fb-form-label--small' htmlFor={inputId} style={{ display: 'block', margin: 0, color: '#465c63', fontSize: 10, fontWeight: 700 }}>Move existing item into section</label>
    <div className='fb-section-move-picker__input' style={inputWrapStyle}><Icon name='Search' size={15} /><input id={inputId} className='fb-input' style={inputStyle} type='search' autoComplete='off' role='combobox' aria-autocomplete='list' aria-expanded={open} aria-controls={listId} aria-label={`Search items to move into ${sectionLabel || 'section'}`} placeholder={candidates.length ? 'Search fields, rows or sections' : 'No movable items available'} value={query} disabled={disabled || !candidates.length} onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setActiveIndex(0); setOpen(true) }} onKeyDown={event => {
      if (event.key === 'ArrowDown' && results.length) { event.preventDefault(); setActiveIndex(index => (index + 1) % results.length) }
      else if (event.key === 'ArrowUp' && results.length) { event.preventDefault(); setActiveIndex(index => (index - 1 + results.length) % results.length) }
      else if (event.key === 'Enter' && open && results.length) { event.preventDefault(); choose(results[activeIndex] || results[0]) }
      else if (event.key === 'Escape') setOpen(false)
    }} /></div>
    {open && !disabled && candidates.length > 0 && <div className='fb-section-move-picker__results' id={listId} role='listbox' aria-label={`Items available to move into ${sectionLabel || 'section'}`} style={menuStyle}>
      {results.length ? results.map((item, index) => <button type='button' role='option' aria-selected={index === activeIndex} key={item.id} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(item)} style={{ display: 'flex', alignItems: 'center', width: '100%', minHeight: 36, boxSizing: 'border-box', border: 0, borderRadius: 6, padding: '7px 9px', color: '#263241', background: index === activeIndex ? '#f1f8f5' : '#fff', font: 'inherit', fontSize: 11, textAlign: 'left', cursor: 'pointer' }}><Icon name={item.name.startsWith('Section:') ? 'Layers' : item.name.startsWith('Row:') ? 'Columns' : 'FileText'} size={14} /><span style={{ marginLeft: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>{index === activeIndex && <Icon name='ArrowRight' size={12} />}</button>) : <div style={{ padding: '9px 10px', color: '#65777b', fontSize: 11 }}>{normalizedQuery ? `No fields, rows or sections match “${query}”.` : 'No movable items are available.'}</div>}
    </div>}
  </div>
}

function SectionCard({ section, sectionIndex, sectionCount, selectedFieldId, onSelect, onOrderChange, onDragStart, onDragOver, onDrop, menuId, onToggleMenu, onDuplicate, onRemove, onNotify, onColumnCountChange, onWidthChange, onWidthDragStart, onWidthDragEnd, onRepeatableChange, candidates, getCandidates, onMoveInto, onMoveOut, onDropInto, onAddHere, onAccordionChange, isPublished, isLocked, draggableField = true }) {
  const children = section.children || []
  const removeSection = () => { if (window.confirm('Delete this section and all fields inside it?')) onRemove(section.id) }
  return <section className={`fb-section-card ${selectedFieldId === section.id ? 'is-selected' : ''}`} style={themeStyle(section)} data-field-id={section.id} draggable={draggableField} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}>
    <div className='fb-section-card__header'>
      <button type='button' className='fb-section-card__select' onClick={() => { onSelect(section.id); onAddHere(section.id) }} aria-label={`Edit section ${section.label}`}><Icon name='Layers' size={17} /><span><strong>{section.label || 'Untitled section'}</strong><small>{section.accordion ? 'Accordion' : 'Always expanded'}{section.repeatable ? ' · Repeatable' : ''} · {children.length} items · click to edit</small></span></button>
      <div className='fb-section-card__actions'><label className='fb-order-control'><span>Order</span><select aria-label={`Order for section ${section.label}`} value={sectionIndex + 1} onChange={event => onOrderChange(section.id, Number(event.target.value) - 1)}>{Array.from({ length: sectionCount }, (_, order) => <option key={order} value={order + 1}>{order + 1}</option>)}</select></label><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Duplicate section ${section.label}`} onClick={() => onDuplicate(section.id)}><Icon name='Copy' size={14} /></button><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Delete section ${section.label}`} onClick={removeSection}><Icon name='Trash2' size={14} /></button></div>
    </div>
    {section.help && <p className='fb-section-card__help'>{section.help}</p>}
    <div className='fb-section-card__accordion'>
      <div><strong>Accordion</strong><small>Allow this section to expand and collapse in preview</small></div>
      <button type='button' role='switch' aria-label={`Accordion for ${section.label || 'section'}`} aria-checked={Boolean(section.accordion)} disabled={isLocked} className={`fb-section-accordion-toggle ${section.accordion ? 'is-on' : ''}`} onClick={() => onAccordionChange(section.id, !section.accordion)}><span className='fb-section-accordion-toggle__track' aria-hidden='true'><i /></span><span>{section.accordion ? 'On' : 'Off'}</span></button>
    </div>
    <div className='fb-section-card__tools'><button type='button' className='fb-button fb-button--outline fb-button--small' onClick={() => { onAddHere(section.id); onSelect(section.id) }}><Icon name='Plus' size={13} /> Add fields or section here</button><SectionMovePicker sectionId={section.id} sectionLabel={section.label} candidates={candidates} disabled={isLocked} onMove={fieldId => onMoveInto(section.id, fieldId)} /></div>
    <div className='fb-section-card__children' onDragOver={event => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = Array.from(event.dataTransfer.types).includes('field/id') ? 'move' : 'copy' }} onDrop={event => onDropInto(section.id, event)}>
      {!children.length && <div className='fb-section-card__empty'>No items in this section yet. Drag a field or section here, or add from the palette.</div>}
      {children.map((child, index) => <div className='fb-section-card__item' key={child.id}>
        <div className='fb-section-card__item-actions'><span>Section item {index + 1}</span><button type='button' className='fb-link-button' onClick={() => onMoveOut(section.id, child.id)}>Move out of section</button></div>
        {child.type === 'section' ? <SectionCard section={child} sectionIndex={index} sectionCount={children.length} selectedFieldId={selectedFieldId} onSelect={onSelect} onOrderChange={onOrderChange} onDragStart={event => { event.dataTransfer.setData('field/id', child.id); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => { event.preventDefault(); event.stopPropagation() }} onDrop={event => { event.preventDefault(); event.stopPropagation(); onDropInto(child.id, event) }} menuId={menuId} onToggleMenu={onToggleMenu} onDuplicate={onDuplicate} onRemove={onRemove} onNotify={onNotify} onColumnCountChange={onColumnCountChange} onWidthChange={onWidthChange} onWidthDragStart={onWidthDragStart} onWidthDragEnd={onWidthDragEnd} onRepeatableChange={onRepeatableChange} candidates={getCandidates ? getCandidates(child.id) : candidates} getCandidates={getCandidates} onMoveInto={onMoveInto} onMoveOut={onMoveOut} onDropInto={onDropInto} onAddHere={onAddHere} onAccordionChange={onAccordionChange} isPublished={isPublished} isLocked={isLocked} draggableField={false} /> : child.type === 'multiColumnRow' ? <MultiColumnRowCard row={child} rowIndex={index} rowCount={children.length} selectedFieldId={selectedFieldId} onSelect={onSelect} onOrderChange={onOrderChange} menuId={menuId} onToggleMenu={onToggleMenu} onDuplicate={onDuplicate} onRemove={onRemove} onNotify={onNotify} onColumnCountChange={onColumnCountChange} onWidthChange={onWidthChange} onWidthDragStart={onWidthDragStart} onWidthDragEnd={onWidthDragEnd} onRepeatableChange={onRepeatableChange} isPublished={isPublished} isLocked={isLocked} draggableField={false} /> : <FieldCard field={child} selected={selectedFieldId === child.id} index={index} fieldCount={children.length} onSelect={() => onSelect(child.id)} onOrderChange={onOrderChange} draggableField={false} menuId={menuId} onToggleMenu={onToggleMenu} onDuplicate={onDuplicate} onRemove={onRemove} onNotify={onNotify} />}
      </div>)}
    </div>
  </section>
}

function SectionSettings({ field, fieldIndex, fieldCount, onOrderChange, onUpdate, onRemove, onDuplicate, onClose, onBulkDelete, bulkDisabled }) {
  return <div className='fb-settings-panel'><div className='fb-panel-heading'><div><span className='fb-panel-kicker'>SECTION SETTINGS</span><h2>Section</h2></div><button type='button' className='fb-icon-button fb-icon-button--small' aria-label='Close section settings' onClick={onClose}><Icon name='X' size={15} /></button></div><div className='fb-settings-scroll'>
    
    <label className='fb-form-label'>Section title<input className='fb-input' value={field.label || ''} onChange={event => onUpdate({ label: event.target.value })} /></label>
    <label className='fb-form-label'>Section description<textarea className='fb-input fb-textarea' rows={3} value={field.help || ''} onChange={event => onUpdate({ help: event.target.value })} /></label>
    {fieldIndex >= 0 && <label className='fb-form-label'>Section order<select className='fb-input' value={fieldIndex + 1} onChange={event => onOrderChange(field.id, Number(event.target.value) - 1)}>{Array.from({ length: fieldCount }, (_, i) => <option key={i} value={i + 1}>Position {i + 1}</option>)}</select></label>}
    <label className='fb-switch-row'><span><strong>Make this section an accordion</strong><small>Allow patients to expand or collapse this section in preview.</small></span><input type='checkbox' checked={Boolean(field.accordion)} onChange={event => onUpdate({ accordion: event.target.checked })} /><i /></label>
    {field.accordion && <label className='fb-switch-row'><span><strong>Open by default</strong><small>Start this accordion expanded in preview.</small></span><input type='checkbox' checked={field.accordionDefaultOpen !== false} onChange={event => onUpdate({ accordionDefaultOpen: event.target.checked })} /><i /></label>}
    <label className='fb-switch-row'><span><strong>Allow multiple entries (+/−)</strong><small>Respondents can repeat this section. At least one entry remains.</small></span><input type='checkbox' checked={Boolean(field.repeatable)} disabled={bulkDisabled} onChange={event => onUpdate({ repeatable: event.target.checked })} /><i /></label>
    <label className='fb-switch-row'><span><strong>Show section total score</strong><small>Add selected points from all scoring-enabled fields inside this section.</small></span><input type='checkbox' checked={Boolean(field.sectionScoreEnabled)} onChange={event => onUpdate({ sectionScoreEnabled: event.target.checked })} /><i /></label>
    <p className='fb-section-settings-note'>Use the section card to add fields, move existing items, or change their order.</p>
  </div><div className='fb-settings-actions'><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={onDuplicate}><Icon name='Copy' size={14} /> Duplicate</button><button type='button' className='fb-button fb-button--danger-quiet fb-button--small' onClick={() => { if (window.confirm('Delete this section and all fields inside it?')) onRemove() }}><Icon name='Trash2' size={14} /> Delete section</button></div><BulkDeleteButton onClick={onBulkDelete} disabled={bulkDisabled} /></div>
}

function ColumnWidthControl({ rowId, index, label, width, count, onChange, onDragStart, onDragEnd, disabled }) {
  const [draft, setDraft] = useState(String(width))
  useEffect(() => { setDraft(String(width)) }, [width])
  const max = 100 - MIN_COLUMN_WIDTH * (count - 1)
  const commit = () => {
    if (draft.trim() === '' || !Number.isFinite(Number(draft))) { setDraft(String(width)); return }
    const next = Math.max(MIN_COLUMN_WIDTH, Math.min(max, Math.round(Number(draft))))
    setDraft(String(next))
    onChange(rowId, index, next)
  }
  return <div className='fb-column-width-control'>
    <label className='fb-column-width-control__label' htmlFor={`fb-column-width-${rowId}-${index}`}>Column {index + 1}<span title={label}>{label}</span></label>
    <div className='fb-column-width-control__inputs'>
      <input type='range' min={MIN_COLUMN_WIDTH} max={max} step='1' value={width} disabled={disabled} aria-label={`Adjust column ${index + 1} width for ${label}`} onPointerDown={() => onDragStart(rowId)} onPointerUp={onDragEnd} onPointerCancel={onDragEnd} onChange={event => onChange(rowId, index, Number(event.target.value))} />
      <div className='fb-column-width-control__number'><input id={`fb-column-width-${rowId}-${index}`} type='number' min={MIN_COLUMN_WIDTH} max={max} step='1' inputMode='numeric' value={draft} disabled={disabled} aria-label={`Column ${index + 1} width percentage for ${label}`} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }} /><span>%</span></div>
    </div>
  </div>
}

function MultiColumnRowCard({ row, rowIndex, rowCount, selectedFieldId, onSelect, onOrderChange, onDragStart, onDragOver, onDrop, menuId, onToggleMenu, onDuplicate, onRemove, onNotify, onColumnCountChange, onWidthChange, onWidthDragStart, onWidthDragEnd, onRepeatableChange, isPublished = false, isLocked = false, draggableField = true }) {
  const children = row.children || []
  // Children are the source of truth for old forms missing columnCount.
  const count = getRowColumnCount(row)
  const widths = readColumnWidths(row)
  return <section className='fb-two-column-row' draggable={draggableField} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} aria-label={`Multi-column row, position ${rowIndex + 1}`}>
    <header className='fb-two-column-row__header'>
      <div className='fb-two-column-row__title'><span className='fb-two-column-row__icon'><Icon name='LayoutGrid' size={16} /></span><div><strong>Multi-column row</strong><span>{children.length} {children.length === 1 ? 'field' : 'fields'} side by side</span></div></div>
      <div className='fb-two-column-row__actions'>
        <label className='fb-order-control'><span>Columns</span><select value={count} onChange={event => onColumnCountChange(row.id, Number(event.target.value))} aria-label={`Columns for row ${rowIndex + 1}`}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></label>
        <label className='fb-order-control'><span>Row</span><select value={rowIndex + 1} onChange={event => onOrderChange(row.id, Number(event.target.value) - 1)} aria-label={`Order for row ${rowIndex + 1}`}>{Array.from({ length: rowCount }, (_, order) => <option key={order + 1} value={order + 1}>{order + 1}</option>)}</select></label>
        <button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label='Duplicate row' onClick={() => onDuplicate(row.id)}><Icon name='Copy' size={14} /></button>
        <button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label='Delete row' onClick={() => { if (window.confirm('Delete this row and all its fields?')) onRemove(row.id) }}><Icon name='Trash2' size={14} /></button>
      </div>
    </header>
    <label className='fb-switch-row fb-row-repeat-toggle'><span><strong>Allow multiple entries (+/−)</strong><small>Repeat the whole row; values in its columns stay together.</small></span><input type='checkbox' checked={Boolean(row.repeatable)} disabled={isLocked} onChange={event => onRepeatableChange?.(row.id, event.target.checked)} /><i /></label>
    <div className='fb-column-widths'><div className='fb-column-widths__heading'><strong>Column widths</strong><span>{count === 1 ? 'One column uses 100%' : 'Total 100% · minimum 10% each · other columns adjust automatically'}</span></div>{count > 1 && <div className='fb-column-widths__controls'>{widths.map((width, index) => <ColumnWidthControl key={index} rowId={row.id} index={index} label={children[index]?.label || `column ${index + 1}`} width={width} count={count} onChange={onWidthChange} onDragStart={onWidthDragStart} onDragEnd={onWidthDragEnd} disabled={isLocked} />)}</div>}</div>
    <div className={`fb-two-column-row__grid fb-two-column-row__grid--cols-${count}`} style={rowGridStyle(row)}>{children.map((child, childIndex) => <FieldCard key={child.id} field={child} selected={selectedFieldId === child.id} index={childIndex} fieldCount={children.length} showOrderControls={false} draggableField={false} onSelect={() => onSelect(child.id)} menuId={menuId} onToggleMenu={onToggleMenu} onDuplicate={onDuplicate} onRemove={onRemove} onNotify={onNotify} />)}</div>
  </section>
}

function DisplayText({ field }) {
  const color = resolvedTheme(field)?.text || (/^#[0-9a-f]{6}$/i.test(field.textColor || '') ? field.textColor : '#334155')
  const background = resolvedTheme(field)?.background || (/^#[0-9a-f]{6}$/i.test(field.backgroundColor || '') ? field.backgroundColor : '#ffffff')
  return <div className='fb-display-text' style={{ color, backgroundColor: background, padding: '10px 12px', borderRadius: 6, fontSize: boundedFont(field.typography?.bodySize ?? field.fontSize, 14), fontWeight: (field.typography?.bold ?? field.noteBold) ? 700 : 400, textAlign: field.typography?.align || 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.6, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>{field.label && <strong style={{ display: 'block', color: 'inherit', marginBottom: field.noteText ? 6 : 0 }}>{field.label}</strong>}{field.noteText || ''}</div>
}

function DisplayTextSettings({ field, onUpdate, onClose, onRemove, onDuplicate, readOnly }) {
  return <div className='fb-settings-panel'><div className='fb-panel-heading'><h2>Text / Note</h2><button type='button' className='fb-icon-button' onClick={onClose} aria-label='Close settings'><Icon name='X' size={15} /></button></div><div className='fb-settings-scroll'><p>Display only — no answer or input is required.</p><fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><label className='fb-form-label'>Title / label (optional)<input className='fb-input' value={field.label || ''} onChange={e => onUpdate({ label: e.target.value })} placeholder='Leave blank for note only' /></label><label className='fb-form-label'>Note / instructions<textarea className='fb-input fb-textarea' rows={6} value={field.noteText || ''} onChange={e => onUpdate({ noteText: e.target.value })} placeholder='Enter instructions, a note, or static text' /></label><small>Colors and font settings are available in Theme &amp; Fonts next to Form settings.</small></fieldset><h3>Preview</h3><DisplayText field={field} /></div><div className='fb-settings-actions'><button type='button' className='fb-button' disabled={readOnly} onClick={onDuplicate}>Duplicate</button><button type='button' className='fb-button' disabled={readOnly} onClick={onRemove}>Delete</button></div></div>
}

const COLOR_THEMES = {
  red: { label: 'Red', background: '#fff1f2', text: '#991b1b', border: '#fca5a5' },
  green: { label: 'Green', background: '#f0fdf4', text: '#166534', border: '#86efac' },
  blue: { label: 'Blue', background: '#eff6ff', text: '#1e40af', border: '#93c5fd' },
  orange: { label: 'Orange', background: '#fff7ed', text: '#9a3412', border: '#fdba74' },
  purple: { label: 'Purple', background: '#faf5ff', text: '#6b21a8', border: '#d8b4fe' },
}
const safeThemeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback
const boundedFont = (value, fallback) => Math.max(10, Math.min(48, Number(value) || fallback))
const resolvedTheme = field => field?.colorTheme === 'custom' ? {
  background: safeThemeColor(field.customTheme?.background, '#ffffff'),
  text: safeThemeColor(field.customTheme?.text, '#334155'),
  border: safeThemeColor(field.customTheme?.border, '#cbd5e1'),
} : COLOR_THEMES[field?.colorTheme]
const themeStyle = field => {
  const theme = resolvedTheme(field)
  const typography = field?.typography || {}
  if (!theme && !Object.keys(typography).length) return undefined
  return {
    ...(theme ? { '--fb-theme-text': theme.text, backgroundColor: theme.background, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 8, padding: 12 } : {}),
    '--fb-body-size': `${boundedFont(typography.bodySize, 14)}px`,
    '--fb-heading-size': `${boundedFont(typography.headingSize, 16)}px`,
    '--fb-content-weight': typography.bold ? 700 : 400,
    '--fb-content-align': ['left', 'center', 'right'].includes(typography.align) ? typography.align : 'left',
    WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact',
  }
}
const SAVED_THEME_KEY = 'form-builder-custom-themes-v1'
function ColorThemePicker({ field, onUpdate, disabled = false }) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(() => {
    try { const data = JSON.parse(localStorage.getItem(SAVED_THEME_KEY) || '[]'); return Array.isArray(data) ? data.filter(item => item && typeof item.name === 'string' && item.customTheme && item.typography) : [] } catch { return [] }
  })
  const theme = resolvedTheme(field) || { background: '#ffffff', text: '#334155', border: '#cbd5e1' }
  const typography = field.typography || {}
  const updateType = patch => onUpdate({ typography: { ...typography, ...patch } })
  const persist = next => {
    try { localStorage.setItem(SAVED_THEME_KEY, JSON.stringify(next)); setSaved(next); return true }
    catch { setMessage('Theme could not be saved in this browser. Applied styling is unchanged.'); return false }
  }
  return <fieldset className='fb-appearance-picker' disabled={disabled} style={{ border: 0, padding: 0, margin: '14px 0', minWidth: 0 }}><strong>Theme presets</strong>
    <small style={{ display: 'block', margin: '5px 0 9px' }}>Start with a preset, then customize the details.</small>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>{[['', { label: 'Default', background: '#ffffff', text: '#334155', border: '#cbd5e1' }], ...Object.entries(COLOR_THEMES)].map(([key, preset]) => <button type='button' key={key} aria-pressed={(field.colorTheme || '') === key} onClick={() => onUpdate({ colorTheme: key })} style={{ background: preset.background, color: preset.text, border: `2px solid ${(field.colorTheme || '') === key ? preset.text : preset.border}`, borderRadius: 6, padding: '8px 5px' }}>{preset.label}</button>)}</div>
    <h4>Custom colors <small>Fine-tune your palette</small></h4>{[['background', 'Background'], ['text', 'Text / label'], ['border', 'Border']].map(([key, label]) => <label className='fb-form-label' key={key}>{label}<input type='color' value={theme[key]} onChange={e => onUpdate({ colorTheme: 'custom', customTheme: { ...theme, [key]: e.target.value } })} /></label>)}
    <h4>Typography <small>Size, weight &amp; alignment</small></h4><label className='fb-form-label'>Heading / label size (px)<input className='fb-input' type='number' min='10' max='48' value={typography.headingSize ?? 16} onChange={e => updateType({ headingSize: boundedFont(e.target.value, 16) })} /></label>
    <label className='fb-form-label'>Body / answer size (px)<input className='fb-input' type='number' min='10' max='48' value={typography.bodySize ?? 14} onChange={e => updateType({ bodySize: boundedFont(e.target.value, 14) })} /></label>
    <label className='fb-form-label'>Alignment<select className='fb-input' value={typography.align || 'left'} onChange={e => updateType({ align: e.target.value })}><option value='left'>Left</option><option value='center'>Center</option><option value='right'>Right</option></select></label>
    <label className='fb-switch-row'><span><strong>Bold body text</strong></span><input type='checkbox' checked={Boolean(typography.bold)} onChange={e => updateType({ bold: e.target.checked })} /><i /></label>
    <button type='button' className='fb-button fb-appearance-reset' onClick={() => onUpdate({ colorTheme: '', customTheme: {}, typography: {} })}>Reset all styling</button>
    <h4>Save reusable theme</h4><input className='fb-input' aria-label='Theme name' placeholder='My theme name' maxLength={60} value={name} onChange={e => setName(e.target.value)} />
    <button type='button' className='fb-button' disabled={!name.trim()} onClick={() => { const entry = { name: name.trim(), customTheme: { ...theme }, typography: { ...typography } }; if (persist([...saved.filter(item => item.name !== entry.name), entry])) setMessage('Theme saved in this browser. The same name replaces an existing theme.') }}>Save theme</button>
    <small style={{ display: 'block' }}>Reusable presets are stored in this browser only. Applied styles save with the form.</small>
    {saved.map(item => <div key={item.name} style={{ display: 'flex', gap: 6, marginTop: 6 }}><button type='button' className='fb-button' style={{ flex: 1 }} onClick={() => onUpdate({ colorTheme: 'custom', customTheme: { ...item.customTheme }, typography: { ...item.typography } })}>{item.name}</button><button type='button' className='fb-icon-button' aria-label={`Delete theme ${item.name}`} onClick={() => persist(saved.filter(entry => entry.name !== item.name))}><Icon name='Trash2' size={14} /></button></div>)}
    {message && <small role='status'>{message}</small>}
  </fieldset>
}
function AppearanceModal({ form, readOnly, onClose, onApply }) {
  const [draftFields, setDraftFields] = useState(() => JSON.parse(JSON.stringify(form.fields || [])))
  const [target, setTarget] = useState('all')
  const nodes = flattenTree(draftFields)
  const matches = field => target === 'all' || (target === 'sections' ? field.type === 'section' : target === 'fields' ? !['section', 'multiColumnRow'].includes(field.type) : field.id === target)
  const targets = nodes.filter(matches)
  const selected = targets[0] || {}
  const updateAppearance = patch => {
    if (readOnly) return
    const visit = fields => fields.map(field => {
      const next = { ...field, ...(matches(field) ? patch : {}) }
      if (field.children) next.children = visit(field.children)
      // Common appearance replaces legacy note overrides through theme/typography.
      return next
    })
    setDraftFields(visit)
  }
  const previewField = { ...selected, label: selected.label || 'Sample heading', noteText: 'Sample text — preview of your colors and font sizing.', typography: selected.typography || {} }
  return <ModalShell title='Theme & Fonts' subtitle='One place to personalize your form, sections and fields.' onClose={onClose} className='fb-appearance-modal' wide>
    <div className='fb-modal-form'>
      {readOnly && <p role='status'>This version is read-only. Start a draft to change appearance.</p>}
      <label className='fb-form-label'>Apply settings to<select className='fb-input' value={target} onChange={event => setTarget(event.target.value)}><option value='all'>Entire form — all existing sections and fields</option><option value='sections'>All sections only</option><option value='fields'>All answer fields / notes only</option>{nodes.map((field, index) => <option key={field.id} value={field.id}>{index + 1}. {field.type === 'section' ? 'Section' : field.type === 'multiColumnRow' ? 'Row' : 'Field'}: {field.label || (field.type === 'displayText' ? (field.noteText || 'Untitled note').slice(0, 45) : 'Untitled')}</option>)}</select></label>
      <div className='fb-appearance-scope'><span>{targets.length} items selected</span><small>Bulk edits use the first item's values. Changes apply only after confirmation.</small></div>
      {targets.length > 0 ? <div className='fb-appearance-layout'><div className='fb-appearance-controls'><ColorThemePicker key={target} field={selected} onUpdate={updateAppearance} disabled={readOnly} /></div><aside className='fb-appearance-preview'><div className='fb-appearance-preview-heading'><span>LIVE PREVIEW</span><span className='fb-appearance-live-dot'>Live</span></div><h3>See your style in action</h3><p>A sample of your current selection.</p><div className='fb-appearance-preview-canvas'><ThemedBlock field={previewField}><DisplayText field={previewField} /><div className='fb-appearance-demo-answer' style={{ fontSize: boundedFont(previewField.typography?.bodySize, 14), textAlign: previewField.typography?.align || 'left', fontWeight: previewField.typography?.bold ? 700 : 400 }}>Sample response</div></ThemedBlock></div><small>New fields added later keep their default appearance.</small></aside></div> : <p>Add fields or sections first.</p>}
    </div>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>Cancel</button><button type='button' className='fb-button fb-button--primary' disabled={readOnly || !nodes.length} onClick={() => onApply(draftFields)}>Apply changes</button></div>
  </ModalShell>
}

function ThemedBlock({ field, children }) {
  const style = themeStyle(field)
  return style ? <div className='fb-color-themed' style={style}>{children}</div> : children
}

function FieldPreview({ field }) {
  if (field.type === 'displayText') return <DisplayText field={field} />
  if (field.type === 'newClaim') return <div className='fb-claim-button-preview'><span className='fb-button fb-button--primary fb-button--small'><Icon name='Plus' size={14} /> {field.label || 'New claim'}</span><small>Button action will be added later</small></div>
  if (['statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(field.type)) {
    const statusConfig = {
      statusPrinted: { label: 'Printed', icon: 'Printer', color: 'teal' },
      statusFiled: { label: 'Filed', icon: 'FileText', color: 'blue' },
      statusReady: { label: 'Ready', icon: 'CheckCircle', color: 'green' },
      statusInactive: { label: 'Inactive', icon: 'XCircle', color: 'gray' },
      statusAuditReady: { label: 'Audit ready', icon: 'Shield', color: 'purple' },
      statusLocked: { label: 'Lock', icon: 'Lock', color: 'red' }
    }[field.type]
    return <div className={`fb-status-flag-preview fb-status--${statusConfig.color}`}><span className='fb-status-flag__icon'><Icon name={statusConfig.icon} size={13} /></span><span className='fb-status-flag__label'>{statusConfig.label}</span></div>
  }
  if (field.type === 'section') return <div className='fb-section-preview'><span /><span /><span /></div>
  if (['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'score'].includes(field.type)) return <div className={`fb-choice-preview fb-choice-preview--${getChoiceLayout(field)}`}>{(field.options || (field.type === 'yesNo' ? ['Yes', 'No'] : [])).map((option, index) => <span key={index}><i className={['multiChoice', 'checkbox'].includes(field.type) ? 'checkbox' : 'radio'} /><span className='fb-choice-preview__text'>{option}</span>{field.type === 'score' && <b>{index}</b>}</span>)}</div>
  if (field.type === 'usState') return <div className='fb-select-preview'><span>Search or select a state</span><Icon name='ChevronDown' size={14} /></div>
  if (field.type === 'icd10Code') return <div className='fb-select-preview'><span>{field.placeholder || 'Search ICD-10 code'}</span><Icon name='Search' size={14} /></div>
  if (['dropdown'].includes(field.type)) return <div className='fb-select-preview'><span>{field.options?.[0] || 'Select an option'}</span><Icon name='ChevronDown' size={14} /></div>
  if (field.type === 'signature' || field.type === 'consent') return <div className='fb-signature-preview'><span>{field.type === 'consent' ? (field.consentText ?? 'I agree and acknowledge') : 'Sign here'}</span><Icon name={field.type === 'consent' ? 'CheckSquare' : 'Edit3'} size={15} /></div>
  if (field.type === 'file') return <div className='fb-file-preview'><Icon name='UploadCloud' size={15} /><span>Upload document or image</span></div>
  if (field.type === 'bodyDiagram') return <div className='fb-body-preview'><span className='fb-body-preview__figure'>◉</span><span>Mark a location on the body</span><Icon name='MapPin' size={14} /></div>
  if (field.type === 'table') return <div className='fb-table-preview'>{(field.columns || ['Item', 'Yes', 'No']).slice(0, 3).map(column => <span key={column}>{column}</span>)}<div /><div /><div /></div>
  if (field.type === 'repeatGroup') return <div className='fb-repeat-preview'><span><Icon name='Repeat' size={14} /> Repeatable question group</span><strong>{field.repeatLabel || 'Add another'}</strong></div>
  if (field.type === 'calculated') return <div className='fb-calculated-preview'><span><Icon name='Hash' size={14} /> Calculated automatically</span><strong>{calculationPreset(field).label}{field.resultUnit ? ` · ${field.resultUnit}` : ''}</strong></div>
  if (isVitalType(field.type)) return <div className='fb-input-preview fb-vital-preview'><span>{field.placeholder || VITAL_CONFIG[field.type]?.placeholderByUnit[vitalUnit(field)] || 'Enter a value'}</span><b>{vitalUnit(field)}</b></div>
  if (field.type === 'hidden') return <div className='fb-hidden-preview'><Icon name='EyeOff' size={14} /><span>Hidden from respondents · {field.value || 'workflow value'}</span></div>
  const placeholder = field.placeholder || (['date', 'dateOfBirth'].includes(field.type) ? 'MM / DD / YYYY' : field.type === 'dateTime' ? 'MM / DD / YYYY · 00:00 AM' : field.type === 'time' ? '00:00 AM' : field.type === 'number' ? 'Enter a number' : 'Patient response')
  return <div className={`fb-input-preview ${field.type === 'longText' || field.type === 'address' ? 'fb-input-preview--long' : ''}`}><span>{placeholder}</span>{['date', 'dateTime'].includes(field.type) && <Icon name='Calendar' size={14} />}{field.type === 'time' && <Icon name='Clock' size={14} />}</div>
}

// Every node is selectable, including sections and multi-column rows.
// Selecting a container removes everything inside it; ancestorIds lets the
// delete handler avoid counting selected descendants a second time.
function collectBulkFields(fields, location = [], ancestorIds = []) {
  return (fields || []).flatMap(field => {
    const entry = { field, location: location.length ? location.join(' / ') : 'Form level', ancestorIds }
    if (!field.children?.length) return [entry]
    const containerName = field.label || (field.type === 'section' ? 'Untitled section' : 'Multi-column row')
    return [entry, ...collectBulkFields(field.children, [...location, containerName], [...ancestorIds, field.id])]
  })
}

function BulkDeleteButton({ onClick, disabled }) {
  return <div className='fb-settings-bulk'><button type='button' className='fb-button fb-button--danger-quiet fb-button--small fb-settings-bulk__button' onClick={onClick} disabled={disabled} title={disabled ? 'Signed or locked forms are read-only' : undefined}><Icon name='CheckSquare' size={14} /> Bulk delete fields and sections</button></div>
}

function BulkDeleteFieldsModal({ fields, onClose, onDelete }) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState([])
  const [confirming, setConfirming] = useState(false)
  const items = collectBulkFields(fields)
  const query = search.trim().toLowerCase()
  const visible = items.filter(({ field, location }) => `${field.label || ''} ${field.key || ''} ${FIELD_TYPE_LABELS[field.type] || field.type || ''} ${location}`.toLowerCase().includes(query))
  const allVisibleSelected = visible.length > 0 && visible.every(({ field }) => selected.includes(field.id))
  const visibleSectionIds = visible.filter(({ field }) => field.type === 'section').map(({ field }) => field.id)
  const allVisibleSectionsSelected = visibleSectionIds.length > 0 && visibleSectionIds.every(id => selected.includes(id))
  const toggle = id => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  const toggleVisible = () => setSelected(current => {
    const ids = visible.map(({ field }) => field.id)
    return allVisibleSelected ? current.filter(id => !ids.includes(id)) : [...new Set([...current, ...ids])]
  })
  const toggleVisibleSections = () => setSelected(current => allVisibleSectionsSelected ? current.filter(id => !visibleSectionIds.includes(id)) : [...new Set([...current, ...visibleSectionIds])])
  if (confirming) return <ModalShell title='Confirm deletion' subtitle='Please confirm your choice.' onClose={onClose}>
    <div className='fb-bulk-confirm'>
      <span className='fb-bulk-confirm__icon' aria-hidden='true'><Icon name='Trash2' size={21} /></span>
      <div><h3>Delete {selected.length} selected item{selected.length === 1 ? '' : 's'}?</h3><p>Selected sections and rows will be removed with all of their contents.</p><p>You can undo this change before saving the draft.</p></div>
    </div>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' autoFocus onClick={() => setConfirming(false)}>No</button><button type='button' className='fb-button fb-bulk-confirm__delete' onClick={() => onDelete(selected)}><Icon name='Trash2' size={15} /> Yes, delete</button></div>
  </ModalShell>
  return <ModalShell title='Bulk delete fields and sections' subtitle='Select any field, multi-column row, or whole section. Deleting a section also removes everything inside it.' onClose={onClose}>
    <div className='fb-bulk-delete'>
      <label className='fb-search fb-bulk-delete__search'><Icon name='Search' size={16} /><span className='visually-hidden'>Search fields to delete</span><input type='search' value={search} onChange={event => setSearch(event.target.value)} placeholder='Search fields, keys or sections' /></label>
      <div className='fb-bulk-delete__toolbar'><label><input type='checkbox' checked={allVisibleSelected} disabled={!visible.length} onChange={toggleVisible} /> Select all shown</label><button type='button' className='fb-link-button' disabled={!visibleSectionIds.length} onClick={toggleVisibleSections}>{allVisibleSectionsSelected ? 'Deselect sections' : 'Select all sections'}</button><span aria-live='polite'>{selected.length} selected</span></div>
      <div className='fb-bulk-delete__list' aria-label='Fields available for bulk deletion'>
        {visible.map(({ field, location }) => <label className='fb-bulk-delete__item' key={field.id}><input type='checkbox' checked={selected.includes(field.id)} onChange={() => toggle(field.id)} aria-label={`Select ${field.label || 'Untitled field'} for deletion`} /><span><strong>{field.label || 'Untitled field'}</strong><small>{location} · {FIELD_TYPE_LABELS[field.type] || field.type}{['section', 'multiColumnRow'].includes(field.type) ? ' · entire group (includes contents)' : ''}{field.key ? ` · ${field.key}` : ''}</small></span></label>)}
        {!visible.length && <p className='fb-bulk-delete__empty'>{items.length ? 'No fields match your search.' : 'There are no fields to delete.'}</p>}
      </div>
      <p className='fb-bulk-delete__note'>Select a section or row to remove the whole group and its contents. Empty multi-column rows are removed automatically. You can undo before saving.</p>
    </div>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>Cancel</button><button type='button' className='fb-button fb-button--danger-quiet' disabled={!selected.length} onClick={() => setConfirming(true)}><Icon name='Trash2' size={15} /> Delete selected ({selected.length})</button></div>
  </ModalShell>
}

function FieldSettings({ goalMode = false, field, parentField, allFields = [], onTypeChange, fieldIndex = 0, fieldCount = 0, onOrderChange, onUpdate, onRemove, onDuplicate, onNotify, onConfigureLogic, logicRuleCount = 0, onClose, onBulkDelete, bulkDisabled, readOnly }) {
  const [typeSearch, setTypeSearch] = useState('')
  if (!field) return <div className='fb-settings-empty'><span className='fb-settings-empty__icon'><Icon name='MousePointer' size={20} /></span><h2>Select a field</h2><p>Choose a field on the canvas to edit its label, validation and logic.</p><span className='fb-settings-empty__hint'><Icon name='ArrowLeft' size={13} /> Or add one from the palette</span></div>
  if (field.type === 'displayText') return <DisplayTextSettings field={field} onUpdate={onUpdate} onClose={onClose} onRemove={onRemove} onDuplicate={onDuplicate} readOnly={readOnly} />
  if (field.type === 'section') return <SectionSettings field={field} fieldIndex={fieldIndex} fieldCount={fieldCount} onOrderChange={onOrderChange} onUpdate={onUpdate} onRemove={onRemove} onDuplicate={onDuplicate} onClose={onClose} onBulkDelete={onBulkDelete} bulkDisabled={bulkDisabled} />
  if (field.type === 'newClaim') {
    const claimPage = field.claimPage || null
    const setClaimPage = pageId => onUpdate({ claimPage: claimPage === pageId ? null : pageId })
    const selectedPage = SIDEBAR_PAGES.find(page => page.id === claimPage)
    return <div className='fb-settings-panel'><div className='fb-panel-heading'><div><span className='fb-panel-kicker'>FIELD SETTINGS</span><h2>New claim button</h2></div><button type='button' className='fb-icon-button fb-icon-button--small' onClick={onClose} aria-label='Close field settings'><Icon name='X' size={15} /></button></div><div className='fb-settings-scroll'><label className='fb-form-label'>Button label<input className='fb-input' value={field.label || ''} onChange={event => onUpdate({ label: event.target.value })} /></label><div className='fb-settings-section'><div className='fb-settings-section__heading'><span>Open this sidebar page when clicked</span><span className='fb-muted-label'>{selectedPage ? `${selectedPage.name} selected` : 'None selected'}</span></div><div className='fb-form-grid-2'>{SIDEBAR_PAGES.map(page => <label className='fb-switch-row' key={page.id}><span><strong>{page.name}</strong><small>{page.path}</small></span><input type='radio' name={`claim-page-${field.id}`} checked={claimPage === page.id} onChange={() => setClaimPage(page.id)} disabled={readOnly} /><i /></label>)}</div><p className='fb-section-settings-note'>Only one page can be selected. In preview, clicking the New claim button opens the selected sidebar page in a modal.</p></div></div><div className='fb-settings-actions'><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={onDuplicate} disabled={fieldIndex < 0 || readOnly}><Icon name='Copy' size={14} /> Duplicate</button><button type='button' className='fb-button fb-button--danger-quiet fb-button--small' onClick={onRemove} disabled={readOnly}><Icon name='Trash2' size={14} /> Delete</button></div><BulkDeleteButton onClick={onBulkDelete} disabled={bulkDisabled} /></div>
  }
  const isChoice = ['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'dropdown', 'score'].includes(field.type)
  const repeatableSupported = !['section', 'multiColumnRow', 'newClaim', 'hidden', 'calculated', 'statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(field.type)
  const showPlaceholder = ['shortText', 'longText', 'email', 'phone', 'address', 'zipCode', 'usState', 'date', 'dateOfBirth', 'dateTime', 'time', 'number', 'dropdown', 'icd10Code', ...VITAL_TYPES].includes(field.type)
  const placeholderDefault = field.type === 'zipCode' ? '12345' : field.type === 'usState' ? 'Search or select a US state' : field.type === 'email' ? 'name@example.com' : field.type === 'phone' ? '(555) 555-0123' : isVitalType(field.type) ? (VITAL_CONFIG[field.type]?.placeholderByUnit[vitalUnit(field)] || 'Enter a value') : field.type === 'dropdown' ? 'Select an option' : 'Enter your answer'
  return <div className='fb-settings-panel'><div className='fb-panel-heading'><div><span className='fb-panel-kicker'>FIELD SETTINGS</span><h2>{FIELD_TYPE_LABELS[field.type]}</h2></div><button type='button' className='fb-icon-button fb-icon-button--small' onClick={onClose} aria-label='Close field settings'><Icon name='X' size={15} /></button></div><div className='fb-settings-scroll'>{fieldIndex >= 0 && fieldCount > 0 ? <div className='fb-settings-order'><label className='fb-form-label'>Field order<select className='fb-input' value={fieldIndex + 1} onChange={event => onOrderChange(field.id, Number(event.target.value) - 1)} aria-label={`Field order for ${field.label}`}>{Array.from({ length: fieldCount }, (_, order) => <option key={order + 1} value={order + 1}>Position {order + 1}</option>)}</select></label><span>Use the order selector or drag the handle to arrange this form.</span></div> : <div className='fb-nested-field-note'><Icon name='Columns' size={14} /><span>This field is inside a multi-column row. Use the row header to change columns or move the row.</span></div>}{parentField?.type === 'multiColumnRow' && <FieldTypePicker goalMode={goalMode} field={field} search={typeSearch} onSearch={setTypeSearch} onChange={onTypeChange} />}<label className='fb-form-label'>Question label<input className='fb-input' value={field.label} onChange={event => onUpdate({ label: event.target.value })} /></label><label className='fb-form-label'>Field key<div className='fb-input-with-prefix'><span>item.</span><input className='fb-input' value={field.key} onChange={event => onUpdate({ key: slugify(event.target.value) })} /></div><small>{goalMode ? 'Used to identify this answer.' : 'Used in QuestionnaireResponse and integrations.'}</small></label><label className='fb-form-label'>Helper text<textarea className='fb-input fb-textarea' value={field.help || ''} onChange={event => onUpdate({ help: event.target.value })} rows={3} /></label>{field.type === 'consent' && <label className='fb-form-label'>Acknowledgement option text<input className='fb-input' value={field.consentText ?? 'I agree and acknowledge'} onChange={event => onUpdate({ consentText: event.target.value })} placeholder='I agree and acknowledge' /><small>Shown next to the checkbox in Preview and on the consent field.</small></label>}{showPlaceholder && <label className='fb-form-label'>Placeholder text<input className='fb-input' value={field.placeholder || ''} placeholder={placeholderDefault} onChange={event => onUpdate({ placeholder: event.target.value })} /><small>{field.type === 'dropdown' ? 'Shown as the first, empty option in the dropdown.' : 'Shown inside the empty field. Leave blank to use the default.'}</small></label>}<ResponseLimitsSettings field={field} onUpdate={onUpdate} />{field.type === 'zipCode' && <label className='fb-form-label'>ZIP length<select className='fb-input' value={field.zipLength || '5'} onChange={event => { const len = event.target.value; onUpdate({ zipLength: len, maxLength: len === 'any' ? 20 : Number(len), validation: len === '5' ? 'US ZIP code · exactly 5 digits' : len === '9' ? 'US ZIP code · 5 or 9 digits (ZIP+4)' : `US ZIP code · up to ${len} digits` }) }}><option value='5'>5 digits</option><option value='9'>9 digits (ZIP+4)</option><option value='any'>Any length</option></select><small>Choose how many digits the ZIP code field accepts.</small></label>}{isVitalType(field.type) && <VitalSettings field={field} onUpdate={onUpdate} />}<div className='fb-setting-divider' /><label className='fb-switch-row'><span><strong>Required response</strong><small>Patients must answer before continuing.</small></span><input type='checkbox' checked={Boolean(field.required)} onChange={event => onUpdate({ required: event.target.checked })} /><i /></label>{repeatableSupported && <label className='fb-switch-row'><span><strong>Allow multiple entries (+/−)</strong><small>Let respondents add or remove another answer for this question.</small></span><input type='checkbox' checked={Boolean(field.repeatable)} disabled={readOnly} onChange={event => onUpdate({ repeatable: event.target.checked })} /><i /></label>}{isChoice && <ChoiceEditor field={field} onUpdate={onUpdate} />}{['bodyDiagram', 'table', 'repeatGroup', 'calculated', 'hidden'].includes(field.type) && <AdvancedFieldSettings goalMode={goalMode} field={field} allFields={allFields} onUpdate={onUpdate} onNotify={onNotify} />}{field.type === 'signature' && !goalMode && <div className='fb-advanced-field-settings'><label className='fb-form-label'>Signature method<select className='fb-input' value={field.signatureMethod || 'both'} onChange={event => onUpdate({ signatureMethod: event.target.value })}><option value='both'>Let respondent choose</option><option value='draw'>Draw signature</option><option value='credentials'>Username and password</option></select><small>Preview only. Real authentication and legal e-signatures require a secure backend integration.</small></label></div>}<div className='fb-setting-divider' />{!goalMode && <><div className='fb-settings-section'><div className='fb-settings-section__heading'><span>FHIR mapping</span><button type='button' className='fb-link-button' onClick={() => onNotify('FHIR mapping picker opened')}>Browse codes</button></div><label className='fb-form-label fb-form-label--small'>Target<select className='fb-input' value={field.mapping || ''} onChange={event => onUpdate({ mapping: event.target.value })}><option value=''>No mapping</option><option value='Patient.name'>Patient.name</option><option value='Patient.birthDate'>Patient.birthDate</option><option value={`Patient.extension[${field.key}]`}>Patient.extension[{field.key}]</option><option value={`QuestionnaireResponse.item[${field.key}]`}>QuestionnaireResponse.item[{field.key}]</option></select></label><div className='fb-mapping-status'><Icon name='CheckCircle' size={14} /> Valid FHIR path</div></div></>}<div className='fb-settings-section'><div className='fb-settings-section__heading'><span>Conditional logic</span><span className='fb-muted-label'>{logicRuleCount ? `${logicRuleCount} rule${logicRuleCount === 1 ? '' : 's'}` : 'None'}</span></div><button type='button' className='fb-secondary-action' disabled={readOnly} onClick={onConfigureLogic}><Icon name='GitBranch' size={14} /> {logicRuleCount ? 'Edit show/hide rules' : 'Set up show/hide rule'} <Icon name='ChevronRight' size={13} /></button><small>Example: when a checkbox option is selected, show this question.</small></div>{field.validation && <div className='fb-validation-note'><Icon name='CheckCircle' size={14} /><span><strong>Validation</strong>{field.validation}</span></div>}</div><div className='fb-settings-actions'><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={onDuplicate} disabled={fieldIndex < 0} title={fieldIndex < 0 ? 'Duplicate the entire row using its header' : undefined}><Icon name='Copy' size={14} /> Duplicate</button><button type='button' className='fb-button fb-button--danger-quiet fb-button--small' onClick={onRemove}><Icon name='Trash2' size={14} /> Delete</button></div><BulkDeleteButton onClick={onBulkDelete} disabled={bulkDisabled} /></div>
}

function ResponseLimitsSettings({ field, onUpdate }) {
  const limits = responseLimitsFor(field)
  if (!limits) return null
  const title = limits.unit === 'digits' ? 'Answer digit limits' : 'Answer length limits'
  const unitLabel = limits.unit === 'digits' ? 'digits' : 'characters'
  const hasInvalidRange = limits.minLength > limits.maxLength
  return <div className='fb-settings-section fb-response-limits'>
    <div className='fb-settings-section__heading'><span>{title}</span><span className='fb-muted-label'>Max {limits.hardMax} {unitLabel}</span></div>
    <div className='fb-form-grid-2'>
      <label className='fb-form-label'>Minimum {unitLabel}<input className='fb-input' type='number' min='0' max={limits.hardMax} step='1' value={limits.minLength} onChange={event => onUpdate({ minLength: Math.max(0, Math.min(limits.hardMax, Number(event.target.value) || 0)) })} /></label>
      <label className='fb-form-label'>Maximum {unitLabel}<input className='fb-input' type='number' min='1' max={limits.hardMax} step='1' value={limits.maxLength} onChange={event => onUpdate({ maxLength: Math.max(1, Math.min(limits.hardMax, Number(event.target.value) || 1)) })} /></label>
    </div>
    {field.type === 'phone' && <small>Phone numbers are limited by digit count; spaces, +, parentheses and dashes don’t count.</small>}
    {hasInvalidRange && <p className='fb-config-warning' role='alert'>Minimum {unitLabel} can’t exceed maximum {unitLabel}.</p>}
    <small>Responses outside these limits are blocked in Preview and before submission.</small>
  </div>
}

function FieldTypePicker({ goalMode = false, field, search, onSearch, onChange }) {
  const [open, setOpen] = useState(false)
  const available = FIELD_LIBRARY.filter(item => item.type !== 'displayText' && (!goalMode || !['newClaim','statusPrinted','statusFiled','statusReady','statusInactive','statusAuditReady','statusLocked'].includes(item.type)) && !['multiColumnRow', 'section', 'newClaim', 'vitalBloodPressure', 'medicineSection', 'diagnosisSection', 'formulaBmi', 'formulaMap', 'formulaPulsePressure', 'formulaBsa', 'formulaTempFToC', 'formulaTempCToF', 'formulaKgToLb', 'formulaLbToKg'].includes(item.type) && `${item.label} ${item.description} ${item.group} ${item.type}`.toLowerCase().includes(search.trim().toLowerCase()))
  const current = FIELD_LIBRARY.find(item => item.type === field.type)
  const close = () => { setOpen(false); onSearch('') }
  return <div className='fb-column-type-picker' onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
    <span className='fb-form-label' id={`field-type-label-${field.id}`}>Field type</span>
    <div className='fb-type-dropdown'>
      <button type='button' className='fb-input fb-type-dropdown__trigger' aria-labelledby={`field-type-label-${field.id}`} aria-expanded={open} aria-controls={`field-type-options-${field.id}`} onClick={() => open ? close() : setOpen(true)}>
        <span>{current?.label || field.type}</span><Icon name='ChevronDown' size={14} />
      </button>
      {open && <div className='fb-type-dropdown__menu' id={`field-type-options-${field.id}`}>
        <label className='fb-type-dropdown__search'><span className='visually-hidden'>Search field types</span><Icon name='Search' size={14} /><input autoFocus type='search' value={search} onChange={event => onSearch(event.target.value)} placeholder='Search field types' /></label>
        <div className='fb-type-dropdown__options' aria-label='Available field types'>
          {available.map(item => <button type='button' key={item.type} className={`fb-type-dropdown__option ${item.type === field.type ? 'is-selected' : ''}`} onClick={() => { onChange(item.type); close() }}><span><strong>{item.label}</strong><small>{item.group}</small></span>{item.type === field.type && <Icon name='Check' size={14} />}</button>)}
          {!available.length && <p className='fb-type-dropdown__empty'>No matching field types.</p>}
        </div>
      </div>}
    </div>
    <small>Choose a field type for this column. Changing type resets type-specific settings.</small>
  </div>
}

function ChoiceEditor({ field, onUpdate }) {
  const options = field.options || []
  const scores = Array.isArray(field.optionScores) ? field.optionScores : options.map(() => 0)
  const multiple = ['multiChoice', 'checkbox'].includes(field.type)
  const scoringEnabled = Boolean(field.scoreEnabled)
  const updateScore = (index, raw) => {
    const next = [...scores]
    const number = raw === '' ? 0 : Number(raw)
    next[index] = Number.isFinite(number) ? number : 0
    onUpdate({ optionScores: next })
  }
  return <div className='fb-choice-editor'>
    <div className='fb-settings-section__heading'><span>Answer options</span><span className='fb-muted-label'>{options.length} options</span></div>
    <p className='fb-choice-editor__hint'>{multiple ? 'Checkboxes allow multiple selections.' : 'Only one option can be selected.'}</p>
    {options.map((option, index) => <div className='fb-option-row' key={`${field.id}-${index}`}><span className='fb-option-marker'>{multiple ? <Icon name='Square' size={13} /> : <Icon name='Circle' size={13} />}</span><input className='fb-input' aria-label={`Answer option ${index + 1}`} value={option} onChange={event => { const next = [...options]; next[index] = event.target.value; onUpdate({ options: next }) }} />{scoringEnabled && <input className='fb-input' type='number' step='any' aria-label={`Points for option ${index + 1}`} title='Points for this answer' placeholder='0 pts' value={scores[index] ?? 0} onChange={event => updateScore(index, event.target.value)} style={{ width: 78, flex: '0 0 78px', textAlign: 'right' }} />}<button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Remove option ${index + 1}`} onClick={() => onUpdate({ options: options.filter((_, optionIndex) => optionIndex !== index), optionScores: scores.filter((_, scoreIndex) => scoreIndex !== index) })}><Icon name='X' size={13} /></button></div>)}
    <button type='button' className='fb-link-button fb-link-button--add' onClick={() => onUpdate({ options: [...options, `Option ${options.length + 1}`], optionScores: [...scores, 0] })}><Icon name='Plus' size={13} /> Add option</button>
    <label className='fb-switch-row' style={{ marginTop: 14 }}><span><strong>Score this question's answers</strong><small>Turn on to assign points to options. Selected points appear in Preview.</small></span><input type='checkbox' checked={scoringEnabled} onChange={event => onUpdate({ scoreEnabled: event.target.checked, optionScores: scores.length === options.length ? scores : options.map((_, index) => scores[index] ?? 0) })} /><i /></label>
    {field.type !== 'dropdown' && <label className='fb-form-label fb-choice-editor__layout'>Option layout<select className='fb-input' value={getChoiceLayout(field)} onChange={event => onUpdate({ choiceLayout: event.target.value })}><option value='horizontal'>One row (horizontal)</option><option value='vertical'>Stacked (vertical)</option></select><small>On a narrow screen, one row can scroll sideways.</small></label>}
  </div>
}

function TableCellTypePicker({ goalMode = false, value, onChange, columnLabel, fieldId, columnIndex }) {
  const [query, setQuery] = useState('')
  const inputId = `table-cell-type-${fieldId}-${columnIndex}`
  const selected = FIELD_LIBRARY.find(item => item.type === value) || FIELD_LIBRARY.find(item => item.type === 'shortText')
  const normalizedQuery = query.trim().toLowerCase()
  const matches = normalizedQuery ? FIELD_LIBRARY.filter(item => (!goalMode || !['signature','newClaim','statusPrinted','statusFiled','statusReady','statusInactive','statusAuditReady','statusLocked'].includes(item.type)) && `${item.label} ${item.type} ${item.group} ${item.description}`.toLowerCase().includes(normalizedQuery)) : []
  const searchWrapStyle = { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, height: 38, boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: 8, padding: '0 10px', color: '#64748b', background: '#fff' }
  const inputStyle = { flex: '1 1 auto', width: '100%', minWidth: 0, height: 34, border: 0, outline: 0, padding: 0, color: '#1f2937', background: 'transparent', font: 'inherit', fontSize: 12, boxShadow: 'none' }
  return <div className='fb-table-cell-type-picker' style={{ display: 'grid', flex: '1 1 0', minWidth: 0, gap: 5 }}>
    <label className='fb-form-label fb-form-label--small' htmlFor={inputId} style={{ display: 'block', margin: 0, fontSize: 11, fontWeight: 700 }}>Cell type</label>
    <div className='fb-table-cell-type-picker__search' style={searchWrapStyle}><Icon name='Search' size={14} /><input id={inputId} className='fb-input' style={inputStyle} type='search' autoComplete='off' aria-label={`Search cell field types for ${columnLabel}`} placeholder='Type to search field types' value={query} onKeyDown={event => { if (event.key === 'Escape') setQuery('') }} onChange={event => setQuery(event.target.value)} /></div>
    <div aria-live='polite' style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0, border: '1px solid #cfe4de', borderRadius: 7, padding: '6px 8px', color: '#205b4d', background: '#f1faf6', fontSize: 10 }}><span>Selected type</span><strong style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '70%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Icon name='CheckCircle' size={12} />{selected?.label || 'Short text'}</strong></div>
    {!normalizedQuery && <small className='fb-table-cell-type-picker__hint' style={{ color: '#65777b', fontSize: 10, lineHeight: 1.35 }}>Type a letter or field name to show matches.</small>}
    {normalizedQuery && <div className='fb-table-cell-type-picker__results' role='listbox' aria-label={`Matching field types for ${columnLabel}`} style={{ display: 'grid', maxHeight: 220, overflowY: 'auto', border: '1px solid #d6dfe3', borderRadius: 8, padding: 4, background: '#fff', boxShadow: '0 7px 18px rgba(22,48,55,.1)' }}>
      {matches.length ? matches.map(item => <button type='button' role='option' aria-selected={item.type === value} className={`fb-table-cell-type-picker__option ${item.type === value ? 'is-selected' : ''}`} key={item.type} onClick={() => { onChange(item.type); setQuery('') }} style={{ appearance: 'none', display: 'flex', alignItems: 'center', width: '100%', minHeight: 38, boxSizing: 'border-box', gap: 9, border: 0, borderRadius: 6, padding: '6px 8px', color: '#263241', background: item.type === value ? '#edf8f4' : '#fff', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}><span className='fb-table-cell-type-picker__icon' style={{ display: 'grid', placeItems: 'center', flex: '0 0 26px', width: 26, height: 26, borderRadius: 6, color: '#0c756d', background: '#eff8f6' }}><Icon name={item.icon || 'Circle'} size={14} /></span><span style={{ display: 'grid', flex: '1 1 auto', minWidth: 0, gap: 2 }}><strong style={{ color: '#263241', fontSize: 11, lineHeight: 1.2 }}>{item.label}</strong><small style={{ color: '#65777b', fontSize: 9, lineHeight: 1.2 }}>{item.group}</small></span>{item.type === value && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#17634f', fontSize: 9, fontWeight: 700 }}><Icon name='Check' size={13} /> Selected</span>}</button>) : <div className='fb-table-cell-type-picker__empty' style={{ padding: 10, color: '#65777b', fontSize: 11 }}>No field types match “{query}”.</div>}
    </div>}
  </div>
}

const tableCellField = (type, id, label, settings = {}) => {
  const choiceTypes = ['singleChoice', 'radio', 'multiChoice', 'score', 'dropdown', 'yesNo']
  const renderType = type === 'checkbox' ? 'tableCheckbox' : type
  return {
    id, type: renderType, label, help: '', required: false,
    options: type === 'yesNo' ? ['Yes', 'No'] : choiceTypes.includes(type) ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
    optionScores: choiceTypes.includes(type) ? [0, 0, 0] : undefined,
    choiceLayout: 'vertical',
    multiple: type === 'multiChoice',
    consentText: 'I agree and acknowledge',
    zipLength: '5',
    bodyAreas: ['Head', 'Neck', 'Chest', 'Abdomen', 'Back', 'Left arm', 'Right arm', 'Left leg', 'Right leg'],
    columns: type === 'table' ? ['Item', 'Value'] : undefined,
    rows: type === 'table' ? ['Entry'] : undefined,
    maxItems: 5,
    repeatLabel: 'Add another',
    unit: VITAL_CONFIG[type]?.defaultUnit || '',
    referenceLow: undefined,
    referenceHigh: undefined,
    resultUnit: '',
    calculation: '',
    ...settings,
    id, type: renderType, label, required: false,
  }
}

const tableCellOptions = (type, settings = {}) => tableCellField(type, 'table-score-options', 'Cell answer', settings).options || []
const defaultTableColumnOptionScores = (type, settings = {}) => tableCellOptions(type, settings).map(option => type === 'yesNo' ? (option === 'Yes' ? 1 : 0) : type === 'multiChoice' ? 1 : 0)
const defaultTableColumnScore = type => ['checkbox', 'consent', 'statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(type) ? 1 : 0
const calculateTableScore = (field, value) => {
  const cells = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const columns = (field.columns || []).slice(1)
  const rows = field.rows || []
  const columnTypes = field.tableColumnTypes || []
  const columnPoints = field.tableColumnScores || []
  const optionPoints = field.tableColumnOptionScores || []
  return rows.reduce((total, _row, rowIndex) => total + columns.reduce((rowTotal, _column, columnIndex) => {
    const columnIndexWithLabel = columnIndex + 1
    const type = columnTypes[columnIndexWithLabel] || 'shortText'
    const cell = cells[`${rowIndex}:${columnIndex}`]
    if (type === 'checkbox' || ['consent', 'statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(type)) {
      return rowTotal + (cell === true ? Number(columnPoints[columnIndexWithLabel] ?? defaultTableColumnScore(type)) || 0 : 0)
    }
    const options = tableCellOptions(type, field.tableColumnSettings?.[columnIndexWithLabel])
    if (options.length) {
      const selected = Array.isArray(cell) ? cell : [cell]
      return rowTotal + selected.reduce((cellTotal, answer) => {
        const answerIndex = options.findIndex(option => String(option) === String(answer))
        if (answerIndex < 0) return cellTotal
        const points = Number(optionPoints[columnIndexWithLabel]?.[answerIndex] ?? defaultTableColumnOptionScores(type, field.tableColumnSettings?.[columnIndexWithLabel])[answerIndex] ?? 0)
        return cellTotal + (Number.isFinite(points) ? points : 0)
      }, 0)
    }
    const answered = cell !== null && cell !== undefined && cell !== '' && cell !== false && !(Array.isArray(cell) && cell.length === 0)
    if (!answered) return rowTotal
    const points = Number(columnPoints[columnIndexWithLabel] ?? defaultTableColumnScore(type))
    return rowTotal + (Number.isFinite(points) ? points : 0)
  }, 0), 0)
}

function TableColumnSettings({ type, settings, options, onUpdate, onOptionsChange }) {
  const editableChoices = ['dropdown', 'radio', 'singleChoice', 'multiChoice', 'score', 'yesNo'].includes(type)
  return <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
    {editableChoices && <div className='fb-table-cell-answer-options' style={{ display: 'grid', gap: 8, width: '100%', minWidth: 0, padding: '10px 0', borderTop: '1px solid #ded6d0' }}><strong style={{ display: 'block', fontSize: 12 }}>{type === 'dropdown' ? 'Dropdown options' : 'Answer options'}</strong><small style={{ display: 'block', fontSize: 11, color: '#64748b' }}>Enter the choices patients can select in this column.</small>{options.map((option, index) => <div className='fb-option-row' style={{ display: 'flex', gap: 6, width: '100%', minWidth: 0 }} key={index}><input className='fb-input' style={{ flex: '1 1 0', width: 0, minWidth: 0 }} placeholder={`Option ${index + 1}`} aria-label={`Answer option ${index + 1}`} value={option} onChange={event => onOptionsChange(options.map((value, n) => n === index ? event.target.value : value))} /><button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={options.length <= 1} aria-label={`Remove answer option ${index + 1}`} onClick={() => onOptionsChange(options.filter((_, n) => n !== index), index)}><Icon name='X' size={13} /></button></div>)}<button type='button' className='fb-link-button fb-link-button--add' onClick={() => onOptionsChange([...options, `Option ${options.length + 1}`])}><Icon name='Plus' size={13} /> Add option</button></div>}
    {['radio', 'singleChoice', 'multiChoice', 'yesNo', 'score'].includes(type) && <label className='fb-form-label'>Options layout<select className='fb-input' value={settings.choiceLayout || 'vertical'} onChange={event => onUpdate({ choiceLayout: event.target.value })}><option value='vertical'>Vertical</option><option value='horizontal'>Horizontal</option></select></label>}
    {['shortText', 'longText', 'number', 'email', 'phone', 'url', 'dropdown'].includes(type) && <label className='fb-form-label'>Placeholder<input className='fb-input' value={settings.placeholder || ''} onChange={event => onUpdate({ placeholder: event.target.value })} /></label>}
    {['shortText', 'longText'].includes(type) && <label className='fb-form-label'>Maximum length<input className='fb-input' type='number' min='1' value={settings.maxLength ?? ''} onChange={event => onUpdate({ maxLength: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>}
    {type === 'consent' && <label className='fb-form-label'>Consent text<input className='fb-input' value={settings.consentText ?? 'I agree and acknowledge'} onChange={event => onUpdate({ consentText: event.target.value })} /></label>}
    {['bodyDiagram', 'repeatGroup', 'calculated', 'table'].includes(type) && <AdvancedFieldSettings field={tableCellField(type, 'column-settings', 'Cell', settings)} onUpdate={onUpdate} onNotify={() => {}} />}
  </div>
}

function TableSettings({ goalMode = false, field, onUpdate }) {
  const columns = field.columns?.length ? field.columns : ['Item', 'Answer']
  const rows = field.rows || []
  const tableScoreEnabled = Boolean(field.tableScoreEnabled)
  const types = columns.map((_, i) => {
    const savedType = field.tableColumnTypes?.[i]
    return !savedType || savedType === 'text' ? 'shortText' : savedType
  })
  const updateCellSettings = (index, patch) => {
    const next = columns.map((_, i) => ({ ...(field.tableColumnSettings?.[i] || {}) }))
    next[index] = { ...next[index], ...patch }
    onUpdate({ tableColumnSettings: next })
  }
  const updateColumn = (index, value) => onUpdate({ columns: columns.map((item, i) => i === index ? value : item) })
  const updateRow = (index, value) => onUpdate({ rows: rows.map((item, i) => i === index ? value : item) })
  const updateColumnType = (index, type) => {
    const nextTypes = types.map((current, i) => i === index ? type : current)
    const tableColumnScores = columns.map((_, i) => Number(i === index ? defaultTableColumnScore(type) : field.tableColumnScores?.[i] ?? defaultTableColumnScore(nextTypes[i])))
    const tableColumnOptionScores = columns.map((_, i) => {
      const defaults = defaultTableColumnOptionScores(nextTypes[i], field.tableColumnSettings?.[i])
      return defaults.map((score, optionIndex) => Number(i === index ? score : field.tableColumnOptionScores?.[i]?.[optionIndex] ?? score))
    })
    onUpdate({ tableColumnTypes: nextTypes, ...(tableScoreEnabled ? { tableColumnScores, tableColumnOptionScores } : {}) })
  }
  const updateColumnScore = (index, raw) => {
    const next = columns.map((_, i) => Number(field.tableColumnScores?.[i] ?? defaultTableColumnScore(types[i])))
    const parsed = raw === '' ? 0 : Number(raw)
    next[index] = Number.isFinite(parsed) ? parsed : 0
    onUpdate({ tableColumnScores: next })
  }
  const updateOptionScore = (columnIndex, optionIndex, raw) => {
    const next = columns.map((_, i) => {
      const defaults = defaultTableColumnOptionScores(types[i], field.tableColumnSettings?.[i])
      return defaults.map((score, n) => Number(field.tableColumnOptionScores?.[i]?.[n] ?? score))
    })
    const parsed = raw === '' ? 0 : Number(raw)
    next[columnIndex][optionIndex] = Number.isFinite(parsed) ? parsed : 0
    onUpdate({ tableColumnOptionScores: next })
  }
  const toggleTableScoring = enabled => {
    const tableColumnScores = columns.map((_, i) => Number(field.tableColumnScores?.[i] ?? defaultTableColumnScore(types[i])))
    const tableColumnOptionScores = columns.map((_, i) => {
      const defaults = defaultTableColumnOptionScores(types[i], field.tableColumnSettings?.[i])
      return defaults.map((score, optionIndex) => Number(field.tableColumnOptionScores?.[i]?.[optionIndex] ?? score))
    })
    onUpdate({ tableScoreEnabled: enabled, tableColumnScores, tableColumnOptionScores })
  }
  return <div className='fb-advanced-field-settings fb-table-settings'>
    <div className='fb-settings-section__heading'><span>Table setup</span><span className='fb-muted-label'>{rows.length} rows · {columns.length} columns</span></div>
    <p>First column contains row names. Add and edit each column and row below.</p>
    <label className='fb-switch-row' style={{ margin: '10px 0 12px' }}><span><strong>Score table answers</strong><small>Show a total score at the end of this table in Preview.</small></span><input type='checkbox' checked={tableScoreEnabled} onChange={event => toggleTableScoring(event.target.checked)} /><i /></label>
    <strong className='fb-table-settings__label'>Columns</strong>
    {columns.map((col, i) => {
      const options = i > 0 ? tableCellOptions(types[i], field.tableColumnSettings?.[i]) : []
      const columnScores = field.tableColumnOptionScores?.[i] || defaultTableColumnOptionScores(types[i], field.tableColumnSettings?.[i])
      return <div className='fb-table-settings__item' key={i}>
        <label className='fb-form-label fb-form-label--small'>{i === 0 ? 'Row label heading' : `Column ${i + 1}`}<input className='fb-input' aria-label={`Column ${i + 1} name`} value={col} onChange={event => updateColumn(i, event.target.value)} /></label>
        {i > 0 && <div className='fb-table-settings__controls'><TableCellTypePicker goalMode={goalMode} columnLabel={`Column ${i + 1}`} fieldId={field.id} columnIndex={i} value={types[i]} onChange={type => updateColumnType(i, type)} /><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Remove column ${i + 1}`} disabled={columns.length <= 2} onClick={() => { if (window.confirm(`Remove column “${col}”?`)) onUpdate({ columns: columns.filter((_, n) => n !== i), tableColumnTypes: types.filter((_, n) => n !== i), tableColumnSettings: columns.filter((_, n) => n !== i).map((_, n) => field.tableColumnSettings?.[n >= i ? n + 1 : n] || {}), tableColumnScores: field.tableColumnScores?.filter((_, n) => n !== i), tableColumnOptionScores: field.tableColumnOptionScores?.filter((_, n) => n !== i) }) }}><Icon name='Trash2' size={14} /></button></div>}
        {i > 0 && <TableColumnSettings type={types[i]} settings={field.tableColumnSettings?.[i] || {}} options={options} onUpdate={patch => updateCellSettings(i, patch)} onOptionsChange={(nextOptions, removedIndex) => {
          const nextSettings = columns.map((_, n) => ({ ...(field.tableColumnSettings?.[n] || {}) }))
          nextSettings[i] = { ...nextSettings[i], options: nextOptions }
          const nextScores = columns.map((_, n) => [...(field.tableColumnOptionScores?.[n] || defaultTableColumnOptionScores(types[n], field.tableColumnSettings?.[n]))])
          nextScores[i] = removedIndex === undefined ? nextOptions.map((_, n) => nextScores[i][n] ?? 0) : nextScores[i].filter((_, n) => n !== removedIndex)
          onUpdate({ tableColumnSettings: nextSettings, tableColumnOptionScores: nextScores })
        }} />}
        {tableScoreEnabled && i > 0 && (options.length ? <div className='fb-table-column-score-options'><strong>Points by answer</strong>{options.map((option, optionIndex) => <label key={optionIndex}><span>{option}</span><input className='fb-input' type='number' step='any' aria-label={`Points for ${option} in column ${i + 1}`} value={columnScores[optionIndex] ?? 0} onChange={event => updateOptionScore(i, optionIndex, event.target.value)} /></label>)}</div> : <label className='fb-form-label fb-form-label--small fb-table-column-score'><span>{types[i] === 'checkbox' || types[i] === 'consent' || types[i].startsWith('status') ? 'Points when checked' : 'Points when answered'}</span><input className='fb-input' type='number' step='any' value={field.tableColumnScores?.[i] ?? defaultTableColumnScore(types[i])} aria-label={`Points for column ${i + 1}`} onChange={event => updateColumnScore(i, event.target.value)} /></label>)}
      </div>
    })}
    <button type='button' className='fb-link-button fb-link-button--add' onClick={() => { const nextTypes = [...types, 'shortText']; onUpdate({ columns: [...columns, `Column ${columns.length + 1}`], tableColumnTypes: nextTypes, ...(tableScoreEnabled ? { tableColumnScores: [...columns.map((_, i) => Number(field.tableColumnScores?.[i] ?? defaultTableColumnScore(types[i]))), 0], tableColumnOptionScores: [...columns.map((_, i) => field.tableColumnOptionScores?.[i] || defaultTableColumnOptionScores(types[i], field.tableColumnSettings?.[i])), []] } : {}) }) }}><Icon name='Plus' size={13} /> Add column</button>
    <strong className='fb-table-settings__label'>Rows</strong>
    {rows.map((row, i) => <div className='fb-option-row' key={i}><input className='fb-input' aria-label={`Row ${i + 1} name`} value={row} onChange={event => updateRow(i, event.target.value)} /><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Remove row ${i + 1}`} onClick={() => { if (window.confirm(`Remove row “${row}”?`)) onUpdate({ rows: rows.filter((_, n) => n !== i) }) }}><Icon name='X' size={13} /></button></div>)}
    <button type='button' className='fb-link-button fb-link-button--add' onClick={() => onUpdate({ rows: [...rows, `Row ${rows.length + 1}`] })}><Icon name='Plus' size={13} /> Add row</button>
  </div>
}

function AdvancedFieldSettings({ goalMode = false, field, allFields = [], onUpdate, onNotify }) {
  if (field.type === 'bodyDiagram') return <div className='fb-advanced-field-settings'><div className='fb-settings-section__heading'><span>Body diagram</span><button type='button' className='fb-link-button' onClick={() => onNotify('Body diagram library opened')}>Configure</button></div><label className='fb-form-label fb-form-label--small'>View<select className='fb-input' value={field.view || 'whole'} onChange={event => onUpdate({ view: event.target.value })}><option value='whole'>Whole body</option><option value='anterior'>Front / anterior</option><option value='posterior'>Back / posterior</option></select></label><label className='fb-switch-row'><span><strong>Allow multiple locations</strong><small>Patients can mark more than one area.</small></span><input type='checkbox' checked={Boolean(field.multiple)} onChange={event => onUpdate({ multiple: event.target.checked })} /><i /></label></div>
  if (field.type === 'table') return <TableSettings goalMode={goalMode} field={field} onUpdate={onUpdate} />
  if (field.type === 'repeatGroup') return <div className='fb-advanced-field-settings'><div className='fb-settings-section__heading'><span>Repeat behavior</span><span className='fb-muted-label'>Nested group</span></div><label className='fb-form-label fb-form-label--small'>Add-item label<input className='fb-input' value={field.repeatLabel || ''} onChange={event => onUpdate({ repeatLabel: event.target.value })} /></label><div className='fb-form-grid-2'><label className='fb-form-label fb-form-label--small'>Minimum<input className='fb-input' type='number' min='0' value={field.minItems ?? 0} onChange={event => onUpdate({ minItems: Number(event.target.value) })} /></label><label className='fb-form-label fb-form-label--small'>Maximum<input className='fb-input' type='number' min='1' value={field.maxItems ?? 5} onChange={event => onUpdate({ maxItems: Number(event.target.value) })} /></label></div></div>
  if (field.type === 'calculated') return <CalculatedSettings field={field} allFields={allFields} onUpdate={onUpdate} />
  return <div className='fb-advanced-field-settings'><div className='fb-settings-section__heading'><span>Workflow value</span><span className='fb-muted-label'>Not visible to patients</span></div><label className='fb-form-label fb-form-label--small'>Default value<input className='fb-input' value={field.value || ''} onChange={event => onUpdate({ value: event.target.value })} /></label></div>
}

function SurfaceHeader({ eyebrow, title, description, action, actionLabel = 'Add item', actionIcon = 'Plus' }) {
  return <div className='fb-surface-header'><div><span className='fb-panel-kicker'>{eyebrow}</span><h2>{title}</h2><p>{description}</p></div>{action && <button type='button' className='fb-button fb-button--primary' onClick={action}><Icon name={actionIcon} size={15} /> {actionLabel}</button>}</div>
}

function LogicSurface({ form, onUpdateForm, onNotify, readOnly = false }) {
  const rules = form.logicRules || []
  const fields = logicFieldsFor(form.fields)
  const updateRule = (id, patch) => onUpdateForm(current => ({ ...current, logicRules: (current.logicRules || []).map(rule => rule.id === id ? { ...rule, ...patch } : rule) }))
  const addRule = () => {
    onUpdateForm(current => ({ ...current, logicRules: [...(current.logicRules || []), { id: configId('rule'), sourceFieldId: '', operator: 'is', value: '', action: 'show', targetFieldId: '', enabled: true }] }))
    onNotify('Rule added. Configure it, then save or publish the form.')
  }
  const removeRule = id => onUpdateForm(current => ({ ...current, logicRules: (current.logicRules || []).filter(rule => rule.id !== id) }))
  const duplicateRule = rule => onUpdateForm(current => ({ ...current, logicRules: [...(current.logicRules || []), { ...rule, id: configId('rule') }] }))
  return <div className='fb-surface'>
    <SurfaceHeader eyebrow='WORKFLOW LOGIC' title='Show or hide questions' description='Choose an answer and the later question it controls. Changes are included when you save or publish.' action={readOnly ? undefined : addRule} actionLabel='Add rule' />
    <div className='fb-inline-callout fb-inline-callout--teal fb-configuration-help'><Icon name='Info' size={15} /><span><strong>Quick setup:</strong> add a rule, choose the checkbox question under “When question”, select the checked option, keep Action as “Show”, then choose the later question to reveal. For multi-select checkboxes, “Answer is” matches when that option is checked. Preview is a local test; the patient app must implement the same rules.</span></div>
    {readOnly && <p className='fb-config-note'>Signed or locked forms are read-only. Clear the Signed or Locked status flag to edit rules.</p>}
    {!rules.length && <p className='fb-config-empty'>No rules yet. Add a rule to control a question’s visibility.</p>}
    <div className='fb-rule-list'>{rules.map((rule, index) => {
      const source = fields.find(field => field.id === rule.sourceFieldId)
      const options = answerOptionsFor(source)
      const sourceIndex = fields.findIndex(field => field.id === rule.sourceFieldId)
      const issue = logicRuleIssue(rule, fields)
      const targetMissing = rule.targetFieldId && !fields.some(field => field.id === rule.targetFieldId && fields.indexOf(field) > sourceIndex)
      return <article className={`fb-rule-card ${rule.enabled ? '' : 'is-disabled'}`} key={rule.id}>
        <div className='fb-rule-card__head'><div className='fb-rule-index'>{String(index + 1).padStart(2, '0')}</div><div><strong>Rule {index + 1}</strong><span>{rule.enabled ? 'Active' : 'Paused'}</span></div>
          <label className='fb-switch fb-switch--small'><input type='checkbox' aria-label={`Enable rule ${index + 1}`} checked={Boolean(rule.enabled)} disabled={readOnly} onChange={event => updateRule(rule.id, { enabled: event.target.checked })} /><i /></label>
          {!readOnly && <><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => duplicateRule(rule)} aria-label={`Duplicate rule ${index + 1}`}><Icon name='Copy' size={14} /> Duplicate</button><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Delete rule ${index + 1}`} onClick={() => removeRule(rule.id)}><Icon name='Trash2' size={14} /></button></>}
        </div>
        <fieldset className='fb-config-fields fb-logic-fields' disabled={readOnly}>
          <label className='fb-form-label'>When question<select className='fb-input' aria-label={`Rule ${index + 1} source question`} value={rule.sourceFieldId || ''} onChange={event => updateRule(rule.id, { sourceFieldId: event.target.value, value: '' })}><option value=''>Select a question</option>{fields.filter(field => LOGIC_SOURCE_TYPES.includes(field.type)).map(field => <option key={field.id} value={field.id}>{field.label}</option>)}{rule.sourceFieldId && (!source || !LOGIC_SOURCE_TYPES.includes(source.type)) && <option value={rule.sourceFieldId}>Missing or unsupported question</option>}</select></label>
          <label className='fb-form-label'>Condition<select className='fb-input' aria-label={`Rule ${index + 1} condition`} value={['is', 'isNot'].includes(rule.operator) ? rule.operator : ''} onChange={event => updateRule(rule.id, { operator: event.target.value })}><option value=''>Select condition</option><option value='is'>Answer is</option><option value='isNot'>Answer is not</option></select></label>
          <label className='fb-form-label'>Answer{options ? <select className='fb-input' aria-label={`Rule ${index + 1} answer`} value={rule.value ?? ''} onChange={event => updateRule(rule.id, { value: event.target.value })}><option value=''>Select an answer</option>{options.map((option, i) => <option key={i} value={option}>{option}</option>)}{rule.value && !options.includes(rule.value) && <option value={rule.value}>Missing answer: {rule.value}</option>}</select> : <input className='fb-input' aria-label={`Rule ${index + 1} answer`} value={rule.value ?? ''} onChange={event => updateRule(rule.id, { value: event.target.value })} placeholder='Enter answer' />}</label>
          <label className='fb-form-label'>Action<select className='fb-input' aria-label={`Rule ${index + 1} action`} value={rule.action || ''} onChange={event => updateRule(rule.id, { action: event.target.value })}><option value=''>Select action</option><option value='show'>Show</option><option value='hide'>Hide</option></select></label>
          <label className='fb-form-label'>Target question<select className='fb-input' aria-label={`Rule ${index + 1} target question`} value={rule.targetFieldId || ''} onChange={event => updateRule(rule.id, { targetFieldId: event.target.value })}><option value=''>Select a later question</option>{fields.filter((field, i) => sourceIndex >= 0 && i > sourceIndex).map(field => <option key={field.id} value={field.id}>{field.label}</option>)}{targetMissing && <option value={rule.targetFieldId}>Missing or earlier question</option>}</select></label>
        </fieldset>
        {issue && <p className='fb-config-warning' role='status'>{rule.enabled ? 'Complete this active rule before publishing: ' : 'Paused rule: '}{issue}</p>}
        {(!rule.sourceFieldId && (rule.when || rule.then)) && <p className='fb-config-note'>Previous rule text: {rule.when || '—'} {rule.operator || ''} {rule.value || ''} → {rule.then || '—'}. Select actual questions to activate it.</p>}
      </article>
    })}</div>
  </div>
}

function ScoringSurface({ form, onUpdateForm, onNotify, readOnly = false }) {
  const items = form.scoreItems || []
  const fields = logicFieldsFor(form.fields)
  const choices = fields.filter(field => CHOICE_FIELD_TYPES.includes(field.type))
  const duplicates = duplicateScoringItems(items)
  const [thresholdsOpen, setThresholdsOpen] = useState(false)
  const thresholds = readScoreThresholds(form)
  const updateScore = (id, patch) => onUpdateForm(current => ({ ...current, scoreItems: (current.scoreItems || []).map(item => item.id === id ? { ...item, ...patch } : item) }))
  const addScore = () => {
    onUpdateForm(current => ({ ...current, scoreItems: [...(current.scoreItems || []), { id: configId('score'), fieldId: '', value: '', label: '', points: 1, category: '' }] }))
    onNotify('Score added. Select a question and answer, then save or publish.')
  }
  const saveThresholds = nextThresholds => {
    if (readOnly) return false
    onUpdateForm(current => ({ ...current, metadata: { ...(current.metadata || {}), scoreThresholds: nextThresholds } }))
    return true
  }
  return <><div className='fb-surface'>
    <SurfaceHeader eyebrow='CLINICAL SCORING' title='Assign points to answers' description='Link each score to a choice question and answer. Changes are included when you save or publish.' action={readOnly ? undefined : addScore} actionLabel='Add score' />
    <div className='fb-scoring-banner'><div className='fb-scoring-banner__icon'><Icon name='BarChart2' size={21} /></div><div><strong>{form.scoringEnabled ? 'Scoring is active for this form' : 'Scoring is currently paused'}</strong><p>Preview calculates test points only. Production scoring requires backend support.</p></div><label className='fb-switch'><input type='checkbox' aria-label='Enable scoring' checked={Boolean(form.scoringEnabled)} disabled={readOnly} onChange={event => { const enabled = event.target.checked; onUpdateForm(current => ({ ...current, scoringEnabled: enabled, metadata: enabled && (!Array.isArray(current.metadata?.scoreThresholds) || !current.metadata.scoreThresholds.length) ? { ...(current.metadata || {}), scoreThresholds: readScoreThresholds(current) } : current.metadata })) }} /><i /></label></div>
    {readOnly && <p className='fb-config-note'>Signed or locked forms are read-only. Clear the Signed or Locked status flag to edit scoring.</p>}
    <div className='fb-score-layout'><div className='fb-table-card'><div className='fb-table-card__head'><div><h3>Response scoring</h3><p>Each question and answer combination can be scored once.</p></div></div>
      {!choices.length && <p className='fb-config-empty'>Add a single- or multiple-choice question in Build before assigning points.</p>}
      {!items.length && <p className='fb-config-empty'>No scores configured yet.</p>}
      <div className='fb-score-config-list'>{items.map((item, index) => {
        const source = fields.find(field => field.id === item.fieldId)
        const options = answerOptionsFor(source) || []
        const issue = scoringItemIssue(item, fields)
        const duplicate = duplicates.has(JSON.stringify([item.fieldId, String(item.value)]))
        return <article className='fb-score-config-card' key={item.id}><div className='fb-score-config-head'><strong>Score {index + 1}</strong>{!readOnly && <button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Delete score ${index + 1}`} onClick={() => onUpdateForm(current => ({ ...current, scoreItems: (current.scoreItems || []).filter(score => score.id !== item.id) }))}><Icon name='Trash2' size={14} /></button>}</div>
          <fieldset className='fb-config-fields fb-score-fields' disabled={readOnly}>
            <label className='fb-form-label'>Question<select className='fb-input' aria-label={`Score ${index + 1} question`} value={item.fieldId || ''} onChange={event => updateScore(item.id, { fieldId: event.target.value, value: '', label: '' })}><option value=''>Select a choice question</option>{choices.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}{item.fieldId && !choices.some(field => field.id === item.fieldId) && <option value={item.fieldId}>Missing question</option>}</select></label>
            <label className='fb-form-label'>Answer<select className='fb-input' aria-label={`Score ${index + 1} answer`} value={item.value ?? ''} onChange={event => updateScore(item.id, { value: event.target.value, label: event.target.value })}><option value=''>Select an answer</option>{options.map((option, i) => <option key={i} value={option}>{option}</option>)}{item.value && !options.includes(item.value) && <option value={item.value}>Missing answer: {item.value}</option>}</select></label>
            <label className='fb-form-label'>Points<input className='fb-input' type='number' step='any' aria-label={`Score ${index + 1} points`} value={item.points ?? ''} onChange={event => updateScore(item.id, { points: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
            <label className='fb-form-label'>Category (optional)<input className='fb-input' aria-label={`Score ${index + 1} category`} value={item.category || ''} onChange={event => updateScore(item.id, { category: event.target.value })} placeholder='Optional' /></label>
          </fieldset>
          {(issue || duplicate) && <p className='fb-config-warning' role='status'>{duplicate ? 'This question and answer already have a score.' : issue}</p>}
          {!item.fieldId && item.label && <p className='fb-config-note'>Previous score label: {item.label}. Select its question and answer to use it.</p>}
        </article>
      })}</div></div>
      <aside className='fb-score-summary'><span className='fb-panel-kicker'>SCORE SUMMARY</span><div className='fb-score-total'><strong>{items.length}</strong><span>configured responses</span></div>{thresholds.map(threshold => <div className='fb-score-level' key={threshold.id}><span className={`fb-score-level__dot fb-score-level__dot--${threshold.tone}`} /><div><strong>{formatScoreRange(threshold)} · {threshold.label}</strong><small>{threshold.description}</small></div></div>)}{!readOnly && <button type='button' className='fb-link-button' onClick={() => setThresholdsOpen(true)}>Edit score thresholds <Icon name='ArrowRight' size={13} /></button>}</aside>
    </div>
    </div>{thresholdsOpen && <ScoreThresholdsModal thresholds={thresholds} onClose={() => setThresholdsOpen(false)} onSave={saveThresholds} onNotify={onNotify} />}</>
}

function ScoreThresholdsModal({ thresholds, onClose, onSave, onNotify }) {
  const [draft, setDraft] = useState(() => thresholds.map(threshold => ({ ...threshold })))
  const [saving, setSaving] = useState(false)

  const updateThreshold = (id, patch) => setDraft(current => current.map(threshold => threshold.id === id ? { ...threshold, ...patch } : threshold))

  const save = async () => {
    const issues = thresholdIssues(draft)
    if (issues.length) {
      onNotify(issues[0])
      return
    }
    setSaving(true)
    try {
      const saved = await onSave(draft.map(threshold => ({
        ...threshold,
        min: Number(threshold.min),
        max: threshold.max === null || threshold.max === '' ? null : Number(threshold.max),
      })))
      if (saved) {
        onNotify('Thresholds updated. Save or publish the form to retain them.')
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return <ModalShell title='Score thresholds' subtitle='Define the score ranges used for care-team routing.' onClose={onClose} wide>
    <div className='fb-modal-form'>
      <div className='fb-inline-callout fb-inline-callout--teal'><Icon name='Info' size={15} /><span>Threshold changes apply to this draft. Save or publish the form to retain them.</span></div>
      <div className='fb-threshold-list'>{draft.map(threshold => <div className='fb-threshold-editor' key={threshold.id}>
        <span className={`fb-score-level__dot fb-score-level__dot--${threshold.tone}`} />
        <div className='fb-threshold-editor__fields'>
          <div className='fb-form-grid-2'>
            <label className='fb-form-label'>Minimum score<input className='fb-input' type='number' value={threshold.min} onChange={event => updateThreshold(threshold.id, { min: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
            <label className='fb-form-label'>Maximum score<input className='fb-input' type='number' value={threshold.max ?? ''} placeholder='No maximum' onChange={event => updateThreshold(threshold.id, { max: event.target.value === '' ? null : Number(event.target.value) })} /></label>
          </div>
          <div className='fb-form-grid-2'>
            <label className='fb-form-label'>Level label<input className='fb-input' value={threshold.label} onChange={event => updateThreshold(threshold.id, { label: event.target.value })} /></label>
            <label className='fb-form-label'>Routing note<input className='fb-input' value={threshold.description} onChange={event => updateThreshold(threshold.id, { description: event.target.value })} /></label>
          </div>
        </div>
      </div>)}</div>
    </div>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={onClose} disabled={saving}>Cancel</button><button type='button' className='fb-button fb-button--primary' onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save thresholds'}</button></div>
  </ModalShell>
}

function MappingSurface({ form, onUpdateForm, onNotify }) {
  const fields = flattenFields(form.fields).filter(field => !['section', 'newClaim'].includes(field.type))
  const mapped = fields.filter(field => field.mapping)
  const mappingErrors = fields.filter(field => field.type !== 'section' && !field.mapping).length
  const validateMapping = () => onNotify(mappingErrors ? `${mappingErrors} field${mappingErrors === 1 ? '' : 's'} still need a FHIR mapping.` : 'All answer fields have a mapping.')
  return <div className='fb-surface'><SurfaceHeader eyebrow='FHIR DATA MAPPING' title='Keep responses useful in the EHR' description='Map every answer to a FHIR Questionnaire or QuestionnaireResponse path before publishing.' action={validateMapping} actionLabel='Validate mapping' actionIcon='CheckCircle' /><div className='fb-fhir-summary'><div className='fb-fhir-summary__identity'><span className='fb-fhir-logo'>fhir</span><div><strong>{form.metadata?.title || form.name}</strong><p>FHIR R4 · Questionnaire</p></div></div><div className='fb-fhir-summary__stats'><div><strong>{mapped.length}/{fields.length}</strong><span>fields mapped</span></div><div><strong>{mappingErrors}</strong><span>errors</span></div><div><strong>—</strong><span>terminology links</span></div></div><span className={`fb-valid-badge ${mappingErrors ? 'fb-valid-badge--warning' : ''}`}><Icon name={mappingErrors ? 'AlertCircle' : 'CheckCircle'} size={14} /> {mappingErrors ? 'Needs attention' : 'Validated'}</span></div><div className='fb-mapping-table'><div className='fb-mapping-table__head'><span>Form field</span><span>FHIR target</span><span>Data type</span><span>Status</span></div>{fields.map(field => <div className='fb-mapping-table__row' key={field.id}><div><span className={`fb-mini-field-icon fb-mini-field-icon--${field.type}`}><Icon name={FIELD_LIBRARY.find(item => item.type === field.type)?.icon || 'Circle'} size={13} /></span><div><strong>{field.label}</strong><small>item.{field.key}</small></div></div><select className='fb-input' value={field.mapping || ''} onChange={event => onUpdateForm(current => ({ ...current, fields: updateFieldTree(current.fields, field.id, { mapping: event.target.value, mappingCode: event.target.value }) }))}><option value=''>No mapping</option><option value='Patient.name'>Patient.name</option><option value='Patient.birthDate'>Patient.birthDate</option><option value={`Patient.extension[${field.key}]`}>Patient.extension[{field.key}]</option><option value={`QuestionnaireResponse.item[${field.key}]`}>QuestionnaireResponse.item[{field.key}]</option></select><span className='fb-type-label'>{['date', 'dateOfBirth'].includes(field.type) ? 'date' : field.type === 'yesNo' ? 'boolean' : field.type === 'number' ? 'integer' : 'string'}</span>{field.mapping ? <span className='fb-mapped-status'><Icon name='CheckCircle' size={13} /> Mapped</span> : <span className='fb-unmapped-status'>Needs mapping</span>}</div>)}</div><div className='fb-mapping-foot'><Icon name='Info' size={14} /><span>Mappings are stored in the Questionnaire definition and used when creating QuestionnaireResponse resources.</span><button type='button' className='fb-link-button' onClick={() => onNotify('FHIR documentation opened')}>FHIR documentation <Icon name='ExternalLink' size={12} /></button></div></div>
}

function DistributionSurface({ form, onUpdateForm, onSaveForm, onNotify }) {
  const metadata = { ...METADATA_DEFAULTS, ...(form.metadata || {}) }
  const update = patch => onUpdateForm(current => ({ ...current, metadata: { ...current.metadata, ...patch } }))
  const [roleDraft, setRoleDraft] = useState('')
  const [route, setRoute] = useState(metadata.afterSubmit || 'inbox')
  const addRole = () => {
    const name = roleDraft.trim()
    if (!name) return
    update({ staffRoles: [...(metadata.staffRoles || []), name] })
    setRoleDraft('')
    onNotify('Role added to staff workspace')
  }
  const removeRole = name => update({ staffRoles: (metadata.staffRoles || []).filter(item => item !== name) })
  const copyLink = () => {
    if (typeof navigator.clipboard?.writeText === 'function') {
      navigator.clipboard.writeText(metadata.canonical || 'https://forms.sanonode.example/form')
      onNotify('Secure link copied to clipboard')
    } else {
      onNotify('Clipboard unavailable in this browser')
    }
  }
  const saveSettings = async () => {
    const nextForm = { ...form, metadata: { ...(form.metadata || {}), afterSubmit: route } }
    const saved = await onSaveForm(nextForm)
    if (saved) onNotify('Distribution settings saved to this draft')
  }

  return (
    <div className='fb-surface'>
      <SurfaceHeader
        eyebrow='DISTRIBUTION & ACCESS'
        title='Meet patients where they are'
        description='Choose who receives this form, how it is delivered and what happens after a response.'
        action={saveSettings}
        actionLabel='Save settings'
      />
      <div className='fb-distribution-grid'>
        <DistributionCard
          icon='Globe'
          title='Patient portal'
          description='Make the form available in the secure patient portal.'
          enabled={metadata.portalDelivery}
          onToggle={value => update({ portalDelivery: value })}
          badge='Recommended'
        >
          <div className='fb-distribution-detail'>
            <span>Delivery timing</span>
            <select className='fb-input' value={metadata.deliveryTiming || 'before'} onChange={event => update({ deliveryTiming: event.target.value })}>
              <option value='before'>Before appointment</option>
              <option value='after'>After appointment</option>
              <option value='demand'>On demand</option>
            </select>
          </div>
          <label className='fb-check-row'>
            <input type='checkbox' checked={metadata.reminderEnabled} onChange={event => update({ reminderEnabled: event.target.checked })} />
            <span>Send a reminder after 24 hours</span>
          </label>
        </DistributionCard>
        <DistributionCard
          icon='Users'
          title='Staff workspace'
          description='Let care teams start or assign the form from the patient chart.'
          enabled={metadata.staffDelivery}
          onToggle={value => update({ staffDelivery: value })}
        >
          <div className='fb-distribution-detail'>
            <span>Available to roles</span>
            <div className='fb-role-chips'>
              {(metadata.staffRoles || ['Care team', 'Front desk']).map(role => (
                <span key={role}>
                  {role}
                  <button type='button' aria-label={`Remove ${role}`} onClick={() => removeRole(role)}>
                    <Icon name='X' size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div className='fb-role-add'>
              <input className='fb-input' value={roleDraft} onChange={event => setRoleDraft(event.target.value)} placeholder='Add a role' />
              <button type='button' className='fb-link-button' onClick={addRole}>
                <Icon name='Plus' size={12} /> Add role
              </button>
            </div>
          </div>
        </DistributionCard>
        <DistributionCard
          icon='Link'
          title='Secure link'
          description='Create a one-time link for a specific patient or appointment.'
          enabled={metadata.publicLink}
          onToggle={value => update({ publicLink: value })}
        >
          <div className='fb-inline-callout fb-inline-callout--amber'>
            <Icon name='Lock' size={15} />
            <span>Links expire after 72 hours and require patient verification.</span>
          </div>
          <button type='button' className='fb-button fb-button--outline fb-button--small' disabled={!metadata.publicLink} onClick={copyLink}>
            <Icon name='Copy' size={13} /> Copy secure link
          </button>
        </DistributionCard>
      </div>
      <div className='fb-after-submit'>
        <div>
          <span className='fb-panel-kicker'>AFTER SUBMISSION</span>
          <h3>Route the response</h3>
          <p>Choose what your practice should do when a completed form arrives.</p>
        </div>
        <div className='fb-route-options'>
          <button type='button' className={`fb-route-option ${route === 'inbox' ? 'is-selected' : ''}`} onClick={() => setRoute('inbox')}>
            <span><Icon name='Inbox' size={16} /></span>
            <strong>Care team inbox</strong>
            <small>Notify the assigned team</small>
            <Icon name={route === 'inbox' ? 'CheckCircle' : 'Circle'} size={15} />
          </button>
          <button type='button' className={`fb-route-option ${route === 'chart' ? 'is-selected' : ''}`} onClick={() => setRoute('chart')}>
            <span><Icon name='FileText' size={16} /></span>
            <strong>Patient chart</strong>
            <small>Attach to the encounter</small>
            <Icon name={route === 'chart' ? 'CheckCircle' : 'Circle'} size={15} />
          </button>
          <button type='button' className={`fb-route-option ${route === 'webhook' ? 'is-selected' : ''}`} onClick={() => setRoute('webhook')}>
            <span><Icon name='Code' size={16} /></span>
            <strong>Integration webhook</strong>
            <small>Send to an approved system</small>
            <Icon name={route === 'webhook' ? 'CheckCircle' : 'Circle'} size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

function DistributionCard({ icon, title, description, enabled, onToggle, badge, children }) {
  return (
    <article className={`fb-distribution-card ${enabled ? 'is-enabled' : ''}`}>
      <div className='fb-distribution-card__head'>
        <span className='fb-distribution-icon'>
          <Icon name={icon} size={18} />
        </span>
        <div>
          <h3>
            {title}
            {badge && <span className='fb-recommended'>{badge}</span>}
          </h3>
          <p>{description}</p>
        </div>
        <label className='fb-switch'>
          <input type='checkbox' checked={enabled} onChange={event => onToggle(event.target.checked)} />
          <i />
        </label>
      </div>
      {enabled && <div className='fb-distribution-card__body'>{children}</div>}
    </article>
  )
}

function SubmissionsSurface({ form, onNotify }) {
  const [selected, setSelected] = useState(null)
  const [fieldKey, setFieldKey] = useState('')
  const [fieldValue, setFieldValue] = useState('')
  const [search, setSearch] = useState({ fieldKey: '', value: '' })
  const [page, setPage] = useState(1)
  const pageSize = 25
  const responseQuery = useLocalFormBuilderResponseSearch(
    form._server?.formId || form.formId,
    form._server?.versionId || form.versionId,
    { ...search, page, pageSize }
  )
  const responses = responseQuery.responses
  const searchableFields = flattenFields(form.fields).filter(field => !['section', 'newClaim'].includes(field.type) && field.key)
  const totalPages = Math.max(1, Math.ceil((responseQuery.total || responses.length) / pageSize))
  const submitSearch = event => {
    event.preventDefault()
    const nextKey = fieldKey.trim()
    if (!nextKey) {
      onNotify('Select a field before searching responses')
      return
    }
    setPage(1)
    setSearch({ fieldKey: nextKey, value: fieldValue })
  }
  const exportCsv = () => {
    const header = 'Response ID,Field,Status,Submitted,Value'
    const rows = responses.map(item => [item.id, item.fieldKey, item.status, item.received, item.value ?? item.score ?? '—'].join(',')).join('\n')
    const blob = new Blob([`${header}\n${rows}`], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(form.name || 'form').toLowerCase().replace(/\s+/g, '-')}-responses.csv`
    link.click()
    URL.revokeObjectURL(url)
    onNotify('CSV export downloaded')
  }
  const openResponse = item => setSelected(item)
  const closeResponse = () => setSelected(null)

  return (
    <div className='fb-surface'>
      <SurfaceHeader
        eyebrow='RESPONSE SEARCH'
        title='Find submitted answers'
        description='Search responses by a stable field key and value. Results contain minimum-necessary metadata.'
        action={exportCsv}
        actionLabel='Export CSV'
      />
      <form className='fb-submission-search' onSubmit={submitSearch}>
        <label className='fb-form-label'>
          Field
          <select className='fb-input' value={fieldKey} onChange={event => setFieldKey(event.target.value)}>
            <option value=''>Select a field</option>
            {searchableFields.map(field => <option key={field.id} value={field.key}>{field.label} ({field.key})</option>)}
          </select>
        </label>
        <label className='fb-form-label'>
          Value
          <input className='fb-input' value={fieldValue} onChange={event => setFieldValue(event.target.value)} placeholder='Stable option/value' />
        </label>
        <button type='submit' className='fb-button fb-button--primary' disabled={!fieldKey.trim() || responseQuery.isLoading}>
          <Icon name='Search' size={14} /> Search
        </button>
      </form>
      <div className='fb-submission-stats'>
        <StatCard icon='Inbox' label='Matching responses' value={responseQuery.total || responses.length} detail='Current search' tone='teal' />
        <StatCard icon='CheckCircle' label='Form completion' value={form.completion == null ? '—' : `${form.completion}%`} detail='Backend aggregate' tone='green' />
        <StatCard icon='Clock' label='Field searched' value={search.fieldKey || '—'} detail='Stable key' tone='violet' />
        <StatCard icon='AlertCircle' label='Selected value' value={search.value || '—'} detail='Stable value/code' tone='amber' />
      </div>
      {responseQuery.isLoading && <div className='fb-inline-callout fb-inline-callout--teal' role='status'><Icon name='Loader' size={16} /><span>Searching responses…</span></div>}
      {responseQuery.error && <div className='fb-inline-callout fb-inline-callout--amber' role='alert'><Icon name='AlertCircle' size={16} /><span>Responses could not be loaded from the backend.</span></div>}
      {!search.fieldKey && <div className='fb-inline-callout fb-inline-callout--teal' role='status'><Icon name='Info' size={16} /><span>Select a field and enter a stable value to search submitted responses.</span></div>}
      <div className='fb-submissions-card'>
        <div className='fb-table-card__head'>
          <div><h3>Matching responses</h3><p>Answer details require an authorized response-detail endpoint.</p></div>
        </div>
        <div className='fb-submissions-table'>
          <div className='fb-submissions-row fb-submissions-row--header'><span>Response ID</span><span>Field</span><span>Status</span><span>Submitted</span><span>Value</span><span /></div>
          {responses.map(item => <div className='fb-submissions-row' key={item.id}><strong>{item.id}</strong><span>{item.fieldKey || '—'}</span><span className={`fb-response-status fb-response-status--${item.status.toLowerCase().replace(' ', '-')}`}><i />{item.status}</span><span>{item.received}</span><span className='fb-response-score'>{String(item.value ?? item.score ?? '—')}</span><button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`Open response ${item.id}`} onClick={() => openResponse(item)}><Icon name='ArrowUpRight' size={14} /></button></div>)}
        </div>
        <div className='fb-pagination'>
          <span>Showing {responses.length} of {responseQuery.total || 0} matching responses</span>
          <div>
            <button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={page === 1} aria-label='Previous page' onClick={() => setPage(current => Math.max(1, current - 1))}><Icon name='ChevronLeft' size={14} /></button>
            {Array.from({ length: totalPages }, (_, index) => <button type='button' key={index + 1} className={`fb-page-number ${page === index + 1 ? 'is-active' : ''}`} onClick={() => setPage(index + 1)}>{index + 1}</button>)}
            <button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={page === totalPages} aria-label='Next page' onClick={() => setPage(current => Math.min(totalPages, current + 1))}><Icon name='ChevronRight' size={14} /></button>
          </div>
        </div>
      </div>
      {selected && <ModalShell title={`Response ${selected.id}`} subtitle='Review submitted response metadata.' onClose={closeResponse}><div className='fb-modal-form'><div className='fb-form-grid-2'><div><span className='fb-muted-label'>Field</span><strong>{selected.fieldKey}</strong></div><div><span className='fb-muted-label'>Status</span><strong>{selected.status}</strong></div></div><div className='fb-form-grid-2'><div><span className='fb-muted-label'>Submitted</span><strong>{selected.received}</strong></div><div><span className='fb-muted-label'>Value</span><strong>{String(selected.value ?? selected.score ?? '—')}</strong></div></div><div className='fb-mapping-foot'><Icon name='FileText' size={14} /><span>Full answer details require the backend's authorized response-detail endpoint.</span></div></div><div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={closeResponse}>Close</button></div></ModalShell>}
    </div>
  )
}
// Both title-area and Form Settings uploaders use the same optional logo.
function readFormLogo(event, onUpdate, onNotify) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { onNotify('Choose a PNG, JPEG, or WebP logo.'); return }
  if (file.size > 1024 * 1024) { onNotify('Logo must be 1 MB or smaller.'); return }
  const reader = new FileReader()
  reader.onload = () => onUpdate({ logoDataUrl: reader.result })
  reader.onerror = () => onNotify('Could not read the selected logo.')
  reader.readAsDataURL(file)
}

function FormTitleLogo({ logo, onUpdate, onNotify, disabled }) {
  const fileInput = useRef(null)
  const safeLogo = /^data:image\/(png|jpeg|webp);base64,/i.test(logo || '') ? logo : null
  return <div className='fb-title-logo'>
    {safeLogo && <img className='fb-title-logo__thumbnail' src={safeLogo} alt='Current form logo' />}
    <input ref={fileInput} type='file' accept='image/png,image/jpeg,image/webp' className='fb-title-logo__file' aria-label='Choose optional form logo' tabIndex={-1} disabled={disabled} onChange={event => readFormLogo(event, onUpdate, onNotify)} />
    <button type='button' className='fb-title-logo__trigger' disabled={disabled} onClick={() => fileInput.current?.click()} aria-label={safeLogo ? 'Change form logo' : 'Upload form logo (optional)'} title='PNG, JPEG or WebP, up to 1 MB'>
      <span className='fb-title-logo__icon'><Icon name='UploadCloud' size={18} /></span>
      <span className='fb-title-logo__copy'><strong>{safeLogo ? 'Change logo' : 'Upload logo'}</strong><small>PNG, JPG, WebP · Max 1 MB</small></span>
      <span className='fb-title-logo__optional'>Optional</span>
    </button>
    {safeLogo && <button type='button' className='fb-title-logo__remove' disabled={disabled} onClick={() => onUpdate({ logoDataUrl: null })} aria-label='Remove form logo' title='Remove logo'><Icon name='X' size={15} /></button>}
  </div>
}

function FormLogoSettings({ logo, onUpdate, onNotify }) {
  const safeLogo = /^data:image\/(png|jpeg|webp);base64,/i.test(logo || '') ? logo : null
  return <div className='fb-logo-settings'><label className='fb-form-label'>Form logo<input type='file' accept='image/png,image/jpeg,image/webp' onChange={event => readFormLogo(event, onUpdate, onNotify)} /><small>Optional PNG, JPEG or WebP, up to 1 MB. Save the draft to retain the logo.</small></label>{safeLogo && <div className='fb-logo-settings__preview'><img src={safeLogo} alt='Current form logo' /><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => onUpdate({ logoDataUrl: null })}>Remove logo</button></div>}</div>
}

function MetadataModal({ form, onClose, onUpdate, onNotify }) {
  const metadata = { ...METADATA_DEFAULTS, ...(form.metadata || {}) }
  const [tab, setTab] = useState('general')
  const titleReady = isUsableFormTitle(form.name)
  return <ModalShell title='Form settings' subtitle='Define the metadata that travels with this questionnaire.' onClose={onClose} wide><div className='fb-modal-tabs'><button type='button' className={tab === 'general' ? 'is-active' : ''} onClick={() => setTab('general')}>General</button><button type='button' className={tab === 'fhir' ? 'is-active' : ''} onClick={() => setTab('fhir')}>FHIR metadata</button><button type='button' className={tab === 'experience' ? 'is-active' : ''} onClick={() => setTab('experience')}>Experience</button></div>{tab === 'general' && <div className='fb-modal-form'><div className='fb-form-grid-2'><label className='fb-form-label'>Form title<input required aria-invalid={!titleReady} className='fb-input' value={form.name} onChange={event => onUpdate({ title: event.target.value })} placeholder='Enter a form title' /><small>A title is required before the form can be saved or published.</small></label><label className='fb-form-label'>Version<input className='fb-input' value={form.version} onChange={event => onUpdate({ version: event.target.value })} /></label></div><FormLogoSettings logo={metadata.logoDataUrl} onUpdate={onUpdate} onNotify={onNotify} /><label className='fb-form-label'>Description<textarea className='fb-input fb-textarea' value={form.description} onChange={event => onUpdate({ description: event.target.value })} rows={3} /></label><label className='fb-form-label'>Purpose<textarea className='fb-input fb-textarea' value={metadata.purpose} onChange={event => onUpdate({ purpose: event.target.value })} rows={3} /></label><div className='fb-modal-callout'><Icon name='Info' size={16} /><div><strong>Versioning keeps published forms stable</strong><p>Publishing creates a new immutable snapshot so existing responses remain tied to the version patients saw.</p></div></div></div>}{tab === 'fhir' && <div className='fb-modal-form'><div className='fb-fhir-meta-banner'><span className='fb-fhir-logo'>fhir</span><div><strong>FHIR R4 Questionnaire</strong><p>Compatible with Questionnaire and QuestionnaireResponse resources.</p></div><span className='fb-valid-badge'><Icon name='CheckCircle' size={13} /> Ready</span></div><label className='fb-form-label'>Canonical URL<input className='fb-input fb-input--mono' value={metadata.canonical} onChange={event => onUpdate({ canonical: event.target.value })} /></label><div className='fb-form-grid-2'><label className='fb-form-label'>Subject type<select className='fb-input' value={metadata.subjectType} onChange={event => onUpdate({ subjectType: event.target.value })}><option>Patient</option><option>Practitioner</option><option>Encounter</option></select></label><label className='fb-form-label'>Base language<select className='fb-input' value={metadata.language} onChange={event => onUpdate({ language: event.target.value })}><option>en-US</option><option>es-US</option><option>fr-CA</option></select></label></div><div className='fb-form-label'>Supported languages<div className='fb-language-chips'>{metadata.supportedLanguages?.map(language => <span key={language}>{language}<button type='button' onClick={() => onUpdate({ supportedLanguages: metadata.supportedLanguages.filter(item => item !== language) })} aria-label={`Remove ${language}`}><Icon name='X' size={11} /></button></span>)}<button type='button' className='fb-add-language' onClick={() => { onUpdate({ supportedLanguages: [...(metadata.supportedLanguages || []), 'French (CA)'] }); onNotify('French (CA) added as a translation') }}><Icon name='Plus' size={12} /> Add language</button></div></div></div>}{tab === 'experience' && <div className='fb-modal-form'><div className='fb-preference-row'><div><span className='fb-preference-icon fb-preference-icon--teal'><Icon name='Globe' size={17} /></span><div><strong>Multilingual responses</strong><p>Offer the form in {metadata.supportedLanguages?.length || 1} languages.</p></div></div><label className='fb-switch'><input type='checkbox' checked={Boolean(metadata.supportedLanguages?.length > 1)} onChange={event => onUpdate({ supportedLanguages: event.target.checked ? ['English (US)', 'Spanish (US)'] : ['English (US)'] })} /><i /></label></div><div className='fb-preference-row'><div><span className='fb-preference-icon fb-preference-icon--violet'><Icon name='Edit3' size={17} /></span><div><strong>Require e-signature</strong><p>Ask the respondent to sign before submitting.</p></div></div><label className='fb-switch'><input type='checkbox' checked={Boolean(metadata.signatureRequired)} onChange={event => onUpdate({ signatureRequired: event.target.checked })} /><i /></label></div><div className='fb-preference-row'><div><span className='fb-preference-icon fb-preference-icon--amber'><Icon name='FileText' size={17} /></span><div><strong>Generate a PDF copy</strong><p>Attach a formatted PDF to the submission record.</p></div></div><label className='fb-switch'><input type='checkbox' checked={Boolean(metadata.pdfEnabled)} onChange={event => onUpdate({ pdfEnabled: event.target.checked })} /><i /></label></div><div className='fb-modal-callout fb-modal-callout--soft'><Icon name='Shield' size={16} /><div><strong>Secure by default</strong><p>Responses are delivered through approved practice channels and are not exposed in public links.</p></div></div></div>}<div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>Cancel</button><button type='button' className='fb-button fb-button--primary' disabled={!titleReady} onClick={() => { onClose(); onNotify('Form settings saved') }}><Icon name='Check' size={15} /> Save settings</button></div></ModalShell>
}

function ValidationErrorsModal({ form, errors, onClose, onFixField, onRetry }) {
  const fixFieldForError = error => {
    if (!onFixField) return null
    // Try to extract field name from error messages like:
    // 'Choose the weight field (kg) for "BMI".' → 'BMI'
    // 'Every section needs a title.' → no specific field
    // 'Field key "X" is used more than once.' → 'X'
    // 'Table "X" needs...' → 'X'
    // 'Remove empty answer options from "X".' → 'X'
    // 'Usual range for "X" has...' → 'X'
    // 'Logic rule X: ...' → no specific field
    // 'Score X: ...' → no specific field
    const quoted = error.match(/“([^”]+)”/)
    if (quoted) return quoted[1]
    const keyMatch = error.match(/key “([^”]+)”/)
    if (keyMatch) return keyMatch[1]
    return null
  }

  return <ModalShell title='Fix issues before publishing' subtitle={`Found ${errors.length} issue${errors.length === 1 ? '' : 's'} that must be resolved before the form can be published.`} onClose={onClose} wide><div className='fb-modal-form'><div className='fb-settings-section'><div className='fb-settings-section__heading'><span>Validation issues</span><span className='fb-muted-label'>Tap “Fix” next to any issue to select that field and correct it.</span></div><div className='fb-form-grid-2'>{errors.map((error, index) => <div key={index} className='fb-validation-error-item'><div className='fb-validation-error__content'><span className='fb-validation-error__icon'>⚠</span><span className='fb-validation-error__text'>{error}</span></div>{(() => { const fieldName = fixFieldForError(error); if (fieldName) { const matchingField = flattenFields(form.fields).find(f => f.label === fieldName || f.key === fieldName); if (matchingField) { return <button type='button' className='fb-button fb-button--primary fb-button--small' onClick={() => { onFixField(matchingField.id); onClose() }}><Icon name='Edit3' size={13} /> Fix</button> } } return null })()}</div>)}</div></div><div className='fb-validation-error-actions'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>Close</button><button type='button' className='fb-button fb-button--primary' onClick={onRetry}><Icon name='Send' size={13} /> Try Publish Again</button></div></div></ModalShell>
}

// Preview answers are intentionally kept only in this component's memory.
const previewHasValue = value => {
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true
  if (Array.isArray(value)) return value.some(previewHasValue)
  if (value && typeof value === 'object') return Object.values(value).some(previewHasValue)
  return value === true || (typeof value === 'string' && value.trim() !== '') || typeof value === 'number'
}

const localTodayIso = () => {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}
const normalizeDateInputValue = value => {
  const text = String(value ?? '').trim()
  const iso = text.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]
  const us = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (us) return `${us[3]}-${String(us[1]).padStart(2, '0')}-${String(us[2]).padStart(2, '0')}`
  return ''
}
const shouldPreventFutureDate = field => {
  const fieldType = String(field?.type || '')
  if (['date', 'dateOfBirth', 'dateTime'].includes(fieldType)) return true
  const validation = [field?.validation, field?.config?.validation].map(value => typeof value === 'string' ? value : JSON.stringify(value || '')).join(' ').toLowerCase()
  if (/no\s+future|future\s+date|cannot[^.]*future|not[^.]*future|today or earlier/.test(validation)) return true
  if (!['shortText', 'longText'].includes(fieldType)) return false
  const identity = [field?.label, field?.key].filter(Boolean).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return /\b(date|dob|birth date|date of birth)\b/.test(identity)
}
const isFutureDateValue = value => {
  const date = normalizeDateInputValue(value)
  return Boolean(date && date > localTodayIso())
}

function SignaturePreview(props) {
  const { user } = useAuth()
  // Login response shape: { user: { accessToken, user: { id, fullName, email, userName } } }
  // Backend field is `userName` (capital N) inside the inner user object.
  // AuthContext may expose the normalized profile directly or keep that nested
  // shape, so check userName at every level. Pick userName only — no email fallback.
  const signedInUsername = String(
    user?.userName ?? user?.username ?? user?.user_name ??
    user?.user?.userName ?? user?.user?.username ?? user?.user?.user_name ??
    user?.user?.user?.userName ?? user?.user?.user?.username ?? user?.user?.user?.user_name ??
    user?.profile?.userName ?? user?.profile?.username ?? user?.profile?.user_name ??
    ''
  ).trim()
  const field = props.field
  const value = props.value ?? null
  const onChange = props.onChange
  const describedBy = props.describedBy
  const disabled = Boolean(props.disabled)
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  const method = field.signatureMethod || 'both'
  const selected = value?.mode || (method === 'credentials' ? 'credentials' : 'draw')
  const [credentialsOpen, setCredentialsOpen] = useState(false)
  const [credentialPassword, setCredentialPassword] = useState('')
  const [showCredentialPassword, setShowCredentialPassword] = useState(false)
  const [credentialError, setCredentialError] = useState('')
  const [credentialBusy, setCredentialBusy] = useState(false)
  const credentialSaved = value?.mode === 'credentials' && Boolean(value?.username?.trim() && value?.authenticated === true && value?.signedAt)
  const signedAtLabel = value?.signedAt ? new Date(value.signedAt).toLocaleString() : ''

  useEffect(() => {
    if (selected !== 'draw' || !canvasRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (value?.dataUrl) {
      const image = new Image()
      image.onload = () => { if (canvasRef.current === canvas) ctx.drawImage(image, 0, 0, canvas.width, canvas.height) }
      image.src = value.dataUrl
    }
  }, [selected])
  const point = event => {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height }
  }
  const start = event => {
    if (disabled || (event.button !== undefined && event.button !== 0)) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    const ctx = canvasRef.current.getContext('2d'); const p = point(event)
    ctx.strokeStyle = '#152b37'; ctx.fillStyle = '#152b37'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.beginPath(); ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.moveTo(p.x, p.y)
  }
  const move = event => { if (!drawing.current) return; event.preventDefault(); const p = point(event); const ctx = canvasRef.current.getContext('2d'); ctx.lineTo(p.x, p.y); ctx.stroke() }
  const end = event => { if (!drawing.current) return; drawing.current = false; onChange({ mode: 'draw', dataUrl: canvasRef.current.toDataURL('image/png') }); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }
  const clear = () => { const canvas = canvasRef.current; canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); onChange({ mode: 'draw', dataUrl: '' }) }
  const closeCredentials = () => {
    setCredentialsOpen(false)
    setCredentialPassword('')
    setShowCredentialPassword(false)
    setCredentialError('')
  }
  const saveCredentialsSignature = async () => {
    if (!signedInUsername || !credentialPassword) {
      setCredentialError(signedInUsername ? 'Enter your password to record this signature.' : 'Your signed-in username is unavailable.')
      return
    }
    setCredentialBusy(true)
    setCredentialError('')
    try {
      const signer = await formBuilderApi.authenticateSignatureCredentials({ username: signedInUsername, password: credentialPassword })
      onChange({
        mode: 'credentials',
        username: signer.username || signer.email,
        fullName: signer.fullName,
        userId: signer.id,
        userType: signer.userType,
        authenticated: true,
        signedAt: new Date().toISOString(),
      })
      // Password and access token are never copied into the form answer.
      setCredentialPassword('')
      setShowCredentialPassword(false)
      setCredentialsOpen(false)
    } catch (error) {
      setCredentialError(error?.message || 'Could not verify the signer credentials.')
    } finally {
      setCredentialBusy(false)
    }
  }
  const removeCredentialsSignature = () => {
    onChange({ mode: 'credentials', username: '', authenticated: false, signedAt: null })
    setCredentialPassword('')
    setCredentialsOpen(false)
  }
  const editCredentialsSignature = () => {
    setCredentialPassword('')
    setCredentialError('')
    setCredentialsOpen(true)
  }

  return <div className='fb-signature-control' aria-describedby={describedBy}>
    {method === 'both' && <fieldset className='fb-signature-method' disabled={disabled}><legend>Signature method</legend><label><input type='radio' name={`signature-method-${field.id}`} checked={selected === 'draw'} onChange={() => onChange({ mode: 'draw' })} /> Draw signature</label><label><input type='radio' name={`signature-method-${field.id}`} checked={selected === 'credentials'} onChange={() => onChange({ mode: 'credentials', username: value?.username || '', authenticated: false, signedAt: null })} /> Username and password</label></fieldset>}
    {selected === 'draw' ? <><canvas ref={canvasRef} width='800' height='200' className='fb-signature-pad' aria-label={`Draw signature for ${field.label}`} aria-readonly={disabled || undefined} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} style={disabled ? { pointerEvents: 'none' } : undefined} /><button type='button' className='fb-link-button' disabled={disabled} onClick={clear}>Clear signature</button><small>Draw with a mouse, touch, or stylus. Preview only; this is not a legal signature.</small></> : <>
      {credentialSaved ? <div className='fb-signature-saved'><div className='fb-signature-saved__details'><span className='fb-valid-badge'><Icon name='CheckCircle' size={13} /> Signature recorded</span><strong>{value.fullName || value.username}</strong><small>{value.username} · Signed on {signedAtLabel}</small></div><div className='fb-signature-saved__actions'><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={editCredentialsSignature} disabled={disabled}>Edit</button><button type='button' className='fb-button fb-button--danger-quiet fb-button--small' onClick={removeCredentialsSignature} disabled={disabled}><Icon name='Trash2' size={13} /> Delete</button></div></div> : <><p className='fb-signature-credentials-prompt'>Enter signer credentials to record the signature and timestamp.</p><button type='button' className='fb-button fb-button--outline fb-button--small' disabled={disabled} onClick={() => { setCredentialPassword(''); setCredentialError(''); setCredentialsOpen(true) }}><Icon name='UserCheck' size={14} /> Enter username and password</button></>}
      <small>Credentials are verified with the practice login. The password and returned access token are never stored in the signature answer.</small>
    </>}
    {credentialsOpen && <ModalShell title='Username and password signature' subtitle='Enter the signer details. A local date and time will be recorded when you save.' onClose={closeCredentials}>
      <div className='fb-modal-form'>
        <label className='fb-form-label'>Username<input className='fb-input' type='text' autoComplete='username' value={signedInUsername} readOnly aria-readonly='true' autoFocus /></label>
        <label className='fb-form-label'>Password<div className='fb-password-input' style={{ display: 'flex', position: 'relative', alignItems: 'center' }}><input className='fb-input' style={{ width: '100%', paddingRight: 46 }} type={showCredentialPassword ? 'text' : 'password'} autoComplete='current-password' value={credentialPassword} onChange={event => { setCredentialPassword(event.target.value); setCredentialError('') }} /><button type='button' className='fb-icon-button fb-icon-button--small' style={{ position: 'absolute', right: 5, top: '50%', transform: 'translateY(-50%)', zIndex: 1 }} aria-label={showCredentialPassword ? 'Hide password' : 'Show password'} title={showCredentialPassword ? 'Hide password' : 'Show password'} onClick={() => setShowCredentialPassword(show => !show)}><Icon name={showCredentialPassword ? 'EyeOff' : 'Eye'} size={15} /></button></div></label>
        {credentialError && <p className='fb-config-warning' role='alert'>{credentialError}</p>}
        <div className='fb-inline-callout fb-inline-callout--teal'><Icon name='Shield' size={15} /><span>The username and password are checked through the practice login. Passwords and access tokens are not stored in this form.</span></div>
      </div>
      <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={closeCredentials} disabled={credentialBusy}>Cancel</button><button type='button' className='fb-button fb-button--primary' onClick={saveCredentialsSignature} disabled={credentialBusy || !signedInUsername || !credentialPassword}><Icon name={credentialBusy ? 'Loader' : 'Check'} size={14} /> {credentialBusy ? 'Verifying…' : 'Verify and sign'}</button></div>
    </ModalShell>}
  </div>
}

// Expand long answers as the user types; keep the native text value in React.
function AutoGrowTextarea({ value, onChange, ...props }) {
  const textareaRef = useRef(null)
  const adjustHeight = () => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    const styles = window.getComputedStyle(node)
    const borders = parseFloat(styles.borderTopWidth || 0) + parseFloat(styles.borderBottomWidth || 0)
    if (node.scrollHeight) node.style.height = `${node.scrollHeight + borders}px`
  }
  useLayoutEffect(() => { adjustHeight() }, [value])
  useEffect(() => {
    const node = textareaRef.current
    if (!node) return undefined
    let width = node.getBoundingClientRect().width
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      const nextWidth = node.getBoundingClientRect().width
      if (nextWidth !== width) { width = nextWidth; adjustHeight() }
    }) : null
    observer?.observe(node)
    window.addEventListener('resize', adjustHeight)
    return () => { observer?.disconnect(); window.removeEventListener('resize', adjustHeight) }
  }, [])
  return <textarea {...props} ref={textareaRef} className={`${props.className || ''} fb-auto-grow-textarea`} value={value ?? ''} onChange={onChange} />
}

// Searchable, single-select US states. Values are full state names; a typed
// abbreviation is normalized to its name on blur and ZIP codes remain strings.
const findUSState = value => {
  const query = String(value || '').trim().toLowerCase()
  return US_STATES.find(state => state.name.toLowerCase() === query || state.code.toLowerCase() === query)
}

function USStatePicker({ id, value, onChange, describedBy, invalid, placeholder = 'Search by state or abbreviation', maxLength = 50, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const listId = `${id}-states`
  const query = String(value || '').trim().toLowerCase()
  const exact = findUSState(value)
  const options = !query ? US_STATES : US_STATES.filter(state => state.name.toLowerCase().includes(query) || state.code.toLowerCase().includes(query))
  useEffect(() => {
    if (open && activeIndex >= 0 && options[activeIndex]) document.getElementById(`${listId}-${options[activeIndex].code}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, listId, query])
  const select = state => { onChange(state.name); setOpen(false); setActiveIndex(-1) }
  const handleKey = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true)
      setActiveIndex(current => options.length ? (event.key === 'ArrowDown' ? Math.min(current + 1, options.length - 1) : (current <= 0 ? options.length - 1 : current - 1)) : -1)
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (options.length) select(options[Math.max(0, Math.min(activeIndex, options.length - 1))])
    } else if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); setActiveIndex(-1) }
  }
  return <div className='fb-us-state-picker' onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      if (exact && value !== exact.name) onChange(exact.name)
      setOpen(false); setActiveIndex(-1)
    }
  }}>
    <div className='fb-us-state-picker__control'><input id={id} className='fb-input' role='combobox' aria-autocomplete='list' aria-haspopup='listbox' aria-expanded={open} aria-controls={listId} aria-activedescendant={open && activeIndex >= 0 && options[activeIndex] ? `${listId}-${options[activeIndex].code}` : undefined} aria-invalid={invalid} aria-describedby={describedBy} autoComplete='off' maxLength={maxLength} disabled={disabled} value={value || ''} placeholder={placeholder} onFocus={() => !disabled && setOpen(true)} onChange={event => { onChange(event.target.value.slice(0, maxLength)); setOpen(true); setActiveIndex(-1) }} onKeyDown={handleKey} />
      <button type='button' aria-label='Show US states' aria-expanded={open} aria-controls={listId} disabled={disabled} onClick={() => { setOpen(current => !current); setActiveIndex(-1) }}><Icon name='ChevronDown' size={16} /></button></div>
    {open && <div className='fb-us-state-picker__menu' id={listId} role='listbox' aria-label='US states'>
      {options.map((state, index) => <button type='button' role='option' aria-selected={value === state.name} id={`${listId}-${state.code}`} key={state.code} className={index === activeIndex ? 'is-active' : ''} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => select(state)}><span>{state.name}</span><small>{state.code}</small></button>)}
      {!options.length && <div className='fb-us-state-picker__empty'>No matching states</div>}
    </div>}
  </div>
}


function ICD10Picker({ id, value, onChange, describedBy, invalid, placeholder, maxLength = 100, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const listId = `${id}-icd10`
  const query = String(value || '').trim().toLowerCase()
  const options = !query ? ICD10_COMMON : ICD10_COMMON.filter(item => item.code.toLowerCase().includes(query) || item.description.toLowerCase().includes(query))
  const select = item => { onChange(`${item.code} — ${item.description}`); setOpen(false); setActiveIndex(-1) }
  const handleKey = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActiveIndex(current => options.length ? (event.key === 'ArrowDown' ? Math.min(current + 1, options.length - 1) : (current <= 0 ? options.length - 1 : current - 1)) : -1) }
    else if (event.key === 'Enter' && open && options.length) { event.preventDefault(); select(options[Math.max(0, Math.min(activeIndex, options.length - 1))]) }
    else if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); setActiveIndex(-1) }
  }
  return <div className='fb-us-state-picker' onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setActiveIndex(-1) } }}>
    <div className='fb-us-state-picker__control'><input id={id} className='fb-input' role='combobox' aria-autocomplete='list' aria-haspopup='listbox' aria-expanded={open} aria-controls={listId} aria-activedescendant={open && activeIndex >= 0 && options[activeIndex] ? `${listId}-${options[activeIndex].code}` : undefined} aria-invalid={invalid} aria-describedby={describedBy} autoComplete='off' maxLength={maxLength} disabled={disabled} value={value || ''} placeholder={placeholder || 'Search code or diagnosis (e.g. E11.9)'} onFocus={() => !disabled && setOpen(true)} onChange={event => { onChange(event.target.value.slice(0, maxLength)); setOpen(true); setActiveIndex(-1) }} onKeyDown={handleKey} />
      <button type='button' aria-label='Show ICD-10 codes' aria-expanded={open} aria-controls={listId} onClick={() => { setOpen(current => !current); setActiveIndex(-1) }}><Icon name='ChevronDown' size={16} /></button></div>
    {open && <div className='fb-us-state-picker__menu' id={listId} role='listbox' aria-label='ICD-10 codes'>
      {options.map((item, index) => <button type='button' role='option' aria-selected={value === `${item.code} — ${item.description}`} id={`${listId}-${item.code}`} key={item.code} className={index === activeIndex ? 'is-active' : ''} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => select(item)}><span>{item.description}</span><small>{item.code}</small></button>)}
      {!options.length && <div className='fb-us-state-picker__empty'>No matching code — you can still type a valid ICD-10 code.</div>}
    </div>}
  </div>
}

function PreviewField(props) { return <ThemedBlock field={props.field}><PreviewFieldContent {...props} /></ThemedBlock> }

function PreviewFieldContent({ field, value, onChange, error, onClaimClick, disabled = false }) {
  if (field.type === 'displayText') return <DisplayText field={field} />
  if (field.type === 'hidden') return null
  if (field.type === 'tableCheckbox') return <div className='fb-preview-field fb-preview-field--table-checkbox'><input type='checkbox' checked={value === true} disabled={disabled} aria-label={field.label} onChange={event => onChange?.(event.target.checked)} /></div>
  if (['statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(field.type)) {
    const statusLabels = { statusPrinted: 'Printed', statusFiled: 'Filed', statusReady: 'Ready', statusInactive: 'Inactive', statusAuditReady: 'Audit ready', statusLocked: 'Lock' }
    const checked = value === true || value === 1 || value === 'true'
    return <div className='fb-preview-field fb-preview-field--status'><label className='fb-live-choice'><input type='checkbox' checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)} /><span>{field.label || statusLabels[field.type]}</span></label>{error && <div className='fb-preview-error' role='alert'>{error}</div>}</div>
  }
  if (field.type === 'newClaim') {
    const page = SIDEBAR_PAGES.find(tab => tab.id === (field.claimPage || null))
    return <div className='fb-claim-button-preview'><button type='button' className='fb-button fb-button--primary' disabled={disabled} onClick={() => onClaimClick && onClaimClick(field.claimPage || null)}><Icon name='Plus' size={14} /> {field.label || 'New claim'}</button><small>{page ? `Opens the “${page.name}” sidebar page.` : 'Select a sidebar page in Field Settings to open when clicked.'}</small></div>
  }
  if (field.type === 'section') return <section className='fb-preview-section'><h3>{field.label}</h3>{field.help && <p>{field.help}</p>}</section>
  const id = `fb-preview-input-${field.id}`
  const options = field.options || (field.type === 'yesNo' ? ['Yes', 'No'] : [])
  const single = ['singleChoice', 'radio', 'yesNo', 'score'].includes(field.type)
  const multiple = ['multiChoice', 'checkbox'].includes(field.type)
  const scoreableChoice = ['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'dropdown', 'score'].includes(field.type) && Boolean(field.scoreEnabled)
  const selectedForScore = Array.isArray(value) ? value : [value]
  const choiceScoreTotal = scoreableChoice ? options.reduce((sum, option, index) => selectedForScore.some(answer => String(answer) === String(option)) ? sum + (Number(field.optionScores?.[index]) || 0) : sum, 0) : 0
  const describedBy = [field.help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
  const common = { id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy, disabled }
  const responseLimits = responseLimitsFor(field)
  let control
  let tableScoreTotal = 0
  if (single || multiple) {
    const values = Array.isArray(value) ? value : []
    control = <div className={`fb-live-choices fb-live-choices--${getChoiceLayout(field)}`} role={multiple ? 'group' : 'radiogroup'} aria-label={field.label} aria-describedby={describedBy}>{options.map((option, index) => {
      const selected = multiple ? values.includes(option) : value === option
      const points = Number(field.optionScores?.[index] ?? 0)
      return <label key={index} className='fb-live-choice'><input type={multiple ? 'checkbox' : 'radio'} name={id} checked={selected} disabled={disabled} onChange={event => onChange(multiple ? (event.target.checked ? [...values, option] : values.filter(item => item !== option)) : option)} /><span>{option}</span>{field.scoreEnabled && selected && Number.isFinite(points) && points !== 0 && <span aria-label={`${points} points`} style={{ marginLeft: 4, color: '#b45309', fontSize: 12, fontWeight: 700 }}>{points > 0 ? `+${points}` : points} pts</span>}</label>
    })}</div>
  } else if (field.type === 'dropdown') {
    control = <select {...common} className='fb-input' value={value || ''} onChange={event => onChange(event.target.value)}><option value=''>{field.placeholder || 'Select an option'}</option>{options.map((option, index) => { const points = Number(field.optionScores?.[index] ?? 0); return <option key={index} value={option}>{option}{field.scoreEnabled && value === option && Number.isFinite(points) && points !== 0 ? ` (${points > 0 ? `+${points}` : points} pts)` : ''}</option> })}</select>
  } else if (field.type === 'icd10Code') {
    control = <ICD10Picker id={id} value={value} onChange={onChange} describedBy={describedBy} invalid={Boolean(error)} placeholder={field.placeholder} maxLength={responseLimits?.maxLength || 100} disabled={disabled} />
  } else if (field.type === 'usState') {
    control = <USStatePicker id={id} value={value} onChange={onChange} describedBy={describedBy} invalid={Boolean(error)} placeholder={field.placeholder || 'Search by state or abbreviation'} maxLength={responseLimits?.maxLength || 50} disabled={disabled} />
  } else if (field.type === 'phone') {
    const maxDisplayLength = Math.min(32, (responseLimits?.maxLength || 12) + 8)
    control = <input {...common} className='fb-input' type='tel' inputMode='tel' autoComplete='tel' maxLength={maxDisplayLength} value={value || ''} placeholder={field.placeholder || '(555) 555-0123'} onChange={event => onChange(event.target.value.replace(/[^0-9+().\s-]/g, '').slice(0, maxDisplayLength))} />
  } else if (field.type === 'zipCode') {
    const zipLen = field.zipLength || '5'
    const maxLen = zipLen === 'any' ? 20 : Number(zipLen)
    const pattern = zipLen === '5' ? '[0-9]{5}' : zipLen === '9' ? '[0-9]{5}(-[0-9]{4})?' : '[0-9]*'
    const sliceLen = zipLen === 'any' ? 20 : Number(zipLen)
    control = <input {...common} className='fb-input' type='text' inputMode='numeric' autoComplete='postal-code' pattern={pattern} maxLength={maxLen} value={value || ''} placeholder={field.placeholder || '12345'} onChange={event => onChange(event.target.value.replace(/[^0-9]/g, '').slice(0, sliceLen))} />
  } else if (field.type === 'signature') {
    control = <SignaturePreview field={field} value={value} onChange={onChange} describedBy={describedBy} disabled={disabled} />
  } else if (field.type === 'consent') {
    control = <label className='fb-live-choice'><input {...common} type='checkbox' checked={value === true} onChange={event => onChange(event.target.checked)} /> {field.consentText ?? 'I agree and acknowledge'}</label>
  } else if (field.type === 'file') {
    if (disabled) {
      const fileName = file => file?.fileName || file?.name || file?.artifactId || (typeof file === 'string' ? file : '')
      const savedNames = (Array.isArray(value) ? value.map(fileName).filter(Boolean) : [fileName(value)]).filter(Boolean)
      control = <div className='fb-input fb-live-file' aria-readonly='true'>{savedNames.length ? savedNames.join(', ') : '—'}</div>
    } else control = <><input {...common} className='fb-input fb-live-file' type='file' multiple onChange={event => { const selectedFiles = Array.from(event.target.files || []); onChange(selectedFiles.length > 1 ? selectedFiles : selectedFiles[0] || '') }} /><small>Selected files are included when responses are saved.</small></>
  } else if (field.type === 'bodyDiagram') {
    const areas = field.bodyAreas || []
    const selected = Array.isArray(value) ? value : []
    control = <div className='fb-live-choices' role='group' aria-label={field.label} aria-describedby={describedBy}>{areas.map((area, index) => <label className='fb-live-choice' key={index}><input type={field.multiple ? 'checkbox' : 'radio'} name={id} checked={selected.includes(area)} disabled={disabled} onChange={event => onChange(field.multiple ? (event.target.checked ? [...selected, area] : selected.filter(item => item !== area)) : [area])} />{area}</label>)}<small>Preview uses an area list, not an interactive body image.</small></div>
  } else if (field.type === 'table') {
    const cols = (field.columns || []).slice(1)
    const rows = field.rows || []
    const cells = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    if (field.tableScoreEnabled) tableScoreTotal = calculateTableScore(field, value)
    control = <div className='fb-live-table-wrap'><table className='fb-live-table'><thead><tr><th scope='col'>{field.columns?.[0] || 'Item'}</th>{cols.map((col, ci) => <th scope='col' key={ci}>{col}</th>)}</tr></thead><tbody>{rows.map((row, ri) => <tr key={ri}><th scope='row'>{row}</th>{cols.map((col, ci) => { const savedType = field.tableColumnTypes?.[ci + 1]; const cellType = !savedType || savedType === 'text' ? 'shortText' : savedType; const cellKey = `${ri}:${ci}`; const cellField = tableCellField(cellType, `${field.id}-cell-${ri}-${ci}`, `${row} — ${col}`, field.tableColumnSettings?.[ci + 1]); return <td key={ci}><div className={`fb-table-cell fb-table-cell--${cellType}`}><PreviewField field={cellField} value={cells[cellKey]} disabled={disabled} onChange={nextValue => onChange({ ...cells, [cellKey]: nextValue })} /></div></td> })}</tr>)}</tbody></table></div>
  } else if (field.type === 'repeatGroup') {
    const entries = Array.isArray(value) && value.length ? value : ['']
    const max = Math.max(1, Number(field.maxItems) || 5)
    const maxLength = responseLimits?.maxLength || 500
    control = <div className='fb-live-repeat'>{entries.map((entry, index) => <div className='fb-live-repeat__item' key={index}><input className='fb-input' aria-label={`${field.label} ${index + 1}`} maxLength={maxLength} disabled={disabled} value={entry} onChange={event => onChange(entries.map((item, i) => i === index ? event.target.value.slice(0, maxLength) : item))} placeholder={`Item ${index + 1}`} />{entries.length > 1 && <button type='button' className='fb-button fb-button--quiet fb-button--small' disabled={disabled} onClick={() => onChange(entries.filter((_, i) => i !== index))}>Remove</button>}</div>)}<button type='button' className='fb-link-button' disabled={disabled || entries.length >= max} onClick={() => onChange([...entries, ''])}>+ {field.repeatLabel || 'Add another'}</button><small>Preview uses simple repeatable text entries.</small></div>
  } else if (isVitalType(field.type)) {
    const unit = vitalUnit(field)
    const reference = vitalReference(field)
    const numeric = value === '' || value === null || value === undefined ? null : Number(value)
    const outside = numeric !== null && Number.isFinite(numeric) && ((reference.low !== null && reference.low !== '' && numeric < Number(reference.low)) || (reference.high !== null && reference.high !== '' && numeric > Number(reference.high)))
    control = <><div className='fb-vital-input'><input {...common} className='fb-input' type='text' inputMode='decimal' maxLength={responseLimits?.maxLength || 20} value={value ?? ''} placeholder={field.placeholder || VITAL_CONFIG[field.type]?.placeholderByUnit[unit] || 'Enter a value'} onChange={event => onChange(event.target.value.replace(/[^0-9.-]/g, '').slice(0, responseLimits?.maxLength || 20))} />{unit && <span className='fb-vital-input__unit'>{unit}</span>}</div>{(reference.low !== null && reference.low !== '' || reference.high !== null && reference.high !== '') && <small className='fb-vital-range'>Usual range: {reference.low ?? '…'}–{reference.high ?? '…'} {unit}</small>}{outside && <div className='fb-vital-flag' role='status'>Outside the usual range — please double-check this value.</div>}</>
  } else if (field.type === 'calculated') {
    const unit = field.resultUnit || calculationPreset(field).resultUnit || ''
    control = <div className='fb-live-calculated' aria-live='polite'>{previewHasValue(value) ? <><strong>{value}</strong>{unit && <span>{unit}</span>}<small>Calculated automatically</small></> : <span className='fb-live-calculated__empty'>Calculated automatically once the source answers are entered.</span>}</div>
  } else if (field.type === 'longText') {
    const maxLength = responseLimits?.maxLength || 4000
    control = <AutoGrowTextarea {...common} className='fb-input fb-textarea' rows={3} maxLength={maxLength} value={value || ''} placeholder={field.placeholder || 'Enter your answer'} onChange={event => onChange(event.target.value.slice(0, maxLength))} />
  } else if (field.type === 'address') {
    const maxLength = responseLimits?.maxLength || 300
    control = <textarea {...common} className='fb-input fb-textarea' rows={3} maxLength={maxLength} value={value || ''} placeholder={field.placeholder || 'Enter your answer'} onChange={event => onChange(event.target.value.slice(0, maxLength))} />
  } else {
    const types = { email: 'email', number: 'text', date: 'date', dateOfBirth: 'date', dateTime: 'datetime-local', time: 'time' }
    const maxLength = responseLimits?.maxLength
    const numericOnly = field.type === 'number'
    const restrictFutureDates = shouldPreventFutureDate(field)
    const dateTextField = restrictFutureDates && ['shortText', 'longText'].includes(field.type)
    const inputType = dateTextField ? 'date' : types[field.type] || 'text'
    const inputValue = inputType === 'date' ? normalizeDateInputValue(value) : inputType === 'datetime-local' ? String(value ?? '').slice(0, 16) : value ?? ''
    const maxDate = restrictFutureDates && inputType === 'date' ? localTodayIso() : undefined
    const maxDateTime = restrictFutureDates && inputType === 'datetime-local' ? `${localTodayIso()}T23:59` : undefined
    control = <><input {...common} className='fb-input' type={inputType} inputMode={numericOnly ? 'decimal' : undefined} max={maxDate || maxDateTime} maxLength={maxLength} value={inputValue} placeholder={field.placeholder || 'Enter your answer'} onChange={event => { const raw = event.target.value; if (restrictFutureDates && isFutureDateValue(raw)) return; onChange(maxLength ? (numericOnly ? raw.replace(/[^0-9.-]/g, '').slice(0, maxLength) : raw.slice(0, maxLength)) : raw) }} />{restrictFutureDates && <small>Future dates are not allowed.</small>}</>
  }
  const labelFor = !single && !multiple && !['bodyDiagram', 'table', 'repeatGroup', 'calculated', 'signature'].includes(field.type) ? id : undefined
  return <div className='fb-preview-field'><label htmlFor={labelFor}>{field.label}{field.required && <em>*</em>}</label>{field.help && <small id={`${id}-help`}>{field.help}</small>}{control}{scoreableChoice && <div className='fb-field-score-total' aria-live='polite'><strong>Total score: {choiceScoreTotal}</strong></div>}{field.type === 'table' && field.tableScoreEnabled && <div className='fb-field-score-total fb-table-score-total' aria-live='polite'><strong>Total score: {tableScoreTotal}</strong></div>}{error && <div className='fb-preview-error' id={`${id}-error`} role='alert'>{error}</div>}</div>
}

function PrintPreviewField(props) { return <ThemedBlock field={props.field}><PrintPreviewFieldContent {...props} /></ThemedBlock> }

function PrintPreviewFieldContent({ field, value }) {
  if (field.type === 'displayText') return <DisplayText field={field} />
  if (field.type === 'hidden' || field.type === 'newClaim') return null
  const printChoiceOptions = field.options || (field.type === 'yesNo' ? ['Yes', 'No'] : [])
  const printSelectedValues = Array.isArray(value) ? value : [value]
  const printScoreTotal = printChoiceOptions.reduce((sum, option, index) => printSelectedValues.some(answer => String(answer) === String(option)) ? sum + (Number(field.optionScores?.[index]) || 0) : sum, 0)
  if (['statusPrinted', 'statusFiled', 'statusReady', 'statusInactive', 'statusAuditReady', 'statusLocked'].includes(field.type)) {
    const labels = { statusPrinted: 'Printed', statusFiled: 'Filed', statusReady: 'Ready', statusInactive: 'Inactive', statusAuditReady: 'Audit ready', statusLocked: 'Lock' }
    const checked = value === true || value === 1 || value === 'true'
    return <div className='fb-print-field'><span className='fb-print-choice'><span className={`fb-print-choice-mark ${checked ? 'is-checked' : ''}`}>{checked ? '✓' : ''}</span>{field.label || labels[field.type]}</span></div>
  }
  if (field.type === 'section') return <section className='fb-print-section'><h2>{field.label}</h2>{field.help && <p>{field.help}</p>}</section>
  if (['singleChoice', 'radio', 'multiChoice', 'checkbox', 'yesNo', 'score'].includes(field.type)) {
    const multiple = ['multiChoice', 'checkbox'].includes(field.type)
    const options = field.options || (field.type === 'yesNo' ? ['Yes', 'No'] : [])
    return <div className='fb-print-field'><strong>{field.label}{field.required ? ' *' : ''}</strong><div className={`fb-print-choices fb-print-choices--${getChoiceLayout(field)}`}>{options.map((option, index) => {
      const checked = multiple ? Array.isArray(value) && value.includes(option) : value === option
      const points = Number(field.optionScores?.[index] ?? 0)
      return <span className='fb-print-choice' key={index}><span className={`fb-print-choice-mark ${multiple ? '' : 'fb-print-choice-mark--radio'}`}>{checked ? '✓' : ''}</span>{option}{field.scoreEnabled && checked && Number.isFinite(points) && points !== 0 ? ` (${points > 0 ? `+${points}` : points} pts)` : ''}</span>
    })}</div>{field.scoreEnabled && <strong>Total score: {printScoreTotal}</strong>}</div>
  }
  let answer
  if (field.type === 'calculated') answer = previewHasValue(value) ? `${value}${field.resultUnit ? ` ${field.resultUnit}` : ''}` : '—'
  else if (field.type === 'file') {
    const fileName = file => file?.fileName || file?.name || file?.artifactId || (typeof file === 'string' ? file : '')
    answer = (Array.isArray(value) ? value.map(fileName).filter(Boolean) : [fileName(value)]).join(', ') || '—'
  }
  else if (field.type === 'consent') answer = value ? 'Agreed' : 'Not checked'
  else if (field.type === 'signature') {
    if (value?.mode === 'draw' && value.dataUrl) return <div className='fb-print-field'><strong>{field.label}{field.required ? ' *' : ''}</strong><img className='fb-print-signature' src={value.dataUrl} alt='Drawn test signature' /><small>Preview only; not a legal signature.</small></div>
    answer = value?.mode === 'credentials' && value.username && value.authenticated === true ? `${value.fullName || value.username} (${value.username})${value.signedAt ? ` · Signed ${new Date(value.signedAt).toLocaleString()}` : ''}` : '—'
  }
  else if (field.type === 'table') {
    const cells = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    const columns = (field.columns || []).slice(1)
    const formatCell = cell => {
      if (cell === true) return 'Checked'
      if (cell === false) return 'Not checked'
      if (Array.isArray(cell)) return cell.map(String).join(', ') || '—'
      if (cell && typeof cell === 'object') return cell.mode === 'draw' ? 'Signed' : cell.username ? `Signed by ${cell.username}` : JSON.stringify(cell)
      return cell === null || cell === undefined || cell === '' ? '—' : String(cell)
    }
    answer = (field.rows || []).map((row, ri) => `${row}: ${columns.map((col, ci) => `${col}: ${formatCell(cells[`${ri}:${ci}`])}`).join(' | ')}`).join('\n') || '—'
    if (field.tableScoreEnabled) answer += `\nTotal score: ${calculateTableScore(field, value)}`
  } else if (Array.isArray(value)) answer = value.filter(item => String(item).trim()).join(', ') || '—'
  else answer = previewHasValue(value) ? String(value) : '—'
  if (isVitalType(field.type) && previewHasValue(value)) answer = `${answer} ${vitalUnit(field)}`
  return <div className='fb-print-field'><strong>{field.label}{field.required ? ' *' : ''}</strong><div>{answer}</div>{field.type === 'dropdown' && field.scoreEnabled && <strong>Total score: {printScoreTotal}</strong>}</div>
}

const formatClinicalDisplayDate = value => {
  if (!value) return '—'
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
}

/* `noteLabel` — patient ke andar khulne wale note ka naam. Patients module
   "Patient note" bhejta hai, Clinical Notes screen default "Clinical note"
   rakhti hai (prop na bheje), aur Form Builder ka apna preview bina patient
   khulta hai to wahan "Form preview" hi rehta hai. Is tarah wohi renderer
   teen jagah teen alag label ke saath chalta hai — text copy alag nahi hoti. */
function PreviewModal({ goalMode = false, form, onClose, patient = null, formDate = '', initialAnswers = {}, initialRepeatEntries = {}, initialRepeatFieldEntries = {}, responseId = null, readOnly = false, onSaveClinicalNote = null, onSaveClinicalNotePdf = null, noteLabel = 'Clinical note' }) {
  const clinicalNoteMode = Boolean(patient)
  /* Context ke hisaab se chhote labels ek hi jagah se. */
  const noteLabelText = String(noteLabel || 'Clinical note').trim() || 'Clinical note'
  const noteLabelLower = noteLabelText.toLowerCase()
  const repeatSections = flattenTree(form.fields).filter(field => field.type === 'section' && field.repeatable)
  const repeatRows = flattenTree(form.fields).filter(field => field.type === 'multiColumnRow' && field.repeatable)
  const repeatContainers = [...repeatSections, ...repeatRows]
  const repeatableFields = flattenTree(form.fields).filter(field => field.type !== 'section' && field.type !== 'multiColumnRow' && field.repeatable)
  const [answers, setAnswers] = useState(() => ({ ...(initialAnswers || {}) }))
  const [errors, setErrors] = useState({})
  const [result, setResult] = useState('')
  const [clinicalSaving, setClinicalSaving] = useState(false)
  const [pdfSaving, setPdfSaving] = useState(false)
  const printDocumentRef = useRef(null)
  const [printDate, setPrintDate] = useState(() => formDate ? new Date(`${formDate}T12:00:00`) : new Date())
  const [printRequest, setPrintRequest] = useState(0)
  const [printTitleError, setPrintTitleError] = useState(false)
  const [claimOpen, setClaimOpen] = useState(false)
  const [claimPage, setClaimPage] = useState(null)
  const [claimComponent, setClaimComponent] = useState(null)
  const [claimComponentError, setClaimComponentError] = useState(null)
  const [claimRenderFailed, setClaimRenderFailed] = useState(false)
  const ClaimComponent = claimComponent
  const [sectionOpen, setSectionOpen] = useState({})
  const [repeatEntries, setRepeatEntries] = useState(() => Object.fromEntries(repeatContainers.map(container => [container.id, initialRepeatEntries?.[container.id]?.length ? initialRepeatEntries[container.id] : [{ id: configId('entry'), values: {} }]])))
  const [repeatFieldEntries, setRepeatFieldEntries] = useState(() => Object.fromEntries(repeatableFields.map(field => [field.id, initialRepeatFieldEntries?.[field.id]?.length ? initialRepeatFieldEntries[field.id] : [{ id: configId('field-entry'), value: '' }]])))
  const patientName = patient ? [patient.patientFirstName ?? patient.firstName, patient.patientLastName ?? patient.lastName].filter(Boolean).join(' ').trim() : ''
  const patientDob = patient ? formatClinicalDisplayDate(patient.dOB ?? patient.dob ?? patient.dateOfBirth) : '—'
  const documentDate = formDate ? new Date(`${formDate}T12:00:00`) : printDate
  const rootCalculated = evaluateCalculatedFields(form.fields, answers)
  const visibility = calculateVisibility(form, answers)
  const invalidRules = (form.logicRules || []).filter(rule => rule.enabled && logicRuleIssue(rule, logicFieldsFor(form.fields))).length
  useEffect(() => {
    document.body.classList.add('fb-patient-preview-open')
    return () => document.body.classList.remove('fb-patient-preview-open')
  }, [])
  // Render today's date before opening the browser print dialog. Browsers use
  // document.title as the suggested PDF filename; they can still override it.
  useEffect(() => {
    if (!printRequest) return
    const previousTitle = document.title
    const datePart = `${printDate.getFullYear()}-${String(printDate.getMonth() + 1).padStart(2, '0')}-${String(printDate.getDate()).padStart(2, '0')}`
    const safeName = `${form.name.trim()}_v${String(form.version || '1.0').replace(/^v/i, '')}_${datePart}`.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, '_')
    document.title = safeName
    try { window.print() } finally { document.title = previousTitle }
  }, [printRequest])
  const startPrint = () => {
    if (!isUsableFormTitle(form.name)) { setPrintTitleError(true); return }
    setPrintTitleError(false)
    setResult('')
    setPrintDate(formDate ? new Date(`${formDate}T12:00:00`) : new Date())
    setPrintRequest(count => count + 1)
  }
  const signatureComplete = value => value?.mode === 'draw' ? Boolean(value.dataUrl) : value?.mode === 'credentials' ? Boolean(value.username?.trim() && value.authenticated === true && value.signedAt) : false
  const errorKey = (fieldId, entryId) => entryId ? `${entryId}::${fieldId}` : fieldId
  const removeInvisible = (values, combined) => {
    const visible = calculateVisibility(form, combined)
    const next = { ...values }
    Object.keys(next).forEach(id => { if (visible[id] === false) delete next[id] })
    return next
  }
  const setAnswer = (id, value) => {
    const nextAnswers = removeInvisible({ ...answers, [id]: value }, { ...answers, [id]: value })
    setAnswers(nextAnswers)
    setRepeatEntries(current => Object.fromEntries(Object.entries(current).map(([sectionId, entries]) => [sectionId, entries.map(entry => ({ ...entry, values: removeInvisible(entry.values, { ...nextAnswers, ...entry.values }) }))])))
    setErrors(current => { const next = { ...current }; delete next[id]; return next })
    setResult('')
  }
  const setRepeatedAnswer = (containerId, entryId, id, value, parentScope = null) => {
    const entries = repeatContainerList(containerId, parentScope)
    const updated = entries.map(entry => {
      if (entry.id !== entryId) return entry
      const values = { ...entry.values, [id]: value }
      return { ...entry, values: removeInvisible(values, { ...answers, ...(parentScope?.values || {}), ...values }) }
    })
    if (parentScope?.containerId) {
      setRepeatedAnswer(parentScope.containerId, parentScope.entryId, repeatContainerStorageKey(containerId), updated, parentScope.parentScope || null)
    } else setRepeatEntries(current => ({ ...current, [containerId]: updated }))
    setErrors(current => { const next = { ...current }; delete next[errorKey(id, entryId)]; return next })
    setResult('')
  }
  const repeatContainerList = (containerId, scope = null) => {
    const storageKey = repeatContainerStorageKey(containerId)
    if (scope?.containerId) return scope.values?.[storageKey] || [{ id: `${scope.entryId}-${containerId}-entry-0`, values: {} }]
    return repeatEntries[containerId] || []
  }
  const updateRepeatContainerList = (containerId, scope, updater) => {
    const next = updater(repeatContainerList(containerId, scope))
    if (scope?.containerId) setRepeatedAnswer(scope.containerId, scope.entryId, repeatContainerStorageKey(containerId), next, scope.parentScope || null)
    else setRepeatEntries(current => ({ ...current, [containerId]: next }))
  }
  const addEntry = (containerId, scope = null) => {
    updateRepeatContainerList(containerId, scope, entries => [...entries, { id: configId('entry'), values: {} }])
    setSectionOpen(current => ({ ...current, [containerId]: true }))
    setResult('')
  }
  const repeatFieldList = (fieldId, scope = null) => {
    const storageKey = repeatFieldStorageKey(fieldId)
    if (scope?.containerId) return scope.values?.[storageKey] || [{ id: `${scope.entryId}-${fieldId}-entry-0`, value: '' }]
    return repeatFieldEntries[fieldId] || []
  }
  const updateRepeatFieldList = (fieldId, scope, updater) => {
    const current = repeatFieldList(fieldId, scope)
    const next = updater(current)
    if (scope?.containerId) setRepeatedAnswer(scope.containerId, scope.entryId, repeatFieldStorageKey(fieldId), next, scope.parentScope || null)
    else setRepeatFieldEntries(values => ({ ...values, [fieldId]: next }))
  }
  const addRepeatFieldEntry = (fieldId, scope = null) => {
    updateRepeatFieldList(fieldId, scope, entries => [...entries, { id: configId('field-entry'), value: '' }])
    setResult('')
  }
  const setRepeatFieldAnswer = (fieldId, entryId, value, scope = null) => {
    updateRepeatFieldList(fieldId, scope, entries => entries.map(entry => entry.id === entryId ? { ...entry, value } : entry))
    setErrors(current => { const next = { ...current }; delete next[errorKey(fieldId, entryId)]; return next })
    setResult('')
  }
  const removeRepeatFieldEntry = (fieldId, entryId, scope = null) => {
    updateRepeatFieldList(fieldId, scope, entries => entries.length <= 1 ? entries : entries.filter(entry => entry.id !== entryId))
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${entryId}::`))))
    setResult('')
  }
  const removeEntry = (containerId, entryId, scope = null) => {
    updateRepeatContainerList(containerId, scope, entries => entries.length <= 1 ? entries : entries.filter(entry => entry.id !== entryId))
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${entryId}::`))))
    setResult('')
  }
  const checkPreview = async (event, afterValidate = null) => {
    event.preventDefault()
    if (readOnly || clinicalSaving) return
    const next = {}
    const validate = (field, value, key) => {
      if (['section', 'calculated', 'newClaim', 'hidden'].includes(field.type)) return
      if (field.type === 'signature') {
        if (field.required && !signatureComplete(value)) next[key] = 'Complete the selected signature method.'
        return
      }
      if (shouldPreventFutureDate(field) && previewHasValue(value) && isFutureDateValue(value)) {
        next[key] = 'Enter a date that is today or earlier.'
        return
      }
      const responseLimits = responseLimitsFor(field)
      if (responseLimits && previewHasValue(value)) {
        const measureValue = item => field.type === 'phone' ? String(item).replace(/\D/g, '').length : String(item).length
        const measures = Array.isArray(value)
          ? value.filter(previewHasValue).map(measureValue)
          : [measureValue(value)]
        if (measures.some(measure => measure < responseLimits.minLength)) {
          next[key] = `Enter at least ${responseLimits.minLength} ${responseLimits.unit}.`
          return
        }
        if (measures.some(measure => measure > responseLimits.maxLength)) {
          next[key] = `Enter no more than ${responseLimits.maxLength} ${responseLimits.unit}.`
          return
        }
      }
      if ((isVitalType(field.type) || field.type === 'number') && previewHasValue(value) && !Number.isFinite(Number(value))) next[key] = 'Enter a number.'
      else if (field.type === 'vitalOxygenSaturation' && previewHasValue(value) && (Number(value) < 0 || Number(value) > 100)) next[key] = 'Enter a value between 0 and 100%.'
      else if (field.type === 'vitalPainScore' && previewHasValue(value) && (Number(value) < 0 || Number(value) > 10)) next[key] = 'Enter a pain score between 0 and 10.'
      else if (field.required && !previewHasValue(value)) next[key] = 'This field is required.'
      else if (field.type === 'email' && previewHasValue(value) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) next[key] = 'Enter a valid email address.'
      else if (field.type === 'zipCode' && previewHasValue(value)) {
        const zipLen = field.zipLength || '5'
        const isValid = zipLen === '5' ? /^[0-9]{5}$/.test(String(value)) : zipLen === '9' ? /^[0-9]{5}(-[0-9]{4})?$/.test(String(value)) : /^[0-9]+$/.test(String(value))
        if (!isValid) next[key] = field.validation || 'Enter a valid ZIP code.'
      }
      else if (field.type === 'usState' && previewHasValue(value) && !findUSState(value)) next[key] = 'Select one of the 50 US states.'
      else if (field.type === 'icd10Code' && previewHasValue(value) && !findICD10(value) && !isICD10Format(String(value).split('—')[0].split('-')[0])) next[key] = 'Select an ICD-10 code or enter a valid code (e.g. E11.9).'
    }
    const validateTree = (fields, values, scope = null) => {
      ;(fields || []).forEach(field => {
        const scopedVisibility = calculateVisibility(form, { ...answers, ...(values || {}) })
        if (scopedVisibility[field.id] === false) return
        if (field.type === 'section' || field.type === 'multiColumnRow') {
          if (!field.repeatable) { validateTree(field.children || [], values, scope); return }
          const storageKey = repeatContainerStorageKey(field.id)
          const entries = scope?.containerId
            ? (values?.[storageKey] || [{ id: `${scope.entryId}-${field.id}-entry-0`, values: {} }])
            : (repeatEntries[field.id] || [])
          entries.forEach(entry => validateTree(field.children || [], { ...(values || {}), ...(entry.values || {}) }, { containerId: field.id, entryId: entry.id }))
          return
        }
        if (['calculated', 'newClaim', 'hidden'].includes(field.type)) return
        if (field.repeatable) {
          const storageKey = repeatFieldStorageKey(field.id)
          const entries = scope?.containerId
            ? (values?.[storageKey] || [{ id: `${scope.entryId}-${field.id}-entry-0`, value: '' }])
            : (repeatFieldEntries[field.id] || [])
          entries.forEach(entry => validate(field, entry.value, errorKey(field.id, entry.id)))
          return
        }
        validate(field, values?.[field.id], scope?.entryId ? errorKey(field.id, scope.entryId) : field.id)
      })
    }
    validateTree(form.fields, answers)
    setErrors(next)
    if (Object.keys(next).length) {
      const toOpen = {}
      flattenTree(form.fields).filter(field => field.type === 'section').forEach(section => {
        const children = flattenFields(section.children || [])
        const hasFieldError = fieldId => Boolean(next[fieldId] || Object.keys(next).some(key => key.endsWith(`::${fieldId}`)))
        const hasErrors = children.some(child => hasFieldError(child.id))
        if (hasErrors) toOpen[section.id] = true
      })
      setSectionOpen(current => ({ ...current, ...toOpen }))
    }
    if (Object.keys(next).length) {
      setResult('Please review the highlighted fields.')
      return false
    }
    if (afterValidate) {
      setClinicalSaving(true)
      try {
        await afterValidate()
        return true
      } catch (error) {
        setResult(error?.message || 'The clinical note PDF could not be saved.')
        return false
      } finally {
        setClinicalSaving(false)
      }
    }
    if (onSaveClinicalNote) {
      setClinicalSaving(true)
      try {
        await onSaveClinicalNote({ answers, repeatEntries, repeatFieldEntries })
        setResult(goalMode ? 'Goal responses saved.' : `${noteLabelText} saved.`)
        onClose()
      } catch (error) {
        setResult(error?.message || (goalMode ? 'The goal could not be saved. Please try again.' : 'The clinical note could not be saved. Please try again.'))
      } finally {
        setClinicalSaving(false)
      }
      return
    }
    setResult('Preview check passed. No response was saved or submitted.')
  }
  const saveClinicalPdf = async () => {
    if (!clinicalNoteMode || !onSaveClinicalNotePdf || pdfSaving || clinicalSaving) return
    if (!isUsableFormTitle(form.name)) { setPrintTitleError(true); setResult('A valid form title is required to generate the PDF.'); return }
    setPdfSaving(true)
    setResult('')
    setErrors({})
    const upload = () => onSaveClinicalNotePdf({ printNode: printDocumentRef.current, answers, repeatEntries, repeatFieldEntries, form, formDate, patient, responseId })
    try {
      if (readOnly) {
        await upload()
        setResult('PDF uploaded successfully.')
      } else {
        await checkPreview({ preventDefault() {} }, async () => {
          await upload()
          setResult('PDF uploaded successfully.')
        })
      }
    } catch (error) {
      setResult(error?.message || 'The clinical note PDF could not be uploaded.')
    } finally {
      setPdfSaving(false)
    }
  }
  const rowClass = (field, prefix) => `${prefix} ${prefix}--cols-${Math.max(1, Math.min(3, (field.children || []).length || Number(field.columnCount) || 1))}`
  const showRepeatRowTitle = field => Boolean(String(field.label || '').trim()) && !/^multi-column row(?: copy)*$/i.test(String(field.label || '').trim())
  const visibleRow = (field, scopeVisibility) => {
    const originalWidths = readColumnWidths(field)
    const children = (field.children || []).filter(child => scopeVisibility[child.id] !== false)
    const columnWidths = (field.children || []).map((child, index) => scopeVisibility[child.id] === false ? null : originalWidths[index]).filter(width => width !== null && width !== undefined)
    return { ...field, children, columnWidths }
  }
  // Sum leaf scores, not displayed section subtotals (avoids double counting).
  const sectionScore = (field, scope = null) => {
    const scopeVisibility = scope?.visibility || visibility
    if (scopeVisibility[field.id] === false) return 0
    if (field.type === 'section' || field.type === 'multiColumnRow') {
      const sumChildren = childScope => (field.children || []).reduce((sum, child) => sum + sectionScore(child, childScope), 0)
      if (!field.repeatable) return sumChildren(scope)
      return repeatContainerList(field.id, scope).reduce((sum, entry) => {
        const values = { ...(scope?.values || {}), ...entry.values }
        return sum + sumChildren({ containerId: field.id, entryId: entry.id, parentScope: scope, values, visibility: calculateVisibility(form, { ...answers, ...values }) })
      }, 0)
    }
    const scoreValue = value => {
      if (field.type === 'table' && field.tableScoreEnabled) return calculateTableScore(field, value)
      if (!CHOICE_FIELD_TYPES.includes(field.type) || !field.scoreEnabled) return 0
      const selected = Array.isArray(value) ? value : [value]
      return (field.options || []).reduce((sum, option, index) => {
        const points = Number(field.optionScores?.[index])
        return selected.some(answer => answer != null && String(answer) === String(option)) && Number.isFinite(points) ? sum + points : sum
      }, 0)
    }
    if (field.repeatable) {
      const entries = scope?.values?.[repeatFieldStorageKey(field.id)] || repeatFieldEntries[field.id] || []
      return entries.reduce((sum, entry) => sum + scoreValue(entry.value), 0)
    }
    return scoreValue(scope ? scope.values[field.id] : answers[field.id])
  }
  const renderSectionScore = (field, scope) => field.sectionScoreEnabled ? <div className='fb-field-score-total fb-section-score-total' role='status' aria-live='polite'><strong>Section total score: {sectionScore(field, scope)}</strong></div> : null
  const renderPreviewTree = (field, scope = null) => {
    const scopeVisibility = scope?.visibility || visibility
    if (scopeVisibility[field.id] === false) return null
    if (field.type === 'section') {
      const open = sectionOpen[field.id] ?? (field.accordionDefaultOpen !== false)
      const entries = repeatContainerList(field.id, scope)
      const title = field.accordion ? <button type='button' className='fb-live-section__toggle' aria-expanded={open} aria-controls={`fb-section-preview-${field.id}`} onClick={() => setSectionOpen(current => ({ ...current, [field.id]: !open }))}><span>{field.label}</span><Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={17} /></button> : <h3>{field.label}</h3>
      return <section style={themeStyle(field)} key={field.id} className={`fb-live-section ${field.accordion ? 'fb-live-section--accordion' : ''} ${field.repeatable ? 'fb-live-section--repeatable' : ''}`}>
        <div className='fb-live-section__heading'>{title}{field.repeatable && <button type='button' className='fb-repeat-section-add' disabled={readOnly} onClick={() => addEntry(field.id, scope)} aria-label={`Add ${field.label} entry`} title='Add entry'><Icon name='Plus' size={17} /></button>}</div>
        {field.help && <p className='fb-live-section__help'>{field.help}</p>}
        <div id={`fb-section-preview-${field.id}`} className='fb-live-section__content' hidden={field.accordion && !open}>{field.repeatable ? entries.map((entry, index) => {
          const entryScope = { containerId: field.id, entryId: entry.id, parentScope: scope, values: { ...(scope?.values || {}), ...entry.values }, visibility: calculateVisibility(form, { ...answers, ...(scope?.values || {}), ...entry.values }) }
          return <div className='fb-repeat-section-entry' key={entry.id} role='group' tabIndex={0} aria-label={`${field.label} entry ${index + 1}`}><div className='fb-repeat-section-entry__heading'><strong>Entry {index + 1}</strong><button type='button' className='fb-repeat-section-remove' disabled={readOnly || entries.length <= 1} onClick={() => removeEntry(field.id, entry.id, scope)} aria-label={`Remove ${field.label} entry ${index + 1}`} title={entries.length <= 1 ? 'At least one entry is required' : 'Remove entry'}><Icon name='Minus' size={16} /></button></div>{(field.children || []).some(child => child.type === 'multiColumnRow' && (child.children || []).length > 1) && <small className='fb-repeat-scroll-hint'>Scroll sideways to see all columns.</small>}{(field.children || []).map(child => renderPreviewTree(child, entryScope))}</div>
        }) : (field.children || []).map(child => renderPreviewTree(child, scope))}</div>
        {renderSectionScore(field, scope)}
      </section>
    }
    if (field.type === 'multiColumnRow') {
      const row = visibleRow(field, scopeVisibility)
      if (!row.children.length) return null
      if (!field.repeatable) return <div key={field.id} className={rowClass(row, 'fb-preview-row')} style={rowGridStyle(row)}>{row.children.map(child => renderPreviewTree(child, scope))}</div>
      const entries = repeatContainerList(field.id, scope)
      return <section key={field.id} className='fb-live-section fb-live-repeatable-row'><div className='fb-live-section__heading'>{showRepeatRowTitle(field) && <strong>{field.label}</strong>}<button type='button' className='fb-repeat-section-add' disabled={readOnly} onClick={() => addEntry(field.id, scope)} aria-label={`Add ${field.label || 'row'} entry`} title='Add row entry'><Icon name='Plus' size={17} /></button></div><small className='fb-repeat-scroll-hint'>Each entry repeats all columns together.</small>{entries.map((entry, index) => {
        const entryScope = { containerId: field.id, entryId: entry.id, parentScope: scope, values: { ...(scope?.values || {}), ...entry.values }, visibility: calculateVisibility(form, { ...answers, ...(scope?.values || {}), ...entry.values }) }
        return <div key={entry.id} className='fb-repeat-section-entry' role='group' aria-label={`${field.label || 'Row'} entry ${index + 1}`}><div className='fb-repeat-section-entry__heading'><strong>Entry {index + 1}</strong><button type='button' className='fb-repeat-section-remove' disabled={readOnly || entries.length <= 1} onClick={() => removeEntry(field.id, entry.id, scope)} aria-label={`Remove row entry ${index + 1}`}><Icon name='Minus' size={16} /></button></div><div className={rowClass(row, 'fb-preview-row')} style={rowGridStyle(row)}>{row.children.map(child => renderPreviewTree(child, entryScope))}</div></div>
      })}</section>
    }
    const calculated = field.type === 'calculated' ? (scope ? evaluateCalculatedFields(form.fields, { ...answers, ...scope.values }) : rootCalculated) : null
    const value = field.type === 'calculated' ? calculated[field.id] : scope ? scope.values[field.id] : answers[field.id]
    if (field.repeatable) {
      const entries = repeatFieldList(field.id, scope)
      return <section key={field.id} className='fb-live-section fb-live-repeatable-field'><div className='fb-live-section__heading'><strong>{field.label}</strong><button type='button' className='fb-repeat-section-add' disabled={readOnly} onClick={() => addRepeatFieldEntry(field.id, scope)} aria-label={`Add ${field.label} answer`} title='Add another answer'><Icon name='Plus' size={17} /></button></div>{entries.map((entry, index) => <div className='fb-repeat-section-entry' key={entry.id}><div className='fb-repeat-section-entry__heading'><strong>Answer {index + 1}</strong><button type='button' className='fb-repeat-section-remove' disabled={readOnly || entries.length <= 1} onClick={() => removeRepeatFieldEntry(field.id, entry.id, scope)} aria-label={`Remove ${field.label} answer ${index + 1}`}><Icon name='Minus' size={16} /></button></div><PreviewField field={{ ...field, id: `${field.id}--${entry.id}` }} value={entry.value} error={errors[errorKey(field.id, entry.id)]} disabled={readOnly} onChange={next => setRepeatFieldAnswer(field.id, entry.id, next, scope)} /></div>)}</section>
    }
    const key = errorKey(field.id, scope?.entryId)
    const renderedField = scope ? { ...field, id: `${field.id}--${scope.entryId}` } : field
    return <PreviewField key={field.id} field={renderedField} value={value} error={errors[key]} disabled={readOnly} onChange={value => scope ? setRepeatedAnswer(scope.containerId, scope.entryId, field.id, value, scope.parentScope || null) : setAnswer(field.id, value)} onClaimClick={async pageId => {
      setClaimPage(pageId)
      setClaimComponent(null)
      setClaimComponentError(null)
      setClaimRenderFailed(false)
      setClaimOpen(true)
      const load = PAGE_COMPONENTS[pageId]
      if (load) {
        try {
          const mod = await load()
          setClaimComponent(mod.default || mod)
        } catch (err) {
          setClaimComponentError(String(err))
        }
      }
    }} />
  }
  const renderPrintTree = (field, scope = null) => {
    const scopeVisibility = scope?.visibility || visibility
    if (scopeVisibility[field.id] === false) return null
    if (field.type === 'section') return <section style={themeStyle(field)} key={field.id} className='fb-print-section'><hr className='fb-print-section-divider'/><h2>{field.label}</h2>{field.help && <p>{field.help}</p>}{field.repeatable ? repeatContainerList(field.id, scope).map((entry, index) => {
      const entryScope = { containerId: field.id, entryId: entry.id, parentScope: scope, values: { ...(scope?.values || {}), ...entry.values }, visibility: calculateVisibility(form, { ...answers, ...(scope?.values || {}), ...entry.values }) }
      return <div key={entry.id} className='fb-print-repeat-entry'><h3>Entry {index + 1}</h3>{(field.children || []).map(child => renderPrintTree(child, entryScope))}</div>
    }) : (field.children || []).map(child => renderPrintTree(child, scope))}{renderSectionScore(field, scope)}</section>
    if (field.type === 'multiColumnRow') {
      const row = visibleRow(field, scopeVisibility)
      if (!row.children.length) return null
      if (!field.repeatable) return <div key={field.id} className={rowClass(row, 'fb-print-row')} style={rowGridStyle(row)}>{row.children.map(child => renderPrintTree(child, scope))}</div>
      return <div key={field.id} className='fb-print-repeat-entry'>{showRepeatRowTitle(field) && <h3>{field.label}</h3>}{repeatContainerList(field.id, scope).map((entry, index) => <div className='fb-print-repeat-entry' key={entry.id}><h4>Entry {index + 1}</h4><div className={rowClass(row, 'fb-print-row')} style={rowGridStyle(row)}>{row.children.map(child => renderPrintTree(child, { containerId: field.id, entryId: entry.id, values: { ...(scope?.values || {}), ...entry.values }, visibility: calculateVisibility(form, { ...answers, ...(scope?.values || {}), ...entry.values }) }))}</div></div>)}</div>
    }
    if (field.repeatable) {
      const entries = scope?.values?.[repeatFieldStorageKey(field.id)] || repeatFieldEntries[field.id] || []
      return <div key={field.id} className='fb-print-repeat-entry'><h3>{field.label}</h3>{entries.map((entry, index) => <div key={entry.id}><strong>Answer {index + 1}</strong><PrintPreviewField field={field} value={entry.value} /></div>)}</div>
    }
    const printCalculated = field.type === 'calculated' ? evaluateCalculatedFields(form.fields, scope ? { ...answers, ...scope.values } : answers) : null
    return <PrintPreviewField key={field.id} field={field} value={field.type === 'calculated' ? printCalculated[field.id] : scope ? scope.values[field.id] : answers[field.id]} />
  }
  return <ModalShell title={goalMode ? `${form.name} · Goal responses` : clinicalNoteMode ? `${form.name} · ${noteLabelText}` : 'Form preview'} subtitle={goalMode ? (readOnly ? 'Saved goal responses.' : 'Complete the goal fields, then save the goal.') : clinicalNoteMode ? `${readOnly ? `Saved ${noteLabelLower}` : 'Complete and save this form'} for ${patientName}.` : 'Test answers are temporary and will not be saved or submitted.'} onClose={onClose} fullscreen>
    <div className='fb-preview-toolbar' style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 14px', minHeight: 0, flexWrap: 'wrap' }}>
      <span><Icon name={clinicalNoteMode ? 'User' : 'Info'} size={15} /> {clinicalNoteMode ? `Patient: ${patientName} · DOB: ${patientDob} · Date: ${formatClinicalDisplayDate(formDate)}` : goalMode ? (readOnly ? 'Saved goal responses' : 'Responses are saved with the goal') : 'Preview only · answers are cleared when you close this window'}</span>
      <div className='fb-preview-print-control' style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexDirection: 'row', flexWrap: 'wrap' }}>
        <button type='button' className='fb-button fb-button--outline' style={{ margin: 0 }} onClick={startPrint} aria-describedby={!isUsableFormTitle(form.name) ? 'fb-print-title-help' : undefined}><Icon name='Printer' size={15} /> Print</button>
        {clinicalNoteMode && onSaveClinicalNotePdf && <button type='button' className='fb-button fb-button--primary' style={{ margin: 0 }} onClick={saveClinicalPdf} disabled={pdfSaving || clinicalSaving}><Icon name={pdfSaving || clinicalSaving ? 'Loader' : 'FileText'} size={15} /> {pdfSaving || clinicalSaving ? 'Preparing PDF…' : 'Save as PDF'}</button>}
        {!isUsableFormTitle(form.name) && <div id='fb-print-title-help' className='fb-preview-print-warning' role={printTitleError ? 'alert' : undefined}><strong>Form title is required to print or save as PDF.</strong><span>{clinicalNoteMode ? 'Close this note and select a published form with a valid title.' : `Close preview and enter a form title of at least 2 characters in the editor${form.status === 'Published' ? ' after creating a draft' : ''}.`}</span>{!clinicalNoteMode && <button type='button' className='fb-link-button' onClick={onClose}>Close preview to edit title</button>}</div>}
      </div>
    </div>
    <div className='fb-preview-frame'><div className='fb-preview-topbar'><span className='fb-preview-brand'>{goalMode ? 'Goal responses' : clinicalNoteMode ? noteLabelText : 'Form preview'}</span><span>{goalMode ? (readOnly ? 'Saved responses' : 'Complete responses') : clinicalNoteMode ? (readOnly ? `Saved ${noteLabelLower}` : noteLabelText) : 'Interactive test preview'}</span></div>
      <form className='fb-preview-body' onSubmit={checkPreview} noValidate>
        <div className='fb-preview-heading fb-preview-heading--branded'>{/^data:image\/(png|jpeg|webp);base64,/i.test(form.metadata?.logoDataUrl || '') && <img className='fb-form-logo' src={form.metadata.logoDataUrl} alt={`${form.name} logo`} />}<div><h2>{form.name || 'Enter a form title'}</h2><p>{form.description}</p></div><div className='fb-version-date'><strong>Version {form.version || '1.0'}</strong><strong>Date: {formatClinicalDisplayDate(formDate) === '—' ? printDate.toLocaleDateString() : formatClinicalDisplayDate(formDate)}</strong></div></div>
        {clinicalNoteMode && <div className='fb-clinical-patient-banner'><div><span>Patient</span><strong>{patientName}</strong></div><div><span>Date of birth</span><strong>{patientDob}</strong></div><div><span>Patient ID</span><strong>{patient.sequenceID || patient.patientAlternateID || patient.id || '—'}</strong></div><div><span>{noteLabelText} date</span><strong>{formatClinicalDisplayDate(formDate)}</strong></div></div>}
        {form.fields.map(field => renderPreviewTree(field))}
        {invalidRules > 0 && <p className='fb-config-warning' role='status'>{invalidRules} incomplete active logic rule(s) ignored in this preview. Configure them before publishing.</p>}
        {result && <div className={`fb-preview-result ${Object.keys(errors).length ? 'is-error' : ''}`} role='status'>{result}</div>}
        <div className='fb-preview-actions'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>{goalMode ? 'Close' : clinicalNoteMode ? 'Close note' : 'Close preview'}</button>{!readOnly && <button type='submit' className='fb-button fb-button--primary' disabled={clinicalSaving}><Icon name={clinicalSaving ? 'Loader' : onSaveClinicalNote ? 'Save' : 'Check'} size={14} /> {clinicalSaving ? 'Saving…' : onSaveClinicalNote ? (goalMode ? 'Save goal' : 'Save clinical note') : 'Check answers'}</button>}</div>
        {!clinicalNoteMode && !goalMode && <p className='fb-preview-disclaimer'>Form preview tests configured show/hide rules and answer-based scoring, and checks required fields, answer length, email, ZIP code and US state. Vital usual-range flags, BMI / MAP and other configured calculations are evaluated here; custom validation and legal-signature compliance are not.</p>}
      </form>
    </div>
    <div className='fb-print-document' ref={printDocumentRef} aria-hidden='true'>{isUsableFormTitle(form.name) ? <><header className='fb-print-header'>{/^data:image\/(png|jpeg|webp);base64,/i.test(form.metadata?.logoDataUrl || '') && <img className='fb-form-logo' src={form.metadata.logoDataUrl} alt='' />}<h1>{form.name || 'Enter a form title'}</h1>{form.description && <p>{form.description}</p>}<div className='fb-print-header-accent'></div><div className='fb-print-version-date'><div><strong>Version</strong><span>{form.version || '1.0'}</span></div><span className='fb-meta-divider'>|</span><div><strong>Date</strong><span>{documentDate.toLocaleDateString()}</span></div></div></header>{clinicalNoteMode && <><div className='fb-print-patient-strip'><div className='fb-print-patient-item'><strong>Full name</strong><span>{patientName}</span></div><div className='fb-print-patient-item'><strong>Date of birth</strong><span>{patientDob}</span></div><div className='fb-print-patient-item'><strong>Patient ID</strong><span>{patient.sequenceID || patient.patientAlternateID || patient.id || '—'}</span></div><div className='fb-print-patient-item'><strong>Visit date</strong><span>{documentDate.toLocaleDateString()}</span></div></div><div className='fb-print-section-label'>Patient Information</div></>}{form.fields.map(field => renderPrintTree(field))}</> : <p>A valid form title is required before printing this preview.</p>}</div>
    {claimOpen && <div className='fb-claim-modal-overlay' onClick={event => { if (event.target === event.currentTarget) setClaimOpen(false) }}><div className='fb-claim-modal' onClick={event => event.stopPropagation() }><button type='button' className='fb-link-button' onClick={() => setClaimOpen(false)}>Close</button><div className='fb-claim-modal__body'><span className='fb-panel-kicker'>NEW CLAIM</span>{claimComponentError ? <><h2>Page could not be loaded</h2><p>{claimComponentError}</p><small>Make sure the component path for this sidebar page exists and exports a React component.</small></> : claimRenderFailed ? <><h2>{SIDEBAR_PAGES.find(tab => tab.id === claimPage)?.name || 'Sidebar page'}</h2><p>This page could not be rendered in preview.</p><small>It requires app context (router, API) that is only available in the published application.</small></> : claimComponent ? <ErrorBoundary onError={() => setClaimRenderFailed(true)}><ClaimComponent /></ErrorBoundary> : claimPage ? <><h2>{SIDEBAR_PAGES.find(tab => tab.id === claimPage)?.name || 'Sidebar page'}</h2><p>Loading page component…</p></> : <><h2>New claim</h2><p>No sidebar page is configured for this button.</p><small>Open the New claim button’s Field Settings and select a sidebar page.</small></>}</div></div></div>}
  </ModalShell>
}

// Shared Goals mode retains the Form Builder editor and answer engine, but not
// form publication/versioning, mapping, distribution or clinical-note APIs.
export function createGoalBuilderForm(source = null) {
  const draft = createDraft(source || makeNewForm())
  const cleanFields = fields => (fields || []).map(field => {
    const { mapping, mappingCode, ...rest } = field
    return { ...rest, ...(field.type === 'signature' ? { signatureMethod:'draw' } : {}), ...(Array.isArray(field.children) ? { children:cleanFields(field.children) } : {}) }
  })
  return { ...draft, status:'Draft', fields:cleanFields(draft.fields) }
}
// Starter questions are editable prompts, not targets or recommendations.
// SMART target/deadline fields remain in the Goals workflow.
export function createGoalStarterForm(template) {
  const questions = {
    diabetes: [['Current routine', 'Describe the current diabetes self-management routine.'], ['Barriers and support', 'What challenges or support matter to the patient?'], ['Agreed next step', 'Record an individualized next step.']],
    hypertension: [['Current monitoring routine', 'Describe the current blood pressure monitoring routine.'], ['Barriers and support', 'What challenges or support matter to the patient?'], ['Agreed next step', 'Record an individualized next step.']],
    weight: [['Current routine', 'Describe the current routine relevant to this goal.'], ['Barriers and support', 'What challenges or support matter to the patient?'], ['Agreed next step', 'Record an individualized next step.']],
    smoking: [['Current tobacco use', 'Describe the current tobacco-use pattern.'], ['Triggers and support', 'Record relevant triggers and available support.'], ['Agreed next step', 'Record an individualized next step.']],
    behavioral: [['Patient priority', 'Describe what matters to the patient.'], ['Barriers and support', 'Record relevant challenges and support.'], ['Agreed next step', 'Record an individualized next step.']],
    'post-surgery': [['Recovery priority', 'Describe the recovery priority selected with the patient.'], ['Recovery barriers and support', 'Record relevant challenges and support.'], ['Agreed next step', 'Record an individualized next step.']],
  }
  const form = createGoalBuilderForm()
  const name = `${template?.title || 'Custom'} goal`
  const fields = (questions[template?.id] || [['Patient priority', 'Describe what matters to the patient.'], ['Agreed next step', 'Record an individualized next step.']]).map(([label, help]) => ({ ...createField('longText'), label, help, required:false }))
  return createGoalBuilderForm({ ...form, name, description:template?.description || '', metadata:{ ...form.metadata, title:name }, fields })
}
export function GoalFormEditor({ form, onChange, onSave, onBack, saving = false, saveLabel = 'Save template', onNotify = () => {} }) {
  return <EditorView goalMode goalSaveLabel={saveLabel} form={form} onBack={onBack} saving={saving} onSave={onSave} onPublish={onSave} onStartDraft={() => {}} onNotify={onNotify} onUpdateForm={next => onChange(current => createGoalBuilderForm(typeof next === 'function' ? next(current) : next))}/>
}
export function GoalResponseModal({ form, response = {}, onClose, onSave, readOnly = false }) {
  const themeHost = typeof document !== 'undefined' ? document.querySelector('.fb-page:not(.fb-preview-portal):not(.fb-toolbar-overlay)') : null
  return createPortal(<div className='fb-page fb-page--editor fb-preview-portal' style={portalTheme(themeHost)}><PreviewModal goalMode form={createGoalBuilderForm(form)} readOnly={readOnly} initialAnswers={response.answers} initialRepeatEntries={response.repeatEntries} initialRepeatFieldEntries={response.repeatFieldEntries} onClose={onClose} onSaveClinicalNote={onSave}/></div>, document.body)
}

export function ClinicalNoteModal(props) {
  const themeHost = typeof document !== 'undefined' ? document.querySelector('.fb-page') : null
  return createPortal(<div className='fb-page fb-page--editor fb-preview-portal' style={portalTheme(themeHost)}><PreviewModal {...props} /></div>, document.body)
}

function VersionsModal({ form, onClose, onUpdateForm, onNotify, onCompare }) {
  const versions = form.versions || []
  const [menuId, setMenuId] = useState(null)
  const [menuPosition, setMenuPosition] = useState({ top: 8, left: 8 })
  const [busyVersionId, setBusyVersionId] = useState('')
  const [deleteCandidate, setDeleteCandidate] = useState(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const menuTriggerRef = useRef(null)
  const menuRef = useRef(null)

  useLayoutEffect(() => {
    if (menuId == null || !menuTriggerRef.current || !menuRef.current) return
    const triggerRect = menuTriggerRef.current.getBoundingClientRect()
    const menuRect = menuRef.current.getBoundingClientRect()
    const menuWidth = menuRect.width || 248
    const menuHeight = menuRect.height || 132
    const left = Math.max(8, Math.min(triggerRect.right - menuWidth, window.innerWidth - menuWidth - 8))
    let top = triggerRect.bottom + 4
    if (top + menuHeight > window.innerHeight - 8) top = triggerRect.top - menuHeight - 4
    top = Math.max(8, Math.min(top, window.innerHeight - menuHeight - 8))
    setMenuPosition(current => current.top === top && current.left === left ? current : { top, left })
  }, [menuId])

  useEffect(() => {
    if (menuId == null) return undefined
    const closeIfOutside = event => {
      if (menuRef.current?.contains(event.target) || menuTriggerRef.current?.contains(event.target)) return
      setMenuId(null)
    }
    const closeOnViewportChange = () => setMenuId(null)
    document.addEventListener('mousedown', closeIfOutside)
    window.addEventListener('resize', closeOnViewportChange)
    window.addEventListener('scroll', closeOnViewportChange, true)
    return () => {
      document.removeEventListener('mousedown', closeIfOutside)
      window.removeEventListener('resize', closeOnViewportChange)
      window.removeEventListener('scroll', closeOnViewportChange, true)
    }
  }, [menuId])

  const versionMenuItemStyle = { display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 34, border: 0, borderRadius: 6, padding: '7px 9px', color: '#24323b', background: '#fff', font: 'inherit', fontSize: 12, textAlign: 'left', cursor: 'pointer' }

  const createVersion = () => {
    const nextVersion = nextVersionLabel(form.version)
    onUpdateForm(current => ({
      ...current,
      status: 'Draft',
      version: nextVersion,
      _draftFromPublished: current.status === 'Published' || current._server?.status === 'Published',
      versions: [{ version: nextVersion, status: 'Draft', created: 'Not saved yet', author: 'You' }, ...(current.versions || [])],
    }))
    onNotify(`Draft version ${nextVersion} ready to edit`)
  }
  const restoreVersion = async version => {
    setMenuId(null)
    const formId = form._server?.formId || form.formId
    const versionId = version.versionId || version.publicId || version.id
    if (!formId || !versionId) {
      onNotify('This history entry has no version ID, so the exact version cannot be loaded.')
      return
    }
    const requestKey = String(versionId)
    setBusyVersionId(requestKey)
    try {
      const loaded = await formBuilderApi.getForm({ formId, versionId })
      const sourceStatus = String(loaded._server?.status || loaded.status || version.status || 'Published')
      onUpdateForm(current => ({
        ...current,
        ...loaded,
        status: 'Draft',
        _draftFromPublished: sourceStatus.toLowerCase() === 'published',
        _server: { ...(loaded._server || {}), formId, versionId, status: sourceStatus },
        versions: [{ ...version, status: 'Draft', created: 'Not saved yet', author: 'You' }, ...(current.versions || []).filter(item => item.version !== version.version)],
      }))
      onNotify(`Version ${version.version} loaded as a working draft`)
    } catch (error) {
      onNotify(error?.message || `Version ${version.version} could not be loaded.`)
    } finally {
      setBusyVersionId('')
    }
  }
  const deleteVersion = (version, index) => {
    setMenuId(null)
    const versionId = version.versionId || version.publicId || version.id || (index === 0 ? form._server?.versionId || form.versionId : null)
    if (!versionId) {
      onNotify('This history entry has no exact version ID and cannot be removed safely.')
      return
    }
    setDeleteError('')
    setDeleteCandidate({ ...version, _selectedVersionId: String(versionId) })
  }
  const confirmRemoveVersion = async () => {
    if (!deleteCandidate || deleteBusy) return
    const versionId = deleteCandidate._selectedVersionId || deleteCandidate.versionId || deleteCandidate.publicId || deleteCandidate.id
    setDeleteBusy(true)
    setDeleteError('')
    try {
      await formBuilderApi.deleteFormVersion({ versionId })
      const versionIdentity = String(versionId)
      onUpdateForm(current => ({
        ...current,
        versions: (current.versions || []).filter(item => {
          const itemId = item.versionId || item.publicId || item.id
          return itemId ? String(itemId) !== versionIdentity : String(item.version) !== String(deleteCandidate.version)
        }),
      }))
      setDeleteCandidate(null)
      onNotify(`Version ${deleteCandidate.version} deleted`)
    } catch (error) {
      const reference = error?.correlationId ? ` Reference: ${error.correlationId}` : ''
      setDeleteError(`${error?.message || 'The version could not be deleted.'}${reference}`)
    } finally {
      setDeleteBusy(false)
    }
  }
  const compareVersion = version => {
    setMenuId(null)
    onCompare(version)
  }
  const compareCandidate = versions.find(version => Boolean(version.versionId || version.publicId || version.id) && Boolean(form._server?.formId || form.formId))

  return <><ModalShell title='Version history' subtitle='Review immutable published versions and working drafts before you continue.' onClose={onClose} wide>
    <div className='fb-current-version'>
      <span className='fb-version-mark'><Icon name='GitCommit' size={17} /></span>
      <div><span>Current working version</span><strong>v{form.version}</strong><small>{form.status === 'Published' ? 'Published and locked' : 'Editable draft'}</small></div>
      <StatusBadge status={form.status} />
    </div>
    {versions.length ? <div className='fb-version-list'>{versions.map((version, index) => {
      const key = version.versionId || version.publicId || version.id || `${version.version}-${version.created || index}`
      const versionId = version.versionId || version.publicId || version.id
      const canCompare = Boolean((form._server?.formId || form.formId) && versionId)
      const isLoadingVersion = busyVersionId === String(versionId || '')
      return <div className={`fb-version-row ${index === 0 ? 'is-current' : ''}`} key={key}>
        <span className='fb-version-line'><i /><b /></span>
        <div><strong>v{version.version}</strong>{index === 0 && <span className='fb-current-label'>Current</span>}<small>{version.created || 'Saved version'} · {version.author || 'Practice user'}</small></div>
        <StatusBadge status={version.status || 'Draft'} />
        <button type='button' className='fb-icon-button fb-icon-button--tiny' aria-label={`More actions for version ${version.version}`} aria-expanded={menuId === key} onClick={event => {
          if (menuId === key) { setMenuId(null); return }
          menuTriggerRef.current = event.currentTarget
          setMenuPosition({ top: 8, left: 8 })
          setMenuId(key)
        }}><Icon name='MoreHorizontal' size={14} /></button>
        {menuId === key && createPortal(<div ref={menuRef} role='menu' onMouseDown={event => event.stopPropagation()} style={{ position: 'fixed', top: menuPosition.top, left: menuPosition.left, zIndex: 2000, display: 'grid', gap: 3, width: 248, maxWidth: 'calc(100vw - 16px)', border: '1px solid #dce5e3', borderRadius: 9, padding: 6, color: '#24323b', background: '#fff', boxShadow: '0 12px 28px rgba(22,48,55,.2)' }}>
          <button type='button' role='menuitem' onClick={() => restoreVersion(version)} disabled={Boolean(busyVersionId)} style={versionMenuItemStyle}><Icon name={isLoadingVersion ? 'Loader' : 'RotateCcw'} size={13} /> {isLoadingVersion ? 'Loading version…' : 'Open as working draft'}</button>
          <button type='button' role='menuitem' disabled={!canCompare || Boolean(busyVersionId)} onClick={() => compareVersion(version)} style={versionMenuItemStyle}><Icon name='GitMerge' size={13} /> Compare with current</button>
          <button type='button' role='menuitem' onClick={() => deleteVersion(version, index)} disabled={Boolean(busyVersionId)} style={versionMenuItemStyle}><Icon name='Trash2' size={13} /> Remove from history</button>
        </div>, document.body)}
      </div>
    })}</div> : <div className='fb-empty-state fb-empty-state--compact'><span className='fb-empty-state__icon'><Icon name='GitCommit' size={18} /></span><h3>No version history yet</h3><p>Save this draft to create the first server-backed version.</p></div>}
    <button type='button' className='fb-version-create' onClick={createVersion}><Icon name='Plus' size={14} /> Create new draft version</button>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={onClose}>Close</button><button type='button' className='fb-button fb-button--outline' disabled={!compareCandidate} onClick={() => compareCandidate && onCompare(compareCandidate)}><Icon name='GitMerge' size={15} /> Compare versions</button></div>
  </ModalShell>
  {deleteCandidate && <ModalShell title={`Delete version v${deleteCandidate.version}?`} subtitle='Confirm to request deletion of this exact version.' onClose={() => { if (!deleteBusy) { setDeleteCandidate(null); setDeleteError('') } }} busy={deleteBusy}>
    <div className='fb-bulk-confirm'><span className='fb-bulk-confirm__icon' aria-hidden='true'><Icon name='AlertTriangle' size={21} /></span><div><h3>This will permanently delete the selected version from history.</h3><p>The server will block deletion if the version is associated with a clinical note.</p>{deleteError && <p className='fb-library-delete-error' role='alert'>{deleteError}</p>}</div></div>
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--quiet' disabled={deleteBusy} onClick={() => { setDeleteCandidate(null); setDeleteError('') }}>Cancel</button><button type='button' className='fb-button fb-button--primary' disabled={deleteBusy} onClick={confirmRemoveVersion}><Icon name={deleteBusy ? 'Loader' : 'Trash2'} size={14} /> {deleteBusy ? 'Deleting…' : 'Delete version'}</button></div>
  </ModalShell>}
  </>
}

function VersionCompareModal({ current, previous, summary, error, onClose }) {
  const currentFields = flattenFields(current.fields || [])
  const previousFields = flattenFields(previous?.fields || [])
  const currentByKey = new Map(currentFields.filter(field => field.key).map(field => [field.key, field]))
  const previousByKey = new Map(previousFields.filter(field => field.key).map(field => [field.key, field]))
  const keys = [...new Set([...previousByKey.keys(), ...currentByKey.keys()])]
  const rows = keys.map(key => {
    const before = previousByKey.get(key)
    const after = currentByKey.get(key)
    const changed = before && after && JSON.stringify({ type: before.type, label: before.label, required: before.required, mapping: before.mapping }) !== JSON.stringify({ type: after.type, label: after.label, required: after.required, mapping: after.mapping })
    return { key, before, after, status: !before ? 'Added' : !after ? 'Removed' : changed ? 'Changed' : 'Unchanged' }
  })
  const changedRows = rows.filter(row => row.status !== 'Unchanged')
  const hasSnapshot = Boolean(previous)

  return <ModalShell title='Compare versions' subtitle={`Current v${current.version} compared with v${summary?.version || 'selected version'}.`} onClose={onClose} wide>
    <div className='fb-compare-summary'><div><span>Current</span><strong>v{current.version}</strong><small>{current.status}</small></div><Icon name='ArrowRight' size={17} /><div><span>Selected</span><strong>v{summary?.version || '—'}</strong><small>{summary?.status || (hasSnapshot ? 'Loaded' : 'Summary only')}</small></div></div>
    {error && <div className='fb-inline-callout fb-inline-callout--amber' role='alert'><Icon name='AlertCircle' size={15} /><span>The selected version could not be loaded. Showing its saved summary.</span></div>}
    {!hasSnapshot && <div className='fb-inline-callout fb-inline-callout--teal' role='status'><Icon name='Info' size={15} /><span>This version summary has no server version ID, so the complete field snapshot is not available from the backend.</span></div>}
    {hasSnapshot ? <div className='fb-compare-table'><div className='fb-compare-row fb-compare-row--header'><span>Field key</span><span>Previous</span><span>Current</span><span>Change</span></div>{changedRows.length ? changedRows.map(row => <div className='fb-compare-row' key={row.key}><strong>{row.key}</strong><span>{row.before ? `${row.before.label} · ${row.before.type}` : '—'}</span><span>{row.after ? `${row.after.label} · ${row.after.type}` : '—'}</span><span className={`fb-compare-change fb-compare-change--${row.status.toLowerCase()}`}>{row.status}</span></div>) : <div className='fb-compare-empty'><Icon name='CheckCircle' size={16} /><span>No field changes between these snapshots.</span></div>}</div> : <div className='fb-compare-summary-card'><div><span>Version</span><strong>v{summary?.version || '—'}</strong></div><div><span>Status</span><strong>{summary?.status || '—'}</strong></div><div><span>Created</span><strong>{summary?.created || '—'}</strong></div><div><span>Author</span><strong>{summary?.author || 'Practice user'}</strong></div></div>}
    <div className='fb-modal-footer'><button type='button' className='fb-button fb-button--primary' onClick={onClose}>Done</button></div>
  </ModalShell>
}
function ModalShell({ title, subtitle, onClose, children, wide = false, fullscreen = false, busy = false, className = '' }) {
  return <div className={`fb-modal-backdrop ${fullscreen ? 'fb-modal-backdrop--fullscreen' : ''}`} role='presentation' onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className={`fb-modal ${className} ${wide ? 'fb-modal--wide' : ''} ${fullscreen ? 'fb-modal--fullscreen' : ''}`} style={fullscreen ? { margin: 10, width: 'calc(100% - 20px)', height: 'calc(100% - 20px)', maxWidth: 'none', maxHeight: 'none', border: '2px solid #b45332', borderRadius: 10, boxSizing: 'border-box' } : undefined} role='dialog' aria-modal='true' aria-labelledby='fb-modal-title'><header className='fb-modal-header'><div><h2 id='fb-modal-title'>{title}</h2><p>{subtitle}</p></div><button type='button' className='fb-icon-button' onClick={onClose} disabled={busy} aria-label='Close dialog'><Icon name='X' size={17} /></button></header>{children}</section></div>
}

export default function FormBuilder() {
  const [listFilters, setListFilters] = useState({ status: 'All', search: '', tag: null, page: 1, pageSize: 10 })
  const formList = useLocalFormBuilderList(listFilters)
  const wasInEditorRef = useRef(false)
  const [editorRef, setEditorRef] = useState(null)
  const [editorForm, setEditorForm] = useState(null)
  const [toast, setToast] = useState(null)
  const [lastSavedAt, setLastSavedAt] = useState(null)
  const [autosaveNextAt, setAutosaveNextAt] = useState(null)
  const [autosaveFailed, setAutosaveFailed] = useState(false)
  const toastTimer = useRef(null)
  const latestEditorFormRef = useRef(null)
  const lastPersistedSnapshotRef = useRef('')
  const persistFormRef = useRef(null)
  const autosaveInFlightRef = useRef(false)
  const savePendingRef = useRef(false)
  const autosaveNextAtRef = useRef(null)

  const detail = useLocalFormBuilderDetail(editorRef?.formId, editorRef?.versionId)
  const createMutation = useLocalMutation(({ form }) => formBuilderApi.createForm(form))
  const saveMutation = useLocalMutation(({ form }) => formBuilderApi.saveDraft(form))
  const publishMutation = useLocalMutation(({ form }) => formBuilderApi.publishForm(form))
  const statusMutation = useLocalMutation(({ form, status }) => formBuilderApi.setFormStatus(form, status))
  const duplicateMutation = useLocalMutation(variables => formBuilderApi.duplicateForm(variables))

  const forms = formList.forms
  const saving = createMutation.isPending || saveMutation.isPending || publishMutation.isPending
  savePendingRef.current = saving

  // Each notification gets its own full three seconds, even if the same
  // message is triggered repeatedly. Manual close also cancels the timer.
  const notify = message => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = null
    setToast(message)
    if (message) toastTimer.current = window.setTimeout(() => { toastTimer.current = null; setToast(null) }, 3000)
  }
  useEffect(() => () => { if (toastTimer.current !== null) window.clearTimeout(toastTimer.current) }, [])
  const scheduleAutosaveAt = timestamp => {
    autosaveNextAtRef.current = timestamp
    setAutosaveNextAt(timestamp)
  }
  const resetAutosaveClock = savedAt => {
    setLastSavedAt(savedAt || null)
    setAutosaveFailed(false)
    scheduleAutosaveAt(Date.now() + 120000)
  }
  const updateListFilters = patch => setListFilters(current => ({ ...current, ...patch }))

  useEffect(() => {
    if (editorRef?.formId || editorRef?.newForm) {
      wasInEditorRef.current = true
      return
    }
    if (wasInEditorRef.current) {
      wasInEditorRef.current = false
      void formList.refetch()
    }
  }, [editorRef, formList.refetch])

  useEffect(() => {
    if (!editorRef?.formId || !detail.form) return
    const latest = latestEditorFormRef.current
    if (latest && JSON.stringify(latest) !== lastPersistedSnapshotRef.current) return
    const loadedDraft = createDraft(detail.form)
    latestEditorFormRef.current = loadedDraft
    lastPersistedSnapshotRef.current = JSON.stringify(loadedDraft)
    const savedAtValue = detail.form._server?.updatedAtUtc || detail.form.updatedAtUtc || detail.form.updated
    const parsedSavedAt = savedAtValue && savedAtValue !== 'Not saved yet' ? new Date(savedAtValue) : null
    resetAutosaveClock(parsedSavedAt && !Number.isNaN(parsedSavedAt.getTime()) ? parsedSavedAt : null)
    setEditorForm(loadedDraft)
  }, [detail.form, editorRef?.formId, editorRef?.versionId])

  useEffect(() => {
    latestEditorFormRef.current = editorForm
  }, [editorForm])

  const openForm = form => {
    const formId = form.formId || form.publicId || form.id
    if (!formId) {
      notify('This form has no server ID and cannot be opened.')
      return
    }
    latestEditorFormRef.current = null
    setEditorRef({ formId, versionId: form.versionId || null })
    setEditorForm(null)
  }

  const createForm = () => {
    const draft = createDraft(makeNewForm())
    latestEditorFormRef.current = draft
    lastPersistedSnapshotRef.current = ''
    resetAutosaveClock(null)
    setEditorRef({ newForm: true })
    setEditorForm(draft)
  }

  const useTemplate = templateId => {
    const templateFields = TEMPLATE_FIELDS[templateId]
    const template = FORM_TEMPLATES.find(item => item.id === templateId)
    if (!template || !Array.isArray(templateFields)) return
    const baseForm = makeNewForm(true)
    const draft = createDraft({
      ...baseForm,
      name: template?.name || baseForm.name,
      description: template?.description || baseForm.description,
      tags: ['Template'],
      accent: template?.accent || baseForm.accent,
    }, templateFields)
    latestEditorFormRef.current = draft
    lastPersistedSnapshotRef.current = ''
    resetAutosaveClock(null)
    setEditorRef({ newForm: true })
    setEditorForm(draft)
  }

  const updateForm = updater => setEditorForm(current => {
    const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater }
    latestEditorFormRef.current = next
    return next
  })

  const reloadLatestForm = async form => {
    const formId = form?._server?.formId || form?.formId
    if (!formId) return null
    try {
      const latest = await formBuilderApi.getForm({ formId, versionId: null })
      const latestDraft = createDraft(latest)
      latestEditorFormRef.current = latestDraft
      lastPersistedSnapshotRef.current = JSON.stringify(latestDraft)
      const savedAtValue = latest._server?.updatedAtUtc || latest.updatedAtUtc || latest.updated
      const parsedSavedAt = savedAtValue && savedAtValue !== 'Not saved yet' ? new Date(savedAtValue) : null
      resetAutosaveClock(parsedSavedAt && !Number.isNaN(parsedSavedAt.getTime()) ? parsedSavedAt : null)
      setEditorForm(latestDraft)
      setEditorRef({ formId: latest._server?.formId || latest.formId || formId, versionId: latest._server?.versionId || latest.versionId || null })
      return latest
    } catch {
      notify('The latest form version could not be loaded. Please try again.')
      return null
    }
  }

  const persistForm = async (nextForm, { automatic = false } = {}) => {
    if (!nextForm) return null
    if (automatic && !isUsableFormTitle(nextForm.name)) return null
    const startsDraftFromPublished = nextForm._draftFromPublished === true ||
      nextForm.status === 'Published' ||
      nextForm._server?.status === 'Published'
    const next = {
      ...nextForm,
      name: nextForm.name || 'Untitled clinical form',
      // SaveDraft creates the next draft from an immutable published version.
      // The marker is client-only; formBuilderApi never serializes it.
      status: startsDraftFromPublished ? 'Draft' : nextForm.status,
      _draftFromPublished: startsDraftFromPublished,
    }
    const submittedSnapshot = JSON.stringify(next)
    latestEditorFormRef.current = next
    try {
      const hasServerId = Boolean(next._server?.formId || next.formId)
      const saved = hasServerId
        ? await saveMutation.mutateAsync({ form: next })
        : await createMutation.mutateAsync({ form: next })
      const persisted = saved
      const savedDraft = createDraft(persisted)
      lastPersistedSnapshotRef.current = JSON.stringify(savedDraft)
      resetAutosaveClock(new Date())
      const latest = latestEditorFormRef.current
      if (automatic && !latest) return persisted
      const hasNewerEdits = Boolean(latest && JSON.stringify(latest) !== submittedSnapshot)
      const editorValue = hasNewerEdits ? {
        ...latest,
        formId: persisted.formId || persisted._server?.formId || latest.formId,
        versionId: persisted.versionId || persisted._server?.versionId || latest.versionId,
        status: persisted.status || 'Draft',
        _draftFromPublished: false,
        _server: persisted._server || latest._server,
      } : savedDraft
      latestEditorFormRef.current = editorValue
      setEditorForm(editorValue)
      setEditorRef({
        formId: persisted._server?.formId || persisted.formId || null,
        versionId: persisted._server?.versionId || persisted.versionId || null,
      })
      if (automatic) notify('Draft autosaved')
      return persisted
    } catch (error) {
      if (error?.status === 409 && editorRef?.formId) {
        await reloadLatestForm(next)
        notify('This form changed elsewhere. The latest version was reloaded.')
        return null
      }
      setAutosaveFailed(true)
      scheduleAutosaveAt(Date.now() + 120000)
      notify(error?.message || 'The form could not be saved.')
      return null
    }
  }

  const saveForm = async nextForm => {
    const persisted = await persistForm(nextForm)
    if (persisted) notify('Draft saved securely')
    return persisted
  }

  persistFormRef.current = persistForm
  useEffect(() => {
    if (!editorRef?.formId && !editorRef?.newForm) {
      autosaveNextAtRef.current = null
      setAutosaveNextAt(null)
      return undefined
    }
    scheduleAutosaveAt(Date.now() + 120000)
    let timer = null
    let cancelled = false
    const checkAutosave = async () => {
      if (cancelled) return
      const now = Date.now()
      const dueAt = autosaveNextAtRef.current
      if (!dueAt || now < dueAt) {
        timer = window.setTimeout(checkAutosave, Math.max(250, (dueAt || now + 1000) - now))
        return
      }
      const current = latestEditorFormRef.current
      const serverState = String(current?._server?.status || current?.status || '').toLowerCase()
      if (!current) {
        scheduleAutosaveAt(now + 120000)
        timer = window.setTimeout(checkAutosave, 120000)
        return
      }
      if (autosaveInFlightRef.current || savePendingRef.current) {
        timer = window.setTimeout(checkAutosave, 1000)
        return
      }
      if (!isUsableFormTitle(current.name) || (serverState === 'published' && current._draftFromPublished !== true) || ['locked', 'signed'].includes(serverState)) {
        scheduleAutosaveAt(now + 120000)
        timer = window.setTimeout(checkAutosave, 120000)
        return
      }
      const snapshot = JSON.stringify(current)
      if (!snapshot || snapshot === lastPersistedSnapshotRef.current) {
        scheduleAutosaveAt(now + 120000)
        timer = window.setTimeout(checkAutosave, 120000)
        return
      }
      autosaveInFlightRef.current = true
      try {
        const saved = await persistFormRef.current?.(current, { automatic: true })
        if (!saved) {
          setAutosaveFailed(true)
          scheduleAutosaveAt(Date.now() + 120000)
        }
      } finally {
        autosaveInFlightRef.current = false
      }
      if (cancelled) return
      const nextDueAt = autosaveNextAtRef.current || Date.now() + 120000
      timer = window.setTimeout(checkAutosave, Math.max(250, nextDueAt - Date.now()))
    }
    timer = window.setTimeout(checkAutosave, 120000)
    return () => { cancelled = true; if (timer !== null) window.clearTimeout(timer) }
  }, [editorRef?.formId, editorRef?.versionId, editorRef?.newForm])

  const startDraft = form => {
    if (!isUsableFormTitle(form?.name)) {
      notify('Add a form title before creating a draft.')
      return
    }
    const next = {
      ...form,
      status: 'Draft',
      version: nextVersionLabel(form.version),
      _draftFromPublished: true,
      _server: { ...(form._server || {}), status: 'Published' },
      versions: [
        { version: nextVersionLabel(form.version), status: 'Draft', created: 'Not saved yet', author: 'You' },
        ...(form.versions || []),
      ],
    }
    setEditorForm(createDraft(next))
    notify('New draft started. Save it when your changes are ready.')
  }

  const publishForm = async formToPublish => {
    try {
      let current = formToPublish || editorForm
      current = await persistForm(current)
      if (!current) return null
      const published = await publishMutation.mutateAsync({ form: current })
      const publishedDraft = createDraft(published)
      latestEditorFormRef.current = publishedDraft
      lastPersistedSnapshotRef.current = JSON.stringify(publishedDraft)
      setEditorForm(publishedDraft)
      notify('Form published and ready for delivery')
      return published
    } catch (error) {
      if (error?.status === 409 && editorRef?.formId) {
        await reloadLatestForm(formToPublish || editorForm)
        notify('This form changed elsewhere. The latest version was reloaded.')
        return null
      }
      notify(error?.message || 'The form could not be published.')
      return null
    }
  }

  const archiveForm = async form => {
    const status = form.status === 'Archived' ? 'Draft' : 'Archived'
    try {
      const formId = form.formId || form.publicId || form.id
      const detailForm = await formBuilderApi.getForm({ formId, versionId: form.versionId || null })
      await statusMutation.mutateAsync({ form: detailForm, status })
      notify(status === 'Archived' ? 'Form archived' : 'Form restored')
    } catch (error) {
      notify(error?.message || 'The form status could not be changed.')
    }
  }

  const deleteLibraryForm = async form => {
    const formId = form.formId || form.publicId || form.id
    if (!formId) throw new Error('This form has no server ID and cannot be deleted.')
    await formBuilderApi.deleteForm({ formId })
    notify('Delete request accepted')
    // React Query refetch can resolve with an error result instead of rejecting.
    // The delete has already succeeded, so refresh errors are reported separately.
    try {
      const refreshed = await formList.refetch()
      if (refreshed?.error || refreshed?.isError) notify('Delete request accepted, but the library could not be refreshed.')
    } catch {
      notify('Delete request accepted, but the library could not be refreshed.')
    }
  }

  const renameForm = async form => {
    const name = form.name
    if (!name || !name.trim()) return
    try {
      const formId = form.formId || form.publicId || form.id
      const detailForm = await formBuilderApi.getForm({ formId, versionId: form.versionId })
      const startsDraftFromPublished = detailForm.status === 'Published' || detailForm._server?.status === 'Published'
      const next = {
        ...detailForm,
        name: name.trim(),
        metadata: { ...detailForm.metadata, title: name.trim() },
        status: startsDraftFromPublished ? 'Draft' : detailForm.status,
        _draftFromPublished: startsDraftFromPublished,
      }
      await saveMutation.mutateAsync({ form: next })
      notify('Form renamed')
      Promise.resolve(formList.refetch()).catch(() => notify('Form renamed, but the library could not be refreshed.'))
    } catch (error) {
      notify(error?.message || 'The form could not be renamed.')
    }
  }

  const duplicateForm = async form => {
    try {
      await duplicateMutation.mutateAsync({
        formId: form.formId || form.publicId || form.id,
        versionId: form.versionId,
        newName: `${form.name} copy`,
      })
      notify('Form duplicated')
    } catch (error) {
      notify(error?.message || 'The form could not be duplicated.')
    }
  }

  const closeEditor = () => {
    latestEditorFormRef.current = null
    setEditorRef(null)
    setEditorForm(null)
  }

  if (editorRef?.formId && !editorForm) {
    return (
      <div className='fb-page'>
        <div className='fb-empty-state'>
          <span className='fb-empty-state__icon'><Icon name={detail.error ? 'AlertCircle' : 'Loader'} size={22} /></span>
          <h3>{detail.error ? 'Unable to open form' : 'Loading form'}</h3>
          <p>{detail.error ? 'The form definition could not be loaded from the backend.' : 'Loading the complete dynamic field definition…'}</p>
          <div className='fb-empty-state__actions'>
            {detail.error && <button type='button' className='fb-button fb-button--primary' onClick={() => detail.refetch()}>Retry</button>}
            <button type='button' className='fb-button fb-button--quiet' onClick={closeEditor}>Back to library</button>
          </div>
        </div>
        <Toast toast={toast} onClose={() => notify(null)} />
      </div>
    )
  }

  if (editorForm) {
    const autosaveDirty = JSON.stringify(editorForm) !== lastPersistedSnapshotRef.current
    return <EditorView form={editorForm} onBack={closeEditor} onSave={saveForm} onPublish={publishForm} onStartDraft={startDraft} onUpdateForm={updateForm} toast={toast} onNotify={notify} saving={saving} autosaveDirty={autosaveDirty} lastSavedAt={lastSavedAt} autosaveNextAt={autosaveNextAt} autosaveFailed={autosaveFailed} />
  }

  return <><LibraryView forms={forms} total={formList.total} page={listFilters.page} pageSize={listFilters.pageSize} loading={formList.isLoading || formList.isFetching} error={formList.error} onRetry={() => formList.refetch()} onFiltersChange={updateListFilters} onOpen={openForm} onCreate={createForm} onUseTemplate={useTemplate} onArchive={archiveForm} onRename={renameForm} onDuplicate={duplicateForm} onDelete={deleteLibraryForm} /><Toast toast={toast} onClose={() => notify(null)} /></>
}
