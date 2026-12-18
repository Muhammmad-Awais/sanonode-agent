import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, Search, Send, Trash2, User, Users, X } from 'react-feather'
import { useUserList } from '../../query/hooks/useUsers'
import { authStorage } from '../../services/authStorage'
import { PageHeader, Dialog } from '../../components/sn'
import { useRealtime } from '../../realtime/RealtimeProvider'
import { showMessageToast } from './components/MessageToast'
import PatientPicker, { ageOf } from './components/PatientPicker'
import {
  parseThreadKey, threadKey, useDeleteMessage, useMarkThreadRead, usePatientDirectory, useSendMessage,
  useStickyScroll, useSupportRealtime, useThreadMessages, useThreads, useUserNames
} from './useSupport'
import './support.css'

/**
 * Messages — Option A: one conversation per colleague + patient.
 *
 *  • Sidebar = threads (GetRecentChats ∪ GetPatientChats), each row shows the
 *    colleague AND the patient. "General" = no patient (patientId 0).
 *  • "New conversation" asks for the colleague and the patient up front; the
 *    patient is required unless "General" is chosen explicitly.
 *  • Thread = GetMessages?receiverId&patientId, paged backwards with beforeId.
 *  • Realtime via useSupportRealtime (ReceiveMessage / MessagesRead / MessageDeleted).
 */

const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?'
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
const fmtTime = d => { const x = new Date(d); return Number.isNaN(x) ? '' : x.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
const fmtDay = d => {
  const x = new Date(d); if (Number.isNaN(x)) return ''
  const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1)
  if (x.toDateString() === t.toDateString()) return 'Today'
  if (x.toDateString() === y.toDateString()) return 'Yesterday'
  return x.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: x.getFullYear() === t.getFullYear() ? undefined : 'numeric' })
}
const fmtWhen = d => { const x = new Date(d); if (Number.isNaN(x)) return ''; return x.toDateString() === new Date().toDateString() ? fmtTime(x) : x.toLocaleDateString([], { month: 'short', day: 'numeric' }) }

const FILTERS = [['all', 'Inbox'], ['unread', 'Unread'], ['general', 'General']]
/* "ID 66 · 34F" — the patient ID always, age/sex only when both are real. */
const patientMeta = p => { const age = ageOf(p?.dob); const sex = (p?.gender || '')[0]?.toUpperCase(); return [p?.patientId ? `ID ${p.patientId}` : '', age && Number(age) > 0 && sex ? `${age}${sex}` : ''].filter(Boolean).join(' · ') }

