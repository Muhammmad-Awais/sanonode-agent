import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { practiceApi } from '../../views/Practice/practiceApi'
import { switchPracticeAndReload } from '../../views/Practice/practiceSwitch'
import { toRows, toPage } from '../../views/Practice/practiceHelpers'
import { queryKeys } from '../queryKeys'

export function usePracticeList(criteria = {}) {
  const query = useQuery({
    /* Page is part of the key — otherwise page 2 is "the same query" as page 1 and never fetched. */
    queryKey: [...queryKeys.practices.list(criteria), { pageNumber: Number(criteria.pageNumber) || 1, pageSize: Number(criteria.pageSize) || 0 }],
    queryFn: ({ signal }) => practiceApi.getPracticeList(criteria, signal),
    select: data => ({ rows: toRows(data), page: toPage(data, criteria) }),
    placeholderData: keepPreviousData,
    /* No caching: every search, mount or refetch hits getPracticeList. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false
  })

  return {
    rows: query.data?.rows ?? [],
    page: query.data?.page ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSuccess: query.isSuccess,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePracticeOptions(options = {}) {
  const { enabled = true } = options

  const query = useQuery({
    queryKey: queryKeys.practices.options(),
    queryFn: ({ signal }) => practiceApi.getPracticeList(undefined, signal),
    select: data =>
      toRows(data).map(row => ({ id: row.id, name: row.name, inactive: row.inactive, valid: row.valid })),
    /* No caching — always fresh from the API. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    enabled
  })

  return {
    options: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useAddPractice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: payload => practiceApi.addPractice(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.practices.all })
  })
}

export function useUpdatePractice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: payload => practiceApi.updatePractice(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.practices.all })
  })
}

export function useDeactivatePractice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: practiceId => practiceApi.deactivatePractice(practiceId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.practices.all })
  })
}

/** { id, inactive } → addPractice { id, inActive } — activate or deactivate. */
export function useSetPracticeStatus() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, inactive }) => practiceApi.setPracticeStatus(id, inactive),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.practices.all })
  })
}

/** id → addPractice { id, isDeleted: true } */
export function useDeletePractice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: practiceId => practiceApi.deletePractice(practiceId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.practices.all })
  })
}

/** Facilities → Service Location options. `practiceId` narrows to one practice when it has any. */
export function useFacilityOptions(practiceId = 0, { enabled = true } = {}) {
  const query = useQuery({
    queryKey: [...queryKeys.practices.all, 'facilities'],
    queryFn: ({ signal }) => practiceApi.getFacilities(signal),
    enabled,
    staleTime: 60_000
  })
  const all = (query.data || []).filter(item => !item.inactive)
  const mine = Number(practiceId) > 0 ? all.filter(item => item.practiceId === Number(practiceId)) : []
  const options = (mine.length ? mine : all).map(item => ({ value: item.name, label: item.shortName ? `${item.name} (${item.shortName})` : item.name }))
  return { options, isLoading: query.isLoading, error: query.error }
}

export function useSwitchPractice() {
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: practiceId =>
      switchPracticeAndReload(practiceId, {
        call: (id, signal) => practiceApi.switchPractice(id, signal),
        clearCache: () => queryClient.clear()
      })
  })

  const switchTo = useCallback(practiceId => mutation.mutateAsync(practiceId), [mutation])

  return {
    switchTo,
    isSwitching: mutation.isPending,
    result: mutation.data ?? null,
    error: mutation.error ?? null,
    failure: mutation.data && mutation.data.ok === false ? mutation.data.reason : ''
  }
}
