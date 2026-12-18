import { useCallback, useEffect, useRef } from 'react'
import { useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../services/apiFetch'
import { usersApi } from '../Users/usersApi'
import { supportApi } from './supportApi'
import { useRealtimeEvent } from '../../realtime/useRealtimeEvent'
import { MESSAGE_EVENTS } from '../../realtime/events'
import { notify } from '../../utils/notifications'

/* ───────────────────────────── threads ──────────────────────────────
 * Option A: a thread is ONE colleague + ONE patient. patientId 0 = "General".
 * threadKey("12", "0") === "12:0"
 */
export const threadKey = (userId, patientId = 0) => `${Number(userId) || 0}:${Number(patientId) || 0}`
export const parseThreadKey = key => { const [u, p] = String(key || '').split(':'); return { userId: Number(u) || 0, patientId: Number(p) || 0 } }

export const chatKeys = {
  messages: (userId, patientId = 0) => ['messages', Number(userId) || 0, Number(patientId) || 0],
  threads: ['chatThreads']
}

const PAGE_SIZE = 50
const asList = data => (Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.rows) ? data.rows : Array.isArray(data?.items) ? data.items : [])
const num = v => Number(v) || 0
const str = v => String(v ?? '').trim()

/* ─────────────────────────── normalisation ────────────────────────── */
export const normalizeMessage = raw => {
  if (!raw || typeof raw !== 'object') return null
  return {
    id: num(raw.id ?? raw.messageId ?? raw.MessageId ?? raw.Id),
    senderId: num(raw.senderId ?? raw.SenderId ?? raw.sender?.id),
    receiverId: num(raw.receiverId ?? raw.ReceiverId ?? raw.receiver?.id),
    messageText: String(raw.messageText ?? raw.MessageText ?? raw.text ?? raw.content ?? ''),
    createdDate: raw.createdDate ?? raw.CreatedDate ?? raw.sentAt ?? raw.timestamp ?? new Date().toISOString(),
    isRead: Boolean(raw.isRead ?? raw.IsRead ?? raw.read),
    readDate: raw.readDate ?? raw.ReadDate ?? null,
    isDeleted: Boolean(raw.isDeleted ?? raw.IsDeleted ?? raw.deleted),
    patientId: num(raw.patientId ?? raw.PatientId ?? raw.patient?.id),
    patientName: str(raw.patientName ?? raw.PatientName ?? raw.patient?.name),
    senderName: str(raw.senderName ?? raw.SenderName ?? raw.sender?.fullName),
    pending: Boolean(raw.pending),
    failed: Boolean(raw.failed),
    clientId: raw.clientId || null
  }
}

/**
 * One sidebar row. Built from GetRecentChats (per colleague, carries lastPatientId)
 * and GetPatientChats (per patient / per colleague+patient). Both are merged and
 * de-duplicated on threadKey, so whichever grain the backend returns, every
 * (colleague, patient) pair the user has talked in shows up once.
 */
export const normalizeThread = (raw, me = 0) => {
  if (!raw || typeof raw !== 'object') return null
  /* The colleague = whichever party is not me (rows may be keyed on sender or receiver). */
  const candidates = [raw.userId ?? raw.UserId, raw.otherUserId ?? raw.OtherUserId, raw.receiverId ?? raw.ReceiverId, raw.senderId ?? raw.SenderId, raw.id].map(num).filter(Boolean)
  const userId = candidates.find(id => id !== me) || candidates[0] || 0
  const patientId = num(raw.patientId ?? raw.PatientId ?? raw.lastPatientId ?? raw.LastPatientId)
  if (!userId) return null
  return {
    key: threadKey(userId, patientId),
    userId,
    userName: str(raw.fullName ?? raw.FullName ?? raw.userName ?? raw.UserName ?? raw.otherUserName ?? raw.OtherUserName ?? raw.name ?? raw.Name
      ?? (num(raw.senderId ?? raw.SenderId) === userId ? raw.senderName ?? raw.SenderName : raw.receiverName ?? raw.ReceiverName)),
    email: str(raw.email ?? raw.Email),
    patientId,
    patientName: str(raw.patientName ?? raw.PatientName ?? raw.lastPatientName ?? raw.LastPatientName),
    mrn: str(raw.mrn ?? raw.MRN ?? raw.chartNumber),
    dob: raw.dob ?? raw.dateOfBirth ?? raw.DateOfBirth ?? '',
    gender: str(raw.gender ?? raw.Gender),
    lastMessage: String(raw.lastMessage ?? raw.LastMessage ?? raw.lastMessageText ?? raw.messageText ?? ''),
    lastMessageDate: raw.lastMessageDate ?? raw.LastMessageDate ?? raw.lastMessageAt ?? raw.createdDate ?? null,
    isLastMessageSentByMe: Boolean(raw.isLastMessageSentByMe ?? raw.IsLastMessageSentByMe ?? raw.sentByMe),
    unreadCount: num(raw.unreadCount ?? raw.UnreadCount ?? raw.unread)
  }
}

