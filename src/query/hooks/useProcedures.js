/**
 * useProcedures.js — the Procedures screen's data layer, in React Query.
 * ----------------------------------------------------------------------------
 *   const list = useProcedureList(appliedFilters)   // GetProceduresList, ONE PAGE
 *   const one  = useProcedureRecord(id)             // getProceduresById
 *   const save = useSaveProcedure()                 // AddProcedures
 *   const flip = useSetProcedureStatus()            // AddProcedures with inActive flipped
 *
 * PAGING + FILTERS — `filters` carries pageNumber / pageSize AND code /
 * description. All four are in the query key, so Next is a real request, paging
 * back to a page you already saw paints from cache, and a new code/description
 * is a new request instead of a narrowing of the rows already on screen.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { proceduresApi } from '../../views/Procedures/proceduresApi'
import { queryKeys } from '../queryKeys'

const EMPTY = Object.freeze([])

const PAGE_SIZES = [10, 50, 100]
const DEFAULT_PAGE_SIZE = 10

const toPage = value => Math.max(1, Math.trunc(Number(value) || 1))
const toSize = value => (PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_PAGE_SIZE)

export function useProcedureList(filters) {
  const pageNumber = toPage(filters?.pageNumber)
  const pageSize = toSize(filters?.pageSize)

  /* The two filters the API accepts (POST body: pageNumber, pageSize, code,
     description). Trimmed here so " 99213 " and "99213" are the same request —
     and so the key and the body can never disagree. */
  const code = String(filters?.code ?? '').trim()
  const description = String(filters?.description ?? '').trim()

  const query = useQuery({
    /* The page AND the filters are part of the key: page 1 and page 2 are
       separate cache entries, and typing a new code is a new request rather than
       a narrowing of the 10 rows already loaded. */
    queryKey: [...queryKeys.procedures.list(), { pageNumber, pageSize, code, description }],
    queryFn: ({ signal }) => proceduresApi.getProceduresList({ pageNumber, pageSize, code, description }, signal),
    placeholderData: keepPreviousData,
    /* No caching: every mount / focus / reconnect hits GetProceduresList fresh,
       and nothing is kept once the screen unmounts. */
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always'
  })

  const data = query.data ?? null

  /* The API answers a page object. A bare array is still tolerated and treated
     as a single page, so an older contract cannot blank the register. */
  const page = Array.isArray(data)
    ? {
        rows: data,
        pageNumber,
        pageSize,
        totalRecords: data.length,
        totalPages: 1,
        hasPreviousPage: false,
        hasNextPage: false,
        from: data.length ? 1 : 0,
        to: data.length
      }
    : data

  const all = page?.rows ?? EMPTY

  return {
    /* `all` is ONE page, and the SERVER did the filtering — narrowing it again
       here would re-filter rows that already matched and could hide a result the
       server sent (or drop the whole page when the API matches on a field this
       screen does not search). So the page is passed through untouched. */
    rows: all,
    /* Kept for compatibility — the current page, not the whole table. */
    allRows: all,
    page: page ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch
  }
}

export function useProcedureRecord(id) {
  const hasId = id !== null && id !== undefined && id !== '' && Number(id) > 0
  const query = useQuery({
    queryKey: queryKeys.procedures.detail(id),
    queryFn: ({ signal }) => proceduresApi.getProcedureById(id, signal),
    enabled: hasId,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always'
  })
  return { record: query.data ?? null, isLoading: hasId && query.isLoading, error: query.error }
}

const invalidate = queryClient => {
  queryClient.invalidateQueries({ queryKey: queryKeys.procedures.all })
  // The Claims form's procedure picker reads the same table.
  queryClient.invalidateQueries({ queryKey: queryKeys.claims.lookup('procedures') })
}

export function useSaveProcedure() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: payload => proceduresApi.saveProcedure(payload), onSuccess: () => invalidate(queryClient) })
}

export function useSetProcedureStatus() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: ({ id, active }) => proceduresApi.setProcedureStatus(id, active), onSuccess: () => invalidate(queryClient) })
}