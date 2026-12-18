/**
 * useScheduler.js — the Scheduler's data layer, in React Query.
 * ============================================================================
 * COPY TO:  src/query/hooks/useScheduler.js
 *
 * The scheduler asks three questions, so it gets three queries:
 *
 *   useSchedulerProviders(practiceId)          who can be booked
 *   useAppointments(filters)                   what is booked in the visible range
 *   useProviderSchedule(providerId, dayOfWeek) that caregiver's working hours
 *
 * Each one carries its own inputs in its key, which is what replaces the old
 * `lastFetchKeyRef` / `refreshSeq` bookkeeping: change a filter and the key
 * changes, so React Query fetches and cancels the previous request by itself.
 *
 * The appointments list is combined with `useAppointments` + `onAppointmentSaved`,
 * so a dialog that creates or moves an appointment does not need to know how the
 * calendar refreshes itself.
 * ============================================================================
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteAppointment,
  getAppointment,
  getProviderSchedule,
  listPatients,
  listProviders,
  saveAppointment,
  searchAppointments,
  swapAppointment
} from '../../views/Scheduler/schedulerApi'
import { queryKeys } from '../queryKeys'

/**
 * Caregivers for the practice. `enabled` keeps the request from firing with an
 * empty practice id, which the API would reject.
 */
export function useSchedulerProviders(practiceId) {
  const query = useQuery({
    queryKey: queryKeys.scheduler.providers(practiceId),
    queryFn: ({ signal }) => listProviders({ practiceId }, signal),
    enabled: Boolean(practiceId),
    /* A staff list changes once in a blue moon. */
    staleTime: 5 * 60_000,
  })

  return {
    providers: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Bookings for the visible range.
 *
 * `staleTime: 0` because a colleague may book into the same slot from another
 * workstation. Coming back to the tab should ask again, not trust a five-minute
 * old picture of the day.
 */
export function useAppointments(filters = {}) {
  const { practiceId, providerId, startDate, endDate } = filters
  const ready = Boolean(practiceId && startDate)

  const query = useQuery({
    queryKey: queryKeys.scheduler.appointments(filters),
    queryFn: ({ signal }) => searchAppointments(filters, signal),
    enabled: ready,
    staleTime: 0,
    gcTime: 60_000,
  })

  return {
    appointments: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/**
 * Working hours — operational metadata, not PHI, and it only changes when the
 * practice edits a rota. A failure here is not an error the user needs to see:
 * the screen simply shows no hours.
 */
export function useProviderSchedule(providerId, dayOfWeek) {
  const ready = providerId > 0 && Boolean(dayOfWeek)

  const query = useQuery({
    queryKey: queryKeys.scheduler.schedule(providerId, dayOfWeek),
    queryFn: ({ signal }) => getProviderSchedule({ providerId: String(providerId), dayOfWeek }, signal),
    enabled: ready,
    staleTime: 5 * 60_000,
    /* Working hours are not worth retrying hard. */
    retry: false,
  })

  return {
    schedule: query.data ?? null,
    isLoading: ready && query.isLoading,
    error: query.error,
  }
}

/** The patient picker inside the appointment dialog. */
export function useSchedulerPatients(providerId) {
  const query = useQuery({
    queryKey: queryKeys.scheduler.patients(providerId),
    queryFn: ({ signal }) => listPatients({ providerId }, signal),
    staleTime: 60_000,
  })

  return { patients: query.data ?? [], isLoading: query.isLoading, error: query.error }
}

/** One appointment, for the edit dialog. */
export function useAppointment(id) {
  const query = useQuery({
    queryKey: queryKeys.scheduler.detail(id),
    queryFn: ({ signal }) => getAppointment(id, signal),
    enabled: Boolean(id),
    staleTime: 0,
    gcTime: 0,
  })

  return { appointment: query.data ?? null, isLoading: query.isLoading, error: query.error }
}

/* ────────────────────────────── writes ──────────────────────────────────── */

/**
 * One hook for each write, all with the same rule: after it succeeds, mark the
 * scheduler prefix stale. Every mounted calendar and picker reloads itself, and
 * the dialog does not have to know what is on screen behind it.
 */
function useSchedulerWrite(mutationFn) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.scheduler.all }),
  })
}

export function useSaveAppointment() {
  return useSchedulerWrite(draft => saveAppointment(draft))
}

export function useDeleteAppointment() {
  return useSchedulerWrite(args => deleteAppointment(args))
}

export function useSwapAppointment() {
  return useSchedulerWrite(draft => swapAppointment(draft))
}
