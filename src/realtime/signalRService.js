import * as signalR from '@microsoft/signalr'

import { authStorage } from '../services/authStorage'
import { getApiBase } from '../services/apiConfig'

/** Hub lives on the API host, not behind the Vite proxy. */
const DEFAULT_API_ORIGIN = 'https://sanonodeapis.devforhealth.com'
const DEFAULT_HUB_PATH = '/hubs/dashboard'
import { HUB_EVENTS } from './events'

/**
 * signalRService — ONE hub connection for the whole app (singleton).
 * ============================================================================
 * Same shape as the service that already runs in production elsewhere, adapted
 * to this codebase:
 *
 *   • token / CSRF come from services/authStorage (memory session), not a store
 *   • hub URL is derived from the SAME base the REST calls use (apiConfig), with
 *     `/api` stripped and https forced → https://sanonodeapis.devforhealth.com/hubs/dashboard
 *     Override with VITE_SIGNALR_HUB_URL (full URL) or VITE_SIGNALR_HUB_PATH.
 *   • every server event is registered ONCE here (HUB_EVENTS) and fanned out to
 *     React subscribers through `on/off` — components never touch the connection.
 *   • automatic reconnect with backoff; groups are re-joined after a reconnect.
 *   • `subscribe(event, cb)` returns an unsubscribe function (for useEffect).
 *
 * Scaling: a new realtime feature = add its event names to events.js and a
 * handler under realtime/handlers. Nothing here changes.
 * ============================================================================
 */

const RECONNECT_DELAYS_MS = [0, 2_000, 5_000, 10_000, 30_000]

export const ConnectionStatus = Object.freeze({
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  RECONNECTING: 'reconnecting'
})

const log = {
  info: (...args) => import.meta.env.DEV && console.info('[SignalR]', ...args),
  warn: (...args) => console.warn('[SignalR]', ...args),
  error: (...args) => console.error('[SignalR]', ...args)
}

/** Base64url JWT payload → object (no verification — only used for group names). */
function decodeJwtPayload(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    )
    return JSON.parse(json)
  } catch {
    return null
  }
}

class SignalRService {
  constructor() {
    this.connection = null
    this.isStarting = false
    this.startPromise = null
    /** eventName(lower) -> Set<callback> */
    this.subscribers = new Map()
    /** status listeners (for the provider / a status pill) */
    this.statusListeners = new Set()
    this.status = ConnectionStatus.DISCONNECTED
  }

  /* ── url ─────────────────────────────────────────────────────────────── */

