/* Merge Tool ki patient search — react-query ke baghair.

   Wajah: pehle yeh hook react-query ke andar tha, jis se app ke react-query
   version se mismatch par browser mein `observer.getOptimisticResult is not a
   function` aata tha. Ab seedha patientsApi call + AbortController.

   Behaviour (user ki hidayat):
   - koi auto/debounce search nahi — sirf jab `term` (submitted) badle.
   - minimum 3 characters.
   - purana response `requestRef` se ignore hota hai (stale guard). */
import { useEffect, useMemo, useRef, useState } from 'react'
import patientsApi from './patientsApi'

const MIN_MERGE_SEARCH_LENGTH = 3

export const MERGE_SEARCH_MIN_LENGTH = MIN_MERGE_SEARCH_LENGTH

export function usePatientMergeSearch(term, { enabled = true, excludeId = null } = {}) {
  const needle = String(term || '').trim()
  const canSearch = Boolean(enabled) && needle.length >= MIN_MERGE_SEARCH_LENGTH

  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ rows: [], error: null, isSearching: false, searchedFor: '' })
  const requestRef = useRef(0)

  useEffect(() => {
    if (!canSearch) {
      setState({ rows: [], error: null, isSearching: false, searchedFor: '' })
      return undefined
    }

    const id = ++requestRef.current
    const controller = new AbortController()
    setState(prev => ({ rows: prev.searchedFor === needle ? prev.rows : [], error: null, isSearching: true, searchedFor: prev.searchedFor }))

    patientsApi
      .searchPatientsForMerge(needle, { pageSize: 20 }, controller.signal)
      .then(rows => {
        if (id !== requestRef.current) return
        setState({ rows: Array.isArray(rows) ? rows : [], error: null, isSearching: false, searchedFor: needle })
      })
      .catch(error => {
        if (error?.name === 'AbortError') return
        if (id !== requestRef.current) return
        /* Fail par crash nahi — UI saaf message dikhata hai. */
        setState({ rows: [], error, isSearching: false, searchedFor: needle })
      })

    return () => controller.abort()
  }, [needle, canSearch, nonce])

  const rows = useMemo(() => {
    if (state.searchedFor !== needle) return []
    const list = Array.isArray(state.rows) ? state.rows : []
    return excludeId ? list.filter(row => String(row?.id) !== String(excludeId)) : list
  }, [state.rows, state.searchedFor, needle, excludeId])

  return {
    rows,
    hasSearched: canSearch && !state.isSearching && state.searchedFor === needle,
    isSearching: canSearch && state.isSearching,
    isLoading: canSearch && state.isSearching,
    error: state.error,
    refetch: () => setNonce(value => value + 1)
  }
}

export default usePatientMergeSearch
