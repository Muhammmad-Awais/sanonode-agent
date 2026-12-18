import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { insuranceApi } from '../../views/Insurance/insuranceApi'
import { queryKeys } from '../queryKeys'

/**
 * Server-side Insurance list for the currently applied filters AND page.
 *
 * `filters` carries `pageNumber` / `pageSize` alongside the search fields, so
 * pressing Next is a new query key — one cache entry per (search, page). That
 * also means paging back to a page you already saw paints instantly from cache.
 */
export function useInsuranceList(filters) {
  const query = useQuery({
    queryKey: queryKeys.insurance.list(filters),
    queryFn: ({ signal }) => insuranceApi.getInsuranceList(filters || {}, signal),
    /* Keeps the current page on screen while the next one loads, so the table
       does not collapse to a skeleton on every page click. */
    placeholderData: previous => previous,
    staleTime: 30_000,
  })

  const data = query.data ?? null

  /* The API answers a page object. A bare array is still tolerated: it is
     treated as a single page so an older contract cannot blank the register. */
  const page = Array.isArray(data)
    ? {
        rows: data,
        pageNumber: 1,
        pageSize: data.length || 10,
        totalRecords: data.length,
        totalPages: 1,
        hasPreviousPage: false,
        hasNextPage: false,
        from: data.length ? 1 : 0,
        to: data.length,
      }
    : data

  return {
    rows: page?.rows ?? [],
    page: page ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSuccess: query.isSuccess,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch,
  }
}

/** Fetch one insurance record for editing; null ids disable the request. */
export function useInsuranceRecord(id) {
  const hasId = id !== null && id !== undefined && id !== ''
  const query = useQuery({
    queryKey: queryKeys.insurance.detail(id),
    queryFn: ({ signal }) => insuranceApi.getInsuranceById(id, signal),
    enabled: hasId,
  })

  return {
    record: query.data?.normalized ?? null,
    raw: query.data?.raw ?? null,
    isLoading: hasId && query.isLoading,
    error: query.error,
  }
}

/** Save a plan or toggle its status, then invalidate Insurance queries. */
export function useSaveInsurance() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => insuranceApi.saveInsurance(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.insurance.all }),
  })
}

/** Delete a plan, then refresh the list so the removed row disappears. */
export function useDeleteInsurance() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: id => insuranceApi.deleteInsurance(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.insurance.all })
    },
  })
}
