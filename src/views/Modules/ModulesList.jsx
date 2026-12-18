import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './components/Icon'
import Modal from './components/Modal'
import { useModuleTree, useSaveModules, useDeleteModule } from '../../query/hooks/useModules'
import { getModuleById } from './modulesApi'
import {
  collectParentOptions,
  descendantIds,
  filterTree,
  flattenTree,
  getMaxDepth,
  suggestValue,
  toId,
  toParentId,
  toText,
  validateModuleField
} from './modulesSafe'
import { LIMITS } from './constants'
import './modules.css'

/* ───────────────────────────── small pieces ───────────────────────────── */

function StatCard({ label, value, icon, color }) {
  return (
    <div className='mod-stat'>
      <span className='mod-stat-icon' style={{ background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
        <Icon icon={icon} size={18} style={{ color }} />
      </span>
      <div>
        <p className='mod-stat-label'>{label}</p>
        <p className='mod-stat-value'>{value}</p>
      </div>
    </div>
  )
}

function FieldError({ children }) {
  if (!children) return null
  return <p className='mod-field-error'>{children}</p>
}

/** Error banner. Generic message + correlation ID only — never a server body. */
export function ErrorBanner({ message, correlationId, onDismiss }) {
  if (!message) return null

  return (
    <div className='mod-error' role='alert'>
      <Icon icon='alert' size={18} style={{ flex: '0 0 auto', marginTop: 2 }} />
      <div style={{ flex: 1 }}>
        <p className='mb-0'>{message}</p>
        {correlationId ? (
          <p className='mod-correlation mb-0'>Reference: {correlationId}</p>
        ) : null}
      </div>
      {onDismiss ? (
        <button type='button' className='mod-close' onClick={onDismiss} aria-label='Dismiss message'>
          <Icon icon='close' size={16} />
        </button>
      ) : null}
    </div>
  )
}

/* ───────────────────────────── tree row ───────────────────────────── */

const DEPTH_COLORS = [
  'var(--mod-depth-1)',
  'var(--mod-depth-2)',
  'var(--mod-depth-3)',
  'var(--mod-depth-4)',
  'var(--mod-depth-5)'
]

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function Highlight({ text, query }) {
  const needle = String(query || '').trim()
  if (!needle) return <>{text}</>
  const regex = new RegExp(`(${escapeRegExp(needle)})`, 'gi')
  return (
    <>
      {String(text || '')
        .split(regex)
        .map((part, index) =>
          regex.test(part) ? (
            <span key={index} className='mod-highlight'>
              {part}
            </span>
          ) : (
            <React.Fragment key={index}>{part}</React.Fragment>
          )
        )}
    </>
  )
}

function ModuleNodeRow({ node, depth, expandedIds, onToggleExpand, onAddChild, onEdit, onDelete, searchQuery }) {
  const hasChildren = Array.isArray(node.children) && node.children.length > 0
  const isExpanded = expandedIds.has(node.id)
  const loginIdentifiers = [node.name, node.value].map(value => String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ''))
  const isLoginModule = loginIdentifiers.some(value => value === 'login' || value === 'loginmodule')
  const color = DEPTH_COLORS[depth % DEPTH_COLORS.length]

  return (
    <li className='mod-tree-node'>
      <div className='mod-tree-row'>
        {hasChildren ? (
          <button
            type='button'
            className='mod-tree-toggle'
            onClick={() => onToggleExpand(node.id)}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.name || 'module'}`}
          >
            <Icon icon={isExpanded ? 'chevronDown' : 'chevronRight'} size={16} />
          </button>
        ) : (
          <span className='mod-tree-spacer' aria-hidden='true' />
        )}

        <span className='mod-tree-badge' style={{ background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
          <Icon icon={hasChildren ? 'folder' : 'leaf'} size={14} style={{ color }} />
        </span>

        <span className='mod-tree-name'>
          <Highlight text={node.name || '(unnamed)'} query={searchQuery} />
        </span>

        {/* {node.value ? (
          <span className='mod-tree-value'>
            <Highlight text={node.value} query={searchQuery} />
          </span>
        ) : null} */}

        <span className='mod-tree-actions'>
          <button
            type='button'
            className='mod-btn mod-btn-icon'
            onClick={() => onAddChild(node)}
            title={`Add a module under ${node.name || 'this module'}`}
            aria-label={`Add a module under ${node.name || 'this module'}`}
          >
            <Icon icon='plus' size={15} />
          </button>
          {!isLoginModule ? (
            <>
              <button
                type='button'
                className='mod-btn mod-btn-icon'
                onClick={() => onEdit(node)}
                title={`Edit ${node.name || 'module'}`}
                aria-label={`Edit ${node.name || 'module'}`}
              >
                <Icon icon='edit' size={15} />
              </button>
              <button
                type='button'
                className='mod-btn mod-btn-icon mod-btn-danger'
                onClick={() => onDelete(node)}
                title={`Delete ${node.name || 'module'}`}
                aria-label={`Delete ${node.name || 'module'}`}
              >
                <Icon icon='trash' size={15} />
              </button>
            </>
          ) : null}
        </span>
      </div>

      {hasChildren && isExpanded ? (
        <ul className='mod-tree-children'>
          {node.children.map(child => (
            <ModuleNodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              onAddChild={onAddChild}
              onEdit={onEdit}
              onDelete={onDelete}
              searchQuery={searchQuery}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/* ───────────────────────────── main ───────────────────────────── */

export default function ModulesList() {
  /*
   * React Query owns the module tree now. The hook already normalises the
   * payload through modulesSafe, caches it for 5 min and dedupes concurrent
   * callers — three screens (ModulesList, RolesList, RightsList) now share one
   * network round-trip.
   */
  const treeQuery = useModuleTree()
  const tree = treeQuery.tree
  const isLoading = treeQuery.isLoading
  const loadError = treeQuery.error?.message || ''
  const loadCorrelation = treeQuery.error?.correlationId || ''

  const saveModulesMutation = useSaveModules()
  const deleteModuleMutation = useDeleteModule()

  const [searchQuery, setSearchQuery] = useState('')
  const [expandedIds, setExpandedIds] = useState(new Set())

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingModule, setEditingModule] = useState(null)
  const [parentModule, setParentModule] = useState(null)
  const [form, setForm] = useState({ name: '', value: '', parentId: null })
  const [touched, setTouched] = useState(new Set())
  const [formErrors, setFormErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [submitCorrelation, setSubmitCorrelation] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  /* delete */
  const [moduleToDelete, setModuleToDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleteCorrelation, setDeleteCorrelation] = useState('')

  const isSubmitting = saveModulesMutation.isPending
  /* Edit: the tree's `value` is null, so the full record is fetched by id. */
  const [isLoadingModule, setIsLoadingModule] = useState(false)
  const editFetchRef = useRef(0)
  const isDeleting = deleteModuleMutation.isPending

  /*
   * When the tree arrives (or is refetched), auto-expand the root nodes. The
   * old implementation did this inside `load()`; with React Query the data
   * arrives through state, so the equivalent lives in an effect.
   */
  useEffect(() => {
    if (!tree || tree.length === 0) return
    setExpandedIds(previous => {
      const next = new Set(previous)
      for (const node of tree) next.add(node.id)
      return next
    })
  }, [tree])

  /* ── derived ─────────────────────────────────────────────────────────── */

  const allModules = useMemo(() => flattenTree(tree), [tree])
  const stats = useMemo(
    () => ({
      total: allModules.length,
      roots: tree.length,
      leaves: allModules.filter(item => !item.children || item.children.length === 0).length,
      depth: getMaxDepth(tree)
    }),
    [allModules, tree]
  )

  const displayed = useMemo(() => filterTree(tree, searchQuery), [tree, searchQuery])

  /**
   * Parent options: the node being edited and its whole subtree are excluded, so
   * a module can never be re-parented under itself (that would orphan the tree).
   */
  const parentOptions = useMemo(() => {
    if (!editingModule) return collectParentOptions(tree)
    const blocked = descendantIds(editingModule)
    return collectParentOptions(tree, editingModule.id, 0, blocked)
  }, [tree, editingModule])

  const parentOptionIds = useMemo(() => new Set(parentOptions.map(option => option.id)), [parentOptions])

  /* ── expansion ───────────────────────────────────────────────────────── */

  const toggleExpand = useCallback(id => {
    setExpandedIds(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const expandAll = () => setExpandedIds(new Set(allModules.map(node => node.id)))
  const collapseAll = () => setExpandedIds(new Set())

  /* ── form ────────────────────────────────────────────────────────────── */

  const resetForm = useCallback(() => {
    setForm({ name: '', value: '', parentId: null })
    setTouched(new Set())
    setFormErrors({})
    setSubmitError('')
    setSubmitCorrelation('')
  }, [])

  /* "Add module": the parent defaults to the "Login" root (every module in the
     app hangs under it) — falls back to the first root, or none, if absent. */
  const defaultParentId = useMemo(() => {
    const login = (tree || []).find(node => String(node.name || '').trim().toLowerCase() === 'login')
    const candidate = toParentId(login?.id ?? tree?.[0]?.id)
    return candidate && parentOptionIds.has(candidate) ? candidate : null
  }, [tree, parentOptionIds])

  const openCreateRoot = () => {
    setEditingModule(null)
    setParentModule(null)
    resetForm()
    setForm({ name: '', value: '', parentId: defaultParentId })
    setIsFormOpen(true)
  }

  const openCreateChild = parent => {
    setEditingModule(null)
    setParentModule(parent)
    resetForm()
    setForm({ name: '', value: '', parentId: toParentId(parent?.id) })
    setIsFormOpen(true)
  }

  const openEdit = module => {
    setEditingModule(module)
    setParentModule(null)
    resetForm()

    const candidate = toParentId(module?.parentId)
    setForm({
      name: toText(module?.name, LIMITS.NAME_MAX),
      value: toText(module?.value, LIMITS.VALUE_MAX),
      parentId: candidate && parentOptionIds.has(candidate) ? candidate : null
    })
    setIsFormOpen(true)

    /* GetModules returns `value: null` for every node — load the real record. */
    const ticket = ++editFetchRef.current
    setIsLoadingModule(true)
    getModuleById(module?.id)
      .then(raw => {
        if (ticket !== editFetchRef.current) return
        const record = Array.isArray(raw) ? raw[0] : (raw?.data ?? raw?.result ?? raw)
        if (!record || typeof record !== 'object') return
        setForm(previous => ({
          ...previous,
          name: toText(record.name ?? previous.name, LIMITS.NAME_MAX),
          value: toText(record.value ?? record.nodesvalues ?? previous.value, LIMITS.VALUE_MAX)
        }))
      })
      .catch(() => { /* keep whatever the tree had; the user can still type the value */ })
      .finally(() => { if (ticket === editFetchRef.current) setIsLoadingModule(false) })
  }

  const closeForm = () => {
    if (isSubmitting) return
    editFetchRef.current += 1
    setIsLoadingModule(false)
    setIsFormOpen(false)
    setEditingModule(null)
    setParentModule(null)
    resetForm()
  }

  const handleChange = event => {
    const { name, value } = event.target

    setTouched(previous => new Set(previous).add(name))
    setSubmitError('')

    if (name === 'name') {
      setForm(previous => ({
        ...previous,
        name: value,
        /* Auto-fill `value` until the user edits it themselves. */
        value: !editingModule && !touched.has('value') ? suggestValue(value) : previous.value
      }))
      setFormErrors(previous => ({
        ...previous,
        name: validateModuleField('name', value)
      }))
      return
    }

    if (name === 'value') {
      setForm(previous => ({ ...previous, value }))
      setFormErrors(previous => ({ ...previous, value: validateModuleField('value', value) }))
      return
    }

    if (name === 'parentId') {
      setForm(previous => ({ ...previous, parentId: toParentId(value) }))
    }
  }

  const handleBlur = event => {
    const { name, value } = event.target
    setTouched(previous => new Set(previous).add(name))
    if (name === 'name' || name === 'value') {
      setFormErrors(previous => ({ ...previous, [name]: validateModuleField(name, value) }))
    }
  }

  const fieldError = field => (touched.has(field) ? formErrors[field] : '')

  const handleSubmit = async event => {
    event.preventDefault()
    if (isSubmitting) return

    setSubmitError('')
    setSubmitCorrelation('')

    const nameError = validateModuleField('name', form.name)
    const valueError = validateModuleField('value', form.value)
    setFormErrors({ name: nameError, value: valueError })
    setTouched(new Set(['name', 'value']))

    if (nameError || valueError) {
      setSubmitError('Please fix the highlighted fields before saving.')
      return
    }

    /* Same payload shape as the source project: an ARRAY, id 0 = create. */
    const items = [
      {
        id: editingModule ? toId(editingModule.id) : 0,
        name: toText(form.name, LIMITS.NAME_MAX).trim(),
        value: toText(form.value, LIMITS.VALUE_MAX).trim(),
        parentId: toParentId(form.parentId)
      }
    ]

    try {
      const response = await saveModulesMutation.mutateAsync({ items })

      /* Extract server message (handles both JSON and plain text responses). */
      const serverMessage =
        (typeof response === 'string' && response.trim()) ||
        response?.message ||
        response?.Message ||
        response?.data?.message ||
        response?.data?.Message ||
        ''

      const label = toText(form.name, LIMITS.NAME_MAX)
      setSuccessMessage(
        serverMessage ||
          (editingModule
            ? `Module "${label}" was updated.`
            : `Module "${label}" was created.`)
      )

      /*
       * The mutation invalidates the tree cache (and all role/rights caches
       * that reference modules). React Query refetches automatically — no
       * manual load() call is needed here.
       */
      setIsFormOpen(false)
      setEditingModule(null)
      setParentModule(null)
      resetForm()
    } catch (error) {
      setSubmitError(error?.message || 'Could not save the module.')
      setSubmitCorrelation(error?.correlationId || '')
    }
  }

  /* ── delete ──────────────────────────────────────────────────────────── */

  const askDelete = module => {
    setDeleteError('')
    setDeleteCorrelation('')
    setModuleToDelete(module)
  }

  const closeDelete = () => {
    if (isDeleting) return
    setModuleToDelete(null)
    setDeleteError('')
    setDeleteCorrelation('')
  }

  const handleConfirmDelete = async () => {
    if (!moduleToDelete || isDeleting) return

    setDeleteError('')
    setDeleteCorrelation('')

    try {
      const response = await deleteModuleMutation.mutateAsync({ id: moduleToDelete.id })

      /* Extract server message (handles both JSON and plain text responses). */
      const serverMessage =
        (typeof response === 'string' && response.trim()) ||
        response?.message ||
        response?.Message ||
        response?.data?.message ||
        response?.data?.Message ||
        ''

      const label = toText(moduleToDelete.name, LIMITS.NAME_MAX) || `Module #${moduleToDelete.id}`
      setSuccessMessage(serverMessage || `Module "${label}" was deleted.`)
      setModuleToDelete(null)
    } catch (error) {
      setDeleteError(error?.message || 'Could not delete the module.')
      setDeleteCorrelation(error?.correlationId || '')
    }
  }

  /* ── render ──────────────────────────────────────────────────────────── */

  const mode = editingModule ? 'edit' : 'create'
  const parentName = parentModule?.name || ''
  const deleteHasChildren =
    moduleToDelete && Array.isArray(moduleToDelete.children) && moduleToDelete.children.length > 0

  return (
    <section aria-label='Modules'>
      <div className='mod-stats'>
        <StatCard label='Total Modules' value={stats.total} icon='grid' color='var(--mod-depth-1)' />
        <StatCard label='Root Modules' value={stats.roots} icon='tree' color='var(--mod-depth-2)' />
        <StatCard label='Leaf Modules' value={stats.leaves} icon='leaf' color='var(--mod-depth-3)' />
        <StatCard label='Max Depth' value={stats.depth} icon='depth' color='var(--mod-depth-4)' />
      </div>

      {loadError ? (
        <ErrorBanner
          message={loadError}
          correlationId={loadCorrelation}
          onDismiss={() => treeQuery.refetch()}
        />
      ) : null}

      <div className='mod-toolbar'>
        <div className='mod-search'>
          <input
            type='search'
            className='mod-input'
            placeholder='Search modules by name or value…'
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
            aria-label='Search modules'
          />
          {searchQuery ? (
            <button
              type='button'
              className='mod-search-clear'
              onClick={() => setSearchQuery('')}
              aria-label='Clear search'
            >
              <Icon icon='close' size={15} />
            </button>
          ) : null}
        </div>

        <button type='button' className='mod-btn' onClick={expandAll} disabled={isLoading || stats.total === 0}>
          <Icon icon='plus' size={15} /> Expand all
        </button>
        <button type='button' className='mod-btn' onClick={collapseAll} disabled={isLoading || stats.total === 0}>
          <Icon icon='unlink' size={15} /> Collapse all
        </button>
        <button type='button' className='mod-btn mod-btn-primary' onClick={openCreateRoot}>
          <Icon icon='plus' size={15} /> Add module
        </button>
      </div>

      {isLoading ? (
        <div className='mod-loading'>
          <span className='mod-spinner' />
          <span>Loading modules…</span>
        </div>
      ) : displayed.length === 0 ? (
        <div className='mod-empty'>
          <Icon icon='grid' size={26} />
          <p className='mod-empty-title'>{searchQuery ? 'No matching modules' : 'No modules yet'}</p>
          <p className='mb-0'>
            {searchQuery ? 'Try a different search term.' : 'Add your first module to build the hierarchy.'}
          </p>
        </div>
      ) : (
        <ul className='mod-tree'>
          {displayed.map(node => (
            <ModuleNodeRow
              key={node.id}
              node={node}
              depth={0}
              expandedIds={expandedIds}
              onToggleExpand={toggleExpand}
              onAddChild={openCreateChild}
              onEdit={openEdit}
              onDelete={askDelete}
              searchQuery={searchQuery}
            />
          ))}
        </ul>
      )}

      {/* ── create / edit ─────────────────────────────────────────────── */}
      <Modal
        isOpen={isFormOpen}
        onClose={closeForm}
        closeDisabled={isSubmitting}
        title={mode === 'edit' ? 'Edit module' : parentName ? 'Add sub-module' : 'Add module'}
        subtitle={
          mode === 'edit'
            ? 'Changing a module affects every role that has it granted.'
            : parentName
              ? `Will be created under "${parentName}".`
              : 'Creates a top-level module.'
        }
        footer={
          <>
            <button type='button' className='mod-btn' onClick={closeForm} disabled={isSubmitting}>
              Cancel
            </button>
            <button
              type='submit'
              form='module-form'
              className='mod-btn mod-btn-primary'
              disabled={isSubmitting || isLoadingModule}
            >
              {isSubmitting ? 'Saving…' : isLoadingModule ? 'Loading…' : mode === 'edit' ? 'Save changes' : 'Create module'}
            </button>
          </>
        }
      >
        <form id='module-form' onSubmit={handleSubmit} noValidate>
          {submitError ? <ErrorBanner message={submitError} correlationId={submitCorrelation} /> : null}

          <div className='mod-field'>
            <label className='mod-label' htmlFor='module-name'>
              Module name<span className='mod-required'>*</span>
            </label>
            <input
              id='module-name'
              name='name'
              type='text'
              className={`mod-input ${fieldError('name') ? 'is-invalid' : ''}`}
              value={form.name}
              onChange={handleChange}
              onBlur={handleBlur}
              maxLength={LIMITS.NAME_MAX}
              required
              autoComplete='off'
              aria-invalid={Boolean(fieldError('name'))}
              aria-describedby='module-name-error'
            />
            <FieldError>{fieldError('name')}</FieldError>
            <span id='module-name-error' className='mod-help'>
              Shown in the menu and permission tree.
            </span>
          </div>

          <div className='mod-field'>
            <label className='mod-label' htmlFor='module-value'>
              Module value<span className='mod-required'>*</span>
            </label>
            <input
              id='module-value'
              name='value'
              type='text'
              className={`mod-input ${fieldError('value') ? 'is-invalid' : ''}`}
              value={form.value}
              placeholder={isLoadingModule ? 'Loading…' : undefined}
              disabled={isLoadingModule}
              onChange={handleChange}
              onBlur={handleBlur}
              maxLength={LIMITS.VALUE_MAX}
              required
              autoComplete='off'
              aria-invalid={Boolean(fieldError('value'))}
            />
            <FieldError>{fieldError('value')}</FieldError>
            <span className='mod-help'>Letters, hyphens and underscores only. Must be unique.</span>
          </div>

          <div className='mod-field'>
            <label className='mod-label' htmlFor='module-parent'>
              Parent module
            </label>
            <select
              id='module-parent'
              name='parentId'
              className='mod-select'
              value={form.parentId == null ? '' : String(form.parentId)}
              onChange={handleChange}
            >
              <option value=''>— None (top level) —</option>
              {parentOptions.map(option => (
                <option key={option.id} value={String(option.id)}>
                  {`${'— '.repeat(option.depth)}${option.name || `Module #${option.id}`}`}
                </option>
              ))}
            </select>
            <span className='mod-help'>A module cannot be moved under itself or its own children.</span>
          </div>
        </form>
      </Modal>

      {/* ── delete confirm ────────────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(moduleToDelete)}
        onClose={closeDelete}
        closeDisabled={isDeleting}
        title='Delete module?'
        subtitle='This permanently removes the module and revokes it from every role that had it granted.'
        footer={
          <>
            <button
              type='button'
              className='mod-btn'
              onClick={closeDelete}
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
              {isDeleting ? 'Deleting…' : 'Delete module'}
            </button>
          </>
        }
      >
        {deleteError ? <ErrorBanner message={deleteError} correlationId={deleteCorrelation} /> : null}
        <p className='mb-0'>
          <strong>{moduleToDelete?.name || 'This module'}</strong> will be permanently removed.
        </p>
        {deleteHasChildren ? (
          <p className='mod-help' style={{ marginTop: '0.5rem', color: 'var(--mod-error)' }}>
            ⚠ This module has {moduleToDelete.children.length} sub-module
            {moduleToDelete.children.length === 1 ? '' : 's'}. Deleting it may affect them too.
          </p>
        ) : null}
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
