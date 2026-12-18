/**
 * PatientClinicalTab.jsx — patient ki clinical views, READ-ONLY.
 * Path: src/views/Patients/components/PatientClinicalTab.jsx
 * ============================================================================
 * WHY (user decision, 2026-11-30)
 *
 *   Patient ke andar kuch bhi add nahi hota. Har clinical view (Problem List,
 *   Vitals, Immunizations, Labs, Billing, Consents) apne form ke saved notes
 *   ki list dikhata hai — data wohi API se aata hai jo Notes tab use karta hai:
 *
 *       POST /FormBuilder/GetPatientClinicalNotes
 *
 *   "View" par wohi read-only preview khulta hai jo Notes tab mein
 *   (PatientNoteViewer → ClinicalNoteModal readOnly). Koi Add / Record /
 *   Save / Sign / Acknowledge control nahi — purane forms (BP/HR/weight,
 *   vaccine, problem, consents checkboxes) sab hata diye gaye hain.
 *
 * TIMELINE
 *
 *   Timeline ke apne form notes nahi hote; wo patient ke creation events hain
 *   (GET /Patient/{id}/timeline, max 50). Is liye wahan wohi read-only list
 *   dikhti hai jo pehle thi — bas add/edit kuch nahi.
 *
 * STRIP
 *
 *   Notes tab ke andar render hone par apni pill strip nahi dikhati
 *   (`hideSubTabs` + `controlledSubTab`), warna do strips ban jati thin.
 */
import { useMemo } from 'react'

import { usePatientTimeline } from '../patientsHooks'
import PatientClinicalNotesList from './PatientClinicalNotesList'

const VIEWS = [
  { key: 'problems', label: 'Problem List & History', empty: 'No problem-list notes have been saved for this patient yet.' },
  { key: 'vitals', label: 'Vitals & Growth', empty: 'No vitals notes have been saved for this patient yet.' },
  { key: 'immunizations', label: 'Immunizations (IIS)', empty: 'No immunization notes have been saved for this patient yet.' },
  { key: 'labs', label: 'Labs & Imaging', empty: 'No lab or imaging notes have been saved for this patient yet.' },
  { key: 'billing', label: 'Billing / Ledger', empty: 'No billing notes have been saved for this patient yet.' },
  { key: 'consents', label: 'Consents & Privacy', empty: 'No consent notes have been saved for this patient yet.' },
  { key: 'timeline', label: 'Timeline', empty: 'No timeline events yet.' }
]

export default function PatientClinicalTab({
  patientId,
  patient = null,
  visibleSubTabs = {},
  controlledSubTab = null,
  hideSubTabs = false,
  /* Notes tab se aayi hui list — dobara fetch na ho. */
  notes = null,
  notesLoading = false,
  notesError = null
}) {
  const activeView = controlledSubTab || 'problems'

  const views = useMemo(
    () => VIEWS.filter(view => visibleSubTabs?.[`clinical.${view.key}`] !== false),
    [visibleSubTabs]
  )
  const current = views.find(view => view.key === activeView) || views[0] || VIEWS[0]

  /* Timeline apne endpoint se — iske notes nahi hote. Sirf tab fetch hota hai. */
  const timelineQuery = usePatientTimeline(patientId, current.key === 'timeline')
  const timelineEvents = useMemo(() => {
    const rows = Array.isArray(timelineQuery.data) ? timelineQuery.data : timelineQuery.data?.items || []
    return rows.map((event, index) => ({
      key: String(event?.id ?? index),
      type: String(event?.type || 'event').replace(/_/g, ' '),
      text: String(event?.text || event?.summary || event?.description || event?.message || ''),
      date: formatDate(event?.atUtc || event?.createdAtUtc || event?.date)
    }))
  }, [timelineQuery.data])

  return (
    <div className="d-flex flex-column gap-3">
      {!hideSubTabs && (
        <ul className="nav nav-pills flex-wrap gap-1">
          {views.map(view => (
            <li className="nav-item" key={view.key}>
              <span className={`nav-link btn-sm py-1 px-2 ${view.key === current.key ? 'active' : 'text-muted'}`}>
                {view.label}
              </span>
            </li>
          ))}
        </ul>
      )}

      {current.key === 'timeline' ? (
        <div className="list-group">
          {/* Handoff: server timeline creation events only deta hai, max 50,
              hasMore ke saath — mukammal history nahi. */}
          <div className="list-group-item bg-light small text-muted">
            Creation events only (most recent 50). This is not a complete clinical history.
          </div>
          {timelineQuery.isLoading ? (
            <div className="list-group-item text-center text-muted small py-3">Loading timeline…</div>
          ) : null}
          {!timelineQuery.isLoading && timelineEvents.length === 0 ? (
            <div className="list-group-item text-center text-muted small py-3">No timeline events yet.</div>
          ) : null}
          {timelineEvents.map(event => (
            <div key={event.key} className="list-group-item d-flex justify-content-between align-items-center small">
              <div>
                <span className="badge text-bg-secondary me-2">{event.type}</span>
                {event.text || '—'}
              </div>
              <span className="text-muted">{event.date}</span>
            </div>
          ))}
        </div>
      ) : (
        <PatientClinicalNotesList
          viewKey={current.key}
          title={current.label}
          emptyText={current.empty}
          patientId={patientId}
          patient={patient}
          notes={notes}
          /* Notes tab ki list di hui ho to wohi use karo, warna apni fetch. */
          notesError={notesError}
          notesLoading={notesLoading}
        />
      )}
    </div>
  )
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' })
}
