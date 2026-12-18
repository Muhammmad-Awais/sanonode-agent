/**
 * useModules.js — the Modules/Roles/Rights data layer, in React Query.
 * ============================================================================
 * COPY TO:  src/query/hooks/useModules.js
 *
 * Same pattern as useDashboard.js: each hook wraps one endpoint, normalises
 * the response inside the queryFn, and returns a flat object the component
 * can destructure.
 *
 * NO CACHING: every query here uses staleTime 0 / gcTime 0 and refetches on
 * mount, focus and reconnect, so the tree, practices, roles and rights are
 * always what the server has right now. `keepPreviousData` is kept only so a
 * list does not flash empty while its replacement is loading.
 * ============================================================================
 */
import { keepPreviousData, useInfiniteQuery, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../queryKeys'

import {
  getModules,
  getPractices,
  PRACTICE_PAGE_SIZE,
  getRoles,
  getRoleModules,
  getRights,
  saveModules,
  saveRole,
  saveRoleModules,
  saveRights,
  deleteModule,
  canSeeAllPractices,
} from '../../views/Modules/modulesApi'

import {
  extractCheckedIds,
  normalizeModuleTree,
  normalizePracticePage,
  normalizeRoles,
  normalizeRightsTree,
  toId,
} from '../../views/Modules/modulesSafe'

import { ALL_PRACTICES } from '../../views/Modules/constants'

/* Keep fallback references stable between renders. A fresh Set/array fallback
 * would retrigger component effects even though the query result did not change. */
const EMPTY_LIST = []
const EMPTY_SET = new Set()

/* ───────────────────────────── queries ──────────────────────────────── */

/**
 * The full module tree. One tree for the whole app, changes rarely.
 * @returns {{ tree, isLoading, isFetching, error, refetch }}
 */
export function useModuleTree() {
  const query = useQuery({
    queryKey: queryKeys.modules?.tree(),
    queryFn: ({ signal }) => getModules(signal).then(normalizeModuleTree),
    /* No caching: always refetch, never keep data after unmount. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  return {
    tree: query.data ?? EMPTY_LIST,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Practice list for the dropdown — PAGED. The first page loads on mount; the
 * dropdown calls `fetchNextPage()` when its menu is scrolled to the bottom
 * (react-select `onMenuScrollToBottom`), so page 2, 3… are requested on demand
 * until the server says `hasNextPage: false`.
 * @returns {{ practices, isLoading, isFetching, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage }}
 */
export function usePractices() {
  const query = useInfiniteQuery({
    queryKey: queryKeys.modules?.practices(),
    queryFn: ({ pageParam = 1, signal }) =>
      getPractices({ inactive: false, name: '', pageNumber: pageParam, pageSize: PRACTICE_PAGE_SIZE }, signal)
        .then(payload => normalizePracticePage(payload, pageParam, PRACTICE_PAGE_SIZE)),
    initialPageParam: 1,
    getNextPageParam: last => (last.hasNextPage ? last.pageNumber + 1 : undefined),
    select: data => {
      const seen = new Set()
      return data.pages.flatMap(page => page.items).filter(p => !seen.has(p.id) && seen.add(p.id))
    },
    /* No caching: always refetch, never keep data after unmount. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: 'always',
  })

  return {
    practices: query.data ?? EMPTY_LIST,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
    hasNextPage: Boolean(query.hasNextPage),
    fetchNextPage: query.fetchNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
  }
}

/**
 * Roles for a practice. The effective ID (0 = "all") is baked into the key.
 * Disabled until a practice is selected.
 *
 * @param {string} practiceIdText  raw dropdown value — digit string or 'all'
 * @returns {{ roles, isLoading, isFetching, error, refetch }}
 */
export function useRoles(practiceIdText) {
  const maySeeAll = canSeeAllPractices()
  const effectiveId =
    maySeeAll && practiceIdText === ALL_PRACTICES ? 0 : toId(practiceIdText)

  const query = useQuery({
    queryKey: queryKeys.modules?.roles(effectiveId),
    queryFn: ({ signal }) => getRoles(effectiveId, signal).then(normalizeRoles),
    enabled: Boolean(practiceIdText),
    placeholderData: keepPreviousData,
    /* No caching: always refetch, never keep data after unmount. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  return {
    roles: query.data ?? EMPTY_LIST,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Module permissions for one role (via /Module/getRolesModules).
 * Returns a Set of checked module IDs — the shape the components already use.
 *
 * @param {string|number} roleId
 * @returns {{ checkedIds, isLoading, isFetching, error, refetch }}
 */
export function useRoleModules(roleId) {
  const id = toId(roleId)

  const query = useQuery({
    queryKey: queryKeys.modules?.roleModules(id),
    queryFn: ({ signal }) =>
      getRoleModules(id, signal).then(payload => new Set(extractCheckedIds(payload))),
    enabled: id > 0,
    placeholderData: keepPreviousData,
    /* No caching: always refetch, never keep data after unmount. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  return {
    checkedIds: query.data ?? EMPTY_SET,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Rights for one role (via /Rights/getRights).
 * Returns the full normalised tree AND a Set of checked IDs so the
 * Rights tab can render the hierarchy with pre-checked nodes.
 *
 * @param {string|number} roleId
 * @param {string|number} practiceId  the practice selected in the dropdown
 * @returns {{ tree, checkedIds, isLoading, isFetching, error, refetch }}
 */
export function useRights(roleId, practiceId) {
  const id = toId(roleId)
  const practice = toId(practiceId)

  const query = useQuery({
    queryKey: queryKeys.modules?.rights(id, practice),
    queryFn: ({ signal }) =>
      getRights(id, practice, signal).then(payload => {
        const { tree, checkedIds } = normalizeRightsTree(payload)
        return { tree, checkedIds: new Set(checkedIds) }
      }),
    enabled: id > 0,
    placeholderData: keepPreviousData,
    /* No caching: always refetch, never keep data after unmount. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  return {
    tree: query.data?.tree ?? EMPTY_LIST,
    checkedIds: query.data?.checkedIds ?? EMPTY_SET,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/* ───────────────────────────── mutations ────────────────────────────── */

/**
 * Create or update modules. Invalidates the tree and all permission caches.
 */
export function useSaveModules() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ items, signal }) => saveModules(items, signal),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.modules.tree() })
      qc.invalidateQueries({ queryKey: ['modules', 'roleModules'] })
      qc.invalidateQueries({ queryKey: ['modules', 'rights'] })
    },
  })
}

/**
 * Delete a single module by ID. Invalidates the tree and all permission caches.
 */
export function useDeleteModule() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ id, signal }) => deleteModule(id, signal),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.modules.tree() })
      qc.invalidateQueries({ queryKey: ['modules', 'roleModules'] })
      qc.invalidateQueries({ queryKey: ['modules', 'rights'] })
    },
  })
}

/**
 * Create, update, or soft-delete a role.
 */
export function useSaveRole() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ role, signal }) => saveRole(role, signal),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['modules', 'roles'] })
    },
  })
}

/**
 * Save module permissions for a role (via /Module/AddRolesModules).
 */
export function useSaveRoleModules() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ roleId, moduleIds, signal }) =>
      saveRoleModules(roleId, moduleIds, signal),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.modules.roleModules(variables.roleId) })
    },
  })
}

/**
 * Save rights for a role (via /Rights/AddRights).
 */
export function useSaveRights() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ roleId, rightsDtos, signal }) =>
      saveRights(rightsDtos, signal),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.modules.rights(variables.roleId) })
    },
  })
}
