/**
 * useDiagnosis.js — the Diagnosis screen's data layer, in React Query.
 * ----------------------------------------------------------------------------
 *   const list = useDiagnosisList(appliedFilters)   // getDiagnosis / SearchDiagnosis / GetDiagnosisbypatientId
 *   const one  = useDiagnosisRecord(id)             // getDiagnosisById
 *   const save = useSaveDiagnosis()                 // AddEditDiagnosis
 *   const flip = useSetDiagnosisStatus()            // AddEditDiagnosis with inActive flipped
 *
 * PAGING — Diagnosis pages TWO ways, because only one of its three endpoints
 * accepts pageNumber / pageSize:
 *
 *   all      → GET /Diagnosis/getDiagnosis            paged BY THE SERVER
 *   search   → GET /Diagnosis/SearchDiagnosis         whole result set, sliced here
 *   patient  → GET /Diagnosis/GetDiagnosisbypatientId whole result set, sliced here
 *
 * Search and patient mode stay correct because the narrowing already happens on
 * the server (or over one patient's small list) — unlike Facilities/Procedures,
 * nothing has to be hidden. The page object the footer reads is the same shape
 * in all three modes.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { diagnosisApi } from '../../views/Diagnosis/diagnosisApi'
import { asRows, buildPage, searchMode } from '../../views/Diagnosis/diagnosisHelpers'
import { queryKeys } from '../queryKeys'

const EMPTY = Object.freeze([])

const PAGE_SIZES = [10, 50, 100]
const DEFAULT_PAGE_SIZE = 10

const toPage = value => Math.max(1, Math.trunc(Number(value) || 1))
const toSize = value => (PAGE_SIZES.includes(Number(value)) ? Number(value) : DEFAULT_PAGE_SIZE)

/** Apply the code / description narrowing to one patient's list. */
function narrowByCodeDesc(rawRows, filters) {
  const rows = asRows(rawRows)
  const code = String(filters.code || '').trim().toUpperCase()
  const desc = String(filters.description || '').trim().toLowerCase()
  return rows.filter(row =>
    (!code || row.code.includes(code)) &&
    (!desc || row.description.toLowerCase().includes(desc) || row.shortDescription.toLowerCase().includes(desc) || row.name.toLowerCase().includes(desc))
  )
}

/**
 * `paging` is only sent in `all` mode — the other two endpoints do not page, so
 * asking them for a page would silently drop rows.
 */
async function fetchFor(filters, paging, signal) {
  const mode = searchMode(filters)
  if (mode === 'patient') {
    const rows = await diagnosisApi.getDiagnosisByPatient(filters.patientId, signal)
    return narrowByCodeDesc(rows, filters)
  }
  if (mode === 'search') return diagnosisApi.searchDiagnosis(filters, signal)
  return diagnosisApi.getDiagnosisList(paging, signal)
}

export function useDiagnosisList(filters) {
  const mode = searchMode(filters || {})
  const pageNumber = toPage(filters?.pageNumber)
  const pageSize = toSize(filters?.pageSize)

  /* Only the server-paged mode puts the page in the key: in search/patient mode
     the whole result set is already in hand, so changing page must NOT refetch. */
  const serverPaged = mode === 'all'

  /* Only the SEARCH fields go to queryKeys — never pageNumber / pageSize.
     queryKeys.diagnosis.list() serialises whatever it is handed, so leaking the
     page into it would fork the cache on every page click even in search mode,
     where the whole result set is already in hand. The page is appended after. */
  const keyFilters = {
    code: filters?.code ?? '',
    description: filters?.description ?? '',
    patientId: filters?.patientId ?? 0
  }

  const query = useQuery({
    queryKey: [...queryKeys.diagnosis.list(keyFilters), {
      mode,
      /* 0 in search/patient mode: the page changes the SLICE, not the request. */
      pageNumber: serverPaged ? pageNumber : 0,
      pageSize
    }],
    queryFn: ({ signal }) => fetchFor(filters || {}, { pageNumber, pageSize }, signal),
    // No caching: every mount / filter change / refresh asks the server again.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false
  })

  const data = query.data ?? null

  /* getDiagnosis answers a page object; the other two answer an array. */
  const isServerPage = Boolean(data) && !Array.isArray(data) && Array.isArray(data.rows)
  const all = isServerPage ? data.rows : asRows(data)
  const page = isServerPage ? data : buildPage(all, pageNumber, pageSize)

  return {
    /* The rows for THIS page — what the table renders. */
    rows: page.rows,
    /* Everything fetched for the current search (one page, or the whole set). */
    allRows: all,
    page,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch
  }
}

export function useDiagnosisRecord(id) {
  const hasId = id !== null && id !== undefined && id !== '' && Number(id) > 0
  const query = useQuery({
    queryKey: queryKeys.diagnosis.detail(id),
    queryFn: ({ signal }) => diagnosisApi.getDiagnosisById(id, signal),
    enabled: hasId,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always'
  })
  return { record: query.data ?? null, isLoading: hasId && query.isLoading, error: query.error }
}

export function useSaveDiagnosis() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => diagnosisApi.saveDiagnosis(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.diagnosis.all })
      // Claims' diagnosis pointer lists come from the same table.
      queryClient.invalidateQueries({ queryKey: queryKeys.claims.lookup('diagnoses') })
    }
  })
}

export function useSetDiagnosisStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, active }) => diagnosisApi.setDiagnosisStatus(id, active),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.diagnosis.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.claims.lookup('diagnoses') })
    }
  })
}
