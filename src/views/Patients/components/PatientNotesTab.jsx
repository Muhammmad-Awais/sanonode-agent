/**
 * PatientNotesTab.jsx — patient ke clinical notes: LIST + READ-ONLY PREVIEW.
 * Path: src/views/Patients/components/PatientNotesTab.jsx
 * ============================================================================
 * WHAT THIS TAB IS NOW (aur kya nahi)
 *
 *   Patient ke andar notes sirf DEKHNE ke liye hain. Is liye:
 *     ✅ notes ki list (form ka naam, date, version, status) — row par click
 *        → wohi form, bhara hua, read-only preview mein khulta hai
 *     ✅ "Notes" view (list → read-only preview)
 *     ✅ Clinical & History ke saare views (Problem List … Timeline)
 *     ❌ + Add Note      ❌ Sign      ❌ Edit      ❌ Delete
 *     ❌ note-type sub-tabs (Care Plan / Doctor Visit / …)
 *     ❌ native editor, template picker, ICD-10 picker, goals picker
 *
 *   Note ka roop wohi hai jo "Clinical notes" screen (image-25) par hai —
 *   published form ka preview (PatientNoteViewer → ClinicalNoteModal →
 *   FormBuilder PreviewModal), kyunke patient ko wohi form dikhna chahiye
 *   jo us ke record mein save hua hai.
 *
 * DATA
 *
 *   GET /FormBuilder/GetPatientClinicalNotes  (patientsApi.getPatientNotesForPatient)
 *   Har row: responseId, formId, versionId, formName, formDate, version, status.
 *   Row khulte waqt PatientNoteViewer server se poora note + form khud laata hai.
 *
 * KYA HATA (aur kyun)
 *
 *   Purana editor isi tab ke andar tha (PatientNoteForm, PatientNotesTable,
 *   PatientGoalPicker, PatientDiagnosisPicker, noteFields.js). Patient ko
 *   edit/sign ka haq nahi, is liye wo saara UI yahan se nikal diya gaya hai.
 *   Answer mapping ab server ke form fields par hoti hai, hardcoded forms par
 *   nahi — is se wohi form dikhta hai jo staff ne publish kiya tha.
 */
import { useMemo, useState } from 'react'

import { usePatientNotes } from '../patientsHooks'
import PatientClinicalNotesList from './PatientClinicalNotesList'
import { describeApiOutcome } from './patientToasts'
import PatientClinicalTab from './PatientClinicalTab'
import PatientNoteViewer from './PatientNoteViewer'

/* View-strip — Notes | <clinical & history>.
 *
 *   Audit Trail yahan nahi — uska apna patient tab hai (PatientAuditTab).
 *   Notes isi tab ka apna view hai (read-only). Baqi wo views hain jo
 *   pehle "Clinical & History" tab ke andar thay — ab wohi yahan, usi component
 *   se (PatientClinicalTab), is liye data endpoints, Add/Save edits aur
 *   fhir_view filtering bilkul waise hi chalti hai.
 *
 *   Clinical views `fhir_view` right ke under hain: false ho to sirf Notes
 *   rehta hai, clinical views strip se ghaib.
 *   2026-11-30 · user decisions:
 *     - clinical views Notes ke andar
 *     - Audit Trail alag patient tab (Notes ke sath nahi) */
const BASE_VIEWS = [
  { key: 'notes', label: 'Notes' }
]

const CLINICAL_VIEWS = [
  { key: 'clinical.problems', label: 'Problem List & History' },
  { key: 'clinical.vitals', label: 'Vitals & Growth' },
  { key: 'clinical.immunizations', label: 'Immunizations (IIS)' },
  { key: 'clinical.labs', label: 'Labs & Imaging' },
  { key: 'clinical.billing', label: 'Billing / Ledger' },
  { key: 'clinical.consents', label: 'Consents & Privacy' },
  { key: 'clinical.timeline', label: 'Timeline' }
]

