import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { usersApi } from '../../views/Users/usersApi'
import { queryKeys } from '../queryKeys'

/**
 * Users queries and mutations — same shape as usePatients / usePractices so the
 * screen reads the same way: one hook per thing the page does.
 */

export function useUserList(filters = {}) {
  const query = useQuery({
    queryKey: queryKeys.users.list(filters),
    queryFn: ({ signal }) => usersApi.getUsers(filters, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000
  })

  // Tolerate an older usersApi that still answers a bare array (one page).
  const page = Array.isArray(query.data)
    ? { rows: query.data, pageNumber: 1, pageSize: query.data.length || 10, totalRecords: query.data.length, totalPages: 1, from: query.data.length ? 1 : 0, to: query.data.length }
    : query.data ?? null

  return {
    rows: page?.rows ?? [],
    /** { pageNumber, pageSize, totalRecords, totalPages, from, to } — null until the first answer. */
    page,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    isPlaceholderData: query.isPlaceholderData,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch
  }
}

export function useUserRecord(id) {
  const hasId = Number(id) > 0

  const query = useQuery({
    queryKey: queryKeys.users.detail(id),
    queryFn: ({ signal }) => usersApi.getUserById(id, signal),
    enabled: hasId,
    // The list row is not enough to edit: updateUser replaces the record, so the
    // dialog always reads the current values and never shows a stale cache.
    staleTime: 0,
    gcTime: 0
  })

  return {
    record: query.data ?? null,
    isLoading: hasId && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSaveUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: form => usersApi.saveUser(form),
    retry: 0,
    onSuccess: () => {
      // The list, the record and the practice tab can all have changed.
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all })
    }
  })
}

/** Trash icon: POST /Users/deleteUser?id= (soft delete on the server). */
export function useDeleteUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: id => usersApi.deleteUser(id),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.users.all })
  })
}

/** Status toggle: userRegistration with inActive: true. */
export function useDeactivateUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: id => usersApi.deactivateUser(id),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.users.all })
  })
}

export function useReactivateUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: id => usersApi.reactivateUser(id),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.users.all })
  })
}

/* ── practice links ───────────────────────────────────────────────────────── */

export function useUserPractices(userId) {
  const query = useQuery({
    queryKey: queryKeys.users.practices(userId),
    queryFn: ({ signal }) => usersApi.getUserPractices(userId, signal),
    enabled: Number(userId) > 0,
    staleTime: 0,
    gcTime: 0
  })

  return {
    links: query.data ?? [],
    isLoading: Number(userId) > 0 && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSaveUserPractice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ link, userId, inactive = false }) => usersApi.saveUserPractice(link, { userId, inactive }),
    retry: 0,
    onSuccess: (_data, { userId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.practices(userId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all })
    }
  })
}

/* ── lookups ──────────────────────────────────────────────────────────────── */

/**
 * Roles for ONE practice — asked of the server EVERY time a practice is
 * picked. `staleTime: 0` + `gcTime: 0` means nothing is reused from an earlier
 * pick (the practice's roles may have just been edited under Modules), so
 * changing the dropdown always produces a fresh POST /Module/Roles { practiceId }.
 */
export function useUserRoles(practiceId) {
  const enabled = Number(practiceId) > 0

  const query = useQuery({
    queryKey: queryKeys.users.roles(practiceId),
    queryFn: ({ signal }) => usersApi.getRoles(practiceId, signal),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always'
  })

  return {
    roles: query.data ?? [],
    isLoading: enabled && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useUserProviders(practiceId) {
  const enabled = Number(practiceId) > 0

  const query = useQuery({
    queryKey: queryKeys.users.providers(practiceId),
    queryFn: ({ signal }) => usersApi.getProviders(practiceId, signal),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always'
  })

  return {
    providers: query.data ?? [],
    isLoading: enabled && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/**
 * The practice select of the Practice access tab — its OWN call to
 * POST /Practice/getPracticeList { inactive:false, name:'', pageNumber:1, pageSize:100 }.
 * Not the shared practice cache: fetched fresh every time the tab mounts
 * (staleTime 0 / gcTime 0, like roles and providers).
 */
export function useUserPracticeList() {
  const query = useQuery({
    queryKey: ['users', 'practiceList'],
    queryFn: ({ signal }) => usersApi.getPractices(signal),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always'
  })

  return {
    practices: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}
