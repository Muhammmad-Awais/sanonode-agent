import { useEffect, useMemo, useRef, useState } from 'react'

import Icon from '../../../components/sn/Icon'
import { EMPTY_LINK } from '../constants'
import { mapApiError, validateLink } from '../errors'
import { usePracticeOptions } from '../../../query/hooks/usePractices'
import { useSaveUserPractice, useUserPractices, useUserProviders, useUserRoles } from '../../../query/hooks/useUsers'
import SnSelect from '../../../components/sn/SnSelect'

/**
 * Menu behaviour for the three pickers. The menu is portaled (fixed), so:
 *   • cap it at ~5½ rows and let the LIST scroll (classNamePrefix + users.css),
 *   • block the dialog/page from scrolling while it is open (otherwise the
 *     wheel moved the dialog behind the menu and the list looked stuck),
 *   • open upwards when there is no room below, so nothing is clipped.
 */
const MENU_PROPS = {
  classNamePrefix: 'usr-link-select',
  menuPlacement: 'auto',
  maxMenuHeight: 200,
  minMenuHeight: 120,
  menuShouldBlockScroll: true,
  captureMenuScroll: true,
  menuShouldScrollIntoView: false
}

const statusPill = link =>
  link.active ? (
    <span className="sn-pill sn-pill--ok">
      <span className="sn-pill__dot" aria-hidden="true" />
      Active
    </span>
  ) : (
    <span className="sn-pill sn-pill--muted">
      <span className="sn-pill__dot" aria-hidden="true" />
      Removed
    </span>
  )

/**
 * The Practice tab: every practice the user is linked to, plus the inline
 * "add a practice" row. Each row maps 1:1 onto a UserPractices record:
 * practiceId + roleId (+ optional providerId).
 *
 * Everything here is a query hook, like the other pages:
 *   • useUserPractices      → POST /UserPractices/getUserPractices
 *   • useSaveUserPractice   → POST /UserPractices/addUserPractices
 *   • useUserRoles          → POST /Module/Roles { practiceId } — the only role call
 *                             this tab makes (no /Module/GetRoles)
 *
 * The three pickers are `SnSelect` (searchable, react-select based): no "No
 * provider"/"Choose a practice first" entries in the lists themselves — clearing
 * the box is the empty value, and the placeholder says what to do.
 *   • useUserProviders      → POST /Providers/getProviders
 *   • usePracticeOptions    → the shared practice list, already cached app-wide
 *
 * Removing access is NOT a delete: UserPractices has no delete verb, so the row
 * is re-saved with `inactive: true` and can be restored the same way.
 *
 * Editing a row reuses the same form: the pencil prefills practice / role /
 * provider, any of the three can be changed (a new practice reloads ITS roles
 * and providers), and Save re-posts the record with its existing `id`.
 */
/**
 * @param onLinked  called after a practice is ADDED: ({ practiceId, roleId,
 *                  providerId, wasFirst }) — `wasFirst` is true when the user
 *                  had no active practice before this one (the dialog then
 *                  makes it the default practice via userRegistration).
 */
