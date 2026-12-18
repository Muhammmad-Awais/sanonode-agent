import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as Feather from 'react-feather'
import ClinicalNoteModal from './ClinicalNoteModal.jsx'
import '../FormBuilder/form-builder.css'
import { buildClinicalNoteAnswers, createClinicalNote, getClinicalFormDetail, getClinicalNote, getClinicalNotePdfHistory, getClinicalNoteRevision, getClinicalNoteRevisions, getClinicalNotePatients, getClinicalNotes, getPublishedClinicalForms, updateClinicalNote, uploadClinicalNotePdf } from './clinicalNotesApi.js'
import { generateClinicalNotePdf } from './clinicalNotePdf.js'
import './clinical-notes.css'

const Icon = ({ name, size = 16, ...props }) => {
  const Component = Feather[name] || Feather.FileText
  return <Component size={size} aria-hidden='true' {...props} />
}

const localDateValue = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const displayDate = value => {
  if (!value) return '—'
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
}

const normalizeDateForFilter = value => {
  const text = String(value ?? '').trim()
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (us) return `${us[3]}-${String(us[1]).padStart(2, '0')}-${String(us[2]).padStart(2, '0')}`
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const normalizeNoteStatus = value => String(value ?? '').trim().toLowerCase()
const normalizeFormVersion = value => String(value ?? '').trim().replace(/^v/i, '')
const normalizeOptionalRevision = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue
    const revision = Number(value)
    if (Number.isInteger(revision) && revision >= 0) return revision
  }
  return null
}
const normalizeRevision = (...values) => normalizeOptionalRevision(...values) ?? 1
const normalizeResponseHash = source => {
  if (!source || typeof source !== 'object') return ''
  const candidates = [
    source.responseHash, source.ResponseHash,
    source.noteHash, source.NoteHash,
    source.hash, source.Hash,
  ]
  for (const value of candidates) {
    if (value === null || value === undefined) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}
const formatFileSize = bytes => {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return ''
  if (size < 1024) return `${Math.round(size)} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}
const safePdfUrl = value => {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^https?:\/\//i.test(text) || text.startsWith('/')) return text
  return ''
}
const patientLabel = patient => patient?.fullName || [patient?.patientFirstName, patient?.patientLastName].filter(Boolean).join(' ') || `Patient ${patient?.id ?? ''}`

function mapServerNote(item, patients) {
  const patient = patients.find(candidate => String(candidate.id) === String(item?.patientId)) || {
    id: item?.patientId,
    fullName: `Patient ${item?.patientId ?? ''}`,
  }
  const status = String(item?.status ?? 'Submitted')
  return {
    id: String(item?.responseId ?? item?.id ?? `${item?.formId}-${item?.submittedAtUtc ?? item?.formDate ?? ''}`),
    responseId: item?.responseId ?? item?.id,
    revision: normalizeRevision(item?.revision, item?.Revision, item?.responseRevision, item?.ResponseRevision, item?.expectedRevision, item?.ExpectedRevision, item?.rowVersion, item?.RowVersion),
    expectedRevision: normalizeRevision(item?.revision, item?.Revision, item?.responseRevision, item?.ResponseRevision, item?.expectedRevision, item?.ExpectedRevision, item?.rowVersion, item?.RowVersion),
    responseHash: normalizeResponseHash(item),
    formId: item?.formId,
    patient,
    form: {
      formId: item?.formId,
      versionId: item?.versionId,
      name: String(item?.formName ?? item?.name ?? 'Clinical form').trim(),
      version: String(item?.version ?? item?.versionLabel ?? '1.0'),
      status: 'Published',
    },
    formDate: String(item?.formDate ?? item?.submittedAtUtc ?? '').slice(0, 10),
    status,
    createdAt: item?.submittedAtUtc ?? null,
    isPersisted: true,
    totalScore: item?.totalScore,
    completion: item?.completion,
  }
}

function decodeSavedAnswers(record, form) {
  const rawAnswers = record?.answers ?? record?.answerRows ?? record?.responseAnswers ?? record?.values ?? []
  if (!Array.isArray(rawAnswers)) return { answers: rawAnswers && typeof rawAnswers === 'object' ? rawAnswers : {}, repeatEntries: {}, repeatFieldEntries: {} }

  const fieldIdsByKey = new Map()
  const visit = fields => (fields || []).forEach(field => {
    if (field?.key) fieldIdsByKey.set(String(field.key), String(field.id))
    visit(field?.children)
  })
  visit(form?.fields)

  const answers = {}
  const repeatEntries = {}
  const repeatFieldEntries = {}
  rawAnswers.forEach(row => {
    if (!row || typeof row !== 'object') return
    const rawFieldId = row.fieldId ?? row.fieldKey ?? row.questionId ?? row.key
    if (rawFieldId === null || rawFieldId === undefined) return
    const fieldId = fieldIdsByKey.get(String(rawFieldId)) || String(rawFieldId)
    const value = row.value ?? row.answerValue ?? row.answer ?? row.response ?? null
    const entryIndex = row.entryIndex !== null && row.entryIndex !== undefined && row.entryIndex !== '' && Number.isInteger(Number(row.entryIndex)) ? Number(row.entryIndex) : null
    const sectionId = row.sectionId ?? row.repeatSectionId ?? row.containerId
    if (sectionId && entryIndex !== null) {
      const entries = repeatEntries[String(sectionId)] || (repeatEntries[String(sectionId)] = [])
      while (entries.length <= entryIndex) entries.push({ id: `saved-entry-${entries.length}`, values: {} })
      entries[entryIndex].values[fieldId] = value
    } else if (entryIndex !== null) {
      const entries = repeatFieldEntries[fieldId] || (repeatFieldEntries[fieldId] = [])
      while (entries.length <= entryIndex) entries.push({ id: `saved-field-entry-${entries.length}`, value: '' })
      entries[entryIndex].value = value
    } else {
      answers[fieldId] = value
    }
  })
  return { answers, repeatEntries, repeatFieldEntries }
}

const displayDateTime = value => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return displayDate(value)
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(date)
}

// The API's UTC timestamps may omit the trailing Z; interpret those as UTC.
const displayUtcDateTime = value => {
  if (!value) return '—'
  const text = String(value)
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
  return displayDateTime(hasZone ? text : `${text}Z`)
}

const formatHistoryNumber = value => {
  const number = Number(value)
  if (!Number.isFinite(number)) return formatHistoryValue(value)
  return Number.isInteger(number) ? String(number) : String(Number(number.toFixed(2)))
}

const historyKindLabel = kind => {
  const normalized = String(kind || '').trim().toLowerCase()
  if (normalized === 'answer') return 'Answer'
  if (normalized === 'metric') return 'Metric'
  if (normalized === 'property') return 'Property'
  return kind ? String(kind) : 'Change'
}

const formatHistoryValue = value => {
  if (value === null || value === undefined || value === '') return '—'
  if (Array.isArray(value)) return value.length ? value.map(formatHistoryValue).join(', ') : '—'
  if (typeof value === 'object') {
    if (value.fileName) return String(value.fileName)
    if (value.label) return String(value.label)
    try { return JSON.stringify(value) } catch { return String(value) }
  }
  return String(value)
}

// Empty values can still represent a real presence change, so keep them available
// in the audit trail even when they are collapsed for readability.
const isEmptyAnswerChange = change => String(change?.kind || '').toLowerCase() === 'answer'
  && change?.oldValue == null && change?.newValue == null

const historyChangeLabel = change => {
  const property = change?.property
  if (property === 'completionPercentage') return 'Completion'
  if (property === 'totalScore') return 'Total score'
  if (property === 'scoreJson') return 'Score details'
  return change?.fieldKey || change?.fieldId || (property ? String(property).replace(/([a-z])([A-Z])/g, '$1 $2') : 'Change')
}

const historyChangeValue = (change, side) => {
  const present = change?.[`${side}Present`]
  const value = change?.[`${side}Value`]
  if (present === false) return 'Not present'
  if (value === null || value === undefined) return 'Empty'
  if (change?.property === 'completionPercentage' && Number.isFinite(Number(value))) return `${formatHistoryNumber(value)}%`
  if (change?.property === 'totalScore' && Number.isFinite(Number(value))) return formatHistoryNumber(value)
  if (change?.property === 'scoreJson' && Array.isArray(value)) {
    return value.length ? value.map((score, index) => {
      if (!score || typeof score !== 'object') return formatHistoryValue(score)
      const name = score.category || score.id || `Score ${index + 1}`
      const points = score.points == null ? '—' : formatHistoryNumber(score.points)
      const matched = score.matched === true ? 'matched' : score.matched === false ? 'not matched' : 'match unknown'
      return `${name}: ${points} points (${matched})`
    }).join('\n') : 'No score details'
  }
  return formatHistoryValue(value)
}

function HistoryChange({ change }) {
  return <span className='cn-history-change'>
    <span className='cn-history-change-head'><span className='cn-badge cn-badge--kind'>{historyKindLabel(change?.kind)}</span><span className='cn-history-change-key'>{historyChangeLabel(change)}</span></span>
    <span className='cn-history-change-values'><span className='cn-history-old'>{historyChangeValue(change, 'old')}</span><Icon name='ArrowRight' size={13} className='cn-history-change-arrow' /><span className='cn-history-new'>{historyChangeValue(change, 'new')}</span></span>
  </span>
}

function flattenFormFields(fields, fieldsById = new Map()) {
  ;(fields || []).forEach(field => {
    if (!field || typeof field !== 'object') return
    const id = field.id ?? field.fieldId ?? field.key
    if (id !== null && id !== undefined) fieldsById.set(String(id), field)
    if (field.key) fieldsById.set(String(field.key), field)
    if (Array.isArray(field.children)) flattenFormFields(field.children, fieldsById)
  })
  return fieldsById
}

function revisionAnswerRows(detail) {
  const form = detail?.form || {}
  const response = detail?.response || detail || {}
  const fieldsById = flattenFormFields(form.fields)
  const decoded = decodeSavedAnswers(response, form)
  const rows = []
  const push = (fieldId, value, labelPrefix = '') => {
    if (value === null || value === undefined || value === '') return
    const field = fieldsById.get(String(fieldId))
    const label = field?.label || field?.key || String(fieldId)
    rows.push({ key: `${labelPrefix}${String(fieldId)}-${rows.length}`, label: labelPrefix ? `${labelPrefix}${label}` : label, value: formatHistoryValue(value) })
  }
  Object.entries(decoded.answers || {}).forEach(([fieldId, value]) => push(fieldId, value))
  Object.entries(decoded.repeatFieldEntries || {}).forEach(([fieldId, entries]) => {
    ;(entries || []).forEach((entry, index) => push(fieldId, entry?.value, `Answer ${index + 1} · `))
  })
  Object.entries(decoded.repeatEntries || {}).forEach(([sectionId, entries]) => {
    const section = fieldsById.get(String(sectionId))
    ;(entries || []).forEach((entry, index) => {
      Object.entries(entry?.values || {}).forEach(([fieldId, value]) => push(fieldId, value, `${section?.label || 'Repeat section'} · Entry ${index + 1} · `))
    })
  })
  const calculated = Array.isArray(response.calculatedAnswers)
    ? response.calculatedAnswers
    : response.calculatedAnswers && typeof response.calculatedAnswers === 'object'
      ? Object.entries(response.calculatedAnswers).map(([fieldId, value]) => ({ fieldId, value }))
      : []
  calculated.forEach((item, index) => {
    const fieldId = item?.fieldId ?? item?.fieldKey ?? item?.key ?? `calculated-${index}`
    const value = item?.value ?? item?.answerValue ?? item?.answer ?? item?.result
    if (value !== null && value !== undefined && value !== '') {
      const field = fieldsById.get(String(fieldId))
      rows.push({ key: `calculated-${index}`, label: `${field?.label || field?.key || String(fieldId)} (calculated)`, value: formatHistoryValue(value) })
    }
  })
  return rows
}

function ClinicalNotesPage() {
  const [patients, setPatients] = useState([])
  const [forms, setForms] = useState([])
  const [notes, setNotes] = useState([])
  const [notesTotal, setNotesTotal] = useState(0)
  const [notesPage, setNotesPage] = useState(1)
  const [notesPageSize, setNotesPageSize] = useState(5)
  const [notesLoading, setNotesLoading] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [search, setSearch] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [versionFilter, setVersionFilter] = useState('All')
  const [availableVersions, setAvailableVersions] = useState([])
  const [statusFilter, setStatusFilter] = useState('All')
  const [addOpen, setAddOpen] = useState(false)
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [patientSearch, setPatientSearch] = useState('')
  const [patientPickerOpen, setPatientPickerOpen] = useState(false)
  const [activePatientIndex, setActivePatientIndex] = useState(0)
  const patientPickerRef = useRef(null)
  const addModalRef = useRef(null)
  const [formDate, setFormDate] = useState(localDateValue)
  const [selectedFormIds, setSelectedFormIds] = useState([])
  const [formTitleSearch, setFormTitleSearch] = useState('')
  const [addError, setAddError] = useState('')
  const [openingId, setOpeningId] = useState('')
  const [activeNote, setActiveNote] = useState(null)
  const [activeForm, setActiveForm] = useState(null)
  const wasNoteModalOpenRef = useRef(false)
  const [historyNote, setHistoryNote] = useState(null)
  const [historyRevisions, setHistoryRevisions] = useState([])
  const [historyCurrentRevision, setHistoryCurrentRevision] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [selectedRevision, setSelectedRevision] = useState(null)
  const [revisionDetail, setRevisionDetail] = useState(null)
  const [revisionDetailLoading, setRevisionDetailLoading] = useState(false)
  const [revisionDetailError, setRevisionDetailError] = useState('')
  const [historyTab, setHistoryTab] = useState('revisions')
  const [pdfHistoryItems, setPdfHistoryItems] = useState([])
  const [pdfHistoryTotal, setPdfHistoryTotal] = useState(0)
  const [pdfHistoryPage, setPdfHistoryPage] = useState(1)
  const pdfHistoryPageSize = 25
  const [pdfHistoryLoading, setPdfHistoryLoading] = useState(false)
  const [pdfHistoryError, setPdfHistoryError] = useState('')
  const historyRequestRef = useRef(0)
  const revisionDetailRequestRef = useRef(0)
  const pdfHistoryRequestRef = useRef(0)
  const [toast, setToast] = useState('')
  const toastTimer = useRef(null)

  const notify = message => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast(message)
    if (message) toastTimer.current = window.setTimeout(() => setToast(''), 3000)
  }

  const loadHistoryRevisions = async note => {
    const responseId = note?.responseId ?? note?.id
    if (!responseId) {
      setHistoryError('This clinical note is missing its response ID, so revision history is unavailable.')
      return
    }
    const requestId = ++historyRequestRef.current
    setHistoryLoading(true)
    setHistoryError('')
    setHistoryRevisions([])
    setHistoryCurrentRevision(null)
    setSelectedRevision(null)
    setRevisionDetail(null)
    setRevisionDetailError('')
    setRevisionDetailLoading(false)
    try {
      const result = await getClinicalNoteRevisions(responseId)
      if (requestId !== historyRequestRef.current) return
      const items = Array.isArray(result?.items)
        ? [...result.items].sort((a, b) => Number(b?.revision ?? b?.Revision ?? 0) - Number(a?.revision ?? a?.Revision ?? 0))
        : []
      setHistoryRevisions(items)
      setHistoryCurrentRevision(result?.currentRevision ?? result?.CurrentRevision ?? null)
    } catch (error) {
      if (requestId !== historyRequestRef.current) return
      setHistoryError(error?.message || 'The clinical note revision history could not be loaded.')
    } finally {
      if (requestId === historyRequestRef.current) setHistoryLoading(false)
    }
  }

  const loadRevisionDetail = async revisionItem => {
    const revision = revisionItem?.revision ?? revisionItem?.Revision
    const responseId = historyNote?.responseId ?? historyNote?.id
    if (!responseId) {
      setRevisionDetailError('This clinical note is missing its response ID, so the selected revision cannot be loaded.')
      return
    }
    const requestId = ++revisionDetailRequestRef.current
    setSelectedRevision(revisionItem)
    setRevisionDetail(null)
    setRevisionDetailError('')
    setRevisionDetailLoading(true)
    try {
      const detail = await getClinicalNoteRevision(responseId, revision)
      if (requestId !== revisionDetailRequestRef.current) return
      setRevisionDetail(detail)
    } catch (error) {
      if (requestId !== revisionDetailRequestRef.current) return
      setRevisionDetailError(error?.message || 'The selected clinical note revision could not be loaded.')
    } finally {
      if (requestId === revisionDetailRequestRef.current) setRevisionDetailLoading(false)
    }
  }

  const loadPdfHistory = async (note, page = 1) => {
    const responseId = note?.responseId ?? note?.id
    if (!responseId) {
      setPdfHistoryError('This clinical note is missing its response ID, so PDF history is unavailable.')
      return
    }
    const requestId = ++pdfHistoryRequestRef.current
    setPdfHistoryLoading(true)
    setPdfHistoryError('')
    setPdfHistoryPage(page)
    try {
      const result = await getClinicalNotePdfHistory(responseId, page, pdfHistoryPageSize)
      if (requestId !== pdfHistoryRequestRef.current) return
      setPdfHistoryItems(Array.isArray(result?.items) ? result.items : [])
      setPdfHistoryTotal(Number(result?.total ?? result?.items?.length ?? 0))
    } catch (error) {
      if (requestId !== pdfHistoryRequestRef.current) return
      setPdfHistoryItems([])
      setPdfHistoryTotal(0)
      setPdfHistoryError(error?.message || 'The clinical note PDF history could not be loaded.')
    } finally {
      if (requestId === pdfHistoryRequestRef.current) setPdfHistoryLoading(false)
    }
  }

  const openHistory = note => {
    setHistoryNote(note)
    setHistoryTab('revisions')
    setHistoryRevisions([])
    setHistoryCurrentRevision(null)
    setHistoryError('')
    setSelectedRevision(null)
    setRevisionDetail(null)
    setRevisionDetailError('')
    setHistoryLoading(false)
    setRevisionDetailLoading(false)
    setPdfHistoryItems([])
    setPdfHistoryTotal(0)
    setPdfHistoryPage(1)
    setPdfHistoryError('')
    setPdfHistoryLoading(false)
    void loadHistoryRevisions(note)
    void loadPdfHistory(note, 1)
  }

  const closeHistory = () => {
    historyRequestRef.current += 1
    revisionDetailRequestRef.current += 1
    pdfHistoryRequestRef.current += 1
    setHistoryNote(null)
    setHistoryTab('revisions')
    setHistoryRevisions([])
    setHistoryCurrentRevision(null)
    setHistoryError('')
    setSelectedRevision(null)
    setRevisionDetail(null)
    setRevisionDetailError('')
    setHistoryLoading(false)
    setRevisionDetailLoading(false)
    setPdfHistoryItems([])
    setPdfHistoryTotal(0)
    setPdfHistoryPage(1)
    setPdfHistoryError('')
    setPdfHistoryLoading(false)
  }

  useEffect(() => {
    if (!addOpen) return undefined
    const root = document.documentElement
    const body = document.body
    const previousRootOverflow = root.style.overflow
    const previousBodyOverflow = body.style.overflow
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    const isInsideModal = target => Boolean(addModalRef.current && target instanceof Node && addModalRef.current.contains(target))
    const onWheel = event => {
      const modal = addModalRef.current
      if (!modal || !isInsideModal(event.target)) { event.preventDefault(); return }
      let node = event.target instanceof Element ? event.target : event.target?.parentElement
      while (node && modal.contains(node)) {
        const style = window.getComputedStyle(node)
        const scrollable = /(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1
        if (scrollable) {
          const maxScroll = node.scrollHeight - node.clientHeight
          const canScroll = event.deltaY > 0 ? node.scrollTop < maxScroll - 1 : event.deltaY < 0 ? node.scrollTop > 1 : false
          if (canScroll) return
        }
        if (node === modal) break
        node = node.parentElement
      }
      event.preventDefault()
    }
    const onTouchMove = event => {
      if (!isInsideModal(event.target)) event.preventDefault()
    }
    document.addEventListener('wheel', onWheel, { capture: true, passive: false })
    document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
    return () => {
      document.removeEventListener('wheel', onWheel, true)
      document.removeEventListener('touchmove', onTouchMove, true)
      root.style.overflow = previousRootOverflow
      body.style.overflow = previousBodyOverflow
    }
  }, [addOpen])

  useEffect(() => {
    if (activeNote) {
      wasNoteModalOpenRef.current = true
      return
    }
    if (wasNoteModalOpenRef.current) {
      wasNoteModalOpenRef.current = false
      setReloadKey(key => key + 1)
    }
  }, [activeNote])

  useEffect(() => {
    if (!historyNote) return undefined
    const root = document.documentElement
    const body = document.body
    const previousRootOverflow = root.style.overflow
    const previousBodyOverflow = body.style.overflow
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    const onKeyDown = event => { if (event.key === 'Escape') closeHistory() }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      root.style.overflow = previousRootOverflow
      body.style.overflow = previousBodyOverflow
    }
  }, [historyNote])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    Promise.all([getClinicalNotePatients(controller.signal), getPublishedClinicalForms(controller.signal)])
      .then(([patientItems, formItems]) => {
        setPatients(patientItems)
        setForms(formItems)
        setLoadError('')
      })
      .catch(error => {
        if (controller.signal.aborted) return
        setLoadError(error?.message || 'Patients or published forms could not be loaded.')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => {
    const controller = new AbortController()
    setNotesLoading(true)
    getClinicalNotes(notesPage, notesPageSize, controller.signal, {
      search,
      status: statusFilter,
      formDate: dateFilter,
      version: versionFilter === 'All' ? '' : versionFilter,
    })
      .then(notePage => {
        const pageNotes = notePage.items.map(item => mapServerNote(item, patients))
        setNotes(current => [...current.filter(note => !note.isPersisted), ...pageNotes])
        const pageVersions = [...(notePage.versions || []), ...pageNotes.map(note => note.form.version)]
          .map(item => normalizeFormVersion(typeof item === 'object' ? (item.version ?? item.versionLabel ?? item.label ?? item.value) : item))
          .filter(Boolean)
        setAvailableVersions(current => [...new Set([...current, ...pageVersions])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })))
        setNotesTotal(notePage.total)
        setLoadError('')
      })
      .catch(error => {
        if (controller.signal.aborted) return
        setLoadError(error?.message || 'Clinical notes could not be loaded.')
      })
      .finally(() => { if (!controller.signal.aborted) setNotesLoading(false) })
    return () => controller.abort()
  }, [reloadKey, notesPage, notesPageSize, search, statusFilter, dateFilter, versionFilter, patients])

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  useEffect(() => {
    if (!patientPickerOpen) return undefined
    const closeOnOutsideClick = event => {
      if (!patientPickerRef.current?.contains(event.target)) setPatientPickerOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [patientPickerOpen])

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLowerCase()
    const selectedStatus = normalizeNoteStatus(statusFilter)
    return notes.filter(note => {
      const patient = note.patient || {}
      const haystack = [
        note.form?.name, note.form?.version, note.formId, note.responseId, note.id,
        patientLabel(patient), patient.id, patient.sequenceID,
        patient.patientMedicaidID, patient.patientAlternateID,
      ].filter(value => value !== null && value !== undefined).join(' ').toLowerCase()
      const matchSearch = !query || haystack.includes(query)
      const noteDate = normalizeDateForFilter(note.formDate ?? note.createdAt)
      const matchDate = !dateFilter || noteDate === dateFilter
      const matchStatus = !selectedStatus || selectedStatus === 'all' || normalizeNoteStatus(note.status) === selectedStatus
      const matchVersion = versionFilter === 'All' || normalizeFormVersion(note.form?.version) === normalizeFormVersion(versionFilter)
      return matchSearch && matchDate && matchStatus && matchVersion
    })
  }, [notes, search, dateFilter, statusFilter, versionFilter])
  const notesPageCount = Math.max(1, Math.ceil(notesTotal / notesPageSize))

  const visiblePatients = useMemo(() => {
    const query = patientSearch.trim().toLowerCase()
    if (!query) return patients
    return patients.filter(patient => {
      const searchable = [
        patientLabel(patient),
        patient.sequenceID,
        patient.patientAlternateID,
        patient.patientMedicaidID,
        patient.id,
        patient.dOB ?? patient.dob ?? patient.dateOfBirth,
      ].filter(Boolean).join(' ').toLowerCase()
      return searchable.includes(query)
    })
  }, [patients, patientSearch])

  const visibleForms = useMemo(() => {
    const query = formTitleSearch.trim().toLowerCase()
    if (!query) return forms
    return forms.filter(form => String(form.name || '').toLowerCase().includes(query))
  }, [forms, formTitleSearch])

  const choosePatient = patient => {
    setSelectedPatientId(String(patient.id))
    setPatientSearch(patientLabel(patient))
    setPatientPickerOpen(false)
    setActivePatientIndex(0)
  }

  const toggleForm = id => setSelectedFormIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])

  const addSelectedForms = event => {
    event.preventDefault()
    const patient = patients.find(item => String(item.id) === String(selectedPatientId))
    const selectedForms = forms.filter(form => selectedFormIds.includes(String(form.formId || form.id)))
    if (!patient) { setAddError('Select a patient first.'); return }
    if (!formDate) { setAddError('Choose the clinical note date.'); return }
    if (!selectedForms.length) { setAddError('Select at least one form.'); return }
    const created = selectedForms.map((form, index) => ({
      id: globalThis.crypto?.randomUUID?.() || `clinical-note-${Date.now()}-${index}`,
      patient,
      form,
      formDate,
      status: 'Draft',
      answers: {},
      repeatEntries: {},
      noteId: null,
      createdAt: new Date().toISOString(),
    }))
    setNotes(current => [...created, ...current])
    setAddOpen(false)
    setSelectedPatientId('')
    setPatientSearch('')
    setPatientPickerOpen(false)
    setSelectedFormIds([])
    setFormDate(localDateValue())
    setAddError('')
    notify(`${created.length} form${created.length === 1 ? '' : 's'} added for ${patientLabel(patient)}.${created.length > 1 ? ' Opening the first selected form.' : ' Opening the form.'}`)
    void openNote(created[0])
  }

  const openNote = async (note, editMode = false) => {
    if (openingId) return
    setOpeningId(note.id)
    try {
      if (note.isPersisted && note.responseId) {
        const response = await getClinicalNote(note.responseId)
        // Use the response's immutable form/version IDs (from GetClinicalNotes),
        // never the current draft version. The detail loader verifies the result.
        const formSummary = {
          ...note.form,
          formId: response.formId ?? note.form.formId,
          versionId: response.versionId ?? note.form.versionId,
          version: response.version ?? note.form.version,
          status: 'Published',
        }
        const detail = await getClinicalFormDetail(formSummary)
        const savedValues = decodeSavedAnswers(response, detail)
        const responseRevision = normalizeRevision(response.revision, response.Revision, response.responseRevision, response.ResponseRevision, response.expectedRevision, response.ExpectedRevision, response.rowVersion, response.RowVersion, note.expectedRevision, note.revision)
        const responseHash = normalizeResponseHash(response) || normalizeResponseHash(note)
        setActiveNote({
          ...note,
          isEditing: Boolean(editMode),
          form: detail,
          formDate: response.formDate ?? note.formDate,
          revision: responseRevision,
          expectedRevision: responseRevision,
          responseHash,
          answers: savedValues.answers,
          repeatEntries: savedValues.repeatEntries,
          repeatFieldEntries: savedValues.repeatFieldEntries,
        })
        setActiveForm(detail)
      } else {
        // New local drafts open the selected published form directly.
        const detail = await getClinicalFormDetail(note.form)
        setActiveNote(note)
        setActiveForm(detail)
      }
    } catch (error) {
      notify(error?.message || 'The selected form could not be opened.')
    } finally {
      setOpeningId('')
    }
  }

  const closeNote = () => { setActiveNote(null); setActiveForm(null) }

  const saveNote = async ({ answers, repeatEntries, repeatFieldEntries }) => {
    if (!activeNote || !activeForm) throw new Error('The clinical note is no longer selected.')
    const isUpdate = Boolean(activeNote.isEditing && activeNote.responseId)
    const answerRows = buildClinicalNoteAnswers(activeForm, answers, repeatEntries, repeatFieldEntries, { includeEmpty: isUpdate })
    const saved = isUpdate
      ? await updateClinicalNote({
          responseId: activeNote.responseId,
          expectedRevision: activeNote.expectedRevision ?? activeNote.revision ?? 1,
          formDate: activeNote.formDate,
          answers: answerRows,
          signature: null,
        })
      : await createClinicalNote({
          patientId: activeNote.patient.id,
          form: activeForm,
          formDate: activeNote.formDate,
          answers: answerRows,
        })
    const savedResponseId = saved.noteId ?? saved.responseId ?? activeNote.responseId
    let freshNote = null
    if (savedResponseId) {
      try {
        freshNote = await getClinicalNote(savedResponseId)
      } catch {
        freshNote = null
      }
    }
    const nextRevision = normalizeRevision(
      freshNote?.revision, freshNote?.Revision,
      freshNote?.responseRevision, freshNote?.ResponseRevision,
      freshNote?.expectedRevision, freshNote?.ExpectedRevision,
      freshNote?.rowVersion, freshNote?.RowVersion,
      saved.revision, saved.expectedRevision,
      activeNote.expectedRevision, activeNote.revision
    )
    const nextResponseHash = normalizeResponseHash(freshNote) || normalizeResponseHash(saved)
    const updatedNote = {
      ...activeNote,
      form: activeForm,
      answers: { ...answers },
      repeatEntries: { ...repeatEntries },
      repeatFieldEntries: { ...repeatFieldEntries },
      status: freshNote?.status || saved.status || 'Saved',
      isPersisted: true,
      isEditing: false,
      responseId: savedResponseId,
      noteId: savedResponseId,
      revision: nextRevision,
      expectedRevision: nextRevision,
      responseHash: nextResponseHash,
      savedAt: saved.savedAt ?? new Date().toISOString(),
    }
    setNotes(current => current.map(note => note.id === activeNote.id ? updatedNote : note))
    setActiveNote(updatedNote)
    notify(activeNote.isEditing ? 'Clinical note updated successfully.' : 'Clinical note saved successfully.')
    return {
      ...saved,
      noteId: savedResponseId,
      responseId: savedResponseId,
      revision: nextRevision,
      expectedRevision: nextRevision,
      responseHash: nextResponseHash,
    }
  }

  const saveClinicalNotePdf = async ({ printNode, answers, repeatEntries, repeatFieldEntries, form, formDate }) => {
    if (!activeNote || !activeForm) throw new Error('The clinical note is no longer selected.')
    let responseId = activeNote.responseId
    let revision = normalizeOptionalRevision(activeNote.revision, activeNote.expectedRevision)
    let responseHash = normalizeResponseHash(activeNote)
    const justSaved = !activeNote.isPersisted || activeNote.isEditing || !responseId
    if (justSaved) {
      const saved = await saveNote({ answers, repeatEntries, repeatFieldEntries })
      responseId = saved.noteId ?? saved.responseId ?? responseId
      revision = normalizeOptionalRevision(saved.revision, saved.expectedRevision) ?? revision
      responseHash = normalizeResponseHash(saved) || responseHash
    }
    if (!responseId) throw new Error('The note was saved, but the API did not return a response ID for its PDF.')

    if (!justSaved) {
      const freshNote = await getClinicalNote(responseId)
      const freshRevision = normalizeOptionalRevision(
        freshNote.revision, freshNote.Revision,
        freshNote.responseRevision, freshNote.ResponseRevision,
        freshNote.expectedRevision, freshNote.ExpectedRevision,
        freshNote.rowVersion, freshNote.RowVersion
      )
      const freshHash = normalizeResponseHash(freshNote)
      if ((responseHash && freshHash && freshHash !== responseHash) ||
          (revision !== null && freshRevision !== null && freshRevision !== revision)) {
        throw new Error('This clinical note was updated after you opened it. Close and reopen the note to generate a PDF for the latest revision.')
      }
      if (freshRevision !== null) revision = freshRevision
      if (freshHash) responseHash = freshHash
    } else if (revision === null || !responseHash) {
      const freshNote = await getClinicalNote(responseId)
      const freshRevision = normalizeOptionalRevision(
        freshNote.revision, freshNote.Revision,
        freshNote.responseRevision, freshNote.ResponseRevision,
        freshNote.expectedRevision, freshNote.ExpectedRevision,
        freshNote.rowVersion, freshNote.RowVersion
      )
      const freshHash = normalizeResponseHash(freshNote)
      if (freshRevision !== null) revision = freshRevision
      if (freshHash) responseHash = freshHash
    }

    if (revision === null) {
      throw new Error('The clinical note revision could not be verified from GetClinicalNote. Reload the note and try again.')
    }
    if (!responseHash) {
      throw new Error('The clinical note hash could not be verified from GetClinicalNote. Reload the note and try again.')
    }

    const pdf = await generateClinicalNotePdf(printNode)
    const patientId = activeNote.patient.id
    const patientName = patientLabel(activeNote.patient)
    const safePart = value => String(value || '').trim().replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'note'
    const effectiveFormDate = formDate || activeNote.formDate || localDateValue()
    const datePart = String(effectiveFormDate).replace(/[^0-9-]/g, '').slice(0, 10)
    const fileName = `${safePart(patientName)}_${safePart(form?.name)}_v${safePart(form?.version)}_${datePart}.pdf`
    const result = await uploadClinicalNotePdf({
      file: pdf,
      fileName,
      patientId,
      responseId,
      form,
      formDate: effectiveFormDate,
      revision,
      responseHash,
    })
    notify(result?.message || 'Clinical note PDF uploaded successfully.')
    return result
  }

  const openAddModal = () => {
    setSelectedPatientId('')
    setPatientSearch('')
    setPatientPickerOpen(false)
    setActivePatientIndex(0)
    setSelectedFormIds([])
    setFormTitleSearch('')
    setFormDate(localDateValue())
    setAddError('')
    setAddOpen(true)
  }

  return <div className='fb-page fb-page--editor fb-clinical-notes'>
    <div className='cn-shell'>
      <header className='cn-header'>
        <div><h1>Clinical notes</h1><p>Choose a patient, complete a published form, and save it to their record.</p></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><button type='button' className='fb-button fb-button--outline' onClick={() => { setLoadError(''); setReloadKey(key => key + 1) }} disabled={loading || notesLoading} aria-label='Refresh clinical notes' title='Refresh clinical notes'><Icon name='RefreshCw' size={15} /> Refresh</button><button type='button' className='fb-button fb-button--primary' onClick={openAddModal}><Icon name='Plus' size={15} /> Add new</button></div>
      </header>

      <div className='cn-stats' aria-label='Clinical note summary'>
        <div className='cn-stat-card'><span className='cn-stat-icon cn-stat-icon--orange'><Icon name='FileText' size={17} /></span><div><small>Total notes</small><strong>{notesTotal}</strong><small>Matching records</small></div></div>
        <div className='cn-stat-card'><span className='cn-stat-icon cn-stat-icon--green'><Icon name='Activity' size={17} /></span><div><small>Draft</small><strong>{notes.filter(note => String(note.status).toLowerCase() === 'draft').length}</strong><small>On this page</small></div></div>
        <div className='cn-stat-card'><span className='cn-stat-icon cn-stat-icon--amber'><Icon name='CheckCircle' size={17} /></span><div><small>Submitted</small><strong>{notes.filter(note => note.isPersisted || ['saved', 'submitted'].includes(String(note.status).toLowerCase())).length}</strong><small>On this page</small></div></div>
        <div className='cn-stat-card'><span className='cn-stat-icon cn-stat-icon--blue'><Icon name='Clipboard' size={17} /></span><div><small>Published forms</small><strong>{forms.length}</strong><small>Available to add</small></div></div>
      </div>

      <section className='cn-library'>
        <div className='cn-library-head'><div><h2>Your clinical notes</h2><p>Keep patient forms organized and connected to their record.</p></div><span className='cn-library-count'>{filteredNotes.length} shown</span></div>
        <div className='cn-filter-bar'>
          <label className='cn-search'><Icon name='Search' size={16} /><span className='visually-hidden'>Search clinical notes</span><input value={search} onChange={event => { setSearch(event.target.value); setNotesPage(1) }} placeholder='Search by form, patient, or version' /></label>
          <label className='cn-filter-control'><span>Date</span><input type='date' value={dateFilter} onChange={event => { setDateFilter(event.target.value); setNotesPage(1) }} /></label>
          <label className='cn-filter-control'><span>Version</span><select aria-label='Filter clinical notes by form version' value={versionFilter} onChange={event => { setVersionFilter(event.target.value); setNotesPage(1) }}><option value='All'>All versions</option>{availableVersions.map(version => <option key={version} value={version}>v{version}</option>)}</select></label>
          <label className='cn-filter-control'><span>Status</span><select value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setNotesPage(1) }}><option>All</option><option>Draft</option><option>Submitted</option><option>Saved</option></select></label>
          {(search || dateFilter || versionFilter !== 'All' || statusFilter !== 'All') && <button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => { setSearch(''); setDateFilter(''); setVersionFilter('All'); setStatusFilter('All'); setNotesPage(1) }}>Clear filters</button>}
        </div>
        <div className='cn-list-heading'><div><h3>Patient forms</h3><p>{filteredNotes.length} {filteredNotes.length === 1 ? 'form' : 'forms'}</p></div><span className='cn-session-note'><Icon name='Info' size={14} /> Saved clinical notes load from your records.</span></div>

        {(loading || notesLoading) && <div className='cn-state'><Icon name='Loader' size={18} /> {loading ? 'Loading patients and published forms…' : 'Loading clinical notes…'}</div>}
        {!loading && !notesLoading && loadError && <div className='cn-error' role='alert'><Icon name='AlertCircle' size={16} /><span>{loadError}</span><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => { setLoadError(''); setReloadKey(key => key + 1) }}>Retry</button></div>}
        {!loading && !notesLoading && !loadError && !filteredNotes.length && <div className='cn-empty'><span><Icon name='FileText' size={24} /></span><h3>{notesTotal || search || dateFilter || versionFilter !== 'All' || statusFilter !== 'All' ? 'No matching forms' : 'No clinical forms added yet'}</h3><p>{notesTotal || search || dateFilter || versionFilter !== 'All' || statusFilter !== 'All' ? 'Change or clear the filters to find another form.' : 'Select a patient and one or more published forms to start a clinical note.'}</p>{!(notesTotal || search || dateFilter || versionFilter !== 'All' || statusFilter !== 'All') && <button type='button' className='fb-button fb-button--outline' onClick={openAddModal}><Icon name='Plus' size={14} /> Add first form</button>}</div>}

        {!loading && !notesLoading && !loadError && filteredNotes.length > 0 && <div className='cn-note-list' role='list'>
          {filteredNotes.map(note => <article className='cn-note-card' key={note.id} role='listitem' aria-busy={openingId === note.id || undefined} onDoubleClick={() => openNote(note)}>
            <div className='cn-note-card__icon'><Icon name='FileText' size={17} /></div>
            <div className='cn-note-card__main'><div className='cn-note-card__title-row'><button type='button' className='cn-note-title' onClick={() => openNote(note)} title='Open this patient form' disabled={Boolean(openingId)}>{note.form.name}</button>{openingId === note.id && <span className='cn-opening-indicator' role='status' style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 8, color: '#7b5b21', fontSize: 12 }}><Icon name='Loader' size={13} /> Loading form…</span>}<span className={`cn-status cn-status--${note.status.toLowerCase()}`}>{note.status}</span></div><div className='cn-note-card__meta'><span><Icon name='User' size={13} /> {patientLabel(note.patient)}</span><span><Icon name='Calendar' size={13} /> {displayDate(note.formDate)}</span><span>DOB: {displayDate(note.patient.dOB ?? note.patient.dob)}</span><span>Form v{note.form.version || '1.0'}</span></div></div>
            <button type='button' className='fb-button fb-button--outline fb-button--small cn-open-button' onClick={() => openNote(note)} disabled={Boolean(openingId)}>{openingId === note.id ? 'Opening…' : 'Open form'} <Icon name='ArrowUpRight' size={13} /></button>
            {note.isPersisted && <>
              <button type='button' className='fb-icon-button cn-edit-button' onClick={() => openNote(note, true)} disabled={Boolean(openingId)} aria-label={`Edit ${note.form.name} for ${patientLabel(note.patient)}`} title='Edit note'><Icon name='Edit2' size={15} /></button>
              <button type='button' className='fb-icon-button cn-history-button' onClick={() => openHistory(note)} aria-label={`View history for ${note.form.name} for ${patientLabel(note.patient)}`} title='Note history'><Icon name='Clock' size={15} /></button>
            </>}
          </article>)}
        </div>}
        {!loading && !notesLoading && !loadError && (notesTotal > notesPageSize || notesPage > 1) && <div className='fb-pagination'>
          <span>Showing {Math.min((notesPage - 1) * notesPageSize + 1, notesTotal)}–{Math.min((notesPage - 1) * notesPageSize + filteredNotes.length, notesTotal)} of {notesTotal} notes</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>Rows per page<select className='fb-input' aria-label='Clinical notes per page' value={notesPageSize} onChange={event => { setNotesPageSize(Number(event.target.value)); setNotesPage(1) }} style={{ width: 76, padding: '5px 8px' }}><option value={5}>5</option><option value={10}>10</option><option value={25}>25</option></select></label>
          <div><button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={notesPage <= 1 || notesLoading} aria-label='Previous clinical notes page' onClick={() => setNotesPage(page => Math.max(1, page - 1))}><Icon name='ChevronLeft' size={14} /></button><span className='fb-page-number is-active' aria-current='page'>{notesPage} / {notesPageCount}</span><button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={notesPage >= notesPageCount || notesLoading} aria-label='Next clinical notes page' onClick={() => setNotesPage(page => Math.min(notesPageCount, page + 1))}><Icon name='ChevronRight' size={14} /></button></div>
        </div>}
      </section>
    </div>

    {addOpen && <div className='cn-modal-backdrop' role='presentation' onMouseDown={event => { if (event.target === event.currentTarget) setAddOpen(false) }}><section className='cn-add-modal' ref={addModalRef} role='dialog' aria-modal='true' aria-labelledby='cn-add-title' style={{ overscrollBehavior: 'contain' }}>
      <header className='cn-modal-header'><div><span className='fb-panel-kicker'>NEW CLINICAL NOTE</span><h2 id='cn-add-title'>Select patient and forms</h2><p>Add one or more published forms to a patient's clinical notes.</p></div><button type='button' className='fb-icon-button' aria-label='Close add clinical note dialog' onClick={() => setAddOpen(false)}><Icon name='X' size={16} /></button></header>
      <form onSubmit={addSelectedForms}>
        <div className='cn-add-form' style={{ overscrollBehavior: 'contain' }}>
          <div className='cn-patient-date-row' style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', alignItems: 'end', gap: 14 }}>
            <div className='fb-form-label cn-patient-field'>
              <label htmlFor={selectedPatientId ? undefined : 'cn-patient-search'}>Patient</label>
              {selectedPatientId ? (() => {
                const patient = patients.find(item => String(item.id) === String(selectedPatientId))
                return patient ? <div className='cn-selected-patient' style={{ minHeight: 50, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 0 }}>
                  <Icon name='User' size={16} />
                  <div style={{ flex: 1, minWidth: 0 }}><strong>{patientLabel(patient)}</strong><small>DOB {displayDate(patient.dOB ?? patient.dob)} · Patient ID {patient.sequenceID || patient.id}</small></div>
                  <button type='button' className='fb-icon-button fb-icon-button--small' aria-label='Unselect patient and search again' title='Change patient' onClick={() => { setSelectedPatientId(''); setPatientSearch(''); setPatientPickerOpen(false); setActivePatientIndex(0); setAddError('') }}><Icon name='X' size={14} /></button>
                </div> : null
              })() : <div className='cn-patient-combobox' ref={patientPickerRef}><div className='cn-patient-input-wrap'><Icon name='Search' size={15} /><input id='cn-patient-search' className='fb-input' type='text' autoComplete='off' role='combobox' aria-autocomplete='list' aria-expanded={patientPickerOpen} aria-controls='cn-patient-options' aria-activedescendant={patientPickerOpen && visiblePatients.length ? `cn-patient-option-${activePatientIndex}` : undefined} placeholder='Search patients by name or ID' value={patientSearch} onFocus={() => setPatientPickerOpen(true)} onChange={event => { setPatientSearch(event.target.value); setSelectedPatientId(''); setActivePatientIndex(0); setPatientPickerOpen(true); setAddError('') }} onKeyDown={event => {
                if (event.key === 'ArrowDown') { event.preventDefault(); setPatientPickerOpen(true); setActivePatientIndex(index => Math.min(index + 1, Math.max(visiblePatients.length - 1, 0))) }
                else if (event.key === 'ArrowUp') { event.preventDefault(); setPatientPickerOpen(true); setActivePatientIndex(index => Math.max(index - 1, 0)) }
                else if (event.key === 'Enter' && patientPickerOpen && visiblePatients.length) { event.preventDefault(); choosePatient(visiblePatients[activePatientIndex] || visiblePatients[0]) }
                else if (event.key === 'Escape') setPatientPickerOpen(false)
              }} /><button type='button' className='cn-patient-toggle' aria-label={patientPickerOpen ? 'Close patient results' : 'Show patients'} onClick={() => setPatientPickerOpen(open => !open)}><Icon name={patientPickerOpen ? 'ChevronUp' : 'ChevronDown'} size={15} /></button></div>
                {patientPickerOpen && <div className='cn-patient-options' id='cn-patient-options' role='listbox' aria-label='Patients'>{visiblePatients.length ? visiblePatients.map((patient, index) => { const patientId = `cn-patient-option-${index}`; const active = index === activePatientIndex; return <button type='button' role='option' aria-selected={String(patient.id) === String(selectedPatientId)} id={patientId} className={`cn-patient-option ${active ? 'is-active' : ''}`} key={patient.id} onMouseEnter={() => setActivePatientIndex(index)} onClick={() => choosePatient(patient)}><span className='cn-patient-option__avatar'><Icon name='User' size={15} /></span><span className='cn-patient-option__details'><strong>{patientLabel(patient)}</strong><small>DOB {displayDate(patient.dOB ?? patient.dob ?? patient.dateOfBirth)} · ID {patient.sequenceID || patient.patientAlternateID || patient.id}</small></span>{String(patient.id) === String(selectedPatientId) && <Icon name='Check' size={15} />}</button> }) : <div className='cn-patient-no-results' role='status'>{patients.length ? 'No patients match that search.' : 'No patients are available.'}</div>}</div>}
              </div>}
            </div>
            <label className='fb-form-label'>Clinical note date<input className='fb-input' type='date' value={formDate} onChange={event => setFormDate(event.target.value)} required /></label>
          </div>
          <div className='cn-form-picker'><div className='cn-form-picker__heading'><div><strong>Published forms</strong><small>Choose one or more forms for this patient.</small></div><span>{selectedFormIds.length} selected</span></div>
            <label className='cn-form-search'><span className='visually-hidden'>Search published forms by title</span><Icon name='Search' size={15} /><input className='fb-input' type='search' aria-label='Search published forms by title' placeholder='Search forms by title' value={formTitleSearch} onChange={event => setFormTitleSearch(event.target.value)} />{formTitleSearch && <button type='button' aria-label='Clear form title search' onClick={() => setFormTitleSearch('')}><Icon name='X' size={14} /></button>}</label>
            {visibleForms.length ? <div className='cn-form-picker__list' style={{ overscrollBehavior: 'contain' }}>{visibleForms.map(form => { const id = String(form.formId || form.id); return <label className='cn-form-option' key={id}><input type='checkbox' checked={selectedFormIds.includes(id)} onChange={() => toggleForm(id)} /><span className='cn-form-option__icon'><Icon name='FileText' size={15} /></span><span className='cn-form-option__copy'><strong>{form.name}</strong><small>Version {form.version || '1.0'}{form.description ? ` · ${form.description}` : ''}</small></span><span className='cn-form-option__status'>Published</span></label> })}</div> : <div className='cn-form-picker__empty'>{!forms.length ? (loading ? 'Loading forms…' : 'No active published forms are available.') : 'No published forms match that title.'}</div>}
          </div>
          {addError && <p className='fb-config-warning' role='alert'>{addError}</p>}
        </div>
        <footer className='cn-modal-footer'><button type='button' className='fb-button fb-button--quiet' onClick={() => setAddOpen(false)}>Cancel</button><button type='submit' className='fb-button fb-button--primary' disabled={loading || !forms.length}><Icon name='Plus' size={14} /> Add selected forms</button></footer>
      </form>
    </section></div>}

    {historyNote && <div className='cn-modal-backdrop' role='presentation' onMouseDown={event => { if (event.target === event.currentTarget) closeHistory() }}><section className='cn-add-modal cn-history-modal' role='dialog' aria-modal='true' aria-labelledby='cn-history-title'>
      <header className='cn-modal-header'><div><span className='fb-panel-kicker'>CLINICAL NOTE</span><h2 id='cn-history-title'>Note history</h2><p>{historyNote.form.name} · {patientLabel(historyNote.patient)}</p></div><button type='button' className='fb-icon-button' aria-label='Close note history' onClick={closeHistory}><Icon name='X' size={16} /></button></header>
      <div className='cn-history-body'>
        <div className='cn-history-summary'>
          <div className='cn-history-stat'><small>Current status</small><span className={`cn-history-status-pill ${String(historyNote.status).toLowerCase() === 'draft' ? 'is-draft' : ''}`}>{historyNote.status}</span></div>
          <div className='cn-history-stat'><small>Form version</small><strong>v{historyNote.form.version || '1.0'}</strong></div>
          <div className='cn-history-stat'><small>Record revision</small><strong>{historyCurrentRevision ?? historyNote.revision ?? historyNote.expectedRevision ?? '—'}</strong></div>
          <div className='cn-history-stat'><small>Clinical note date</small><strong>{displayDate(historyNote.formDate)}</strong></div>
          <div className='cn-history-stat'><small>Submitted / saved</small><strong>{displayDateTime(historyNote.createdAt)}</strong></div>
        </div>
        <div className='cn-history-tabs' role='tablist' aria-label='Clinical note history sections'>
          <button type='button' role='tab' aria-selected={historyTab === 'revisions'} className={`cn-history-tab ${historyTab === 'revisions' ? 'is-active' : ''}`} onClick={() => setHistoryTab('revisions')}>
            <Icon name='Clock' size={14} />
            <span>Revisions</span>
            {!historyLoading && !historyError && <span className='cn-history-tab-count'>{historyRevisions.length}</span>}
          </button>
          <button type='button' role='tab' aria-selected={historyTab === 'pdf'} className={`cn-history-tab ${historyTab === 'pdf' ? 'is-active' : ''}`} onClick={() => setHistoryTab('pdf')}>
            <Icon name='FileText' size={14} />
            <span>PDF history</span>
            {!pdfHistoryLoading && !pdfHistoryError && <span className='cn-history-tab-count'>{pdfHistoryTotal}</span>}
          </button>
        </div>
        {historyTab === 'revisions' && <>
        {historyLoading && <div className='cn-history-loading' role='status'><Icon name='Loader' size={18} /> Loading revision history…</div>}
        {historyError && <div className='cn-history-error' role='alert'><span><Icon name='AlertCircle' size={16} />{historyError}</span><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => loadHistoryRevisions(historyNote)}>Retry</button></div>}
        {!historyLoading && !historyError && historyRevisions.length === 0 && <div className='cn-history-empty' role='status'><span className='cn-history-empty-icon'><Icon name='Clock' size={22} /></span><h3>No edits yet</h3><p>This note is still at its original revision{historyCurrentRevision !== null && historyCurrentRevision !== undefined ? ` (${historyCurrentRevision})` : ''}. Revision events will appear here after the first update.</p></div>}
        {!historyLoading && !historyError && historyRevisions.length > 0 && <div className='cn-history-columns'>
          <div className='cn-history-list-col'>
            <div className='cn-history-col-head'><h3>Revisions</h3><span>Current: {historyCurrentRevision ?? '—'} · newest first</span></div>
            <div className='cn-history-list' role='listbox' aria-label='Clinical note revisions'>
              {historyRevisions.map(item => {
                const revision = item?.revision ?? item?.Revision
                const isSelected = selectedRevision && Number(selectedRevision.revision ?? selectedRevision.Revision) === Number(revision)
                const isCurrent = historyCurrentRevision !== null && historyCurrentRevision !== undefined && Number(revision) === Number(historyCurrentRevision)
                const changes = Array.isArray(item?.changes) ? item.changes : []
                const previewChanges = changes.filter(change => !isEmptyAnswerChange(change))
                const typeLabel = String(item?.type || 'Revision')
                return <button key={String(revision)} type='button' role='option' aria-selected={Boolean(isSelected)} onClick={() => loadRevisionDetail(item)} className={`cn-history-card ${isSelected ? 'is-selected' : ''}`}>
                  <span className='cn-history-card-top'>
                    <span className='cn-history-title'>Revision {revision ?? '—'}</span>
                    <span className='cn-history-badges'>
                      {isCurrent ? <span className='cn-badge cn-badge--current'>Current</span> : null}
                      <span className={`cn-badge ${typeLabel.toLowerCase() === 'baseline' ? 'cn-badge--baseline' : 'cn-badge--delta'}`}>{typeLabel}</span>
                    </span>
                  </span>
                  <span className='cn-history-date'><Icon name='Clock' size={13} /> {item?.createdAtUtc || item?.changedAtUtc ? displayUtcDateTime(item.createdAtUtc ?? item.changedAtUtc) : displayDateTime(item?.createdAt)}</span>
                  {item?.changeReason ? <span className='cn-history-reason'>“{item.changeReason}”</span> : null}
                  <span className='cn-history-pills'>
                    {item?.totalScore !== null && item?.totalScore !== undefined ? <span className='cn-history-pill'>Score {formatHistoryNumber(item.totalScore)}</span> : null}
                    {item?.completion !== null && item?.completion !== undefined ? <span className='cn-history-pill'>Completion {formatHistoryNumber(item.completion)}%</span> : null}
                    <span className='cn-history-pill'>{changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'}` : typeLabel === 'Baseline' ? 'Baseline' : 'No change details'}</span>
                    {item?.baselineAvailable ? <span className='cn-history-pill'>Baseline available</span> : null}
                  </span>
                  {changes.length > 0 && <span className='cn-history-changes'>{previewChanges.slice(0, 3).map((change, index) => <HistoryChange change={change} key={index} />)}{changes.length > Math.min(previewChanges.length, 3) ? <span className='cn-history-more'>+{changes.length - Math.min(previewChanges.length, 3)} more change{changes.length - Math.min(previewChanges.length, 3) === 1 ? '' : 's'} — open this revision for full detail</span> : null}</span>}
                </button>
              })}
            </div>
          </div>
          <div className='cn-history-detail-col'>
            <div className='cn-history-col-head'><h3>Revision detail</h3>{selectedRevision ? <span>Revision {selectedRevision.revision ?? selectedRevision.Revision ?? '—'}</span> : null}</div>
            {!selectedRevision && !revisionDetailLoading && !revisionDetailError && <div className='cn-history-empty'><span className='cn-history-empty-icon'><Icon name='Eye' size={22} /></span><h3>No revision selected</h3><p>Click any revision card on the left to view the answers saved in that revision.</p></div>}
            {revisionDetailLoading && <div className='cn-history-loading' role='status'><Icon name='Loader' size={18} /> Loading selected revision…</div>}
            {revisionDetailError && <div className='cn-history-error' role='alert'><span><Icon name='AlertCircle' size={16} />{revisionDetailError}</span><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => selectedRevision && loadRevisionDetail(selectedRevision)}>Retry</button></div>}
            {revisionDetail && !revisionDetailLoading && !revisionDetailError && (() => {
              const detail = revisionDetail
              const response = detail.response || detail
              const form = detail.form || {}
              const answerRows = revisionAnswerRows(detail)
              const ruleResults = Array.isArray(response.ruleResults) ? response.ruleResults : []
              const changes = Array.isArray(selectedRevision?.changes) ? selectedRevision.changes : []
              const visibleChanges = changes.filter(change => !isEmptyAnswerChange(change))
              const emptyChanges = changes.filter(isEmptyAnswerChange)
              return <div className='cn-history-detail-scroll'>
                <div className='cn-history-detail-meta'>
                  <div className='cn-history-meta-card'><small>Revision</small><strong>{detail.revision ?? selectedRevision?.revision ?? '—'}</strong></div>
                  <div className='cn-history-meta-card'><small>Latest</small><strong>{detail.isLatest == null ? (historyCurrentRevision == null ? '—' : Number(detail.revision ?? selectedRevision?.revision) === Number(historyCurrentRevision) ? 'Yes' : 'No') : detail.isLatest ? 'Yes' : 'No'}</strong></div>
                  <div className='cn-history-meta-card'><small>Status</small><strong>{detail.status || response.status || '—'}</strong></div>
                  <div className='cn-history-meta-card'><small>Note date</small><strong>{displayDate(detail.formDate || response.formDate)}</strong></div>
                  <div className='cn-history-meta-card'><small>Changed</small><strong>{displayUtcDateTime(detail.changedAtUtc ?? selectedRevision?.createdAtUtc)}</strong></div>
                  <div className='cn-history-meta-card'><small>Changed by</small><strong>{detail.changedByUserId ?? selectedRevision?.createdByUserId ?? '—'}</strong></div>
                  <div className='cn-history-meta-card'><small>Score</small><strong>{detail.totalScore ?? response.totalScore ?? selectedRevision?.totalScore ?? '—'}</strong></div>
                  <div className='cn-history-meta-card'><small>Completion</small><strong>{detail.completion ?? response.completion ?? selectedRevision?.completion ?? '—'}</strong></div>
                </div>
                {(detail.changeReason ?? selectedRevision?.changeReason) ? <p className='cn-history-detail-reason'><strong>Reason:</strong> “{detail.changeReason ?? selectedRevision?.changeReason}”</p> : null}
                {form.name || form.version ? <p className='cn-history-detail-form'>{form.name || historyNote.form.name}{form.version ? ` · v${form.version}` : ''}</p> : null}
                <div>
                  <h4 className='cn-history-section-title'>Changes {changes.length > 0 ? `(${changes.length})` : ''}</h4>
                  {visibleChanges.length > 0 && <div className='cn-history-changes cn-history-detail-changes'>{visibleChanges.map((change, index) => <HistoryChange change={change} key={index} />)}</div>}
                  {emptyChanges.length > 0 && <details className='cn-history-empty-changes'><summary>{emptyChanges.length} empty-value change{emptyChanges.length === 1 ? '' : 's'} (show details)</summary><p>These entries have empty values on both sides; presence may have changed.</p><div className='cn-history-changes cn-history-detail-changes'>{emptyChanges.map((change, index) => <HistoryChange change={change} key={index} />)}</div></details>}
                  {!changes.length && <p className='cn-history-detail-form'>{String(selectedRevision?.type || '').toLowerCase() === 'baseline' ? 'Original response; no previous revision to compare.' : 'No change details were returned for this revision.'}</p>}
                </div>
                <div>
                  <h4 className='cn-history-section-title'>Answers</h4>
                  {answerRows.length ? <div className='cn-history-answers'>{answerRows.map(row => <div className='cn-history-answer-row' key={row.key}><strong>{row.label}</strong><span>{row.value}</span></div>)}</div> : <p className='cn-history-detail-form'>No answers were returned for this revision.</p>}
                </div>
                {ruleResults.length > 0 && <div><h4 className='cn-history-section-title'>Rule results</h4><div className='cn-history-answers'>{ruleResults.map((rule, index) => <div className='cn-history-rule' key={index}>{formatHistoryValue(rule?.message ?? rule?.result ?? rule?.value ?? rule)}</div>)}</div></div>}
              </div>
            })()}
          </div>
        </div>}
        </>}
        {historyTab === 'pdf' && <div className='cn-pdf-history-pane' role='tabpanel' aria-label='Clinical note PDF history'>
          <div className='cn-pdf-history-toolbar'>
            <div className='cn-history-col-head'><h3>PDF uploads</h3><span>{pdfHistoryTotal} {pdfHistoryTotal === 1 ? 'record' : 'records'}</span></div>
            <button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => loadPdfHistory(historyNote, pdfHistoryPage)} disabled={pdfHistoryLoading}><Icon name='RefreshCw' size={13} /> Refresh</button>
          </div>
          {pdfHistoryLoading && <div className='cn-history-loading' role='status'><Icon name='Loader' size={18} /> Loading PDF history…</div>}
          {pdfHistoryError && <div className='cn-history-error' role='alert'><span><Icon name='AlertCircle' size={16} />{pdfHistoryError}</span><button type='button' className='fb-button fb-button--quiet fb-button--small' onClick={() => loadPdfHistory(historyNote, pdfHistoryPage)}>Retry</button></div>}
          {!pdfHistoryLoading && !pdfHistoryError && pdfHistoryItems.length === 0 && <div className='cn-history-empty' role='status'><span className='cn-history-empty-icon'><Icon name='FileText' size={22} /></span><h3>No PDFs uploaded yet</h3><p>Generated clinical note PDFs uploaded for this note will appear here with their revision and hash.</p></div>}
          {!pdfHistoryLoading && !pdfHistoryError && pdfHistoryItems.length > 0 && <>
            <div className='cn-pdf-history-list' role='list'>
              {pdfHistoryItems.map((item, index) => {
                const fileName = item?.fileName ?? item?.FileName ?? item?.name ?? item?.documentName ?? 'Clinical note PDF'
                const revision = normalizeOptionalRevision(item?.revision, item?.Revision, item?.noteRevision, item?.responseRevision)
                const itemHash = normalizeResponseHash(item)
                const uploadedAt = item?.uploadedAtUtc ?? item?.UploadedAtUtc ?? item?.createdAtUtc ?? item?.CreatedAtUtc ?? item?.generatedAtUtc ?? item?.createdAt
                const uploadedBy = item?.uploadedByUserName ?? item?.createdByUserName ?? item?.uploadedBy ?? item?.createdByUserId ?? item?.userId
                const statusLabel = item?.status ?? item?.Status ?? (item?.isCurrent || item?.isLatest ? 'Current' : '')
                const fileSize = formatFileSize(item?.fileSizeBytes ?? item?.sizeBytes ?? item?.fileSize)
                const pdfUrl = safePdfUrl(item?.downloadUrl ?? item?.url ?? item?.fileUrl ?? item?.pdfUrl)
                const isCurrentRev = revision !== null && historyCurrentRevision !== null && historyCurrentRevision !== undefined && Number(revision) === Number(historyCurrentRevision)
                return <article className='cn-pdf-history-card' key={String(item?.id ?? item?.pdfId ?? `${fileName}-${revision ?? 'na'}-${index}`)} role='listitem'>
                  <div className='cn-pdf-history-card-head'>
                    <div className='cn-pdf-history-file'>
                      <span className='cn-pdf-history-icon'><Icon name='FileText' size={15} /></span>
                      <div>
                        <strong>{fileName}</strong>
                        <small>{uploadedAt ? displayUtcDateTime(uploadedAt) : 'Timestamp unavailable'}{uploadedBy ? ` · By ${uploadedBy}` : ''}</small>
                      </div>
                    </div>
                    <div className='cn-history-badges'>
                      {revision !== null && <span className={`cn-badge ${isCurrentRev ? 'cn-badge--current' : 'cn-badge--delta'}`}>Revision {revision}</span>}
                      {statusLabel ? <span className='cn-badge'>{String(statusLabel)}</span> : null}
                      {fileSize ? <span className='cn-badge'>{fileSize}</span> : null}
                    </div>
                  </div>
                  <div className='cn-pdf-history-meta'>
                    {item?.formDate ? <span className='cn-history-pill'>Date {displayDate(item.formDate)}</span> : null}
                    {item?.version ? <span className='cn-history-pill'>Form v{String(item.version).replace(/^v/i, '')}</span> : null}
                    {itemHash ? <span className='cn-pdf-history-hash' title={itemHash}>Hash: <code>{itemHash}</code></span> : null}
                  </div>
                  {pdfUrl ? <div className='cn-pdf-history-actions'><a className='fb-button fb-button--outline fb-button--small' href={pdfUrl} target='_blank' rel='noopener noreferrer'><Icon name='ExternalLink' size={13} /> Open PDF</a></div> : null}
                </article>
              })}
            </div>
            {(pdfHistoryTotal > pdfHistoryPageSize || pdfHistoryPage > 1) && (() => {
              const pdfPageCount = Math.max(1, Math.ceil(pdfHistoryTotal / pdfHistoryPageSize))
              return <div className='cn-pdf-history-pagination'>
                <span>Page {pdfHistoryPage} of {pdfPageCount}</span>
                <div>
                  <button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={pdfHistoryPage <= 1 || pdfHistoryLoading} aria-label='Previous PDF history page' onClick={() => loadPdfHistory(historyNote, Math.max(1, pdfHistoryPage - 1))}><Icon name='ChevronLeft' size={14} /></button>
                  <button type='button' className='fb-icon-button fb-icon-button--tiny' disabled={pdfHistoryPage >= pdfPageCount || pdfHistoryLoading} aria-label='Next PDF history page' onClick={() => loadPdfHistory(historyNote, Math.min(pdfPageCount, pdfHistoryPage + 1))}><Icon name='ChevronRight' size={14} /></button>
                </div>
              </div>
            })()}
          </>}
        </div>}
      </div>
    </section></div>}
    {activeNote && activeForm && <ClinicalNoteModal key={activeNote.id} form={activeForm} patient={activeNote.patient} formDate={activeNote.formDate} initialAnswers={activeNote.answers} initialRepeatEntries={activeNote.repeatEntries} initialRepeatFieldEntries={activeNote.repeatFieldEntries} responseId={activeNote.responseId} readOnly={!activeNote.isEditing && (Boolean(activeNote.isPersisted) || ['Saved', 'Submitted'].includes(String(activeNote.status).toLowerCase()))} onSaveClinicalNote={activeNote.isEditing || (!activeNote.isPersisted && !['Saved', 'Submitted'].includes(String(activeNote.status).toLowerCase())) ? saveNote : null} onSaveClinicalNotePdf={saveClinicalNotePdf} noteLabel='Clinical note' onClose={closeNote} />}
    {toast && <div className='cn-toast' role='status'><Icon name='CheckCircle' size={15} />{toast}<button type='button' aria-label='Dismiss notification' onClick={() => setToast('')}><Icon name='X' size={13} /></button></div>}
  </div>
}

export default ClinicalNotesPage