const sortThreads = list => [...list].sort((a, b) => new Date(b.lastMessageDate || 0) - new Date(a.lastMessageDate || 0))

function mergeThreads(...lists) {
  const map = new Map()
  for (const list of lists) for (const t of list) {
    if (!t) continue
    const prev = map.get(t.key)
    if (!prev) { map.set(t.key, t); continue }
    const newer = new Date(t.lastMessageDate || 0) >= new Date(prev.lastMessageDate || 0) ? t : prev
    map.set(t.key, {
      ...prev, ...t,
      userName: prev.userName || t.userName, email: prev.email || t.email,
      patientName: prev.patientName || t.patientName, mrn: prev.mrn || t.mrn, dob: prev.dob || t.dob, gender: prev.gender || t.gender,
      lastMessage: newer.lastMessage, lastMessageDate: newer.lastMessageDate, isLastMessageSentByMe: newer.isLastMessageSentByMe,
      unreadCount: Math.max(prev.unreadCount, t.unreadCount)
    })
  }
  return sortThreads([...map.values()])
}

/* ───────────────────────────── queries ────────────────────────────── */
export function useThreads(me = 0) {
  return useQuery({
    queryKey: [...chatKeys.threads, Number(me) || 0],
    queryFn: async () => {
      const [recent, patient] = await Promise.allSettled([supportApi.getRecentChats(), supportApi.getPatientChats()])
      const a = recent.status === 'fulfilled' ? asList(recent.value).map(r => normalizeThread(r, Number(me))) : []
      const b = patient.status === 'fulfilled' ? asList(patient.value).map(r => normalizeThread(r, Number(me))) : []
      if (recent.status === 'rejected' && patient.status === 'rejected') throw recent.reason
      return mergeThreads(a, b)
    },
    staleTime: Infinity, // the hub keeps it fresh
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    retry: false
  })
}

/**
 * One thread, paged backwards with `beforeId`. Pages are stored oldest-last so
 * the UI can flatten them straight into the message list.
 */
export function useThreadMessages(userId, patientId = 0) {
  return useInfiniteQuery({
    queryKey: chatKeys.messages(userId, patientId),
    queryFn: async ({ pageParam }) => {
      const res = await supportApi.getMessages({ receiverId: userId, patientId, beforeId: pageParam || undefined, pageSize: PAGE_SIZE })
      const list = asList(res).map(normalizeMessage).filter(Boolean).sort((a, b) => a.id - b.id)
      const hasMore = typeof res?.hasMore === 'boolean' ? res.hasMore : list.length >= PAGE_SIZE
      return { list, hasMore, oldestId: list[0]?.id || 0 }
    },
    initialPageParam: 0,
    getNextPageParam: last => (last.hasMore && last.oldestId ? last.oldestId : undefined), // "next" = older
    select: data => ({
      messages: [...data.pages].reverse().flatMap(p => p.list),
      hasMore: data.pages[data.pages.length - 1]?.hasMore ?? false
    }),
    enabled: Number(userId) > 0,
    /* Opening a chat ALWAYS calls GetMessages (and the server marks it read); the
       hub only patches the cache in between. */
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false
  })
}

