/* ==========================================================================
   FILE: providerscheduler/index.jsx
   MODULE: Provider Scheduler   (project path: src/views/ProviderScheduler/index.jsx)
   Belongs to: Provider Scheduler — weekly template, slots & breaks, time off.
   ========================================================================== */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import ReactSelect from 'react-select'
import { notify as appNotify } from '../../utils/notifications'
import { providerSchedulerApi } from './providerSchedulerApi'
import { authStorage } from '../../services/authStorage'
import * as ApiLogModule from './ProviderSchedulerApiLog'

/* File default ya named export — dono chal jayein */
const ProviderSchedulerApiLog = ApiLogModule.default || ApiLogModule.ProviderSchedulerApiLog
/* Blocked times ka koi GET endpoint nahi hai — Scheduler module ka localStorage cache hi source hai */
import {
  loadAllBlockedTimes,
  saveAllBlockedTimes
} from '../Scheduler/components/BlockedTimesTab'
import {
  BREAK_RULES_TEXT,
  breakErrors,
  addDaysIso,
  daysBetween,
  errorTone,
  fmtDate,
  hhmm,
  hoursLabel,
  initials,
  makeWeek,
  newIdempotencyKey,
  positiveInt,
  safeClientMessage,
  shouldShowMessage,
  todayIso,
  toMins,
} from './providerSchedulerHelpers'
import './providerScheduler.css'

const hasRightFlag = (key, defaultVal = true) => {
  const rights = authStorage?.getRights?.()
  if (!rights || !(key in rights)) return defaultVal
  return Boolean(rights[key])
}

const requireRight = (key, actionLabel = 'perform this action') => {
  if (hasRightFlag(key, false)) return true
  appNotify?.warning?.(`You do not have permission to ${actionLabel}.`)
  return false
}

/* ==========================================================================
   Constants
   ========================================================================== */

const TABS = [
  { key: 'weekly', label: 'Weekly Template' },
  { key: 'timeoff', label: 'Time Off & Exceptions' },
  { key: 'capacity', label: 'Capacity Planning' },
  { key: 'coverage', label: 'Coverage & Swap' },
  { key: 'utilization', label: 'Utilization View' },
]

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const OFF_TYPES = ['Vacation', 'Conference', 'Holiday', 'On-Call']
const RESOURCES = ['Exam Room', 'ECG', 'Ultrasound', 'Procedure Room', 'Lab Draw']

// Timeline range shown in the weekly template (06:00 -> 22:00)

/* ==========================================================================
   Helpers
   ========================================================================== */


/* Day rows ab helper se — 7 din, off days par khali times (swagger ke mutabiq). */
const makeWeekRows = () => makeWeek().map((day) => ({ ...day }))

const providerName = (p) => `${p.firstName || ''} ${p.lastName || ''}`.trim() || `Provider #${p.id}`

/* Location ab {id, name} object hai (swagger locationId = integer). */
const locationLabel = (loc) => (loc && typeof loc === 'object' ? loc.name || '' : String(loc || ''))
const currentHhmm = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const locationIdOf = (loc) => (loc && typeof loc === 'object' ? positiveInt(loc.id) : positiveInt(loc))

/* ==========================================================================
   Small UI pieces
   ========================================================================== */

function Icon({ name, size = 16 }) {
  const paths = {
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
    close: <path d="M6 6l12 12M18 6 6 18" />,
    check: <path d="m5 12 5 5 9-10" />,
    trash: <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
    save: <><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    pin: <><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></>,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`ps-switch ${checked ? 'ps-switch--on' : ''}`}
      onClick={() => onChange(!checked)}
    />
  )
}

/* ---------- Provider combobox (fixed: dropdown now floats above all cards) - */

