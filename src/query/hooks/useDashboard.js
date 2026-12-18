/**
 * useDashboard.js — the Dashboard's data layer, in React Query.
 * ============================================================================
 * COPY TO:  src/query/hooks/useDashboard.js
 *
 * The dashboard is read-only: one endpoint, one range. That makes it the
 * simplest hook in the app — and the one where caching pays off most, because
 * switching to Patients and back should not re-run five aggregate queries on
 * the server.
 *
 * The range is part of the key, so changing the dates is a new request, and
 * going back to a range you already looked at is instant.
 * ============================================================================
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getOverview } from '../../views/Dashboard/dashboardApi'
import { queryKeys } from '../queryKeys'

/**
 * @param {{from: string, to: string}} range the dates the dashboard is showing
 * @returns {{ overview, isLoading, isFetching, error, refetch }}
 */
export function useDashboardOverview(range) {
  const query = useQuery({
    queryKey: queryKeys.dashboard.overview(`${range?.from}|${range?.to}`),
    queryFn: ({ signal }) => getOverview(range, signal),

    /* Changing the dates keeps the previous figures on screen while the new
       ones load, so the page does not flash empty every time a range is picked. */
    placeholderData: keepPreviousData,

    /**
     * Figures are aggregates over the whole practice. A minute of staleness is
     * fine and saves the server real work; the Refresh button is one click away
     * and refetch() ignores staleTime.
     */
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  })

  return {
    overview: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}