/* ───────────────────── name directories (id → name) ───────────────────── */
/**
 * Colleague names: the users list first; any id not in it (deactivated user,
 * admin account…) is resolved once via POST /Users/getUserById.
 */
export function useUserNames(ids, knownUsers = []) {
  const known = new Map(knownUsers.map(u => [Number(u.id), u]))
  const missing = [...new Set(ids.map(Number).filter(id => id > 0 && !known.has(id)))]
  const results = useQueries({
    queries: missing.map(id => ({
      queryKey: ['users', 'name', id],
      queryFn: ({ signal }) => usersApi.getUserById(id, signal),
      staleTime: 5 * 60_000,
      retry: false
    }))
  })
  const map = new Map()
  for (const [id, u] of known) map.set(id, { name: u.fullName || u.userName || '', email: u.email || '' })
  missing.forEach((id, i) => { const u = results[i]?.data; if (u) map.set(id, { name: u.fullName || u.userName || '', email: u.email || '' }) })
  return map
}

/** Patient names: GET /Patient/GetPatientList (no filter) → id → { name, dob, gender }. */
export function usePatientDirectory() {
  const q = useQuery({
    queryKey: ['patients', 'directory'],
    queryFn: ({ signal }) => apiFetch('/Patient/GetPatientList', { method: 'GET', signal }),
    staleTime: 60_000,
    select: data => {
      const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []
      return new Map(list.map(p => [Number(p.id), { name: `${p.firstName || ''} ${p.lastName || ''}`.trim(), dob: p.dob || '', gender: p.gender || '' }]))
    }
  })
  return q.data || new Map()
}

/* ─────────────────────────── cache helpers ────────────────────────── */
function upsertMessage(queryClient, userId, patientId, message) {
  const key = chatKeys.messages(userId, patientId)
  queryClient.setQueryData(key, current => {
    if (!current?.pages?.length) return { pageParams: [0], pages: [{ list: [message], hasMore: false, oldestId: message.id || 0 }] }
    const pages = current.pages.map(p => ({ ...p, list: [...p.list] }))
    for (const p of pages) {
      const i = p.list.findIndex(m => (message.id && m.id === message.id) || (message.clientId && m.clientId === message.clientId))
      if (i !== -1) { p.list[i] = { ...p.list[i], ...message, pending: false, failed: false }; return { ...current, pages } }
    }
    pages[0].list = [...pages[0].list, message].sort((a, b) => new Date(a.createdDate) - new Date(b.createdDate))
    return { ...current, pages }
  })
}

function patchMessages(queryClient, userId, patientId, predicate, patch) {
  queryClient.setQueryData(chatKeys.messages(userId, patientId), current =>
    current?.pages ? { ...current, pages: current.pages.map(p => ({ ...p, list: p.list.map(m => (predicate(m) ? { ...m, ...patch } : m)) })) } : current
  )
}

function patchAllThreadsOfUser(queryClient, userId, predicate, patch) {
  for (const q of queryClient.getQueryCache().findAll({ queryKey: ['messages', Number(userId)] })) {
    const [, u, p] = q.queryKey
    patchMessages(queryClient, u, p, predicate, patch)
  }
}

/** Bump / create the sidebar row for one thread and move it to the top. */
function bumpThread(queryClient, { userId, patientId = 0, text, date, sentByMe, unreadDelta = 0, resetUnread = false, userName, patientName }) {
  for (const q of queryClient.getQueryCache().findAll({ queryKey: chatKeys.threads })) queryClient.setQueryData(q.queryKey, (current = []) => {
    const key = threadKey(userId, patientId)
    const list = Array.isArray(current) ? current : []
    const i = list.findIndex(t => t.key === key)
    const base = i === -1 ? { key, userId: num(userId), patientId: num(patientId), userName: userName || '', patientName: patientName || '', unreadCount: 0 } : list[i]
    const row = {
      ...base,
      userName: base.userName || userName || '',
      patientName: base.patientName || patientName || '',
      ...(text !== undefined ? { lastMessage: text } : {}),
      ...(date !== undefined ? { lastMessageDate: date } : {}),
      ...(sentByMe !== undefined ? { isLastMessageSentByMe: sentByMe } : {}),
      unreadCount: resetUnread ? 0 : Math.max(0, (num(base.unreadCount)) + unreadDelta)
    }
    return [row, ...(i === -1 ? list : list.filter((_, j) => j !== i))]
  })
}

