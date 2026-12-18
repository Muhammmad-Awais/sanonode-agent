import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Alert, ConfirmDialog, Dialog, Field, FormGrid, FormSection, Icon } from '../../../components/sn'
import { ADDRESS_FIELDS, ACCESS_FIELDS, DEFAULT_PRACTICE_FIELD, EMPTY_USER, IDENTITY_FIELDS } from '../constants'
import { useSaveUser, useUserPractices, useUserRecord } from '../../../query/hooks/useUsers'
import { mapApiError, validateUser } from '../errors'
import {
  applyPracticeLink,
  defaultPracticeValue,
  firstErrorKey,
  fullName,
  hasChanges,
  mergeFieldErrors,
  practiceLinkOptions,
  toForm
} from '../usersHelpers'
import PracticeLinks from './PracticeLinks'
import DesignCustomizations from './DesignCustomizations'
import '../design.css'

export const USER_FIELD_PREFIX = 'usr-field-'

const TABS = [
  { key: 'details', label: 'User details' },
  { key: 'practices', label: 'Practice access' },
  { key: 'design', label: 'Design Customizations' }
]

/**
 * The form's fields, in reading order — one section, one heading.
 *
 * The password pair is deliberately last and separate: on an EDIT it is not part
 * of the record at all unless the person asks to change it (see `changePassword`
 * below), and a field that is hidden must not be a field that is validated.
 */
const DETAIL_FIELDS = [...IDENTITY_FIELDS, ...ADDRESS_FIELDS]

/**
 * The Default Practice select is not a `Field`: its options are fetched per user,
 * not declared in the schema. It is spliced into the identity block where "Role
 * type" used to sit, so the reading order — name, user name, email, phone,
 * practice+role, gender — is unchanged.
 */
const DEFAULT_PRACTICE_SLOT = 'gender'
const RENDER_ORDER = DETAIL_FIELDS.flatMap(field =>
  field.name === DEFAULT_PRACTICE_SLOT
    ? [{ ...DEFAULT_PRACTICE_FIELD, type: 'default-practice' }, field]
    : [field]
)

function errorCount(errors) {
  return Object.values(errors || {}).filter(Boolean).length
}

/**
 * Create/edit a user in two tabs, mirroring the reference screen:
 *  1. User details  → POST /api/Users/userRegistration or /updateUser
 *  2. Practice access → POST /api/UserPractices/addUserPractices
 *
 * A newly created user is never closed on the spot: the dialog moves to the
 * Practice tab so the account can be given a practice (and therefore a way to
 * sign in) before the dialog is dismissed.
 */
