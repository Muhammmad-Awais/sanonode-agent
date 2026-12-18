import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Icon from './components/Icon'
import Select from '../../components/sn/Select'
import Modal from './components/Modal'
import { ErrorBanner } from './ModulesList'
import { canSeeAllPractices } from './modulesApi'
import {
  usePractices,
  useRoles,
  useSaveRole
} from '../../query/hooks/useModules'
import {
  roleStatus,
  toText,
  validateRoleField
} from './modulesSafe'
import { ALL_PRACTICES, LIMITS } from './constants'
import './modules.css'

/* ───────────────────────────── main ───────────────────────────── */

export default function RolesList() {
  const maySeeAll = useMemo(() => canSeeAllPractices(), [])

  /* ── practices (shared cache with RightsList) ────────────────────────── */
  const practicesQuery = usePractices()
  const practices = practicesQuery.practices
  const isLoadingPractices = practicesQuery.isLoading
  /* Infinite scroll: next page of practices when the menu hits the bottom. */
  const loadMorePractices = () => { if (practicesQuery.hasNextPage && !practicesQuery.isFetchingNextPage) practicesQuery.fetchNextPage() }
  const practiceOptionsFoot = practicesQuery.isFetchingNextPage ? [{ value: '__more__', label: 'Loading more…', isDisabled: true }] : []

  const [selectedPracticeId, setSelectedPracticeId] = useState('')

  useEffect(() => {
    if (selectedPracticeId) return
    if (isLoadingPractices) return
    if (maySeeAll) {
      setSelectedPracticeId(ALL_PRACTICES)
      return
    }
    if (practices[0]) setSelectedPracticeId(String(practices[0].id))
  }, [practices, isLoadingPractices, maySeeAll, selectedPracticeId])

  /* ── roles (per practice, cached per effective id) ───────────────────── */
  const rolesQuery = useRoles(selectedPracticeId)
  const roles = rolesQuery.roles
  const isLoadingRoles = rolesQuery.isFetching
  const rolesError = rolesQuery.error?.message || ''
  const rolesCorrelation = rolesQuery.error?.correlationId || ''

  const saveRoleMutation = useSaveRole()

  const [roleSearch, setRoleSearch] = useState('')

  /* role form */
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingRole, setEditingRole] = useState(null)
  const [form, setForm] = useState({ practiceId: '', name: '', description: '' })
  const [touched, setTouched] = useState(new Set())
  const [formErrors, setFormErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [submitCorrelation, setSubmitCorrelation] = useState('')
  const isSubmitting = saveRoleMutation.isPending

  /* delete */
  const [roleToDelete, setRoleToDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleteCorrelation, setDeleteCorrelation] = useState('')
  const isDeleting = saveRoleMutation.isPending && Boolean(roleToDelete)

  const [successMessage, setSuccessMessage] = useState('')

  /* ── derived ─────────────────────────────────────────────────────────── */

  const visibleRoles = useMemo(() => {
    const needle = toText(roleSearch, LIMITS.NAME_MAX).toLowerCase()
    if (!needle) return roles
    return roles.filter(
      role =>
        role.name.toLowerCase().includes(needle) ||
        role.description.toLowerCase().includes(needle)
    )
  }, [roles, roleSearch])

  /* ── role form ───────────────────────────────────────────────────────── */

  const openCreate = () => {
    setEditingRole(null)
    setTouched(new Set())
    setFormErrors({})
    setSubmitError('')
    setSubmitCorrelation('')
    setForm({
      practiceId: selectedPracticeId && selectedPracticeId !== ALL_PRACTICES ? selectedPracticeId : '',
      name: '',
      description: ''
    })
    setIsFormOpen(true)
  }

  const openEdit = role => {
    setEditingRole(role)
    setTouched(new Set())
    setFormErrors({})
    setSubmitError('')
    setSubmitCorrelation('')
    setForm({
      practiceId: role.practiceId ? String(role.practiceId) : '',
      name: role.name,
      description: role.description
    })
    setIsFormOpen(true)
  }

  const closeForm = () => {
    if (isSubmitting) return
    setIsFormOpen(false)
    setEditingRole(null)
  }

  const handleValueChange = (name, value) => {
    setTouched(previous => new Set(previous).add(name))
    setSubmitError('')
    setForm(previous => ({ ...previous, [name]: value }))
    setFormErrors(previous => ({ ...previous, [name]: validateRoleField(name, value) }))
  }

  const handleChange = event => handleValueChange(event.target.name, event.target.value)

  const handleValueBlur = (name, value) => {
    setTouched(previous => new Set(previous).add(name))
    setFormErrors(previous => ({ ...previous, [name]: validateRoleField(name, value) }))
  }

  const handleBlur = event => handleValueBlur(event.target.name, event.target.value)

  const fieldError = field => (touched.has(field) ? formErrors[field] : '')

  const handleSubmit = async event => {
    event.preventDefault()
    if (isSubmitting) return

    const errors = {
      practiceId: validateRoleField('practiceId', form.practiceId),
      name: validateRoleField('name', form.name),
      description: validateRoleField('description', form.description)
    }

    setFormErrors(errors)
    setTouched(new Set(['practiceId', 'name', 'description']))

    if (errors.practiceId || errors.name || errors.description) {
      setSubmitError('Please fix the highlighted fields before saving.')
      return
    }

    setSubmitError('')
    setSubmitCorrelation('')

    try {
      await saveRoleMutation.mutateAsync({
        role: {
          id: editingRole ? editingRole.id : 0,
          name: form.name,
          description: form.description,
          practiceId: form.practiceId,
          inactive: false
        }
      })

      setSuccessMessage(
        editingRole ? `Role "${toText(form.name)}" was updated.` : `Role "${toText(form.name)}" was created.`
      )
      setIsFormOpen(false)
      setEditingRole(null)
    } catch (error) {
      setSubmitError(error?.message || 'Could not save the role.')
      setSubmitCorrelation(error?.correlationId || '')
    }
  }

  /* ── delete (soft delete: same record with inactive:true) ────────────── */

  const handleConfirmDelete = async () => {
    if (!roleToDelete || isDeleting) return

    setDeleteError('')
    setDeleteCorrelation('')

    try {
      await saveRoleMutation.mutateAsync({
        role: {
          id: roleToDelete.id,
          name: roleToDelete.name,
          description: roleToDelete.description,
          practiceId: roleToDelete.practiceId,
          inactive: true
        }
      })

      const name = roleToDelete.name || 'this role'
      setRoleToDelete(null)
      setSuccessMessage(`Role "${name}" was deactivated.`)
    } catch (error) {
      setDeleteError(error?.message || 'Could not deactivate the role.')
      setDeleteCorrelation(error?.correlationId || '')
    }
  }

  /* ── render ──────────────────────────────────────────────────────────── */

  return (
    <section aria-label='Roles'>
      {/* practice filter */}
      <div className='mod-toolbar'>
        <div className='mod-toolbar-field'>
          <label className='mod-label' htmlFor='roles-practice'>Practice</label>
          <Select
            inputId='roles-practice'
            className='mod-react-select mod-toolbar-select-wide'
            options={[
              ...(maySeeAll ? [{ value: ALL_PRACTICES, label: 'All practices' }] : []),
              ...practices.map(practice => ({ value: String(practice.id), label: practice.name })),
              ...practiceOptionsFoot
            ]}
            onMenuScrollToBottom={loadMorePractices}
            value={selectedPracticeId}
            onChange={setSelectedPracticeId}
            placeholder={isLoadingPractices ? 'Loading practices…' : 'Select a practice'}
            disabled={isLoadingPractices || practices.length === 0}
            loading={isLoadingPractices}
            isClearable={false}
            noOptionsMessage={() => 'No practices available'}
          />
        </div>

        <div className='mod-toolbar-field mod-toolbar-field-search'>
          <label className='mod-label' htmlFor='roles-search'>Search roles</label>
          <div className='mod-search'>
            <input
              id='roles-search'
              type='search'
              className='mod-input'
              placeholder='Search roles…'
              value={roleSearch}
              onChange={event => setRoleSearch(event.target.value)}
              aria-label='Search roles'
            />
          </div>
        </div>

        <button
          type='button'
          className='mod-btn mod-btn-primary mod-toolbar-control-btn'
          onClick={openCreate}
          disabled={isLoadingPractices || !selectedPracticeId}
        >
          <Icon icon='plus' size={15} /> Add role
        </button>
      </div>

      {rolesError ? (
        <ErrorBanner
          message={rolesError}
          correlationId={rolesCorrelation}
          onDismiss={() => rolesQuery.refetch()}
        />
      ) : null}

      {/* ── roles table ─────────────────────────────────────────────── */}
      <div>
        <h3 className='mod-label' style={{ marginBottom: '0.5rem' }}>
          Roles {roles.length > 0 ? `(${roles.length})` : ''}
        </h3>

        {isLoadingRoles ? (
          <div className='mod-loading'>
            <span className='mod-spinner' />
            <span>Loading roles…</span>
          </div>
        ) : visibleRoles.length === 0 ? (
          <div className='mod-empty'>
            <Icon icon='shield' size={26} />
            <p className='mod-empty-title'>{roleSearch ? 'No matching roles' : 'No roles yet'}</p>
            <p className='mb-0'>
              {roleSearch ? 'Try a different search term.' : 'Add a role to start assigning permissions.'}
            </p>
          </div>
        ) : (
          <div className='mod-table-wrap'>
            <table className='mod-table'>
              <caption className='visually-hidden'>Roles for the selected practice</caption>
              <thead>
                <tr>
                  <th scope='col'>Role name</th>
                  <th scope='col'>Status</th>
                  <th scope='col' style={{ textAlign: 'right' }}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRoles.map(role => (
                  <tr key={role.id}>
                    <td>
                      <span className='mod-tree-name'>{role.name || `Role #${role.id}`}</span>
                      {role.description ? (
                        <span
                          className='mod-help'
                          style={{ display: 'block', overflowWrap: 'anywhere' }}
                        >
                          {role.description}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={`mod-badge ${
                          role.inactive ? 'mod-badge-inactive' : 'mod-badge-active'
                        }`}
                      >
                        {roleStatus(role)}
                      </span>
                    </td>
                    <td>
                      <span className='mod-table-actions'>
                        <button
                          type='button'
                          className='mod-btn mod-btn-icon'
                          onClick={() => openEdit(role)}
                          title={`Edit ${role.name || 'role'}`}
                          aria-label={`Edit ${role.name || 'role'}`}
                        >
                          <Icon icon='edit' size={15} />
                        </button>
                        <button
                          type='button'
                          className='mod-btn mod-btn-icon mod-btn-danger'
                          onClick={() => {
                            setDeleteError('')
                            setDeleteCorrelation('')
                            setRoleToDelete(role)
                          }}
                          title={`Deactivate ${role.name || 'role'}`}
                          aria-label={`Deactivate ${role.name || 'role'}`}
                        >
                          <Icon icon='trash' size={15} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── role form ─────────────────────────────────────────────────── */}
      <Modal
        isOpen={isFormOpen}
        onClose={closeForm}
        closeDisabled={isSubmitting}
        title={editingRole ? 'Edit role' : 'Add role'}
        subtitle={editingRole ? 'Changes apply to everyone with this role.' : 'Creates a new role for the selected practice.'}
        footer={
          <>
            <button type='button' className='mod-btn' onClick={closeForm} disabled={isSubmitting}>
              Cancel
            </button>
            <button type='submit' form='role-form' className='mod-btn mod-btn-primary' disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : editingRole ? 'Save changes' : 'Create role'}
            </button>
          </>
        }
      >
        <form id='role-form' onSubmit={handleSubmit} noValidate>
          {submitError ? <ErrorBanner message={submitError} correlationId={submitCorrelation} /> : null}

          <div className='mod-field'>
            <label className='mod-label' htmlFor='role-practice'>
              Practice<span className='mod-required'>*</span>
            </label>
            <Select
              inputId='role-practice'
              name='practiceId'
              className={`mod-react-select ${fieldError('practiceId') ? 'is-invalid' : ''}`}
              options={[...practices.map(practice => ({ value: String(practice.id), label: practice.name })), ...practiceOptionsFoot]}
              onMenuScrollToBottom={loadMorePractices}
              value={form.practiceId}
              onChange={value => handleValueChange('practiceId', value)}
              onBlur={() => handleValueBlur('practiceId', form.practiceId)}
              placeholder='— Select a practice —'
              disabled={isSubmitting || isLoadingPractices}
              loading={isLoadingPractices}
              isClearable={false}
              invalid={Boolean(fieldError('practiceId'))}
              noOptionsMessage={() => 'No practices available'}
            />
            <p className='mod-field-error'>{fieldError('practiceId')}</p>
          </div>

          <div className='mod-field'>
            <label className='mod-label' htmlFor='role-name'>
              Role name<span className='mod-required'>*</span>
            </label>
            <input
              id='role-name'
              name='name'
              type='text'
              className={`mod-input ${fieldError('name') ? 'is-invalid' : ''}`}
              value={form.name}
              onChange={handleChange}
              onBlur={handleBlur}
              maxLength={LIMITS.NAME_MAX}
              required
              autoComplete='off'
            />
            <p className='mod-field-error'>{fieldError('name')}</p>
          </div>

          <div className='mod-field'>
            <label className='mod-label' htmlFor='role-description'>
              Description<span className='mod-required'>*</span>
            </label>
            <textarea
              id='role-description'
              name='description'
              className={`mod-textarea ${fieldError('description') ? 'is-invalid' : ''}`}
              value={form.description}
              onChange={handleChange}
              onBlur={handleBlur}
              maxLength={LIMITS.DESCRIPTION_MAX}
              required
            />
            <p className='mod-field-error'>{fieldError('description')}</p>
            <span className='mod-help'>
              {form.description.length}/{LIMITS.DESCRIPTION_MAX} characters.
            </span>
          </div>
        </form>
      </Modal>

      {/* ── delete confirm ────────────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(roleToDelete)}
        onClose={() => (isDeleting ? undefined : setRoleToDelete(null))}
        closeDisabled={isDeleting}
        title='Deactivate role?'
        subtitle='This is a soft delete — the record is kept and can be reactivated later.'
        footer={
          <>
            <button
              type='button'
              className='mod-btn'
              onClick={() => setRoleToDelete(null)}
              disabled={isDeleting}
            >
              Cancel
            </button>
            <button
              type='button'
              className='mod-btn mod-btn-danger'
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? 'Deactivating…' : 'Deactivate role'}
            </button>
          </>
        }
      >
        {deleteError ? <ErrorBanner message={deleteError} correlationId={deleteCorrelation} /> : null}
        <p className='mb-0'>
          <strong>{roleToDelete?.name || 'This role'}</strong> will stop granting access. Users who
          currently have it will lose those permissions immediately.
        </p>
      </Modal>

      {/* ── success ───────────────────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(successMessage)}
        onClose={() => setSuccessMessage('')}
        title='Saved'
        footer={
          <button type='button' className='mod-btn mod-btn-primary' onClick={() => setSuccessMessage('')}>
            Continue
          </button>
        }
      >
        <div className='mod-success'>
          <span className='mod-success-icon'>
            <Icon icon='check' size={26} />
          </span>
          <p className='mb-0'>{successMessage}</p>
        </div>
      </Modal>
    </section>
  )
}