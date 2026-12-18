import { apiFetch } from '../../services/apiFetch'

/**
 * Messages API — exactly what the backend exposes (swagger, 24 Nov 2026):
 *
 *   POST /Messages/SendMessage        { receiverId, messageText, patientId }
 *   GET  /Messages/GetMessages        ?receiverId&patientId&beforeId&pageSize(50)
 *   POST /Messages/DeleteMessage      ?id
 *   GET  /Messages/GetRecentChats
 *   GET  /Messages/GetPatientChats
 *
 * Option A: a conversation = one colleague + one patient. `patientId` 0 is the
 * "General (no patient)" conversation with that colleague.
 */
const qs = params =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')

export const supportApi = {
  sendMessage: (receiverId, messageText, patientId = 0) =>
    apiFetch('/Messages/SendMessage', {
      method: 'POST',
      body: JSON.stringify({ receiverId: Number(receiverId), messageText, patientId: Number(patientId) || 0 })
    }),

  /** One page of a (user, patient) thread, newest first on the server; `beforeId` pages backwards. */
  getMessages: ({ receiverId, patientId = 0, beforeId, pageSize = 50 }) =>
    apiFetch(`/Messages/GetMessages?${qs({ receiverId, patientId: Number(patientId) || 0, beforeId, pageSize })}`, { method: 'GET' }),

  deleteMessage: id => apiFetch(`/Messages/DeleteMessage?id=${Number(id)}`, { method: 'POST' }),

  getRecentChats: () => apiFetch('/Messages/GetRecentChats', { method: 'GET' }),

  getPatientChats: () => apiFetch('/Messages/GetPatientChats', { method: 'GET' })
}
