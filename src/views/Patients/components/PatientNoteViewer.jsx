/**
 * PatientNoteViewer.jsx — ek saved clinical note ka READ-ONLY preview.
 * Path: src/views/Patients/components/PatientNoteViewer.jsx
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 *   Patient ke andar notes sirf DEKHNE ke liye hain — koi edit, koi add, koi
 *   sign. Jo UI staff "Clinical notes" screen par dekhta hai (image-25) wohi
 *   form patient ke against dikhna chahiye, magar bhara hua aur band (locked).
 *
 *   Woh renderer pehle se maujood hai: ClinicalNotes/ClinicalNoteModal.jsx,
 *   jo FormBuilder ke PreviewModal ko as-is forward karta hai — wohi modal jo
 *   published form ko patient ke samne kholta hai (patient banner, print/PDF,
 *   scoring, conditional logic, sab kuch). Usay dobara likhna galati hoti.
 *
 *   Is liye yahan sirf 3 kaam hain:
 *     1. responseId se server ka note record lana          (GetClinicalNote)
 *     2. us note ke form + version ki definition lana      (GetForm)
 *     3. saved answers ko form ke field ids par decode kar ke
 *        PreviewModal ko readOnly + onSaveClinicalNote={null} dena
 *
 *   readOnly + null save ka matlab: form ke saare controls disabled, sirf
 *   "Close note" aur "Save as PDF" — koi Save button nahi.
 *
 * CIRCULAR IMPORT
 *
 *   FormBuilder/data.js ka PAGE_COMPONENTS Patients/index.jsx ko dynamic
 *   import karta hai. Is liye yahan FormBuilder/index.jsx ko seedha import
 *   nahi karte — ClinicalNotes/ClinicalNoteModal.jsx se karte hain (wo pehle
 *   se hi FormBuilder ka wrapper hai, aur ClinicalNotes FormBuilder ko dynamic
 *   nahi karta). Isse cycle nahi banti.
 *
 * DATA SAFETY
 *
 *   - Server ka jawab hi sach hai: form definition load na ho to khaali form
 *     nahi dikhate, saaf message dikhate hain (handoff §12: no dummy success).
 *   - Answers sirf padhe jaate hain; kuch bhi save/update nahi hota.
 *   - SSN/kisi bhi field ki value log nahi hoti.
 */
import { useMemo } from 'react'

import ClinicalNoteModal from '../../ClinicalNotes/ClinicalNoteModal.jsx'
import { useClinicalNotePreview } from '../patientsHooks'
import { describeApiOutcome } from './patientToasts'

/* ── Saved answers → PreviewModal ka answer shape ───────────────────────────
   Server `answers` ko teen tarah se bhej sakta hai:
     (a) plain object            { [fieldId]: value }
     (b) array of rows           [{ fieldId, fieldKey, value, sectionId, entryIndex }]
     (c) envelope ke andar        { answers: [...] } / { answers: {...} }
   Teeno ko ek shape par le aate hain. Repeat sections/fields ko wohi grouping
   milti hai jo ClinicalNotes screen use karti hai (sectionId + entryIndex),
   warna repeatable field ka data pehli entry mein sab kuch daal deta. */
const asObject = value => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null)

export function decodeSavedAnswers(record, form) {
  const raw = record?.answers ?? record?.answerRows ?? record?.responseAnswers ?? record?.values ?? []
  const direct = asObject(raw)
  if (direct) return { answers: direct, repeatEntries: {}, repeatFieldEntries: {} }
  if (!Array.isArray(raw)) return { answers: {}, repeatEntries: {}, repeatFieldEntries: {} }

  /* field.key ↔ field.id ka naksha — server kabhi key bhejta hai, kabhi id. */
  const idByKey = new Map()
  const visit = fields => (fields || []).forEach(field => {
    if (field?.key) idByKey.set(String(field.key), String(field.id))
    visit(field?.children)
  })
  visit(form?.fields)

  const answers = {}
  const repeatEntries = {}
  const repeatFieldEntries = {}

  raw.forEach(row => {
    if (!row || typeof row !== 'object') return
    const rawFieldId = row.fieldId ?? row.fieldKey ?? row.questionId ?? row.key
    if (rawFieldId === null || rawFieldId === undefined) return
    const fieldId = idByKey.get(String(rawFieldId)) || String(rawFieldId)
    const value = row.value ?? row.answerValue ?? row.answer ?? row.response ?? null
    const entryText = row.entryIndex
    const entryIndex = entryText !== null && entryText !== undefined && entryText !== '' && Number.isInteger(Number(entryText))
      ? Number(entryText)
      : null
    const sectionId = row.sectionId ?? row.repeatSectionId ?? row.containerId

    if (sectionId && entryIndex !== null) {
      const entries = repeatEntries[String(sectionId)] || (repeatEntries[String(sectionId)] = [])
      while (entries.length <= entryIndex) entries.push({ id: `saved-entry-${entries.length}`, values: {} })
      entries[entryIndex].values[fieldId] = value
      return
    }
    if (entryIndex !== null) {
      const entries = repeatFieldEntries[fieldId] || (repeatFieldEntries[fieldId] = [])
      while (entries.length <= entryIndex) entries.push({ id: `saved-field-entry-${entries.length}`, value: '' })
      entries[entryIndex].value = value
      return
    }
    answers[fieldId] = value
  })

  return { answers, repeatEntries, repeatFieldEntries }
}

/* List row se preview ke liye zaroori ids. `_server` jaisa kuch nahi — sirf
   jo server ne list mein bhej diya. */
