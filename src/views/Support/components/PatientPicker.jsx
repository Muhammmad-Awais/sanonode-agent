import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../../services/apiFetch'

/**
 * PatientPicker — the "about which patient?" chip in the composer.
 *   value   {id, name, mrn, dob, gender} | null
 *   onChange(patient | null)
 * Searches GET /Patient/GetPatientList?firstName= (debounced, first name only)
 * → [{ id, firstName, lastName, dob, gender }].
 */
const asList = d => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : [])
export function usePatientList(firstName) {
  const term = String(firstName || '').trim()
  return useQuery({
    queryKey: ['patients', 'list', term],
    queryFn: ({ signal }) => apiFetch(`/Patient/GetPatientList?firstName=${encodeURIComponent(term)}`, { method: 'GET', signal }),
    enabled: term.length >= 2,
    staleTime: 0,
    gcTime: 0,
    select: asList
  })
}
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?'
export const ageOf = dob => { if (!dob) return ''; const d = new Date(dob); if (Number.isNaN(d)) return ''; const n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 0 ? String(a) : '' }
export const patientLine = p => [ageOf(p?.dob) && `${ageOf(p.dob)}${(p?.gender || '')[0]?.toUpperCase() || ''}`, p?.mrn && `MRN ${p.mrn}`].filter(Boolean).join(' · ')

export const toPatient = row => row ? ({
  id: Number(row.id) || 0,
  name: `${row.firstName || row.patientFirstName || ''} ${row.lastName || row.patientLastName || ''}`.trim(),
  mrn: row.mrn || row.chartNumber || '',
  dob: row.dob || row.dateOfBirth || '',
  gender: row.gender || ''
}) : null

export default function PatientPicker({ value, onChange, disabled, recent = [] }) {
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  const [active, setActive] = useState(0)
  const boxRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => { const t = setTimeout(() => setDebounced(term.trim()), 300); return () => clearTimeout(t) }, [term])
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 0) }, [open])
  useEffect(() => {
    if (!open) return
    const onDoc = e => { if (!boxRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  /* First word = first name (what the API filters on); extra words narrow the list client-side. */
  const [first, rest] = useMemo(() => { const parts = debounced.split(/\s+/).filter(Boolean); return [parts[0] || '', parts.slice(1).join(' ').toLowerCase()] }, [debounced])
  const list = usePatientList(first)

  const results = useMemo(() => {
    if (debounced.length < 2) return recent.slice(0, 6)
    const seen = new Set()
    return (list.data || [])
      .map(toPatient)
      .filter(p => p && p.id && !seen.has(p.id) && seen.add(p.id))
      .filter(p => !rest || p.name.toLowerCase().includes(rest))
      .slice(0, 10)
  }, [debounced, rest, list.data, recent])

  const loading = debounced.length >= 2 && list.isFetching

  const pick = p => { onChange?.(p); setOpen(false); setTerm('') }
  const onKey = e => {
    if (e.key === 'Escape') { setOpen(false); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
    if (e.key === 'Enter') { e.preventDefault(); if (results[active]) pick(results[active]) }
  }

  return (
    <div className="ptp" ref={boxRef}>
      <button
        type="button"
        className={`ptp__chip ${value ? 'ptp__chip--set' : 'ptp__chip--empty'}`}
        onClick={() => !disabled && setOpen(o => !o)}
        disabled={disabled}
        title={value ? `About ${value.name}${patientLine(value) ? ' · ' + patientLine(value) : ''} — click to change` : 'Tag this message with a patient'}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
        <span className="ptp__chip-text">{value ? value.name : 'No patient'}</span>
        <span className="ptp__caret">▾</span>
      </button>
      {value && !disabled && (
        <button type="button" className="ptp__clear" aria-label="Remove patient tag" onClick={() => onChange?.(null)}>×</button>
      )}

      {open && (
        <div className="ptp__pop" role="dialog" aria-label="Choose patient">
          <div className="ptp__search">
            <input ref={inputRef} value={term} onChange={e => { setTerm(e.target.value); setActive(0) }} onKeyDown={onKey} placeholder="Type patient first name…" />
            {loading && <span className="spinner-border spinner-border-sm text-muted" />}
          </div>
          <div className="ptp__label">{debounced.length < 2 ? (recent.length ? 'Recent in this chat' : 'Type at least 2 letters of the first name') : loading && !results.length ? 'Searching…' : list.error ? (list.error.serverMessage || 'Patients could not be loaded') : results.length ? 'Patients' : 'No patients found'}</div>
          <ul className="ptp__list" role="listbox">
            {results.map((p, i) => (
              <li key={p.id} role="option" aria-selected={value?.id === p.id} className={`ptp__opt${i === active ? ' is-active' : ''}${value?.id === p.id ? ' is-selected' : ''}`} onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); pick(p) }}>
                <span className="ptp__av">{initials(p.name)}</span>
                <span className="ptp__opt-body"><b>{p.name}</b><small>{patientLine(p) || `ID ${p.id}`}</small></span>
                {value?.id === p.id && <span className="ptp__tick">✓</span>}
              </li>
            ))}
          </ul>
          {value && <button type="button" className="ptp__none" onMouseDown={e => { e.preventDefault(); pick(null) }}>Send without a patient</button>}
        </div>
      )}
    </div>
  )
}
