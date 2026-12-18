import React, { useMemo, useState } from 'react'
import { fullName, toInt } from '../patientsHelpers'
import { usePatientSummary } from '../patientsHooks'

/**
 * PatientSummaryTab — Summary tab ka andar: POST /Patient/GetPatientSummary.
 * Path: src/views/Patients/components/PatientSummaryTab.jsx
 * ============================================================================
 * Response shape (jo server deta hai):
 *   { patient: { id, practiceSeqNo, firstName, lastName, preferredName, dob,
 *                gender, phoneNumber, registrationStatus, inactive },
 *     counts: { clinicalNotes, documents },
 *     insurance: { items: [{ id, insuranceId, type, planName, payer, startDate,
 *                            endDate, copay, deductible }], hasMore },
 *     medications: { items: [], hasMore },
 *     allergies: { reviewStatus, items: [], hasMore },
 *     problems: { items: [], hasMore },
 *     nextAppointment: null | { ... } }
 *
 * Rules (aap ki standing hidayat — kuch invent nahi hota):
 *   - jahan value na ho wahan "—" (null / khaali string / missing).
 *   - khaali list ka matlab "record nahi hai" — us ka saaf label, koi dummy row nahi.
 *   - jo field response mein hai wohi dikhta hai; jo keys upar likhi shape se extra
 *     aayein woh "Additional fields" card mein automatically aa jati hain (data
 *     chhupti nahi), aur jo shape se ghayab hon woh card hi nahi banta.
 *   - call sirf tab jab patient save ho chuka ho (patientId > 0).
 */

/* ── formatting helpers (koi value invent nahi) ───────────────────────────── */

const isEmpty = value =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '')

const dash = '—'

const text = value => (isEmpty(value) ? dash : String(value))

/* "2018-01-30T00:00:00" → "2018-01-30" (date ka hissa, koi timezone shift nahi) */
const dateOnly = value => {
  if (isEmpty(value)) return ''
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : String(value)
}

const formatDate = value => dateOnly(value) || dash

/* DOB se umar/data — sirf tab jab dob parse ho (warna kuch nahi) */
const ageLabel = dobValue => {
  const iso = dateOnly(dobValue)
  if (!iso) return ''
  const dob = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(dob.getTime())) return ''
  const now = new Date()
  let years = now.getFullYear() - dob.getFullYear()
  let months = now.getMonth() - dob.getMonth()
  if (now.getDate() < dob.getDate()) months -= 1
  if (months < 0) {
    years -= 1
    months += 12
  }
  if (years < 0) return ''
  if (years === 0 && months === 0) return ''
  return `${years} years ${months} months`
}

/* camelCase / snake_case → "Camel Case" */
const humanLabel = key =>
  String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, c => c.toUpperCase())

/* boolean → "Yes"/"No" (as-is display, koi logic nahi) */
const displayValue = value => {
  if (isEmpty(value)) return dash
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.length ? String(value.length) : dash
  if (typeof value === 'object') return dash
  return String(value)
}

/* Item row ki pehli (title) field — jo mile wohi, warna pehli key */
const TITLE_KEYS = ['name', 'title', 'planName', 'drugName', 'medicationName', 'description', 'label', 'reason']

const splitItem = item => {
  if (!item || typeof item !== 'object') return { title: displayValue(item), meta: [] }
  const keys = Object.keys(item)
  const titleKey = TITLE_KEYS.find(key => keys.includes(key) && !isEmpty(item[key])) || keys[0]
  const meta = keys
    .filter(key => key !== titleKey)
    /* id sirf tab dikhta hai jab woh title na ho — warna row ka id (36) shor hai */
    .filter(key => !(key === 'id' && keys.length > 1))
    .map(key => ({ key, label: humanLabel(key), value: item[key] }))
    .filter(entry => !isEmpty(entry.value))
  return { title: displayValue(item[titleKey]), meta }
}

/* ── chhote UI pieces ─────────────────────────────────────────────────────── */

const CARD = {
  border: '1px solid #e9e5dc',
  borderRadius: 12,
  background: '#fff'
}

const CARD_HEAD = {
  padding: '9px 12px',
  background: '#fcfbf8',
  borderBottom: '1px solid #eef0f3'
}

