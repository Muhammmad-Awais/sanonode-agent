import { useEffect, useState } from 'react'
import { schedulerApi } from '../schedulerApi'
import { hydrateReminders } from './tabData'

const LANGUAGES = ['en', 'es', 'ur', 'ar']
const DEFAULT_TEMPLATE =
  'Hi {{patientName}}, your appointment with {{providerName}} is on {{date}} at {{time}}. Reply C to Confirm, X to Cancel, or R to Reschedule.'

export default function RemindersTab({ onNotify, onError, canEdit = true, selectedProviderId = null }) {
  const [channels, setChannels] = useState({ email: false, sms: false, voice: false, push: false })
  const [twoWay, setTwoWay] = useState(false)
  const [language, setLanguage] = useState('en')
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE)
  const [busy, setBusy] = useState(false)
  const [openDays, setOpenDays] = useState(0)
  const [slotDuration, setSlotDuration] = useState(30)

  /* Provider-scoped summary: weekly template + capacity se (backend par reminder rules
     endpoint nahi hai, is liye form read-only sources se hydrate hota hai). */
  useEffect(() => {
    let alive = true
    if (!selectedProviderId) {
      setOpenDays(0)
      setSlotDuration(30)
      return () => { alive = false }
    }
    hydrateReminders(selectedProviderId, onError).then(seed => {
      if (!alive || !seed) return
      setOpenDays(seed.openDays)
      setSlotDuration(seed.slotDuration)
    })
    return () => { alive = false }
  }, [selectedProviderId])

  useEffect(() => {
    let alive = true
    schedulerApi.getReminderRules().then(raw => {
      if (!alive || !raw || typeof raw !== 'object') return
      const d = raw.data && typeof raw.data === 'object' ? raw.data : raw
      if (d.channels && typeof d.channels === 'object') {
        setChannels(prev => {
          const next = { ...prev }
          for (const key of Object.keys(prev)) {
            if (typeof d.channels[key] === 'boolean') next[key] = d.channels[key]
          }
          return next
        })
      }
      if (typeof d.twoWay === 'boolean') setTwoWay(d.twoWay)
      if (LANGUAGES.includes(d.language)) setLanguage(d.language)
      if (typeof d.template === 'string' && d.template.trim()) setTemplate(d.template.slice(0, 1000))
    }).catch(error => {
      /* Backend par endpoint nahi — status ke hisaab se ek English info snackbar. */
      if (alive) onError?.(error)
    })
    return () => {
      alive = false
    }
  }, [])

  const handleSave = async e => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await schedulerApi.saveReminderRules({ channels, twoWay, language, template })
      onNotify?.('Reminder & confirmation rules saved')
    } catch (error) {
      onError?.(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sched-tab-panel">
      <div className="sched-card">
        <div className="sched-card__head">
          <h5>Reminders & Two-Way Confirmations</h5>
        </div>
        <form onSubmit={handleSave} className="d-flex flex-column gap-3">
          <div className="d-flex flex-wrap gap-4">
            {Object.entries(channels).map(([key, val]) => (
              <label key={key} className="form-check form-switch d-flex align-items-center gap-2">
                <input
                  type="checkbox"
                  className="form-check-input"
                  checked={val}
                  onChange={e => setChannels({ ...channels, [key]: e.target.checked })}
                />
                <span className="text-uppercase small fw-semibold">{key}</span>
              </label>
            ))}
          </div>

          <label className="form-check form-switch d-flex align-items-center gap-2">
            <input
              type="checkbox"
              className="form-check-input"
              checked={twoWay}
              onChange={e => setTwoWay(e.target.checked)}
            />
            <span className="small">Enable Two-Way Confirm / Cancel / Reschedule</span>
          </label>

          <div className="d-flex flex-column gap-3">
            <div>
              <label className="form-label small fw-semibold mb-1">Template Language</label>
              <select
                className="form-select form-select-sm"
                style={{ maxWidth: 220 }}
                value={language}
                onChange={e => setLanguage(e.target.value)}
              >
                <option value="en">English (en)</option>
                <option value="es">Spanish (es)</option>
                <option value="ur">Urdu (ur)</option>
                <option value="ar">Arabic (ar)</option>
              </select>
            </div>

            <div>
              <label className="form-label small fw-semibold mb-1">Message Template</label>
              <p className='small text-muted mb-2'>
                Reminders follow the provider&apos;s schedule — {openDays} working day{openDays === 1 ? '' : 's'}, {slotDuration}-minute slots.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {['{{patientName}}', '{{providerName}}', '{{date}}', '{{time}}'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTemplate((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${tag}`)}
                    style={{
                      padding: '2px 8px',
                      fontSize: 11,
                      fontWeight: 600,
                      borderRadius: 6,
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#334155',
                      cursor: 'pointer'
                    }}
                  >
                    + {tag}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                className="form-control form-control-sm"
                style={{ fontSize: 13, lineHeight: 1.5 }}
                value={template}
                onChange={e => setTemplate(e.target.value)}
              />
            </div>

            {/* Live Patient Message Preview */}
            <div
              style={{
                borderRadius: 10,
                border: '1px solid #e2e8f0',
                background: '#f8fafc',
                padding: '12px 14px'
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748b', marginBottom: 6 }}>
                Live Preview (Patient View)
              </div>
              <div
                style={{
                  background: '#fff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px 12px 12px 4px',
                  padding: '10px 12px',
                  fontSize: 13,
                  lineHeight: 1.55,
                  color: '#0f172a',
                  whiteSpace: 'pre-wrap'
                }}
              >
                {(template || '')
                  .replace(/\{\{patientName\}\}/g, 'John Doe')
                  .replace(/\{\{providerName\}\}/g, 'Dr. Sarah Smith')
                  .replace(/\{\{date\}\}/g, 'Dec 15, 2026')
                  .replace(/\{\{time\}\}/g, '10:30 AM') || 'Type a message above to see the preview…'}
              </div>
            </div>
          </div>

          {canEdit && (
            <div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? 'Saving…' : 'Save Reminder Settings'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
