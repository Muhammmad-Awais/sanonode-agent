import { useRef } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { patientsApi } from '../../views/Patients/patientsApi'
import { queryKeys } from '../queryKeys'

export function usePatientSearch(criteria) {
  const query = useQuery({
    queryKey: queryKeys.patients.search(criteria),
    queryFn: ({ signal }) => patientsApi.searchPatients(criteria, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  return {
    rows: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useProviders() {
  const query = useQuery({
    queryKey: queryKeys.patients.providers(),
    queryFn: ({ signal }) => patientsApi.getProviders(0, signal),
    staleTime: 5 * 60_000,
  })

  return {
    providers: query.data ?? [],
    isLoading: query.isLoading,
    refetch: query.refetch,
  }
}

export function usePatientRecord(id) {
  const hasId = id !== null && id !== undefined && id !== 0 && id !== ''

  const query = useQuery({
    queryKey: queryKeys.patients.detail(id),
    queryFn: ({ signal }) => patientsApi.getPatientById(id, signal),
    enabled: hasId,
    staleTime: 0,
    gcTime: 0,
  })

  return {
    record: query.data ?? null,
    isLoading: hasId && query.isLoading,
    error: query.error,
  }
}

export function useSavePatient() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload) => patientsApi.savePatient(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
  })
}

export function usePatientInsuranceByType(patientId, type, active = true) {
  const enabled = Boolean(active && Number(patientId) > 0 && ['Primary', 'Secondary', 'Other'].includes(type))
  const query = useQuery({
    queryKey: queryKeys.patients?.insuranceByType(patientId, type),
    queryFn: ({ signal }) => patientsApi.getPatientInsuranceByType(patientId, type, signal),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  return {
    records: query.error ? [] : (query.data ?? []),
    isLoading: enabled && query.isLoading,
    isFetching: enabled && query.isFetching,
    isSuccess: enabled && query.isSuccess && !query.error,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch,
  }
}

export function usePatientInsurancePlans(active = true) {
  const query = useQuery({
    queryKey: queryKeys.patients?.insurancePlans(),
    queryFn: ({ signal }) => patientsApi.getInsurancePlans(signal),
    enabled: Boolean(active),
    staleTime: 5 * 60_000,
  })

  return {
    plans: query.error ? [] : (query.data ?? []),
    isLoading: Boolean(active) && query.isLoading,
    isFetching: Boolean(active) && query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useSavePatientInsurance(patientId, type) {
  const queryClient = useQueryClient()
  const key = queryKeys.patients?.insuranceByType(patientId, type)
  const refreshRef = useRef(null)
  const mutation = useMutation({
    mutationFn: (payload) => patientsApi.savePatientInsurance(payload),
    retry: 0,
    onSuccess: () => {
      refreshRef.current = queryClient.invalidateQueries({ queryKey: key, exact: true })
    },
    onError: (error) =>
      error?.outcomeUnknown || error?.status >= 500
        ? queryClient.invalidateQueries({ queryKey: key, exact: true })
        : undefined,
  })

  return {
    ...mutation,
    waitForRefresh: () => refreshRef.current || Promise.resolve(),
    getRefreshState: () => queryClient.getQueryState(key),
  }
}