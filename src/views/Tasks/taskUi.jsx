/* Small presentational helpers shared by the table, board and dialog. */

const PALETTE = ['#176452', '#6b4fbb', '#d6531b', '#2b56b3', '#b8860b', '#0b7a57', '#a23b72', '#4a6fa5']

export const initials = name => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase()
}

export const colorFor = seed => {
  const text = String(seed || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

export function Avatar({ name, size = 'md' }) {
  return (
    <span className={`task-avatar task-avatar--${size}`} style={{ background: colorFor(name) }} title={name || 'Unassigned'} aria-hidden="true">
      {initials(name)}
    </span>
  )
}

export function Assignee({ name, muted = false }) {
  return (
    <span className={`task-assignee${muted ? ' task-assignee--muted' : ''}`}>
      <Avatar name={name} size="sm" />
      <span className="task-assignee__name">{name || 'Unassigned'}</span>
    </span>
  )
}

/* Trigger chips: system sources get an icon-ish glyph; people get a neutral chip. */
const TRIGGER_KIND = [
  [/appoint|schedul/i, 'calendar'],
  [/lab|result/i, 'lab'],
  [/claim|bill|pay|fee/i, 'billing'],
  [/refer/i, 'referral'],
  [/refill|rx|med/i, 'rx'],
  [/manual/i, 'manual']
]
export function TriggerChip({ value }) {
  const text = String(value || '').trim()
  if (!text) return <span className="text-muted">—</span>
  const kind = (TRIGGER_KIND.find(([re]) => re.test(text)) || [null, 'person'])[1]
  return <span className={`task-trigger task-trigger--${kind}`} title={`Triggered by ${text}`}>{text}</span>
}

export function Progress({ done = 0, total = 0, compact = false }) {
  if (!total) return null
  const pct = Math.round((done / total) * 100)
  return (
    <span className={`task-progress${compact ? ' task-progress--compact' : ''}`} title={`${done} of ${total} sub-tasks resolved`}>
      <span className="task-progress__bar" aria-hidden="true"><span className="task-progress__fill" style={{ width: `${pct}%` }} /></span>
      <span className="task-progress__label">{done}/{total}</span>
    </span>
  )
}

export function StatusPill({ resolved }) {
  return (
    <span className={`sn-pill task-status ${resolved ? 'sn-pill--ok' : 'sn-pill--warn'}`}>
      <span className="sn-pill__dot" aria-hidden="true" />
      {resolved ? 'Resolved' : 'Open'}
    </span>
  )
}

export const formatDate = value => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
}
export const formatDateTime = value => {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-US', { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
export const timeAgo = value => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const diff = Math.max(0, Date.now() - date.getTime())
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} d ago`
  return formatDate(value)
}

/** Person label when the API stores an e-mail: show the part before @. */
export const personLabel = value => {
  const text = String(value || '').trim()
  if (!text) return ''
  return text.includes('@') ? text.split('@')[0].replace(/[._-]+/g, ' ') : text
}
