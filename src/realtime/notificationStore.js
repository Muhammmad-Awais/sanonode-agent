import { useSyncExternalStore } from 'react'

/**
 * notificationStore — the in-app notification centre (bell dropdown).
 * ============================================================================
 * A tiny external store (no extra dependency): realtime handlers `push()`
 * items, the bell reads them with `useNotifications()`. Capped at MAX so a
 * chatty day cannot grow memory without bound. Nothing is persisted — these
 * are transient prompts; the record of truth is the API.
 *
 * Item: { id, kind, title, message, at (ISO), read, href?, meta? }
 * ============================================================================
 */

const MAX = 50
let items = []
const listeners = new Set()

const emit = () => listeners.forEach(listener => listener())

export const notificationStore = {
  push(item) {
    const entry = {
      id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: item.kind || 'info', // info | success | warning | danger
      title: item.title || '',
      message: item.message || '',
      at: item.at || new Date().toISOString(),
      read: false,
      href: item.href || '',
      meta: item.meta || null
    }
    // De-duplicate a replayed event (same id) by replacing it.
    items = [entry, ...items.filter(existing => existing.id !== entry.id)].slice(0, MAX)
    emit()
    return entry
  },
  markRead(id) {
    items = items.map(item => (item.id === id ? { ...item, read: true } : item))
    emit()
  },
  markAllRead() {
    if (!items.some(item => !item.read)) return
    items = items.map(item => ({ ...item, read: true }))
    emit()
  },
  clear() {
    items = []
    emit()
  },
  getSnapshot: () => items,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}

export function useNotifications() {
  const list = useSyncExternalStore(notificationStore.subscribe, notificationStore.getSnapshot, notificationStore.getSnapshot)
  const unread = list.reduce((count, item) => count + (item.read ? 0 : 1), 0)
  return { items: list, unread, markRead: notificationStore.markRead, markAllRead: notificationStore.markAllRead, clear: notificationStore.clear }
}