export default function PracticeLinks({ userId, onChanged, onError, onLinked }) {
  const [draft, setDraft] = useState({ ...EMPTY_LINK })
  const [errors, setErrors] = useState({})
  const [optionError, setOptionError] = useState('')
  const [busyId, setBusyId] = useState(0)
  const [confirmRemove, setConfirmRemove] = useState(0)
  /** Message shown in the Linked practices card (e.g. "cannot remove the last practice"). */
  const [listNotice, setListNotice] = useState('')
  /** userPracticeId of the row being edited; 0 = the form is in "add" mode. */
  const [editingId, setEditingId] = useState(0)
  const formRef = useRef(null)

  const linksQuery = useUserPractices(userId)
  const practicesQuery = usePracticeOptions()
  const rolesQuery = useUserRoles(draft.practiceId)
  const providersQuery = useUserProviders(draft.practiceId)
  const saveLink = useSaveUserPractice()

  const links = linksQuery.links
  const linksLoading = linksQuery.isLoading
  const linksError = linksQuery.error ? mapApiError(linksQuery.error, { action: 'load' }) : null
  const saving = saveLink.isPending

  const practices = useMemo(
    () => (practicesQuery.options ?? []).map(practice => ({ id: String(practice.id), label: practice.name })),
    [practicesQuery.options]
  )

  const editingLink = useMemo(
    () => (editingId ? links.find(link => (link.userPracticeId || link.id) === editingId) || null : null),
    [links, editingId]
  )

  // If the row being edited disappears (refetch after a removal elsewhere), fall back to add mode.
  useEffect(() => {
    if (editingId && !linksLoading && !editingLink) {
      setEditingId(0)
      setDraft({ ...EMPTY_LINK })
    }
  }, [editingId, editingLink, linksLoading])

  const practiceOptions = useMemo(() => {
    const used = new Set(
      links
        .filter(link => link.active && (link.userPracticeId || link.id) !== editingId)
        .map(link => String(link.practiceId))
    )
    const known = new Set(practices.map(practice => String(practice.id)))
    // Keep already-linked practices in the list (by NAME) even when the shared
    // practice list does not contain them — so a removed link can be restored
    // and the row being edited always shows its practice name, never a bare id.
    // A practice that is currently active on another row is never offered twice.
    const seen = new Set()
    const extra = links
      .filter(link => !known.has(String(link.practiceId)))
      .filter(link => (seen.has(String(link.practiceId)) ? false : seen.add(String(link.practiceId))))
      .map(link => ({ id: String(link.practiceId), label: link.practiceName || `Practice #${link.practiceId}` }))
    return [...practices, ...extra].filter(practice => practice && !used.has(String(practice.id)))
  }, [practices, links, editingId])

  const activeCount = links.filter(link => link.active).length

  const roles = rolesQuery.roles
  const providers = providersQuery.providers
  const optionsLoading = rolesQuery.isLoading || providersQuery.isLoading

  const onChange = (value, name) => {
    setErrors(current => ({ ...current, [name]: '' }))
    setOptionError('')
    if (name === 'practiceId') {
      setDraft(current => ({ ...current, practiceId: value, roleId: '', providerId: '' }))
      return
    }
    setDraft(current => ({ ...current, [name]: value }))
  }

  const startEdit = link => {
    const id = link.userPracticeId || link.id
    setConfirmRemove(0)
    setErrors({})
    setOptionError('')
    setEditingId(id)
    setDraft({
      ...EMPTY_LINK,
      practiceId: link.practiceId ? String(link.practiceId) : '',
      roleId: link.roleId ? String(link.roleId) : '',
      providerId: link.providerId ? String(link.providerId) : ''
    })
    // Bring the form into view — the list can push it below the fold.
    window.requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  const cancelEdit = () => {
    setEditingId(0)
    setDraft({ ...EMPTY_LINK })
    setErrors({})
    setOptionError('')
  }

  const onAdd = async () => {
    // When editing, the row's own practice must not count as "already linked".
    const others = editingId ? links.filter(link => (link.userPracticeId || link.id) !== editingId) : links
    const found = validateLink(draft, others, false)
    setErrors(found)
    if (Object.keys(found).length) return

    setOptionError('')
    const wasFirst = !editingId && activeCount === 0
    const added = { practiceId: Number(draft.practiceId), roleId: Number(draft.roleId), providerId: Number(draft.providerId) || 0 }
    try {
      await saveLink.mutateAsync({
        userId,
        link: {
          ...(editingId ? { userPracticeId: editingId } : {}),
          practiceId: draft.practiceId,
          roleId: draft.roleId,
          providerId: draft.providerId || 0
        },
        // An edited row keeps whatever status it had; a new row is active.
        inactive: editingId ? !(editingLink?.active ?? true) : false
      })
      const wasEdit = Boolean(editingId)
      setDraft({ ...EMPTY_LINK })
      setEditingId(0)
      setListNotice('')
      onChanged?.()
      if (!wasEdit) await onLinked?.({ ...added, wasFirst })
    } catch (error) {
      const normalized = mapApiError(error, { action: 'link' })
      if (normalized.fieldErrors && Object.keys(normalized.fieldErrors).length) {
        setErrors(current => ({ ...current, ...normalized.fieldErrors }))
      }
      setOptionError(normalized.message)
      onError?.(normalized)
    }
  }

  /** The trash icon: refuse to take away the user's only practice. */
  const requestRemove = link => {
    const id = link.userPracticeId || link.id
    if (activeCount <= 1) {
      setConfirmRemove(0)
      setListNotice(
        `You cannot remove ${link.practiceName || 'this practice'} — it is the only practice this user has. Link another practice first, then remove this one.`
      )
      return
    }
    setListNotice('')
    setConfirmRemove(id)
  }

  const setActive = async (link, active) => {
    const id = link.userPracticeId || link.id
    setBusyId(id)
    try {
      await saveLink.mutateAsync({ userId, link, inactive: !active })
      onChanged?.()
    } catch (error) {
      onError?.(mapApiError(error, { action: 'link' }))
    } finally {
      setBusyId(0)
      setConfirmRemove(0)
    }
  }

  if (!userId) {
    return (
      <div className="sn-alert sn-alert--warn" role="status">
        <Icon icon="info" size={16} />
        <div>
          <p className="mb-0">Save the user details first.</p>
        </div>
      </div>
    )
  }

  const visible = links.length ? links : []

  return (
    <div className="sn-links">
      {linksError ? (
        <div className="sn-alert sn-alert--error" role="alert">
          <Icon icon="alert" size={16} />
          <div>
            <p className="mb-0">{linksError.message}</p>
          </div>
          <button type="button" className="btn btn-outline-light ms-auto" onClick={() => void linksQuery.refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="sn-card sn-links__card">
        <div className="sn-card__head">
          <div>
            <h3 className="sn-card__title">Linked practices</h3>
            {linksLoading ? <p className="sn-card__hint">Loading…</p> : null}
          </div>
        </div>

        {listNotice ? (
          <div className="sn-alert sn-alert--warn mx-3 mb-2" role="alert">
            <Icon icon="alert" size={16} />
            <div>
              <p className="mb-0">{listNotice}</p>
            </div>
            <button type="button" className="btn btn-icon ms-auto" aria-label="Dismiss message" onClick={() => setListNotice('')}>
              <Icon icon="x" size={15} />
            </button>
          </div>
        ) : null}

        {linksLoading ? (
          <div className="sn-skeleton" role="status" aria-live="polite">
            <span className="visually-hidden">Loading practice links…</span>
            {[0, 1].map(index => (
              <span key={index} className="sn-skeleton__row" aria-hidden="true" />
            ))}
          </div>
        ) : !visible.length ? (
          <div className="sn-empty">
            <p className="sn-empty__title">No practice linked yet</p>
            <p className="sn-empty__text">No practice is linked to this user yet.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle">
              <caption className="visually-hidden">Practices linked to this user.</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="d-flex">
                      <span className="flex-grow-1">Practice</span>
                    </span>
                  </th>
                  <th scope="col">
                    <span className="d-flex">
                      <span className="flex-grow-1">Role</span>
                    </span>
                  </th>
                  <th scope="col">
                    <span className="d-flex">
                      <span className="flex-grow-1">Provider</span>
                    </span>
                  </th>
                  <th scope="col">
                    <span className="d-flex">
                      <span className="flex-grow-1">Status</span>
                    </span>
                  </th>
                  <th scope="col" className="text-end">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map(link => {
                  const id = link.userPracticeId || link.id
                  const busy = busyId === id
                  return (
                    <tr key={id || `${link.practiceId}-${link.roleId}`}>
                      <td>{link.practiceName || `Practice #${link.practiceId}`}</td>
                      <td>{link.roleName || (link.roleId ? `Role #${link.roleId}` : '—')}</td>
                      <td>{link.providerName || '—'}</td>
                      <td>{statusPill(link)}</td>
                      <td className="text-end">
                        {confirmRemove === id ? (
                          <div className="d-inline-flex align-items-center gap-1">
                            <span className="sn-links__confirm">Remove access?</span>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => void setActive(link, false)}
                              disabled={busy}
                            >
                              {busy ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : 'Yes'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-light"
                              onClick={() => setConfirmRemove(0)}
                              disabled={busy}
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="d-inline-flex align-items-center gap-1">
                            <button
                              type="button"
                              className={`btn btn-icon${editingId === id ? ' active' : ''}`}
                              onClick={() => startEdit(link)}
                              disabled={busy || saving}
                              aria-label={`Edit access to ${link.practiceName || 'practice'}`}
                              aria-pressed={editingId === id}
                              title="Edit practice, role or provider"
                            >
                              <Icon icon="edit" size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-icon"
                              onClick={() => (link.active ? requestRemove(link) : void setActive(link, true))}
                              disabled={busy}
                              aria-label={`${link.active ? 'Remove' : 'Restore'} access to ${link.practiceName || 'practice'}`}
                              title={
                                link.active
                                  ? activeCount <= 1
                                    ? 'This is the only practice — it cannot be removed'
                                    : 'Remove access'
                                  : 'Restore access'
                              }
                            >
                              {busy ? (
                                <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                              ) : (
                                <Icon icon={link.active ? 'trash' : 'check'} size={15} />
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sn-card sn-links__card" ref={formRef}>
        <div className="sn-card__head">
          <div>
            <h3 className="sn-card__title">{editingId ? 'Edit practice access' : 'Add a practice'}</h3>
            {editingId ? (
              <p className="sn-card__hint">
                Editing {editingLink?.practiceName || `practice #${editingLink?.practiceId ?? ''}`}. Change the practice, role or provider and save.
              </p>
            ) : null}
          </div>
          {editingId ? (
            <button type="button" className="btn btn-outline-light btn-sm" onClick={cancelEdit} disabled={saving}>
              Cancel edit
            </button>
          ) : null}
        </div>

        <div className="sn-card__body">
          {practicesQuery.error ? (
            <div className="sn-alert sn-alert--warn" role="status">
              <Icon icon="alert" size={16} />
              <div>
                <p className="mb-0">The practice list could not be loaded.</p>
                <p className="mb-0">{mapApiError(practicesQuery.error, { action: 'load' }).message}</p>
              </div>
            </div>
          ) : null}

          {optionError ? (
            <div className="sn-alert sn-alert--error" role="alert">
              <Icon icon="alert" size={16} />
              <div>
                <p className="mb-0">{optionError}</p>
              </div>
              <button
                type="button"
                className="btn btn-icon ms-auto"
                aria-label="Dismiss message"
                onClick={() => setOptionError('')}
              >
                <Icon icon="x" size={15} />
              </button>
            </div>
          ) : null}

          <div className="sn-form-grid sn-links__grid">
            <div className="sn-field">
              <label className="sn-field__label" htmlFor="usr-link-practice">
                Practice
                <span className="sn-field__required" aria-hidden="true">
                  *
                </span>
              </label>
              <SnSelect
                {...MENU_PROPS}
                inputId="usr-link-practice"
                name="practiceId"
                value={draft.practiceId}
                onChange={onChange}
                options={practiceOptions.map(practice => ({ value: String(practice.id), label: practice.label }))}
                placeholder={practiceOptions.length ? 'Select a practice' : 'No practice available'}
                isDisabled={saving || (!practiceOptions.length && !editingId)}
                isLoading={practicesQuery.isLoading}
              />
              <p className="sn-field__error" role={errors.practiceId ? 'alert' : undefined}>
                {errors.practiceId || ''}
              </p>
            </div>

            <div className="sn-field">
              <label className="sn-field__label" htmlFor="usr-link-role">
                Role
                <span className="sn-field__required" aria-hidden="true">
                  *
                </span>
              </label>
              <SnSelect
                {...MENU_PROPS}
                inputId="usr-link-role"
                name="roleId"
                value={draft.roleId}
                onChange={onChange}
                options={roles.map(role => ({ value: String(role.id), label: role.label }))}
                placeholder={
                  !draft.practiceId
                    ? 'Select a practice first'
                    : optionsLoading
                      ? 'Loading roles'
                      : roles.length
                        ? 'Select a role'
                        : 'No roles for this practice'
                }
                isDisabled={saving || !draft.practiceId || optionsLoading || !roles.length}
              />
              <p className="sn-field__error" role={errors.roleId ? 'alert' : undefined}>
                {errors.roleId || ''}
              </p>
            </div>

            <div className="sn-field">
              <label className="sn-field__label" htmlFor="usr-link-provider">
                Provider
              </label>
              <SnSelect
                {...MENU_PROPS}
                inputId="usr-link-provider"
                name="providerId"
                value={draft.providerId}
                onChange={onChange}
                options={providers.map(provider => ({ value: String(provider.id), label: provider.label }))}
                placeholder={
                  !draft.practiceId
                    ? 'Select a practice first'
                    : optionsLoading
                      ? 'Loading providers'
                      : providers.length
                        ? 'Search providers'
                        : 'No providers for this practice'
                }
                isDisabled={saving || !draft.practiceId || optionsLoading || !providers.length}
              />
              <p className="sn-field__error" role={errors.providerId ? 'alert' : undefined}>
                {errors.providerId || ''}
              </p>
            </div>

            <div className="sn-links__add">
              {editingId ? (
                <button type="button" className="btn btn-outline-light me-2" onClick={cancelEdit} disabled={saving}>
                  Cancel
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-primary d-flex align-items-center gap-2"
                onClick={() => void onAdd()}
                disabled={saving || !draft.practiceId || !draft.roleId}
              >
                {saving ? (
                  <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                ) : (
                  <Icon icon={editingId ? 'save' : 'plus'} size={15} />
                )}
                {saving ? (editingId ? 'Saving…' : 'Adding…') : editingId ? 'Save changes' : 'Add practice'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