export default function Support() {
  const me = useMemo(() => authStorage.getUser() || {}, [])
  const myId = Number(me.id ?? me.userId) || 0
  const { status: realtimeStatus } = useRealtime() || {}

  /* ── sidebar state ── */
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [openKey, setOpenKey] = useState(() => localStorage.getItem('sn.messages.openThread') || '')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  useEffect(() => { if (openKey) localStorage.setItem('sn.messages.openThread', openKey) }, [openKey])

  const threadsQuery = useThreads(myId)
  const rawThreads = threadsQuery.data || []

  /* Threads started from the dialog that have no message yet (patient details kept locally). */
  const [drafts, setDrafts] = useState({})

  /* id → name directories: users list + getUserById for anything missing; GetPatientList for patients. */
  const { rows: users = [] } = useUserList({ pageSize: 1000, pageNumber: 1 })
  const allUserIds = useMemo(() => [...new Set([...rawThreads.map(t => t.userId), ...Object.values(drafts).map(d => d.userId)])], [rawThreads, drafts])
  const userNames = useUserNames(allUserIds, users)
  const patientDir = usePatientDirectory()

  /* Every thread row with names filled in from the directories. */
  const threads = useMemo(() => {
    const list = rawThreads.map(t => ({ ...t }))
    for (const d of Object.values(drafts)) if (!list.some(t => t.key === d.key)) list.push(d)
    return list.map(t => {
      const u = userNames.get(t.userId); const p = patientDir.get(t.patientId); const d = drafts[t.key]
      return {
        ...t,
        userName: t.userName || u?.name || d?.userName || '',
        email: t.email || u?.email || d?.email || '',
        patientName: t.patientName || p?.name || d?.patientName || '',
        dob: t.dob || p?.dob || d?.dob || '', gender: t.gender || p?.gender || d?.gender || ''
      }
    })
  }, [rawThreads, drafts, userNames, patientDir])

  const nameOf = useCallback((userId, fallback = '') => fallback || userNames.get(Number(userId))?.name || `User #${userId}`, [userNames])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return threads.filter(t => {
      if (filter === 'unread' && !t.unreadCount) return false
      if (filter === 'general' && t.patientId) return false
      if (!q) return true
      return [nameOf(t.userId, t.userName), t.patientName, t.mrn, t.lastMessage].some(v => String(v || '').toLowerCase().includes(q))
    })
  }, [threads, filter, search, nameOf])

  const open = useMemo(() => {
    if (!openKey) return null
    const found = threads.find(t => t.key === openKey)
    if (found) return found
    const { userId, patientId } = parseThreadKey(openKey)
    return userId ? { key: openKey, userId, patientId, userName: '', patientName: '', unreadCount: 0 } : null
  }, [openKey, threads])

  const unreadTotal = threads.reduce((a, t) => a + (t.unreadCount || 0), 0)

  /* ── realtime ── */
  const markRead = useMarkThreadRead()
  useSupportRealtime({
    currentUserId: myId,
    openKey,
    onIncoming: (message, thread, isOpen) => {
      if (isOpen && document.visibilityState === 'visible') return
      showMessageToast({
        senderId: `${thread.userId}-${thread.patientId}`,
        name: nameOf(thread.userId, thread.userName),
        text: thread.patientName ? `re: ${thread.patientName} — ${message.messageText}` : message.messageText,
        time: message.createdDate,
        onOpen: () => { setOpenKey(thread.key); setMobileOpen(true) }
      })
    }
  })

  const selectThread = t => { setOpenKey(t.key); setMobileOpen(true); if (t.unreadCount) markRead(t.userId, t.patientId) }

  const startThread = ({ user, patient }) => {
    const key = threadKey(user.id, patient?.id || 0)
    setDrafts(d => ({ ...d, [key]: { key, userId: Number(user.id), patientId: Number(patient?.id) || 0, userName: user.fullName || user.userName || '', email: user.email || '', patientName: patient?.name || '', dob: patient?.dob || '', gender: patient?.gender || '', unreadCount: 0, lastMessage: '', lastMessageDate: null } }))
    setNewOpen(false)
    setOpenKey(key); setMobileOpen(true)
  }

  return (
    <div className="sn-page chat-page">
      <PageHeader
        title="Messages"
        subtitle={unreadTotal ? `${unreadTotal} unread` : 'Secure messages between staff — one conversation per colleague and patient'}
        actionLabel="New conversation"
        onAction={() => setNewOpen(true)}
      />

      <div className={`chat-shell${mobileOpen ? ' is-thread-open' : ''}`}>
        {/* ───────── sidebar ───────── */}
        <aside className="chat-side">
          <div className="chat-side__search">
            <Search size={15} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search colleague or patient…" aria-label="Search conversations" />
            {search ? <button type="button" className="chat-x" onClick={() => setSearch('')} aria-label="Clear search"><X size={14} /></button> : null}
          </div>
          <div className="chat-chips" role="tablist">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={filter === id} className={`chat-chip${filter === id ? ' is-on' : ''}`} onClick={() => setFilter(id)}>
                {label}{id === 'all' && unreadTotal ? <b>{unreadTotal}</b> : null}
              </button>
            ))}
          </div>

          <div className="chat-list" role="list">
            {threadsQuery.isLoading ? <div className="chat-empty"><span className="spinner-border spinner-border-sm" /> Loading conversations…</div> : null}
            {threadsQuery.error ? <div className="chat-empty text-danger">{threadsQuery.error?.serverMessage || 'Conversations could not be loaded.'} <button type="button" className="btn btn-link btn-sm p-0" onClick={() => threadsQuery.refetch()}>Retry</button></div> : null}
            {!threadsQuery.isLoading && !threadsQuery.error && !visible.length ? (
              <div className="chat-empty">
                {threads.length ? 'No conversations match.' : <>No conversations yet.<br /><button type="button" className="btn btn-link btn-sm" onClick={() => setNewOpen(true)}>Start one</button></>}
              </div>
            ) : null}
            {visible.map(t => (
              <ThreadRow key={t.key} thread={t} name={nameOf(t.userId, t.userName)} active={t.key === openKey} onClick={() => selectThread(t)} />
            ))}
          </div>
        </aside>

        {/* ───────── thread ───────── */}
        <section className="chat-main">
          {open ? (
            <Thread
              key={open.key}
              thread={open}
              name={nameOf(open.userId, open.userName)}
              email={open.email || ''}
              myId={myId}
              online={realtimeStatus === 'connected'}
              onBack={() => setMobileOpen(false)}
            />
          ) : (
            <div className="chat-blank">
              <div className="chat-blank__icon"><Users size={28} /></div>
              <h3>Pick a conversation</h3>
              <p>Every conversation is tied to one colleague and one patient, so context and audit trail stay clean.</p>
              <button type="button" className="chat-btn" onClick={() => setNewOpen(true)}><Plus size={16} /> New conversation</button>
            </div>
          )}
        </section>
      </div>

      {newOpen ? <NewConversationDialog myId={myId} existing={threads} onClose={() => setNewOpen(false)} onStart={startThread} /> : null}
    </div>
  )
}

