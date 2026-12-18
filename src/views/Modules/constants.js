/**
 * constants.js — Modules / Roles / Rights
 * ============================================================================
 * Endpoint strings and validation bounds ONLY. Every path here is a hardcoded,
 * PHI-free literal. No path is ever built from user input.
 *
 * The endpoint set and payload shapes are identical to the source project. The
 * one thing that is NOT identical is the transport: all calls go through
 * `modulesApi.js`, which sends the bearer token and X-CSRF-TOKEN the same way
 * the scheduler does.
 * ============================================================================
 */

export const ENDPOINTS = Object.freeze({
  /* Modules */
  modules: '/Module/GetModules', //            GET  → module tree
  addModules: '/Module/AddModules', //         POST  [ { id, name, value, parentId } ]
  /* Roles */
  roles: '/Module/Roles', //                   POST  { practiceId } → role list
  addRoles: '/Module/AddRoles', //             POST  { id, name, description, practiceId, inactive }
  rolesModules: '/Module/getRolesModules', //  GET   ?roleId=<int> → rights for that role
  addRolesModules: '/Module/AddRolesModules', // POST { roleId, moduleIds }
  /* Practices */
  practices: '/Practice/getPracticeList', //   POST  { inactive, name }
  /* Rights */
  rights: '/Rights/getRights', //              POST { roleId }
  addRights: '/Rights/AddRights', //             POST [ RightsDto ]
   deleteModule: '/Module/DeleteModuleById',
})

/**
 * Validation bounds, taken from the source components so behaviour is unchanged.
 * Kept in one place so a new field is a one-line change.
 */
export const LIMITS = Object.freeze({
  NAME_MIN: 2,
  NAME_MAX: 100,
  VALUE_MIN: 2,
  VALUE_MAX: 60,
  DESCRIPTION_MAX: 500,
  /** Module `value` is a code-ish identifier: letters, hyphen, underscore. */
  VALUE_PATTERN: /^[A-Za-z_-]+$/
})

/** Tabs for the overview shell. Icons are react-feather names (see Icon.jsx). */
export const TABS = Object.freeze([
  { key: 'roles', label: 'Roles', icon: 'shield' },
  { key: 'modules', label: 'Modules', icon: 'grid' },
  { key: 'rights', label: 'Rights', icon: 'lock' }
])

/** Sentinel used by the practice filter for "every practice I am allowed to see". */
export const ALL_PRACTICES = 'all'