/* Store se aane wala flag: kuch bhi saved na ho to patient ke clinical tabs
   default ON hain (pehle jaisa behaviour) — sirf explicit `false` hide karta hai. */
const showFhirViews = visibleSubTabs => visibleSubTabs?.fhir_view !== false

/* List row → wohi shape jo viewer expect karta hai. Server ke field naam
   alag alag builds mein alag aate hain, is liye har jagah fallback. */
const normaliseNote = row => ({
  id: String(row?.responseId ?? row?.id ?? `${row?.formId ?? 'note'}-${row?.formDate ?? ''}`),
  responseId: row?.responseId ?? row?.id ?? null,
  formId: row?.formId ?? row?.form?.formId ?? null,
  versionId: row?.versionId ?? row?.form?.versionId ?? null,
  version: String(row?.version ?? row?.form?.version ?? row?.versionLabel ?? ''),
  formDate: String(row?.formDate ?? row?.visitDate ?? row?.submittedAtUtc ?? '').slice(0, 10),
  status: String(row?.status ?? ''),
  /* Clinical view ka matching isi par hota hai (noteType pehle, phir form ka
     naam) — is liye type yahan bhi rakhte hain, warna filter kaam nahi karta. */
  noteType: String(row?.noteType ?? row?.type ?? row?.category ?? ''),
  form: { name: String(row?.formName ?? row?.name ?? row?.form?.name ?? 'Clinical form').trim() }
})

const formatDate = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  return match ? `${match[2]}/${match[3]}/${match[1]}` : (value || '—')
}

export default function PatientNotesTab({ patientId, patient = null, visibleSubTabs = {} }) {
  const [view, setView] = useState('notes')
  const [openNoteId, setOpenNoteId] = useState(null)

  const views = useMemo(() => {
    const clinicalVisible = showFhirViews(visibleSubTabs)
    const extras = clinicalVisible
      ? CLINICAL_VIEWS.filter(item => visibleSubTabs?.[item.key] !== false)
      : []
    return [...BASE_VIEWS, ...extras]
  }, [visibleSubTabs])

  /* Agar koi clinical view chuni hui hai to strip ke neeche wohi render hota hai
     — list/preview wala block tab hi chalta hai jab view Notes ho. */
  const isClinicalView = CLINICAL_VIEWS.some(item => item.key === view)

  /* Saare notes — koi note-type filter nahi (published forms par note type
     hota hi nahi, is liye type ke sub-tabs jhoote hote hain). Ek hi query,
     jo clinical views ke saath share hoti hai. */
  const list = usePatientNotes(patientId, 'all')
  const notes = useMemo(() => (list.notes || []).map(normaliseNote), [list.notes])

  return (
    <div className="d-flex flex-column gap-3">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <ul className="nav nav-tabs flex-wrap">
          {views.map(item => (
            <li className="nav-item" key={item.key}>
              <button
                type="button"
                className={`nav-link small ${view === item.key ? 'active fw-semibold' : 'text-muted'}`}
                onClick={() => setView(item.key)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
        {view === 'notes' ? (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => list.refetch()}
            disabled={list.isFetching}
          >
            {list.isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        ) : null}
      </div>

      {/* Clinical views — read-only: har view apne noteType/naam se match hone
          wali notes ki list dikhata hai, "View" par read-only preview khulta
          hai. Koi add/edit/sign nahi (patient role view-only). */}
      {isClinicalView ? (
        <PatientClinicalTab
          patientId={patientId}
          patient={patient}
          visibleSubTabs={visibleSubTabs}
          controlledSubTab={String(view).replace('clinical.', '')}
          hideSubTabs
          notes={notes}
          notesLoading={list.isLoading}
          notesError={list.error}
        />
      ) : null}

      {view === 'notes' ? (
        <PatientClinicalNotesList
          viewKey="all"
          title="Clinical notes"
          emptyText="No clinical notes have been saved for this patient yet."
          patientId={patientId}
          patient={patient}
          notes={notes}
        />
      ) : null}
    </div>
  )
}
