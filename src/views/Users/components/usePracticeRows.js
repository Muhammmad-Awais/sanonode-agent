import { useCallback, useMemo } from 'react'

import { useAuth } from '../../../context/AuthContext'
import { useSwitchPractice } from '../../../query/hooks/usePractices'
import { useUserPractices } from '../../../query/hooks/useUsers'
import { mapApiError } from '../errors'

/**
 * usePracticeRows — the "practice list in the navbar" data layer.
 *
 * It answers one question: **which practices is the signed-in user linked to?**
 * That is not the global practice list — it is the UserPractices table, so the
 * answer is already scoped to this person and carries their role per practice:
 *
 *   POST /UserPractices/getUserPractices   { userId }
 *   → [{ id, practiceId, practiceName, roleId, roleName, providerId,
 *        providerName, inactive }]
 *
 * Where the pieces come from
 *   • useUserPractices   query/hooks/useUsers.js → usersApi.getUserPractices()
 *                        → services/apiFetch.js (bearer + CSRF + refresh).
 *                        Cached under queryKeys.users.practices(userId), so the
 *                        Users screen's Practice tab and this navbar share ONE
 *                        request, and adding a practice there updates the navbar.
 *   • useSwitchPractice  query/hooks/usePractices.js → the app's existing switch
 *                        flow (POST /auth/switch-practice + reload + cache clear).
 *
 * Nothing here reads a token, a cookie or localStorage.
 */

/** The id may arrive as `id`, `userId` or `userID` depending on the endpoint. */
export const userIdOf = user =>
  Number(user?.id ?? user?.userId ?? user?.userID ?? user?.userId ?? 0) || 0

/** The practice the app currently considers "active", if the session exposes it. */
export const currentPracticeIdOf = user =>
  Number(user?.defaultPracticeId ?? user?.activePracticeId ?? user?.practiceId ?? 0) || 0

export function usePracticeRows({ userId = 0, currentPracticeId = 0 } = {}) {
  const { user } = useAuth()
  const resolvedUserId = Number(userId) || userIdOf(user)
  const current = Number(currentPracticeId) || currentPracticeIdOf(user)

  const query = useUserPractices(resolvedUserId)
  const { switchTo, isSwitching, failure, error: switchError } = useSwitchPractice()

  const rows = useMemo(() => {
    const list = (query.links ?? []).map(link => ({
      /* The row id is the UserPractices id; the practice id is what we switch to. */
      linkId: link.userPracticeId || link.id || 0,
      practiceId: Number(link.practiceId) || 0,
      name: link.practiceName || `Practice #${link.practiceId}`,
      roleName: link.roleName || '',
      providerName: link.providerName || '',
      active: link.active !== false,
      isCurrent: Number(link.practiceId) === current
    }))

    /* Current first, then linked, then the ones removed from this user. Sorting
       here (not in the component) means the dropdown and the plain list can
       never disagree. */
    return list.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
      if (a.active !== b.active) return a.active ? -1 : 1
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })
  }, [query.links, current])

  const selectPractice = useCallback(
    async practiceId => {
      const id = Number(practiceId) || 0
      // Nothing to do for "no practice", the current one, or a switch in flight.
      if (!id || id === current || isSwitching) return { ok: false, reason: 'ignored' }
      try {
        const result = await switchTo(id)
        // switchPracticeAndReload resolves (does not throw) on a server refusal.
        if (result && result.ok === false) {
          return { ok: false, reason: 'failed', message: result.message || '' }
        }
        return { ok: true }
      } catch (error) {
        return { ok: false, reason: 'failed', message: error?.serverMessage || '', error }
      }
    },
    [current, isSwitching, switchTo]
  )

  return {
    userId: resolvedUserId,
    currentPracticeId: current,
    rows,
    activeRows: rows.filter(row => row.active),
    currentRow: rows.find(row => row.isCurrent) || null,
    isLoading: Number(resolvedUserId) > 0 && query.isLoading,
    isFetching: query.isFetching,
    error: query.error ? mapApiError(query.error, { action: 'load' }) : null,
    switchError: switchError ? mapApiError(switchError, { action: 'load' }) : null,
    switchFailure: failure || '',
    isSwitching,
    selectPractice,
    refetch: query.refetch
  }
}

export default usePracticeRows
