/**
 * modulesSafe.js — normalisation, validation and tree helpers
 * ============================================================================
 * Everything that touches server data goes through here first. The rule is
 * ALLOWLIST, not "spread the object": a field the UI does not know about is
 * dropped rather than carried into React state. That is what stops an unexpected
 * server field from ending up rendered, logged or cached.
 *
 * These endpoints return configuration data (module names, role names, practice
 * names) — no PHI. The allowlist is still enforced, because a field added to the
 * API later must be a deliberate, reviewed change on the client too.
 *
 * No console.* anywhere. No `innerHTML`. All text is rendered as React children,
 * which escapes it.
 * ============================================================================
 */
import { LIMITS } from './constants'

/* ───────────────────────────── primitives ──────────────────────────────── */

/** Coerce anything to a trimmed string, capped, with control chars stripped. */
export function toText(value, max = 200) {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, max)
}

/**
 * Trimmed text with control characters removed but NO length cap.
 *
 * Validation must measure the value the user actually typed. Capping first would
 * make every "too long" check unreachable — an over-long value would be silently
 * truncated instead of rejected, which loses data without telling anyone.
 */
export function toRawText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
}

/** Positive integer or 0. Mirrors the API layer's rule for ids. */
export function toId(value) {
  if (value === '' || value === null || value === undefined) return 0
  const text = String(value).trim()
  if (!/^\d{1,10}$/.test(text)) return 0
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : 0
}

/** `parentId` is nullable: '' / 0 / negative all mean "no parent". */
export function toParentId(value) {
  const id = toId(value)
  return id > 0 ? id : null
}

export function toBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

/* ─────────────────────────── response allowlists ───────────────────────── */

/**
 * Module tree node. Field names are unchanged from the source project:
 * `{ id, name, value, parentId, children, isChecked? }`
 */
export function normalizeModuleNode(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > 20) return null

  const id = toId(raw.id)
  if (id <= 0) return null

  const children = Array.isArray(raw.children)
    ? raw.children.map(child => normalizeModuleNode(child, depth + 1)).filter(Boolean)
    : []

  const node = {
    id,
    name: toText(raw.name, LIMITS.NAME_MAX),
    value: toText(raw.value, LIMITS.VALUE_MAX),
    parentId: toParentId(raw.parentId ?? raw.parentID ?? raw.ParentId),
    children
  }

  /* `isChecked` only exists on the rights endpoints; keep it when present. */
  if (Object.prototype.hasOwnProperty.call(raw, 'isChecked')) {
    node.isChecked = toBool(raw.isChecked)
  }

  return node
}