/** Mark a thread read locally (the server marks on GetMessages). */
export function useMarkThreadRead() {
  const queryClient = useQueryClient()
  return useCallback((userId, patientId = 0) => bumpThread(queryClient, { userId, patientId, resetUnread: true }), [queryClient])
}

/* ───────────────────────────── mutations ──────────────────────────── */
export function useSendMessage(currentUserId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, patientId, messageText }) => supportApi.sendMessage(userId, messageText, patientId),
    onMutate: async ({ userId, patientId = 0, messageText, userName, patientName }) => {
      const clientId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const optimistic = normalizeMessage({ id: 0, senderId: currentUserId, receiverId: userId, messageText, patientId, patientName, createdDate: new Date().toISOString(), pending: true, clientId })
      upsertMessage(queryClient, userId, patientId, optimistic)
      bumpThread(queryClient, { userId, patientId, text: messageText, date: optimistic.createdDate, sentByMe: true, userName, patientName })
      return { clientId }
    },
    onSuccess: (response, { userId, patientId = 0 }, ctx) => {
      const saved = normalizeMessage(response?.data ?? response)
      if (saved?.id) {
        upsertMessage(queryClient, userId, patientId, { ...saved, patientId: saved.patientId || patientId, clientId: ctx.clientId })
        if (saved.patientName) bumpThread(queryClient, { userId, patientId, patientName: saved.patientName })
      }
      else patchMessages(queryClient, userId, patientId, m => m.clientId === ctx.clientId, { pending: false })
    },
    onError: (error, { userId, patientId = 0 }, ctx) => {
      patchMessages(queryClient, userId, patientId, m => m.clientId === ctx?.clientId, { pending: false, failed: true })
      notify.error(error?.serverMessage || error?.message || 'The message could not be sent.')
    }
  })
}

export function useDeleteMessage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id }) => supportApi.deleteMessage(id),
    onMutate: ({ id, userId, patientId = 0 }) => {
      const previous = queryClient.getQueryData(chatKeys.messages(userId, patientId))
      patchMessages(queryClient, userId, patientId, m => m.id === id, { isDeleted: true })
      return { previous }
    },
    onError: (error, { userId, patientId = 0 }, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(chatKeys.messages(userId, patientId), ctx.previous)
      notify.error(error?.serverMessage || 'The message could not be deleted.')
    }
  })
}

/* ───────────────────────────── realtime ───────────────────────────── */
const ids = v => (Array.isArray(v) ? v : v == null ? [] : [v]).map(Number).filter(Boolean)

/**
 * Hub events → cache, routed by (colleague, patient):
 *   ReceiveMessage  full message incl. patientId / patientName / senderName
 *   MessagesRead    { readerId|receiverId, senderId, patientId?, messageIds? }
 *   MessageDeleted  { id|messageId, senderId?, receiverId?, patientId? }
 * `onIncoming(message, thread, isOpen)` lets the page toast / scroll.
 */
