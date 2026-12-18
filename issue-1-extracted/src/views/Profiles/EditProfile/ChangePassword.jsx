import React from 'react'
import { Button, Form } from 'react-bootstrap'
import { AlertCircle, Check, CheckCircle, Eye, EyeOff, Key, Lock, X } from 'react-feather'
import { useAuth } from '../../../context/AuthContext'
import { PASSWORD_MIN, useChangePassword } from './useChangePassword'
import './change-password.css'

/** First non-empty string among the fields a login response may use. */
function firstString(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return ''
}

function RevealToggle({ name, label, open, disabled, onToggle }) {
  return (
    <button
      type="button"
      className="cp__reveal"
      onClick={() => onToggle(name)}
      aria-pressed={open ? 'true' : 'false'}
      aria-controls={`cp-${name}`}
      aria-label={open ? `Hide ${label}` : `Show ${label}`}
      title={open ? `Hide ${label}` : `Show ${label}`}
      disabled={disabled}
    >
      {open ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
    </button>
  )
}

/**
 * @param {object} props
 * @param {'card'|'bare'|'dialog'} [props.variant]
 *        - 'card': bordered panel on Edit Profile › Login & Security
 *        - 'bare': form content only, for inside sn/Dialog (TopNav)
 *        - 'dialog': standalone dialog-styled panel (with divider header + X),
 *          used on the Login page in place of the starting sign-in box when
 *          `resetPassord` / `resetPassword` is true
 */
export default function ChangePassword({
  variant = 'card',
  userName,
  onDone,
  onCancel,
  onClose,
  onSuccess,
  submitLabel = 'Update password',
  doneLabel = 'Done',
  title = 'Change password',
  subtitle = variant === 'dialog'
    ? 'Your current password is checked by the server before anything changes.'
    : 'Choose a new password for your account. You will use it the next time you sign in.',
  showHeader = true,
  className = ''
}) {
  const { user } = useAuth()
  const sessionUserName = firstString(
    user?.userName,
    user?.username,
    user?.userNameOrEmail && !String(user.userNameOrEmail).includes('@') ? user.userNameOrEmail : ''
  )
  const knownUserName = firstString(userName, sessionUserName)

  const {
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
  } = useChangePassword({
    userName: knownUserName,
    onSuccess
  })

  const typeFor = name => (reveal[name] ? 'text' : 'password')
  const busy = pending
  const isDialogCard = variant === 'dialog'
  const closeHandler = onClose || onCancel

  const dialogHeader = isDialogCard && showHeader ? (
    <header className="cp__dialog-head">
      <div className="cp__dialog-head-text">
        <h2 className="cp__dialog-title" id="cp-dialog-title">
          {title}
        </h2>
        {subtitle ? <p className="cp__dialog-sub">{subtitle}</p> : null}
      </div>
      {closeHandler && !done ? (
        <button
          type="button"
          className="cp__dialog-close"
          onClick={closeHandler}
          disabled={busy}
          aria-label="Close"
        >
          <X size={18} aria-hidden="true" />
        </button>
      ) : null}
    </header>
  ) : null

  /* ── success ─────────────────────────────────────────────────────────── */
  if (done) {
    const doneContent = (
      <div className="cp__done" role="status" aria-live="polite">
        <span className="cp__done-icon" aria-hidden="true">
          <CheckCircle size={28} />
        </span>
        <h3 className="cp__done-title">Password updated</h3>
        <p className="cp__done-text">{done.message}</p>
        <p className="cp__done-hint">
          Sign in again using your new password.
        </p>
        <div className="cp__actions cp__actions--center">
          {onDone ? (
            <Button
              type="button"
              variant="primary"
              className="btn-uppercase"
              onClick={() => onDone(done)}
            >
              {doneLabel}
            </Button>
          ) : (
            <Button type="button" variant="outline-secondary" className="btn-uppercase" onClick={reset}>
              Change it again
            </Button>
          )}
        </div>
      </div>
    )

    return (
      <section
        className={`cp cp--${variant} ${className}`.trim()}
        aria-labelledby={isDialogCard && showHeader ? 'cp-dialog-title' : undefined}
      >
        {dialogHeader}
        {isDialogCard ? <div className="cp__dialog-body">{doneContent}</div> : doneContent}
      </section>
    )
  }

  /* ── form ────────────────────────────────────────────────────────────── */
  const formContent = (
    <form
      className="cp__form"
      onSubmit={submit}
      noValidate
      aria-label={!showHeader ? title : undefined}
      aria-labelledby={isDialogCard && showHeader ? 'cp-dialog-title' : undefined}
    >
      {showHeader && !isDialogCard ? (
        <header className="cp__head">
          <span className="cp__head-icon" aria-hidden="true">
            <Lock size={18} />
          </span>
          <div className="cp__head-text">
            <h3 className="cp__title">{title}</h3>
            <p className="cp__sub">{subtitle}</p>
          </div>
        </header>
      ) : null}

      {banner ? (
        <div className="cp__banner" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{banner}</span>
        </div>
      ) : null}

      {/* ── who ─────────────────────────────────────────────────────── */}
      <div className="cp__field">
        <Form.Label htmlFor="cp-userName">User Name</Form.Label>
        <div className={`cp__control${errors.userName ? ' cp__control--error' : ''}`}>
          <span className="cp__control-icon" aria-hidden="true">
            <Key size={15} />
          </span>
          <Form.Control
            id="cp-userName"
            name="userName"
            type="text"
            value={values.userName}
            onChange={event => setField('userName', event.target.value)}
            disabled={busy}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck="false"
            maxLength={120}
            placeholder="Your user name, e.g. john123"
            aria-invalid={errors.userName ? 'true' : undefined}
            aria-describedby={errors.userName ? 'cp-userName-error' : 'cp-userName-hint'}
          />
        </div>
        {errors.userName ? (
          <p className="cp__error" id="cp-userName-error" role="alert">
            {errors.userName}
          </p>
        ) : (
          <p className="cp__hint" id="cp-userName-hint">
            The name you sign in with — not your email address.
          </p>
        )}
      </div>

      {/* ── current ────────────────────────────────────────────────── */}
      <div className="cp__field">
        <Form.Label htmlFor="cp-currentPassword">Current password</Form.Label>
        <div className={`cp__control${errors.currentPassword ? ' cp__control--error' : ''}`}>
          <Form.Control
            id="cp-currentPassword"
            name="currentPassword"
            type={typeFor('currentPassword')}
            value={values.currentPassword}
            onChange={event => setField('currentPassword', event.target.value)}
            disabled={busy}
            autoComplete="current-password"
            spellCheck="false"
            aria-invalid={errors.currentPassword ? 'true' : undefined}
            aria-describedby={errors.currentPassword ? 'cp-currentPassword-error' : undefined}
          />
          <RevealToggle
            name="currentPassword"
            label="current password"
            open={!!reveal.currentPassword}
            disabled={busy}
            onToggle={toggleReveal}
          />
        </div>
        {errors.currentPassword ? (
          <p className="cp__error" id="cp-currentPassword-error" role="alert">
            {errors.currentPassword}
          </p>
        ) : null}
      </div>

      {/* ── new + confirm ──────────────────────────────────────────── */}
      <div className="cp__grid">
        <div className="cp__field">
          <Form.Label htmlFor="cp-newPassword">New password</Form.Label>
          <div className={`cp__control${errors.newPassword ? ' cp__control--error' : ''}`}>
            <Form.Control
              id="cp-newPassword"
              name="newPassword"
              type={typeFor('newPassword')}
              value={values.newPassword}
              onChange={event => setField('newPassword', event.target.value)}
              disabled={busy}
              autoComplete="new-password"
              spellCheck="false"
              aria-invalid={errors.newPassword ? 'true' : undefined}
              aria-describedby={errors.newPassword ? 'cp-newPassword-error' : 'cp-rules'}
            />
            <RevealToggle
              name="newPassword"
              label="new password"
              open={!!reveal.newPassword}
              disabled={busy}
              onToggle={toggleReveal}
            />
          </div>
          {errors.newPassword ? (
            <p className="cp__error" id="cp-newPassword-error" role="alert">
              {errors.newPassword}
            </p>
          ) : null}
        </div>

        <div className="cp__field">
          <Form.Label htmlFor="cp-confirmPassword">Confirm new password</Form.Label>
          <div className={`cp__control${errors.confirmPassword ? ' cp__control--error' : ''}`}>
            <Form.Control
              id="cp-confirmPassword"
              name="confirmPassword"
              type={typeFor('confirmPassword')}
              value={values.confirmPassword}
              onChange={event => setField('confirmPassword', event.target.value)}
              disabled={busy}
              autoComplete="new-password"
              spellCheck="false"
              aria-invalid={errors.confirmPassword ? 'true' : undefined}
              aria-describedby={errors.confirmPassword ? 'cp-confirmPassword-error' : 'cp-rules'}
            />
            <RevealToggle
              name="confirmPassword"
              label="confirm new password"
              open={!!reveal.confirmPassword}
              disabled={busy}
              onToggle={toggleReveal}
            />
          </div>
          {errors.confirmPassword ? (
            <p className="cp__error" id="cp-confirmPassword-error" role="alert">
              {errors.confirmPassword}
            </p>
          ) : null}
        </div>
      </div>

      <ul className="cp__rules" id="cp-rules">
        <li className={rules.length ? 'is-ok' : ''}>
          <span className="cp__rule-mark" aria-hidden="true">{rules.length ? <Check size={12} /> : null}</span>
          At least {PASSWORD_MIN} characters
        </li>
        <li className={rules.differs ? 'is-ok' : ''}>
          <span className="cp__rule-mark" aria-hidden="true">{rules.differs ? <Check size={12} /> : null}</span>
          Different from your current password
        </li>
        <li className={rules.matches ? 'is-ok' : ''}>
          <span className="cp__rule-mark" aria-hidden="true">{rules.matches ? <Check size={12} /> : null}</span>
          Both new passwords match
        </li>
      </ul>

      <footer className="cp__actions">
        <Button type="submit" variant="primary" className="btn-uppercase" disabled={busy} aria-busy={busy}>
          {busy ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Updating…
            </>
          ) : (
            submitLabel
          )}
        </Button>
        <Button
          type="button"
          variant="outline-secondary"
          className="btn-uppercase"
          onClick={onCancel || reset}
          disabled={busy}
        >
          {onCancel ? 'Cancel' : 'Clear'}
        </Button>
      </footer>

      <p className="cp__foot">Passwords are never saved on this device.</p>
    </form>
  )

  return (
    <section className={`cp cp--${variant} ${className}`.trim()}>
      {dialogHeader}
      {isDialogCard ? <div className="cp__dialog-body">{formContent}</div> : formContent}
    </section>
  )
}