const noteIdentifiers = row => ({
  responseId: row?.responseId ?? row?.id ?? row?.noteId ?? null,
  formId: row?.formId ?? row?.form?.formId ?? null,
  versionId: row?.versionId ?? row?.form?.versionId ?? null,
  version: row?.version ?? row?.form?.version ?? null
})

const formatDate = value => {
  const text = String(value ?? '').trim()
  if (!text) return '—'
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return text
  return `${match[2]}/${match[3]}/${match[1]}`
}

export default function PatientNoteViewer({ note, patient, patientId, onClose, notify = null }) {
  /* Patient banner ke liye naam/DOB — form pasand na karein to list row/patient
     id se. Sirf wo values jo caller de raha hai (koi naya API call nahi). */
  const patientContext = useMemo(() => ({
    id: patient?.id ?? patientId ?? null,
    patientId: patient?.patientId ?? patientId ?? null,
    patientFirstName: patient?.patientFirstName ?? patient?.firstName ?? '',
    patientLastName: patient?.patientLastName ?? patient?.lastName ?? '',
    dOB: patient?.dOB ?? patient?.dob ?? patient?.dateOfBirth ?? '',
    sequenceID: patient?.practicePatientNo ?? patient?.sequenceID ?? ''
  }), [patient, patientId])

  /* Server se note + us ka form — react-query ke through (cache + retry policy
     ek jagah, Patients module ka hi hook). */
  const preview = useClinicalNotePreview(note, true)

  const heading = note?.form?.name || note?.formName || preview.form?.name || 'Clinical note'
  const formDate = String(note?.formDate || note?.visitDate || '').slice(0, 10)

  /* Answers: server ka note record, warna list row (usme bhi answers ho sakte
     hain). GetClinicalNote fail ho to bhi form full khulta hai — bas values
     khaali ho sakti hain, aur wo baat UI par likhi jati hai. */
  const answers = useMemo(
    () => (preview.form ? decodeSavedAnswers(preview.record || note, preview.form) : null),
    [preview.form, preview.record, note]
  )

  if (preview.isLoading) {
    return (
      <div className="border rounded-3 bg-white p-3">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
          <span className="fw-semibold small">{heading}</span>
          <button type="button" className="btn btn-sm btn-link text-decoration-none p-0" onClick={onClose}>Close</button>
        </div>
        <div className="small text-muted d-flex align-items-center gap-2" role="status" aria-live="polite">
          <span className="spinner-border spinner-border-sm" aria-hidden="true" />
          Loading the saved note…
        </div>
      </div>
    )
  }

  /* Form definition na aaye to khaali form nahi dikhate — saaf message.
     Sirf GetForm ki nakaami preview rokti hai; GetClinicalNote ka error nahi. */
  const failed = preview.error || !preview.form || !Array.isArray(preview.form.fields) || preview.form.fields.length === 0
  if (failed) {
    const outcome = preview.error
      ? describeApiOutcome(preview.error, { action: 'clinical note' })
      : { tone: 'warning', text: 'The published form behind this note returned no fields.', hint: 'Reopen the note, or check that the form is still published in Form Builder.' }
    if (notify) notify(outcome.tone, outcome.text, outcome.hint)
    return (
      <div className="border rounded-3 bg-white p-3">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
          <span className="fw-semibold small">{heading}</span>
          <button type="button" className="btn btn-sm btn-link text-decoration-none p-0" onClick={onClose}>Close</button>
        </div>
        <div className="small text-danger" role="alert">{outcome.text}</div>
        {outcome.hint ? <div className="small text-muted mt-1">{outcome.hint}</div> : null}
        <div className="small text-muted mt-1">
          Date: {formatDate(formDate)}{note?.version ? ` · Version v${note.version}` : ''}
        </div>
      </div>
    )
  }

  const responseId = note?.responseId ?? note?.id ?? null

  /* READ-ONLY: onSaveClinicalNote = null → Save button render hi nahi hota.
     readOnly = true → saare field controls disabled (dikhte hain, badle nahi
     ja sakte). Patient ko yahan sirf dekhne ka haq hai. */
  return (
    <div className="border rounded-3 bg-white">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 px-3 border-bottom">
        <div className="small">
          <span className="fw-semibold">{heading}</span>
          <span className="text-muted">
            {` · Date: ${formatDate(formDate)}`}
            {note?.version ? ` · Version v${note.version}` : ''}
            {note?.status ? ` · ${note.status}` : ''}
          </span>
        </div>
        <span className="small text-muted">Read-only — this note cannot be edited here.</span>
      </div>
      {preview.detailError ? (
        <div className="px-3 py-2 small" role="alert" style={{ borderBottom: '1px solid #e9ecef' }}>
          <span className="text-warning-emphasis">
            {describeApiOutcome(preview.detailError, { action: 'saved answers' }).text}
          </span>
          <span className="text-muted"> The published form is shown below without its saved values.</span>
          <button type="button" className="btn btn-sm btn-link text-decoration-none p-0 ms-1" onClick={() => preview.refetch()}>
            Retry
          </button>
        </div>
      ) : null}
      <ClinicalNoteModal
        key={responseId || preview.form.formId || 'note'}
        form={preview.form}
        patient={patientContext}
        formDate={formDate}
        initialAnswers={answers.answers}
        initialRepeatEntries={answers.repeatEntries}
        initialRepeatFieldEntries={answers.repeatFieldEntries}
        responseId={responseId}
        readOnly
        /* Patient ke andar khula hai → "Patient note". Clinical Notes screen
           apna "Clinical note" bhejti hai, Form Builder ka preview "Form
           preview" — wohi ek renderer, context ke hisaab se label. */
        noteLabel="Patient note"
        onSaveClinicalNote={null}
        onClose={onClose}
      />
    </div>
  )
}