/* ───────────────────────────── sidebar row ───────────────────────────── */
function ThreadRow({ thread: t, name, active, onClick }) {
  return (
    <button type="button" role="listitem" className={`chat-row${active ? ' is-active' : ''}${t.unreadCount ? ' is-unread' : ''}`} onClick={onClick}>
      <span className="chat-av" style={{ '--h': hue(name) }}>{initials(name)}</span>
      <span className="chat-row__body">
        <span className="chat-row__top"><span className="chat-row__name">{name}</span><span className="chat-row__when">{fmtWhen(t.lastMessageDate)}</span></span>
        <span><span className={`chat-pt chat-pt--sm${t.patientId ? '' : ' is-general'}`}><User size={11} /> {t.patientId ? <>{t.patientName || `Patient #${t.patientId}`} · ID {t.patientId}</> : 'General · no patient'}</span></span>
        <span className="chat-row__bottom">
          <span className="chat-row__preview">{t.isLastMessageSentByMe ? 'You: ' : ''}{t.lastMessage || '—'}</span>
          {t.unreadCount ? <span className="chat-badge">{t.unreadCount > 99 ? '99+' : t.unreadCount}</span> : null}
        </span>
      </span>
    </button>
  )
}

/* ───────────────────────────── one thread ───────────────────────────── */
function Thread({ thread, name, email, myId, online, onBack }) {
  const { userId, patientId } = thread
  const q = useThreadMessages(userId, patientId)
  const messages = q.data?.messages || []
  const patientName = thread.patientName || [...messages].reverse().find(m => m.patientName)?.patientName || ''
  const ptLine = patientMeta(thread)
  const send = useSendMessage(myId)
  const del = useDeleteMessage()
  const [text, setText] = useState('')
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const { onScroll, scrollToBottom, isStuck } = useStickyScroll(listRef, [messages.length, thread.key, q.isLoading])
  const [newBelow, setNewBelow] = useState(0)

  const lastId = messages[messages.length - 1]?.id
  const lastSender = messages[messages.length - 1]?.senderId
  useEffect(() => { if (lastSender && lastSender !== myId && !isStuck()) setNewBelow(n => n + 1); else setNewBelow(0) }, [lastId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { inputRef.current?.focus() }, [thread.key])

  const loadOlder = async () => {
    const el = listRef.current; const before = el ? el.scrollHeight - el.scrollTop : 0
    await q.fetchNextPage()
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before })
  }

  const submit = e => {
    e?.preventDefault()
    const messageText = text.trim()
    if (!messageText || send.isPending) return
    setText('')
    send.mutate({ userId, patientId, messageText, userName: name, patientName }, { onSettled: () => { scrollToBottom(); inputRef.current?.focus() } })
  }
  const onKey = e => { if (e.key === 'Enter' && !e.shiftKey) submit(e) }

  /* day dividers */
  const items = useMemo(() => {
    const out = []; let day = ''
    for (const m of messages) { const d = fmtDay(m.createdDate); if (d !== day) { day = d; out.push({ divider: d, id: `d-${d}` }) } out.push(m) }
    return out
  }, [messages])

  return (
    <>
      <header className="chat-head">
        <button type="button" className="chat-x chat-head__back" onClick={onBack} aria-label="Back to conversations"><ArrowLeft size={18} /></button>
        <span className="chat-av chat-av--lg" style={{ '--h': hue(name) }}>{initials(name)}</span>
        <div className="chat-head__who">
          <div className="chat-head__name">{name}</div>
          <div className="chat-head__sub">{email}{email ? ' · ' : ''}<span className={online ? 'chat-live' : 'chat-live is-off'}><i />{online ? 'Live' : 'Offline'}</span></div>
        </div>
        <div className={`chat-ctxcard${patientId ? '' : ' is-general'}`}>
          <User size={15} />
          {patientId
            ? <><div><b>{patientName || `Patient #${patientId}`}</b>{ptLine ? <span className="chat-ctxcard__mrn"> · {ptLine}</span> : null}</div><a className="chat-ctxcard__link" href={`/patients/${patientId}`} onClick={e => e.stopPropagation()}>Open chart ↗</a></>
            : <div><b>General</b><span className="chat-ctxcard__mrn"> · not about a patient</span></div>}
        </div>
      </header>

      <div className="chat-msgs" ref={listRef} onScroll={onScroll}>
        {q.hasNextPage ? <div className="chat-older"><button type="button" className="btn btn-sm btn-outline-secondary" disabled={q.isFetchingNextPage} onClick={loadOlder}>{q.isFetchingNextPage ? 'Loading…' : 'Load earlier messages'}</button></div> : null}
        {q.isLoading ? <div className="chat-empty"><span className="spinner-border spinner-border-sm" /> Loading messages…</div> : null}
        {q.error ? <div className="chat-empty text-danger">{q.error?.serverMessage || 'Messages could not be loaded.'}</div> : null}
        {!q.isLoading && !q.error && !messages.length ? <div className="chat-empty">No messages yet — say hello.</div> : null}
        {items.map(m => m.divider
          ? <div key={m.id} className="chat-day"><span>{m.divider}</span></div>
          : <Bubble key={m.id || m.clientId} m={m} mine={m.senderId === myId} who={name} onDelete={() => del.mutate({ id: m.id, userId, patientId })} onRetry={() => send.mutate({ userId, patientId, messageText: m.messageText, userName: name, patientName })} />
        )}
      </div>
      {newBelow ? <button type="button" className="chat-new-below" onClick={() => { scrollToBottom(); setNewBelow(0) }}>↓ {newBelow} new message{newBelow > 1 ? 's' : ''}</button> : null}

      <form className="chat-compose" onSubmit={submit}>
        {patientId ? <span className="chat-pt">{patientName || `Patient #${patientId}`}</span> : <span className="chat-pt is-general">General</span>}
        <textarea ref={inputRef} rows={1} value={text} onChange={e => setText(e.target.value)} onKeyDown={onKey} placeholder={`Message ${name.split(' ')[0]}…`} aria-label="Message" />
        <button type="submit" className="chat-send" disabled={!text.trim() || send.isPending}><Send size={15} /> Send</button>
      </form>
    </>
  )
}