  getHubUrl() {
    const path = import.meta.env.VITE_SIGNALR_HUB_PATH || DEFAULT_HUB_PATH
    const isAbsolute = value => /^https?:\/\//i.test(String(value || ''))

    // 1. explicit hub URL. Absolute → used as-is. Relative ('/hubs/dashboard')
    //    is honoured ONLY in dev, where vite.config.js proxies /hubs to the API
    //    (same-origin ⇒ no CORS preflight). In a build a relative hub URL is a
    //    mistake, so it is ignored and the known host is used instead.
    const explicit = import.meta.env.VITE_SIGNALR_HUB_URL
    if (isAbsolute(explicit)) return explicit
    if (import.meta.env.DEV && explicit && explicit.startsWith('/')) return explicit

    // 2. an ABSOLUTE API base (never '/api' — that is the Vite proxy and has
    //    no host, which is how a negotiate ends up on localhost:5173 → 404)
    let base = ''
    try {
      base = getApiBase()
    } catch {
      base = ''
    }
    if (!isAbsolute(base)) base = ''
    for (const key of ['VITE_API_URL', 'VITE_API_BASE_URL', 'NEXT_PUBLIC_API_BASE_URL']) {
      if (base) break
      if (isAbsolute(import.meta.env[key])) base = import.meta.env[key]
    }

    // 3. the known API host
    if (!base) base = DEFAULT_API_ORIGIN

    const origin = new URL(base).origin.replace(/^http:\/\//i, 'https://')
    return `${origin}${path.startsWith('/') ? path : `/${path}`}`
  }

  /* ── groups ──────────────────────────────────────────────────────────── */

  getUserGroupIds() {
    const payload = decodeJwtPayload(authStorage.getAccessToken())
    const user = authStorage.getUser()
    const groups = new Set()

    const providerId = payload?.ProviderId ?? payload?.providerId
    if (providerId && String(providerId) !== '0') groups.add(`user-${providerId}`)

    const userId = payload?.Id ?? payload?.id ?? payload?.sub ?? user?.id
    if (userId) groups.add(`user-${userId}`)

    const practiceId = payload?.PracticeId ?? payload?.practiceId ?? user?.defaultPracticeId
    if (practiceId && String(practiceId) !== '0') groups.add(`practice-${practiceId}`)

    return [...groups]
  }

  async joinGroups() {
    if (this.connection?.state !== signalR.HubConnectionState.Connected) return
    for (const groupName of this.getUserGroupIds()) {
      // Different hubs name the join method differently; first one that exists wins.
      for (const method of ['JoinGroup', 'JoinUserGroup', 'AddToGroup']) {
        try {
          await this.connection.invoke(method, groupName)
          log.info(`joined ${groupName} via ${method}`)
          break
        } catch {
          /* try the next method name */
        }
      }
    }
  }

  /* ── status ──────────────────────────────────────────────────────────── */

  setStatus(next) {
    if (this.status === next) return
    this.status = next
    this.statusListeners.forEach(listener => {
      try {
        listener(next)
      } catch (error) {
        log.error('status listener failed', error)
      }
    })
  }

  onStatus(listener) {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  }

  /* ── dispatch ────────────────────────────────────────────────────────── */

  emit(eventName, data) {
    const key = String(eventName).toLowerCase()
    const callbacks = this.subscribers.get(key)
    if (!callbacks?.size) return
    callbacks.forEach(cb => {
      try {
        cb(data, eventName)
      } catch (error) {
        log.error(`listener for "${eventName}" threw`, error)
      }
    })
  }

  on(eventName, callback) {
    const key = String(eventName).toLowerCase()
    if (!this.subscribers.has(key)) this.subscribers.set(key, new Set())
    this.subscribers.get(key).add(callback)
  }

  off(eventName, callback) {
    const key = String(eventName).toLowerCase()
    const set = this.subscribers.get(key)
    if (!set) return
    set.delete(callback)
    if (!set.size) this.subscribers.delete(key)
  }

  /** `useEffect`-friendly: returns the cleanup. */
  subscribe(eventName, callback) {
    this.on(eventName, callback)
    return () => this.off(eventName, callback)
  }

  /* ── lifecycle ───────────────────────────────────────────────────────── */

  async start() {
    if (this.connection?.state === signalR.HubConnectionState.Connected) return this.connection
    if (this.startPromise) return this.startPromise

    this.startPromise = this.#start().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  async #start() {
    if (!authStorage.getAccessToken()) {
      log.info('no session — not connecting')
      return null
    }

    this.isStarting = true
    this.setStatus(ConnectionStatus.CONNECTING)

    try {
      const hubUrl = this.getHubUrl()
      log.info('connecting to', hubUrl)

      this.connection = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl, {
          accessTokenFactory: () => authStorage.getAccessToken() || '',
          withCredentials: true,
          transport:
            signalR.HttpTransportType.WebSockets |
            signalR.HttpTransportType.ServerSentEvents |
            signalR.HttpTransportType.LongPolling,
          headers: { 'X-CSRF-Token': authStorage.getCsrfToken() || '' }
        })
        .withAutomaticReconnect(RECONNECT_DELAYS_MS)
        .configureLogging(import.meta.env.DEV ? signalR.LogLevel.Information : signalR.LogLevel.Warning)
        .build()

      // Master handlers: every known event (and its casing variants) → emit().
      // SignalR matches method names case-insensitively, so register each
      // distinct lower-cased name ONCE — otherwise one push fires twice.
      const seen = new Set()
      for (const name of HUB_EVENTS) {
        const key = String(name).toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        this.connection.on(name, payload => {
          // Always logged (not DEV-only): proves the hub actually delivered it.
          console.log(`%c[SignalR] ⬇ received "${name}"`, 'color:#06c;font-weight:bold', payload)
          this.emit(name, payload)
        })
      }

      this.connection.onreconnecting(error => {
        log.warn('reconnecting…', error?.message)
        this.setStatus(ConnectionStatus.RECONNECTING)
      })
      this.connection.onreconnected(async () => {
        log.info('reconnected')
        this.setStatus(ConnectionStatus.CONNECTED)
        await this.joinGroups()
        this.emit('__reconnected', null)
      })
      this.connection.onclose(error => {
        log.warn('closed', error?.message || '')
        this.connection = null
        this.setStatus(ConnectionStatus.DISCONNECTED)
      })

      await this.connection.start()
      this.setStatus(ConnectionStatus.CONNECTED)
      log.info('connected ✅')

      await this.joinGroups()
      return this.connection
    } catch (error) {
      log.error('connection failed', error)
      this.connection = null
      this.setStatus(ConnectionStatus.DISCONNECTED)
      return null
    } finally {
      this.isStarting = false
    }
  }

  async stop() {
    const connection = this.connection
    this.connection = null
    if (connection) {
      try {
        await connection.stop()
      } catch {
        /* already closed */
      }
    }
    this.setStatus(ConnectionStatus.DISCONNECTED)
  }

  /** Call a hub method (e.g. a future "MarkRead"). */
  invoke(method, ...args) {
    if (this.connection?.state !== signalR.HubConnectionState.Connected) {
      return Promise.reject(new Error('SignalR is not connected.'))
    }
    return this.connection.invoke(method, ...args)
  }

  get isConnected() {
    return this.connection?.state === signalR.HubConnectionState.Connected
  }
}

const signalRService = new SignalRService()
export default signalRService
