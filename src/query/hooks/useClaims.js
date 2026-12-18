/**
 * useClaims.js — the Claims screen's data layer, in React Query.
 * ----------------------------------------------------------------------------
 *   const list    = useClaimSearch(appliedFilters)
 *   const one     = useClaimRecord(id)
 *   const save    = useSaveClaim()
 *   const lookups = useClaimLookups()           // facilities, diagnoses, procedures, payers
 *   const hits    = usePatientHits(term)        // debounced by the caller
 *   const ins     = usePrimaryInsurance(patientId)
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { claimsApi } from '../../views/Claims/claimsApi'
import { usersApi } from '../../views/Users/usersApi'
import { queryKeys } from '../queryKeys'

/* One shared empty list: `query.data ?? []` would be a NEW array on every
   render, and anything that depends on it (effects, memos) would re-run forever. */
const EMPTY = Object.freeze([])

export function useClaimSearch(filters) {
  const query = useQuery({
    queryKey: queryKeys.claims.search(filters),
    queryFn: ({ signal }) => claimsApi.searchClaims(filters, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000
  })
  const page = query.data
  return {
    rows: page?.rows ?? EMPTY,
    page: page ?? null, // { totalRecords, pageNumber, pageSize, totalPages, from, to }
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    error: query.error,
    refetch: query.refetch
  }
}

export function useClaimRecord(id) {
  const hasId = id !== null && id !== undefined && id !== '' && Number(id) > 0
  const query = useQuery({
    queryKey: queryKeys.claims.detail(id),
    queryFn: ({ signal }) => claimsApi.getClaimById(id, signal),
    enabled: hasId,
    staleTime: 0
  })
  return { record: query.data ?? null, isLoading: hasId && query.isLoading, error: query.error }
}

export function useSaveClaim() {
  const queryClient = useQueryClient()
  return useMutation({
    /* `{ payload, readyToSubmit }` or a bare payload (old callers). */
    mutationFn: input =>
      input && input.payload ? claimsApi.saveClaim(input.payload, { readyToSubmit: Boolean(input.readyToSubmit) }) : claimsApi.saveClaim(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.claims.all })
  })
}

/** Server-side scrub — never cached; every click is a fresh run. */
export function useScrubClaim() {
  return useMutation({ mutationFn: payload => claimsApi.scrubClaim(payload) })
}

/** Eligibility history for the patient in the dialog; refreshed after each new 270 request. */
export function useEligibilityHistory(patientId) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'eligibility', id],
    queryFn: ({ signal }) => claimsApi.getEligibilityHistory(id, signal),
    enabled: id > 0,
    staleTime: 0
  })
  return { history: query.data ?? EMPTY, isLoading: id > 0 && query.isLoading, error: query.error, refetch: query.refetch }
}

export function useEligibilityBenefits(patientEligibilityId) {
  const id = Number(patientEligibilityId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'eligibility-benefits', id],
    queryFn: ({ signal }) => claimsApi.getEligibilityBenefits(id, signal),
    enabled: id > 0,
    staleTime: 60_000
  })
  return { benefits: query.data ?? null, isLoading: id > 0 && query.isLoading, error: query.error }
}

export function useSendEligibility() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: dto => claimsApi.sendEligibilityRequest(dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...queryKeys.claims.all, 'eligibility'] })
  })
}

/** Lock / hold / assign / clone / void / note — each invalidates the register + the detail. */
function useClaimAction(fn) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.claims.all })
  })
}
export const useLockClaim = () => useClaimAction(args => claimsApi.lockClaim(args))
export const useHoldClaim = () => useClaimAction(args => claimsApi.holdClaim(args))
export const useAssignClaim = () => useClaimAction(args => claimsApi.assignClaim(args))
export const useCloneClaim = () => useClaimAction(id => claimsApi.cloneClaim(id))
export const useVoidClaim = () => useClaimAction(id => claimsApi.voidClaim(id))
export const useAddClaimNote = () => useClaimAction(args => claimsApi.addClaimNote(args))

