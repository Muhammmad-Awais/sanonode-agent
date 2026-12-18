/**
 * rights.js — one predicate for "does this user have ANY right at all?"
 * ============================================================================
 * The login API returns a `right` map like { Patient_view: true, add_patient: true, … }.
 * A user whose map is empty, null, or all-false has no module to open anywhere.
 *
 * `hasAnyRight()` is the single place that decides that, so the sidebar, the
 * Welcome page and the route guard all agree.
 */

/** True when the map holds at least one `true` value. */
export function hasAnyRight(rights) {
  if (!rights || typeof rights !== 'object') return false
  for (const value of Object.values(rights)) {
    if (value === true) return true
  }
  return false
}

/** Count of `true` values — handy for diagnostics. */
export function countRights(rights) {
  if (!rights || typeof rights !== 'object') return 0
  let count = 0
  for (const value of Object.values(rights)) if (value === true) count++
  return count
}

export default hasAnyRight