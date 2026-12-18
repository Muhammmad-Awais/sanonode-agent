import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Spinner } from 'react-bootstrap'
import moment from 'moment'
import {
  listProviders,
  getAvailableSlots,
  getCalendarTime,
  saveBlockedTimesBulk,
  deleteBlockedTime,
  getProviderTimeOffs,
  normalizeProviderTimeOffs,
  deleteProviderTimeOff,
  createProviderTimeOff
} from '../schedulerApi'

const STORAGE_KEY = 'sano_scheduler_blocked_times_v1'

export function loadAllBlockedTimes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveAllBlockedTimes(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []))
  } catch {
    // ignore storage quota errors
  }
}

export function getBlockedTimesForDate(providerId, dateStr) {
  const pid = String(providerId || '')
  const d = String(dateStr || '').slice(0, 10)
  if (!pid || !d) return []
  return loadAllBlockedTimes().filter((b) => String(b.providerId) === pid && String(b.date).slice(0, 10) === d)
}

/* Khaali row — tab hi save hoti hai jab user khud bhare (warna combined Save galat block bhej dega) */
const blankRow = () => ({
  key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  date: '',
  startTime: '',
  endTime: '',
  reason: ''
})

function readCurrentPracticeId() {
  try {
    const direct = localStorage.getItem('selectedPracticeId') || localStorage.getItem('practiceId')
    if (direct && Number(direct) > 0) return Number(direct)
    const rawUser = localStorage.getItem('userData') || localStorage.getItem('user')
    if (rawUser) {
      const u = JSON.parse(rawUser)
      const pid = u?.practiceId ?? u?.PracticeId ?? u?.selectedPracticeId ?? u?.practice?.id
      if (Number(pid) > 0) return Number(pid)
    }
  } catch {
    // ignore
  }
  return undefined
}

