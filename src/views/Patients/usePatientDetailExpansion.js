import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useQueries } from '@tanstack/react-query'

import { queryKeys } from '../../query/queryKeys'
import { patientsApi } from './patientsApi'
import { DEFAULT_DETAIL_KEYS, filterKnownKeys } from './patientDetailFields'

const DETAIL_STALE_TIME = 60_000
const DETAIL_GC_TIME = 5 * 60_000

const toPositiveId = value => {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : 0
}

export function useDetailFieldKeys() {
  const [keys, setKeys] = useState(() => [...DEFAULT_DETAIL_KEYS])

  const save = useCallback(next => {
    const clean = filterKnownKeys(Array.isArray(next) ? next.filter(key => typeof key === 'string') : [])
    setKeys(clean)
  }, [])

  return { keys, save }
}

export function usePatientDetailExpansion() {
  const [openIds, setOpenIds] = useState(() => [])

  const openSet = useMemo(() => new Set(openIds.filter(id => toPositiveId(id))), [openIds])

  const toggleAll = useCallback(ids => {
    const available = []
    for (const id of ids || []) {
      const value = toPositiveId(id)
      if (value && !available.includes(value)) available.push(value)
    }
    setOpenIds(current => {
      const currentSet = new Set(current.filter(id => toPositiveId(id)))
      return available.length > 0 && available.every(id => currentSet.has(id)) ? [] : available
    })
  }, [])

  const toggleRow = useCallback(patientId => {
    const value = toPositiveId(patientId)
    if (!value) return
    setOpenIds(current => {
      const filtered = current.filter(id => toPositiveId(id))
      if (!filtered.includes(value)) return [value]
      if (filtered.length === 1) return []
      return filtered.filter(id => id !== value)
    })
  }, [])

  const clear = useCallback(() => setOpenIds([]), [])

  /*
   * A click anywhere outside the open detail row closes it. The row is marked with
   * `data-patient-detail`, so the check is "was the click inside the expanded row
   * or on its own expand button?" — anything else (another row, the filters, the
   * page chrome) collapses it.
   *
   * `pointerdown` rather than `click`: the intent is registered before React
   * processes the click, so opening one row and immediately clicking another does
   * not fight over the state in the same tick.
   */
  const openIdsRef = useRef(openIds)
  openIdsRef.current = openIds

  useEffect(() => {
    if (!openIds.length) return undefined

    const isInsideAnOpenRow = target =>
      Boolean(target?.closest?.('[data-patient-detail], .pat-expand, .pat-expand-all'))

    const onPointerDown = event => {
      if (isInsideAnOpenRow(event.target)) return
      if (!openIdsRef.current.length) return
      setOpenIds([])
    }

    const onKeyDown = event => {
      if (event.key === 'Escape') setOpenIds([])
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openIds.length])

  const openQueries = useQueries({
    queries: openIds.filter(id => toPositiveId(id)).map(patientId => ({
      queryKey: queryKeys.patients.detail(patientId),
      queryFn: () => patientsApi.getPatientById(patientId),
      enabled: false,
      staleTime: DETAIL_STALE_TIME,
      gcTime: DETAIL_GC_TIME,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false
    }))
  })

  const details = useMemo(() => {
    const map = new Map()
    const ids = openIds.filter(id => toPositiveId(id))
    ids.forEach((patientId, index) => {
      const query = openQueries[index]
      if (!query) return
      map.set(patientId, {
        data: query.data?.normalized?.values ?? null,
        loading: query.isFetching || query.isLoading,
        error: query.error || null
      })
    })
    return map
  }, [openIds, openQueries])

  const isOpen = useCallback(patientId => openSet.has(toPositiveId(patientId)), [openSet])

  const detailOf = useCallback(patientId => details.get(toPositiveId(patientId)) ?? null, [details])

  const retry = useCallback(
    patientId => {
      const index = openIds.filter(id => toPositiveId(id)).indexOf(toPositiveId(patientId))
      if (index < 0) return
      openQueries[index]?.refetch?.()
    },
    [openIds, openQueries]
  )

  /* Round 34 — the settings dialog edits the open set directly, so it needs the
     current ids and a way to replace them in one go. */
  const openIdsForSettings = useMemo(() => [...openSet], [openSet])

  const setOpen = useCallback(
    ids => {
      const next = []
      for (const id of ids || []) {
        const value = toPositiveId(id)
        if (value && !next.includes(value)) next.push(value)
      }
      setOpenIds(next)
    },
    []
  )

  return { isOpen, detailOf, retry, toggleRow, toggleAll, clear, openIdsForSettings, setOpen }
}
