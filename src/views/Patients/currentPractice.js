/* Who is the user working in — the practice, not the patient.
 *
 * The API bakes the practice into the access token (authApi.js: the practice
 * claims — practiceId, Provider_id, roleId — are in the JWT), and the login
 * profile carries `defaultPracticeId`. So the order is:
 *
 *   1. the JWT claim  — always right, and it follows a practice switch, because
 *                       switching replaces the token
 *   2. defaultPracticeId from the profile — what login gave us
 *   3. whatever the caller already has (the patient's own practiceId)
 *
 * Nothing is cached: the token is read on each call, so a switch is picked up as
 * soon as the new token is stored.
 */


import authStorage from '../../services/authStorage'
import { toInt } from './patientsHelpers'

const CLAIM_NAMES = ['practiceId', 'PracticeId', 'practice_id']

/** The JWT payload, or null. Local so this module never depends on internals. */
function decodeTokenPayload(token) {
  if (!token || typeof token !== 'string') return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const json = typeof atob === 'function' ? atob(padded) : ''
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/** The practice id for the session, or `fallback` when none of the sources has one. */
export function currentPracticeId(fallback = 0) {
  const payload = decodeTokenPayload(authStorage?.getAccessToken?.())
  if (payload) {
    for (const name of CLAIM_NAMES) {
      const id = toInt(payload[name])
      if (id > 0) return id
    }
  }

  const user = authStorage?.getUser?.()
  const fromProfile = toInt(user?.defaultPracticeId ?? user?.practiceId)
  if (fromProfile > 0) return fromProfile

  const given = toInt(fallback)
  return given > 0 ? given : 0
}

export default currentPracticeId
