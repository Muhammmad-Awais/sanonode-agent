import { useEffect, useRef, useState } from 'react'
import { Button, Form } from 'react-bootstrap'
import { AlertCircle, ArrowLeft, Check, Eye, EyeOff, Key, Lock, Mail, RefreshCw } from 'react-feather'

import { authService } from '../../../../services/authService'
import './forgot-password.css'

const OTP_LENGTH = 6
const RESEND_SECONDS = 60
const PASSWORD_MIN = 8
const USERNAME_MAX = 120

const STEP_INDEX = { username: 1, otp: 2, password: 3, done: 4 }

const COPY = {
  username: {
    title: 'Forgot your password?',
    sub: 'Enter your username and we will send a one-time code to the email address registered on the account.'
  },
  otp: {
    title: 'Verify your code',
    sub: 'Enter the 6-digit code we emailed you. It can only be used once.'
  },
  password: {
    title: 'Set a new password',
    sub: 'Choose a new password for your account. You will sign in with it next time.'
  },
  done: {
    title: 'Password updated',
    sub: 'Your password has been changed. You can now sign in with the new one.'
  }
}

export default function ForgotPasswordFlow({ initialUserName = '', onBack, onDone }) {
  const [step, setStep] = useState('username')
  const [userName, setUserName] = useState(() => String(initialUserName || '').trim())
  const [otp, setOtp] = useState(() => Array(OTP_LENGTH).fill(''))
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [reveal, setReveal] = useState(false)
  const [errors, setErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [banner, setBanner] = useState('')
  const [busy, setBusy] = useState(false)
  const [resendIn, setResendIn] = useState(0)

  const otpRefs = useRef([])
  const passwordRef = useRef(null)
  const verifySentFor = useRef('')

  useEffect(() => {
    if (resendIn <= 0) return undefined
    const timer = setTimeout(() => setResendIn(seconds => Math.max(0, seconds - 1)), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  useEffect(() => {
    if (step === 'otp') {
      const timer = setTimeout(() => otpRefs.current[0]?.focus(), 60)
      return () => clearTimeout(timer)
    }
    if (step === 'password') {
      const timer = setTimeout(() => passwordRef.current?.focus(), 60)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [step])

  const placeError = (field, error) => {
    const message = error?.message || 'Something went wrong. Please try again.'
    if (error?.status === 0) {
      setBanner(message)
      return
    }
    setErrors(current => ({ ...current, [field]: message }))
  }

  const sendCode = async (event) => {
    event?.preventDefault?.()
    if (busy) return

    const name = userName.trim()
    const found = {}
    if (!name) found.userName = 'Enter your username.'
    else if (/\s/.test(name)) found.userName = 'A username cannot contain spaces.'
    else if (name.length > USERNAME_MAX) found.userName = `Keep the username under ${USERNAME_MAX} characters.`

    setErrors(found)
    setBanner('')
    setNotice('')
    if (Object.keys(found).length) return

    setBusy(true)
    try {
      const result = await authService.sendOtp({ userName: name })
      setUserName(name)
      setOtp(Array(OTP_LENGTH).fill(''))
      verifySentFor.current = ''
      setNotice(result?.message || 'We sent a 6-digit code to the email address registered on the account.')
      setResendIn(RESEND_SECONDS)
      setStep('otp')
    } catch (error) {
      placeError('userName', error)
    } finally {
      setBusy(false)
    }
  }

  const verifyCode = async (codeOverride) => {
    if (busy) return
    const code = String(codeOverride ?? otp.join('')).replace(/\D/g, '')

    if (code.length !== OTP_LENGTH) {
      setErrors({ otp: `Enter all ${OTP_LENGTH} digits of the code.` })
      return
    }

    setErrors({})
    setBanner('')
    setBusy(true)
    try {
      await authService.verifyOtp({ userName, otp: code })
      setNotice('')
      setStep('password')
    } catch (error) {
      verifySentFor.current = code
      placeError('otp', error)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (step !== 'otp' || busy) return
    const code = otp.join('')
    if (code.length !== OTP_LENGTH || !/^\d+$/.test(code)) return
    if (verifySentFor.current === code) return
    verifySentFor.current = code
    verifyCode(code)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp, step, busy])

  const resend = async () => {
    if (busy || resendIn > 0) return
    setErrors({})
    setBanner('')
    setBusy(true)
    try {
      const result = await authService.sendOtp({ userName })
      setOtp(Array(OTP_LENGTH).fill(''))
      verifySentFor.current = ''
      setNotice(result?.message || 'We sent a new code.')
      setResendIn(RESEND_SECONDS)
      otpRefs.current[0]?.focus()
    } catch (error) {
      placeError('otp', error)
    } finally {
      setBusy(false)
    }
  }

  const setDigit = (index, raw) => {
    const digits = String(raw ?? '').replace(/\D/g, '')
    if (!digits) {
      setOtp(current => {
        const next = [...current]
        next[index] = ''
        return next
      })
      return
    }

    setOtp(current => {
      const next = [...current]
      for (let offset = 0; offset < digits.length && index + offset < OTP_LENGTH; offset += 1) {
        next[index + offset] = digits[offset]
      }
      return next
    })

    const target = Math.min(index + digits.length, OTP_LENGTH - 1)
    otpRefs.current[target]?.focus()
    otpRefs.current[target]?.select?.()
  }

  const onDigitKeyDown = (index, event) => {
    if (event.key === 'Backspace' && !otp[index] && index > 0) {
      event.preventDefault()
      setOtp(current => {
        const next = [...current]
        next[index - 1] = ''
        return next
      })
      otpRefs.current[index - 1]?.focus()
      return
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      otpRefs.current[index - 1]?.focus()
    }
    if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      event.preventDefault()
      otpRefs.current[index + 1]?.focus()
    }
  }

  const onPaste = (event) => {
    const digits = String(event.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, OTP_LENGTH)
    if (!digits) return
    event.preventDefault()
    setOtp(() => {
      const next = Array(OTP_LENGTH).fill('')
      for (let i = 0; i < digits.length; i += 1) next[i] = digits[i]
      return next
    })
    otpRefs.current[Math.min(digits.length, OTP_LENGTH - 1)]?.focus()
  }

  const savePassword = async (event) => {
    event?.preventDefault?.()
    if (busy) return

    const found = {}
    if (!newPassword) found.newPassword = 'Enter a new password.'
    else if (newPassword.length < PASSWORD_MIN) found.newPassword = `Use at least ${PASSWORD_MIN} characters.`

    if (!confirmPassword) found.confirmPassword = 'Re-enter the new password.'
    else if (confirmPassword !== newPassword) found.confirmPassword = 'The two passwords do not match.'

    setErrors(found)
    setBanner('')
    if (Object.keys(found).length) return

    setBusy(true)
    try {
      await authService.resetForgotPassword({ userName, newPassword })
      setNewPassword('')
      setConfirmPassword('')
      setStep('done')
    } catch (error) {
      placeError('newPassword', error)
    } finally {
      setBusy(false)
    }
  }

  const fieldError = (name) => {
    if (!errors[name]) return null
    return (
      <p className="fp__error" id={`fp-${name}-error`} role="alert">
        <AlertCircle size={13} aria-hidden="true" />
        <span>{errors[name]}</span>
      </p>
    )
  }

  const copy = COPY[step]
  const stepNumber = STEP_INDEX[step]

  const icon = {
    username: <Mail size={20} aria-hidden="true" />,
    otp: <Key size={20} aria-hidden="true" />,
    password: <Lock size={20} aria-hidden="true" />,
    done: <Check size={22} aria-hidden="true" />
  }[step]

  return (
    <div className="fp w-100">
      <ol className={`fp__steps${step === 'done' ? ' is-done' : ''}`} aria-label="Password reset progress">
        {[1, 2, 3].map(index => (
          <li
            key={index}
            className={`fp__step${stepNumber === index ? ' is-current' : ''}${stepNumber > index ? ' is-past' : ''}`}
          >
            <span className="visually-hidden">
              {stepNumber === index ? `Step ${index}, current` : stepNumber > index ? `Step ${index}, done` : `Step ${index}`}
            </span>
          </li>
        ))}
      </ol>

      <div className={`fp__badge${step === 'done' ? ' fp__badge--done' : ''}`}>{icon}</div>

      <h4 className="fp__title">{copy.title}</h4>
      <p className="fp__sub">{copy.sub}</p>

      {banner ? (
        <div className="alert alert-danger fp__banner" role="alert">
          {banner}
        </div>
      ) : null}

      {step === 'username' ? (
        <Form className="fp__form" onSubmit={sendCode} noValidate>
          <Form.Group className="fp__field" controlId="fp-userName">
            <Form.Label>Username</Form.Label>
            <Form.Control
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck="false"
              placeholder="Enter your username"
              value={userName}
              onChange={event => {
                setUserName(event.target.value)
                if (errors.userName) setErrors(current => ({ ...current, userName: '' }))
              }}
              isInvalid={Boolean(errors.userName)}
              aria-describedby={errors.userName ? 'fp-userName-error' : undefined}
              disabled={busy}
            />
            {fieldError('userName')}
          </Form.Group>

          <Button variant="primary" type="submit" className="btn-uppercase btn-block" disabled={busy}>
            {busy ? 'Sending code…' : 'Send OTP'}
          </Button>

          <button type="button" className="login-back-link fp__back" onClick={onBack} disabled={busy}>
            <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
          </button>
        </Form>
      ) : null}

      {step === 'otp' ? (
        <Form className="fp__form" onSubmit={event => { event.preventDefault(); verifyCode() }} noValidate>
          {notice ? (
            <p className="fp__notice" role="status">
              <Check size={14} aria-hidden="true" />
              <span>{notice}</span>
            </p>
          ) : null}

          <div className="fp__recap">
            <span>Code sent to the email for</span>
            <b>{userName}</b>
            <button type="button" onClick={() => { setStep('username'); setErrors({}); setNotice(''); setResendIn(0) }} disabled={busy}>
              Change
            </button>
          </div>

          <Form.Group className="fp__field">
            <Form.Label htmlFor="fp-otp-0">Verification code</Form.Label>
            <div className="fp__otp" onPaste={onPaste}>
              {otp.map((digit, index) => (
                <input
                  key={index}
                  id={`fp-otp-${index}`}
                  ref={element => { otpRefs.current[index] = element }}
                  className={`fp__otp-box${errors.otp ? ' is-invalid' : ''}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  maxLength={1}
                  value={digit}
                  aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                  aria-invalid={errors.otp ? 'true' : undefined}
                  aria-describedby={errors.otp ? 'fp-otp-error' : undefined}
                  disabled={busy}
                  onChange={event => setDigit(index, event.target.value)}
                  onKeyDown={event => onDigitKeyDown(index, event)}
                  onFocus={event => event.target.select?.()}
                />
              ))}
            </div>
            {errors.otp ? (
              <p className="fp__error" id="fp-otp-error" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{errors.otp}</span>
              </p>
            ) : null}
          </Form.Group>

          <Button
            variant="primary"
            type="submit"
            className="btn-uppercase btn-block"
            disabled={busy || otp.join('').length !== OTP_LENGTH}
          >
            {busy ? 'Verifying…' : 'Verify code'}
          </Button>

          <p className="fp__resend">
            Didn&apos;t receive it?{' '}
            <button type="button" onClick={resend} disabled={busy || resendIn > 0}>
              {resendIn > 0 ? `Send again in ${resendIn}s` : 'Send again'}
            </button>
          </p>

          <button type="button" className="login-back-link fp__back" onClick={onBack} disabled={busy}>
            <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
          </button>
        </Form>
      ) : null}

      {step === 'password' ? (
        <Form className="fp__form" onSubmit={savePassword} noValidate>
          <div className="fp__recap">
            <span>Resetting the password for</span>
            <b>{userName}</b>
          </div>

          <Form.Group className="fp__field" controlId="fp-newPassword">
            <Form.Label>New password</Form.Label>
            <div className="fp__secret">
              <Form.Control
                ref={passwordRef}
                type={reveal ? 'text' : 'password'}
                name="new-password"
                autoComplete="new-password"
                placeholder="Enter a new password"
                value={newPassword}
                onChange={event => {
                  setNewPassword(event.target.value)
                  if (errors.newPassword) setErrors(current => ({ ...current, newPassword: '' }))
                }}
                isInvalid={Boolean(errors.newPassword)}
                aria-describedby={errors.newPassword ? 'fp-newPassword-error' : 'fp-rules'}
                disabled={busy}
              />
              <button
                type="button"
                className="fp__reveal"
                onClick={() => setReveal(value => !value)}
                aria-label={reveal ? 'Hide password' : 'Show password'}
                aria-pressed={reveal}
                tabIndex={-1}
              >
                {reveal ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
            {fieldError('newPassword')}
          </Form.Group>

          <Form.Group className="fp__field" controlId="fp-confirmPassword">
            <Form.Label>Confirm password</Form.Label>
            <Form.Control
              type={reveal ? 'text' : 'password'}
              name="confirm-password"
              autoComplete="new-password"
              placeholder="Re-enter the new password"
              value={confirmPassword}
              onChange={event => {
                setConfirmPassword(event.target.value)
                if (errors.confirmPassword) setErrors(current => ({ ...current, confirmPassword: '' }))
              }}
              isInvalid={Boolean(errors.confirmPassword)}
              aria-describedby={errors.confirmPassword ? 'fp-confirmPassword-error' : undefined}
              disabled={busy}
            />
            {fieldError('confirmPassword')}
          </Form.Group>

          <ul className="fp__rules" id="fp-rules">
            <li className={newPassword.length >= PASSWORD_MIN ? 'is-ok' : ''}>
              <Check size={12} aria-hidden="true" /> At least {PASSWORD_MIN} characters
            </li>
            <li className={newPassword && newPassword === confirmPassword ? 'is-ok' : ''}>
              <Check size={12} aria-hidden="true" /> Both passwords match
            </li>
          </ul>

          <Button variant="primary" type="submit" className="btn-uppercase btn-block" disabled={busy}>
            {busy ? 'Updating…' : 'Reset password'}
          </Button>

          <button type="button" className="login-back-link fp__back" onClick={onBack} disabled={busy}>
            <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
          </button>
        </Form>
      ) : null}

      {step === 'done' ? (
        <div className="fp__form">
          <div className="fp__recap">
            <span>Account</span>
            <b>{userName}</b>
          </div>

          <Button
            variant="primary"
            type="button"
            className="btn-uppercase btn-block"
            onClick={() => (onDone ? onDone(userName) : onBack?.())}
          >
            Back to sign in
          </Button>

          <p className="fp__foot">
            <RefreshCw size={12} aria-hidden="true" /> Nothing was saved on this device.
          </p>
        </div>
      ) : null}
    </div>
  )
}