export default function UserFormDialog({ open, mode, row, onClose, onSave, onNotify, saving: savingFromHost }) {
  const [values, setValues] = useState({ ...EMPTY_USER })
  const [baseline, setBaseline] = useState({ ...EMPTY_USER })
  const [errors, setErrors] = useState({})
  const [tab, setTab] = useState('details')
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  /* An edit starts with the password box CLOSED: nothing is re-sent, so an
     autofilled password can never be saved by accident. A new user starts with
     it open, because a password is required there. */
  const [changePassword, setChangePassword] = useState(false)

  const firstFieldRef = useRef(null)
  const bodyRef = useRef(null)
  const editing = Boolean(values.id)
  const saving = busy || Boolean(savingFromHost)

  /*
   * The record is read through the same query hook the rest of the app uses, so
   * updateUser always re-posts current values and the dialog shares one cache
   * entry with anything else showing that user. `0` keeps the query disabled for
   * a new user.
   */
  const userId = open ? Number(row?.id) || 0 : 0
  const { record, isLoading: recordLoading, error: recordError } = useUserRecord(userId)
  const loading = recordLoading

  /*
   * Default Practice reads the user's own links — the same endpoint and the same
   * cache entry the Practice access tab uses, so a link added (or removed) on
   * that tab refreshes this dropdown without a reload.
   *
   * `values.id`, not `row.id`: a user created in this dialog has no id until the
   * create returns, and after that the field must light up in place.
   */
  const liveUserId = Number(values.id) || 0
  const { links, isLoading: linksLoading, error: linksError } = useUserPractices(liveUserId)

  /* Second call to userRegistration, made from the Practice access tab: when the
     user's FIRST practice is linked (or they still have no default), the record
     is re-posted with defaultPracticeId = that practice, so the account is
     usable straight away. */
  const defaultSetter = useSaveUser()
  const onPracticeLinked = async ({ practiceId, roleId, wasFirst }) => {
    const hasDefault = Number(values.defaultPracticeId) > 0
    if (!practiceId || (!wasFirst && hasDefault)) return
    const next = {
      ...values,
      defaultPracticeId: practiceId,
      roleId: roleId || Number(values.roleId) || 0,
      password: '',
      confirmPassword: ''
    }
    try {
      const saved = await defaultSetter.mutateAsync(next)
      const seeded = toForm(saved)
      const merged = {
        ...next,
        ...seeded,
        defaultPracticeId: seeded.defaultPracticeId || practiceId,
        roleId: seeded.roleId || next.roleId,
        password: '',
        confirmPassword: ''
      }
      setValues(merged)
      setBaseline(merged)
      setBanner({
        tone: 'success',
        title: 'Practice linked',
        message: 'This practice is now the user’s default practice, so they can sign in to it right away.'
      })
      onNotify?.('success', 'Default practice set', `${fullName(merged)} will open in this practice when they sign in.`)
    } catch (error) {
      const normalized = mapApiError(error, { action: 'save' })
      setBanner({
        tone: 'error',
        title: 'Practice linked, but not set as default',
        message: `${normalized.message} Open “User details”, pick the practice under Default Practice and save.`
      })
    }
  }
  const practiceOptions = useMemo(() => practiceLinkOptions(links), [links])

  const reset = useCallback(nextValues => {
    setValues(nextValues)
    setBaseline(nextValues)
    setErrors({})
    setBanner(null)
    setTab('details')
    setLoadError(null)
    setChangePassword(!Number(nextValues.id))
  }, [])

  /* updateUser replaces the whole record, so a list row is never enough to edit
     safely — the dialog waits for the query, then seeds the form from it. */
  useEffect(() => {
    if (!open) return
    if (!row?.id) {
      reset({ ...EMPTY_USER })
      return
    }
    if (record && record.id === Number(row.id)) {
      const form = toForm(record)
      setValues(form)
      setBaseline(form)
      setErrors({})
      setLoadError(null)
      setChangePassword(false)
    }
  }, [open, row, record, reset])

  /* A failed read still lets the user edit what the list already showed — with
     a plain explanation at the top, never a raw server body. */
  useEffect(() => {
    if (!open) return
    if (!row?.id) {
      setLoadError(null)
      return
    }
    if (recordError) {
      setLoadError(mapApiError(recordError, { action: 'load' }))
      const form = toForm(row)
      setValues(form)
      setBaseline(form)
      setChangePassword(false)
    }
  }, [open, row, recordError])

  useEffect(() => {
    if (!open) {
      setConfirmDiscard(false)
      setTab('details')
      setBanner(null)
    }
  }, [open])

  useEffect(() => {
    if (open && tab === 'details' && !loading) firstFieldRef.current?.focus?.()
  }, [open, tab, loading])

  const dirty = useMemo(() => hasChanges(values, baseline), [values, baseline])

  const setField = (value, name) => {
    setValues(current => ({ ...current, [name]: value }))
    if (errors[name]) setErrors(current => ({ ...current, [name]: '' }))
  }

  const validateOne = name => {
  if (!['email', 'password', 'confirmPassword'].includes(name)) return

  const found = validateUser(values)

  setErrors(current => ({
    ...current,
    [name]: found[name] || ''
  }))
}

  const requestClose = () => {
    if (saving) return
    if (dirty && tab === 'details') {
      setConfirmDiscard(true)
      return
    }
    onClose?.()
  }

  const focusFirstError = nextErrors => {
    const key = firstErrorKey(nextErrors)
    if (!key) return
    setTab('details')
    requestAnimationFrame(() => {
      const node = document.getElementById(`${USER_FIELD_PREFIX}${key}`) || bodyRef.current?.querySelector(`[name="${key}"]`)
      node?.focus?.()
      node?.scrollIntoView?.({ block: 'center' })
    })
  }

  const onSubmit = async event => {
    event?.preventDefault?.()
    if (saving) return

    const found = validateUser(values)

    /* An edit leaves the password alone unless the box was opened — but an open
       box with nothing in it must not save "nothing" and look successful. */
    if (editing && changePassword) {
      if (!values.password) found.password = 'Enter the new password, or turn the change off.'
      else if (!values.confirmPassword) found.confirmPassword = 'Re-enter the new password to confirm it.'
    }

    setErrors(found)
    if (Object.keys(found).length) {
      setBanner({
        tone: 'warn',
        title: `${errorCount(found)} ${errorCount(found) === 1 ? 'field needs' : 'fields need'} attention`,
        message: 'Check the highlighted fields — nothing has been sent to the server yet.'
      })
      focusFirstError(found)
      return
    }

    setBusy(true)
    setBanner(null)
    try {
      // The mutation lives in the page (it owns the snackbar and the cache), so
      // this only has to wait for it and render whatever comes back.
      const saved = await onSave(values)
      const seeded = toForm(saved)
      const nextValues = {
        ...values,
        ...seeded,
        /* The save response does not always echo the default practice back. What
           was chosen (or was already there) must not disappear on screen just
           because the response was thin. */
        defaultPracticeId: seeded.defaultPracticeId || Number(values.defaultPracticeId) || 0,
        roleId: seeded.roleId || Number(values.roleId) || 0,
        password: '',
        confirmPassword: ''
      }
      const created = !editing

      setValues(nextValues)
      setBaseline(nextValues)
      setErrors({})
      setChangePassword(false)

      if (created) {
        // A new account must get a practice before it is any use, so the dialog
        // moves straight to that tab instead of closing.
        setTab('practices')
        setBanner({
          tone: 'success',
          title: 'User created',
          message: `“${fullName(nextValues)}” is saved. Link at least one practice so they can sign in.`
        })
      } else {
        setBanner({
          tone: 'success',
          title: 'Changes saved',
          message: 'The user record was updated.'
        })
      }

    } catch (error) {
      const normalized = mapApiError(error, { action: 'save' })
      if (normalized.fieldErrors && Object.keys(normalized.fieldErrors).length) {
        // The server's verdict wins over whatever the client had under the field.
        setErrors(current => ({ ...mergeFieldErrors(current, normalized.fieldErrors), ...normalized.fieldErrors }))
        focusFirstError(normalized.fieldErrors)
      }
      setBanner({ tone: 'error', title: normalized.title, message: normalized.message, reference: normalized.correlationId })
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  const renderField = field => {
    /* User Name and Email are the account's identity: fixed once created. In
       edit mode they are read-only (shown, copyable, still submitted). */
    const identityLocked = editing && (field.name === 'userName' || field.name === 'email')

    const common = {
      idPrefix: USER_FIELD_PREFIX,
      disabled: saving,
      readOnly: identityLocked,
      name: field.name,
      label: field.label,
      type: field.type,
      value: values[field.name],
      onChange: setField,
      onBlur: validateOne,
      error: errors[field.name],
      required: field.required,
      placeholder: field.placeholder,
      options: field.options,
      maxLength: field.maxLength,
      autoComplete: field.autoComplete,
      // 'phone' etc. — Field formats the display and caps the digits (masks.js)
      mask: field.mask,
      // as-you-type guard (e.g. no digits in a name) + the hint shown when a key is refused
      shape: field.shape,
      blockedHint: field.blockedHint
    }

    if (field.name === 'password') {
      return (
        <Field
          {...common}
          key={field.name}
          autoComplete="new-password"
          maxLength={128}
          required={!editing || changePassword}
        />
      )
    }

    if (field.name === 'confirmPassword') {
      return (
        <Field
          {...common}
          key={field.name}
          autoComplete="new-password"
          required={!editing || changePassword}
        />
      )
    }

    return <Field {...common} key={field.name} />
  }

  /**
   * Default Practice: a practice **link**, not a practice.
   *
   *  • Options come from POST /UserPractices/getUserPractices for this user, one
   *    per practice+role pair, labelled `Practice Name - (Role Name)`.
   *  • Picking one writes BOTH `defaultPracticeId` and `roleId` into the form, so
   *    the save sends the pair the API expects.
   *  • A brand-new user has no links to choose from until the account exists, so
   *    the box is disabled with a placeholder that says so — and it lights up in
   *    place the moment the create returns (the dialog already stays open).
   *  • Clearing it is a real value: no default practice, posted as null.
   */
  const renderDefaultPractice = field => {
    const message = errors[field.name] || (linksError && editing ? 'The practices for this user could not be loaded.' : '')

    const placeholder = !editing
      ? 'Save the user first'
      : linksLoading
        ? 'Loading practices'
        : linksError
          ? 'Practices unavailable'
          : practiceOptions.length
            ? field.placeholder
            : 'No practices linked yet'

    return (
      <Field
        key={field.name}
        idPrefix={USER_FIELD_PREFIX}
        className="sn-field--default-practice"
        name={field.name}
        label={field.label}
        type="select"
        options={practiceOptions}
        value={defaultPracticeValue(links, values)}
        onChange={value => {
          setValues(current => ({ ...current, ...applyPracticeLink(links, value) }))
          if (errors[field.name]) setErrors(current => ({ ...current, [field.name]: '' }))
        }}
        placeholder={placeholder}
        disabled={!editing || linksLoading || saving}
        isLoading={linksLoading}
        isClearable={false}
        error={message}
      />
    )
  }

  const detailsBody = (
    <FormSection id="details" idPrefix="usr-section">
      <FormGrid
        className="sn-form-grid--user"
        ref={node => {
          if (node && tab === 'details') firstFieldRef.current = node.querySelector('input')
        }}
      >
        {RENDER_ORDER.map(field =>
          field.type === 'default-practice' ? renderDefaultPractice(field) : renderField(field)
        )}

        {editing ? (
          /* No group heading: when the box is ticked the two fields below
             already say "Password", and two of those on one screen reads as
             a mistake. The checkbox label carries the whole idea. */
          <Field
            idPrefix="usr-"
            name="change-password"
            type="checkbox"
            wide
            checkLabel="Change this user’s password"
            value={changePassword}
            disabled={saving}
            onChange={next => {
              setChangePassword(next)
              // Closing the box drops whatever was typed, so a half-entered
              // password can never be posted along with the rest of the form.
              if (!next) {
                setValues(current => ({ ...current, password: '', confirmPassword: '' }))
                setErrors(current => ({ ...current, password: '', confirmPassword: '' }))
              }
            }}
          />
        ) : null}

        {!editing || changePassword ? ACCESS_FIELDS.map(renderField) : null}
<div className="usr-account-flags">
  <Field
    idPrefix="usr-"
    name="active"
    type="checkbox"
    checkLabel="Active — the user can sign in"
    value={Boolean(values.active)}
    disabled={saving}
    onChange={next => setField(next, 'active')}
  />

  <Field
    idPrefix="usr-"
    name="lock"
    type="checkbox"
    checkLabel="Lock"
    value={Boolean(values.lock)}
    disabled={saving}
    onChange={next => setField(next, 'lock')}
  />

  <Field
    idPrefix="usr-"
    name="resetPassword"
    type="checkbox"
    checkLabel="Reset Password"
    value={Boolean(values.resetPassword)}
    disabled={saving}
    onChange={next => setField(next, 'resetPassword')}
  />
</div>
      </FormGrid>
    </FormSection>
  )

  return (
    <>
      <Dialog
        title={editing ? `Edit User` : 'New user'}
       subtitle={
  editing ? (
    <>
      <strong>User ID: {values.id}</strong> 
    </>
  ) : undefined
}
        labelledBy="usr-dialog-title"
        onClose={requestClose}
        busy={saving}
        size="lg"
        panelClassName="sn-dialog__panel--user"
      >
          <form onSubmit={onSubmit} noValidate>
            <div className="sn-tabs sn-dialog__tabs" role="tablist" aria-label="User sections">
              <div className="sn-tabs__list">
                {TABS.map(entry => (
                  <button
                    key={entry.key}
                    type="button"
                    role="tab"
                    id={`usr-tab-${entry.key}`}
                    aria-selected={tab === entry.key}
                    aria-controls={`usr-panel-${entry.key}`}
                    className={`sn-tabs__tab${tab === entry.key ? ' sn-tabs__tab--active' : ''}${
                      entry.key === 'details' && errorCount(errors) ? ' sn-tabs__tab--error' : ''
                    }`}
                    onClick={() => setTab(entry.key)}
                  >
                    {entry.label}
                    {entry.key === 'details' && errorCount(errors) ? (
                      <span className="sn-tabs__badge">{errorCount(errors)}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>

            <div className="sn-dialog__body" ref={bodyRef}>
              {banner ? (
                <Alert
                  tone={banner.tone === 'error' ? 'error' : banner.tone === 'success' ? 'ok' : 'warn'}
                  detail={banner.reference ? `Reference ${banner.reference}` : undefined}
                  onDismiss={() => setBanner(null)}
                >
                  <strong>{banner.title}.</strong> {banner.message}
                </Alert>
              ) : null}

              {loadError ? <Alert tone="error">{loadError.message}</Alert> : null}

              {loading ? (
                <div className="sn-skeleton" role="status" aria-live="polite">
                  <span className="visually-hidden">Loading user…</span>
                  {[0, 1, 2, 3].map(index => (
                    <span key={index} className="sn-skeleton__row" aria-hidden="true" />
                  ))}
                </div>
              ) : (
                <>
                  <div
                    role="tabpanel"
                    id="usr-panel-details"
                    aria-labelledby="usr-tab-details"
                    hidden={tab !== 'details'}
                  >
                    {detailsBody}
                  </div>

                  <div
                    role="tabpanel"
                    id="usr-panel-practices"
                    aria-labelledby="usr-tab-practices"
                    hidden={tab !== 'practices'}
                  >
                    <PracticeLinks
                      key={values.id}
                      userId={values.id}
                      defaultPracticeId={values.defaultPracticeId}
                      onLinked={onPracticeLinked}
                      onError={normalized =>
                        setBanner({ tone: 'error', title: normalized.title, message: normalized.message, reference: normalized.correlationId })
                      }
                    />
                  </div>

                  <div
                    role="tabpanel"
                    id="usr-panel-design"
                    aria-labelledby="usr-tab-design"
                    hidden={tab !== 'design'}
                  >
                    {tab === 'design' ? (
                      <DesignCustomizations
                        key={values.id}
                        userId={values.id}
                        userName={fullName(values)}
                        onNotify={onNotify}
                        onError={normalized => setBanner({ tone: 'error', title: normalized.title, message: normalized.message })}
                      />
                    ) : null}
                  </div>
                </>
              )}
            </div>

            <div className="sn-dialog__foot">
              {tab !== 'details' && editing ? (
                <button type="button" className="btn btn-outline-light me-auto" onClick={() => setTab('details')}>
                  Back to details
                </button>
              ) : null}

              <button type="button" className="btn btn-outline-light" onClick={requestClose} disabled={saving}>
                {editing && tab !== 'details' ? 'Close' : 'Cancel'}
              </button>

              {tab === 'details' ? (
                <button type="submit" className="btn btn-primary d-flex align-items-center gap-2" disabled={saving || loading}>
                  {saving ? (
                    <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                  ) : (
                    <Icon icon="save" size={15} />
                  )}
                  {saving ? 'Saving…' : editing ? 'Save changes' : 'Create user'}
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => (dirty ? setTab('details') : onClose?.())}>
                  {dirty ? 'Finish details first' : 'Done'}
                </button>
              )}
            </div>
          </form>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscard}
        tone="warn"
        title="Discard your changes?"
        text="The details you typed have not been saved."
        detail="Closing now loses everything on this form."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setConfirmDiscard(false)
          onClose?.()
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  )
}