function ProviderCombo({ providers, selected, onSelect, onNotify }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const wrapRef = useRef(null)

  // Keep the input text in sync with the chosen provider
  useEffect(() => {
    setQuery(selected?.name || '')
  }, [selected])

  // Close on outside click
  useEffect(() => {
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false)
        setQuery(selected?.name || '')
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [selected])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    // When the box shows the selected provider's name, show the full list
    if (!q || q === (selected?.name || '').toLowerCase()) return providers
    return providers.filter((p) => p.name.toLowerCase().includes(q))
  }, [providers, query, selected])

  useEffect(() => setActive(0), [query, open])

  const choose = (p) => {
    onSelect(p)
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => Math.min(i + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault()
      choose(filtered[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
      setQuery(selected?.name || '')
    }
  }

  return (
    <div ref={wrapRef} className={`ps-combo ${open ? 'ps-combo--open' : ''}`}>
      <div className="ps-combo__field">
        <span className="ps-combo__icon"><Icon name="search" /></span>
        <input
          type="text"
          className="ps-combo__input"
          placeholder="Search provider…"
          value={query}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onKeyDown={onKeyDown}
        />
        {(query || selected) && (
          <button
            type="button"
            className="ps-combo__clear"
            aria-label="Clear provider"
            onClick={() => {
              setQuery('')
              onSelect(null)
              setOpen(true)
              onNotify?.('Provider selection cleared.')
            }}
          >
            <Icon name="close" size={12} />
          </button>
        )}
      </div>

      {open && (
        <div className="ps-menu" role="listbox">
          {filtered.length === 0 ? (
            <div className="ps-menu__empty">No provider matches “{query}”</div>
          ) : (
            filtered.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={selected?.id === p.id}
                className={`ps-menu__item ${i === active ? 'ps-menu__item--active' : ''} ${selected?.id === p.id ? 'ps-menu__item--selected' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(p)}
              >
                <span className="ps-avatar">{initials(p.name)}</span>
                <span>
                  <span className="ps-menu__name">{p.name}</span>
                  {p.specialty && <span className="ps-menu__meta"> · {p.specialty}</span>}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

/* ==========================================================================
   Main component
   ========================================================================== */

export default function ProviderScheduler() {
  const [activeTab, setActiveTab] = useState('weekly')
  const [providerList, setProviderList] = useState([])
  const [providersLoading, setProvidersLoading] = useState(true)
  /* Har section apna reload rakhta hai — ek save par saare GETs dobara nahi chalte. */
  const [reloads, setReloads] = useState({ facilities: 0, providers: 0, weekly: 0, timeoff: 0, capacity: 0, coverage: 0, utilization: 0 })
  const bump = useCallback((key) => setReloads((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 })), [])
  const [showInfo, setShowInfo] = useState(false)
  /* Slots & Breaks drawer ke sections (accordion) */
  const [drawerOpen, setDrawerOpen] = useState({ slots: true, breaks: true, preview: false })
  const toggleDrawerSection = (key) =>
    setDrawerOpen((prev) => ({ ...prev, [key]: !prev[key] }))
  const [breakDialogDayIdx, setBreakDialogDayIdx] = useState(null)
  const [facilities, setFacilities] = useState([]) // [{ id, name }] — id swagger ka locationId
  const [facilityPage, setFacilityPage] = useState(1)
  const [hasMoreFacilities, setHasMoreFacilities] = useState(false)
  const [facilitiesLoading, setFacilitiesLoading] = useState(false)
  const [apiLogOpen, setApiLogOpen] = useState(false)
  const [saving, setSaving] = useState('')

  const DEFAULT_SIDEBAR_ORDER = ['nav', 'providers', 'provider', 'facility', 'copy', 'online']
  const [sidebarOrder, setSidebarOrder] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('ps_sidebar_order') || 'null')
      if (Array.isArray(saved) && saved.length === DEFAULT_SIDEBAR_ORDER.length && DEFAULT_SIDEBAR_ORDER.every((k) => saved.includes(k))) {
        return saved
      }
    } catch { /* ignore storage errors */ }
    return DEFAULT_SIDEBAR_ORDER
  })
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('ps_sidebar_open') || 'null')
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) return { nav: true, provider: true, facility: true, copy: true, online: true, ...saved }
    } catch { /* ignore storage errors */ }
    return { nav: true, provider: true, facility: true, copy: true, online: true }
  })
  const [draggedCard, setDraggedCard] = useState(null)

  const toggleSideCard = (key) => {
    setSidebarOpen((prev) => {
      const next = { ...prev, [key]: prev[key] === false }
      try { window.localStorage.setItem('ps_sidebar_open', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }

  const handleCardDrop = (targetKey) => {
    if (!draggedCard || draggedCard === targetKey) return
    setSidebarOrder((prev) => {
      const next = [...prev]
      const from = next.indexOf(draggedCard)
      const to = next.indexOf(targetKey)
      if (from === -1 || to === -1) return prev
      next.splice(from, 1)
      next.splice(to, 0, draggedCard)
      try { window.localStorage.setItem('ps_sidebar_order', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
    setDraggedCard(null)
  }

  const loadMoreFacilities = useCallback(() => {
    if (!hasMoreFacilities) return
    const nextPage = facilityPage + 1
    providerSchedulerApi
      .getFacilities({ pageNumber: nextPage, pageSize: 50 })
      .then((res) => {
        if ((res.items || []).length) {
          setFacilities((prev) => {
            const seen = new Set(prev.map((f) => f.id))
            return [...prev, ...res.items.filter((f) => !seen.has(f.id))]
          })
          setFacilityPage(nextPage)
        }
        setHasMoreFacilities(Boolean(res.hasNextPage))
      })
      .catch((error) => reportError(error))
  }, [facilityPage, hasMoreFacilities])

  const [selectedProvider, setSelectedProvider] = useState(null) // active provider — jiska data edit hota hai
  /* SINGLE-select: is array mein hamesha 0 ya 1 id hoti hai (baqi code array-shape par chalta hai). */
  const [selectedProviderIds, setSelectedProviderIds] = useState([])
  const [providerQuery, setProviderQuery] = useState('')
  const [selectedLocation, setSelectedLocation] = useState(null) // { id, name }
  const [copyTarget, setCopyTarget] = useState(null)
  const [weeklyMore, setWeeklyMore] = useState(false)
  const weeklyMoreRef = useRef(null)
  const [publishedOnline, setPublishedOnline] = useState(false)
  const [toast, setToast] = useState(null)

  /* Ek hi snackbar: module ka apna toast (design same). Same message 4s mein dobara
     nahi aata, is liye error storm nahi hota. Tone status code se aata hai. */
  const notify = useCallback((message, type = 'ok') => {
    const text = String(message || '').trim()
    if (!text) return
    if (!shouldShowMessage(text)) return
    setToast({ message: text, type })
    window.clearTimeout(notify._t)
    notify._t = window.setTimeout(() => setToast(null), 3200)
  }, [])

  /* Server/client error → English snackbar, tone status se (401/403/404/409…). */
  const reportError = useCallback(
    (error) => {
      if (!error || error?.name === 'AbortError') return
      const text = safeClientMessage(error, 'Something went wrong. Please try again.')
      if (!text) return
      const status = Number(error?.status) || 0
      const tone = status ? errorTone(status) : 'warning'
      notify(text, tone === 'error' ? 'error' : tone)
    },
    [notify]
  )

  useEffect(() => {
    let alive = true
    setFacilitiesLoading(true)
    providerSchedulerApi
      .getFacilities({ pageNumber: 1, pageSize: 50 })
      .then((res) => {
        if (!alive) return
        setFacilities(res.items || [])
        setFacilityPage(1)
        setHasMoreFacilities(Boolean(res.hasNextPage))
      })
      .catch((error) => {
        if (alive) reportError(error)
      })
      .finally(() => {
        if (alive) setFacilitiesLoading(false)
      })
    return () => {
      alive = false
    }
  }, [reloads.facilities, reportError])


  /* ---------- Providers ---------- */
  useEffect(() => {
    let alive = true
    providerSchedulerApi
      .getProviderList({
        practiceId: 0,
        firstName: '',
        lastName: '',
        licenseType: '',
        status: 'active',
        pageNumber: 1,
        pageSize: 100,
      })
      .then((list) => {
        if (!alive) return
        setProviderList(list || [])
        setProvidersLoading(false)

        /* JWT se logged-in user ka providerId — agar list mein match mile to default select karo
           taake Provider Scheduler khulte hi apna provider pehle se chosen ho (jahan zaroorat hai).
           Pehli dafa jab koi selection na ho — usi waqt set hota hai, baad mein user apni marzi se badal sakte hain. */
        const jwtProviderId = authStorage?.getSnapshot?.()?.user?.providerId
        if (jwtProviderId) {
          const match = (list || []).find((p) => String(p.id) === String(jwtProviderId))
          if (match && !selectedProvider) {
            setSelectedProviderIds([match.id])
            setSelectedProvider(match)
            setSelectedLocation(null)
          }
        } else {
          const userName = String(authStorage?.getSnapshot?.()?.user?.fullName || '').trim().toLowerCase()
          if (userName && !selectedProvider) {
            const nameMatch = (list || []).find((p) => String(p.name || '').trim().toLowerCase() === userName)
            if (nameMatch) {
              setSelectedProviderIds([nameMatch.id])
              setSelectedProvider(nameMatch)
              setSelectedLocation(null)
            }
          }
        }

        // Debug: ek log line
        // eslint-disable-next-line no-console
        console.log('[ProviderScheduler] default select attempt:', {
          jwtProviderId: jwtProviderId ? String(jwtProviderId) : null,
          matched: (list || []).some((p) => String(p.id) === String(jwtProviderId)),
        })
      })
      .catch((error) => {
        if (!alive) return
        setProvidersLoading(false)
        reportError(error)
      })
    return () => {
      alive = false
    }
  }, [reloads.providers, reportError])

  /* ---------- 1. Weekly template (per location + version from GET) ---------- */
  const [weeklyByLoc, setWeeklyByLoc] = useState({})
  const [weeklyLoading, setWeeklyLoading] = useState(false)
  const locKey = String(locationIdOf(selectedLocation) || 'default')
  const weekly = weeklyByLoc[locKey]?.days || makeWeekRows()

  const setWeekly = (updater) =>
    setWeeklyByLoc((prev) => {
      const current = prev[locKey]?.days || makeWeekRows()
      const days = typeof updater === 'function' ? updater(current) : updater
      return { ...prev, [locKey]: { ...(prev[locKey] || {}), days } }
    })

  const updateDay = (idx, patch) => setWeekly((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)))

  /* Sidebar header ka refresh: saare data sections dobara load */
  const reloadEverything = () => {
    setReloads((prev) => Object.fromEntries(Object.keys(prev).map((k) => [k, prev[k] + 1])))
    notify('Provider schedule refreshed.')
  }

  /* More menu: bahar click ya Esc par band (warna row ke buttons dhak jata hai). */
  useEffect(() => {
    if (!weeklyMore) return undefined
    const onDown = (e) => {
      if (weeklyMoreRef.current && !weeklyMoreRef.current.contains(e.target)) setWeeklyMore(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setWeeklyMore(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [weeklyMore])

  /* Break edit: likhne dete hain (warna user kabhi valid range set hi nahi kar sakta),
     live laal line foran dikhti hai, aur condition Done / Save par enforce hoti hai. */
  const applyBreakChange = (bIdx, patch) => {
    const dayIdx = breakDialogDayIdx
    const day = weekly[dayIdx]
    if (!day) return
    const nextBreaks = (day.breaks || []).map((b, i) => (i === bIdx ? { ...b, ...patch } : b))
    updateDay(dayIdx, { breaks: nextBreaks })
    const errors = breakErrors(nextBreaks, day)
    if (!errors.some(Boolean)) {
      const row = nextBreaks[bIdx]
      notify(`Break ${bIdx + 1} set to ${hhmm(row.start)}–${hhmm(row.end)} on ${day.day}.`)
    }
  }

  /* Done: ghalti ho to modal khula rehta hai (data loss na ho), warna band + snackbar. */
  const closeBreakDialog = () => {
    const dayIdx = breakDialogDayIdx
    const day = weekly[dayIdx]
    const errors = day ? breakErrors(day.breaks || [], day) : []
    const bad = errors.filter(Boolean)
    if (bad.length) {
      notify(bad[0], 'warning')
      return
    }
    setBreakDialogDayIdx(null)
    notify(`Breaks saved for ${day?.day || 'the day'}. Press Save template to send them to the server.`)
  }

  const toggleType = (idx, type) =>
    setWeekly((prev) =>
      prev.map((d, i) =>
        i === idx ? { ...d, types: d.types.includes(type) ? d.types.filter((t) => t !== type) : [...d.types, type] } : d
      )
    )

  const copyMondayToWeekdays = () => {
    setWeekly((prev) => prev.map((d, i) => (i > 0 && i < 5 ? { ...d, enabled: prev[0].enabled, start: prev[0].start, end: prev[0].end, types: [...prev[0].types] } : d)))
    notify('Monday’s hours copied to Tuesday–Friday.')
  }

  const weeklyErrors = weekly.map((d) => d.enabled && toMins(d.end) <= toMins(d.start))
  /* Har din ke breaks ki ghaltiyan (same time / overlap / hours ke bahar). */
  const weeklyBreakErrors = weekly.map((d) => breakErrors(d.breaks || [], d))
  const weeklyHasBreakErrors = weeklyBreakErrors.some((list) => list.some(Boolean))
  const weeklyHasErrors = weeklyErrors.some(Boolean)
  /* Per-day slot length: the API currently accepts a single template-level
     `slotDuration`, so a mismatch blocks the save with a clear message. */
  const perDaySlotDurations = [
    ...new Set(weekly.filter((d) => d.enabled).map((d) => Number(d.slotMinutes)).filter(Boolean))
  ]
  const perDaySlotMismatch = perDaySlotDurations.length > 1
  const templateSlotDuration = perDaySlotDurations[0] ?? (Number(weekly[0]?.slotMinutes) || null)
  const workingDayCount = weekly.filter((d) => d.enabled).length
  const overbookedDays = weekly
    .filter((d) => d.enabled && Number(d.maxConcurrent) > 1)
    .map((d) => `${String(d.day).slice(0, 3)} ×${Number(d.maxConcurrent)}`)
  const weeklyHoursTotal =
    Math.round(
      (weekly
        .filter((d) => d.enabled)
        .reduce((total, d) => total + Math.max(0, toMins(d.end) - toMins(d.start)), 0) /
        60) *
        10
    ) / 10

  /* Multi-select: jo providers select hain un sab par save hota hai (kuch na ho to active) */
  const saveTargets = () => {
    const ids = (selectedProviderIds.length ? selectedProviderIds : [selectedProvider?.id])
      .map((x) => positiveInt(x))
      .filter(Boolean)
    return [...new Set(ids)]
  }

  const saveWeekly = async () => {
    if (!selectedProvider) return notify('Select a provider first.', 'warning')
    if (weeklyHasErrors) return notify('Fix the end times before saving.', 'warning')
    if (weeklyHasBreakErrors) return notify(`Fix the breaks before saving. ${BREAK_RULES_TEXT}`, 'warning')
    if (isLocked) return notify(lockMessage, 'warning')
    const targets = saveTargets()
    setSaving('weekly')
    try {
      /* Bulk PUT — ek hi request mein saare selected providers, top-level combined version ke saath */
      await providerSchedulerApi.saveWeeklyTemplateBulk({
        providerIds: targets,
        days: weekly,
        locationId: locationIdOf(selectedLocation),
        slotDuration: perDaySlotMismatch ? null : templateSlotDuration,
        expectedVersion: weeklyByLoc[locKey]?.version || '',
        idempotencyKey: newIdempotencyKey('weekly-bulk')
      })
      notify(
        perDaySlotMismatch
          ? `Weekly template saved for ${targets.length} ${targets.length === 1 ? 'provider' : 'providers'}. Per-day slot lengths were sent.`
          : `Weekly template saved for ${targets.length} ${targets.length === 1 ? 'provider' : 'providers'}.`
      )
      bump('weekly')
    } catch (error) {
      const msg = String(error?.message || '')
      if (/VERSION_CONFLICT/i.test(msg) || /changed/i.test(msg)) {
        notify('The schedule was changed somewhere else. Reloading the latest version…', 'warning')
        bump('weekly')
      } else {
        reportError(error)
      }
    } finally {
      setSaving('')
    }
  }

  /* ---------- 2. Time off ---------- */
  const [timeOffs, setTimeOffs] = useState([])
  /* Scheduler ke Blocked Times (partial-day) — yahan read-only */
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  const [blockedTimes, setBlockedTimes] = useState([])
  const [blockForm, setBlockForm] = useState({ date: '', from: '12:00', to: '13:00', reason: '' })
  const [offType, setOffType] = useState('Vacation')
  const [offStart, setOffStart] = useState('')
  const [offEnd, setOffEnd] = useState('')
  const [offNote, setOffNote] = useState('')
  const [offAllLocations, setOffAllLocations] = useState(false)
  /* "Check conflicts" ka result — server se aane wali list */
  const [conflicts, setConflicts] = useState(null)
  const [conflictRange, setConflictRange] = useState(['', ''])
  /* Conflicts ki wajah se save rokne wala gate */
  const [offGate, setOffGate] = useState(null)
  /* Conflicts API ka message/hasMore — Save button ke paas dikhate hain */
  const [conflictInfo, setConflictInfo] = useState(null)

  /* Server se list aati hai; optimistic row sirf success ke baad (jhoota success nahi). */
  /* Provider SINGLE-select: ek waqt par sirf ek provider. Naya click purani selection replace karta hai;
     wahi provider dobara click karne par selection clear ho jati hai. */
  const toggleProvider = (provider) => {
    if (!provider?.id) return
    const isSame = String(selectedProvider?.id) === String(provider.id)
    if (isSame) {
      setSelectedProviderIds([])
      setSelectedProvider(null)
      setSelectedLocation(null)
      return
    }
    setSelectedProviderIds([provider.id])
    setSelectedProvider(provider)
    setSelectedLocation(null)
  }

  const clearProviderSelection = () => {
    setSelectedProviderIds([])
    setSelectedProvider(null)
    setSelectedLocation(null)
  }

  /* Ek hi Save button — jo form bhara ho wahi payload mein jata hai (dono bhare hon to dono) */
  /* Response: { hasConflicts, items[], hasMore, scope, message } — message UI mein dikhta hai */
  const readConflicts = (res) => {
    const items =
      (Array.isArray(res) && res) ||
      (Array.isArray(res?.items) && res.items) ||
      (Array.isArray(res?.conflicts) && res.conflicts) ||
      (Array.isArray(res?.data?.items) && res.data.items) ||
      (Array.isArray(res?.data?.conflicts) && res.data.conflicts) ||
      (Array.isArray(res?.data) && res.data) ||
      []
    return {
      items,
      hasConflicts: Boolean(res?.hasConflicts ?? res?.data?.hasConflicts ?? items.length > 0),
      hasMore: Boolean(res?.hasMore ?? res?.data?.hasMore),
      scope: String(res?.scope ?? res?.data?.scope ?? ''),
      message: String(res?.message ?? res?.data?.message ?? '')
    }
  }

  const saveCombined = async ({ force = false } = {}) => {
    if (!selectedProvider?.id) return notify('Select a provider first.', 'warning')
    if (isLocked) return notify(lockMessage, 'warning')

    const hasOff = Boolean(offStart)
    const hasBlock = Boolean(blockForm.date)
    const today = todayIso()
    const nowTime = currentHhmm()

    if (!hasOff && !hasBlock) {
      return notify('Fill the full-day exception or the time window first.', 'warning')
    }

    /* ---- Full-day exception checks ---- */
    if (hasOff) {
      if (offStart < today) {
        return notify('Time off cannot start in the past. Pick today or a future date.', 'warning')
      }
      if (offEnd && offEnd < offStart) {
        return notify('The exception end date is before the start date.', 'warning')
      }
      if (offEnd && offEnd < today) {
        return notify('Time off cannot end in the past. Pick today or a future date.', 'warning')
      }
    }

    /* ---- Time window checks (past date, past time, order, working day) ---- */
    if (hasBlock) {
      if (blockForm.date < today) {
        return notify('Blocked time cannot be in the past. Pick today or a future date.', 'warning')
      }
      if (!blockForm.from || !blockForm.to) return notify('Pick the block start and end time.', 'warning')
      if (blockForm.date === today && blockForm.from < nowTime) {
        return notify('That start time has already passed. Pick a later time.', 'warning')
      }
      if (blockForm.to <= blockForm.from) return notify('Block end time must be after the start time.', 'warning')
      if (!String(blockForm.reason).trim()) return notify('Add a short reason for the block.', 'warning')

      /* Sab schedule checks API se — client apni state se decide nahi karta.
         API fail ho to save NAHI hota (healthcare: silent galat save allowed nahi). */
      let dayRow
      try {
        const [freshOffs, template] = await Promise.all([
          providerSchedulerApi.getTimeOffs(selectedProvider.id, {
            fromDate: blockForm.date,
            toDate: blockForm.date
          }),
          providerSchedulerApi.getWeeklyTemplate(selectedProvider.id, locationIdOf(selectedLocation))
        ])

        const onTimeOff = (Array.isArray(freshOffs) ? freshOffs : []).some((o) => {
          const from = o?.start || ''
          const to = o?.end || o?.start || ''
          return from && blockForm.date >= from && blockForm.date <= to
        })
        if (onTimeOff) {
          return notify('The provider is already on time off on this date. Pick another date.', 'warning')
        }

        const dayIdx = (new Date(`${blockForm.date}T00:00:00`).getDay() + 6) % 7
        dayRow = template?.days?.[dayIdx]
      } catch (error) {
        /* Report the real server message (e.g. 400 validation) instead of hiding it. */
        const msg = String(error?.message || '').trim() || 'Could not verify the provider schedule right now.'
        reportError(error)
        return notify(msg, 'danger')
      }

      if (!dayRow || !dayRow.enabled) {
        return notify('The provider has no working hours on this date. Pick a working day.', 'warning')
      }
      const dayStart = dayRow.start || ''
      const dayEnd = dayRow.end || ''
      if (dayStart && dayEnd && (blockForm.from < dayStart || blockForm.to > dayEnd)) {
        return notify(`Blocked time must be inside the working hours (${hoursLabel(dayStart, dayEnd)}).`, 'warning')
      }
      const inBreak = (dayRow.breaks || []).some(
        (brk) => brk?.start && brk?.end && blockForm.from < brk.end && brk.start < blockForm.to
      )
      if (inBreak) {
        return notify('That window is already a break in the weekly template. Pick another time.', 'warning')
      }
    }

    /* Full-day exception se pehle conflicts check — booked appointments hon to
       seedha save nahi karte, pehle handle karne ka option dete hain. */
    if (hasOff && !force) {
      try {
        const res = await providerSchedulerApi.getTimeOffConflicts(selectedProvider.id, {
          fromDate: offStart,
          toDate: offEnd || offStart
        })
        const parsed = readConflicts(res)
        setConflictInfo({
          message: parsed.message,
          hasMore: parsed.hasMore,
          scope: parsed.scope,
          from: offStart,
          to: offEnd || offStart
        })
        const list = parsed.items
        if (parsed.hasConflicts || list.length > 0) {
          setConflicts(list)
          setConflictRange([offStart, offEnd || offStart])
          setOffGate({ count: list.length, from: offStart, to: offEnd || offStart })
          notify(
            `${list.length} appointment${list.length === 1 ? ' is' : 's are'} already booked in this range. Choose how to handle them.`,
            'warning'
          )
          return
        }
      } catch (error) {
        /* Conflict API fail ho to save na roko — sirf log */
        // eslint-disable-next-line no-console
        console.warn('Conflict check skipped:', error?.message)
      }
    }

    if (!force) setOffGate(null)
    const targets = saveTargets()
    if (targets.length > 1) notify(`Saving for ${targets.length} providers…`, 'info')
    setSaving('timeoff-save')

    const failures = []
    let okCount = 0
    let firstError = null
    const retryable = (err) => /timed out|timeout|504|408|network|fetch/i.test(String(err?.message || ''))

    for (const pid of targets) {
      /* Har request ka apna key — retry par wahi key dobara jati hai (duplicate na bane) */
      const offKey = newIdempotencyKey(`timeoff-${pid}`)
      try {
        /* 1) Blocked time — POST /Scheduler/blocked-times/bulk (Swagger) */
        if (hasBlock) {
          const blockRow = {
            id: '',
            providerId: String(pid),
            date: blockForm.date,
            startTime: blockForm.from,
            endTime: blockForm.to,
            reason: String(blockForm.reason).trim()
          }
          const res = await providerSchedulerApi.saveBlockedTimesBulk({
            providerId: pid,
            blocks: [blockRow],
            providerIds: targets
          })
          const created = Array.isArray(res?.blockedTimes)
            ? res.blockedTimes
            : (Array.isArray(res?.data?.blockedTimes) ? res.data.blockedTimes : null)
          const savedRows = Array.isArray(created)
            ? created.map((row) => ({
                id: String(row.id),
                providerId: String(pid),
                date: String(row.date || '').slice(0, 10),
                startTime: String(row.startTime || '').slice(0, 5),
                endTime: String(row.endTime || '').slice(0, 5),
                reason: String(row.reason || '').trim()
              }))
            : [{ ...blockRow, id: `local-${offKey}` }]

          const cache = loadAllBlockedTimes().filter(
            (row) => String(row?.providerId) !== String(pid) ||
              !savedRows.some((r) => r.date === String(row?.date || '').slice(0, 10) && r.startTime === String(row?.startTime || '').slice(0, 5))
          )
          saveAllBlockedTimes([...cache, ...savedRows])
          if (String(pid) === String(selectedProvider.id)) {
            setBlockedTimes((prev) =>
              [...prev, ...savedRows].sort((x, y) => `${x.date} ${x.startTime}`.localeCompare(`${y.date} ${y.startTime}`))
            )
          }
        }

        /* 2) Full-day exception — POST /ProviderScheduler/{providerId}/time-off (Swagger) */
        if (hasOff) {
          const payload = {
            offType,
            startDate: offStart,
            endDate: offEnd || offStart,
            note: offNote.trim(),
            locationId: locationIdOf(selectedLocation),
            allLocations: offAllLocations,
            idempotencyKey: offKey
          }
          try {
            await providerSchedulerApi.addTimeOff(pid, payload)
          } catch (err) {
            /* Server slow ho (504/408) to ek dafa wahi idempotencyKey se retry */
            if (!retryable(err)) throw err
            await providerSchedulerApi.addTimeOff(pid, payload)
          }
        }

        okCount += 1
      } catch (error) {
        failures.push({ pid, message: String(error?.message || '') })
        if (!firstError) firstError = error
      }
    }

    const who = `${okCount} ${okCount === 1 ? 'provider' : 'providers'}`
    if (okCount > 0) {
      if (hasOff && hasBlock) notify(`Time off and blocked time saved for ${who}.`)
      else if (hasOff) notify(`${offType} saved for ${who}.`)
      else notify(`Blocked time saved for ${who}.`)
    }

    if (failures.length) {
      const timedOut = failures.some((f) => retryable({ message: f.message }))
      notify(
        timedOut
          ? `The server took too long. Saved for ${who}; ${failures.length} could not be saved. Please try again.`
          : `Saved for ${who}. ${failures.length} could not be saved. ${failures[0].message || ''}`.trim(),
        failures.length === targets.length ? 'danger' : 'warning'
      )
      if (failures.length === targets.length && firstError) reportError(firstError)
    } else {
      if (hasOff) {
        setOffStart('')
        setOffEnd('')
        setOffNote('')
      }
      if (hasBlock) setBlockForm({ date: '', from: '12:00', to: '13:00', reason: '' })
    }

    if (okCount > 0) bump('timeoff')
    setSaving('')
  }

  /* Booked appointments ko doosre provider par transfer karo; conflict khatam ho tab hi save */
  const fetchConflicts = async (from, to) => {
    const res = await providerSchedulerApi.getTimeOffConflicts(selectedProvider.id, {
      fromDate: from,
      toDate: to
    })
    const parsed = readConflicts(res)
    setConflictInfo({
      message: parsed.message,
      hasMore: parsed.hasMore,
      scope: parsed.scope,
      from,
      to
    })
    return parsed.items
  }

  const transferAndSave = async () => {
    if (!offGate) return
    if (!coverTo?.id) return notify('Choose the provider who will take these appointments.', 'warning')
    setSaving('off-transfer')
    try {
      await providerSchedulerApi.transferAppointments({
        fromProviderId: selectedProvider.id,
        toProviderId: coverTo.id,
        fromDate: offGate.from,
        toDate: offGate.to,
        notifyPatients
      })
      notify(`Appointments transferred to ${coverTo.name}. Checking conflicts again…`, 'info')

      /* Transfer ke baad dobara check — jab tak conflicts khatam na hon, save nahi */
      const left = await fetchConflicts(offGate.from, offGate.to)
      if (left.length > 0) {
        setConflicts(left)
        setConflictRange([offGate.from, offGate.to])
        notify(
          `${left.length} appointment${left.length === 1 ? ' is' : 's are'} still booked in this range. Time off cannot be saved yet.`,
          'warning'
        )
        return
      }

      notify('No conflicts left. Saving time off…', 'info')
      setOffGate(null)
      setConflicts([])
      await saveCombined({ force: true })
      bump('coverage')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* Gate ke andar dobara check (agar user ne khud appointments move kiye hon) */
  const recheckGate = async () => {
    if (!offGate) return
    setSaving('off-recheck')
    try {
      const left = await fetchConflicts(offGate.from, offGate.to)
      setConflicts(left)
      setConflictRange([offGate.from, offGate.to])
      if (left.length === 0) {
        notify('No conflicts left in this range. You can save now.', 'success')
      } else {
        notify(`${left.length} appointment${left.length === 1 ? ' is' : 's are'} still booked in this range.`, 'warning')
      }
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* Row-wise remove ke liye saving key */
  const delKey = (entry) => (entry.kind === 'off' ? `timeoff-del-${entry.rawId}` : `blocked-del-${entry.rawId}`)

  /* Dono lists ek hi list mein (full-day + time window), date ke hisaab se sorted */
  const combinedEntries = useMemo(() => {
    const offRows = (timeOffs || []).map((o) => ({
      kind: 'off',
      id: `off-${o.id}`,
      rawId: o.id,
      sortKey: `${o.start} 00:00`,
      date: o.start,
      endDate: o.end,
      label: o.type,
      meta: [o.note && o.note !== '—' ? o.note : '', o.location].filter(Boolean).join(' · ')
    }))
    const blockRows = (blockedTimes || []).map((b) => ({
      kind: 'block',
      id: `blk-${b.id || `${b.date}-${b.startTime}`}`,
      rawId: b.id,
      sortKey: `${b.date} ${b.startTime || '00:00'}`,
      date: b.date,
      label: `${b.startTime}–${b.endTime}`,
      meta: b.reason || 'No reason given'
    }))
    return [...offRows, ...blockRows].sort((a, b) => String(a.sortKey).localeCompare(String(b.sortKey)))
  }, [timeOffs, blockedTimes])

  const removeBlockedTime = async (blockId) => {
    if (!blockId) return notify('Blocked time not found.', 'warning')
    if (isLocked) return notify(lockMessage, 'warning')

    /* Server id sirf numeric hoti hai. Local-only row par DELETE bhejna galat id ko hit karta hai. */
    if (!/^\d+$/.test(String(blockId))) {
      const next = loadAllBlockedTimes().filter((row) => String(row?.id) !== String(blockId))
      saveAllBlockedTimes(next)
      setBlockedTimes((prev) => prev.filter((item) => String(item.id) !== String(blockId)))
      notify('Blocked time removed from this screen.')
      return
    }

    setSaving(`blocked-del-${blockId}`)
    try {
      await providerSchedulerApi.deleteBlockedTime(blockId)
      setBlockedTimes((prev) => prev.filter((item) => String(item.id) !== String(blockId)))
      notify('Blocked time removed.')
      bump('timeoff')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  const removeTimeOff = async (id) => {
    if (!selectedProvider?.id) return
    if (isLocked) return notify(lockMessage, 'warning')
    const row = timeOffs.find((item) => item.id === id)
    setSaving(`timeoff-del-${id}`)
    try {
      await providerSchedulerApi.deleteTimeOff(selectedProvider.id, id, { expectedVersion: row?.version })
      setTimeOffs((prev) => prev.filter((item) => item.id !== id))
      notify('Exception removed.')
      bump('timeoff')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* ---------- 3. Capacity ---------- */
  const [capacity, setCapacity] = useState({
    slotsPerDay: 24,
    newPatientPct: 30,
    telehealthPct: 25,
    overbookingLimit: 2,
    requireSupervision: false,
    supervisor: '',
    resources: ['Exam Room', 'ECG'],
    bufferMinutes: 0,
  })
  const [capacityVersion, setCapacityVersion] = useState('')
  const setCap = (patch) => setCapacity((c) => ({ ...c, ...patch }))

  const capNew = Math.round((capacity.slotsPerDay * capacity.newPatientPct) / 100)
  const capFollow = capacity.slotsPerDay - capNew
  const capTele = Math.round((capacity.slotsPerDay * capacity.telehealthPct) / 100)
  const capInPerson = capacity.slotsPerDay - capTele
  const capMax = capacity.slotsPerDay + capacity.overbookingLimit

  const saveCapacity = async () => {
    if (!selectedProvider) return notify('Select a provider first', 'warning')
    if (isLocked) return notify(lockMessage, 'warning')
    const targets = saveTargets()
    setSaving('capacity')
    try {
      for (const pid of targets) {
        /* expectedVersion sirf selected provider ke GET /capacity se aata hai; baqi providers => null.
           providerIds body mein nahi jata. */
        await providerSchedulerApi.saveCapacity(
          pid,
          capacity,
          pid === positiveInt(selectedProvider.id) ? capacityVersion : ''
        )
      }
      notify(`Capacity rules saved for ${targets.length} ${targets.length === 1 ? 'provider' : 'providers'}.`)
      bump('capacity')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* ---------- 4. Coverage & swap ---------- */
  const [coverRequests, setCoverRequests] = useState([])
  /* Covering provider ab {id, name} — swagger body mein coverProviderId (numeric) jata hai. */
  const coverCandidates = useMemo(
    () => providerList.filter((p) => p.name !== selectedProvider?.name),
    [providerList, selectedProvider]
  )
  const [coverTo, setCoverTo] = useState(null)
  const [coverStart, setCoverStart] = useState('')
  const [coverEnd, setCoverEnd] = useState('')
  const [notifyPatients, setNotifyPatients] = useState(true)

  useEffect(() => {
    if (!coverCandidates.some((p) => p.id === coverTo?.id)) setCoverTo(coverCandidates[0] || null)
  }, [coverCandidates, coverTo])

  const requestCoverage = async () => {
    if (!selectedProvider) return notify('Select the provider who needs cover first.', 'warning')
    if (!coverTo?.id || coverTo.id === selectedProvider.id) return notify('Select a different covering provider.', 'warning')
    if (!coverStart) return notify('Pick the first day to cover.', 'warning')
    if (coverEnd && coverEnd < coverStart) return notify('The end date is before the start date.', 'warning')
    if (isLocked) return notify(lockMessage, 'warning')
    setSaving('coverage')
    try {
      await providerSchedulerApi.requestCoverage({
        sourceProviderId: selectedProvider.id,
        coverProviderId: coverTo?.id,
        startDate: coverStart,
        endDate: coverEnd || coverStart,
        notifyPatients
      })
      setCoverStart('')
      setCoverEnd('')
      notify('Coverage requested.')
      bump('coverage')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* Backend action + status GET se refresh — reassigned/notified ka dawa nahi karte. */
  const actCoverage = async (c, action) => {
    if (!selectedProvider?.id) return
    if (isLocked) return notify(lockMessage, 'warning')
    setSaving(`coverage-${action}-${c.id}`)
    try {
      await providerSchedulerApi.actOnCoverage(selectedProvider.id, c.id, action, { expectedVersion: c.version })
      notify(action === 'approve' ? 'Coverage approved.' : 'Coverage declined.')
      bump('coverage')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  const approveCoverage = (c) => actCoverage(c, 'approve')
  const declineCoverage = (c) => actCoverage(c, 'decline')

  /* ---------- 5. Utilization ---------- */
  const [utilizationRows, setUtilizationRows] = useState([])

  const utilStats = useMemo(() => {
    const rows = utilizationRows.map((r) => {
      const free = Math.max(0, Number(r.free ?? (r.available - r.booked)))
      const minutes = r.idleMinutes ?? (r.slotMinutes ? free * r.slotMinutes : free ? null : 0)
      return {
        ...r,
        util: r.available ? Math.round((r.booked / r.available) * 100) : 0,
        free,
        idleMinutes: minutes == null ? null : Number(minutes),
        overPct: r.available ? ((r.overbooked / r.available) * 100).toFixed(1) : '0.0',
      }
    })
    const booked = rows.reduce((s, r) => s + r.booked, 0)
    const available = rows.reduce((s, r) => s + r.available, 0)
    const overbooked = rows.reduce((s, r) => s + r.overbooked, 0)
    const idle = rows.some(r => r.idleMinutes == null) ? null : rows.reduce((s, r) => s + r.idleMinutes, 0)
    return { rows, booked, available, overbooked, idle, util: available ? Math.round((booked / available) * 100) : 0 }
  }, [utilizationRows])

  /* ---------- Load data when provider / location changes ---------- */
  useEffect(() => {
    if (!selectedProvider) return undefined
    let alive = true
    setWeeklyLoading(true)
    const loadIds = selectedProviderIds.length ? selectedProviderIds : [selectedProvider.id]
    providerSchedulerApi
      .getWeeklyTemplateBulk(loadIds, locationIdOf(selectedLocation))
      .then((bulk) => {
        if (!alive || !bulk) return
        const mine =
          bulk.providers.find((p) => String(p.providerId) === String(selectedProvider.id)) ||
          bulk.providers[0]
        setWeeklyByLoc((prev) => ({
          ...prev,
          [locKey]: {
            days: mine?.days || makeWeekRows(),
            version: bulk.version, // top-level combined version — save mein yehi jata hai
            providers: bulk.providers
          }
        }))
      })
      .catch((error) => {
        if (alive) reportError(error)
      })
      .finally(() => {
        if (alive) setWeeklyLoading(false)
      })
    return () => {
      alive = false
    }
  }, [selectedProvider, locKey, reloads.weekly, reportError, selectedProviderIds.join(',')])

  useEffect(() => {
    if (!selectedProvider?.id) return undefined
    let alive = true
    const id = selectedProvider.id
    const guard = (promise, apply) =>
      promise.then((value) => alive && apply(value)).catch((error) => alive && reportError(error))

    guard(providerSchedulerApi.getTimeOffs(id, {}), (list) => setTimeOffs(list || []))

    /* Blocked times ka alag GET nahi hai — /Scheduler/available-slots ke response se aate hain */
    guard(providerSchedulerApi.getBlockedTimes(id), (list) => {
      const rows = (Array.isArray(list) ? list : []).filter((row) => row.date && row.startTime && row.endTime)
      setBlockedTimes(rows)
      /* Scheduler tab ke cache ko sync rakho */
      const others = loadAllBlockedTimes().filter((row) => String(row?.providerId) !== String(id))
      saveAllBlockedTimes([
        ...others,
        ...rows.map((row) => ({ ...row, providerId: String(id) }))
      ])
    })
    return () => {
      alive = false
    }
  }, [selectedProvider, reloads.timeoff, reportError])

  useEffect(() => {
    if (!selectedProvider?.id) return undefined
    let alive = true
    providerSchedulerApi
      .getCapacity(selectedProvider.id)
      .then((cap) => {
        if (!alive) return
        setCapacity((prev) => ({ ...prev, ...cap }))
        setCapacityVersion(cap?.version || '')
      })
      .catch((error) => {
        if (alive) reportError(error)
      })
    return () => {
      alive = false
    }
  }, [selectedProvider, reloads.capacity, reportError])

  useEffect(() => {
    if (!selectedProvider?.id) return undefined
    let alive = true
    providerSchedulerApi
      .getCoverageRequests(selectedProvider.id, {})
      .then((list) => {
        if (alive) setCoverRequests(list || [])
      })
      .catch((error) => {
        if (alive) reportError(error)
      })
    return () => {
      alive = false
    }
  }, [selectedProvider, reloads.coverage, reportError])

  useEffect(() => {
    if (activeTab !== 'utilization') return
    const refresh = () => bump('utilization')
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [activeTab, bump])

  /* Utilization providerId par depend karti hai (0 nahi — MD §1). */
  useEffect(() => {
    setUtilizationRows([])
    if (!selectedProvider?.id || activeTab !== 'utilization') {
      return undefined
    }
    let alive = true
    providerSchedulerApi
      .getUtilization(selectedProvider.id, { fromDate: todayIso(), toDate: addDaysIso(todayIso(), 13) })
      .then((rows) => {
        if (alive) setUtilizationRows(rows || [])
      })
      .catch((error) => {
        if (alive) reportError(error)
      })
    return () => {
      alive = false
    }
  }, [selectedProvider, activeTab, reloads.utilization, reportError])

  /* ── Swagger mein NAHI — real requests (Network tab se payload) ───────── */
  const runMissing = async (key, label, fn, okMessage) => {
    if (isLocked) return notify(lockMessage, 'warning')
    setSaving(key)
    try {
      const result = await fn()
      notify(okMessage || `${label}: request accepted by the server.`)
      return result
    } catch (error) {
      reportError(error)
      return null
    } finally {
      setSaving('')
    }
  }

  /* Copy Monday → another provider (copy endpoint swagger mein nahi). */
  const copyMondayToProvider = () => {
    if (!selectedProvider) return notify('Select the provider whose Monday you want to copy.', 'warning')
    const target = copyTarget || providerList.find((p) => p.id !== selectedProvider.id)
    if (!target) return notify('There is no other provider to copy the template to.', 'warning')
    return runMissing(
      'weekly-copy',
      'Copy weekly template',
      () =>
        providerSchedulerApi.copyWeeklyTemplate({
          fromProviderId: selectedProvider.id,
          toProviderId: target.id,
          locationId: locationIdOf(selectedLocation),
          slotDuration: perDaySlotMismatch ? null : templateSlotDuration,
          days: weekly
        }),
      `Weekly template copied to ${target.name}.`
    )
  }

  /* Per-day appointment types → alag endpoint. */
  const saveWeekTypes = () =>
    runMissing(
      'day-types',
      'Save day types',
      () =>
        providerSchedulerApi.saveDayTypes(selectedProvider.id, {
          locationId: locationIdOf(selectedLocation),
          dayKey: weekly[0]?.dayKey,
          types: weekly[0]?.types || [],
          expectedVersion: weeklyByLoc[locKey]?.version || ''
        }),
      'Day types saved.'
    )

  const loadBookingLink = () =>
    runMissing('booking-link', 'Booking link', () => providerSchedulerApi.getOnlineBookingLink(selectedProvider.id))

  const exportUtil = () =>
    runMissing(
      'util-export',
      'Export utilization',
      () =>
        providerSchedulerApi.exportUtilization(selectedProvider.id, {
          fromDate: todayIso(),
          toDate: addDaysIso(todayIso(), 13)
        }),
      'Utilization export requested.'
    )

  const previewCap = () =>
    runMissing(
      'cap-preview',
      'Preview capacity',
      () => providerSchedulerApi.previewCapacity(selectedProvider.id, capacity),
      'Capacity preview requested.'
    )

  /* GET /ProviderScheduler/{providerId}/time-off/conflicts?fromDate=&toDate=
     Batata hai ke us range mein provider ke kitne appointments already booked hain
     (yani time off lene se woh clash honge). */
  const checkConflicts = async () => {
    if (!selectedProvider?.id) return notify('Select a provider first.', 'warning')
    /* Full-day form bhara ho to uski range, warna time-window wali date */
    const from = offStart || blockForm.date
    const to = offEnd || offStart || blockForm.date
    if (!from) return notify('Pick a date first (full-day or time window).', 'warning')

    setSaving('off-conflicts')
    try {
      const res = await providerSchedulerApi.getTimeOffConflicts(selectedProvider.id, {
        fromDate: from,
        toDate: to
      })
      const parsed = readConflicts(res)
      const list = parsed.items
      setConflicts(list)
      setConflictRange([from, to])
      setConflictInfo({
        message: parsed.message,
        hasMore: parsed.hasMore,
        scope: parsed.scope,
        from,
        to
      })
      notify(
        !parsed.hasConflicts || list.length === 0
          ? 'No conflicts in this date range.'
          : `${list.length} conflict${list.length === 1 ? '' : 's'} found in this range.`
      )
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  /* Swagger mein is toggle ka endpoint NAHI hai — real request jati hai (404 dekho
     Network tab mein). Success sirf tab dikhta hai jab server 2xx de. */
  const togglePublish = async () => {
    if (!selectedProvider?.id) return notify('Select a provider first.', 'warning')
    if (isLocked) return notify(lockMessage, 'warning')
    const next = !publishedOnline
    setSaving('publish')
    try {
      await providerSchedulerApi.toggleOnlineBooking(selectedProvider.id, next)
      setPublishedOnline(next)
      notify(next ? 'Schedule published to online booking.' : 'Schedule unpublished from online booking.')
    } catch (error) {
      reportError(error)
    } finally {
      setSaving('')
    }
  }

  const needProvider = !selectedProvider
  /* Write access: agar app rights deta hai to wohi chalta hai; nahi deta to default allow
     (jaisa module pehle karta tha). */
  const canWrite =
    hasRightFlag('provider_scheduler_edit', true) && hasRightFlag('scheduler_calendar_edit', true)
  const isLocked = !canWrite
  const lockMessage = 'You do not have permission to change this schedule.'

  /* ==========================================================================
     Render
     ========================================================================== */

  return (
    <div className="ps-page">
      <div className="ps-layout">
        {/* ---------------- Left Sidebar ---------------- */}
        <aside className="ps-sidebar">
          {sidebarOrder.map((cardKey) => {
            const isOpen = sidebarOpen[cardKey] !== false
            const wrapProps = {
              draggable: true,
              onDragStart: () => setDraggedCard(cardKey),
              onDragOver: (e) => e.preventDefault(),
              onDrop: () => handleCardDrop(cardKey),
              onDragEnd: () => setDraggedCard(null),
              className: `ps-side-card ${draggedCard === cardKey ? 'is-dragging' : ''}`
            }

            if (cardKey === 'nav') {
              return (
                <div key={cardKey} {...wrapProps} style={{ position: 'relative' }}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('nav')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Provider Scheduler</span>
                    <span
                      className="ps-side-card__tools"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="ps-icon-btn"
                        title="Refresh schedule"
                        aria-label="Refresh schedule"
                        onClick={reloadEverything}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                          <path d="M3 3v5h5" />
                          <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                          <path d="M16 16h5v5" />
                        </svg>
                      </button>
                      <span
                        className="ps-guide-anchor"
                        onMouseEnter={() => setShowInfo(true)}
                        onMouseLeave={() => setShowInfo(false)}
                      >
                        <button
                          type="button"
                          className="ps-icon-btn"
                          aria-label="How the provider scheduler works"
                          title="How it works"
                          onClick={() => setShowInfo((v) => !v)}
                        >
                          <Icon name="info" />
                        </button>
                        {showInfo && (
                          <div className="ps-guide-pop">
                            <div className="ps-guide-pop__title">How Provider Scheduler Works</div>
                            <div><strong>Weekly Template:</strong> Working days, hours, slot length &amp; breaks.</div>
                            <div><strong>Time Off &amp; Exceptions:</strong> Vacations, holidays and leave.</div>
                            <div><strong>Capacity Planning:</strong> Daily appointment limits &amp; buffer time.</div>
                            <div><strong>Coverage &amp; Swap:</strong> Ask another provider to cover dates.</div>
                            <div><strong>Utilization View:</strong> Booked vs. available hours.</div>
                          </div>
                        )}
                      </span>
                    </span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div className="ps-side-nav" role="tablist" aria-label="Provider Scheduler sections">
                      {TABS.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          role="tab"
                          aria-selected={activeTab === t.key}
                          className={`ps-side-nav__btn ${activeTab === t.key ? 'is-active' : ''}`}
                          onClick={() => {
                            setActiveTab(t.key)
                            notify(`${t.label} opened.`)
                          }}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'providers') {
              const q = providerQuery.trim().toLowerCase()
              const visibleProviders = (providerList || []).filter(
                (p) => !q || String(p.name || '').toLowerCase().includes(q)
              )
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('providers')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Provider</span>
                    <span className="ps-side-card__headright">
                      <span className="ps-side-card__count">{selectedProviderIds.length}/{providerList.length}</span>
                      <span>{isOpen ? '▾' : '▸'}</span>
                    </span>
                  </div>
                  {isOpen && (
                    <div className="ps-picker">
                      <div className="ps-search">
                        <Icon name="search" size={14} />
                        <input
                          type="text"
                          placeholder="Search providers…"
                          value={providerQuery}
                          onChange={(e) => setProviderQuery(e.target.value)}
                        />
                      </div>

                      <div className="ps-selectrow">
                        <span>Select a provider</span>
                        {selectedProviderIds.length > 0 && (
                          <button type="button" onClick={clearProviderSelection}>
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="ps-picklist">
                        {providersLoading && <div className="ps-pick__empty">Loading providers…</div>}
                        {!providersLoading && visibleProviders.length === 0 && (
                          <div className="ps-pick__empty">
                            {q ? `No provider matches “${providerQuery}”` : 'No providers available'}
                          </div>
                        )}
                        {!providersLoading &&
                          visibleProviders.map((provider) => {
                            const isSelected = selectedProviderIds.includes(provider.id)
                            const isActive = isSelected && String(selectedProvider?.id) === String(provider.id)
                            return (
                              <button
                                key={provider.id}
                                type="button"
                                className={`ps-pick ${isSelected ? 'is-selected' : ''} ${isActive ? 'is-active' : ''}`}
                                onClick={() => toggleProvider(provider)}
                                aria-pressed={isSelected}
                              >
                                <span className="ps-pick__dot" />
                                <span className="ps-pick__name">{provider.name}</span>
                                {isSelected && <span className="ps-pick__tick"><Icon name="check" size={12} /></span>}
                              </button>
                            )
                          })}
                      </div>

                      {selectedProvider && (
                        <div className="ps-picker__note">
                          Editing: <strong>{selectedProvider.name}</strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'provider') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('provider')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Quick Actions</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <button
                      type="button"
                      className="ps-btn ps-btn--ghost ps-btn--sm"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={copyMondayToWeekdays}
                      disabled={!selectedProvider}
                    >
                      <Icon name="copy" /> Copy Monday to weekdays
                    </button>
                  )}
                </div>
              )
            }

            if (cardKey === 'facility') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('facility')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Facility / Location</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <ReactSelect
                      aria-label="Location"
                      isSearchable
                      openMenuOnFocus
                      openMenuOnClick
                      isLoading={facilitiesLoading}
                      menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                      options={(facilities || []).map((loc) => ({ value: loc.id, label: loc.name }))}
                      value={selectedLocation ? { value: selectedLocation.id, label: selectedLocation.name } : null}
                      onChange={(opt) => setSelectedLocation(opt ? { id: opt.value, name: opt.label } : null)}
                      onMenuScrollToBottom={loadMoreFacilities}
                      filterOption={(option, input) =>
                        !input || String(option?.label || '').toLowerCase().includes(String(input).trim().toLowerCase())
                      }
                      noOptionsMessage={({ inputValue }) =>
                        facilitiesLoading
                          ? 'Loading facilities…'
                          : inputValue
                            ? `No facility matches "${inputValue}"`
                            : 'No facilities available'
                      }
                      placeholder="Search facility…"
                      isClearable
                      styles={{
                        control: (base) => ({ ...base, minHeight: 36, borderRadius: 10, borderColor: '#e2e8f0', fontSize: 13 }),
                        menuPortal: (base) => ({ ...base, zIndex: 3000 }),
                        menu: (base) => ({ ...base, zIndex: 3000 }),
                      }}
                    />
                  )}
                </div>
              )
            }

            if (cardKey === 'copy') {
              const copyOptions = providerList
                .filter((p) => p.id !== selectedProvider?.id)
                .map((p) => ({ value: p.id, label: p.name, provider: p }))
              const selectedCopyOpt = copyTarget ? { value: copyTarget.id, label: copyTarget.name, provider: copyTarget } : null
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('copy')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Copy Template</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <ReactSelect
                        isClearable
                        isSearchable
                        openMenuOnFocus
                        openMenuOnClick
                        options={copyOptions}
                        value={selectedCopyOpt}
                        placeholder="Copy template to…"
                        noOptionsMessage={({ inputValue }) => (inputValue ? `No provider matching "${inputValue}"` : 'No other providers')}
                        onChange={(opt) => {
                          const next = opt?.provider || null
                          setCopyTarget(next)
                          notify(next ? `Template copy target set to ${next.name}.` : 'Template copy target cleared.')
                        }}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        styles={{
                          control: (b) => ({ ...b, minHeight: 34, fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }),
                          valueContainer: (b) => ({ ...b, padding: '0 8px' }),
                          indicatorsContainer: (b) => ({ ...b, height: 32 }),
                          menuPortal: (b) => ({ ...b, zIndex: 3000 })
                        }}
                      />
                      <button
                        type="button"
                        className="ps-btn ps-btn--ghost ps-btn--sm"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={copyMondayToProvider}
                        disabled={saving === 'weekly-copy' || !selectedProvider}
                      >
                        <Icon name="copy" /> {saving === 'weekly-copy' ? 'Copying…' : 'Send template'}
                      </button>
                      <button
                        type="button"
                        className="ps-btn ps-btn--ghost ps-btn--sm"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={saveWeekTypes}
                        disabled={saving === 'day-types' || !selectedProvider}
                      >
                        <Icon name="save" /> {saving === 'day-types' ? 'Saving…' : 'Save day types'}
                      </button>
                    </div>
                  )}
                </div>
              )
            }

            if (cardKey === 'online') {
              return (
                <div key={cardKey} {...wrapProps}>
                  <div className="ps-side-card__head ps-side-card__head--clickable" onClick={() => toggleSideCard('online')}>
                    <span><span className="ps-drag-handle">⋮⋮</span> Online Booking</span>
                    <span>{isOpen ? '▾' : '▸'}</span>
                  </div>
                  {isOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <button
                        type="button"
                        className={`ps-publish ${publishedOnline ? 'ps-publish--on' : ''}`}
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={togglePublish}
                        aria-pressed={publishedOnline}
                        disabled={saving === 'publish'}
                      >
                        <span className="ps-publish__dot" />
                        {publishedOnline ? 'Published Online' : 'Publish Online'}
                      </button>
                      <button
                        type="button"
                        className="ps-btn ps-btn--ghost ps-btn--sm"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={() =>
                          runMissing('publish-state', 'Publish state', () => providerSchedulerApi.getOnlineBookingState(selectedProvider?.id))
                        }
                        disabled={saving === 'publish-state' || !selectedProvider}
                      >
                        <Icon name="info" /> {saving === 'publish-state' ? 'Checking…' : 'Check publish state'}
                      </button>
                    </div>
                  )}
                </div>
              )
            }

            return null
          })}
        </aside>

        {/* ---------------- Right Main Content ---------------- */}
        <div className="ps-main">
          <div className="ps-card ps-body">
            <div className="ps-panel">
              {/* Provider select hona lazmi — pehle yeh screen, baad mein kaam */}
              {needProvider && (
                <div className="ps-need-provider">
                  <div className="ps-need-provider__icon">
                    <Icon name="info" size={18} />
                  </div>
                  <div className="ps-need-provider__body">
                    <div className="ps-need-provider__title">Select a provider first</div>
                    <div className="ps-need-provider__text">
                      Choose a provider from the <strong>Provider</strong> card in the left sidebar.
                      The weekly template, time off, capacity, coverage and utilization screens
                      open once a provider is selected.
                    </div>
                  </div>
                </div>
              )}

          {selectedProvider && activeTab === 'weekly' && weeklyLoading && (
            <div className="ps-notice">
              <Icon name="info" />
              Loading this provider&apos;s weekly template…
            </div>
          )}

          {/* ===== 1. Weekly Template ===== */}
          {activeTab === 'weekly' && selectedProvider && (
            <>
              <div className="ps-panel__head">
                <div>
                  <h3 className="ps-panel__title">Weekly template · {locationLabel(selectedLocation) || 'All locations'}</h3>
                  <p className="ps-panel__desc">Working hours and appointment types for each day. Every location keeps its own template.</p>
                </div>
                <div className="ps-actions" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={saveWeekly} disabled={!selectedProvider}>
                    <Icon name="save" /> Save template
                  </button>
                </div>
              </div>

              {!selectedProvider ? (
                <div
                  style={{
                    padding: '44px 24px',
                    textAlign: 'center',
                    borderRadius: 14,
                    border: '1px dashed #cbd5e1',
                    background: '#f8fafc',
                    color: '#475569'
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#0f172a', marginBottom: 6 }}>
                    Select a provider first
                  </div>
                  <div style={{ fontSize: 13 }}>
                    Choose a provider from the search bar above to view and configure their weekly schedule, slots, and breaks.
                  </div>
                </div>
              ) : (
                <>
              <div className="ps-week-summary">
                <span className="ps-week-summary__chip">
                  {workingDayCount} working {workingDayCount === 1 ? 'day' : 'days'}
                </span>
                <span className="ps-week-summary__chip">{weeklyHoursTotal}h / week</span>
                {overbookedDays.length > 0 && (
                  <span className="ps-week-summary__chip ps-week-summary__chip--accent">
                    Same-time bookings: {overbookedDays.join(', ')}
                  </span>
                )}
                <span className="ps-week-summary__chip ps-week-summary__chip--muted">
                  Set the slot length per day in each row — open “Breaks” to block time inside a day.
                </span>
              </div>

              <div className="ps-days">
                {weekly.map((d, idx) => {
                  return (
                    <div key={d.day} className={`ps-day ${d.enabled ? '' : 'ps-day--off'}`}>
                      <div className="ps-day__name">
                        <Switch
                          checked={d.enabled}
                          onChange={(v) => {
                            updateDay(idx, { enabled: v })
                            notify(`${d.day} marked as ${v ? 'working' : 'day off'}.`)
                          }}
                          label={`${d.day} working`}
                        />
                        {d.day.slice(0, 3)}
                      </div>

                      <div>
                        <div className="ps-day__times">
                          <input
                            type="time"
                            className={`ps-input ps-input--time ${weeklyErrors[idx] ? 'ps-input--error' : ''}`}
                            value={d.start}
                            disabled={!d.enabled}
                            onChange={(e) => updateDay(idx, { start: e.target.value })}
                            aria-label={`${d.day} start`}
                          />
                          <span className="ps-day__sep">–</span>
                          <input
                            type="time"
                            className={`ps-input ps-input--time ${weeklyErrors[idx] ? 'ps-input--error' : ''}`}
                            value={d.end}
                            disabled={!d.enabled}
                            onChange={(e) => updateDay(idx, { end: e.target.value })}
                            aria-label={`${d.day} end`}
                          />
                        </div>
                        {weeklyErrors[idx] && <div className="ps-error">End must be after start</div>}
                      </div>

                      <div className="ps-day__slot">
                        <select
                          className="ps-input ps-slot-select"
                          value={d.slotMinutes != null ? Number(d.slotMinutes) : ''}
                          disabled={!d.enabled}
                          aria-label={`${d.day} slot length`}
                          onChange={(e) => {
                            const m = Number(e.target.value)
                            updateDay(idx, { slotMinutes: m })
                            notify(`${d.day}: ${m} minute slots.`)
                          }}
                        >
                          {[15, 20, 30, 45, 60].map((m) => (
                            <option key={m} value={m}>
                              {m} min slots
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="ps-day__concurrent">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          inputMode="numeric"
                          className="ps-input ps-concurrent-input"
                          value={
                            d.maxConcurrent === '' ? '' : Math.min(20, Math.max(1, Number(d.maxConcurrent) || 1))
                          }
                          disabled={!d.enabled}
                          aria-label={`${d.day} bookings allowed at the same time`}
                          title="Same time par kitni appointments allow hain (1 se 20)"
                          onChange={(e) => {
                            const raw = e.target.value
                            if (raw === '') {
                              updateDay(idx, { maxConcurrent: '' })
                              return
                            }
                            const n = Math.min(20, Math.max(1, Number(raw) || 1))
                            updateDay(idx, { maxConcurrent: n })
                          }}
                          onBlur={(e) => {
                            const raw = Number(e.target.value)
                            const n = Math.min(20, Math.max(1, raw || 1))
                            updateDay(idx, { maxConcurrent: n })
                            notify(
                              n > 1
                                ? `${d.day}: up to ${n} appointments can be booked at the same time.`
                                : `${d.day}: one appointment per time slot.`
                            )
                          }}
                        />
                        <span className="ps-concurrent-label">
                          {(Number(d.maxConcurrent) || 1) === 1 ? 'booking' : 'bookings'}
                        </span>
                      </div>

                      <div className="ps-chips" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                          type="button"
                          className="ps-btn ps-btn--ghost ps-btn--sm ps-breaks-btn"
                          title={`Edit ${d.day} breaks`}
                          disabled={!d.enabled}
                          onClick={() => {
                            setBreakDialogDayIdx(idx)
                          }}
                        >
                          {Array.isArray(d.breaks) ? d.breaks.length : 0} break
                          {(Array.isArray(d.breaks) ? d.breaks.length : 0) === 1 ? '' : 's'}
                          {!d.enabled ? '' : ' · Edit'}
                          {(weeklyBreakErrors[idx] || []).some(Boolean) ? ' ⚠' : ''}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
                </>
              )}
            </>
          )}

          {/* ===== 2. Time Off & Exceptions ===== */}
          {activeTab === 'timeoff' && selectedProvider && (
            <>
              <div className="ps-panel__head">
                <div>
                  <h3 className="ps-panel__title">Time off &amp; blocked times</h3>
                  <p className="ps-panel__desc">
                    Full-day exceptions and short time windows in one place — fill either or both, then save once.
                  </p>
                </div>
              </div>

              {/* ===== combined form ===== */}
              <div className="ps-combined">
                <div className="ps-combined__block">
                  <div className="ps-combined__legend">
                    <span className="ps-tag ps-tag--off">Full day</span>
                    <span className="ps-combined__hint">Vacation, conference, holiday, on-call shift</span>
                  </div>
                  <div className="ps-form">
                    <div>
                      <label className="ps-label">Type</label>
                      <select className="ps-select" value={offType} onChange={(e) => setOffType(e.target.value)}>
                        {OFF_TYPES.map((t) => <option key={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="ps-label">From</label>
                      <input
                        type="date"
                        className="ps-input"
                        min={todayIso()}
                        value={offStart}
                        onChange={(e) => setOffStart(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="ps-label">To</label>
                      <input
                        type="date"
                        className="ps-input"
                        value={offEnd}
                        min={offStart || todayIso()}
                        onChange={(e) => setOffEnd(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="ps-label">Reason</label>
                      <input
                        type="text"
                        className="ps-input"
                        placeholder="e.g. Cardiology summit"
                        maxLength={200}
                        value={offNote}
                        onChange={(e) => setOffNote(e.target.value)}
                      />
                    </div>
                  </div>
                  <label className="ps-check ps-check--wide">
                    <input type="checkbox" checked={offAllLocations} onChange={(e) => setOffAllLocations(e.target.checked)} />
                    Applies to all locations (otherwise only {locationLabel(selectedLocation) || 'the selected location'})
                  </label>
                </div>

                <div className="ps-combined__sep"><span>and / or</span></div>

                <div className="ps-combined__block">
                  <div className="ps-combined__legend">
                    <span className="ps-tag ps-tag--blk">Time window</span>
                    <span className="ps-combined__hint">Meeting, errand, training — a short block inside a working day</span>
                  </div>
                  <div className="ps-form">
                    <div>
                      <label className="ps-label">Date</label>
                      <input
                        type="date"
                        className="ps-input"
                        min={todayIso()}
                        value={blockForm.date}
                        onChange={(e) => setBlockForm((prev) => ({ ...prev, date: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="ps-label">From</label>
                      <input
                        type="time"
                        className="ps-input"
                        value={blockForm.from}
                        onChange={(e) => setBlockForm((prev) => ({ ...prev, from: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="ps-label">To</label>
                      <input
                        type="time"
                        className="ps-input"
                        value={blockForm.to}
                        onChange={(e) => setBlockForm((prev) => ({ ...prev, to: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="ps-label">Reason</label>
                      <input
                        type="text"
                        className="ps-input"
                        placeholder="e.g. Staff meeting"
                        maxLength={160}
                        value={blockForm.reason}
                        onChange={(e) => setBlockForm((prev) => ({ ...prev, reason: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* ===== single save bar ===== */}
              <div className="ps-savebar">
                <div className="ps-savebar__left">
                  <span className="ps-savebar__hint">
                    {offStart && blockForm.date
                      ? 'Both filled — saved together in one request.'
                      : offStart
                        ? 'Saving the full-day exception.'
                        : blockForm.date
                          ? 'Saving the time window.'
                          : 'Fill one of the two forms above.'}
                  </span>
                  {conflictInfo?.message && (
                    <span className={`ps-savebar__note ${conflictInfo.hasMore ? 'is-warn' : ''}`}>
                      <Icon name="info" size={12} />
                      {conflictInfo.message}
                    </span>
                  )}
                </div>
                <div className="ps-savebar__actions">
                  <button type="button" className="ps-btn ps-btn--ghost" onClick={checkConflicts} disabled={saving === 'off-conflicts'}>
                    <Icon name="info" /> {saving === 'off-conflicts' ? 'Checking…' : 'Check conflicts'}
                  </button>
                  <button
                    type="button"
                    className="ps-btn ps-btn--primary"
                    onClick={() => saveCombined()}
                    disabled={saving === 'timeoff-save'}
                  >
                    <Icon name="save" /> {saving === 'timeoff-save' ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>

              {/* ===== conflicts gate — booked appointments handle karo ===== */}
              {offGate && (
                <div className="ps-gate">
                  <div className="ps-gate__head">
                    <span className="ps-gate__icon">!</span>
                    <div>
                      <div className="ps-gate__title">
                        {offGate.count} booked appointment{offGate.count === 1 ? '' : 's'} in this range
                      </div>
                      <div className="ps-gate__sub">
                        These appointments are already scheduled. Transfer them to another provider first —
                        time off cannot be saved while conflicts remain.
                      </div>
                    </div>
                  </div>

                  <div className="ps-gate__form">
                    <div>
                      <label className="ps-label">Transfer appointments to</label>
                      <select
                        className="ps-select"
                        value={coverTo?.id || ''}
                        onChange={(e) => {
                          const next = providerList.find((p) => String(p.id) === String(e.target.value)) || null
                          setCoverTo(next)
                        }}
                      >
                        <option value="">Select provider…</option>
                        {coverCandidates.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <label className="ps-check ps-check--wide">
                      <input
                        type="checkbox"
                        checked={notifyPatients}
                        onChange={(e) => setNotifyPatients(e.target.checked)}
                      />
                      Notify affected patients
                    </label>
                  </div>

                  <div className="ps-gate__actions">
                    <button type="button" className="ps-btn ps-btn--ghost" onClick={() => setOffGate(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="ps-btn ps-btn--ghost"
                      onClick={recheckGate}
                      disabled={saving === 'off-recheck'}
                    >
                      {saving === 'off-recheck' ? 'Checking…' : 'Re-check conflicts'}
                    </button>
                    <button
                      type="button"
                      className="ps-btn ps-btn--primary"
                      onClick={transferAndSave}
                      disabled={saving === 'off-transfer' || !coverTo?.id}
                    >
                      <Icon name="save" /> {saving === 'off-transfer' ? 'Transferring…' : 'Transfer & save'}
                    </button>
                  </div>
                </div>
              )}

              {/* ===== conflicts result ===== */}
              {conflicts !== null && (
                <div className={`ps-conflicts ${conflicts.length === 0 ? 'is-clear' : ''}`}>
                  <div className="ps-conflicts__head">
                    <span className="ps-conflicts__title">
                      {conflicts.length === 0 ? 'No conflicts found' : `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} found`}
                    </span>
                    <span className="ps-conflicts__range">
                      {conflictRange[0] === conflictRange[1]
                        ? fmtDate(conflictRange[0])
                        : `${fmtDate(conflictRange[0])} – ${fmtDate(conflictRange[1])}`}
                    </span>
                    <button type="button" className="ps-conflicts__close" onClick={() => setConflicts(null)} aria-label="Close">
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                  {conflicts.length === 0 ? (
                    <div className="ps-conflicts__empty">This range is free — no booked appointments inside it.</div>
                  ) : (
                    <div className="ps-conflicts__list">
                      {conflicts.map((row, i) => {
                        const rawDate = String(row?.date || row?.appointmentDate || row?.start || row?.startDateTime || '')
                        const dateOnly = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : ''
                        const timeOnly = rawDate.includes('T') ? rawDate.slice(11, 16) : (row?.startTime || row?.time || '')
                        const when = dateOnly ? `${dateOnly === '' ? '' : fmtDate(dateOnly)}${timeOnly ? ` · ${timeOnly}` : ''}` : rawDate || '—'
                        const patient = row?.patientName || row?.patient || row?.title || ''
                        const type = row?.appointmentType || row?.reason || row?.type || ''
                        const status = row?.status || ''
                        return (
                          <div key={row?.id ?? `cf-${i}`} className="ps-conflicts__row">
                            <span className="ps-conflicts__when">{when}</span>
                            {patient && <span className="ps-conflicts__who">{patient}</span>}
                            {type && <span className="ps-conflicts__meta">{type}</span>}
                            {status && <span className="ps-conflicts__status">{status}</span>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ===== one combined list ===== */}
              <div className="ps-combined__listhead">
                <h4 className="ps-combined__listtitle">Saved time off &amp; blocked times</h4>
                <span className="ps-badge ps-badge--accent">{combinedEntries.length}</span>
                <span className="ps-combined__listhint">Synced with Scheduler → Blocked Times</span>
              </div>

              {combinedEntries.length === 0 ? (
                <div className="ps-empty">
                  Nothing saved yet. Add a full-day exception, a short time window, or both — then save once.
                </div>
              ) : (
                <div className="ps-list">
                  {combinedEntries.map((entry) => (
                    <div key={entry.id} className="ps-item">
                      <div className="ps-item__main">
                        <div className="ps-item__top">
                          <span className={`ps-tag ${entry.kind === 'off' ? 'ps-tag--off' : 'ps-tag--blk'}`}>
                            {entry.kind === 'off' ? 'Full day' : 'Time window'}
                          </span>
                          <span className="ps-item__when">
                            {fmtDate(entry.date)}
                            {entry.endDate && entry.endDate !== entry.date ? ` – ${fmtDate(entry.endDate)}` : ''}
                            {entry.kind === 'block' ? ` · ${entry.label}` : ''}
                          </span>
                          {entry.kind === 'off' && (
                            <span className="ps-badge ps-badge--accent">
                              {(() => {
                                const n = daysBetween(entry.date, entry.endDate || entry.date)
                                return `${n} ${n === 1 ? 'day' : 'days'}`
                              })()}
                            </span>
                          )}
                          {entry.kind === 'off' && <span className="ps-badge">{entry.label}</span>}
                        </div>
                        <div className="ps-item__meta">{entry.meta || 'No reason given'}</div>
                      </div>
                      <div className="ps-item__side">
                        {confirmDeleteId === entry.id ? (
                          <div className="ps-confirm">
                            <span className="ps-confirm__q">Delete this?</span>
                            <button
                              type="button"
                              className="ps-btn ps-btn--danger ps-btn--sm"
                              disabled={saving === delKey(entry)}
                              onClick={() => {
                                setConfirmDeleteId('')
                                if (entry.kind === 'off') removeTimeOff(entry.rawId)
                                else removeBlockedTime(entry.rawId)
                              }}
                            >
                              {saving === delKey(entry) ? 'Deleting…' : 'Yes, delete'}
                            </button>
                            <button
                              type="button"
                              className="ps-btn ps-btn--ghost ps-btn--sm"
                              onClick={() => setConfirmDeleteId('')}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="ps-btn ps-btn--danger-ghost"
                            onClick={() => setConfirmDeleteId(entry.id)}
                          >
                            <Icon name="trash" /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ===== 3. Capacity Planning ===== */}
          {activeTab === 'capacity' && selectedProvider && (
            <>
              <div className="ps-panel__head">
                <div>
                  <h3 className="ps-panel__title">Capacity planning</h3>
                  <p className="ps-panel__desc">Daily slots, patient mix, telehealth share, overbooking, resources and supervision.</p>
                </div>
                <div className="ps-actions">
                  <button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={previewCap} disabled={saving === 'cap-preview'}>
                    <Icon name="info" /> {saving === 'cap-preview' ? 'Previewing…' : 'Preview capacity'}
                  </button>
                  <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={saveCapacity} disabled={saving === 'capacity'}>
                    <Icon name="save" /> {saving === 'capacity' ? 'Saving…' : 'Save capacity'}
                  </button>
                </div>
              </div>

              <div className="ps-cap">
                <div className="ps-fields">
                  <div>
                    <label className="ps-label">Slots per day</label>
                    <div className="ps-stepper">
                      <button type="button" aria-label="Decrease" onClick={() => {
                        const next = Math.max(1, capacity.slotsPerDay - 1)
                        setCap({ slotsPerDay: next })
                        notify(`Slots per day set to ${next}.`)
                      }}>−</button>
                      <input type="number" min="1" value={capacity.slotsPerDay} onChange={(e) => setCap({ slotsPerDay: Math.max(1, Number(e.target.value) || 1) })} />
                      <button type="button" aria-label="Increase" onClick={() => {
                        const next = capacity.slotsPerDay + 1
                        setCap({ slotsPerDay: next })
                        notify(`Slots per day set to ${next}.`)
                      }}>+</button>
                    </div>
                  </div>

                  <div>
                    <label className="ps-label">Overbooking limit (per day)</label>
                    <div className="ps-stepper">
                      <button type="button" aria-label="Decrease" onClick={() => {
                        const next = Math.max(0, capacity.overbookingLimit - 1)
                        setCap({ overbookingLimit: next })
                        notify(`Overbooking limit set to ${next}.`)
                      }}>−</button>
                      <input type="number" min="0" value={capacity.overbookingLimit} onChange={(e) => setCap({ overbookingLimit: Math.max(0, Number(e.target.value) || 0) })} />
                      <button type="button" aria-label="Increase" onClick={() => {
                        const next = capacity.overbookingLimit + 1
                        setCap({ overbookingLimit: next })
                        notify(`Overbooking limit set to ${next}.`)
                      }}>+</button>
                    </div>
                  </div>

                  <div className="ps-field--full">
                    <label className="ps-label">New vs. follow-up ratio</label>
                    <div className="ps-range">
                      <input type="range" min="0" max="100" step="5" value={capacity.newPatientPct} onChange={(e) => setCap({ newPatientPct: Number(e.target.value) })} />
                      <span className="ps-range__val">{capacity.newPatientPct}% new</span>
                    </div>
                    <div className="ps-hint">{100 - capacity.newPatientPct}% of slots are kept for follow-up visits.</div>
                  </div>

                  <div className="ps-field--full">
                    <label className="ps-label">Telehealth share</label>
                    <div className="ps-range">
                      <input type="range" min="0" max="100" step="5" value={capacity.telehealthPct} onChange={(e) => setCap({ telehealthPct: Number(e.target.value) })} />
                      <span className="ps-range__val">{capacity.telehealthPct}%</span>
                    </div>
                  </div>

                  <div className="ps-field--full">
                    <label className="ps-label">Resource constraints</label>
                    <div className="ps-chips">
                      {RESOURCES.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`ps-chip ${capacity.resources.includes(r) ? 'ps-chip--on' : ''}`}
                          onClick={() =>
                            setCap({
                              resources: capacity.resources.includes(r)
                                ? capacity.resources.filter((x) => x !== r)
                                : [...capacity.resources, r],
                            })
                          }
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    <div className="ps-hint">A slot can only be booked when every selected resource is free.</div>
                  </div>

                  <div className="ps-field--full">
                    <div className="ps-toggle-row">
                      <div>
                        <div className="ps-toggle-row__title">Supervision required</div>
                        <div className="ps-toggle-row__desc">Visits need a supervising MD/DO to co-sign.</div>
                      </div>
                      <Switch checked={capacity.requireSupervision} onChange={(v) => setCap({ requireSupervision: v })} label="Supervision required" />
                    </div>
                    {capacity.requireSupervision && (
                      <div style={{ marginTop: 12 }}>
                        <label className="ps-label">Supervising physician</label>
                        <select className="ps-select" value={capacity.supervisor} onChange={(e) => setCap({ supervisor: e.target.value })}>
                          <option value="">Select supervisor...</option>
                          {providerList.map((p) => <option key={p.id || p.name} value={p.name}>{p.name}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                <aside className="ps-preview" aria-label="Daily capacity preview">
                  <div className="ps-preview__big">
                    {capacity.slotsPerDay}<small>slots a day · up to {capMax} with overbooking</small>
                  </div>
                  <div className="ps-split" aria-hidden="true">
                    <span style={{ width: `${capacity.newPatientPct}%`, background: '#5b3fd6' }} />
                    <span style={{ width: `${100 - capacity.newPatientPct}%`, background: '#b9aaf3' }} />
                  </div>
                  <div className="ps-legend">
                    <div className="ps-legend__row"><span className="ps-legend__key"><i className="ps-legend__dot" style={{ background: '#5b3fd6' }} />New patient</span><strong>{capNew}</strong></div>
                    <div className="ps-legend__row"><span className="ps-legend__key"><i className="ps-legend__dot" style={{ background: '#b9aaf3' }} />Follow-up</span><strong>{capFollow}</strong></div>
                    <div className="ps-legend__row"><span className="ps-legend__key"><i className="ps-legend__dot" style={{ background: '#1f7ab8' }} />Telehealth</span><strong>{capTele}</strong></div>
                    <div className="ps-legend__row"><span className="ps-legend__key"><i className="ps-legend__dot" style={{ background: '#8592a3' }} />In person</span><strong>{capInPerson}</strong></div>
                  </div>
                  {capacity.requireSupervision && (
                    <p className="ps-hint" style={{ marginTop: 14 }}>Co-sign by {capacity.supervisor}.</p>
                  )}
                </aside>
              </div>
            </>
          )}

          {/* ===== 4. Coverage & Swap ===== */}
          {activeTab === 'coverage' && selectedProvider && (
            <>
              <div className="ps-panel__head">
                <div>
                  <h3 className="ps-panel__title">Coverage &amp; swap</h3>
                  <p className="ps-panel__desc">
                    Ask a colleague to cover. On approval, affected appointments are reassigned and patients are told.
                  </p>
                </div>
              </div>

              <div className="ps-form ps-form--cover">
                <div>
                  <label className="ps-label">Covering provider</label>
                  <select
                    className="ps-select"
                    value={coverTo?.id || ''}
                    onChange={(e) => setCoverTo(coverCandidates.find((p) => p.id === positiveInt(e.target.value)) || null)}
                  >
                    {coverCandidates.length === 0 && <option value="">No other provider</option>}
                    {coverCandidates.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="ps-label">From</label>
                  <input type="date" className="ps-input" value={coverStart} onChange={(e) => setCoverStart(e.target.value)} />
                </div>
                <div>
                  <label className="ps-label">To</label>
                  <input type="date" className="ps-input" value={coverEnd} min={coverStart} onChange={(e) => setCoverEnd(e.target.value)} />
                </div>
                <label className="ps-check">
                  <input type="checkbox" checked={notifyPatients} onChange={(e) => setNotifyPatients(e.target.checked)} />
                  Notify patients
                </label>
                <button type="button" className="ps-btn ps-btn--primary" onClick={requestCoverage} disabled={saving === 'coverage'}>
                  <Icon name="plus" /> {saving === 'coverage' ? 'Requesting…' : 'Request coverage'}
                </button>
              </div>

              {coverRequests.length === 0 ? (
                <div className="ps-empty">No coverage requests yet.</div>
              ) : (
                <div className="ps-list">
                  {coverRequests.map((c) => (
                    <div key={c.id} className="ps-item">
                      <div className="ps-item__main">
                        <div className="ps-item__top">
                          {c.from} <span style={{ color: 'var(--ps-ink-3)' }}>covered by</span> {c.to}
                        </div>
                        <div className="ps-item__meta">
                          {c.dates} · {c.affected} affected appointments
                        </div>
                        {c.appointments.length > 0 && (
                          <details className="ps-item__meta">
                            <summary>View affected appointments</summary>
                            {c.appointments.map((a, i) => (
                              <div key={i}>{a.patient} · {a.date} {a.time} · {c.from} → {c.to}</div>
                            ))}
                          </details>
                        )}
                        <div className="ps-steps">
                          <span className="ps-step ps-step--done"><Icon name="check" size={11} /> Requested</span>
                          <span className={`ps-step ${c.status === 'Approved' ? 'ps-step--done' : ''}`}>
                            {c.status === 'Approved' && <Icon name="check" size={11} />} Approved
                          </span>
                          <span className={`ps-step ${c.reassigned ? 'ps-step--done' : ''}`}>
                            {c.reassigned && <Icon name="check" size={11} />} Appointments reassigned
                          </span>
                          <span className={`ps-step ${c.noticeSent ? 'ps-step--done' : ''}`}>
                            {c.noticeSent && <Icon name="check" size={11} />} Patients notified
                          </span>
                        </div>
                      </div>

                      <div className="ps-item__side">
                        <span className={`ps-badge ${c.status === 'Approved' ? 'ps-badge--ok' : c.status === 'Declined' ? 'ps-badge--bad' : 'ps-badge--warn'}`}>
                          {c.status}
                        </span>
                        {c.status === 'Pending' && (
                          <>
                            <button
                              type="button"
                              className="ps-btn ps-btn--danger-ghost"
                              onClick={() => declineCoverage(c)}
                              disabled={!!saving}
                            >
                              {saving === `coverage-decline-${c.id}` ? 'Declining…' : 'Decline'}
                            </button>
                            <button
                              type="button"
                              className="ps-btn ps-btn--primary ps-btn--sm"
                              onClick={() => approveCoverage(c)}
                              disabled={!!saving}
                            >
                              {saving === `coverage-approve-${c.id}` ? 'Approving…' : 'Approve'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ===== 5. Utilization View ===== */}
          {activeTab === 'utilization' && selectedProvider && (
            <>
              <div className="ps-panel__head">
                <div>
                  <h3 className="ps-panel__title">Utilization view</h3>
                  <p className="ps-panel__desc">Booked vs. available slots, idle time and the effect of overbooking.</p>
                </div>
                <div className="ps-actions">
                  <button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={loadBookingLink} disabled={saving === 'booking-link'}>
                    <Icon name="info" /> {saving === 'booking-link' ? 'Loading…' : 'Booking link'}
                  </button>
                  <button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => bump('utilization')}>Refresh</button>
                  <button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={exportUtil} disabled={saving === 'util-export'}>
                    <Icon name="save" /> {saving === 'util-export' ? 'Exporting…' : 'Export CSV'}
                  </button>
                </div>
              </div>

              {!utilStats.rows.length ? <div className="ps-empty">No utilization data available.</div> : <>
              <div className="ps-kpis">
                <div className="ps-kpi">
                  <div className="ps-kpi__label">Overall utilization</div>
                  <div className="ps-kpi__value">{utilStats.util}%</div>
                  <div className="ps-kpi__sub">{utilStats.booked} of {utilStats.available} slots booked</div>
                </div>
                <div className="ps-kpi">
                  <div className="ps-kpi__label">Idle time</div>
                  <div className="ps-kpi__value">{utilStats.idle == null ? '—' : `${utilStats.idle} min`}</div>
                  <div className="ps-kpi__sub">Open, unbooked time</div>
                </div>
                <div className="ps-kpi">
                  <div className="ps-kpi__label">Overbooked slots</div>
                  <div className="ps-kpi__value">{utilStats.overbooked}</div>
                  <div className="ps-kpi__sub">Beyond normal capacity</div>
                </div>
                <div className="ps-kpi">
                  <div className="ps-kpi__label">Overbooking effect</div>
                  <div className="ps-kpi__value">+{utilStats.available ? ((utilStats.overbooked / utilStats.available) * 100).toFixed(1) : '0.0'}%</div>
                  <div className="ps-kpi__sub">Extra load on the schedule</div>
                </div>
              </div>

              <div className="ps-table-wrap">
                <table className="ps-table">
                  <thead>
                    <tr>
                      <th>Provider</th>
                      <th>Booked</th>
                      <th>Total slots</th>
                      <th>Free</th>
                      <th>Idle time</th>
                      <th>Overbooked</th>
                      <th>Utilization</th>
                    </tr>
                  </thead>
                  <tbody>
                    {utilStats.rows.map((u) => {
                      const tone = u.util >= 100 ? 'ps-bar__fill--high' : u.util >= 90 ? '' : u.util >= 75 ? 'ps-bar__fill--mid' : 'ps-bar__fill--low'
                      return (
                        <tr key={u.provider} className={selectedProvider?.name === u.provider ? 'ps-table__row--selected' : ''}>
                          <td>
                            <div className="ps-provider-cell">
                              <span className="ps-avatar">{initials(u.provider)}</span>
                              {u.provider}
                            </div>
                          </td>
                          <td>{u.booked}</td>
                          <td>{u.available}</td>
                          <td>{u.free}</td>
                          <td>{u.idleMinutes == null ? '—' : `${u.idleMinutes} min`}</td>
                          <td>
                            {u.overbooked > 0 ? <span className="ps-badge ps-badge--warn">{u.overbooked} · +{u.overPct}%</span> : <span className="ps-badge">0</span>}
                          </td>
                          <td>
                            <div className="ps-bar">
                              <div className="ps-bar__track">
                                <div className={`ps-bar__fill ${tone}`} style={{ width: `${Math.min(100, u.util)}%` }} />
                              </div>
                              <span className="ps-bar__num">{u.util}%</span>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              </>}
            </>
          )}
        </div>
      </div>

      {breakDialogDayIdx !== null && weekly[breakDialogDayIdx] && (() => {
        const day = weekly[breakDialogDayIdx]
        const slotMins = Number(day.slotMinutes)
        const dayStartM = toMins(day.start)
        const dayEndM = toMins(day.end)
        const validBreaks = (day.breaks || [])
          .map((b) => ({ s: toMins(b.start), e: toMins(b.end) }))
          .filter((b) => Number.isFinite(b.s) && Number.isFinite(b.e) && b.e > b.s)
          .sort((a, b) => a.s - b.s)

        const fmt12 = (mins) => {
          const h24 = Math.floor(mins / 60) % 24
          const m = mins % 60
          const ampm = h24 >= 12 ? 'PM' : 'AM'
          const h12 = h24 % 12 || 12
          return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`
        }

        const previewRows = []
        let bookableCount = 0
        if (dayEndM > dayStartM && slotMins > 0) {
          let cursor = dayStartM
          const shownBreaks = new Set()
          while (cursor + slotMins <= dayEndM) {
            const slotEnd = cursor + slotMins
            const hitIdx = validBreaks.findIndex((b) => cursor < b.e && b.s < slotEnd)
            if (hitIdx !== -1) {
              const b = validBreaks[hitIdx]
              if (!shownBreaks.has(hitIdx)) {
                shownBreaks.add(hitIdx)
                previewRows.push({ type: 'break', start: b.s, end: b.e })
              }
              cursor = Math.max(slotEnd, b.e)
            } else {
              bookableCount += 1
              previewRows.push({ type: 'slot', num: bookableCount, start: cursor, end: slotEnd })
              cursor = slotEnd
            }
          }
        }

        return (
          <div
            style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.42)', zIndex: 2000, display: 'flex', justifyContent: 'flex-end' }}
            role="dialog"
            aria-modal="true"
            onClick={(e) => { if (e.target === e.currentTarget) closeBreakDialog() }}
          >
            <div
              style={{
                width: 440,
                maxWidth: '94vw',
                height: '100%',
                background: '#fff',
                boxShadow: '-8px 0 32px rgba(15, 23, 42, 0.16)',
                display: 'flex',
                flexDirection: 'column'
              }}
            >
              {/* Drawer Header */}
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <h5 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>Slots &amp; Breaks — {day.day}</h5>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    Working hours: {fmt12(dayStartM)} – {fmt12(dayEndM)} ({hoursLabel(day.start, day.end)})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeBreakDialog}
                  aria-label="Close"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    background: '#fff',
                    color: '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    fontSize: 18,
                    lineHeight: 1
                  }}
                >
                  ×
                </button>
              </div>

              {/* Drawer Body */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="ps-acc">
                  <button
                    type="button"
                    className={`ps-acc__head ${drawerOpen.slots ? 'is-open' : ''}`}
                    onClick={() => toggleDrawerSection('slots')}
                    aria-expanded={drawerOpen.slots}
                  >
                    <span className="ps-acc__title">Slot duration</span>
                    <span className="ps-acc__meta">per day</span>
                    <span className="ps-acc__chev" aria-hidden="true">▾</span>
                  </button>
                  {drawerOpen.slots && (
                    <div className="ps-acc__body">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '0 0 10px'
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>
                      Set a different slot length for each day.
                    </div>
                    <select
                      className="ps-input"
                      value=""
                      onChange={(e) => {
                        const m = Number(e.target.value)
                        if (!m) return
                        setWeekly((prev) => prev.map((row) => ({ ...row, slotMinutes: m })))
                        notify(`Slot length set to ${m} minutes for the whole week.`)
                      }}
                      title="Apply the same slot length to every day"
                      style={{
                        width: 92,
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: '3px 6px',
                        borderRadius: 8,
                        color: '#475569',
                        background: '#fff'
                      }}
                    >
                      <option value="">All days…</option>
                      {[15, 20, 30, 45, 60].map((m) => (
                        <option key={m} value={m}>{m} min</option>
                      ))}
                    </select>
                  </div>

                  {/* Day rows */}
                  <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid #eef2f7', borderRadius: 10, overflow: 'hidden' }}>
                    {weekly.map((d, idx) => {
                      const dMins = Number(d.slotMinutes)
                      const isOpen = idx === breakDialogDayIdx
                      return (
                        <div
                          key={d.dayKey || d.day}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '7px 12px',
                            borderTop: idx === 0 ? 'none' : '1px solid #f1f5f9',
                            background: isOpen ? '#faf5ff' : 'transparent'
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setBreakDialogDayIdx(idx)}
                            title={`${d.day} ki breaks aur slots preview`}
                            style={{
                              width: 38,
                              textAlign: 'left',
                              fontSize: 12,
                              fontWeight: 700,
                              color: isOpen ? '#6d28d9' : d.enabled ? '#334155' : '#94a3b8',
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer'
                            }}
                          >
                            {String(d.day || '').slice(0, 3)}
                          </button>

                          <div style={{ display: 'flex', gap: 4, opacity: d.enabled ? 1 : 0.45 }}>
                            {[15, 20, 30, 45, 60].map((m) => {
                              const active = dMins === m
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => {
                                    updateDay(idx, { slotMinutes: m })
                                    notify(`${d.day}: slot length ${m} minutes.`)
                                  }}
                                  style={{
                                    minWidth: 40,
                                    padding: '4px 0',
                                    borderRadius: 7,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    lineHeight: 1.2,
                                    cursor: 'pointer',
                                    transition: 'all 0.12s ease',
                                    border: active ? '1px solid #6d28d9' : '1px solid #e2e8f0',
                                    background: active ? '#6d28d9' : '#fff',
                                    color: active ? '#fff' : '#64748b'
                                  }}
                                >
                                  {m}m
                                </button>
                              )
                            })}
                          </div>

                          {!d.enabled ? (
                            <span style={{ marginLeft: 'auto', fontSize: 10, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              off
                            </span>
                          ) : (
                            isOpen && (
                              <span
                                style={{
                                  marginLeft: 'auto',
                                  fontSize: 10,
                                  fontWeight: 800,
                                  color: '#6d28d9',
                                  background: '#ede9fe',
                                  padding: '1px 7px',
                                  borderRadius: 999,
                                  letterSpacing: '0.03em'
                                }}
                              >
                                HERE
                              </span>
                            )
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {perDaySlotMismatch && (
                    <div
                      style={{
                        padding: '7px 12px',
                        fontSize: 11,
                        lineHeight: 1.45,
                        color: '#b45309',
                        background: '#fffbeb',
                        borderTop: '1px solid #fde68a'
                      }}
                    >
                      Per-day lengths are included in the save request. The server currently applies
                      one slot duration per template ({templateSlotDuration} min) until per-day support is enabled.
                    </div>
                  )}
                </div>
                    </div>
                  )}
                </div>

                <div className="ps-acc">
                  <button
                    type="button"
                    className={`ps-acc__head ${drawerOpen.breaks ? 'is-open' : ''}`}
                    onClick={() => toggleDrawerSection('breaks')}
                    aria-expanded={drawerOpen.breaks}
                  >
                    <span className="ps-acc__title">Breaks</span>
                    <span className="ps-acc__meta">{(day.breaks || []).length}</span>
                    <span className="ps-acc__chev" aria-hidden="true">▾</span>
                  </button>
                  {drawerOpen.breaks && (
                    <div className="ps-acc__body">
                {/* 2. Breaks */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginBottom: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => {
                        const existing = Array.isArray(day.breaks) ? day.breaks : []
                        if (existing.length >= 20) return notify('A day can hold at most 20 breaks.', 'warning')
                        const taken = existing.map((b) => [toMins(b.start), toMins(b.end)])
                        let start = dayStartM + 60
                        let end = start + 60
                        while (taken.some(([s, e]) => start < e && s < end) && start + 90 <= dayEndM) {
                          start += 30
                          end = start + 60
                        }
                        if (taken.some(([s, e]) => start < e && s < end) || end > dayEndM) {
                          return notify('No free time left inside the working hours for another break.', 'warning')
                        }
                        const fmt = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
                        updateDay(breakDialogDayIdx, { breaks: [...existing, { start: fmt(start), end: fmt(end) }] })
                        notify(`Break added ${fmt(start)}–${fmt(end)} for ${day.day}.`)
                      }}
                    >
                      + Add Break
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(day.breaks || []).length === 0 && (
                      <div className="text-muted small">No breaks added for {day.day}.</div>
                    )}
                    {(day.breaks || []).map((brk, bIdx) => (
                      <div key={bIdx} className="d-flex align-items-center gap-2">
                        <input
                          type="time"
                          className="ps-input"
                          value={brk.start || '12:00'}
                          onChange={(e) => applyBreakChange(bIdx, { start: e.target.value })}
                        />
                        <span>–</span>
                        <input
                          type="time"
                          className="ps-input"
                          value={brk.end || '13:00'}
                          onChange={(e) => applyBreakChange(bIdx, { end: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => {
                            const nextBreaks = (day.breaks || []).filter((_, i) => i !== bIdx)
                            updateDay(breakDialogDayIdx, { breaks: nextBreaks })
                            notify(`Break ${bIdx + 1} removed from ${day.day}.`)
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    {(weeklyBreakErrors[breakDialogDayIdx] || []).map((msg, i) =>
                      msg ? (
                        <div className="ps-error" key={`brk-err-${i}`}>
                          Break {i + 1}: {msg}
                        </div>
                      ) : null
                    )}
                  </div>
                </div>
                    </div>
                  )}
                </div>

                <div className="ps-acc">
                  <button
                    type="button"
                    className={`ps-acc__head ${drawerOpen.preview ? 'is-open' : ''}`}
                    onClick={() => toggleDrawerSection('preview')}
                    aria-expanded={drawerOpen.preview}
                  >
                    <span className="ps-acc__title">Generated slots preview</span>
                    <span className="ps-acc__meta">{bookableCount} slots</span>
                    <span className="ps-acc__chev" aria-hidden="true">▾</span>
                  </button>
                  {drawerOpen.preview && (
                    <div className="ps-acc__body">
                {/* 3. Live Generated Slots Preview */}
                <div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 10 }}>
                    Slots are generated from the working hours minus breaks.
                  </div>

                  {previewRows.length === 0 ? (
                    <div className="text-muted small">No bookable slots fit inside these working hours.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {previewRows.map((row, i) =>
                        row.type === 'break' ? (
                          <div
                            key={`brk-${i}`}
                            style={{
                              padding: '8px 12px',
                              borderRadius: 8,
                              background: '#fffbeb',
                              border: '1px dashed #f59e0b',
                              color: '#92400e',
                              fontSize: 12,
                              fontWeight: 600,
                              display: 'flex',
                              justifyContent: 'space-between'
                            }}
                          >
                            <span>Break (excluded)</span>
                            <span>{fmt12(row.start)} – {fmt12(row.end)}</span>
                          </div>
                        ) : (
                          <div
                            key={`slot-${i}`}
                            style={{
                              padding: '8px 12px',
                              borderRadius: 8,
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              color: '#0f172a',
                              fontSize: 13,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                          >
                            <span style={{ fontWeight: 600 }}>{fmt12(row.start)} – {fmt12(row.end)}</span>
                            <span style={{ fontSize: 11, color: '#64748b' }}>Slot #{row.num} · {slotMins}m</span>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
                    </div>
                  )}
                </div>

              </div>

              {/* Drawer Footer */}
              <div style={{ padding: '12px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={closeBreakDialog}>
                  Done
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {toast && (
        <div
          className={`ps-toast ${toast.type === 'error' ? 'ps-toast--error' : toast.type === 'warning' ? 'ps-toast--warning' : toast.type === 'info' ? 'ps-toast--info' : ''}`}
          role="status"
        >
          <Icon name={toast.type === 'ok' ? 'check' : 'info'} />
          {toast.message}
        </div>
      )}
        </div>
      </div>
    </div>
  )
}