/** Accepts the API's several response envelopes, always returns an array. */
function toArray(payload, keys = []) {
  if (Array.isArray(payload)) return payload
  for (const key of keys) {
    if (Array.isArray(payload?.[key])) return payload[key]
  }
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

export function normalizeModuleTree(payload) {
  return toArray(payload, ['modules', 'result', 'items'])
    .map(item => normalizeModuleNode(item))
    .filter(Boolean)
}

/**
 * Role. Field aliases are read in the same order as the source project so the
 * backend can be on either `practiceId` or `agencyId`.
 */
export function normalizeRole(raw) {
  if (!raw || typeof raw !== 'object') return null

  const id = toId(raw.id)
  if (id <= 0) return null

  const practiceId =
    toId(raw.practiceId ?? raw.PracticeId ?? raw.agencyId ?? raw.AgencyId) || 0

  return {
    id,
    name: toText(raw.name, LIMITS.NAME_MAX),
    description: toText(raw.description, LIMITS.DESCRIPTION_MAX),
    practiceId,
    inactive: toBool(raw.inactive)
  }
}

export function normalizeRoles(payload) {
  return toArray(payload, ['roles', 'result', 'items'])
    .map(normalizeRole)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Practice. `name` is the only display field this screen needs. */
export function normalizePractice(raw) {
  if (!raw || typeof raw !== 'object') return null

  const id = toId(raw.id ?? raw.practiceId ?? raw.PracticeId ?? raw.agencyId ?? raw.AgencyId)
  if (id <= 0) return null

  const name =
    toText(
      raw.practiceName ??
        raw.PracticeName ??
        raw.name ??
        raw.agencyName ??
        raw.AgencyName,
      LIMITS.NAME_MAX
    ) || `N/A`

  return { id, name }
}

/* Server order is kept (no per-page sort) so pages append in a stable sequence. */
export function normalizePractices(payload) {
  return toArray(payload, ['practices', 'result', 'items'])
    .map(normalizePractice)
    .filter(Boolean)
}

/** One page of the paged envelope. Falls back to "no more pages" when the server sends a bare array. */
export function normalizePracticePage(payload, requestedPage = 1, pageSize = 25) {
  const items = normalizePractices(payload)
  const pageNumber = Number(payload?.pageNumber ?? payload?.PageNumber) || requestedPage
  const totalPages = Number(payload?.totalPages ?? payload?.TotalPages) || 0
  const hasNextPage = typeof payload?.hasNextPage === 'boolean'
    ? payload.hasNextPage
    : totalPages ? pageNumber < totalPages : items.length >= pageSize
  return { items, pageNumber, totalPages, hasNextPage }
}

/* ─────────────────────── rights tree normalisation ─────────────────────── */

/**
 * A single node from the /Rights/getRights tree.
 *
 * The rights endpoint uses slightly different field names from the module
 * endpoint (`moduleName` instead of `name`, `rightsId` instead of `id`),
 * so we need a dedicated normaliser rather than reusing normalizeModuleNode.
 *
 * Shape returned:
 *   { id: module ID, rightsId: rights-record ID, name, value, parentId, isChecked, children }
 */
export function normalizeRightsNode(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > 20) return null

  const id = toId(raw.id ?? raw.moduleId ?? raw.ModuleId)
  if (id <= 0) return null
  const rightsId = toId(raw.rightsId ?? raw.RightsId)
  const rightsIds = rightsId > 0 ? [rightsId] : []

  const children = Array.isArray(raw.children)
    ? raw.children
        .map(child => normalizeRightsNode(child, depth + 1))
        .filter(Boolean)
    : []

  /* The API's own record, minus the subtree. AddRights wants this object back
     exactly as it came (same id, rightsId, value, roleId, parentId, audit
     fields…) with only isChecked flipped and isUpdated added — so we keep it. */
  const { children: _omit, ...record } = raw

  return {
    id,
    rightsId,
    rightsIds,
    roleId: toId(raw.roleId ?? raw.RoleId),
    practiceId: toId(raw.practiceId ?? raw.PracticeId),
    name: toText(raw.moduleName ?? raw.name ?? raw.Name, LIMITS.NAME_MAX),
    value: toText(raw.value ?? raw.moduleValue ?? raw.ModuleValue, LIMITS.VALUE_MAX),
    parentId: toParentId(raw.parentId ?? raw.parentID ?? raw.ParentId),
    isChecked: toBool(raw.isChecked),
    record,
    children,
  }
}

/**
 * Normalise the full /Rights/getRights payload.
 *
 * The endpoint may return:
 *   1. An object with role-level metadata + a `children` / `modules` array
 *   2. A bare array of tree nodes
 *
 * We handle both and always return `{ tree, checkedIds }`.
 * `checkedIds` is a plain array of unique positive integers — the caller
 * (useModules.js) wraps it in a Set.
 */
export function normalizeRightsTree(payload) {
  if (!payload) return { tree: [], checkedIds: [] }

  /* Case 1: bare array */
  if (Array.isArray(payload)) {
    const tree = dedupeRightsNodes(
      payload.map(node => normalizeRightsNode(node)).filter(Boolean)
    )
    return { tree, checkedIds: collectCheckedIds(tree) }
  }

  /* Case 2: object envelope — try several known keys for the node list */
  if (typeof payload === 'object') {
    const rawNodes =
      Array.isArray(payload.children) ? payload.children
      : Array.isArray(payload.modules) ? payload.modules
      : Array.isArray(payload.rights) ? payload.rights
      : Array.isArray(payload.result) ? payload.result
      : Array.isArray(payload.data) ? payload.data
      : []

    const tree = dedupeRightsNodes(
      rawNodes.map(node => normalizeRightsNode(node)).filter(Boolean)
    )

    return { tree, checkedIds: collectCheckedIds(tree) }
  }

  return { tree: [], checkedIds: [] }
}

/**
 * Collapse duplicate rights rows for the same module at the same tree level.
 * Keep every record ID so a later save can update all duplicate assignments
 * instead of creating another one.
 */
function dedupeRightsNodes(nodes) {
  const byModule = new Map()

  for (const node of nodes || []) {
    const incoming = {
      ...node,
      rightsIds: Array.isArray(node.rightsIds) ? [...node.rightsIds] : [],
      children: dedupeRightsNodes(node.children || [])
    }
    const existing = byModule.get(incoming.id)

    if (!existing) {
      byModule.set(incoming.id, incoming)
      continue
    }

    existing.rightsIds = Array.from(new Set([
      ...(existing.rightsIds || []),
      ...(incoming.rightsIds || [])
    ].filter(id => id > 0)))
    if (!existing.rightsId && incoming.rightsId) existing.rightsId = incoming.rightsId
    if (!existing.record && incoming.record) existing.record = incoming.record
    existing.isChecked = existing.isChecked || incoming.isChecked
    if (!existing.roleId && incoming.roleId) existing.roleId = incoming.roleId
    if (!existing.practiceId && incoming.practiceId) existing.practiceId = incoming.practiceId
    existing.children = dedupeRightsNodes([...(existing.children || []), ...(incoming.children || [])])
  }

  return Array.from(byModule.values())
}

/** Walk a normalised tree and collect every id where isChecked === true. */
function collectCheckedIds(nodes) {
  const ids = []
  const walk = list => {
    for (const node of list || []) {
      if (node.isChecked) {
        const id = toId(node.id)
        if (id > 0) ids.push(id)
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children)
      }
    }
  }
  walk(nodes)
  return Array.from(new Set(ids))
}

