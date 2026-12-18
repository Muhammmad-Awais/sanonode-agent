/**
 * PatientClinicalNotesList.jsx — ek clinical view ke notes (sirf padhne ke liye).
 * Path: src/views/Patients/components/PatientClinicalNotesList.jsx
 * ============================================================================
 * WHY
 *
 *   Patient ke andar har clinical view (Problem List, Vitals, Immunizations,
 *   Labs, Billing, Consents) ka apna data Form Builder ke published forms se
 *   aata hai — wohi list jo Notes tab dikhata hai:
 *
 *       POST /FormBuilder/GetPatientClinicalNotes
 *       { patientId, formId: null, page, pageSize, noteType: '' }
 *
 *   Yahan sirf DEKHNA hai: list + "View" (read-only preview, jo
 *   PatientNoteViewer → ClinicalNoteModal readOnly se khulta hai).
 *   Koi Add / Record / Save / Sign nahi — patient role view-only hai.
 *
 * MATCHING (user decision 2026-11-30)
 *
 *   1. Pehle `noteType` par match: note ka noteType us view ke keywords se
 *      milta ho (case/space/underscore ignore).
 *   2. Warna (aur noteType match na ho to bhi) form ke naam se: keyword form
 *      title mein ho. Asli data mein noteType aksar `null` aata hai (Save par
 *      bheja jata hai), is liye naam ka fallback lazmi hai.
 *   3. Na mile to us view mein kuch nahi dikhta ("No ... notes") — guess nahi,
 *      kyunke galat note dikhana galat data dikhane jaisa hai.
 *
 *   `notes` hook se aati hui poori list hai (ek hi query, sab views share
 *   karte hain — react-query cache), is liye filtering client par hoti hai.
 */
import { useMemo, useState } from 'react'

import { usePatientNotes } from '../patientsHooks'
import { describeApiOutcome } from './patientToasts'
import PatientNoteViewer from './PatientNoteViewer'

/* Note ka "type" — server alag alag naam bhej sakta hai. */
const noteTypeOf = note =>
  String(note?.noteType ?? note?.form?.noteType ?? note?.type ?? note?.category ?? '').trim()

export const normaliseKey = value => String(value || '').toLowerCase().replace(/[\s_-]+/g, '')

/* Antonyms jo kisi bhi keyword se pehle check hote hain — "immunization" mein
   "lab" jaisa kuch nahi, magar "problem list" vs "vital" etc. Is se galat
   bucket mein note na jaye. */
const KEYWORDS = {
  problems: { type: ['problem', 'problems', 'problemlist', 'diagnosis', 'condition'], name: ['problem', 'diagnos', 'condition', 'history'] },
  vitals: { type: ['vital', 'vitals', 'vitalsign', 'growth', 'measurement'], name: ['vital', 'growth', 'measurement'] },
  immunizations: { type: ['immunization', 'immunisation', 'vaccine', 'vaccination', 'iis'], name: ['immun', 'vaccin'] },
  labs: { type: ['lab', 'labs', 'laboratory', 'imaging', 'radiology', 'pathology'], name: ['lab', 'imaging', 'radiolog', 'patholog'] },
  billing: { type: ['billing', 'ledger', 'claim', 'claims', 'invoice', 'payment'], name: ['billing', 'ledger', 'claim', 'invoice', 'payment'] },
  consents: { type: ['consent', 'consents', 'privacy', 'roi', 'hipaa'], name: ['consent', 'privacy', 'authorization'] }
}

const matches = (haystack, needles) => {
  const key = normaliseKey(haystack)
  if (!key) return false
  return needles.some(n => key.includes(normaliseKey(n)))
}

/* noteType pehle, warna form ka naam. OR is liye ke agar noteType koi generic
   value ho (masalan "care_plan") magar form ka naam "Vitals" ho, tab bhi note
   apne view mein aaye — warna wo note kisi bhi clinical view mein na aata aur
   gum ho jata (asli data mein noteType aksar null hota hai). */
export function noteBelongsToView(note, viewKey) {
  if (!viewKey || viewKey === 'all') return true
  const rule = KEYWORDS[viewKey]
  if (!rule) return false
  const type = noteTypeOf(note)
  const formName = note?.form?.name || note?.formName || note?.title || ''
  const byType = type ? matches(type, rule.type) || matches(type, rule.name) : false
  if (byType) return true
  return matches(formName, rule.name) || matches(formName, rule.type)
}

export default function PatientClinicalNotesList({
  viewKey,
  title,
  emptyText,
  patientId,
  patient = null,
  /* Notes tab pehle se list fetch kar chuka hai — dobara network na ho. */
  notes: providedNotes = null,
  notesLoading = null,
  notesError = null
}) {
  const ownsQuery = providedNotes === null
  const ownList = usePatientNotes(patientId, 'all', ownsQuery)
  const notes = providedNotes ?? ownList.notes
  const isLoading = notesLoading !== null ? Boolean(notesLoading) : ownsQuery ? ownList.isLoading : false
  const error = notesError !== null ? notesError : ownsQuery ? ownList.error : null
  const refetch = ownList.refetch

  const [openNoteId, setOpenNoteId] = useState(null)

  const rows = useMemo(
    () => (Array.isArray(notes) ? notes.filter(note => noteBelongsToView(note, viewKey)) : []),
    [notes, viewKey]
  )
  const openNote = rows.find(note => note.id === openNoteId) || null
  const errorText = error ? describeApiOutcome(error, { action: title || 'clinical notes' }).text : ''

  if (openNote) {
    return (
      <PatientNoteViewer
        note={openNote}
        patient={patient}
        patientId={patientId}
        onClose={() => setOpenNoteId(null)}
      />
    )
  }

  return (
    <div className="border rounded-3 bg-white">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 px-3 border-bottom">
        <span className="fw-semibold small">{title || 'Clinical notes'}</span>
        <span className="small text-muted">
          {isLoading ? 'Loading…' : `${rows.length} note${rows.length === 1 ? '' : 's'} · read-only`}
          {ownsQuery ? (
            <button
              type="button"
              className="btn btn-sm btn-link text-decoration-none ms-1 p-0"
              onClick={() => refetch()}
            >
              Refresh
            </button>
          ) : null}
        </span>
      </div>

      {isLoading && (
        <div className="p-3 small text-muted d-flex align-items-center gap-2" role="status" aria-live="polite">
          <span className="spinner-border spinner-border-sm" aria-hidden="true" />
          Loading notes…
        </div>
      )}

      {!isLoading && errorText && (
        <div className="p-3 small" role="alert">
          <span className="text-danger">{errorText}</span>
          <button type="button" className="btn btn-sm btn-link text-decoration-none" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      )}

      {!isLoading && !errorText && rows.length > 0 && (
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0 small">
            <thead className="table-light">
              <tr>
                <th>FORM</th>
                <th>DATE</th>
                <th>VERSION</th>
                <th>STATUS</th>
                <th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {rows.map(note => (
                <tr key={note.id}>
                  <td className="fw-semibold">{note.form?.name || note.formName || '—'}</td>
                  <td className="text-nowrap">{formatDate(note.formDate)}</td>
                  <td className="text-nowrap">{note.version ? `v${note.version}` : '—'}</td>
                  <td>{note.status || '—'}</td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-link text-decoration-none p-0"
                      onClick={() => setOpenNoteId(note.id)}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!isLoading && !errorText && rows.length === 0 && (
        <div className="p-3 small text-muted">{emptyText || 'No notes have been saved for this patient yet.'}</div>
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
