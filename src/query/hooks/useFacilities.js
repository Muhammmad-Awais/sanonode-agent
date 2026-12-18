/**
 * useFacilities — React Query ONLY lives here.
 *
 * PAGING + FILTERS — useFacilitiesList(filters) takes pageNumber / pageSize AND
 * name / npi. All four are in the query key, so Next is a real request, paging
 * back to a page you already saw paints from cache, and a new name/npi is a new
 * request instead of a narrowing of the rows already on screen. Every count in
 * the footer comes from `page`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../queryKeys'
import {
  getFacilityById,
  getFacilitiesList,
  saveFacility,
  getPracticeList,
} from '../../views/Facilities/facilitiesApi'

const PAGE_SIZES = [10, 50, 100]
const DEFAULT_PAGE_SIZE = 10

const toPage = value => Math.max(1, Math.trunc(Number(value) || 1))
const toSize = value => (PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_PAGE_SIZE)

/** One page — POST /api/Facilities/getFacilities { pageNumber, pageSize, name, npi } */
export function useFacilitiesList(filters = {}) {
  const pageNumber = toPage(filters?.pageNumber)
  const pageSize = toSize(filters?.pageSize)
  /* The two filters the API accepts. Trimmed here so "  City  " and "City" are
     the same request — and so the key and the body can never disagree. */
  const name = String(filters?.name ?? '').trim()
  const npi = String(filters?.npi ?? '').trim()

  const q = useQuery({
    /* Still prefixed with 'facilities', so the invalidateQueries(['facilities'])
       in useSaveFacility keeps matching — it now clears every page, not one. */
    queryKey: ['facilities', 'list', { pageNumber, pageSize, name, npi }],
    queryFn: ({ signal }) => getFacilitiesList({ pageNumber, pageSize, name, npi }, signal),
    /* Keeps the current page painted while the next one loads, so the register
       does not collapse to a skeleton on every page click. */
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  const data = q.data ?? null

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
        to: data.length,
      }
    : data

  return {
    rows: page?.rows ?? [],
    page: page ?? null,
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    error: q.error,
    refetch: q.refetch,
  }
}

/** GET one — GET /api/Facilities/getFacilitiesById */
export function useFacility(id, { enabled = true } = {}) {
  const q = useQuery({
    queryKey: ['facilities', 'detail', id], 
    queryFn: ({ signal }) => getFacilityById(id, signal),
    enabled: Boolean(enabled && id != null && id !== ''),
    staleTime: 0,
  })

  return {
    data: q.data ?? null,          // { raw, normalized }
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    error: q.error,
  }
}

/**
 * Practice names — the WHOLE list, not one page.
 *
 * getPracticeListAll() walks every page of POST /Practice/getPracticeList, so a
 * facility whose practice sits past the endpoint's default page of 10 still gets
 * its real name instead of "Practice #12".
 */
export function usePracticeOptions() {
  const q = useQuery({
    queryKey: ['practices', 'options'], 
    queryFn: ({ signal }) => getPracticeList(signal),
    staleTime: 60_000,
    retry: 1,
  })

  return {
    practices: q.data ?? [],
    isLoading: q.isLoading,
    isError: q.isError,
    error: q.error,
  }
}

/** Create / update — POST /api/Facilities/AddEditFacilities */
export function useSaveFacility() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload) => saveFacility(payload),
    onSuccess: (_data, variables) => {
      // FIX: Jab save ho toh poore 'facilities' cache ko utha dein
      qc.invalidateQueries({ queryKey: ['facilities'] }) 
      
      const id = variables?.id
      if (id) {
        qc.invalidateQueries({ queryKey: ['facilities', 'detail', id] })
      }
    },
  })
}