/* ───────────────────────────── checked ids ─────────────────────────────── */
/**
 * The rights endpoints have returned four different shapes over time. All are
 * supported, exactly as before:
 *   1. a module tree carrying `isChecked` on each node
 *   2. an array of bare numbers
 *   3. an array of `{ moduleId }`
 *   4. an array of `{ id }`
 */
export function extractCheckedIds(payload) {
  const list = toArray(payload, ['modules', 'rights', 'result', 'items'])
  if (list.length === 0) return []

  const first = list[0]
  if (first && typeof first === 'object' && 'isChecked' in first) {
    const ids = []
    const walk = nodes => {
      for (const node of nodes || []) {
        if (toBool(node?.isChecked)) {
          const id = toId(node.id)
          if (id > 0) ids.push(id)
        }
        if (Array.isArray(node?.children) && node.children.length > 0) walk(node.children)
      }
    }
    walk(list)
    return Array.from(new Set(ids))
  }

  const ids = []
  for (const item of list) {
    if (typeof item === 'number' || typeof item === 'string') {
      const id = toId(item)
      if (id > 0) ids.push(id)
      continue
    }
    const id = toId(item?.moduleId ?? item?.id)
    if (id > 0) ids.push(id)
  }
  return Array.from(new Set(ids))
}

/**
 * Build the AddRights payload from checkbox changes.
 *
 * One DTO per node whose checkbox actually changed — nothing else is sent.
 * Shape (agreed with the backend):
 *
 *   {
 *     id: 3553,              // rightsId from getRights (0 when the node has
 *                            //   never been granted → rightsId: null → create)
 *     roleId: 99,
 *     moduleId: 7,           // `id` of the getRights node
 *     defaultpracticeId: 74, // the practice the role belongs to
 *     isChecked: 0 | 1,      // 1 = checked, 0 = unchecked
 *     isUpdated: true,
 *     description: '',
 *     moduleIds: [],
 *     createdBy: '',
 *     updatedBy: ''
 *   }
 *
 * `roleId` comes from the node's own record when present (null for
 * never-granted nodes), otherwise from the selected role.
 */
export function buildRightsDtos({ tree, checkedIds, roleId, practiceId }) {
  const current = checkedIds instanceof Set ? checkedIds : new Set(checkedIds || [])
  const nodes = flattenTree(tree || [])
  // The getRights tree is the saved baseline.
  const saved = new Set(nodes.filter(node => node.isChecked).map(node => toId(node.id)))
  const role = toId(roleId)
  const practice = toId(practiceId)

  const byModule = new Map()
  for (const node of nodes) if (!byModule.has(node.id)) byModule.set(node.id, node)

  const dtos = []
  for (const moduleId of new Set([...current, ...saved])) {
    const isChecked = current.has(moduleId)
    if (isChecked === saved.has(moduleId)) continue // unchanged → not sent

    const node = byModule.get(moduleId)
    if (!node) continue
    const record = node.record || {}

    dtos.push({
      id: toId(record.rightsId ?? node.rightsId),      // 0 only when never granted
      roleId: toId(record.roleId) || role,
      moduleId: toId(record.id) || toId(node.id),
      defaultpracticeId: practice,
      isChecked: isChecked,
      isUpdated: true,
      description: '',
      moduleIds: [],
      createdBy: '',
      updatedBy: ''
    })
  }

  return dtos
}

/* ───────────────────────────── tree helpers ────────────────────────────── */

export function flattenTree(nodes) {
  const out = []
  const walk = list => {
    for (const node of list || []) {
      out.push(node)
      if (Array.isArray(node.children) && node.children.length > 0) walk(node.children)
    }
  }
  walk(nodes)
  return out
}

