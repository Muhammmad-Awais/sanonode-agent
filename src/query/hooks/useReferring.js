/**
 * useReferring — React Query ONLY lives here.
 * COPY TO: src/query/hooks/useReferring.js
 * views/Referring/index.jsx must not call referringApi / useQuery directly.
 *
 * Exports used by the Referring page:
 *   useReferringList(filters)   → { rows, page, isLoading, isFetching, error, refetch }
 *   useReferring(id, { enabled }) → { data, isLoading, isFetching, error }
 *   useReferringPracticeOptions()        → { practices, isLoading, isError, error, refetch }
 *                                   the WHOLE practice list, one flat array  (PRIVATE cache key)
 *   useSaveReferring()           → mutation (create / update / status toggle)
 *   useDeleteReferring()         → mutation (soft delete)
 */
import { useMemo } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../queryKeys'
import {
  deleteProvider,
  getPracticeListAll,
  getProviderById,
  getProvidersList,
  saveProvider,
} from '../../views/referring/referringApi'

const DEFAULT_PAGE_SIZE = 10
const PAGE_SIZES = [10, 50, 100]

const text = (value) => (value === null || value === undefined ? '' : String(value).trim())

/**
 * Every field that can reach POST /Providers/GetProvidersList is normalised
 * here, and the SAME object is used for the query key and for the request.
 * That is the whole point: if the key tracks one set of names and the request
 * body reads another, editing a filter produces an identical key, React Query
 * sees "same query" and never refetches — the Search button then looks dead.
 *
 * The body (providerApi.buildListBody) reads:
 *   id · fullName → firstName/lastName · firstName · lastName · nPI · practiceId
 *   · licenseType · status · pageNumber · pageSize
 * so the key tracks all of them. `name` / `search` are kept as aliases so a
 * caller that still passes either one forks the cache instead of silently
 * reusing another search's rows.
 */
function stabilizeFilters(filters = {}) {
  const pageSize = Number(filters?.pageSize)
  return {
    id: text(filters?.id),
    fullName: text(filters?.fullName),
    name: text(filters?.name ?? filters?.search),
    firstName: text(filters?.firstName),
    lastName: text(filters?.lastName),
    nPI: text(filters?.nPI ?? filters?.npi),
    practiceId: text(filters?.practiceId),
    licenseType: text(filters?.licenseType),
    status: text(filters?.status).toLowerCase() || 'all',
    inactive: Boolean(filters?.inactive),
    pageNumber: Math.max(1, Math.trunc(Number(filters?.pageNumber) || 1)),
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULT_PAGE_SIZE,
  }
}

/** Server-paginated list — filters AND page controls are part of its query key. */
export function useReferringList(filters = {}) {
  const stableFilters = useMemo(
() => stabilizeFilters(filters),
    [
      filters?.id,
      filters?.fullName,
      filters?.name,
      filters?.search,
      filters?.firstName,
      filters?.lastName,
      filters?.nPI,
      filters?.npi,
      filters?.practiceId,
      filters?.licenseType,
      filters?.status,
      filters?.inactive,
      filters?.pageNumber,
      filters?.pageSize,
    ]
  )

  const q = useQuery({
    queryKey: [...queryKeys.referring.list(), stableFilters],
    queryFn: ({ signal }) => getProvidersList(stableFilters, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })

  /* The API normally answers { rows, pageNumber, … }. A bare array is still
     tolerated so a contract change cannot blank the register. */
  const data = q.data ?? null
  const page = Array.isArray(data)
    ? {
        rows: data,
        pageNumber: 1,
        pageSize: data.length || DEFAULT_PAGE_SIZE,
        totalRecords: data.length,
        totalPages: 1,
        from: data.length ? 1 : 0,
        to: data.length,
      }
    : data

  return {
    rows: page?.rows ?? [],
    page: page ?? null,
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    isPlaceholderData: q.isPlaceholderData,
    error: q.error,
    refetch: q.refetch,
  }
}

/** One record — POST /Providers/getProvidersById */
export function useReferring(id, { enabled = true } = {}) {
  const q = useQuery({
    queryKey: queryKeys.referring.detail(id),
    queryFn: ({ signal }) => getProviderById(id, signal),
    enabled: Boolean(enabled) && id != null && id !== '',
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  })

  return {
    data: q.data ?? null,          // { raw, normalized }
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    error: q.error,
  }
}

/**
 * Practices dropdown options — Referring's OWN query, the WHOLE list.
 *
 * The key must NOT be queryKeys.practices.options(): that key is also used by
 * views/Practice (usePractices.usePracticeOptions), whose queryFn stores the
 * RAW getPracticeList payload and unwraps it with `select`. A private key keeps
 * the Practice, Users and Referring modules fully separate.
 *
 * HOW IT WORKS: getPracticeListAll() fetches page 1 (100) and keeps walking
 * only if the API says there is another page. So a practice list that fits in
 * one page costs exactly ONE request on mount, and nothing is lost when the
 * server caps `pageSize` lower than asked. The dropdown itself has no scroll
 * handler — everything is already loaded.
 *
 * The result is flat and de-duplicated, which is what callers use:
 * `mapPracticeOptions()` builds the Select options, and the signed-in practice
 * is pre-selected out of the same array.
 */
export function useReferringPracticeOptions() {
  const q = useQuery({
    /* Unchanged private key: one cache entry for this list, never shared. */
    queryKey: ['referring', 'practiceOptions'],
    queryFn: ({ signal }) => getPracticeListAll(signal),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: 1,
  })

  return {
    practices: Array.isArray(q.data) ? q.data : [],
    isLoading: q.isLoading,
    isError: q.isError,
    error: q.error,
    refetch: q.refetch,
  }
}

/** Create / update / status toggle — POST /Providers/AddEditProviders */
export function useSaveReferring() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload) => saveProvider(payload),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.referring.all })
      const id = variables?.id
      if (id) qc.invalidateQueries({ queryKey: queryKeys.referring.detail(id) })
    },
  })
}

/** Soft delete — one POST /Providers/AddEditProviders with the row marked deleted */
export function useDeleteReferring() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (provider) => deleteProvider(provider),
    onSuccess: (_data, provider) => {
      qc.invalidateQueries({ queryKey: queryKeys.referring.all })
      /* The row is gone, so its detail cache is dropped rather than refetched.
         `provider` is the table row in practice; the bare-id and `Id` forms are
         accepted because deleteProvider() accepts them too. */
      const id =
        provider?.id ??
        provider?.Id ??
        (typeof provider === 'number' || typeof provider === 'string' ? provider : '')
      if (id) qc.removeQueries({ queryKey: queryKeys.referring.detail(id) })
    },
  })
}
