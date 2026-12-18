import { notify as appNotify } from '../../../utils/notifications'
import { inviteToPortal, uploadPatientImage } from '../patientsApi'
import { usePatientAuditHistory } from '../patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SearchSelect, SearchSelectStyles } from './SearchSelect'

import { AccordionSection, Field, FormGrid, Icon } from '../../../components/sn'
import { FIELD_GROUPS, PATIENT_STATUS_FIELD, fieldsOf } from '../constants'
import { authStorage } from '../../../services/authStorage'
import { fullName, toInt } from '../patientsHelpers'
import InsuranceForm from './InsuranceForm'
import PatientNotesTab from './PatientNotesTab'
import PatientAuditTab from './PatientAuditTab'
import PatientDocumentsTab from './PatientDocumentsTab'
import PatientAppointmentsTab from './PatientAppointmentsTab'
import PatientMessagesTab from './PatientMessagesTab'
import PatientMedicationsTab from './PatientMedicationsTab'
import PatientSummaryTab from './PatientSummaryTab'
import SecretField from './SecretField'
import PatientDialog from './PatientDialog'
import { patientsApi } from '../patientsApi'

/* ── Dropdown menus inside a dialog ───────────────────────────────────────────
   The dialog card is `overflow: hidden` and its body is `overflow-y: auto`. A
   react-select menu rendered inline (its default) is clipped by those boxes: the
   list paints, but the option under the pointer belongs to the scroll box, so the
   click never reaches it. Verified in Chromium — inline menu: the element at the
   option's centre is <html>; portalled menu: it is the option itself.

   So every select inside a dialog renders its menu in a portal on document.body
   with `menuPosition="fixed"`. The control, the options and the styling are
   unchanged — only where the list is painted. The window scroll is cancelled
   while the menu is open, which is precisely what `position: fixed` needs.
   Outside a dialog (the filters bar) the shared Field keeps its own behaviour. */
const DIALOG_SELECT = Object.freeze({
  isMenuPortalTarget: typeof document === 'undefined' ? null : document.body,
  menuPosition: 'fixed'
})

const isSelect = field => ['select', 'react-select', 'provider', 'practice', 'creatable'].includes(field?.type)



const dialogSelect = field => (isSelect(field) ? { ...field, ...DIALOG_SELECT } : field)

function formatAge(dobValue) {
  if (!dobValue) return ''
  const dob = new Date(dobValue)
  if (Number.isNaN(dob.getTime())) return ''
  const now = new Date()
  let years = now.getFullYear() - dob.getFullYear()
  let months = now.getMonth() - dob.getMonth()
  if (now.getDate() < dob.getDate()) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }
  if (years < 0) return ''
  if (years === 0 && months === 0) {
    const days = Math.max(0, Math.floor((now - dob) / (1000 * 60 * 60 * 24)))
    return `${days} ${days === 1 ? 'day' : 'days'}`
  }
  return `${years} years ${months} months`
}

/* ── Tabs configuration ───────────────────────────────────────────────────────
   One list drives everything: rendering, drag-and-drop order, visibility,
   keyboard navigation and the "Tabs" menu. `Summary` (key: general) is pinned (always first,
   always visible, not draggable). `needsRecord` tabs stay locked until the
   patient has been saved once. */
const TAB_ORDER_KEY = 'pat-tab-order'
const VISIBLE_TABS_KEY = 'pat-visible-tabs'

const EXTRA_TABS = [
  { key: 'insurance', label: 'Insurance', icon: 'shield', needsRecord: 'add insurance' },
  { key: 'notes', label: 'Notes', icon: 'fileText', needsRecord: 'add notes' },
  { key: 'documents', label: 'Documents', icon: 'folder', needsRecord: 'add documents' },
  { key: 'appointments', label: 'Appointments', icon: 'calendar', needsRecord: 'manage appointments' },
  { key: 'messages', label: 'Messages', icon: 'mail', needsRecord: 'send messages' },
  { key: 'medications', label: 'Medications', icon: 'activity' },
  /* Audit trail apna tab hai aur sab se AAKHIR mein — notes ke sath nahi,
     kyunke ye patient ke poore record ka change log hai (notes sirf us ka ek
     hissa hain). `normalizeTabOrder` naye tab ko end par append karta hai, is
     liye pehle se saved tab-order wale users ke liye bhi ye last hi aata hai. */
  { key: 'audit', label: 'Audit Trail', icon: 'shield' }
  /* `clinical` yahan se hata diya: Clinical & History ke views ab Notes tab ke
     andar hain (PatientNotesTab). FHIR_TAB_KEYS/TAB_RIGHTS mein `clinical`
     bacha hua hai taake visibility rights waise hi kaam karein. */
]

const TAB_DEFS = [
  { key: 'general', label: 'Summary', icon: 'layers', pinned: true },
  ...FIELD_GROUPS.map(item => ({ key: item.key, label: item.label, icon: item.icon })),
  ...EXTRA_TABS
]

const TAB_DEF_MAP = Object.fromEntries(TAB_DEFS.map(tab => [tab.key, tab]))
const ALL_TAB_KEYS = TAB_DEFS.map(tab => tab.key)

const TAB_CHILDREN = {
  /* Notes tab ab doosre tabs ka ghar hai: Notes + Audit Trail ke sath
     Clinical & History ke saare views (Problem List, Vitals, Immunizations,
     Labs, Billing, Consents, Timeline) isi tab ke andar hain. Is liye menu
     ke children = dono ke keys. */
  notes: [
    { key: 'notes.list', label: 'Notes' },
    { key: 'clinical.problems', label: 'Problem List & History' },
    { key: 'clinical.vitals', label: 'Vitals & Growth' },
    { key: 'clinical.immunizations', label: 'Immunizations (IIS)' },
    { key: 'clinical.labs', label: 'Labs & Imaging' },
    { key: 'clinical.billing', label: 'Billing / Ledger' },
    { key: 'clinical.consents', label: 'Consents & Privacy' },
    { key: 'clinical.timeline', label: 'Timeline' }
  ],
  clinical: [
    { key: 'clinical.problems', label: 'Problem List & History' },
    { key: 'clinical.vitals', label: 'Vitals & Growth' },
    { key: 'clinical.immunizations', label: 'Immunizations (IIS)' },
    { key: 'clinical.labs', label: 'Labs & Imaging' },
    { key: 'clinical.billing', label: 'Billing / Ledger' },
    { key: 'clinical.consents', label: 'Consents & Privacy' },
    { key: 'clinical.timeline', label: 'Timeline' }
  ]
}

/* ── Header help ─────────────────────────────────────────────────────────────
   The same hover card the Results screen uses (see index.jsx): a purple info
   circle with a panel under it. The text is a short, fixed description of every
   tab and sub-tab exactly as the code above defines them — no patient data, no
   endpoint names. `TAB_HELP_CHILDREN` follows `TAB_CHILDREN`, so a sub-tab that
   is hidden by the "Tabs" menu is not described here either. */
const TAB_HELP_TEXT = {
  general: 'Snapshot of the record with quick links into every section.',
  demographics: 'Name, date of birth, SSN, contacts, address, provider, pharmacy, language and care team, grouped in sections.',
  insurance: 'Primary, Secondary and Other coverage — payer, policy, dates, copay, card images, eligibility and authorizations.',
  notes: 'Clinical notes (read-only: open one to view the published form as it was saved), plus the clinical history views — problems, vitals, immunizations, labs, billing, consents and timeline.',
  audit: 'Every change to this patient\'s record with before and after values, exactly as the server reports it. Read-only.',
  documents: 'Upload or scan files, sort them into folders, e-sign, annotate, share a time-limited link and set an expiry.',
  appointments: 'Book a visit, reschedule, cancel, mark a no-show, collect the copay and enroll the patient in the waitlist.',
  messages: 'Secure portal or internal thread with categories, templates and an AI draft; SMS / email notice carries no PHI.',
  medications: 'Active, past and patient-reported lists, allergies, pharmacy directory, reconciliation and e-prescribing.',
  clinical: 'Problem list, vitals, immunizations, labs, billing ledger, consents and the combined timeline.'
}

const TAB_HELP_CHILDREN = {
  notes: ['Notes', 'Problem List & History', 'Vitals & Growth', 'Immunizations (IIS)', 'Labs & Imaging', 'Billing / Ledger', 'Consents & Privacy', 'Timeline'],
  clinical: ['Problem List & History', 'Vitals & Growth', 'Immunizations (IIS)', 'Labs & Imaging', 'Billing / Ledger', 'Consents & Privacy', 'Timeline']
}