export function useSupportRealtime({ currentUserId, openKey, onIncoming }) {
  const queryClient = useQueryClient()
  const openRef = useRef(openKey); openRef.current = openKey
  const incomingRef = useRef(onIncoming); incomingRef.current = onIncoming
  const seenRef = useRef(new Map())

  useRealtimeEvent(MESSAGE_EVENTS.RECEIVED, payload => {
    const message = normalizeMessage(payload?.message ?? payload)
    if (!message?.id) return
    const now = Date.now()
    if (now - (seenRef.current.get(message.id) || 0) < 10_000) return
    seenRef.current.set(message.id, now)
    if (seenRef.current.size > 200) for (const [k, t] of seenRef.current) if (now - t > 60_000) seenRef.current.delete(k)

    const me = num(currentUserId)
    const sentByMe = message.senderId === me
    const userId = sentByMe ? message.receiverId : message.senderId
    if (!userId) return
    const patientId = message.patientId
    const key = threadKey(userId, patientId)
    const isOpen = openRef.current === key

    upsertMessage(queryClient, userId, patientId, message)
    bumpThread(queryClient, {
      userId, patientId, text: message.messageText, date: message.createdDate, sentByMe,
      unreadDelta: !sentByMe && !isOpen ? 1 : 0,
      userName: sentByMe ? '' : (message.senderName || payload?.senderName || payload?.SenderName || ''),
      patientName: message.patientName
    })
    if (!sentByMe) {
      if (isOpen) queryClient.invalidateQueries({ queryKey: chatKeys.messages(userId, patientId), refetchType: 'active' })
      incomingRef.current?.(message, { key, userId, patientId, userName: message.senderName, patientName: message.patientName }, isOpen)
    }
  })

  useRealtimeEvent(MESSAGE_EVENTS.READ, payload => {
    const me = num(currentUserId)
    const reader = num(payload?.readerId ?? payload?.ReaderId ?? payload?.receiverId ?? payload?.ReceiverId ?? payload?.userId ?? payload?.UserId)
    const sender = num(payload?.senderId ?? payload?.SenderId)
    const patientId = payload?.patientId ?? payload?.PatientId
    const messageIds = ids(payload?.messageIds ?? payload?.MessageIds ?? payload?.ids ?? payload?.id)
    const readDate = payload?.readDate ?? payload?.ReadDate ?? new Date().toISOString()
    const other = reader && reader !== me ? reader : sender && sender !== me ? sender : 0
    if (!other) return
    const match = m => !messageIds.length || messageIds.includes(m.id)
    const apply = (pred, patch) => (patientId == null ? patchAllThreadsOfUser(queryClient, other, pred, patch) : patchMessages(queryClient, other, num(patientId), pred, patch))
    if (reader === me) { apply(m => m.senderId === other && match(m), { isRead: true, readDate }); if (patientId != null) bumpThread(queryClient, { userId: other, patientId: num(patientId), resetUnread: true }) }
    else apply(m => m.senderId === me && match(m), { isRead: true, readDate })
  })

  useRealtimeEvent(MESSAGE_EVENTS.DELETED, payload => {
    const me = num(currentUserId)
    const id = num(payload?.id ?? payload?.messageId ?? payload?.MessageId ?? payload)
    if (!id) return
    const senderId = num(payload?.senderId ?? payload?.SenderId), receiverId = num(payload?.receiverId ?? payload?.ReceiverId)
    const other = senderId && senderId !== me ? senderId : receiverId && receiverId !== me ? receiverId : 0
    const targets = other ? queryClient.getQueryCache().findAll({ queryKey: ['messages', other] }) : queryClient.getQueryCache().findAll({ queryKey: ['messages'] })
    for (const q of targets) {
      const [, u, p] = q.queryKey
      patchMessages(queryClient, u, p, m => m.id === id, { isDeleted: true, messageText: '' })
    }
  })
}

/** Keeps the thread pinned to the bottom unless the user scrolled up. */
export function useStickyScroll(ref, deps) {
  const stuckRef = useRef(true)
  const onScroll = useCallback(() => { const el = ref.current; if (el) stuckRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }, [ref])
  useEffect(() => { const el = ref.current; if (el && stuckRef.current) el.scrollTop = el.scrollHeight }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  const scrollToBottom = useCallback(() => { const el = ref.current; if (el) { el.scrollTop = el.scrollHeight; stuckRef.current = true } }, [ref])
  return { onScroll, scrollToBottom, isStuck: () => stuckRef.current }
}
