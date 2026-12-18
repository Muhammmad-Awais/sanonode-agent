import { useMemo, useState } from 'react'
import { patientLine } from './PatientPicker'

/**
 * PatientInbox — Option C sidebar: conversations grouped by PATIENT, with the
 * colleagues you've discussed that patient with nested underneath.
 *
 * Built purely from the per-message `patientId` tags (Option B data model), so
 * it needs no extra backend. A "General (no patient)" group collects untagged
 * conversations.
 *
 * props
 *   conversationsByUser  Map<userIdString, Message[]>
 *   users                sidebar users [{id, fullName, email}]
 *   currentUserId
 *   searchTerm           filters by patient / colleague name
 *   selected             { userId, patientId }  (patientId 0 = general)
 *   onOpen(user, patient|null)
 */
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?'
const ago = iso => {
  const t = new Date(iso).getTime(); if (!t) return ''
  const d = Math.max(0, Date.now() - t), m = Math.floor(d / 60000), h = Math.floor(m / 60), dd = Math.floor(h / 24)
  return m < 1 ? 'now' : m < 60 ? `${m}m` : h < 24 ? `${h}h` : dd < 7 ? `${dd}d` : new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}
const preview = t => { const w = String(t || '').trim().split(/\s+/).filter(Boolean); return w.length <= 5 ? w.join(' ') : w.slice(0, 5).join(' ') + '…' }

export function buildPatientGroups(conversationsByUser, users, currentUserId) {
  const byUser = new Map(users.map(u => [String(u.id), u]))
  const groups = new Map() // patientId -> group
  for (const [userId, list] of conversationsByUser) {
    const user = byUser.get(String(userId)); if (!user) continue
    for (const m of list || []) {
      if (!m || m.isDeleted) continue
      const pid = Number(m.patientId) || 0
      let g = groups.get(pid)
      if (!g) { g = { id: pid, name: pid ? m.patientName || `Patient #${pid}` : 'General', mrn: m.mrn, dob: m.dob, gender: m.gender, convs: new Map(), unread: 0, last: 0 }; groups.set(pid, g) }
      if (pid && !g.mrn && m.mrn) { g.mrn = m.mrn; g.dob = m.dob; g.gender = m.gender }
      let c = g.convs.get(user.id)
      if (!c) { c = { user, count: 0, unread: 0, lastMessage: null, lastAt: 0 }; g.convs.set(user.id, c) }
      c.count++
      const at = new Date(m.createdDate).getTime() || 0
      if (at >= c.lastAt) { c.lastAt = at; c.lastMessage = m }
      const incomingUnread = Number(m.receiverId) === Number(currentUserId) && Number(m.senderId) !== Number(currentUserId) && m.isRead === false
      if (incomingUnread) { c.unread++; g.unread++ }
      if (at > g.last) g.last = at
    }
  }
  return [...groups.values()]
    .map(g => ({ ...g, convs: [...g.convs.values()].sort((a, b) => b.lastAt - a.lastAt) }))
    .sort((a, b) => (a.id === 0) - (b.id === 0) || b.unread - a.unread || b.last - a.last) // General last, unread first, then recency
}

export default function PatientInbox({ conversationsByUser, users, currentUserId, searchTerm, selected, onOpen }) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  const groups = useMemo(() => buildPatientGroups(conversationsByUser, users, currentUserId), [conversationsByUser, users, currentUserId])

  const needle = String(searchTerm || '').trim().toLowerCase()
  const visible = useMemo(() => {
    if (!needle) return groups
    return groups
      .map(g => (g.name.toLowerCase().includes(needle) || String(g.mrn || '').includes(needle) ? g : { ...g, convs: g.convs.filter(c => (c.user.fullName || '').toLowerCase().includes(needle)) }))
      .filter(g => g.convs.length)
  }, [groups, needle])

  const toggle = id => setCollapsed(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })

  if (!visible.length) {
    return (
      <div className="chat-empty-state">
        <h6 className="mb-1">No patient conversations{needle ? ' match' : ' yet'}</h6>
        <p className="text-muted mb-0" style={{ fontSize: 13 }}>Tag a message with a patient from the composer and it will appear here.</p>
      </div>
    )
  }

  return (
    <div className="pin">
      {visible.map(g => {
        const open = !collapsed.has(g.id)
        const general = g.id === 0
        return (
          <section key={g.id} className={`pin__group${general ? ' pin__group--general' : ''}`}>
            <button type="button" className="pin__head" onClick={() => toggle(g.id)} aria-expanded={open}>
              <span className={`pin__av${general ? ' pin__av--general' : ''}`}>{general ? '—' : initials(g.name)}</span>
              <span className="pin__head-body">
                <span className="pin__name">
                  {g.name}
                  {!general && patientLine(g) && <small> · {patientLine(g)}</small>}
                </span>
                <span className="pin__sub">{g.convs.length} conversation{g.convs.length === 1 ? '' : 's'}{g.unread ? ` · ${g.unread} unread` : ''}</span>
              </span>
              {g.unread > 0 && <span className="pin__badge">{g.unread}</span>}
              <span className={`pin__chev${open ? ' is-open' : ''}`}>▸</span>
            </button>
            {open && g.convs.map(c => {
              const isSel = Number(selected?.userId) === Number(c.user.id) && Number(selected?.patientId ?? -1) === g.id
              const mine = Number(c.lastMessage?.senderId) === Number(currentUserId)
              return (
                <button type="button" key={c.user.id} className={`pin__conv${isSel ? ' is-active' : ''}`} onClick={() => onOpen(c.user, general ? null : { id: g.id, name: g.name, mrn: g.mrn, dob: g.dob, gender: g.gender })}>
                  <span className="pin__uav">{initials(c.user.fullName)}</span>
                  <span className="pin__conv-body">
                    <span className="pin__conv-top"><b>{c.user.fullName}</b><time>{ago(c.lastMessage?.createdDate)}</time></span>
                    <span className="pin__conv-prev">{mine && <em>You: </em>}{preview(c.lastMessage?.messageText)}</span>
                  </span>
                  {c.unread > 0 && <span className="pin__badge pin__badge--sm">{c.unread}</span>}
                </button>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
