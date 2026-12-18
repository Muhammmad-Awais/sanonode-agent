import { useCallback, useEffect, useMemo, useState } from 'react'
import { authService } from '../../../services/authService'
import { authStorage } from '../../../services/authStorage'

/**
 * Minimum password length enforced client-side before submit.
 * Confirmed at 8 per Security Officer sign-off (see Company Project Rules §5).
 */
export const PASSWORD_MIN = 8

/** The live checklist under the new-password field. */
export function evaluateRules({ currentPassword, newPassword, confirmPassword }) {
  return {
    length: String(newPassword || '').length >= PASSWORD_MIN,
    differs: String(newPassword || '').length > 0 && newPassword !== currentPassword,
    matches: String(confirmPassword || '').length > 0 && newPassword === confirmPassword
  }
}

/**
 * Which field the server's sentence is about.
 */
export function fieldForMessage(message) {
  const text = String(message || '').toLowerCase()
  if (!text) return ''
  if (text.includes('current password') || text.includes('old password') || text.includes('incorrect password')) {
    return 'currentPassword'
  }
  if (text.includes('user not found') || text.includes('user name') || text.includes('username')) {
    return 'userName'
  }
  if (text.includes('password')) return 'newPassword'
  return ''
}

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' }

const EMPTY_REVEAL = { currentPassword: false, newPassword: false, confirmPassword: false }

/**
 * @param {object} options
 * @param {string} [options.userName] the signed-in user's login name
 * Password changes always request logout and clear the local session. They
 * never automatically authenticate with the new password. Server-side session
 * revocation must be enforced by the backend; the current logout API cannot
 * prove revocation merely by resolving.
 * @param {(payload: object, doneState: object) => void} [options.onSuccess]
 */
export function useChangePassword({
  userName = '',
  onSuccess
} = {}) {
  const [values, setValues] = useState(() => ({ ...EMPTY, userName: userName || '' }))
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState('')
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(null)
  const [reveal, setReveal] = useState(() => ({ ...EMPTY_REVEAL }))

  /* Adopt a late-arriving prefilled userName only when the box is still blank. */
  useEffect(() => {
    const clean = String(userName || '').trim()
    if (!clean) return
    setValues(current => (current.userName ? current : { ...current, userName: clean }))
  }, [userName])

  const rules = useMemo(() => evaluateRules(values), [values])

  const setField = useCallback((name, value) => {
    setValues(current => (current[name] === value ? current : { ...current, [name]: value }))
    setErrors(current => (current[name] ? { ...current, [name]: '' } : current))
    setBanner('')
  }, [])

  const toggleReveal = useCallback(name => {
    setReveal(current => ({ ...current, [name]: !current[name] }))
  }, [])

  /** Clear the form — used by Cancel and by "Change it again" after a success. */
  const reset = useCallback(() => {
    setValues(current => ({ ...EMPTY, userName: current.userName || userName || '' }))
    setErrors({})
    setBanner('')
    setDone(null)
    setReveal({ ...EMPTY_REVEAL })
  }, [userName])

  const validate = useCallback(() => {
    const next = {}

    if (!String(values.userName || '').trim()) next.userName = 'Enter your username first.'
    if (!values.currentPassword) next.currentPassword = 'Enter your current password.'

    if (!values.newPassword) next.newPassword = 'Choose a new password.'
    else if (values.newPassword.length < PASSWORD_MIN) {
      next.newPassword = `Use at least ${PASSWORD_MIN} characters.`
    } else if (values.newPassword === values.currentPassword) {
      next.newPassword = 'Choose a password that is different from your current one.'
    }

    if (!values.confirmPassword) next.confirmPassword = 'Re-enter the new password.'
    else if (values.newPassword !== values.confirmPassword) {
      next.confirmPassword = 'The passwords do not match.'
    }

    return next
  }, [values])

  const submit = useCallback(
    async event => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault()
      if (pending) return

      const nextErrors = validate()
      setBanner('')
      setErrors(nextErrors)
      if (Object.keys(nextErrors).length) return

      const cleanUserName = String(values.userName || '').trim()
      const currentPassword = values.currentPassword
      const newPassword = values.newPassword

      setPending(true)
      try {
        const payload = await authService.resetPassword({
          userName: cleanUserName,
          currentPassword,
          newPassword
        })

        // The documented reset contract requires explicit success.
        if (payload?.success !== true) {
          throw new Error('The server did not confirm the password change. Please try again.')
        }

        setValues(current => ({ ...current, ...EMPTY }))
        setReveal({ ...EMPTY_REVEAL })

        // Request server logout; always drop local credentials even on failure.
        // Resolving this call is NOT proof of backend session revocation.
        try {
          await authService.logout()
        } catch {
          // Stay signed out locally; never fall back to automatic login.
        } finally {
          authStorage.clearSession()
        }

        const doneState = {
          message: 'Your password has been updated. Sign in with your new password.',
          userName: cleanUserName,
          requiresSignIn: true
        }
        setDone(doneState)
        if (typeof onSuccess === 'function') onSuccess(payload, doneState)
      } catch (error) {
        const message =
          (error && typeof error.message === 'string' && error.message) ||
          'Something went wrong. Please try again.'

        const isTransport = !error || typeof error.status !== 'number' || error.status === 0 || error.status >= 500
        const field = isTransport ? '' : fieldForMessage(message)

        if (field) setErrors({ [field]: message })
        else setBanner(message)
      } finally {
        setPending(false)
      }
    },
    [onSuccess, pending, validate, values]
  )

  return {
    values,
    errors,
    banner,
    pending,
    done,
    reveal,
    rules,
    setField,
    toggleReveal,
    submit,
    reset
  }
}

export default useChangePassword