const CHIP = {
  background: '#f9fafb',
  border: '1px solid #eef0f3',
  borderRadius: 999,
  padding: '0 8px',
  fontSize: 11.5,
  lineHeight: '19px',
  color: '#4b5563',
  whiteSpace: 'nowrap'
}

const STATUS_STYLE = {
  active: { background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' },
  inactive: { background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }
}

function SectionCard({ title, badge, action, children, padded = true }) {
  return (
    <div style={CARD}>
      <div className="d-flex align-items-center justify-content-between gap-2" style={CARD_HEAD}>
        <h6 className="mb-0 fw-semibold d-flex align-items-center gap-2" style={{ fontSize: 13 }}>
          {title}
          {badge !== undefined && badge !== null ? (
            <span className="badge text-bg-light" style={{ fontSize: 11 }}>{badge}</span>
          ) : null}
        </h6>
        {action || null}
      </div>
      <div style={{ padding: padded ? '10px 12px' : 0 }}>{children}</div>
    </div>
  )
}

function EmptyState({ children }) {
  return <div className="small" style={{ color: '#6b7280' }}>{children}</div>
}

function KeyValueGrid({ rows, labelWidth = '42%' }) {
  const visible = rows.filter(row => row && row.show !== false)
  if (!visible.length) return <EmptyState>{dash}</EmptyState>
  return (
    <div className="d-flex flex-column" style={{ gap: 6 }}>
      {visible.map(row => (
        <div key={row.label} className="d-flex" style={{ gap: 8 }}>
          <div style={{ flex: `0 0 ${labelWidth}`, fontSize: 12.5, color: '#6b7280' }}>{row.label}</div>
          <div style={{ flex: '1 1 auto', minWidth: 0, fontSize: 12.5, color: '#111827', wordBreak: 'break-word' }}>
            {row.node || displayValue(row.value)}
          </div>
        </div>
      ))}
    </div>
  )
}

function ItemList({ items, emptyLabel }) {
  const rows = Array.isArray(items) ? items : []
  if (!rows.length) return <EmptyState>{emptyLabel}</EmptyState>
  return (
    <div className="d-flex flex-column" style={{ gap: 8 }}>
      {rows.map((item, index) => {
        const { title, meta } = splitItem(item)
        return (
          <div
            key={item?.id ?? index}
            className="d-flex flex-wrap align-items-center gap-2"
            style={{ border: '1px solid #eef0f3', borderRadius: 8, padding: '6px 9px', background: '#fff' }}
          >
            <span className="fw-semibold" style={{ fontSize: 12.5, color: '#111827' }}>{title}</span>
            {meta.map(entry => (
              <span
                key={entry.key}
                style={CHIP}
                title={`${entry.label}: ${displayValue(entry.value)}`}
              >
                <span style={{ color: '#9ca3af' }}>{entry.label}:</span> {displayValue(entry.value)}
              </span>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/* hasMore: sirf tab dikhta hai jab server ne khud bola ho */
function MoreNote({ hasMore, what }) {
  if (hasMore !== true) return null
  return <div className="small mt-2" style={{ color: '#6b7280' }}>More {what} exist — list API se poora record kholein.</div>
}

/* ── main component ───────────────────────────────────────────────────────── */

export default function PatientSummaryTab({ patientId, patient }) {
  const [showRaw, setShowRaw] = useState(false)
  const { summary, isLoading, error, refetch } = usePatientSummary(patientId, true)

  const known = useMemo(
    () => new Set(['patient', 'counts', 'insurance', 'medications', 'allergies', 'problems', 'nextAppointment']),
    []
  )

  /* Shape se extra keys — chhupai nahi jati, neeche apne card mein aati hain. */
  const extras = useMemo(() => {
    if (!summary || typeof summary !== 'object') return []
    return Object.entries(summary).filter(([key]) => !known.has(key))
  }, [summary, known])

  const hasId = Number(patientId) > 0

  if (!hasId) {
    return (
      <div
        className="border rounded-3 text-center"
        style={{ padding: '28px 18px', background: '#fcfbf8', borderStyle: 'dashed' }}
      >
        <div className="fw-semibold mb-1">Summary save ke baad</div>
        <div className="small text-muted">
          Yeh patient abhi save nahi hua. Save karte hi <code>/Patient/GetPatientSummary</code> se
          summary yahan aa jayegi.
        </div>
      </div>
    )
  }

  const data = summary && typeof summary === 'object' ? summary : null
  const p = data?.patient && typeof data.patient === 'object' ? data.patient : null
  const counts = data?.counts && typeof data.counts === 'object' ? data.counts : null
  const insurance = data?.insurance && typeof data.insurance === 'object' ? data.insurance : null
  const medications = data?.medications && typeof data.medications === 'object' ? data.medications : null
  const allergies = data?.allergies && typeof data.allergies === 'object' ? data.allergies : null
  const problems = data?.problems && typeof data.problems === 'object' ? data.problems : null
  const next = data?.nextAppointment ?? null

  const name =
    fullName({ patientFirstName: p?.firstName, patientLastName: p?.lastName }) ||
    fullName(patient || {}) ||
    (toInt(p?.id) ? `Patient #${toInt(p?.id)}` : '')
  const preferred = !isEmpty(p?.preferredName) ? String(p.preferredName) : ''
  const statusText = !isEmpty(p?.registrationStatus) ? String(p.registrationStatus) : ''
  const statusKey = statusText.toLowerCase()
  const statusChip = STATUS_STYLE[statusKey] || { background: '#f9fafb', color: '#374151', border: '1px solid #eef0f3' }

  return (
    <div className="d-flex flex-column" style={{ gap: 12 }}>
      {/* ── header ─────────────────────────────────────────────────────── */}
      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2" style={{ ...CARD, padding: '10px 12px' }}>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <h6 className="mb-0 fw-semibold" style={{ fontSize: 13.5 }}>
            Patient Summary{name ? ` — ${name}` : ''}
          </h6>
          {preferred ? (
            <span style={CHIP}><span style={{ color: '#9ca3af' }}>Preferred:</span> {preferred}</span>
          ) : null}
          {statusText ? <span style={{ ...CHIP, ...statusChip }}>{humanLabel(statusText)}</span> : null}
          {p?.inactive === true ? <span style={{ ...CHIP, ...STATUS_STYLE.inactive }}>Inactive</span> : null}
          {isLoading ? <span className="small text-muted">Loading…</span> : null}
        </div>
        <div className="d-flex align-items-center gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => setShowRaw(v => !v)}
            aria-pressed={showRaw}
          >
            {showRaw ? 'Hide API response' : 'Show API response'}
          </button>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => refetch()}>
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="alert alert-warning mb-0 py-2 small">
          Summary load nahi hui: {String(error.message || error)}
        </div>
      ) : null}

      {!isLoading && !error && !data ? (
        <div className="small text-muted">Server se koi summary data nahi aayi.</div>
      ) : null}

      {/* ── patient + counts ek row mein ───────────────────────────────── */}
      {p ? (
        <div className="row g-2">
          <div className="col-12 col-lg-7">
            <SectionCard title="Patient">
              <KeyValueGrid
                rows={[
                  { label: 'Name', value: name },
                  { label: 'Date of birth', node: `${formatDate(p.dob)}${ageLabel(p.dob) ? ` (${ageLabel(p.dob)})` : ''}` },
                  { label: 'Gender', value: p.gender },
                  { label: 'Phone', value: p.phoneNumber },
                  { label: 'Patient ID', value: p.id },
                  { label: 'Practice Seq No', value: p.practiceSeqNo },
                  { label: 'Registration status', value: p.registrationStatus },
                  { label: 'Inactive', value: p.inactive }
                ]}
              />
            </SectionCard>
          </div>
          <div className="col-12 col-lg-5">
            <SectionCard title="Record counts">
              <div className="d-flex gap-2">
                {[
                  { label: 'Clinical notes', value: counts?.clinicalNotes },
                  { label: 'Documents', value: counts?.documents }
                ].map(tile => (
                  <div
                    key={tile.label}
                    style={{ flex: '1 1 0', border: '1px solid #eef0f3', borderRadius: 10, padding: '8px 10px', background: '#fcfbf8' }}
                  >
                    <div style={{ fontSize: 20, fontWeight: 700, color: '#111827', lineHeight: 1.2 }}>
                      {isEmpty(tile.value) ? dash : String(tile.value)}
                    </div>
                    <div className="small" style={{ color: '#6b7280' }}>{tile.label}</div>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        </div>
      ) : null}

      {/* ── insurance ──────────────────────────────────────────────────── */}
      {insurance ? (
        <SectionCard
          title="Insurance"
          badge={Array.isArray(insurance.items) ? insurance.items.length : undefined}
          padded={false}
        >
          <div style={{ padding: '10px 12px' }}>
            <ItemList items={insurance.items} emptyLabel="Koi insurance record nahi." />
            <MoreNote hasMore={insurance.hasMore} what="insurance records" />
          </div>
        </SectionCard>
      ) : null}

      {/* ── clinical lists ─────────────────────────────────────────────── */}
      <div className="row g-2">
        {medications ? (
          <div className="col-12 col-lg-4">
            <SectionCard title="Medications" badge={Array.isArray(medications.items) ? medications.items.length : undefined}>
              <ItemList items={medications.items} emptyLabel="Koi medication record nahi." />
              <MoreNote hasMore={medications.hasMore} what="medications" />
            </SectionCard>
          </div>
        ) : null}
        {allergies ? (
          <div className="col-12 col-lg-4">
            <SectionCard title="Allergies" badge={Array.isArray(allergies.items) ? allergies.items.length : undefined}>
              {!isEmpty(allergies.reviewStatus) ? (
                <div className="small mb-2" style={{ color: '#6b7280' }}>
                  Review status: <span style={{ color: '#374151' }}>{humanLabel(allergies.reviewStatus)}</span>
                </div>
              ) : null}
              <ItemList items={allergies.items} emptyLabel="Koi allergy record nahi." />
              <MoreNote hasMore={allergies.hasMore} what="allergies" />
            </SectionCard>
          </div>
        ) : null}
        {problems ? (
          <div className="col-12 col-lg-4">
            <SectionCard title="Problems" badge={Array.isArray(problems.items) ? problems.items.length : undefined}>
              <ItemList items={problems.items} emptyLabel="Koi problem record nahi." />
              <MoreNote hasMore={problems.hasMore} what="problems" />
            </SectionCard>
          </div>
        ) : null}
      </div>

      {/* ── next appointment ───────────────────────────────────────────── */}
      {'nextAppointment' in (data || {}) ? (
        <SectionCard title="Next appointment">
          {next && typeof next === 'object' ? (
            <KeyValueGrid
              rows={Object.entries(next)
                .filter(([, value]) => !isEmpty(value))
                .map(([key, value]) => ({
                  label: humanLabel(key),
                  node: typeof value === 'object' ? dash : displayValue(value)
                }))}
            />
          ) : (
            <EmptyState>Koi upcoming appointment nahi.</EmptyState>
          )}
        </SectionCard>
      ) : null}

      {/* ── shape se extra keys (chhupte nahi) ─────────────────────────── */}
      {extras.length ? (
        <SectionCard title="Additional fields" padded={false}>
          <div style={{ padding: '10px 12px' }}>
            <KeyValueGrid
              rows={extras.map(([key, value]) => ({
                label: humanLabel(key),
                node:
                  Array.isArray(value) ? (
                    <ItemList items={value} emptyLabel={dash} />
                  ) : value && typeof value === 'object' ? (
                    <KeyValueGrid rows={Object.entries(value).map(([k, v]) => ({ label: humanLabel(k), value: v }))} labelWidth="50%" />
                  ) : (
                    displayValue(value)
                  )
              }))}
            />
          </div>
        </SectionCard>
      ) : null}

      {showRaw ? (
        <SectionCard title="API response (as given)">
          <pre
            style={{
              margin: 0,
              maxHeight: 320,
              overflow: 'auto',
              fontSize: 11.5,
              lineHeight: 1.5,
              background: '#fff',
              color: '#111827'
            }}
          >
{JSON.stringify(data ?? null, null, 2)}
          </pre>
        </SectionCard>
      ) : null}
    </div>
  )
}
