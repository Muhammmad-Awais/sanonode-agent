/**
 * PatientAuditTab.jsx — patient ke record ki audit trail, apne tab mein.
 * Path: src/views/Patients/components/PatientAuditTab.jsx
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 *   Pehle audit trail notes tab ke neeche ek block tha. Ab patient ka Notes tab
 *   sirf notes ki list + read-only preview hai, is liye audit (kisne kab kya
 *   badla — before/after) apna alag tab hai.
 *
 *   Data wohi server ka hai: GET /Patient/{id}/audit-history
 *   (patientsHooks → usePatientAuditHistory). Kabhi kuch add/guess nahi hota:
 *   jo entries server bhejta hai wohi dikhti hain, aur `auditEntries.js` sirf
 *   unhe before/after rows mein todta hai (SSN ki value print nahi karta).
 *
 * READ-ONLY
 *
 *   Yahan koi action nahi — sirf dekhna. "Detail" dabaane par us entry ke har
 *   field ka before → after khulta hai.
 */
import { Fragment, useMemo, useState } from 'react'

import { usePatientAuditHistory } from '../patientsHooks'
import { auditEntries } from '../auditEntries'
import { describeApiOutcome } from './patientToasts'

export default function PatientAuditTab({ patientId }) {
  const audit = usePatientAuditHistory(patientId, true)
  const [openId, setOpenId] = useState(null)
  const data = useMemo(() => auditEntries(audit.history || []), [audit.history])

  const errorText = audit.error ? describeApiOutcome(audit.error, { action: 'audit history' }).text : ''

  return (
    <div className="d-flex flex-column gap-3">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="small text-muted">Who viewed or changed this patient's record — before and after, exactly as the server reports it.</div>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => audit.refetch()}
          disabled={audit.isLoading}
        >
          {audit.isLoading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="border rounded-3 bg-white">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 px-3 border-bottom">
          <span className="fw-semibold small">Audit trail</span>
          <span className="small text-muted">
            {audit.isLoading
              ? 'Loading…'
              : errorText
                ? 'Audit history could not be loaded'
                : `${data.total} event${data.total === 1 ? '' : 's'} · ${data.fieldChanges} field change${data.fieldChanges === 1 ? '' : 's'}`}
          </span>
        </div>

        {audit.isLoading && (
          <div className="p-3 small text-muted d-flex align-items-center gap-2" role="status" aria-live="polite">
            <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            Loading audit history…
          </div>
        )}

        {!audit.isLoading && errorText && (
          <div className="p-3 small" role="alert">
            <span className="text-danger">{errorText}</span>
            <button type="button" className="btn btn-sm btn-link text-decoration-none" onClick={() => audit.refetch()}>
              Retry
            </button>
          </div>
        )}

        {!audit.isLoading && !errorText && data.entries.length > 0 && (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th>WHEN</th>
                  <th>ACTION</th>
                  <th>BY</th>
                  <th>SUMMARY</th>
                  <th aria-label="Detail" />
                </tr>
              </thead>
              <tbody>
                {data.entries.map(entry => (
                  <Fragment key={`${entry.id}-${entry.index}`}>
                    <tr>
                      <td className="text-nowrap">{entry.when}</td>
                      <td>{entry.operationLabel}</td>
                      <td>{entry.actor}</td>
                      <td>{entry.summary}</td>
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-decoration-none p-0"
                          onClick={() => setOpenId(openId === entry.index ? null : entry.index)}
                          aria-expanded={openId === entry.index}
                        >
                          {openId === entry.index ? 'Hide' : 'Detail'}
                        </button>
                      </td>
                    </tr>
                    {openId === entry.index && (
                      <tr>
                        <td colSpan={5} className="bg-light-subtle">
                          {entry.rows.length ? (
                            <div className="table-responsive">
                              <table className="table table-sm mb-0 small">
                                <thead>
                                  <tr><th>FIELD</th><th>BEFORE</th><th>AFTER</th></tr>
                                </thead>
                                <tbody>
                                  {entry.rows.map(row => (
                                    <tr key={row.field}>
                                      <td className="text-nowrap">{row.field}</td>
                                      <td style={{ wordBreak: 'break-word' }}>{row.from}</td>
                                      <td style={{ wordBreak: 'break-word' }}>{row.to}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <span className="small text-muted">No field-level detail in this entry.</span>
                          )}
                          {entry.correlationId && (
                            <div className="small text-muted mt-1">Correlation: {entry.correlationId}</div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!audit.isLoading && !errorText && data.entries.length === 0 && (
          <div className="p-3 small text-muted">No audit entries returned by the server for this patient.</div>
        )}
      </div>
    </div>
  )
}
