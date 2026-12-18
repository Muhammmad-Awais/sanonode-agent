import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { normalizeWeeklyTemplate, normalizeCoverage, normalizeUtilization } from '../src/views/ProviderScheduler/providerSchedulerHelpers.js'

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true }, define: { 'import.meta.env.VITE_API_URL': JSON.stringify('https://scheduler.invalid/api'), 'import.meta.env.VITE_SCHEDULER_DATA_SOURCE': JSON.stringify('api') } })
after(() => vite.close())
const { normalizeAppointmentDetail, validateDraft, notificationSummary, normalizeCalendarTime } = await vite.ssrLoadModule('/src/views/Scheduler/schedulerHelpers.js')
const api = await vite.ssrLoadModule('/src/views/Scheduler/schedulerApi.js')
const draft = { patientId: 12, providerId: 31, appointmentDate: '2099-06-15', sTime: '10:00', eTime: '10:30',
  isRecurring: true, frequency: 'Weekly', rcNumber: 4, isSync: true, syncAdminCalendar: true,
  sendReminder: true, reminderChannels: ['email'], telehealth: true, appointmentTypeId: 5 }

test('weekly template handles absent and envelope versions', () => {
  assert.equal(normalizeWeeklyTemplate({ days: [] }).version, '')
  assert.equal(normalizeWeeklyTemplate({ data: { days: [] }, version: 'v2' }).version, 'v2')
})
test('coverage keeps affected appointment details and utilization keeps variable slot duration', () => {
  const [coverage] = normalizeCoverage([{ id: 1, affectedAppointments: [{ patientName: 'Test', date: draft.appointmentDate, startTime: draft.sTime }] }])
  assert.equal(coverage.affected, 1)
  assert.equal(coverage.appointments[0].time, '10:00')
  const [row] = normalizeUtilization({ providers: [{ providerName: 'Test', totalSlots: 12, bookedSlots: 9, slotDuration: 30 }] })
  assert.equal(row.available, 12)
  assert.equal(row.slotMinutes, 30)
})
test('appointment settings survive detail normalization and recurrence requires two visits', () => {
  const detail = normalizeAppointmentDetail({ ...draft, id: 1, date: draft.appointmentDate, startTime: draft.sTime, endTime: draft.eTime })
  assert.equal(detail.sendReminder, true)
  assert.deepEqual(detail.reminderChannels, ['email'])
  assert.ok(validateDraft({ ...draft, rcNumber: 1 }).rcNumber)
  assert.deepEqual(validateDraft(draft), {})
})
test('writes carry scheduling details and unsupported cancellation never sends a request', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...JSON.parse(options.body) })
    return Response.json({ success: true, data: {} })
  })
  api.configureSchedulerApi({ getAccessToken: () => 'test', getCsrfToken: () => 'test' })
  await assert.rejects(api.deleteAppointment({ id: 9, mode: 'all' }), /Series cancellation/)
  assert.equal(requests.length, 0)
  await api.saveAppointment(draft)
  assert.equal(requests[0].syncAdminCalendar, true)
  assert.equal(requests[0].isSync, true)
  assert.deepEqual(requests[0].reminderChannels, ['email'])
  assert.equal(requests[0].visitType, 'Telehealth')
  await api.swapAppointment({ ...draft, id: 9, expectedVersion: 'v2' })
  assert.equal(requests[1].patientId, 12)
  assert.equal(requests[1].expectedVersion, 'v2')
  await api.saveAppointment({ ...draft, isRecurring: false, waitlistId: 42, waitlistExpectedVersion: 'v1' })
  assert.equal(requests[2].waitlistId, 42)
  assert.equal(requests[2].waitlistExpectedVersion, 'v1')
})

test('booking success is not delivery confirmation', () => {
  assert.equal(notificationSummary({ success: true }), '')
  assert.equal(notificationSummary({ data: { smsStatus: 'Failed', emailStatus: 'Queued' } }), 'Email: queued · SMS: failed')
})

test('a different provider’s hours cannot authorize a move', () => {
  const result = normalizeCalendarTime({ days: [{ date: draft.appointmentDate, providers: [{ providerId: 95, working: true, workingBlocks: [{ start: '08:00', end: '17:00' }] }] }] }, [31])
  assert.equal(result.days[0].working, false)
})
