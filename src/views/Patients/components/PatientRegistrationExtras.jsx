import { useState } from 'react'
import { PATIENT_FLAGS, PATIENT_STATUS_OPTIONS, PRONOUN_OPTIONS } from '../constants'
import { patientsApi } from '../patientsApi'

export default function PatientRegistrationExtras({ values, onChange, patientId }) {
  const [dupResults, setDupResults] = useState([])
  const [checkingDup, setCheckingDup] = useState(false)
  const [generatingMrn, setGeneratingMrn] = useState(false)

  const flags = Array.isArray(values.flags) ? values.flags : []

  const toggleFlag = flagKey => {
    const next = flags.includes(flagKey)
      ? flags.filter(f => f !== flagKey)
      : [...flags, flagKey]
    onChange('flags', next)
  }

  const handleGenerateMrn = async () => {
    setGeneratingMrn(true)
    try {
      const res = await patientsApi.generateMrn()
      if (res?.mrn) onChange('mrn', res.mrn)
    } catch {
      const fallback = `MRN-${new Date().getFullYear()}-${String(Math.floor(100000 + Math.random() * 900000))}`
      onChange('mrn', fallback)
    } finally {
      setGeneratingMrn(false)
    }
  }

  const handleCheckDuplicates = async () => {
    setCheckingDup(true)
    try {
      const res = await patientsApi.checkDuplicatePatients({
        firstName: values.patientFirstName,
        lastName: values.patientLastName,
        dateOfBirth: values.dOB,
        phoneNumber: values.phoneNumber
      })
      setDupResults(res?.duplicates || [])
    } catch {
      setDupResults([])
    } finally {
      setCheckingDup(false)
    }
  }

  const handleFileUpload = async (field, type, file) => {
    if (!file) return
    const previewUrl = URL.createObjectURL(file)
    onChange(field, previewUrl)
    if (patientId) {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('type', type)
      try {
        const res = await patientsApi.uploadPatientPhoto(patientId, fd)
        if (res?.url) onChange(field, res.url)
      } catch {
        // keep local preview if upload endpoint not yet wired
      }
    }
  }

  return (
    <div className="sn-reg-extras">
      <div className="sn-reg-extras__row">
        <div className="sn-field">
          <label className="sn-field__label">MRN</label>
          <div className="sn-input-group">
            <input
              type="text"
              className="sn-input"
              value={values.mrn || ''}
              onChange={e => onChange('mrn', e.target.value)}
              placeholder="Auto-generated MRN"
            />
            <button
              type="button"
              className="sn-btn sn-btn--sm"
              onClick={handleGenerateMrn}
              disabled={generatingMrn}
            >
              {generatingMrn ? 'Generating...' : 'Auto-generate'}
            </button>
          </div>
        </div>

        <div className="sn-field">
          <label className="sn-field__label">Patient Status</label>
          <select
            className="sn-input"
            value={values.patientStatus || (values.inActive ? 'inactive' : 'active')}
            onChange={e => {
              onChange('patientStatus', e.target.value)
              onChange('inActive', e.target.value !== 'active')
            }}
          >
            {PATIENT_STATUS_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="sn-field">
          <label className="sn-field__label">Pronouns</label>
          <select
            className="sn-input"
            value={values.pronouns || ''}
            onChange={e => onChange('pronouns', e.target.value)}
          >
            {PRONOUN_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="sn-reg-extras__row">
        <div className="sn-field">
          <label className="sn-field__label">Preferred Pharmacy</label>
          <input
            type="text"
            className="sn-input"
            value={values.preferredPharmacy || ''}
            onChange={e => onChange('preferredPharmacy', e.target.value)}
            placeholder="Pharmacy name & address"
          />
        </div>

        <div className="sn-field sn-field--checkbox">
          <label>
            <input
              type="checkbox"
              checked={Boolean(values.interpreterNeeded)}
              onChange={e => onChange('interpreterNeeded', e.target.checked)}
            />
            <span>Interpreter Needed</span>
          </label>
        </div>
      </div>

      <div className="sn-field">
        <label className="sn-field__label">Patient Flags</label>
        <div className="sn-flag-list">
          {PATIENT_FLAGS.map(flag => (
            <label key={flag.key} className="sn-flag-chip">
              <input
                type="checkbox"
                checked={flags.includes(flag.key)}
                onChange={() => toggleFlag(flag.key)}
              />
              <span>{flag.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="sn-reg-extras__row">
        <div className="sn-field">
          <label className="sn-field__label">Guardian Name (if Minor)</label>
          <input
            type="text"
            className="sn-input"
            value={values.guardianName || ''}
            onChange={e => onChange('guardianName', e.target.value)}
            placeholder="Parent / Legal Guardian"
          />
        </div>
        <div className="sn-field">
          <label className="sn-field__label">Guardian Relationship</label>
          <input
            type="text"
            className="sn-input"
            value={values.guardianRelationship || ''}
            onChange={e => onChange('guardianRelationship', e.target.value)}
            placeholder="Mother, Father, Legal Guardian"
          />
        </div>
        <div className="sn-field">
          <label className="sn-field__label">Guardian Patient ID</label>
          <input
            type="text"
            className="sn-input"
            value={values.guardianPatientId || ''}
            onChange={e => onChange('guardianPatientId', e.target.value)}
            placeholder="Optional linked ID"
          />
        </div>
      </div>

      <div className="sn-reg-extras__row">
        <div className="sn-field">
          <label className="sn-field__label">Patient Photo</label>
          <input
            type="file"
            accept="image/*"
            onChange={e => handleFileUpload('photoUrl', 'profile_photo', e.target.files?.[0])}
          />
        </div>
        <div className="sn-field">
          <label className="sn-field__label">Photo ID (Front / Back)</label>
          <input
            type="file"
            accept="image/*"
            onChange={e => handleFileUpload('idDocumentUrl', 'id_front', e.target.files?.[0])}
          />
        </div>
      </div>

      <div className="sn-reg-extras__dup">
        <button
          type="button"
          className="sn-btn sn-btn--sm"
          onClick={handleCheckDuplicates}
          disabled={checkingDup || !values.patientFirstName || !values.patientLastName}
        >
          {checkingDup ? 'Checking duplicates...' : 'Check for Duplicate Patients'}
        </button>
        {dupResults.length > 0 && (
          <div className="sn-alert sn-alert--warn" style={{ marginTop: 8 }}>
            Found {dupResults.length} potential duplicate(s):{' '}
            {dupResults.map(d => `${d.firstName} ${d.lastName} (MRN: ${d.mrn || d.id})`).join(', ')}
          </div>
        )}
      </div>
    </div>
  )
}
