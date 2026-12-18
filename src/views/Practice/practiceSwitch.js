import { authApi } from '../../services/authApi'
import { refreshAccessToken } from '../../services/tokenRefresh'
import { readSwitchToken } from './practiceHelpers'

const hardReload = () => {
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload()
  }
}

export async function switchPracticeAndReload(practiceId, options = {}) {
  const {
    call,
    store,
    clearCache = () => {},
    reload = hardReload,
    refresh = refreshAccessToken,
    signal
  } = options

  /*
   * switchPractice answers the SAME shape as login, just nested one level:
   *   { auth: { accessToken, expiresAt, user }, right: { Patient_view, … } }
   * Re-shape it to the login payload authStorage already understands so the
   * new token, the user (new defaultPracticeId) AND the practice's rights all
   * replace the previous practice's. Falling back to the bare token keeps the
   * old behaviour when the server only sent a token (or refresh() was used).
   */
  const toSessionPayload = (token, raw) => {
    const auth = raw && typeof raw === 'object' ? raw.auth || raw.Auth || raw.data?.auth || null : null
    const rights = raw && typeof raw === 'object' ? raw.right || raw.rights || raw.data?.right || null : null
    if (!auth && !rights) return { Auth: token }
    return {
      user: {
        accessToken: token,
        expiresAt: auth?.expiresAt || raw.expiresAt || null,
        ...(auth?.user && typeof auth.user === 'object' ? { user: auth.user } : {})
      },
      ...(rights && typeof rights === 'object' ? { right: rights } : {}),
      ...(raw.csrfToken ? { csrfToken: raw.csrfToken } : {})
    }
  }

  const storeToken =
    store ||
    ((token, raw) =>
      typeof authApi.applyPracticeSwitchToken === 'function' ? authApi.applyPracticeSwitchToken(toSessionPayload(token, raw)) : false)

  const callSwitch = call || (await import('./practiceApi')).practiceApi.switchPractice

  let payload
  try {
    payload = await callSwitch(practiceId, signal)
  } catch (error) {
    /* The server refused (e.g. "User role not found. Please contact
       Administrator"). Nothing is stored, nothing reloads — the caller shows
       `message` and the user stays on the practice they were on. */
    return {
      ok: false,
      token: '',
      reason: error?.status === 401 ? 'expired' : 'rejected',
      message: error?.serverMessage || error?.message || ''
    }
  }

  let token = readSwitchToken(payload)

  if (!token) {
    /* A 200 whose body is a plain message string is a business rejection too —
       never fall back to a token refresh + reload for it. */
    const text = typeof payload === 'string' ? payload.trim() : ''
    if (text) return { ok: false, token: '', reason: 'rejected', message: text }
    try {
      token = await refresh()
    } catch {
      token = ''
    }
  }

  if (!token) {

    return { ok: false, token: '', reason: 'no-token', message: '' }
  }

  const stored = storeToken(token, payload)

  if (!stored) return { ok: false, token, reason: 'store-failed' }

  clearCache()
  reload()

  return { ok: true, token, reason: 'switched' }
}

export default switchPracticeAndReload