// Entries of the "Tabs" menu: every tab except the pinned Summary one.
const MENU_TABS = TAB_DEFS.filter(tab => !tab.pinned).map(tab => ({
  key: tab.key,
  label: tab.label,
  children: TAB_CHILDREN[tab.key]
}))

const DEFAULT_VISIBLE_TABS = Object.freeze(
  Object.fromEntries(TAB_DEFS.filter(tab => !tab.pinned).map(tab => [tab.key, true]))
)

/* Saved order is merged with the current tab list: unknown/old keys are dropped,
   new tabs are appended at the end, and `general` is always first. */
const normalizeTabOrder = saved => {
  const kept = Array.isArray(saved) ? saved.filter(key => ALL_TAB_KEYS.includes(key) && key !== 'general') : []
  const unique = [...new Set(kept)]
  const missing = ALL_TAB_KEYS.filter(key => key !== 'general' && !unique.includes(key))
  return ['general', ...unique, ...missing]
}

const readStorage = key => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

const writeStorage = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

const TAB_RIGHTS = {
  insurance: 'patients_insurance_view',
  notes: 'patients_notes_view',
  audit: 'patients_notes_view',
  documents: 'patients_documents_view',
  appointments: 'patients_appointments_view',
  messages: 'patients_messages_view',
  medications: 'patients_medications_view',
  clinical: 'patients_clinical_view'
}

const hasRightFlag = (key, defaultVal = false) => {
  const rights = authStorage?.getRights?.()
  if (!rights || !(key in rights)) return defaultVal
  return Boolean(rights[key])
}

const FHIR_SECTION_KEYS = new Set(['sdoh_communication', 'guardian'])
const FHIR_TAB_KEYS = new Set(['medications', 'clinical'])
const visibleFormTabs = () => {
  const showFhir = hasRightFlag('fhir_view', false)
  return FORM_TABS.filter(tab => {
    if (FHIR_TAB_KEYS.has(tab.key) && !showFhir) return false
    const rightKey = TAB_RIGHTS[tab.key]
    return rightKey ? hasRightFlag(rightKey, true) : true
  })
}
const FHIR_FIELD_NAMES = new Set([
  'pronouns',
  'interpreterNeeded',
  'preferredPharmacy',
  'preferredPharmacyExternalId',
  'preferredPharmacyPhone',
  'sexAtBirth',
  'ethnicity',
  'preferredLanguage',
  'privacyRestriction',
  'advanceDirectiveStatus'
])

/* Ye fields shared `Field` se nahi bante — inka apna control hai (neeche
   renderReferenceField), kyunki inhe list + multi-select + plan dena hota hai. */
/* Jin fields ka form default bhar deta hai (EMPTY_PATIENT se) — inki value payload
   mein sirf tab jati hai jab user ne khud badli ho (Round 54: koi fallback nahi). */
const DEMOGRAPHIC_DEFAULTS = [
  'interpreterNeeded', 'patientTimezone', 'country', 'patientAddressType', 'patientPhoneType'
]

const REFERENCE_FIELD_TYPES = new Set(['provider', 'referringProvider', 'users', 'payerPlan'])
const isReferenceField = field => REFERENCE_FIELD_TYPES.has(field?.type)

const CARE_TEAM_SECTION_KEYS = new Set(['provider'])
const CARE_TEAM_FIELD_NAMES = new Set(['providerId', 'pcpName', 'specialists', 'caregivers'])

const sectionsOf = (group, opts = {}) => {
  const raw = group.sections || [{ key: group.key, title: group.label, subtitle: group.subtitle, fields: group.fields || [] }]
  const showFhir = opts.showFhir !== undefined ? opts.showFhir : hasRightFlag('fhir_view', false)
  const showCareTeam = opts.showCareTeam !== undefined ? opts.showCareTeam : hasRightFlag('careTeam_view', false)

  return raw
    .filter(section => (showFhir || !FHIR_SECTION_KEYS.has(section.key)) && (showCareTeam || !CARE_TEAM_SECTION_KEYS.has(section.key)))
    .map(section => ({
      ...section,
      fields: (section.fields || []).filter(field => {
        if (!showFhir && FHIR_FIELD_NAMES.has(field.name)) return false
        if (!showCareTeam && CARE_TEAM_FIELD_NAMES.has(field.name)) return false
        return true
      })
    }))
    .filter(section => section.fields.length > 0)
}

/* Change History — GET /Patient/{patientId}/audit-history (design pehle jaisa hi block). */
function AuditHistory({ patientId }) {
  const audit = usePatientAuditHistory(patientId)
  if (audit.isLoading) return <div className="mt-2 small text-muted">Loading change history…</div>
  if (audit.error) {
    return (
      <div className="mt-2 small text-muted">
        {describeApiOutcome(audit.error, { action: 'audit history' }).text}
      </div>
    )
  }
  if (!audit.history.length) {
    return <div className="mt-2 small text-muted">No change entries found.</div>
  }
  return (
    <div className="mt-2 d-flex flex-column gap-1 small">
      {audit.history.slice(0, 20).map((entry, index) => (
        <div key={entry.id ?? index} className="d-flex justify-content-between gap-2">
          <span>{entry.action || entry.changeType || 'Change'}</span>
          <span className="text-muted">
            {entry.userName || entry.changedBy || '—'} · {(entry.changedAt || entry.createdAt || '').replace('T', ' ').slice(0, 19)}
          </span>
        </div>
      ))}
    </div>
  )
}

