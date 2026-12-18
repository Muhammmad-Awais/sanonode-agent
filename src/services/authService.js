/**
 * authService.js — the thin façade the screens already import.
 * ============================================================================
 * COPY TO:  src/services/authService.js   (replaces the current file)
 *
 * Login.jsx calls `authService.login({ email, password })` and
 * `authService.logout()`. Keeping that shape means the login screen needs no
 * rewrite — the work happens one layer down, in authApi.js (the calls) and
 * authStorage.js (where the session lives).
 *
 * Rule for this file: it contains no fetch, no token handling and no state. If
 * you find yourself adding logic here, it belongs in authApi.js.
 * ============================================================================
 */
import { authStorage } from './authStorage'
import { authApi } from './authApi'

export const authService = {
  /**
   * Sign in. Resolves with the public snapshot ({ user, rights, … }) and no
   * token; rejects with an AuthError whose `message` is safe to show.
   */
  login(credentials) {
    return authApi.login(credentials)
  },

  /** Revoke the refresh session on the server, then clear everything locally. */
  logout() {
    return authApi.logout()
  },

  /** Renew the access token. Safe to call concurrently — it de-duplicates. */
  refresh() {
    return authApi.refresh()
  },

  /* ── password recovery (see authApi.js for the contract) ────────────── */

  /** Step 1 — email a one-time code to the account's registered address. */
  sendOtp(payload) {
    return authApi.sendOtp(payload)
  },

  /** Step 2 — check the code. The server keeps the “verified” flag. */
  verifyOtp(payload) {
    return authApi.verifyOtp(payload)
  },

  /** Step 3 — set the new password. The OTP is not resent. */
  resetForgotPassword(payload) {
    return authApi.resetForgotPassword(payload)
  },

  /* ── password change while signed in ──────────────────────────────── */

  /**
   * Change the password of the user who is signed in RIGHT NOW.
   * The current password is verified by the server; the session is not
   * touched by this client — the guard signs out on a real 401.
   */
  resetPassword(payload) {
    return authApi.resetPassword(payload)
  },

  /** The `right` map from login. */
  getRights() {
    return authStorage.getRights()
  },

  /** One right by the API's own spelling. Never throws. */
  hasRight(key) {
    return authStorage.hasRight(key)
  },

  /** { user, rights, isAuthenticated, expiresAt } — no token. */
  getSnapshot() {
    return authStorage.getSnapshot()
  },

  /** Subscribe to sign-in / sign-out. Returns an unsubscribe function. */
  subscribe(listener) {
    return authStorage.subscribe(listener)
  }
}

export default authService
