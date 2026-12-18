import { useMemo } from 'react'

import Select from './Select'

/**
 * TimePicker — hour · minute · AM/PM as three type-to-search selects.
 * Value in/out is always 24-hour `HH:MM` ('' = empty), so forms and payloads
 * never see "10:30 PM". Clearing any box clears the whole time.
 *
 *   <TimePicker id="clm-field-startTime" value="14:05" onChange={v => …} />
 */
const HOURS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))
const PERIODS = [
  { value: 'AM', label: 'AM' },
  { value: 'PM', label: 'PM' }
]

export function parseClock(value) {
  const m = String(value ?? '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return { h24: h, minute: min, hour12: h % 12 === 0 ? 12 : h % 12, period: h >= 12 ? 'PM' : 'AM' }
}

export const toClock = value => {
  const p = parseClock(value)
  return p ? `${String(p.h24).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` : ''
}

export default function TimePicker({ id, name, value, onChange, onBlur, disabled, invalid, minuteStep = 1, ariaLabel }) {
  const minutes = useMemo(() => Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => String(i * minuteStep).padStart(2, '0')).map(m => ({ value: m, label: m })), [minuteStep])
  const parsed = parseClock(value)

  const emit = (hour12, minute, period) => {
    if (!hour12 || !minute || !period) return onChange('')
    const h = (Number(hour12) % 12) + (period === 'PM' ? 12 : 0)
    onChange(`${String(h).padStart(2, '0')}:${minute}`)
  }
  const hour = parsed ? String(parsed.hour12) : ''
  const minute = parsed ? String(parsed.minute).padStart(2, '0') : ''
  const period = parsed ? parsed.period : ''
  const label = ariaLabel || name || 'Time'

  return (
    <div className={`sn-time${invalid ? ' sn-time--invalid' : ''}`} role="group" aria-label={label}>
      <Select id={id} name={`${name || 'time'}-hour`} options={HOURS} value={hour} placeholder="hh" isClearable onChange={v => emit(v, minute || (v ? '00' : ''), period || (v ? 'AM' : ''))} onBlur={() => onBlur?.(name)} disabled={disabled} invalid={invalid} aria-label={`${label} hour`} />
      <span className="sn-time__colon" aria-hidden="true">
        :
      </span>
      <Select name={`${name || 'time'}-minute`} options={minutes} value={minute} placeholder="mm" isClearable onChange={v => emit(hour, v, period || (v ? 'AM' : ''))} onBlur={() => onBlur?.(name)} disabled={disabled} invalid={invalid} aria-label={`${label} minutes`} />
      <Select name={`${name || 'time'}-period`} options={PERIODS} value={period} placeholder="AM" isSearchable={false} isClearable={false} onChange={v => emit(hour || (v ? '12' : ''), minute || (v ? '00' : ''), v)} onBlur={() => onBlur?.(name)} disabled={disabled} invalid={invalid} aria-label={`${label} AM or PM`} />
    </div>
  )
}
