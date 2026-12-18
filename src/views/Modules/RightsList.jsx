/**
 * RightsList.jsx — rights for one role, saved through /Rights/*
 * ============================================================================
 * Endpoints unchanged from the source project:
 *
 *   POST /Practice/getPracticeList  { inactive, name }
 *   POST /Module/Roles              { practiceId }
 *   POST /Rights/getRights         { roleId } → FULL TREE with isChecked per node
 *   POST /Rights/AddRights          [ Rights DTO objects ]
 *
 * This screen renders the TREE returned by /Rights/getRights, not the global
 * module catalogue. That tree is the server's authoritative view of what this
 * role may see: `moduleName`, nested `children`, and `isChecked`. The checked
 * state the user edits is the one that gets POSTed back as a flat `moduleIds`.
 *
 * Deliberate differences from the source: no client-side `userType`
 * authorization, no raw server error bodies on screen, and all data access
 * through React Query (shared practices/roles cache with RolesList).
 * ============================================================================
 */
import React, { useCallback, useMemo, useRef, useState } from 'react'
import Icon from './components/Icon'
import Select from '../../components/sn/Select'
import ModuleTree from './components/ModuleTree'
import { ErrorBanner } from './ModulesList'
import { canSeeAllPractices } from './modulesApi'
import {
  usePractices,
  useRoles,
  useRights,
  useSaveRights
} from '../../query/hooks/useModules'
import { buildRightsDtos, descendantIds, toId, toText, toggleSingleNode } from './modulesSafe'
import { ALL_PRACTICES, LIMITS } from './constants'
import './modules.css'

