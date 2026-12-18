/**
 * PatientDuplicateCheck.jsx — duplicate check jo asli API par jata hai.
 * ============================================================================
 * ROUND 8: pehle duplicate check ka result sirf toast tha. Ab:
 *   POST /Patient/CheckDuplicates {legalFirstName, legalLastName, dateOfBirth}
 *
 *   · teen fields + "Check" button
 *   · result list (id, name, DOB, MRN) — clicking a row patient kholta hai
 *   · ek hi snackbar (0 duplicate → info, N duplicate → warning, error → status-wise)
 *
 * Merge button jaan boojh kar nahi hai: swagger mein merge endpoint maujood nahi.
 * ============================================================================
 */

import { useState } from 'react'

import { usePatientDuplicateCheck } from './patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'

const text = value => (value === null || value === undefined ? '' : String(value))

export default function PatientDuplicateCheck({ onOpenPatient }) {
  const [form, setForm] = useState({ legalFirstName: '', legalLastName: '', dateOfBirth: '' })
  const dupes = usePatientDuplicateCheck()

  const onCheck = async event => {
    event.preventDefault()
    if (!form.legalFirstName.trim() || !form.legalLastName.trim()) {
      notifyPatient('warning', 'First aur last name likhein.')
      return
    }
    dupes.check({
      legalFirstName: form.legalFirstName.trim(),
      legalLastName: form.legalLastName.trim(),
      dateOfBirth: form.dateOfBirth
    })
  }

  const rows = dupes.duplicates || []

  return (
    <div className="d-flex flex-column gap-2">
      <form onSubmit={onCheck} className="row g-2">
        <div className="col-md-3">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="First name"
            value={form.legalFirstName}
            onChange={event => setForm(current => ({ ...current, legalFirstName: event.target.value }))}
            aria-label="First name"
            maxLength={60}
          />
        </div>
        <div className="col-md-3">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Last name"
            value={form.legalLastName}
            onChange={event => setForm(current => ({ ...current, legalLastName: event.target.value }))}
            aria-label="Last name"
            maxLength={60}
          />
        </div>
        <div className="col-md-3">
          <input
            type="date"
            className="form-control form-control-sm"
            value={form.dateOfBirth}
            onChange={event => setForm(current => ({ ...current, dateOfBirth: event.target.value }))}
            aria-label="Date of birth"
          />
        </div>
        <div className="col-md-3">
          <button type="submit" className="btn btn-sm btn-primary w-100" disabled={dupes.isLoading}>
            {dupes.isLoading ? 'Checking…' : 'Check duplicates'}
          </button>
        </div>
      </form>

      {dupes.error ? (
        <div className="alert alert-warning small mb-0">
          Duplicate check fail: {describeApiOutcome(dupes.error).text}
        </div>
      ) : null}

      {dupes.duplicates.length === 0 && !dupes.isLoading && !dupes.error ? (
        <div className="small text-muted">No duplicate check has been run yet.</div>
      ) : rows.length === 0 ? null : (
        <div className="list-group">
          {rows.map((row, index) => (
            <button
              key={text(row?.id) || index}
              type="button"
              className="list-group-item list-group-item-action d-flex justify-content-between align-items-center small"
              onClick={() => onOpenPatient?.(row)}
            >
              <span>
                <strong>{[row?.legalFirstName || row?.patientFirstName, row?.legalLastName || row?.patientLastName].filter(Boolean).join(' ') || `Patient #${row?.id}`}</strong>
                {row?.mrn ? <span className="text-muted ms-2">MRN {row.mrn}</span> : null}
              </span>
              <span className="text-muted">
                ID {text(row?.id) || '—'} · {text(row?.dateOfBirth || row?.dOB).slice(0, 10) || 'DOB —'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