function Bubble({ m, mine, who, onDelete, onRetry }) {
  const meta = <span className="chat-msg__t">{fmtTime(m.createdDate)}{mine ? <span className={`chat-ticks${m.isRead ? ' is-read' : ''}`}> {m.pending ? '🕓' : m.failed ? '!' : m.isRead ? '✓✓' : '✓'}</span> : null}</span>
  if (m.isDeleted) return <div className={`chat-msg${mine ? ' is-mine' : ''}`}>{!mine && <span className="chat-av chat-av--sm" style={{ '--h': hue(who) }}>{initials(who)}</span>}<div className="chat-bubble is-deleted">Message deleted</div></div>
  return (
    <div className={`chat-msg${mine ? ' is-mine' : ''}${m.failed ? ' is-failed' : ''}`}>
      {!mine && <span className="chat-av chat-av--sm" style={{ '--h': hue(who) }}>{initials(who)}</span>}
      <div className="chat-bubble" onClick={m.failed ? onRetry : undefined} title={m.failed ? 'Tap to retry' : undefined}>{m.messageText}</div>
      {meta}
      {mine && m.id && !m.pending ? <button type="button" className="chat-x chat-msg__del" onClick={onDelete} aria-label="Delete message"><Trash2 size={13} /></button> : null}
    </div>
  )
}