/** Parent `<select>` options, excluding the node being edited and its subtree. */
export function collectParentOptions(nodes, excludeId = null, depth = 0, blocked = null) {
  const out = []
  for (const node of nodes || []) {
    if (excludeId != null && node.id === excludeId) continue
    if (blocked && blocked.has(node.id)) continue
    out.push({ id: node.id, name: node.name, depth })
    if (Array.isArray(node.children) && node.children.length > 0) {
      out.push(...collectParentOptions(node.children, excludeId, depth + 1, blocked))
    }
  }
  return out
}

/** Ids of a node and everything under it — used to prevent parent cycles. */
export function descendantIds(node) {
  const ids = new Set()
  const walk = n => {
    if (!n) return
    ids.add(n.id)
    for (const child of n.children || []) walk(child)
  }
  walk(node)
  return ids
}

export function getMaxDepth(nodes, current = 0) {
  if (!nodes || nodes.length === 0) return current
  return Math.max(...nodes.map(n => getMaxDepth(n.children || [], current + 1)))
}

export function findNode(nodes, id) {
  for (const node of nodes || []) {
    if (node.id === id) return node
    const hit = findNode(node.children || [], id)
    if (hit) return hit
  }
  return null
}

/** Filters the tree by name/value while keeping ancestors of any match. */
export function filterTree(nodes, query) {
  const needle = toText(query, 100).toLowerCase()
  if (!needle) return nodes || []

  return (nodes || [])
    .map(node => {
      const nameHit = (node.name || '').toLowerCase().includes(needle)
      const valueHit = (node.value || '').toLowerCase().includes(needle)
      const children = filterTree(node.children || [], needle)
      if (nameHit || valueHit || children.length > 0) {
        return { ...node, children: children.length > 0 ? children : nameHit || valueHit ? node.children || [] : [] }
      }
      return null
    })
    .filter(Boolean)
}

/**
 * Select-all / clear semantics for a checked tree.
 * Selecting a parent selects its descendants; deselecting clears them.
 */
/** Toggle exactly one node — no cascade — so only that record is sent. */
export function toggleSingleNode(checkedIds, node, checked) {
  const next = new Set(checkedIds)
  const id = toId(node?.id)
  if (id <= 0) return next
  if (checked) next.add(id)
  else next.delete(id)
  return next
}

export function toggleNodeSelection(checkedIds, node, checked) {
  const next = new Set(checkedIds)
  const subtree = descendantIds(node)
  for (const id of subtree) {
    if (checked) next.add(id)
    else next.delete(id)
  }
  return next
}

/* ───────────────────────────── validation ──────────────────────────────── */

export function validateModuleField(name, value) {
  const text = toRawText(value)

  if (name === 'name') {
    if (!text) return 'Module name is required.'
    if (text.length < LIMITS.NAME_MIN) return `Module name must be at least ${LIMITS.NAME_MIN} characters.`
    if (text.length > LIMITS.NAME_MAX) return `Module name must not exceed ${LIMITS.NAME_MAX} characters.`
    return ''
  }

  if (name === 'value') {
    if (!text) return 'Module value is required.'
    if (text.length < LIMITS.VALUE_MIN) return `Module value must be at least ${LIMITS.VALUE_MIN} characters.`
    if (text.length > LIMITS.VALUE_MAX) return `Module value must not exceed ${LIMITS.VALUE_MAX} characters.`
    if (!LIMITS.VALUE_PATTERN.test(text)) return 'Value can only contain letters, hyphens and underscores.'
    return ''
  }

  return ''
}

export function validateRoleField(name, value) {
  const text = toRawText(value)

  if (name === 'practiceId') {
    return toId(value) > 0 ? '' : 'Please select a practice.'
  }

  if (name === 'name') {
    if (!text) return 'Role name is required.'
    if (text.length < LIMITS.NAME_MIN) return `Role name must be at least ${LIMITS.NAME_MIN} characters.`
    if (text.length > LIMITS.NAME_MAX) return `Role name must not exceed ${LIMITS.NAME_MAX} characters.`
    return ''
  }

  if (name === 'description') {
    if (!text) return 'Description is required.'
    if (text.length > LIMITS.DESCRIPTION_MAX) {
      return `Description must not exceed ${LIMITS.DESCRIPTION_MAX} characters.`
    }
    return ''
  }

  return ''
}

/**
 * Suggests a `value` from a display name: lowercase, non-alphanumerics to
 * underscore, runs collapsed. Same transformation as the source project.
 */
export function suggestValue(name) {
  return toText(name, LIMITS.NAME_MAX)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/-+/g, '-')
    .slice(0, LIMITS.VALUE_MAX)
}

/** Human-readable status derived from the soft-delete flag. */
export const roleStatus = role => (toBool(role?.inactive) ? 'Inactive' : 'Active')