export default function BlockedTimesTab({ providers: externalProviders = [], selectedProviderId, notify }) {
  const [providers, setProviders] = useState([])
  const [loadingProviders, setLoadingProviders] = useState(false)
  const [providerId, setProviderId] = useState(() => (selectedProviderId && Number(selectedProviderId) > 0 ? String(selectedProviderId) : ''))
  const [rows, setRows] = useState([blankRow()])
  const [savedBlocks, setSavedBlocks] = useState(() => loadAllBlockedTimes())
  const [dayScheduleMap, setDayScheduleMap] = useState({})
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  /* Provider Scheduler ke full-day time off (read-only yahan) */
  const [timeOffs, setTimeOffs] = useState([])
  const [timeOffsLoading, setTimeOffsLoading] = useState(false)
  const [timeOffReload, setTimeOffReload] = useState(0)
  const [offForm, setOffForm] = useState({ type: 'Vacation', from: '', to: '', reason: '', allLocations: true })

  useEffect(() => {
    const cleanExternal = (Array.isArray(externalProviders) ? externalProviders : []).filter((p) => {
      const id = Number(p?.id ?? p?.value ?? 0)
      return Number.isFinite(id) && id > 0
    })
    if (cleanExternal.length > 0) {
      setProviders(cleanExternal)
      setLoadingProviders(false)
      setProviderId((prev) => {
        if (prev && cleanExternal.some((p) => String(p.id ?? p.value ?? '') === String(prev))) return prev
        if (selectedProviderId && cleanExternal.some((p) => String(p.id ?? p.value ?? '') === String(selectedProviderId))) {
          return String(selectedProviderId)
        }
        return String(cleanExternal[0].id ?? cleanExternal[0].value ?? '')
      })
      return
    }
    let alive = true
    setLoadingProviders(true)
    const practiceId = readCurrentPracticeId()
    listProviders({ practiceId })
      .then((list) => {
        if (!alive) return
        const arr = (Array.isArray(list) ? list : []).filter((p) => Number(p?.id ?? p?.value ?? 0) > 0)
        setProviders(arr)
        if (arr.length) {
          setProviderId((prev) => {
            if (prev && arr.some((p) => String(p.id ?? p.value ?? '') === String(prev))) return prev
            if (selectedProviderId && arr.some((p) => String(p.id ?? p.value ?? '') === String(selectedProviderId))) {
              return String(selectedProviderId)
            }
            return String(arr[0].id ?? arr[0].value ?? '')
          })
        }
      })
      .catch(() => { if (alive) setProviders([]) })
      .finally(() => { if (alive) setLoadingProviders(false) })
    return () => { alive = false }
  }, [externalProviders, selectedProviderId])

  useEffect(() => {
    if (!providerId) {
      setTimeOffs([])
      return undefined
    }
    let alive = true
    setTimeOffsLoading(true)
    getProviderTimeOffs(providerId)
      .then((data) => {
        if (alive) setTimeOffs(normalizeProviderTimeOffs(data))
      })
      .catch(() => {
        if (alive) setTimeOffs([])
      })
      .finally(() => {
        if (alive) setTimeOffsLoading(false)
      })
    return () => { alive = false }
  }, [providerId, timeOffReload])

  useEffect(() => {
    if (!providerId) {
      setDayScheduleMap({})
      return
    }
    let alive = true
    const startDate = moment().format('YYYY-MM-DD')
    const endDate = moment().add(30, 'days').format('YYYY-MM-DD')
    getCalendarTime({ providerId: Number(providerId), startDate, endDate })
      .then((res) => {
        if (!alive) return
        const days = Array.isArray(res?.days) ? res.days : (Array.isArray(res?.data?.days) ? res.data.days : [])
        const map = {}
        days.forEach((d) => {
          const key = String(d?.date || '').slice(0, 10)
          if (key) map[key] = d
        })
        setDayScheduleMap(map)
      })
      .catch(() => { if (alive) setDayScheduleMap({}) })
    getAvailableSlots({ providerId: Number(providerId), startDate, endDate })
      .then((res) => {
        if (!alive) return
        const items = Array.isArray(res?.blockedTimes) ? res.blockedTimes : (Array.isArray(res?.data?.blockedTimes) ? res.data.blockedTimes : null)
        if (Array.isArray(items)) {
          const normalized = items.map((b) => ({
            id: String(b.id ?? `blk-${b.date}-${b.startTime}`),
            providerId: String(providerId),
            date: String(b.date || '').slice(0, 10),
            startTime: String(b.startTime || '').slice(0, 5),
            endTime: String(b.endTime || '').slice(0, 5),
            reason: String(b.reason || '').trim()
          })).filter((b) => b.date && b.startTime && b.endTime)
          setSavedBlocks((prev) => {
            const others = prev.filter((x) => String(x.providerId) !== String(providerId))
            const next = [...normalized, ...others].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
            saveAllBlockedTimes(next)
            return next
          })
        }
      })
      .catch(() => {
        // Fallback to locally stored blocks if endpoint is unavailable.
      })
    return () => { alive = false }
  }, [providerId])

  const updateRow = (key, field, value) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)))
  }

  const addRow = () => setRows((prev) => [...prev, blankRow()])

  const removeRow = (key) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev))
  }

  const getRowValidation = (r) => {
    const d = String(r?.date || '').slice(0, 10)
    const s = String(r?.startTime || '').slice(0, 5)
    const e = String(r?.endTime || '').slice(0, 5)
    const sched = d ? dayScheduleMap[d] : null
    const blocks = Array.isArray(sched?.workingBlocks) ? sched.workingBlocks : []
    const hoursLabel = blocks.length > 0
      ? blocks.map((b) => `${moment(b.start, 'HH:mm').format('h:mm A')} – ${moment(b.end, 'HH:mm').format('h:mm A')}`).join(', ')
      : ''
    if (d && s) {
      const startMoment = moment(`${d} ${s}`, 'YYYY-MM-DD HH:mm', true)
      if (startMoment.isValid() && startMoment.isBefore(moment())) {
        return { error: 'Cannot block a past date or time. Choose a future time.', hoursLabel }
      }
    }
    if (s && e && e <= s) {
      return { error: 'End time must be after start time.', hoursLabel }
    }
    if (sched) {
      if (sched.timeOff) return { error: 'Provider is already on Time Off on this date.', hoursLabel }
      if (!sched.working || sched.invalidSchedule || blocks.length === 0) {
        return { error: 'Provider has no working hours assigned on this date.', hoursLabel }
      }
      if (s && e) {
        const fits = blocks.some((b) => b?.start && b?.end && s >= b.start && e <= b.end)
        if (!fits) {
          return { error: `Must be within provider working hours (${hoursLabel}).`, hoursLabel }
        }
      }
    }
    return { error: '', hoursLabel }
  }

  /* Exception form se payload — sirf tab banta hai jab date select ki gayi ho */
  const buildTimeOffPayload = () => {
    if (!offForm?.from) return null
    if (offForm.to && offForm.to < offForm.from) return null
    return {
      offType: offForm.type,
      startDate: offForm.from,
      endDate: offForm.to || offForm.from,
      note: String(offForm.reason || '').trim(),
      allLocations: offForm.allLocations !== false
    }
  }

  const isRowBlank = (r) => !r.date && !r.startTime && !r.endTime && !String(r.reason || '').trim()

  /* Ek hi Save: jo bhara ho wahi jata hai — dono bhare hon to dono ek hi request mein */
  const handleSave = async () => {
    if (!providerId) {
      notify?.('Please select a provider first.', 'warning')
      return
    }
    if (offForm.to && offForm.from && offForm.to < offForm.from) {
      notify?.('The exception end date is before the start date.', 'warning')
      return
    }

    const timeOff = buildTimeOffPayload()
    const filledRows = rows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => !isRowBlank(r))

    if (!filledRows.length && !timeOff) {
      notify?.('Fill a time window or a full-day exception first.', 'warning')
      return
    }

    const existingForProvider = savedBlocks.filter((b) => String(b.providerId) === String(providerId))
    const valid = []

    for (const { r, idx } of filledRows) {
      const i = idx
      if (!r.date || !r.startTime || !r.endTime) {
        notify?.(`Time window #${i + 1}: date, start time and end time are required.`, 'warning')
        return
      }
      if (r.endTime <= r.startTime) {
        notify?.(`Time window #${i + 1}: end time must be after the start time.`, 'warning')
        return
      }
      if (!String(r.reason || '').trim()) {
        notify?.(`Time window #${i + 1}: please enter a reason.`, 'warning')
        return
      }
      const rowCheck = getRowValidation(r)
      if (rowCheck.error) {
        notify?.(`Time window #${i + 1}: ${rowCheck.error}`, 'warning')
        return
      }
      const d = String(r.date).slice(0, 10)
      const st = String(r.startTime).slice(0, 5)
      const en = String(r.endTime).slice(0, 5)

      const hitSaved = existingForProvider.find((b) => b.date === d && st < b.endTime && b.startTime < en)
      if (hitSaved) {
        notify?.(
          `Time window #${i + 1} overlaps an existing blocked time on ${moment(d, 'YYYY-MM-DD').format('MMM D, YYYY')} (${moment(hitSaved.startTime, 'HH:mm').format('h:mm A')} – ${moment(hitSaved.endTime, 'HH:mm').format('h:mm A')}).`,
          'warning'
        )
        return
      }
      const hitNewIdx = valid.findIndex((b) => b.date === d && st < b.endTime && b.startTime < en)
      if (hitNewIdx !== -1) {
        notify?.(
          `Time window #${i + 1} overlaps with time window #${hitNewIdx + 1} on ${moment(d, 'YYYY-MM-DD').format('MMM D, YYYY')}.`,
          'warning'
        )
        return
      }
      valid.push({
        id: `blk-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        providerId: String(providerId),
        date: d,
        startTime: st,
        endTime: en,
        reason: String(r.reason).trim()
      })
    }

    const offLabel = timeOff ? timeOff.offType : ''
    setSaving(true)
    try {
      /* Swagger: do alag endpoints — blocked times ka bulk, time-off ka apna endpoint */
      const res = valid.length
        ? await saveBlockedTimesBulk({ providerId: Number(providerId), blocks: valid })
        : null

      if (timeOff) {
        await createProviderTimeOff(providerId, {
          offType: timeOff.offType,
          startDate: timeOff.startDate,
          endDate: timeOff.endDate,
          note: timeOff.note,
          allLocations: timeOff.allLocations,
          locationId: null
        })
      }

      if (valid.length) {
        const created = Array.isArray(res?.blockedTimes)
          ? res.blockedTimes
          : (Array.isArray(res?.data?.blockedTimes) ? res.data.blockedTimes : null)
        const toAdd = Array.isArray(created)
          ? created.map((b) => ({
              id: String(b.id),
              providerId: String(providerId),
              date: String(b.date || '').slice(0, 10),
              startTime: String(b.startTime || '').slice(0, 5),
              endTime: String(b.endTime || '').slice(0, 5),
              reason: String(b.reason || '').trim()
            }))
          : valid
        const next = [...toAdd, ...savedBlocks].sort((a, b) =>
          `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
        )
        saveAllBlockedTimes(next)
        setSavedBlocks(next)
        setRows([blankRow()])
      }

      if (timeOff) {
        setOffForm({ type: 'Vacation', from: '', to: '', reason: '', allLocations: true })
        setTimeOffReload((n) => n + 1)
      }

      if (valid.length && timeOff) notify?.('Time window and full-day time off saved.', 'success')
      else if (valid.length) notify?.(`${valid.length} blocked time ${valid.length === 1 ? 'slot' : 'slots'} saved.`, 'success')
      else notify?.(`${offLabel} time off added.`, 'success')
    } catch (err) {
      const msg = String(err?.message || '')
      if (/APPOINTMENTS_EXIST/i.test(msg)) {
        notify?.('An existing appointment is already booked during this time. Cancel or reschedule it first.', 'danger')
      } else if (/BLOCK_CONFLICT/i.test(msg)) {
        notify?.('This time overlaps an existing blocked time.', 'warning')
      } else {
        notify?.(msg || 'Unable to save. Please try again.', 'danger')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    /* Server id sirf numeric hoti hai; local-only row par DELETE bhejna galat id hit karta hai */
    if (!/^\d+$/.test(String(id))) {
      const next = savedBlocks.filter((b) => String(b.id) !== String(id))
      saveAllBlockedTimes(next)
      setSavedBlocks(next)
      notify?.('Blocked time removed from this screen.', 'info')
      return
    }
    setDeletingId(String(id))
    try {
      await deleteBlockedTime(id)
      const next = savedBlocks.filter((b) => String(b.id) !== String(id))
      saveAllBlockedTimes(next)
      setSavedBlocks(next)
      notify?.('Blocked time removed.', 'info')
    } catch (err) {
      notify?.(err?.message || 'Unable to delete blocked time. Please try again.', 'danger')
    } finally {
      setDeletingId('')
    }
  }

  const providerBlocks = savedBlocks.filter((b) => String(b.providerId) === String(providerId))

  /* Dono lists ek hi list mein (time window + full day) */
  const combinedEntries = useMemo(() => {
    const blockRows = providerBlocks.map((b) => ({
      kind: 'block',
      id: `blk-${b.id}`,
      rawId: b.id,
      sortKey: `${b.date} ${b.startTime || '00:00'}`,
      date: b.date,
      label: `${moment(b.startTime, 'HH:mm').format('h:mm A')} – ${moment(b.endTime, 'HH:mm').format('h:mm A')}`,
      endDate: '',
      meta: b.reason || 'No reason given'
    }))
    const offRows = (timeOffs || []).map((o) => ({
      kind: 'off',
      id: `off-${o.id}`,
      rawId: o.id,
      sortKey: `${o.startDate} 00:00`,
      date: o.startDate,
      label: o.type,
      endDate: o.endDate,
      meta: [o.reason, o.allLocations ? 'All locations' : 'This location'].filter(Boolean).join(' · ')
    }))
    return [...blockRows, ...offRows].sort((a, b) => String(a.sortKey).localeCompare(String(b.sortKey)))
  }, [providerBlocks, timeOffs])

  const handleDeleteTimeOff = async (id) => {
    setDeletingId(`off-${id}`)
    try {
      await deleteProviderTimeOff(providerId, id)
      setTimeOffs((prev) => prev.filter((o) => String(o.id) !== String(id)))
      notify?.('Time off removed.', 'info')
    } catch (err) {
      notify?.(err?.message || 'Unable to remove time off. Please try again.', 'danger')
    } finally {
      setDeletingId('')
    }
  }

  const filledBlocks = rows.filter((r) => !isRowBlank(r)).length
  const filledOff = Boolean(offForm.from)
  const saveHint =
    filledBlocks && filledOff
      ? 'Both filled — saved together in one request.'
      : filledBlocks
        ? `Saving ${filledBlocks} time window${filledBlocks === 1 ? '' : 's'}.`
        : filledOff
          ? 'Saving the full-day exception.'
          : 'Fill a time window or a full-day exception above.'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* ===== combined card ===== */}
      <div style={{ padding: '12px 14px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a', marginBottom: 4 }}>
          Blocked times &amp; time off
        </div>
        <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
          Short time windows and full-day exceptions in one place — fill either or both, then save once.
        </div>

        <Form.Group className='mb-3'>
          <Form.Label style={{ fontSize: 12, fontWeight: 600 }}>Provider *</Form.Label>
          {loadingProviders ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#64748b' }}>
              <Spinner animation='border' size='sm' /> Loading providers...
            </div>
          ) : (
            <Form.Select size='sm' value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              <option value=''>Select Provider</option>
              {providers.map((p) => {
                const val = String(p.id ?? p.value ?? '')
                const label = p.name || p.label || `Provider #${val}`
                return <option key={val} value={val}>{label}</option>
              })}
            </Form.Select>
          )}
        </Form.Group>

        {/* ---- A. Time windows (partial day) ---- */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 9px', borderRadius: 999 }}>
            Time window
          </span>
          <span style={{ fontSize: 11.5, color: '#64748b' }}>
            Meeting, errand, training — a short block inside a working day
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.map((r, idx) => {
            const { error: rowError, hoursLabel } = getRowValidation(r)
            return (
              <div
                key={r.key}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  background: rowError ? '#fef2f2' : '#ffffff',
                  border: `1px solid ${rowError ? '#fca5a5' : '#e2e8f0'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                    Time window #{idx + 1}
                    {hoursLabel && (
                      <span style={{ marginLeft: 8, fontWeight: 500, textTransform: 'none', color: '#0f5132' }}>
                        (Working: {hoursLabel})
                      </span>
                    )}
                  </span>
                  {rows.length > 1 && (
                    <button
                      type='button'
                      onClick={() => removeRow(r.key)}
                      style={{ border: 'none', background: 'transparent', color: '#dc2626', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Date *</label>
                    <Form.Control
                      type='date'
                      size='sm'
                      min={moment().format('YYYY-MM-DD')}
                      value={r.date}
                      onChange={(e) => updateRow(r.key, 'date', e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>From *</label>
                    <Form.Control
                      type='time'
                      size='sm'
                      value={r.startTime}
                      isInvalid={!!rowError}
                      onChange={(e) => updateRow(r.key, 'startTime', e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>To *</label>
                    <Form.Control
                      type='time'
                      size='sm'
                      value={r.endTime}
                      isInvalid={!!rowError}
                      onChange={(e) => updateRow(r.key, 'endTime', e.target.value)}
                    />
                  </div>
                </div>
                {rowError && (
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#b91c1c' }}>⚠ {rowError}</div>
                )}
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Reason *</label>
                  <Form.Control
                    type='text'
                    size='sm'
                    placeholder='e.g. Personal errand, Staff meeting, Out of clinic...'
                    maxLength={160}
                    value={r.reason}
                    onChange={(e) => updateRow(r.key, 'reason', e.target.value)}
                  />
                </div>
              </div>
            )
          })}
        </div>

        <Button type='button' variant='outline-secondary' size='sm' onClick={addRow} style={{ marginTop: 10 }}>
          + Add Another Row
        </Button>

        {/* ---- divider ---- */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
          <span style={{ flex: '1 1 auto', height: 1, background: '#e2e8f0' }} />
          and / or
          <span style={{ flex: '1 1 auto', height: 1, background: '#e2e8f0' }} />
        </div>

        {/* ---- B. Full-day exception ---- */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '1px 9px', borderRadius: 999 }}>
            Full day
          </span>
          <span style={{ fontSize: 11.5, color: '#64748b' }}>
            Vacation, holiday, conference, on-call shift — blocks the whole day
          </span>
        </div>

        <div style={{ padding: 10, borderRadius: 8, background: '#ffffff', border: '1px solid #bfdbfe', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Type *</label>
              <Form.Select
                size='sm'
                value={offForm.type}
                onChange={(e) => setOffForm((prev) => ({ ...prev, type: e.target.value }))}
              >
                {['Vacation', 'Conference', 'Holiday', 'On-call', 'Blocked'].map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </Form.Select>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>From *</label>
              <Form.Control
                type='date'
                size='sm'
                value={offForm.from}
                onChange={(e) => setOffForm((prev) => ({ ...prev, from: e.target.value }))}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>To</label>
              <Form.Control
                type='date'
                size='sm'
                min={offForm.from || undefined}
                value={offForm.to}
                onChange={(e) => setOffForm((prev) => ({ ...prev, to: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>Reason</label>
            <Form.Control
              type='text'
              size='sm'
              placeholder='e.g. Annual leave, Cardiology summit…'
              maxLength={200}
              value={offForm.reason}
              onChange={(e) => setOffForm((prev) => ({ ...prev, reason: e.target.value }))}
            />
          </div>
          <Form.Check
            type='checkbox'
            id='timeoff-all-locations'
            label='Applies to all locations'
            checked={offForm.allLocations}
            onChange={(e) => setOffForm((prev) => ({ ...prev, allLocations: e.target.checked }))}
            style={{ fontSize: 12 }}
          />
        </div>

        {/* ---- single save bar ---- */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14, padding: '10px 12px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10 }}>
          <span style={{ fontSize: 12, color: '#64748b' }}>{saveHint}</span>
          <Button
            type='button'
            size='sm'
            disabled={saving}
            onClick={handleSave}
            style={{ background: '#c84b1a', borderColor: '#c84b1a', color: '#fff', fontWeight: 600 }}
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      {/* ===== one combined list ===== */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
            Saved blocked times &amp; time off ({combinedEntries.length})
          </span>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>Synced with Provider Scheduler → Time Off</span>
        </div>

        {timeOffsLoading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#64748b' }}>
            <Spinner animation='border' size='sm' /> Loading…
          </div>
        ) : combinedEntries.length === 0 ? (
          <div style={{ fontSize: 12, color: '#64748b', padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px dashed #cbd5e1' }}>
            Nothing saved for this provider yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {combinedEntries.map((entry) => (
              <div
                key={entry.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: '#fff',
                  border: `1px solid ${entry.kind === 'block' ? '#fecaca' : '#bfdbfe'}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 10
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, fontWeight: 700, color: entry.kind === 'block' ? '#991b1b' : '#1e3a8a' }}>
                    <span style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.03em',
                      background: entry.kind === 'block' ? '#fee2e2' : '#dbeafe',
                      color: entry.kind === 'block' ? '#b91c1c' : '#1d4ed8',
                      padding: '1px 7px',
                      borderRadius: 999
                    }}>
                      {entry.kind === 'block' ? 'Time window' : 'Full day'}
                    </span>
                    {moment(entry.date, 'YYYY-MM-DD').format('ddd, MMM D, YYYY')}
                    {entry.endDate && entry.endDate !== entry.date
                      ? ` – ${moment(entry.endDate, 'YYYY-MM-DD').format('ddd, MMM D, YYYY')}`
                      : ''}
                    {entry.kind === 'block' ? ` · ${entry.label}` : ''}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{entry.meta}</div>
                </div>
                {confirmDeleteId === entry.id ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: '#b45309' }}>Delete this?</span>
                    <Button
                      type='button'
                      variant='danger'
                      size='sm'
                      disabled={deletingId === String(entry.rawId) || deletingId === `off-${entry.rawId}`}
                      onClick={() => {
                        setConfirmDeleteId('')
                        if (entry.kind === 'block') handleDelete(entry.rawId)
                        else handleDeleteTimeOff(entry.rawId)
                      }}
                      style={{ fontSize: 11, padding: '2px 8px' }}
                    >
                      {deletingId === String(entry.rawId) || deletingId === `off-${entry.rawId}` ? 'Deleting…' : 'Yes, delete'}
                    </Button>
                    <Button
                      type='button'
                      variant='outline-secondary'
                      size='sm'
                      onClick={() => setConfirmDeleteId('')}
                      style={{ fontSize: 11, padding: '2px 8px' }}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type='button'
                    variant='outline-danger'
                    size='sm'
                    onClick={() => setConfirmDeleteId(entry.id)}
                    style={{ fontSize: 11, padding: '2px 8px' }}
                  >
                    Delete
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
