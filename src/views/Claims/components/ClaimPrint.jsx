import { createPortal } from 'react-dom'

import { PLACE_OF_SERVICE_OPTIONS } from '../constants'
import { formatDate, formatMoney } from '../claimsHelpers'

const dash = v => (v === '' || v === null || v === undefined ? '—' : v)

function Row({ label, value }) {
  return (
    <div className="clm-print__field">
      <b>{label}:</b> {dash(value)}
    </div>
  )
}

/**
 * Printable claim — rendered into <body> only while printing. The print CSS in
 * claims.css hides everything else (`body > :not(#clm-print-root)`).
 */
export default function ClaimPrint({ snapshot, providers = [], facilities = [] }) {
  if (!snapshot || typeof document === 'undefined') return null

  const values = snapshot
  const card = values.patient || {}
  const providerName = id => (id ? providers.find(p => String(p.id) === String(id))?.name || '—' : '—')
  const facilityName = id => (id ? facilities.find(f => String(f.value) === String(id))?.label || '—' : '—')
  const posLabel = code => (code ? PLACE_OF_SERVICE_OPTIONS.find(p => p.value === code)?.label || code : '—')
  const yesNo = v => (v ? 'Yes' : 'No')
  const live = (values.procedure || []).filter(p => !p.inActive)

  return createPortal(
    <div id="clm-print-root" className="clm-print">
      <h1 className="clm-print__title">CLAIM FORM</h1>
      <div className="clm-print__sub">Claim #: {values.id || 'New'}</div>

      <h2 className="clm-print__section">Patient Information</h2>
      <div className="clm-print__grid">
        <Row label="Name" value={card.name} />
        <Row label="Date of Birth" value={card.dob ? formatDate(card.dob) : '—'} />
        <Row label="Insurance" value={card.insurance} />
        <Row label="Policy No" value={card.policyNo} />
        <Row label="Claim ID" value={values.id || '—'} />
        <Row label="Appointment Date" value={values.appointmentdate ? formatDate(values.appointmentdate) : '—'} />
      </div>

      <h2 className="clm-print__section">Visit &amp; Provider</h2>
      <div className="clm-print__grid">
        <Row label="Billing Provider" value={providerName(values.providerId)} />
        <Row label="Referring Provider" value={providerName(values.referringproviderId)} />
        <Row label="Rendering Provider" value={providerName(values.renderingproviderId)} />
        <Row label="Supervising Provider" value={providerName(values.supervisingprovider)} />
        <Row label="Date of Service" value={values.dateofservice ? formatDate(values.dateofservice) : '—'} />
        <Row label="End of Service" value={values.endofservice ? formatDate(values.endofservice) : '—'} />
        <Row label="Start Time" value={values.startTime} />
        <Row label="End Time" value={values.endTime} />
        <Row label="Use Date Range" value={yesNo(values.useDateRange)} />
        <Row label="Place of Service" value={posLabel(values.placeofservice)} />
        <Row label="Location" value={facilityName(values.locationId)} />
        <Row label="Do Not Send Claim" value={yesNo(values.donotsend)} />
      </div>

      <h2 className="clm-print__section">Diagnosis Codes</h2>
      <div className="clm-print__grid">
        {Array.from({ length: 12 }, (_, i) => values[`diagnosiscode${i + 1}`]).map((code, i) => (code || i < 4 ? <Row key={i} label={'ABCDEFGHIJKL'[i]} value={code} /> : null))}
      </div>

      <h2 className="clm-print__section">Procedures</h2>
      {live.length === 0 ? (
        <p className="clm-print__muted">No procedures recorded.</p>
      ) : (
        <table className="clm-print__table">
          <thead>
            <tr>
              {['DOS', 'Code', 'Modifiers', 'Pointer', 'Units', 'Charges'].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live.map((proc, index) => {
              const dos = proc.dos1 && proc.dos2 && proc.dos1 !== proc.dos2 ? `${formatDate(proc.dos1)} – ${formatDate(proc.dos2)}` : formatDate(proc.dos1 || proc.dos2)
              const mods = [proc.modifier1, proc.modifier2, proc.modifier3, proc.modifier4].filter(Boolean).join(', ') || '—'
              const pointers = [proc.point1, proc.point2, proc.point3, proc.point4].filter(Boolean).join(', ') || '—'
              return (
                <tr key={index}>
                  <td>{dos}</td>
                  <td>{dash(proc.code)}</td>
                  <td>{mods}</td>
                  <td>{pointers}</td>
                  <td className="clm-print__num">{proc.units || 0}</td>
                  <td className="clm-print__num">{formatMoney(proc.charges || 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <h2 className="clm-print__section">Payment Summary</h2>
      <div className="clm-print__grid">
        <Row label="Copay Due" value={formatMoney(values.copay_due || 0)} />
        <Row label="Total Charges" value={formatMoney(values.totalCharges || 0)} />
        <Row label="Currency" value={values.currency} />
      </div>

      <h2 className="clm-print__section">Additional Claim Information</h2>
      <div className="clm-print__grid">
        <Row label="Form Without Claims" value={values.formWithoutClaims} />
        <Row label="Claim Disposition" value={values.claimDisposition} />
        <Row label="Claim Outcome" value={values.claimOutcome} />
        <Row label="Claim Status" value={values.claimStatus} />
        <Row label="Status" value={values.inactive ? 'Inactive' : 'Active'} />
      </div>
    </div>,
    document.body
  )
}