export default function RightsList() {
  const maySeeAll = useMemo(() => canSeeAllPractices(), [])

  /* ── practices (shared cache with RolesList) ─────────────────────────── */
  const practicesQuery = usePractices()
  const practices = practicesQuery.practices
  const isLoadingPractices = practicesQuery.isLoading

  const [selectedPracticeId, setSelectedPracticeId] = useState('')

  /* ✅ Auto-select first practice — render-time guard, NOT useEffect.
   *    Fires once when data arrives, then the ref blocks it forever.       */
  const practiceAutoRef = useRef(false)
  if (!practiceAutoRef.current && !isLoadingPractices && !selectedPracticeId) {
    if (maySeeAll) {
      practiceAutoRef.current = true
      setSelectedPracticeId(ALL_PRACTICES)
    } else if (practices.length > 0) {
      practiceAutoRef.current = true
      setSelectedPracticeId(String(practices[0].id))
    }
  }

  /* ── roles for the practice ──────────────────────────────────────────── */
  const rolesQuery = useRoles(selectedPracticeId)
  const roles = rolesQuery.roles
  const isLoadingRoles = rolesQuery.isFetching
  const rolesError = rolesQuery.error?.message || ''
  const rolesCorrelation = rolesQuery.error?.correlationId || ''

  const [selectedRoleId, setSelectedRoleId] = useState('')

  /* ✅ Clear stale role when the roles list changes — render-time guard.   */
  const prevRolesRef = useRef(roles)
  if (roles !== prevRolesRef.current) {
    prevRolesRef.current = roles
    if (selectedRoleId && !roles.some(r => String(r.id) === String(selectedRoleId))) {
      setSelectedRoleId('')
    }
  }

  /* ── rights tree for the selected role ───────────────────────────────── */
  /* getRights needs the selected practice as well as the role. The roles list
     was loaded for this same practice, so the dropdown value is the right one
     (0 = "All practices"). */
  const rightsPracticeId = selectedPracticeId !== ALL_PRACTICES ? toId(selectedPracticeId) : 0
  const rightsQuery = useRights(selectedRoleId, rightsPracticeId)
  const rightsTree = rightsQuery.tree
  const savedIds = rightsQuery.checkedIds
  const isLoadingRights = rightsQuery.isFetching
  const rightsLoadError = rightsQuery.error?.message || ''
  const rightsLoadCorrelation = rightsQuery.error?.correlationId || ''

  /*
   * Working copy of the checkboxes. Re-seeded whenever the server copy
   * changes (role switch, after save-invalidation, etc).
   *
   * ✅ ROOT FIX: All useEffect-based sync has been removed.
   *    We use React's "adjust state during render" pattern instead.
   *    The ref guard ensures setState fires at most ONCE per content change.
   *    This CANNOT infinite-loop because:
   *      1. savedIdsKey is a string (primitive) — same value = no re-fire
   *      2. The ref is updated synchronously in the same render pass
   *      3. React's render-time setState re-renders immediately but the
   *         guard sees matching keys and does nothing on the second pass
   */
  const [checkedIds, setCheckedIds] = useState(() => new Set())

  /* "Login" is the entry right: without it the role cannot sign in at all, so
     it is always granted — rendered checked + disabled, kept through Clear,
     and always sent as granted on save. Matched by name (case-insensitive). */
  const lockedIds = useMemo(() => {
    const ids = new Set()
    const walk = nodes => {
      for (const node of nodes || []) {
        if (String(node.name || '').trim().toLowerCase() === 'login') ids.add(toId(node.id))
        if (node.children?.length) walk(node.children)
      }
    }
    walk(rightsTree)
    return ids
  }, [rightsTree])
  const withLocked = ids => {
    const next = new Set(ids)
    for (const id of lockedIds) if (id > 0) next.add(id)
    return next
  }

  const savedIdsKey = useMemo(() => {
    if (!savedIds || savedIds.size === 0) return ''
    return Array.from(savedIds).sort((a, b) => a - b).join(',')
  }, [savedIds])

  const lastSyncedKeyRef = useRef(savedIdsKey)
  if (savedIdsKey !== lastSyncedKeyRef.current) {
    lastSyncedKeyRef.current = savedIdsKey
    setCheckedIds(withLocked(savedIds))
  }

  const savedIdsRef = useRef(savedIds)
  savedIdsRef.current = savedIds

  const saveRightsMutation = useSaveRights()
  const isSaving = saveRightsMutation.isPending

  const [saveError, setSaveError] = useState('')
  const [saveCorrelation, setSaveCorrelation] = useState('')
  const error = rolesError || rightsLoadError || saveError
  const correlation = rolesError
    ? rolesCorrelation
    : rightsLoadError
      ? rightsLoadCorrelation
      : saveCorrelation

  const [moduleSearch, setModuleSearch] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  /* ── derived ─────────────────────────────────────────────────────────── */

  const selectedRole = useMemo(
    () => roles.find(role => String(role.id) === String(selectedRoleId)) || null,
    [roles, selectedRoleId]
  )

  const hasUnsavedChanges = useMemo(() => {
    const saved = savedIdsRef.current
    if (checkedIds.size !== saved.size) return true
    for (const id of checkedIds) if (!saved.has(id)) return true
    return false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkedIds, savedIdsKey])

  const grantedCount = checkedIds.size

  const totalCount = useMemo(() => {
    let count = 0
    const walk = nodes => {
      for (const node of nodes) {
        count += 1
        if (node.children?.length) walk(node.children)
      }
    }
    walk(rightsTree)
    return count
  }, [rightsTree])

  /* ── actions ─────────────────────────────────────────────────────────── */

  /* Checking a node grants ONLY that node (no silent grant of a subtree).
     Unchecking a node revokes it AND every descendant — a child right cannot
     stay granted under a parent that is revoked. Locked (Login) ids are never
     removed. Each changed node becomes one record in the AddRights payload. */
  const handleToggle = useCallback((node, nextChecked) => {
    if (lockedIds.has(toId(node?.id))) return // Login stays granted
    if (nextChecked) {
      setCheckedIds(previous => toggleSingleNode(previous, node, true))
      return
    }
    setCheckedIds(previous => {
      const next = new Set(previous)
      for (const id of descendantIds(node)) {
        const numeric = toId(id)
        if (numeric > 0 && !lockedIds.has(numeric)) next.delete(numeric)
      }
      return next
    })
  }, [lockedIds])

  const handleSelectAll = () => {
    const ids = new Set()
    const walk = nodes => {
      for (const node of nodes || []) {
        ids.add(node.id)
        if (node.children?.length) walk(node.children)
      }
    }
    walk(rightsTree)
    setCheckedIds(ids)
  }

  const handleClearAll = () => setCheckedIds(withLocked(new Set()))

  const handleSave = async () => {
    if (!selectedRoleId || isSaving) return

    setSaveError('')
    setSaveCorrelation('')

    try {
      const roleId = toId(selectedRoleId)
      const practiceId =
        toId(selectedRole?.practiceId) ||
        (selectedPracticeId !== ALL_PRACTICES ? toId(selectedPracticeId) : 0)

      if (roleId <= 0) {
        throw new Error('Could not determine the role for these rights.')
      }

      const rightsDtos = buildRightsDtos({
        tree: rightsTree,
        checkedIds,
        roleId,
        practiceId
      })

      if (rightsDtos.length === 0) {
        setSuccessMessage('There are no rights changes to save.')
        return
      }

      const response = await saveRightsMutation.mutateAsync({ roleId, rightsDtos })

      const serverMessage =
        (typeof response === 'string' && response.trim()) ||
        response?.message ||
        response?.Message ||
        response?.data?.message ||
        response?.data?.Message ||
        ''

      setSuccessMessage(
        serverMessage || `Rights for "${selectedRole?.name || 'this role'}" were saved.`
      )
    } catch (saveException) {
      setSaveError(saveException?.message || 'Could not save rights.')
      setSaveCorrelation(saveException?.correlationId || '')
    }
  }

  const roleIsActive = selectedRole ? !selectedRole.inactive : false
  const treeDisabled = !selectedRoleId || !roleIsActive || isLoadingRights

  /* ── render ──────────────────────────────────────────────────────────── */

  return (
    <section aria-label='Rights'>
      <div className='mod-toolbar'>
        <div className='mod-toolbar-field'>
          <label className='mod-label' htmlFor='rights-practice'>Practice</label>
          <Select
            inputId='rights-practice'
            className='mod-react-select'
            options={[
              ...(maySeeAll ? [{ value: ALL_PRACTICES, label: 'All practices' }] : []),
              ...practices.map(practice => ({ value: String(practice.id), label: practice.name }))
            ]}
            value={selectedPracticeId}
            onChange={setSelectedPracticeId}
            placeholder={isLoadingPractices ? 'Loading practices…' : 'Select a practice'}
            disabled={isLoadingPractices || practices.length === 0}
            loading={isLoadingPractices}
            isClearable={false}
            noOptionsMessage={() => 'No practices available'}
          />
        </div>

        <div className='mod-toolbar-field'>
          <label className='mod-label' htmlFor='rights-role'>Role</label>
          <Select
            inputId='rights-role'
            className='mod-react-select'
            options={roles.map(role => ({
              value: String(role.id),
              label: `${role.name || `Role #${role.id}`}${role.inactive ? ' (inactive)' : ''}`
            }))}
            value={selectedRoleId}
            onChange={setSelectedRoleId}
            placeholder={isLoadingRoles ? 'Loading roles…' : '— Select a role —'}
            disabled={isLoadingRoles || roles.length === 0}
            loading={isLoadingRoles}
            isClearable
            noOptionsMessage={() => 'No roles available'}
          />
        </div>

        <div className='mod-toolbar-field mod-toolbar-field-search'>
          <label className='mod-label' htmlFor='rights-module-search'>Search modules</label>
          <div className='mod-search'>
            <input
              id='rights-module-search'
              type='search'
              className='mod-input'
              placeholder='Search modules…'
              value={moduleSearch}
              onChange={event => setModuleSearch(event.target.value)}
              aria-label='Search modules'
            />
          </div>
        </div>

        <button type='button' className='mod-btn mod-toolbar-control-btn' onClick={handleSelectAll} disabled={treeDisabled}>
          Select all
        </button>
        <button type='button' className='mod-btn mod-toolbar-control-btn' onClick={handleClearAll} disabled={treeDisabled}>
          Clear
        </button>
      </div>

      {error ? (
        <ErrorBanner
          message={error}
          correlationId={correlation}
          onDismiss={() => {
            setSaveError('')
            setSaveCorrelation('')
            if (rolesError) rolesQuery.refetch()
            else if (rightsLoadError) rightsQuery.refetch()
          }}
        />
      ) : null}

      {!selectedRoleId ? (
        <div className='mod-empty'>
          <Icon icon='lock' size={26} />
          <p className='mod-empty-title'>Select a role</p>
          <p className='mb-0'>Pick a practice and a role to view and edit its rights.</p>
        </div>
      ) : (
        <>
          {/* ── role summary strip ──────────────────────────────────── */}
          <div
            className='mod-toolbar'
            style={{ marginBottom: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}
          >
            <span
              className='mod-tree-badge'
              style={{
                background: 'color-mix(in srgb, var(--mod-depth-1) 14%, transparent)',
                padding: '0.35rem 0.6rem'
              }}
            >
              <Icon icon='shield' size={14} style={{ color: 'var(--mod-depth-1)' }} />
            </span>
            <span className='mod-tree-name' style={{ fontWeight: 600 }}>
              {selectedRole?.name || `Role #${selectedRoleId}`}
            </span>
            <span
              className={`mod-badge ${
                selectedRole?.inactive ? 'mod-badge-inactive' : 'mod-badge-active'
              }`}
            >
              {selectedRole?.inactive ? 'Inactive' : 'Active'}
            </span>
            <span className='mod-badge mod-badge-active'>
              {grantedCount} / {totalCount} granted
            </span>
          
          </div>

          {!roleIsActive ? (
            <p className='mod-help' role='status'>
              This role is inactive. Reactivate it before changing rights.
            </p>
          ) : null}

          {isLoadingRights ? (
            <div className='mod-loading'>
              <span className='mod-spinner' />
              <span>Loading rights…</span>
            </div>
          ) : rightsTree.length === 0 ? (
            <div className='mod-empty'>
              <Icon icon='lock' size={26} />
              <p className='mod-empty-title'>No modules available for this role</p>
              <p className='mb-0'>Nothing to grant — the server returned an empty tree.</p>
            </div>
          ) : (
            <ModuleTree
              nodes={rightsTree}
              checkedIds={checkedIds}
              lockedIds={lockedIds}
              onToggle={handleToggle}
              disabled={treeDisabled}
              searchQuery={moduleSearch}
            />
          )}

          {hasUnsavedChanges ? (
            <div className='mod-changes-bar' role='status'>
              <span>Unsaved rights changes.</span>
              <span style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type='button'
                  className='mod-btn'
                  onClick={() => setCheckedIds(new Set(savedIdsRef.current))}
                  disabled={isSaving}
                >
                  Discard
                </button>
                <button
                  type='button'
                  className='mod-btn mod-btn-primary'
                  onClick={handleSave}
                  disabled={isSaving || treeDisabled}
                >
                  {isSaving ? 'Saving…' : 'Save rights'}
                </button>
              </span>
            </div>
          ) : null}
        </>
      )}

      {successMessage ? (
        <div
          className='mod-changes-bar'
          role='status'
          style={{ background: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.35)' }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <Icon icon='check' size={16} />
            {successMessage}
          </span>
          <button type='button' className='mod-btn' onClick={() => setSuccessMessage('')}>
            Dismiss
          </button>
        </div>
      ) : null}
    </section>
  )
}