export default function PatientForm({
  inline = false,
  mode,
  values,
  errors,
  activeGroup,
  onGroupChange,
  onChange,
  onBlur,
  onSubmit,
  onCancel,
  onReset,
  saving,
  loading,
  providers,
  referringProviders = [],
  userOptions = [],
  /* Round 48 — users list ka debug (kaunsi API/body, kitni rows) + practice ka
     naam/id. Sirf tab dikhta hai jab list khaali ho (throwaway message, koi
     permanent hint nahi). */
  userListDebug = null,
  userListPractice = null,
  insurancePlans = [],
  referenceLoading = false,
  dirty,
  patientId,
  insuranceSaving,
  onInsuranceDirtyChange,
  onInsuranceSavingChange,
  notify,
  submitAttempt = 0,
  hasRecord = false
}) {
  const bodyRef = useRef(null)

  /* Chrome ka autofill dropdown: full page reload (F5) ke baad browser pehle
     input par saved credentials/values ka popup khol deta hai, jo dialog ke
     scroll aur focus ko hila deta hai (user ka "click karna parta hai" wala
     masla). Dialog ke andar autofill band karte hain aur mount par focus
     chup chaap form par rakhte hain — koi jump nahi. */
  useEffect(() => {
    if (!bodyRef.current) return
    const nodes = bodyRef.current.querySelectorAll('input, select, textarea')
    nodes.forEach(node => {
      node.setAttribute('autocomplete', 'off')
      node.setAttribute('autocorrect', 'off')
      node.setAttribute('autocapitalize', 'off')
      node.setAttribute('spellcheck', 'false')
    })
  }, [activeGroup, patientId])
  const tabsMenuRef = useRef(null)
  const [insuranceErrorCount, setInsuranceErrorCount] = useState(0)
  const [inviting, setInviting] = useState(false)
  const [inviteStatus, setInviteStatus] = useState(null)
  const [openSections, setOpenSections] = useState({})
  const [helpOpen, setHelpOpen] = useState(false)
  /* Hover closes on a short delay so the pointer can travel from the circle to
     the card; the timer is cleared when the card is entered or the form unmounts. */
  const helpTimerRef = useRef(null)
  useEffect(() => () => clearTimeout(helpTimerRef.current), [])
  const [focusRequest, setFocusRequest] = useState(null)
  const handleInsuranceSaved = useCallback(
    payload => {
      if (payload?.message) notify?.('success', payload.message)
    },
    [notify]
  )

  /* Child tabs report their own load failures through `notify`. The same failure
     (e.g. "payer list could not be loaded") can be reported again each time a tab
     re-renders or re-activates, so identical non-success messages are shown once
     per 15 seconds. */
  const notifyRef = useRef(notify)
  notifyRef.current = notify
  const recentNotices = useRef(new Map())
  const quietNotify = useCallback((type, message, ...rest) => {
    if (type !== 'success') {
      const key = `${type}:${typeof message === 'string' ? message : JSON.stringify(message)}`
      const now = Date.now()
      const last = recentNotices.current.get(key)
      if (last && now - last < 15000) return
      recentNotices.current.set(key, now)
    }
    notifyRef.current?.(type, message, ...rest)
  }, [])

  /* Tabs are mounted the first time they are opened (and then kept, so unsaved
     input is not lost). Before, every tab mounted at once and fired all of its
     requests together as soon as the form opened. */
  const [visitedTabs, setVisitedTabs] = useState({})
  useEffect(() => {
    if (activeGroup) setVisitedTabs(prev => (prev[activeGroup] ? prev : { ...prev, [activeGroup]: true }))
  }, [activeGroup])
  const mounted = key => activeGroup === key || Boolean(visitedTabs[key])

  const showInsurance = activeGroup === 'insurance'
  const showNotes = activeGroup === 'notes'
  const showAudit = activeGroup === 'audit'
  const showDocuments = activeGroup === 'documents'
  const showAppointments = activeGroup === 'appointments'
  const showMessages = activeGroup === 'messages'
  const showMedications = activeGroup === 'medications'
  const showGeneral = activeGroup === 'general'
  const isFieldGroup = FIELD_GROUPS.some(item => item.key === activeGroup)

  const [tabsMenuOpen, setTabsMenuOpen] = useState(false)
  const [showFhirFields, setShowFhirFields] = useState(() => {
    try { return localStorage.getItem('pat_show_fhir_fields') !== 'false' } catch { return true }
  })
  const [showCareTeamFields, setShowCareTeamFields] = useState(() => {
    try { return localStorage.getItem('pat_show_careteam_fields') !== 'false' } catch { return true }
  })
  const [expandedTabGroups, setExpandedTabGroups] = useState({ notes: false, clinical: false })

  /* ── Tab order (drag & drop) ── */
  const [photoBusy, setPhotoBusy] = useState(false)
  const [tabOrder, setTabOrder] = useState(() => normalizeTabOrder(readStorage(TAB_ORDER_KEY)))
  const [draggedTab, setDraggedTab] = useState(null)
  const [dropTarget, setDropTarget] = useState(null)

  const handleTabDrop = (targetKey, event) => {
    event?.preventDefault()
    const sourceKey = draggedTab || event?.dataTransfer?.getData('text/plain')
    setDraggedTab(null)
    setDropTarget(null)
    if (!sourceKey || sourceKey === targetKey || sourceKey === 'general' || targetKey === 'general') return
    setTabOrder(prev => {
      const from = prev.indexOf(sourceKey)
      const to = prev.indexOf(targetKey)
      if (from === -1 || to === -1) return prev
      const next = [...prev]
      next.splice(from, 1)
      next.splice(to, 0, sourceKey)
      writeStorage(TAB_ORDER_KEY, next)
      return next
    })
  }

  const resetTabOrder = () => {
    setTabOrder(normalizeTabOrder(null))
    try {
      localStorage.removeItem(TAB_ORDER_KEY)
    } catch {}
  }

  /* ── Tab visibility ── */
  const [visibleTabs, setVisibleTabs] = useState(() => {
    const saved = readStorage(VISIBLE_TABS_KEY)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return { ...DEFAULT_VISIBLE_TABS, ...saved }
    return { ...DEFAULT_VISIBLE_TABS }
  })

  const toggleTabVisibility = (key, children) => {
    setVisibleTabs(prev => {
      const nextVal = prev[key] === false
      const next = { ...prev, [key]: nextVal }
      if (Array.isArray(children)) {
        children.forEach(child => {
          next[child.key] = nextVal
        })
      }
      writeStorage(VISIBLE_TABS_KEY, next)
      return next
    })
  }

  const insuranceUnlocked = Boolean(hasRecord)

  // Tabs actually shown, in the saved order. Summary is pinned and never hidden.
  const orderedTabs = useMemo(
    () => tabOrder.map(key => TAB_DEF_MAP[key]).filter(tab => tab && (tab.pinned || visibleTabs[tab.key] !== false)),
    [tabOrder, visibleTabs]
  )

  const isTabLocked = tab => Boolean(tab.needsRecord) && !insuranceUnlocked

  const canOpenTab = key => {
    const tab = orderedTabs.find(item => item.key === key)
    return Boolean(tab) && !isTabLocked(tab)
  }

  // If the active tab gets hidden (or is unknown), fall back to Summary.
  useEffect(() => {
    if (!activeGroup) return
    if (!orderedTabs.some(tab => tab.key === activeGroup)) onGroupChange?.('general')
  }, [activeGroup, orderedTabs, onGroupChange])

  // Close the "Tabs" menu on outside click / Escape.
  useEffect(() => {
    if (!tabsMenuOpen) return undefined
    const onDown = event => {
      if (tabsMenuRef.current && !tabsMenuRef.current.contains(event.target)) setTabsMenuOpen(false)
    }
    const onKey = event => {
      if (event.key === 'Escape') setTabsMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [tabsMenuOpen])

  const group = useMemo(() => FIELD_GROUPS.find(item => item.key === activeGroup) || FIELD_GROUPS[0], [activeGroup])

  const sections = useMemo(
    () =>
      sectionsOf(group, {
        showFhir: hasRightFlag('fhir_view', false) && showFhirFields,
        showCareTeam: hasRightFlag('careTeam_view', false) && showCareTeamFields
      }),
    [group, showFhirFields, showCareTeamFields]
  )

  const errorCount = Object.keys(errors || {}).length

  // Error badge per field-group tab (not the same number on every tab).
  const groupErrors = useMemo(
    () =>
      Object.fromEntries(
        FIELD_GROUPS.map(item => [item.key, errors ? fieldsOf(item).filter(field => errors[field.name]).length : 0])
      ),
    [errors]
  )

  const tabErrorCount = tab => (tab.key === 'insurance' ? insuranceErrorCount : groupErrors[tab.key] || 0)

  const errorsIn = section => (section.fields || []).filter(field => errors?.[field.name]).length

  const visibleFields = fields =>
    (fields || []).filter(field => {
      if (!field.showWhen) return true
      return values?.[field.showWhen.field] === field.showWhen.equals
    })

  /* ── Reference fields (patient form) ────────────────────────────────────────
     Teen fields yahan banate hain, shared `Field` se nahi:
       referringProvider → practice ke referring providers ki list
       users             → Assigned To (multi-select + chips, assignedUserIds)
       payerPlan         → Insurance Payer (plan chunne par planName bhar jata hai)
     Sab values form state ki wohi keys hain jo payload mein jati hain. */
  /* Round 54 (aap ki hidayat): kuch fields ke form defaults hain ('No',
     'America/New_York', 'United States', 'Residential', 'Mobile') — bina chhue hi
     wo payload mein chale jate the. Ab inki value sirf tab jati hai jab user ne
     khud badli ho (`<name>Touched`). Fields ki list: helper `DEMOGRAPHIC_DEFAULTS`. */
  const markFieldTouched = name => {
    if (DEMOGRAPHIC_DEFAULTS.includes(name) && !values?.[`${name}Touched`]) onChange(`${name}Touched`, true)
  }
  const formOnChange = (name, value) => {
    markFieldTouched(name)
    onChange(name, value)
  }

  const assignedIds = Array.isArray(values?.assignedUserIds) ? values.assignedUserIds : []
  const planOptions = useMemo(
    () => (Array.isArray(insurancePlans) ? insurancePlans.filter(plan => plan && plan.value) : []),
    [insurancePlans]
  )
  const setAssigned = next => {
    /* `assignedUserIdsTouched` payload ko batata hai ke user ne isay chhua —
       warna update har save par assignments clear kar deta. */
    onChange('assignedUserIdsTouched', true)
    onChange('assignedUserIds', next)
  }
  const changePayer = planId => {
    const plan = planOptions.find(option => String(option.value) === String(planId))
    onChange('insuranceId', planId)
    /* Plan ka naam payer row se aata hai; user baad mein badal bhi sakta hai. */
    if (plan?.planName) onChange('planName', plan.planName)
  }

  /* Search modes (field ke top par chips) memory mein rehte hain — page reload
     par reset, values par koi asar nahi. */
  const [refMode, setRefMode] = useState('all')
  const [userMode, setUserMode] = useState('all')
  const [providerMode, setProviderMode] = useState('all')

  const refOptions = useMemo(
    () => (Array.isArray(referringProviders) ? referringProviders : [])
      .filter(provider => provider && provider.id)
      .map(provider => ({
        value: String(provider.id),
        /* Label sirf naam + specialty; baqi details (NPI, license, email, title)
           `hint[]` mein — list mein naam ke saath hi inline dikhti hain. */
        label: provider.specialty ? `${provider.name} — ${provider.specialty}` : String(provider.name || ''),
        hint: [
          provider.npi ? `NPI ${provider.npi}` : '',
          provider.licenseNumber ? `${provider.licenseType || 'License'} ${provider.licenseNumber}` : (provider.licenseType || ''),
          provider.positionTitle || '',
          provider.email || ''
        ].filter(Boolean),
        npi: String(provider.npi || ''),
        id: String(provider.id)
      })),
    [referringProviders]
  )
  /* Round 42: field ke ANDAR sirf naam — NPI/license/email waghera field ke andar
     nahi, sirf dropdown list mein. Pehle poora label (naam — specialty) + hint
     field mein bhi chipka hua dikhta tha, is liye design bigad gaya tha. */
  const refSelected = refOptions.find(option => option.value === String(values?.referringProviderId ?? ''))
  const refLabel = refSelected ? (refSelected.label || '').split(' — ')[0] : ''

  /* Round 53: Provider field bhi wohi search-control hai jo Referring Provider /
     Assigned To hain — list `/Providers/getProviders` se aati hai (page ye rows
     pehle se `providers` prop mein deta hai, koi nayi request nahi). Field ke
     andar sirf provider ka naam; NPI / license / email list mein hint ke tor par. */
  const providerOptions = useMemo(
    () => (Array.isArray(providers) ? providers : [])
      .filter(provider => provider && provider.id)
      .map(provider => ({
        value: String(provider.id),
        /* label = field mein dikhne wala naam (` — ` se pehle wala hissa) */
        label: provider.specialty ? `${provider.name} — ${provider.specialty}` : String(provider.name || ''),
        hint: [
          provider.npi ? `NPI ${provider.npi}` : '',
          provider.licenseNumber ? `License ${provider.licenseNumber}` : '',
          provider.taxonomy || provider.positionTitle || '',
          provider.email || provider.emailAddress || ''
        ].filter(Boolean),
        npi: String(provider.npi || ''),
        id: String(provider.id)
      })),
    [providers]
  )
  const providerSelected = providerOptions.find(option => option.value === String(values?.providerId ?? ''))
  const providerLabel = providerSelected ? (providerSelected.label || '').split(' — ')[0] : ''

  const renderReferenceField = field => {
    const error = errors?.[field.name]
    const errorNode = error ? <div className="small text-danger mt-1">{error}</div> : null
    /* Provider (primary) — Referring Provider jaisa hi control, bas list
       `/Providers/getProviders` ki hai. Missing name (sirf id) par label
       "Provider #<id>" — field khaali nahi dikhta. */
    if (field.type === 'provider') {
      const providerIdValue = String(values?.providerId ?? '').trim()
      const known = providerIdValue ? providerOptions.some(option => option.value === providerIdValue) : false
      /* List load hone se pehle bhi field mein NAAM dikhe: selected value ho to
         list ka naam, warna form ki `providerName`, warna `Provider #id`. Field
         kabhi khaali nahi lagta (screenshot wali shikayat). */
      const fallbackLabel = providerIdValue
        ? (known ? '' : (String(values?.providerName || '').trim() || `Provider #${providerIdValue}`))
        : ''
      return (
        <div className="sn-field sn-field--half" key={field.name}>
          {/* Required star wohi markup jo baqi fields ka hai (CSS se laal). */}
          <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>
            {field.label} {field.required ? <span aria-hidden="true">*</span> : null}
          </label>
          <SearchSelect
            id={`pat-field-${field.name}`}
            value={fallbackLabel || providerLabel}
            disabled={saving || loading || referenceLoading}
            loading={referenceLoading}
            placeholder="Select a provider"
            options={providerOptions}
            modes={{ all: 'All', name: 'Name', npi: 'NPI' }}
            mode={providerMode}
            onModeChange={setProviderMode}
            emptyText="No provider matches"
            onSelect={id => {
              const picked = providerOptions.find(option => String(option.value) === String(id))
              onChange(field.name, String(id))
              /* Naam bhi saath rakhte hain — list dobara load na ho to bhi field
                 mein naam dikhta rahe (aur payload/detail dono mein kaam aata hai). */
              onChange('providerName', picked ? (picked.label || '').split(' — ')[0] : '')
              onBlur?.(field.name)
            }}
          />
          {errorNode}
        </div>
      )
    }
    if (field.type === 'referringProvider') {
      return (
        <div className="sn-field sn-field--half" key={field.name}>
          <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>{field.label}</label>
          <SearchSelect
            id={`pat-field-${field.name}`}
            value={refLabel}
            disabled={saving || loading || referenceLoading}
            loading={referenceLoading}
            placeholder="Select a referring provider"
            options={refOptions}
            modes={{ all: 'All', name: 'Name', npi: 'NPI' }}
            mode={refMode}
            onModeChange={setRefMode}
            emptyText="No referring provider matches"
            onSelect={id => {
              onChange(field.name, String(id))
              onBlur?.(field.name)
            }}
          />
          {/* Koi hint nahi (round 35d, R-D): practice resolve ho gayi magar list
              khaali hai to sirf placeholder — dropdown ke neeche koi message nahi. */}
          {errorNode}
        </div>
      )
    }
    if (field.type === 'users') {
      const chosen = userOptions.filter(user => assignedIds.map(String).includes(String(user.id)))
      /* Round 43: jo user pehle se assigned hai wo list mein NAHI aata — uska
         pata field ke neeche chips se chalta hai (naam wahan dikh raha hai), is
         liye list sirf un users ki hai jo abhi add ho sakte hain. Isi liye
         "Already assigned" jaisa label list mein nahi chahiye, aur khaali list
         par bhi "All users are already assigned" jaisa message nahi. */
      const assignedKey = assignedIds.map(String)
      return (
        /* Assigned To poora row leta hai — chips ek hi column mein wrap hoti hain. */
        <div className="sn-field" key={field.name}>
          <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>{field.label}</label>
          <SearchSelect
            id={`pat-field-${field.name}`}
            value=""
            displayValue=""
            disabled={saving || loading}
            loading={referenceLoading}
            placeholder="Add a user…"
            options={userOptions
              .filter(user => !assignedKey.includes(String(user.id)))
              .map(user => ({
                value: String(user.id),
                label: user.name,
                /* Username + role/userType (aur provider name agar API deti hai)
                   — jo field row mein na ho wo list mein aati hi nahi. */
                hint: [
                  user.userName ? `@${user.userName}` : '',
                  user.userType || user.roleName || '',
                  user.providerName || ''
                ].filter(Boolean),
                userName: String(user.userName || ''),
                id: String(user.id)
              }))}
            modes={{ all: 'All', name: 'Name', userName: 'Username' }}
            mode={userMode}
            onModeChange={setUserMode}
            /* Khaali list par "No user matches" ke bajaaye asli wajah: kaunsi API,
               kaunsi body gayi aur kitni rows aayin. Is se pata chalta hai ke
               server ne kuch diya hi nahi ya filter ne kaat diya. */
            emptyText={(() => {
              const attempts = userListDebug?.attempts || []
              if (!userOptions.length && attempts.length) {
                const first = attempts[0] || {}
                const body = first.body || {}
                const bits = [
                  'No user matches',
                  '',
                  `API: POST /Users/getUsers`,
                  `body: practiceName "${body.practiceName || ''}" · practiceId ${body.practiceId || '—'} · inActive ${String(body.inActive)}`,
                  `response: ${first.error ? `error ${first.error}` : `${first.totalRecords ?? 0} row(s)`}${attempts.length > 1 ? ` / ${attempts.length} attempt(s)` : ''}`
                ]
                return bits.join('\n')
              }
              if (!userOptions.length) {
                const practice = userListPractice || {}
                return ['No user matches', '', 'API: POST /Users/getUsers', `practice: ${practice.practiceName || '(naam nahi mila)'} · id ${practice.practiceId || '—'}`, 'response: request nahi gayi (practice resolve nahi hui)'].join('\n')
              }
              return 'No user matches'
            })()}
            onSelect={id => {
              const next = Number(id)
              if (next > 0 && !assignedIds.map(String).includes(String(next))) setAssigned([...assignedIds, next])
            }}
          />
          {chosen.length ? (
            <div className="d-flex flex-wrap gap-1 mt-2">
              {chosen.map(user => (
                <span key={user.id} className="badge text-bg-light border d-inline-flex align-items-center gap-1">
                  {user.name}
                  <button
                    type="button"
                    className="btn-close"
                    style={{ fontSize: 8 }}
                    aria-label={`Remove ${user.name}`}
                    disabled={saving || loading}
                    onClick={() => setAssigned(assignedIds.filter(id => String(id) !== String(user.id)))}
                  />
                </span>
              ))}
            </div>
          ) : null}
          {errorNode}
        </div>
      )
    }
    /* payerPlan */
    return (
      <div className="sn-field sn-field--half" key={field.name}>
        <label className="sn-field__label" htmlFor={`pat-field-${field.name}`}>{field.label}</label>
        <select
          id={`pat-field-${field.name}`}
          className="form-select"
          value={String(values?.[field.name] ?? '')}
          disabled={saving || loading}
          onChange={event => changePayer(event.target.value)}
          onBlur={() => onBlur?.(field.name)}
        >
          <option value="">Select a payer</option>
          {planOptions.map(plan => (
            <option key={plan.value} value={String(plan.value)}>
              {plan.label}{plan.planName ? ` — ${plan.planName}` : ''}
            </option>
          ))}
        </select>
        {errorNode}
      </div>
    )
  }

  const handleTabKeys = event => {
    if (insuranceSaving || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const keys = orderedTabs.filter(tab => !isTabLocked(tab)).map(tab => tab.key)
    if (!keys.length) return
    const current = Math.max(0, keys.indexOf(activeGroup))
    const next =
      event.key === 'Home' ? 0
        : event.key === 'End' ? keys.length - 1
          : event.key === 'ArrowRight' ? (current + 1) % keys.length
            : (current - 1 + keys.length) % keys.length
    event.preventDefault()
    onGroupChange?.(keys[next])
    requestAnimationFrame(() => document.getElementById(`pat-tab-${keys[next]}`)?.focus())
  }

  const handledAttempt = useRef(0)

  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt) return
    handledAttempt.current = submitAttempt
    if (!errorCount) return

    // Prefer the tab that is open; otherwise jump to the first tab that has errors.
    const hasErrorIn = item => fieldsOf(item).some(field => errors[field.name])
    const target = isFieldGroup && hasErrorIn(group) ? group : FIELD_GROUPS.find(hasErrorIn)
    if (!target) return

    const firstError = fieldsOf(target).find(field => errors[field.name])
    if (!firstError) return

    const sectionsWithErrors = sectionsOf(target).filter(section =>
      (section.fields || []).some(field => errors[field.name])
    )
    if (sectionsWithErrors.length) {
      setOpenSections(previous => {
        const updated = { ...previous }
        for (const section of sectionsWithErrors) updated[`${target.key}:${section.key}`] = true
        return updated
      })
    }
    if (target.key !== activeGroup) onGroupChange?.(target.key)
    setFocusRequest({ name: firstError.name, attempt: submitAttempt })
  }, [submitAttempt, errors, group, errorCount, isFieldGroup, activeGroup, onGroupChange])

  useEffect(() => {
    if (!focusRequest) return undefined
    let inner = 0
    // Two frames: lets a tab switch finish rendering before we look for the field.
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        const element = document.getElementById(`pat-field-${focusRequest.name}`)
        if (element && document.activeElement !== element) {
          element.focus({ preventScroll: true })
          element.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
        setFocusRequest(null)
      })
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [focusRequest])

  /* ── Header values (one source of truth for every header/summary) ── */
  const firstName = values?.patientFirstName || values?.firstName || ''
  const lastName = values?.patientLastName || values?.lastName || ''
  const initials = `${(firstName[0] || 'P').toUpperCase()}${(lastName[0] || '').toUpperCase()}`
  const dobValue = values?.dOB || values?.dateOfBirth || values?.dob || ''
  const ageLabel = formatAge(dobValue)
  const insuranceLabel = values?.insurancePlanName || values?.insuranceName || values?.payerName || ''
  const policyLabel = values?.policyNumber || values?.insurancePolicyNumber || ''

  const footerContent = showInsurance ? null : (
    <div className="pat-dialog__foot-inner">
      <div className="pat-dialog__foot-actions">
        <button type="button" className="btn pat-dialog__btn" onClick={onReset} disabled={saving || !dirty}>
          <Icon icon="rotate-ccw" size={14} /> Reset
        </button>
        <button type="button" className="btn pat-dialog__btn" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        {inviteStatus && (
          <span
            className={`small fw-semibold me-auto ${inviteStatus.ok ? 'text-success' : 'text-danger'}`}
          >
            {inviteStatus.ok ? '✓ ' : '⚠ '}
            {inviteStatus.text}
          </span>
        )}
        {mode !== "create" && patientId ? (
          <button
            type="button"
            className="btn btn-outline-primary pat-dialog__btn d-inline-flex align-items-center gap-2"
            disabled={saving || inviting}
            onClick={async () => {
              const pid = patientId || values?.id
              if (!pid) return
              setInviting(true)
              setInviteStatus(null)
              try {
                const res = await inviteToPortal(pid)
                if (res?.invited !== false) {
                  setInviteStatus({ ok: true, text: 'Email sent successfully!' })
                  appNotify.success('Email sent successfully! Portal invitation delivered.')
                } else {
                  setInviteStatus({ ok: false, text: 'Could not send email.' })
                }
              } catch (err) {
                setInviteStatus({ ok: false, text: err?.message || 'Failed to send invitation.' })
              } finally {
                setInviting(false)
              }
            }}
          >
            {inviting ? (
              <>
                <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                Sending...
              </>
            ) : (
              <>
                <Icon icon="mail" size={14} /> Invite to Portal
              </>
            )}
          </button>
        ) : null}
        <button
          type="submit"
          form="pat-demographics-form"
          className="btn btn-primary pat-dialog__btn"
          disabled={saving}
        >
          <Icon icon="check" size={14} /> {saving ? 'Saving...' : mode === 'create' ? 'Register Patient' : 'Save Changes'}
        </button>
      </div>
    </div>
  )

  const formBody = (
    <div className="pat-dialog__content">
      {!inline && patientId ? (
        <div
          className="d-flex align-items-center justify-content-between flex-wrap gap-2 px-3 py-2 mb-3 rounded-3 border"
          style={{
            background: 'linear-gradient(90deg, rgba(124, 58, 237, 0.07) 0%, rgba(124, 58, 237, 0.02) 100%)',
            borderColor: 'rgba(124, 58, 237, 0.2)'
          }}
        >
          <div className="d-flex align-items-center gap-2">
            <span
              className="rounded-circle d-inline-flex align-items-center justify-content-center fw-semibold text-white flex-shrink-0"
              style={{ width: 32, height: 32, backgroundColor: 'var(--sn-primary, #7c3aed)', fontSize: '0.75rem' }}
            >
              {initials}
            </span>
            <div>
              <div className="fw-semibold lh-sm">
                {fullName(values || {}) || `Patient #${patientId}`}
                {values?.gender || values?.sexAtBirth ? (
                  <span className="text-muted fw-normal ms-1">({values.gender || values.sexAtBirth})</span>
                ) : null}
                {ageLabel ? <span className="text-muted fw-normal ms-2">{ageLabel}</span> : null}
              </div>
              <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                ID: <strong>{patientId}</strong> · MRN: <strong>{values?.mrn || '—'}</strong>
              </div>
            </div>
          </div>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="badge rounded-pill text-bg-light border px-2 py-1">
              Insurance: <strong>{insuranceLabel || '—'}</strong>
              {values?.insuranceType ? ` (${values.insuranceType})` : ''}
            </span>
            <span className="badge rounded-pill text-bg-light border px-2 py-1">
              Policy #: <strong>{policyLabel || '—'}</strong>
            </span>
          </div>
        </div>
      ) : null}

      <nav className="sn-tabs patient-form-tabs" aria-label="Patient form sections">
        <div className="sn-tabs__list" role="tablist" aria-label="Patient form sections" onKeyDown={handleTabKeys}>
          {orderedTabs.filter(tab => {
            const showFhir = hasRightFlag('fhir_view', false) && showFhirFields
            if (FHIR_TAB_KEYS.has(tab.key) && !showFhir) return false
            const rightKey = TAB_RIGHTS[tab.key]
            return rightKey ? hasRightFlag(rightKey, false) : true
          }).map(tab => {
            const selected = activeGroup === tab.key
            const locked = isTabLocked(tab)
            const errorBadge = tabErrorCount(tab)
            const canDrag = !tab.pinned && !saving && !insuranceSaving
            const isDragged = draggedTab === tab.key
            const isTarget = dropTarget === tab.key && draggedTab && !isDragged

            /* The draggable element is a wrapper, not the <button>: Firefox does not
               start a drag from a <button>. The button keeps the tab semantics. */
            return (
              <div
                key={tab.key}
                role="presentation"
                draggable={canDrag}
                style={{
                  display: 'flex',
                  alignItems: 'stretch',
                  opacity: isDragged ? 0.4 : 1,
                  cursor: canDrag ? 'grab' : undefined,
                  boxShadow: isTarget ? 'inset 2px 0 0 var(--sn-primary, #7c3aed)' : undefined
                }}
                onDragStart={event => {
                  if (!canDrag) {
                    event.preventDefault()
                    return
                  }
                  setDraggedTab(tab.key)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', tab.key)
                }}
                onDragOver={event => {
                  if (!draggedTab || tab.pinned) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  if (dropTarget !== tab.key) setDropTarget(tab.key)
                }}
                onDragLeave={() => setDropTarget(prev => (prev === tab.key ? null : prev))}
                onDrop={event => handleTabDrop(tab.key, event)}
                onDragEnd={() => {
                  setDraggedTab(null)
                  setDropTarget(null)
                }}
              >
                <button
                  type="button"
                  role="tab"
                  id={`pat-tab-${tab.key}`}
                  aria-selected={selected}
                  aria-controls={selected ? `pat-tabpanel-${tab.key}` : undefined}
                  aria-disabled={locked || undefined}
                  tabIndex={selected ? 0 : -1}
                  title={
                    locked
                      ? `Save the patient demographics first, then ${tab.needsRecord}.`
                      : canDrag
                        ? 'Drag to reorder'
                        : undefined
                  }
                  className={
                    'sn-tabs__tab' +
                    (selected ? ' sn-tabs__tab--active' : '') +
                    (errorBadge ? ' sn-tabs__tab--error' : '')
                  }
                  style={locked ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                  onClick={() => {
                    if (!locked) onGroupChange?.(tab.key)
                  }}
                  disabled={saving || insuranceSaving}
                >
                  <Icon icon={tab.icon} size={15} />
                  <span>{tab.label}</span>
                  {errorBadge ? (
                    <span className="sn-tabs__badge" aria-label={`${errorBadge} errors`}>
                      {errorBadge}
                    </span>
                  ) : null}
                </button>
              </div>
            )
          })}
        </div>
      </nav>

      {/* ── Demographics / field-group panel ── */}
      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id={`pat-tabpanel-${group.key}`}
        aria-labelledby={`pat-tab-${group.key}`}
        hidden={!isFieldGroup}
      >
        <form
          className="patient-demographics-form"
          id="pat-demographics-form"
          noValidate
          onSubmit={event => {
            event.preventDefault()
            onSubmit()
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
          }}
        >
          <div className="sn-stack pat-panel" ref={bodyRef}>
            <div className="d-flex align-items-center gap-3 mb-2">
              <label
                htmlFor="pat-photo-upload"
                className="position-relative rounded-circle d-flex align-items-center justify-content-center fw-semibold text-white flex-shrink-0"
                style={{
                  width: 56,
                  height: 56,
                  backgroundColor: 'var(--sn-primary, #7c3aed)',
                  fontSize: '1.125rem',
                  overflow: 'hidden',
                  cursor: 'pointer'
                }}
                title="Upload patient photo"
              >
                {values?.photoUrl ? (
                  <img src={values.photoUrl} alt="Patient" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  initials
                )}
                <input
                  id="pat-photo-upload"
                  type="file"
                  accept="image/*"
                  className="d-none"
                  onChange={async e => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    /* Pehle local preview (user ko foran dikhe) */
                    const localUrl = URL.createObjectURL(file)
                    onChange('photoUrl', localUrl)
                    if (!patientId) {
                      notifyPatient.info('The photo will be uploaded after the patient is saved.')
                      return
                    }
                    setPhotoBusy(true)
                    try {
                      const imageBase64 = await new Promise((resolve, reject) => {
                        const reader = new FileReader()
                        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
                        reader.onerror = () => reject(reader.error)
                        reader.readAsDataURL(file)
                      })
                      await uploadPatientImage({
                        patientId,
                        expectedVersion: String(values?.version ?? ''),
                        idempotencyKey: globalThis.crypto?.randomUUID?.() || `img-${Date.now()}`,
                        role: 'photo',
                        imageBase64
                      })
                      notifyPatient.success('Photo uploaded.')
                    } catch (error) {
                      const outcome = describeApiOutcome(error, { action: 'photo upload' })
                      notifyPatient(outcome.tone, outcome.text, outcome.hint)
                    } finally {
                      setPhotoBusy(false)
                    }
                  }}
                />
              </label>
              <div>
                <div className="fw-semibold small">{fullName(values || {}) || 'New Patient'}</div>
                <label htmlFor="pat-photo-upload" className="btn btn-link btn-sm p-0 text-decoration-none">
                  {photoBusy ? 'Uploading…' : values?.photoUrl ? 'Change photo' : 'Upload photo'}
                </label>
              </div>
            </div>
            <div className="sn-accordion">
              {sections.map((section, index) => {
                const sectionErrors = errorsIn(section)
                const sectionKey = `${group.key}:${section.key}`
                const defaultOpen = index === 0 || Boolean(section.startOpen)
                return (
                  <AccordionSection
                    key={section.key}
                    id={section.key}
                    idPrefix="pat-section"
                    index={index}
                    title={section.title}
                    subtitle={section.subtitle}
                    count={sectionErrors}
                    open={openSections[sectionKey] ?? defaultOpen}
                    onToggle={() =>
                      setOpenSections(previous => ({
                        ...previous,
                        [sectionKey]: !(previous[sectionKey] ?? defaultOpen)
                      }))
                    }
                  >
                    <FormGrid>
                      {visibleFields(section.fields).map(field =>
                        /* Reference fields (referring provider / assigned users / payer
                           + plan) ka apna control hai — neeche helper mein. */
                        isReferenceField(field) ? (
                          renderReferenceField(field)
                        ) : field.revealable ? (
                          <SecretField
                            key={field.name}
                            idPrefix="pat-field-"
                            field={field}
                            value={values?.[field.name]}
                            error={errors?.[field.name]}
                            onChange={onChange}
                            onBlur={onBlur}
                            disabled={saving || loading}
                          />
                        ) : (
                          <Field
                            key={field.name}
                            idPrefix="pat-field-"
                            field={dialogSelect(isSelect(field) ? { ...field, isClearable: true } : field)}
                            value={values?.[field.name]}
                            error={errors?.[field.name]}
                            onChange={formOnChange}
                            onBlur={onBlur}
                            disabled={saving || loading}
                            providers={providers}
                          />
                        )
                      )}
                    </FormGrid>
                  </AccordionSection>
                )
              })}
            </div>
            {patientId ? (
              <details className="mt-3 border rounded-3 p-3 bg-light-subtle">
                <summary className="fw-medium small" style={{ cursor: 'pointer' }}>
                  Change History (Audit Log)
                </summary>
                <AuditHistory patientId={patientId} />
              </details>
            ) : null}
          </div>
        </form>
      </div>

      {/* ── Summary overview panel ── */}
      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-general"
        aria-labelledby="pat-tab-general"
        hidden={!showGeneral}
      >
        {/* Summary tab ka asli data — POST /Patient/GetPatientSummary (patient save hone par).
            Neeche wale cards purane quick-links hain, is liye alag heading ke saath. */}
        <div className="mb-3">
          <PatientSummaryTab patientId={patientId} patient={values} />
        </div>
        <div className="d-flex align-items-center gap-2 mb-2">
          <h6 className="mb-0 fw-semibold" style={{ fontSize: 13 }}>Quick links</h6>
          <span className="small text-muted">Har section kholne ke liye</span>
        </div>
        <div className="row g-3">
          <div className="col-md-6">
            <div className="p-3 border rounded-3 bg-white h-100">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="mb-0 fw-semibold">Demographics</h6>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none"
                  onClick={() => onGroupChange?.(FIELD_GROUPS[0].key)}
                  disabled={!canOpenTab(FIELD_GROUPS[0].key)}
                >
                  Open
                </button>
              </div>
              <div className="small text-muted d-flex flex-column gap-1">
                <div><strong>Name:</strong> {fullName(values || {}) || '—'}</div>
                <div>
                  <strong>DOB / Age:</strong> {dobValue ? String(dobValue).slice(0, 10) : '—'}
                  {ageLabel ? ` (${ageLabel})` : ''}
                </div>
                <div><strong>Status:</strong> {values?.status || 'Active'}</div>
                <div><strong>Phone:</strong> {values?.phone || values?.mobilePhone || '—'}</div>
                <div><strong>Email:</strong> {values?.email || '—'}</div>
              </div>
            </div>
          </div>
          <div className="col-md-6">
            <div className="p-3 border rounded-3 bg-white h-100">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="mb-0 fw-semibold">Insurance &amp; Coverage</h6>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none"
                  onClick={() => onGroupChange?.('insurance')}
                  disabled={!canOpenTab('insurance')}
                >
                  Open
                </button>
              </div>
              <div className="small text-muted d-flex flex-column gap-1">
                <div><strong>Primary Plan:</strong> {insuranceLabel || '—'}</div>
                <div><strong>Policy #:</strong> {policyLabel || '—'}</div>
                <div><strong>MRN:</strong> {values?.mrn || '—'}</div>
              </div>
            </div>
          </div>
          <div className="col-md-4">
            <div className="p-3 border rounded-3 bg-white h-100">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="mb-0 fw-semibold">Notes &amp; Care Plan</h6>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none"
                  onClick={() => onGroupChange?.('notes')}
                  disabled={!canOpenTab('notes')}
                >
                  Open
                </button>
              </div>
              <div className="small text-muted">Care Plan, Doctor Visits, Goals, E/M &amp; House Visits.</div>
            </div>
          </div>
          <div className="col-md-4">
            <div className="p-3 border rounded-3 bg-white h-100">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="mb-0 fw-semibold">Medications &amp; Clinical</h6>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none"
                  onClick={() => onGroupChange?.('medications')}
                  disabled={!canOpenTab('medications')}
                >
                  Open
                </button>
              </div>
              <div className="small text-muted">Active Rx, Allergies, Problem List, Vitals, Labs &amp; Timeline.</div>
            </div>
          </div>
          <div className="col-md-4">
            <div className="p-3 border rounded-3 bg-white h-100">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="mb-0 fw-semibold">Appointments, Docs &amp; Messages</h6>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-decoration-none"
                  onClick={() => onGroupChange?.('appointments')}
                  disabled={!canOpenTab('appointments')}
                >
                  Open
                </button>
              </div>
              <div className="small text-muted">Upcoming visits, uploaded records, and portal messages.</div>
            </div>
          </div>
        </div>
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-insurance"
        aria-labelledby="pat-tab-insurance"
        hidden={!showInsurance}
      >
        {mounted('insurance') && (
          <InsuranceForm
            patientId={patientId}
            patientName={fullName(values || {})}
            patientDateOfBirth={values?.dOB || values?.dateOfBirth || ''}
            patientProviderId={toInt(values?.providerId)}
            active={showInsurance}
            onCancel={onCancel}
            onDirtyChange={onInsuranceDirtyChange}
            onSavingChange={onInsuranceSavingChange}
            onSaved={handleInsuranceSaved}
            onErrorCountChange={setInsuranceErrorCount}
            notify={quietNotify}
          />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-notes"
        aria-labelledby="pat-tab-notes"
        hidden={!showNotes}
      >
        {mounted('notes') && (
  <PatientNotesTab patientId={patientId} patient={values} visibleSubTabs={visibleTabs} />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-audit"
        aria-labelledby="pat-tab-audit"
        hidden={!showAudit}
      >
        {mounted('audit') && (
  <PatientAuditTab patientId={patientId} />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-documents"
        aria-labelledby="pat-tab-documents"
        hidden={!showDocuments}
      >
        {mounted('documents') && (
  <PatientDocumentsTab patientId={patientId} />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-appointments"
        aria-labelledby="pat-tab-appointments"
        hidden={!showAppointments}
      >
        {mounted('appointments') && (
  <PatientAppointmentsTab patientId={patientId} providers={providers} />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-messages"
        aria-labelledby="pat-tab-messages"
        hidden={!showMessages}
      >
        {mounted('messages') && (
  <PatientMessagesTab patientId={patientId} />
        )}
      </div>

      <div
        className="pat-dialog__tabpanel"
        role="tabpanel"
        id="pat-tabpanel-medications"
        aria-labelledby="pat-tab-medications"
        hidden={!showMedications}
      >
        {mounted('medications') && (
  <PatientMedicationsTab patientId={patientId} />
        )}
      </div>

      {/* Clinical & History ka apna tabpanel hata diya — uske saare views ab
          Notes tab ke andar hain (PatientNotesTab → PatientClinicalTab).
          Is liye yahan koi panel nahi; `clinical` key sirf rights/visibility
          ke liye bachi hai (FHIR_TAB_KEYS) aur uske children Notes ke menu
          mein dikhte hain. */}
    </div>
  )

  if (inline) {
    return (
      <div className="sn-card">
        <SearchSelectStyles />
        <div className="sn-card__head d-flex align-items-center gap-3 p-3 border-bottom">
          <button
            type="button"
            className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1 flex-shrink-0"
            onClick={onCancel}
            disabled={saving || insuranceSaving}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg> Back to List
          </button>
          {/* `minWidth: 0` = chip shrink kar sakta hai (text andar wrap hota hai),
              is liye info + Tabs buttons isi row mein right par fit ho jate hain. */}
          <div className="flex-grow-1 d-flex justify-content-start" style={{ minWidth: 0 }}>
            {patientId ? (
              <div className="d-flex align-items-center justify-content-center flex-wrap gap-3 px-3 py-1 rounded-3 bg-light-subtle border">
                <div
                  className="rounded-circle d-flex align-items-center justify-content-center fw-semibold text-white flex-shrink-0"
                  style={{ width: 34, height: 34, background: '#7c3aed', fontSize: '0.85rem' }}
                >
                  {initials}
                </div>
                <span className="fw-semibold" style={{ fontSize: '1.05rem' }} id="pat-form-title">
                  {fullName(values || {}) || `Patient #${patientId}`}
                </span>
                {ageLabel ? <span className="text-muted" style={{ fontSize: '0.92rem' }}>{ageLabel}</span> : null}
                <span className="text-muted" style={{ fontSize: '0.92rem' }}>
                  ID: <strong>{patientId}</strong>
                </span>
                <span className="text-muted" style={{ fontSize: '0.92rem' }}>
                  MRN: <strong>{values?.mrn || '—'}</strong>
                </span>
                <span className="text-muted" style={{ fontSize: '0.92rem' }}>
                  Insurance: <strong>{insuranceLabel || '—'}</strong>
                </span>
                <span className="text-muted" style={{ fontSize: '0.92rem' }}>
                  Policy #: <strong>{policyLabel || '—'}</strong>
                </span>
              </div>
            ) : (
              <div>
                <h2 className="h5 mb-0" id="pat-form-title">Register a patient</h2>
                <p className="text-muted small mb-0" id="pat-form-subtitle">
                  Sections are saved together. Insurance can be added once the patient exists.
                </p>
              </div>
            )}
          </div>
          {/* `ms-auto flex-shrink-0`: ye buttons header ki TOP row ke right corner
              par rehte hain (top-right), tab strip ke neeche nahi girte. */}
          <div className="d-flex align-items-center gap-2 ms-auto flex-shrink-0">
            {/* Help — same hover pattern as the Results screen, laid out so the
                text has room: a 2-column grid, one row per tab, no scrolling
                for the common tabs, and the sub-tabs as quiet chips. */}
            <div
              className="position-relative"
              style={{ display: 'inline-flex', alignItems: 'center' }}
              onMouseEnter={() => {
                clearTimeout(helpTimerRef.current)
                setHelpOpen(true)
              }}
              onMouseLeave={() => {
                clearTimeout(helpTimerRef.current)
                helpTimerRef.current = setTimeout(() => setHelpOpen(false), 160)
              }}
            >
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  width: 30,
                  height: 30,
                  padding: 0,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: '#f5f3ff',
                  border: '1px solid #ddd6fe',
                  color: '#6d28d9'
                }}
                aria-label="What is on each tab"
                aria-haspopup="true"
                aria-expanded={helpOpen}
                onFocus={() => setHelpOpen(true)}
                onBlur={() => setHelpOpen(false)}
              >
                <Icon icon="info" size={15} />
              </button>
              {helpOpen && (
                <div
                  className="position-absolute end-0"
                  role="tooltip"
                  style={{
                    top: '100%',
                    marginTop: 8,
                    width: 560,
                    maxHeight: 430,
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    zIndex: 9999,
                    background: '#fff',
                    border: '1px solid #e9e6f5',
                    borderRadius: 14,
                    boxShadow: '0 18px 44px rgba(76, 29, 149, .16), 0 2px 8px rgba(17, 24, 39, .06)',
                    fontSize: 12.5,
                    lineHeight: 1.45,
                    textAlign: 'left'
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: 11,
                      width: 11,
                      height: 11,
                      background: '#f6f4ff',
                      borderLeft: '1px solid #e9e6f5',
                      borderTop: '1px solid #e9e6f5',
                      transform: 'rotate(45deg)',
                      borderRadius: 2
                    }}
                  />
                  <div
                    className="d-flex align-items-center gap-2"
                    style={{
                      padding: '9px 14px',
                      background: 'linear-gradient(180deg, #f6f4ff 0%, #f3f0ff 100%)',
                      borderBottom: '1px solid #ece9f8',
                      flex: '0 0 auto'
                    }}
                  >
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: '#ede9fe',
                        color: '#6d28d9',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flex: '0 0 auto'
                      }}
                    >
                      <Icon icon="info" size={13} />
                    </span>
                    <span style={{ fontWeight: 600, fontSize: 13, color: '#4c1d95', letterSpacing: '.01em' }}>
                      What is on each tab
                    </span>
                  </div>
                  <div
                    style={{
                      overflowY: 'auto',
                      padding: '10px 14px',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '10px 18px'
                    }}
                  >
                    {['general', ...TAB_DEFS.filter(tab => !tab.pinned).map(tab => tab.key)]
                      .filter(key => visibleTabs[key] !== false || key === 'general')
                      .map(key => (
                        <div key={key} style={{ minWidth: 0 }}>
                          <div className="d-flex align-items-center gap-2">
                            <span
                              style={{
                                width: 20,
                                height: 20,
                                borderRadius: 6,
                                background: '#f5f3ff',
                                color: '#7c3aed',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flex: '0 0 auto'
                              }}
                            >
                              <Icon icon={TAB_DEF_MAP[key]?.icon || 'layers'} size={12} />
                            </span>
                            <span style={{ fontWeight: 600, color: '#111827', fontSize: 12.5 }}>
                              {TAB_DEF_MAP[key]?.label || key}
                            </span>
                          </div>
                          <div style={{ color: '#4b5563', marginTop: 3 }}>{TAB_HELP_TEXT[key]}</div>
                          {TAB_HELP_CHILDREN[key] ? (
                            <div className="d-flex flex-wrap gap-1" style={{ marginTop: 5 }}>
                              {TAB_HELP_CHILDREN[key].map(child => (
                                <span
                                  key={child}
                                  style={{
                                    background: '#f9fafb',
                                    color: '#6b7280',
                                    border: '1px solid #eef0f3',
                                    borderRadius: 999,
                                    padding: '0 7px',
                                    fontSize: 10.5,
                                    lineHeight: '17px',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {child}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))}
                  </div>
                  <div
                    style={{
                      padding: '7px 14px',
                      background: '#fafafa',
                      borderTop: '1px solid #eef0f3',
                      color: '#6b7280',
                      fontSize: 11.5,
                      flex: '0 0 auto'
                    }}
                  >
                    <strong style={{ color: '#4b5563' }}>Tabs menu:</strong> drag to reorder, tick a tab to show or
                    hide it, and switch the optional FHIR / Care Team sections on or off.
                  </div>
                </div>
              )}
            </div>

          <div className="position-relative" ref={tabsMenuRef}>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
              aria-haspopup="true"
              aria-expanded={tabsMenuOpen}
              onClick={() => setTabsMenuOpen(v => !v)}
            >
              <Icon icon="sliders" size={14} /> Tabs
            </button>
            {tabsMenuOpen && (
              <div
                className="position-absolute end-0 mt-1 p-2 bg-white border rounded-3 shadow-sm"
                style={{ zIndex: 1050, minWidth: '230px', maxHeight: '360px', overflowY: 'auto' }}
              >
                <div className="d-flex align-items-center justify-content-between px-1 mb-1">
                  <span className="small fw-semibold text-muted">Visible Tabs</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-link p-0 text-decoration-none small"
                    onClick={resetTabOrder}
                  >
                    Reset order
                  </button>
                </div>
                <div className="small text-muted px-1 mb-1">Summary is always shown. Drag tabs to reorder.</div>
                {MENU_TABS.filter(item => {
                  const showFhir = hasRightFlag('fhir_view', false) && showFhirFields
                  if (FHIR_TAB_KEYS.has(item.key) && !showFhir) return false
                  const rightKey = TAB_RIGHTS[item.key]
                  return rightKey ? hasRightFlag(rightKey, false) : true
                }).map(item => (
                  <div key={item.key}>
                    <div className="d-flex align-items-center justify-content-between px-1 py-1 small">
                      <label className="d-flex align-items-center gap-2 mb-0" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={visibleTabs[item.key] !== false}
                          onChange={() => toggleTabVisibility(item.key, item.children)}
                        />
                        <span className="fw-medium">{item.label}</span>
                      </label>
                      {item.children && (
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-muted p-0 text-decoration-none"
                          onClick={() => setExpandedTabGroups(prev => ({ ...prev, [item.key]: !prev[item.key] }))}
                          aria-label={`Toggle ${item.label} sub-tabs`}
                          aria-expanded={Boolean(expandedTabGroups[item.key])}
                        >
                          {expandedTabGroups[item.key] ? '▾' : '▸'}
                        </button>
                      )}
                    </div>
                    {item.children && expandedTabGroups[item.key] && (
                      <div className="ps-3 border-start ms-2 mb-1">
                        {item.children.filter(sub => {
                          /* Clinical views bhi fhir_view ke under hain — right na ho
                             to Notes ke menu mein bhi nazar na aayein. */
                          if (String(sub.key).startsWith('clinical.') && !(hasRightFlag('fhir_view', false) && showFhirFields)) return false
                          return true
                        }).map(sub => (
                          <label
                            key={sub.key}
                            className="d-flex align-items-center gap-2 px-1 py-1 small text-muted"
                            style={{ cursor: 'pointer' }}
                          >
                            <input
                              type="checkbox"
                              className="form-check-input mt-0"
                              checked={visibleTabs[sub.key] !== false}
                              onChange={() => toggleTabVisibility(sub.key)}
                            />
                            <span>{sub.label}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {(hasRightFlag('fhir_view', false) || hasRightFlag('careTeam_view', false)) && (
                  <div className="border-top mt-2 pt-2">
                    <div className="px-1 pb-1 small fw-semibold text-muted">Sections</div>
                    {hasRightFlag('fhir_view', false) && (
                      <label className="d-flex align-items-center gap-2 px-1 py-1 small mb-0" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={showFhirFields}
                          onChange={() => setShowFhirFields(v => {
                            const next = !v
                            try { localStorage.setItem('pat_show_fhir_fields', String(next)) } catch {}
                            return next
                          })}
                        />
                        <span className="fw-medium">FHIR Fields</span>
                      </label>
                    )}
                    {hasRightFlag('careTeam_view', false) && (
                      <label className="d-flex align-items-center gap-2 px-1 py-1 small mb-0" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={showCareTeamFields}
                          onChange={() => setShowCareTeamFields(v => {
                            const next = !v
                            try { localStorage.setItem('pat_show_careteam_fields', String(next)) } catch {}
                            return next
                          })}
                        />
                        <span className="fw-medium">Care Team</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          </div>
        </div>
        <div className="sn-card__body p-3">{formBody}</div>
        {footerContent && <div className="sn-card__foot p-3 border-top">{footerContent}</div>}
      </div>
    )
  }

  return (
    <PatientDialog
      open
      title={mode === 'create' ? 'Register a patient' : 'Edit patient'}
      subtitle={mode === 'create' ? 'Sections are saved together. Insurance can be added once the patient exists.' : undefined}
      onClose={onCancel}
      busy={saving || insuranceSaving}
      closeLabel="Close patient form"
      labelledBy="pat-form-title"
      describedBy={mode === 'create' ? 'pat-form-subtitle' : undefined}
      width="62rem"
      footer={footerContent}
    >
      {formBody}
    </PatientDialog>
  )
}