/** `POST /Claims/GetClaimLogs` — infinite pages of the audit trail (newest first), 20 per page. */
export function useClaimLogs(claimId, { pageSize = 20, enabled = true } = {}) {
  const id = Number(claimId) || 0
  const query = useInfiniteQuery({
    queryKey: [...queryKeys.claims.all, 'logs', id, pageSize],
    queryFn: ({ pageParam = 1, signal }) => claimsApi.getClaimLogs({ claimId: id, pageNumber: pageParam, pageSize }, signal),
    initialPageParam: 1,
    getNextPageParam: last => (last && last.pageNumber < last.totalPages ? last.pageNumber + 1 : undefined),
    enabled: enabled && id > 0,
    staleTime: 0
  })
  const pages = query.data?.pages ?? EMPTY
  const logs = pages.flatMap(page => page.logs)
  const totalRecords = pages[0]?.totalRecords ?? 0
  return {
    logs, totalRecords,
    isLoading: enabled && id > 0 && query.isLoading,
    isFetchingMore: query.isFetchingNextPage,
    hasMore: Boolean(query.hasNextPage),
    loadMore: () => query.fetchNextPage(),
    error: query.error, refetch: query.refetch
  }
}

/** History dialog: exactly one server page; no automatic polling or prefetch. */
export function useClaimLogPage(claimId, { pageNumber = 1, pageSize = 10, enabled = false } = {}) {
  const id = Number(claimId)
  const valid = Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(pageNumber) && pageNumber > 0 &&
    Number.isSafeInteger(pageSize) && pageSize > 0 && pageSize <= 100
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'log-page', valid ? id : 0, pageNumber, pageSize],
    queryFn: ({ signal }) => claimsApi.getClaimLogs({ claimId: id, pageNumber, pageSize }, signal),
    enabled: enabled && valid,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false
  })
  return {
    logs: enabled && !query.isError ? query.data?.logs ?? EMPTY : EMPTY,
    page: enabled && !query.isError ? query.data ?? null : null,
    isLoading: enabled && valid && query.isPending,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

/** `GET /Claims/{id}/activity` for the right rail — never cached. */
export function useClaimActivity(claimId) {
  const id = Number(claimId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'activity', id],
    queryFn: ({ signal }) => claimsApi.getClaimActivity(id, signal),
    enabled: id > 0,
    staleTime: 0
  })
  return { activity: query.data ?? EMPTY, isLoading: id > 0 && query.isLoading, error: query.error, refetch: query.refetch }
}

/** Staff users for Assign (POST /Users/getUsers, pageSize 100, active only). */
export function useAssignableUsers(enabled = true) {
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'assignees'],
    queryFn: ({ signal }) => usersApi.getUsers({ pageNumber: 1, pageSize: 100, showInactive: false }, signal),
    enabled,
    staleTime: 5 * 60_000
  })
  const rows = query.data?.rows ?? EMPTY
  return { options: rows.map(u => ({ value: String(u.id), label: u.fullName || u.userName || `User ${u.id}` })), isLoading: query.isLoading }
}

function useSectionQuery(name, claimId, fetcher, empty) {
  const id = Number(claimId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, name, id],
    queryFn: ({ signal }) => fetcher(id, signal),
    enabled: id > 0,
    staleTime: 0
  })
  return { data: query.data ?? empty, isLoading: id > 0 && query.isLoading, isFetched: query.isFetched, error: query.error, refetch: query.refetch }
}

function useSectionMutation(name, fn) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (_data, payload) => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.claims.all, name, Number(payload?.claimId) || 0] })
      queryClient.invalidateQueries({ queryKey: [...queryKeys.claims.all, 'search'] })
    }
  })
}

/* ── Combined Condition · Additional Info · Payment record ── */
const EMPTY_PAYMENT_STATE = Object.freeze({ rows: EMPTY, summary: null })
const EMPTY_ADDITIONAL_INFO = Object.freeze({ claimAdditionalPayment: null, payments: EMPTY_PAYMENT_STATE })
export const useClaimAdditionalInfo = claimId => useSectionQuery('additional-info', claimId, claimsApi.getClaimAdditionalInfo, EMPTY_ADDITIONAL_INFO)
export const useSaveClaimAdditionalInfo = () => useSectionMutation('additional-info', payload => claimsApi.saveClaimAdditionalInfo(payload))

/** Batches a claim has been included in (right rail → Activity). */
export function useClaimBatches(claimId) {
  const id = Number(claimId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'batches', id],
    queryFn: ({ signal }) => claimsApi.getBatchesByClaim(id, signal),
    enabled: id > 0,
    staleTime: 0
  })
  const data = query.data
  return { batches: Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : EMPTY, isLoading: id > 0 && query.isLoading }
}

export function useDeleteClaim() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: id => claimsApi.deleteClaim(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.claims.all })
  })
}

const LOOKUP_STALE = 5 * 60_000

function useLookup(name, fetcher) {
  const query = useQuery({
    queryKey: queryKeys.claims.lookup(name),
    queryFn: ({ signal }) => fetcher(signal),
    staleTime: LOOKUP_STALE
  })
  return { options: query.data ?? EMPTY, isLoading: query.isLoading, error: query.error }
}

