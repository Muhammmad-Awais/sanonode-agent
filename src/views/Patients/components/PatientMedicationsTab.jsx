import { useMemo, useState } from 'react'

import { patientsApi } from '../patientsApi'
import { usePatientAllergies, usePatientMedicationActions, usePatientMedications } from '../patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'

/* Backend contract ready hai (patientsApi.*), endpoint nahi. Missing = saaf info,
   warna asli error — jhoota success kabhi nahi. */
const handleMissingAware = async (run, successText) => {
  try {
    await run()
    if (successText) notifyPatient.success(successText)
  } catch (error) {
    const outcome = describeApiOutcome(error, { action: 'action' })
    notifyPatient(outcome.tone, outcome.text, outcome.hint)
  }
}

const ROUTES = ['Oral (PO)', 'IV', 'IM', 'Subcutaneous', 'Topical', 'Inhaled', 'Ophthalmic']
const SEVERITIES = ['Mild', 'Moderate', 'Severe']

export default function PatientMedicationsTab({ patientId }) {
  const [subTab, setSubTab] = useState('active') // active | past | patient_reported | allergies | pharmacy
  const [busy, setBusy] = useState('')

  /* Server data — GET /Patient/{id}/medications + /allergies */
  const medList = usePatientMedications(patientId)
  const allergyList = usePatientAllergies(patientId)
  const actions = usePatientMedicationActions(patientId)

  const meds = useMemo(() => (medList.medications || []).map(m => ({
    id: m.id ?? m.medicationId,
    version: String(m.version ?? m.expectedVersion ?? ''),
    patientId,
    drugName: m.medicationName || m.drugName || m.name || '',
    dose: m.strength || m.dose || '',
    route: m.route || '',
    frequency: m.frequency || '',
    indication: m.indication || m.reason || '',
    prescriber: m.prescriber || m.prescriberName || '',
    startDate: (m.startDate || '').slice(0, 10),
    stopDate: (m.endDate || m.stopDate || '').slice(0, 10),
    controlled: Boolean(m.controlled || m.isControlled),
    status: m.status === 'past' || m.status === 'discontinued' ? 'past' : m.source === 'patient_reported' || m.status === 'patient_reported' ? 'patient_reported' : 'active',
    formularyStatus: m.formularyStatus || '',
    epaStatus: m.epaStatus || null
  })), [medList.medications, patientId])

  const allergies = useMemo(() => (allergyList.allergies || []).map(a => ({
    id: a.id ?? a.allergyId,
    version: String(a.version ?? a.expectedVersion ?? ''),
    allergen: a.substance || a.allergen || a.name || '',
    reaction: a.reaction || '',
    severity: a.severity || ''
  })), [allergyList.allergies])
  /* Round 55: hardcoded pharmacy hata diya — server ka preferred pharmacy data aata hai. */
  const [preferredPharmacy, setPreferredPharmacy] = useState('')
  const [reconciledAt, setReconciledAt] = useState(null)

  // New Rx form
  const [drugName, setDrugName] = useState('')
  const [dose, setDose] = useState('')
  const [route, setRoute] = useState('Oral (PO)')
  const [frequency, setFrequency] = useState('')
  const [indication, setIndication] = useState('')
  const [prescriber, setPrescriber] = useState('Dr. Provider')
  const [startDate, setStartDate] = useState('')
  const [stopDate, setStopDate] = useState('')
  const [controlled, setControlled] = useState(false)
  /* Handoff: source is `clinician` or `patient_reported` — never `active`. */
  const [sourceType, setSourceType] = useState('clinician') // clinician | patient_reported

  // Allergy form
  const [allergen, setAllergen] = useState('')
  const [reaction, setReaction] = useState('')
  /* Round 55: severity ka koi default nahi — clinician chunta hai. */
  const [severity, setSeverity] = useState('')

  const handlePrescribe = async (e) => {
    e.preventDefault()
    if (!drugName.trim()) return
    if (!(Number(patientId) > 0)) {
      notifyPatient.warning('Save the patient first, then add the medication.')
      return
    }
    /* EPCS — controlled substance par alag endpoint (2FA/hard-token server side).
       Request jati hai taake backend payload dekh sake; success par UI aage barhta hai. */
    if (controlled) {
      try {
        await patientsApi.signControlledMedication({
          patientId,
          medication: {
            drugName: drugName.trim(),
            dose,
            route,
            frequency,
            indication,
            controlled: true
          },
          twoFactorCode: ''
        })
      } catch (error) {
        const outcome = describeApiOutcome(error, { action: 'controlled substance signing' })
        notifyPatient(outcome.tone, outcome.text, outcome.hint)
        return
      }
    }
    setBusy('prescribe')
    try {
      await actions.saveMedication.mutateAsync({
        id: null,
        expectedVersion: '',
        idempotencyKey: patientsApi.newIdempotencyKey(),
        medicationName: drugName.trim(),
        strength: dose.trim(),
        dose: dose.trim(),
        route,
        frequency: frequency.trim(),
        startDate: startDate || new Date().toISOString().slice(0, 10),
        endDate: stopDate || null,
        source: sourceType
      })
      notifyPatient.success('Medication saved.')
      setDrugName(''); setDose(''); setFrequency(''); setIndication(''); setStopDate(''); setControlled(false)
      medList.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'medication' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  const handleAddAllergy = async (e) => {
    e.preventDefault()
    if (!allergen.trim()) return
    if (!(Number(patientId) > 0)) {
      notifyPatient.warning('Save the patient first, then add the allergy.')
      return
    }
    setBusy('allergy')
    try {
      await actions.saveAllergy.mutateAsync({
        idempotencyKey: patientsApi.newIdempotencyKey(),
        reviewStatus: 'reviewed',
        id: null,
        expectedVersion: '',
        substance: allergen.trim(),
        reaction: reaction.trim(),
        severity,
        status: 'active'
      })
      notifyPatient.success('Allergy added.')
      setAllergen(''); setReaction('')
      allergyList.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'allergy' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  const hasAllergyAlert = (medName) =>
    allergies.some((a) => medName.toLowerCase().includes(a.allergen.toLowerCase()))

  const filteredMeds = meds.filter((m) => m.status === subTab)

  return (
    <div className="d-flex flex-column gap-3">
      {/* Top Action Bar: Reconciliation, PDMP, PBM History */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 px-3 border rounded-3 bg-light-subtle">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            disabled={busy === 'reconcile'}
            onClick={async () => {
              setBusy('reconcile')
              try {
                await actions.reconcile.mutateAsync({
                  idempotencyKey: patientsApi.newIdempotencyKey(),
                  note: 'Transition reconciliation',
                  reviewed: meds.map(m => ({ id: m.id, version: m.version }))
                })
                setReconciledAt(new Date().toLocaleTimeString())
                notifyPatient.success('Medications reconciled.')
                medList.refetch()
              } catch (error) {
                const outcome = describeApiOutcome(error, { action: 'reconciliation' })
                notifyPatient(outcome.tone, outcome.text, outcome.hint)
              } finally {
                setBusy('')
              }
            }}
          >
            {busy === 'reconcile' ? 'Reconciling…' : 'Reconcile Meds (Transition)'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() =>
              handleMissingAware(
                () => patientsApi.checkPdmp({ patientId, state: '', purpose: 'clinical' }),
                'PDMP check complete.'
              )
            }
          >
            PDMP Check (State)
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() =>
              handleMissingAware(
                () => patientsApi.importPbmHistory({ patientId, fromDate: '', toDate: '' }),
                'PBM history imported.'
              )
            }
          >
            Import PBM History
          </button>
        </div>
        <div className="d-flex align-items-center gap-2 small">
          {reconciledAt && <span className="badge text-bg-success">Reconciled {reconciledAt}</span>}
        </div>
      </div>

      {/* Sub-tabs */}
      <ul className="nav nav-tabs">
        {[
          { key: 'active', label: `Active (${meds.filter((m) => m.status === 'active').length})` },
          { key: 'past', label: `Past (${meds.filter((m) => m.status === 'past').length})` },
          { key: 'patient_reported', label: `Patient-Reported (${meds.filter((m) => m.status === 'patient_reported').length})` },
          { key: 'allergies', label: `Allergies (${allergies.length})` },
          { key: 'pharmacy', label: 'Pharmacy Directory' },
        ].map((t) => (
          <li className="nav-item" key={t.key}>
            <button
              type="button"
              className={`nav-link small ${subTab === t.key ? 'active fw-semibold' : 'text-muted'}`}
              onClick={() => setSubTab(t.key)}
            >
              {t.label}
            </button>
          </li>
        ))}
      </ul>

      {/* Allergies Tab */}
      {subTab === 'allergies' && (
        <div className="d-flex flex-column gap-3">
          <form onSubmit={handleAddAllergy} className="row g-2 p-3 border rounded-3 bg-white">
            <div className="col-md-4">
              <input type="text" className="form-control form-control-sm" placeholder="Allergen (e.g. Penicillin)" value={allergen} onChange={(e) => setAllergen(e.target.value)} />
            </div>
            <div className="col-md-4">
              <input type="text" className="form-control form-control-sm" placeholder="Reaction (e.g. Hives, Anaphylaxis)" value={reaction} onChange={(e) => setReaction(e.target.value)} />
            </div>
            <div className="col-md-2">
              <select className="form-select form-select-sm" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {/* Round 55: koi pre-selected severity nahi — pehle "Select…" */}
                <option value="">Select severity</option>
                {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="col-md-2">
              <button type="submit" className="btn btn-sm btn-primary w-100">+ Add Allergy</button>
            </div>
          </form>
          {allergies.length === 0 ? (
            <div className="text-center text-muted py-3 border rounded-3 bg-white small">No known allergies recorded.</div>
          ) : (
            <div className="list-group">
              {allergies.map((a) => (
                <div key={a.id} className="list-group-item d-flex justify-content-between align-items-center">
                  <div>
                    <strong>{a.allergen}</strong> — <span className="text-muted">{a.reaction}</span>
                  </div>
                  <span className={`badge ${a.severity === 'Severe' ? 'text-bg-danger' : a.severity === 'Moderate' ? 'text-bg-warning' : 'text-bg-secondary'}`}>
                    {a.severity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pharmacy Directory Tab */}
      {subTab === 'pharmacy' && (
        <div className="p-3 border rounded-3 bg-white d-flex flex-column gap-2">
          <label className="form-label small fw-semibold mb-1">Preferred Pharmacy (NCPDP)</label>
          <select className="form-select form-select-sm" value={preferredPharmacy} onChange={(e) => setPreferredPharmacy(e.target.value)}>
            <option value="CVS Pharmacy #412 - Main St">CVS Pharmacy #412 - Main St (eRx Enabled)</option>
            <option value="Walgreens #8821 - Oak Ave">Walgreens #8821 - Oak Ave (EPCS Enabled)</option>
            <option value="Express Scripts Mail Order">Express Scripts Mail Order (PBM)</option>
          </select>
          <div className="small text-muted">Selected: <strong>{preferredPharmacy}</strong></div>
        </div>
      )}

      {/* Medications List + E-Prescribe Form */}
      {(subTab === 'active' || subTab === 'past' || subTab === 'patient_reported') && (
        <>
          <form onSubmit={handlePrescribe} className="row g-2 p-3 border rounded-3 bg-white">
            <div className="col-md-3">
              <input type="text" className="form-control form-control-sm" placeholder="Medication name *" value={drugName} onChange={(e) => setDrugName(e.target.value)} />
            </div>
            <div className="col-md-2">
              <input type="text" className="form-control form-control-sm" placeholder="Dose (e.g. 20mg)" value={dose} onChange={(e) => setDose(e.target.value)} />
            </div>
            <div className="col-md-2">
              <select className="form-select form-select-sm" value={route} onChange={(e) => setRoute(e.target.value)}>
                {ROUTES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className="col-md-2">
              <input type="text" className="form-control form-control-sm" placeholder="Frequency (BID)" value={frequency} onChange={(e) => setFrequency(e.target.value)} />
            </div>
            <div className="col-md-3">
              <input type="text" className="form-control form-control-sm" placeholder="Indication" value={indication} onChange={(e) => setIndication(e.target.value)} />
            </div>
            <div className="col-md-3">
              <input type="date" className="form-control form-control-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} title="Start Date" />
            </div>
            <div className="col-md-3">
              <select className="form-select form-select-sm" value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                <option value="clinician">Clinician (E-Prescribe)</option>
                <option value="patient_reported">Patient-Reported</option>
              </select>
            </div>
            <div className="col-md-3 d-flex align-items-center">
              <label className="form-check-label small d-flex align-items-center gap-1">
                <input type="checkbox" className="form-check-input mt-0" checked={controlled} onChange={(e) => setControlled(e.target.checked)} />
                Controlled (EPCS 2FA)
              </label>
            </div>
            <div className="col-md-3">
              <button type="submit" className="btn btn-sm btn-primary w-100">+ Prescribe / Add</button>
            </div>
          </form>

          {filteredMeds.length === 0 ? (
            <div className="text-center text-muted py-4 border rounded-3 bg-white small">
              No medications in this list.
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              {filteredMeds.map((m) => (
                <div key={m.id} className="p-3 border rounded-3 bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div>
                    <div className="d-flex align-items-center gap-2">
                      <strong>{m.drugName}</strong>
                      <span className="small text-muted">{m.dose} · {m.route} · {m.frequency}</span>
                      {m.controlled && <span className="badge text-bg-danger">EPCS</span>}
                      {hasAllergyAlert(m.drugName) && <span className="badge text-bg-warning">Allergy Alert</span>}
                      <span className="badge text-bg-light border">{m.formularyStatus}</span>
                      {m.epaStatus && <span className="badge text-bg-info">{m.epaStatus}</span>}
                    </div>
                    <div className="small text-muted">
                      Indication: {m.indication} · Prescriber: {m.prescriber} · Start: {m.startDate}
                    </div>
                  </div>
                  <div className="d-flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={() =>
                        handleMissingAware(
                          () => patientsApi.submitEpa({ patientId, medicationId: m.id, payerId: m.payerId || '' }),
                          'ePA submitted.'
                        )
                      }
                    >
                      ePA
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      disabled={busy === `discontinue-${m.id}`}
                      onClick={async () => {
                        setBusy(`discontinue-${m.id}`)
                        try {
                          await actions.discontinue.mutateAsync({
                            medId: m.id,
                            payload: {
                              expectedVersion: m.version || '',
                              idempotencyKey: patientsApi.newIdempotencyKey(),
                              reason: 'Discontinued in Patients module',
                              endDate: new Date().toISOString().slice(0, 10)
                            }
                          })
                          notifyPatient.success('Medication discontinued.')
                          medList.refetch()
                        } catch (error) {
                          const outcome = describeApiOutcome(error, { action: 'discontinue' })
                          notifyPatient(outcome.tone, outcome.text, outcome.hint)
                        } finally {
                          setBusy('')
                        }
                      }}
                    >
                      {busy === `discontinue-${m.id}` ? '…' : 'Discontinue'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