/* ─────────────────────── new conversation dialog ─────────────────────── */
function NewConversationDialog({ myId, existing, onClose, onStart }) {
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  const [user, setUser] = useState(null)
  const [patient, setPatient] = useState(null)
  const [general, setGeneral] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDebounced(term.trim()), 400); return () => clearTimeout(t) }, [term])
  const { rows = [], isLoading } = useUserList({ fullName: debounced, pageSize: 20, pageNumber: 1 })
  const candidates = rows.filter(u => Number(u.id) !== myId)

  const already = user ? existing.find(t => t.key === threadKey(user.id, general ? 0 : patient?.id || 0)) : null
  const canStart = user && (general || patient)

  return (
    <Dialog open title="New conversation" subtitle="Choose the colleague and the patient this conversation is about" onClose={onClose} size="md" panelClassName="chat-new">
      <div className="sn-dialog__body">
      <div className="chat-new__step">
        <div className="chat-new__label">1 · Colleague</div>
        {user ? (
          <div className="chat-new__picked"><span className="chat-av" style={{ '--h': hue(user.fullName) }}>{initials(user.fullName)}</span><span><b>{user.fullName}</b><small>{user.email}</small></span><button type="button" className="btn btn-sm btn-link ms-auto" onClick={() => setUser(null)}>Change</button></div>
        ) : (
          <>
            <div className="chat-side__search"><Search size={15} /><input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder="Search by name…" /></div>
            <div className="chat-new__list">
              {isLoading ? <div className="chat-empty"><span className="spinner-border spinner-border-sm" /></div> : null}
              {!isLoading && !candidates.length ? <div className="chat-empty">No users found.</div> : null}
              {candidates.map(u => <button key={u.id} type="button" className="chat-new__opt" onClick={() => setUser(u)}><span className="chat-av" style={{ '--h': hue(u.fullName) }}>{initials(u.fullName)}</span><span><b>{u.fullName}</b><small>{u.email || u.userName}</small></span></button>)}
            </div>
          </>
        )}
      </div>

      <div className={`chat-new__step${user ? '' : ' is-disabled'}`}>
        <div className="chat-new__label">2 · Patient <span className="text-danger">*</span></div>
        <PatientPicker value={general ? null : patient} onChange={p => { setPatient(p); if (p) setGeneral(false) }} disabled={!user || general} />
        <label className="chat-new__general"><input type="checkbox" checked={general} onChange={e => { setGeneral(e.target.checked); if (e.target.checked) setPatient(null) }} disabled={!user} /> General conversation — not about a patient</label>
      </div>

      {already ? <div className="chat-new__note">You already have this conversation — opening it.</div> : null}
      </div>
      <div className="sn-dialog__foot">
        <button type="button" className="chat-btn chat-btn--ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="chat-btn" disabled={!canStart} onClick={() => onStart({ user, patient: general ? null : patient })}>{already ? 'Open conversation' : 'Start conversation'}</button>
      </div>
    </Dialog>
  )
}
