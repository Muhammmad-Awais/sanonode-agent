import { useState } from 'react'
import { ConfirmDialog } from '../../../components/sn'
import { fullName, formatDate } from '../patientsHelpers'

export default function DuplicateMergeDialog({
  open,
  primaryCandidate,
  secondaryCandidate,
  onCancel,
  onConfirmMerge,
  busy = false
}) {
  const [survivingId, setSurvivingId] = useState(primaryCandidate?.id || '')
  /* Round 55: reason khaali — clinician likhta hai (default text invent nahi). */
  const [reason, setReason] = useState('')

  if (!open || !primaryCandidate || !secondaryCandidate) return null

  const activeSurvivingId = survivingId || primaryCandidate.id
  const mergedId = activeSurvivingId === primaryCandidate.id ? secondaryCandidate.id : primaryCandidate.id

  const handleConfirm = () => {
    onConfirmMerge?.({
      survivingPatientId: activeSurvivingId,
      mergedPatientId: mergedId,
      /* Round 55: reason invent nahi hota — clinician jo likhe wohi. */
      reason: reason.trim()
    })
  }

  return (
    <ConfirmDialog
      open={open}
      title="Merge Duplicate Patients"
      confirmLabel={busy ? 'Merging...' : 'Confirm Merge'}
      onCancel={onCancel}
      onConfirm={handleConfirm}
      busy={busy}
    >
      {/* Handoff (MergePatients): this is a limited link/inactivation, not a full
          consolidation — the old text promised a transfer that the backend does
          not perform. Say what actually happens. */}
      <p>Select the surviving (primary) patient record. This links the two records and inactivates the secondary one: documents and history stay on the secondary record and are not visible on the primary record automatically.</p>

      <div className="sn-merge-grid">
        {[primaryCandidate, secondaryCandidate].map(patient => {
          const isSelected = activeSurvivingId === patient.id
          return (
            <label
              key={patient.id}
              className={`sn-merge-card ${isSelected ? 'is-selected' : ''}`}
            >
              <input
                type="radio"
                name="survivingPatient"
                checked={isSelected}
                onChange={() => setSurvivingId(patient.id)}
              />
              <div>
                <strong>{fullName(patient)}</strong>
                <div>MRN: {patient.mrn || '—'}</div>
                <div>DOB: {formatDate(patient.dOB) || '—'}</div>
                <div>Phone: {patient.phoneNumber || '—'}</div>
                <div>Email: {patient.patientEmail || '—'}</div>
              </div>
            </label>
          )
        })}
      </div>

      <div className="sn-field" style={{ marginTop: 12 }}>
        <label className="sn-field__label">Audit Trail Reason</label>
        <input
          type="text"
          className="sn-input"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Reason for merge"
        />
      </div>
    </ConfirmDialog>
  )
}