export function useClaimLookups() {
  const facilities = useLookup('facilities', claimsApi.getFacilities)
  const diagnoses = useLookup('diagnoses', claimsApi.getDiagnoses)
  const procedures = useLookup('procedures', claimsApi.getProcedures)
  return {
    facilities: facilities.options,
    diagnoses: diagnoses.options,
    procedures: procedures.options,
    isLoading: facilities.isLoading || diagnoses.isLoading || procedures.isLoading,
    failed: [facilities.error && 'facilities', diagnoses.error && 'diagnoses', procedures.error && 'procedures'].filter(Boolean)
  }
}

/** Billing Provider dropdown — POST /Providers/getBillingProviderList. */
export function useBillingProviders(name = '') {
  const term = String(name || '').trim()
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'billing-providers', term],
    queryFn: ({ signal }) => claimsApi.getBillingProviders(term, signal),
    staleTime: LOOKUP_STALE,
    placeholderData: keepPreviousData
  })
  return { providers: query.data ?? EMPTY, isLoading: query.isLoading, isFetching: query.isFetching, error: query.error }
}

/** Referring Provider dropdown — POST /Providers/getReferringProviderList ('' = the whole list). */
export function useReferringProviders(name = '') {
  const term = String(name || '').trim()
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'referring-providers', term],
    queryFn: ({ signal }) => claimsApi.getReferringProviders(term, signal),
    staleTime: LOOKUP_STALE,
    placeholderData: keepPreviousData
  })
  return { providers: query.data ?? EMPTY, isLoading: query.isLoading, isFetching: query.isFetching, error: query.error }
}

export function usePayers() {
  return useLookup('payers', claimsApi.getPayers)
}

/** Debounced payer typeahead — POST GetInsuranceList with the typed text as `payerName`. */
export function usePayerSearch(term = '') {
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'payer-search', term],
    queryFn: ({ signal }) => claimsApi.searchPayers(term, signal),
    enabled: term.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData
  })
  return { options: query.data ?? EMPTY, isFetching: query.isFetching, error: query.error }
}

/**
 * Billing rules for one procedure code on the patient's insurance plan.
 *
 *   useBillingRules(patientInsuranceId, cptCode)
 *   → POST /BillingRules/GetBillingRules { insuranceId, cptCode }
 * `insuranceId` is the plan id (Insurance.id), not the patient-insurance row id.
 *
 * Disabled until both values exist, so the procedure line can call it
 * unconditionally and nothing is requested before a code is picked.
 */
export function useBillingRules(insuranceId, cptCode) {
  const owner = Number(insuranceId) > 0 ? Number(insuranceId) : 0
  const code = String(cptCode ?? '').trim()

  const query = useQuery({
    /* Local key: no new factory needed in the shared queryKeys module. */
    queryKey: ['claims', 'billingRules', owner, code],
    queryFn: ({ signal }) => claimsApi.getBillingRules({ insuranceId: owner, cptCode: code }, signal),
    enabled: owner > 0 && code !== '',
    staleTime: 60_000
  })

  return {
    rules: query.data ?? EMPTY,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error
  }
}

export function usePatientHits(term) {
  const clean = String(term ?? '').trim()
  const query = useQuery({
    queryKey: queryKeys.claims.patientHits(clean),
    /* GET /Patient/GetPatientList?firstName= — 2+ chars, no caching (same as Messages). */
    queryFn: ({ signal }) => claimsApi.searchPatients(clean, signal),
    enabled: clean.length >= 2,
    staleTime: 0,
    gcTime: 0,
    placeholderData: keepPreviousData
  })
  return { hits: clean.length >= 2 ? query.data ?? EMPTY : EMPTY, isFetching: query.isFetching, error: query.error }
}

/** Patient insurance on file for one coverage type (enabled only while `enabled`). */
export function usePatientInsurance(patientId, type, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.claims.all, 'patient-insurance', id, type],
    queryFn: ({ signal }) => claimsApi.getPatientInsurance(id, type, signal),
    enabled: enabled && id > 0 && Boolean(type),
    staleTime: 60_000
  })
  return { data: query.data ?? null, isLoading: query.isLoading, isFetched: query.isFetched, error: query.error, refetch: query.refetch }
}

export function usePrimaryInsurance(patientId) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: queryKeys.claims.primaryInsurance(id),
    queryFn: ({ signal }) => claimsApi.getPrimaryInsurance(id, signal),
    enabled: id > 0,
    staleTime: 60_000
  })
  return { data: query.data ?? null, isLoading: id > 0 && query.isLoading, error: query.error }
}
