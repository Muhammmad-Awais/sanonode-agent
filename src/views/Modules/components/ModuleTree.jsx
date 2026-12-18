/**
 * ModuleTree.jsx — module hierarchy with permission checkboxes
 * ============================================================================
 * Shared by RightsList and RolesList, which in the source project each carried
 * their own near-identical copy. One implementation means one place to audit.
 *
 * Behaviour preserved from the source:
 *   - checking a parent checks every descendant; unchecking clears them
 *   - a parent whose descendants are only *partly* checked renders indeterminate
 *   - search auto-expands so matches are visible
 *   - a disabled tree (no role selected / role inactive) cannot be modified
 *
 * Text is rendered as React children, so a module name containing markup is
 * shown literally and can never execute.
 * ============================================================================
 */
import React, { useCallback, useMemo, useState } from 'react'
import Icon from './Icon'
import { flattenTree } from '../modulesSafe'

const DEPTH_COLORS = [
  'var(--mod-depth-1)',
  'var(--mod-depth-2)',
  'var(--mod-depth-3)',
  'var(--mod-depth-4)',
  'var(--mod-depth-5)'
]

/** Escapes a string for literal use inside a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function Highlight({ text, query }) {
  const needle = String(query || '').trim()
  if (!needle) return <>{text}</>

  const regex = new RegExp(`(${escapeRegExp(needle)})`, 'gi')
  const parts = String(text || '').split(regex)

  return (
    <>
      {parts.map((part, index) =>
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

/** True when some, but not all, descendants are checked. */
function isIndeterminate(node, checkedIds) {
  if (checkedIds.has(node.id)) return false
  const descendants = flattenTree(node.children || [])
  return descendants.some(child => checkedIds.has(child.id))
}

function TreeNode({ node, depth, checkedIds, lockedIds, onToggle, disabled, expandedIds, onToggleExpand, searchQuery }) {
  const hasChildren = Array.isArray(node.children) && node.children.length > 0
  const isExpanded = expandedIds.has(node.id)
  const locked = Boolean(lockedIds && lockedIds.has(node.id))
  const checked = locked || checkedIds.has(node.id)
  const indeterminate = hasChildren ? isIndeterminate(node, checkedIds) : false
  const color = DEPTH_COLORS[depth % DEPTH_COLORS.length]

  const checkboxRef = useCallback(
    element => {
      if (element) element.indeterminate = indeterminate
    },
    [indeterminate]
  )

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

        <input
          type='checkbox'
          className='mod-check'
          checked={checked}
          ref={checkboxRef}
          disabled={disabled || locked}
          title={locked ? 'Login is always granted' : undefined}
          onChange={event => onToggle(node, event.target.checked)}
          aria-label={locked ? `${node.name || 'module'} (always granted)` : `${checked ? 'Revoke' : 'Grant'} ${node.name || 'module'}`}
        />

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
      </div>

      {hasChildren && isExpanded ? (
        <ul className='mod-tree-children'>
          {node.children.map(child => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              checkedIds={checkedIds}
              lockedIds={lockedIds}
              onToggle={onToggle}
              disabled={disabled}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              searchQuery={searchQuery}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/**
 * @param {Array}  nodes        normalised module tree
 * @param {Set}    checkedIds   currently granted module ids
 * @param {Function} onToggle   (node, nextChecked) => void
 * @param {boolean} disabled    true when nothing may be changed
 * @param {string} searchQuery  highlight + auto-expand term
 */
export default function ModuleTree({ nodes = [], checkedIds, lockedIds, onToggle, disabled = false, searchQuery = '' }) {
  const effectiveChecked = checkedIds instanceof Set ? checkedIds : new Set()

  const allIds = useMemo(() => flattenTree(nodes).map(node => node.id), [nodes])

  const [expandedIds, setExpandedIds] = useState(() => new Set(nodes.map(node => node.id)))

  /* Keep expansion in sync when the tree changes or a search is active. */
  const expanded = useMemo(() => {
    if (String(searchQuery || '').trim()) return new Set(allIds)
    const withChildren = new Set(expandedIds)
    for (const node of nodes) withChildren.add(node.id)
    return withChildren
  }, [expandedIds, nodes, allIds, searchQuery])

  const handleToggleExpand = useCallback(id => {
    setExpandedIds(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  if (!Array.isArray(nodes) || nodes.length === 0) {
    return (
      <div className='mod-empty'>
        <Icon icon='grid' size={26} />
        <p className='mod-empty-title'>No modules found</p>
        <p className='mb-0'>Add a module first, then come back to assign it.</p>
      </div>
    )
  }

  return (
    <ul className='mod-tree'>
      {nodes.map(node => (
        <TreeNode
          key={node.id}
          node={node}
          depth={0}
          checkedIds={effectiveChecked}
          lockedIds={lockedIds}
          onToggle={onToggle}
          disabled={disabled}
          expandedIds={expanded}
          onToggleExpand={handleToggleExpand}
          searchQuery={searchQuery}
        />
      ))}
    </ul>
  )
}
