import { useMemo, useState } from 'react'

import { patientsApi } from '../patientsApi'
import { usePatientMessages, useSendPatientMessage } from '../patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'

const MSG_CATEGORIES = [
  { value: 'clinical', label: 'Clinical Question' },
  { value: 'refill', label: 'Refill' },
  { value: 'billing', label: 'Billing' },
  { value: 'appointment', label: 'Appointment' }
]

const MSG_TEMPLATES = [
  { label: 'Select template...', text: '' },
  { label: 'Lab Results Ready', text: 'Your recent lab results are now available in the patient portal. Please reply if you have any questions.' },
  { label: 'Refill Approved', text: 'Your prescription refill has been sent to your preferred pharmacy.' },
  { label: 'Appointment Reminder', text: 'This is a reminder for your upcoming appointment. Please arrive 15 minutes early.' }
]

export default function PatientMessagesTab({ patientId }) {
  const [channel, setChannel] = useState('portal')
  const [category, setCategory] = useState('clinical')
  const [body, setBody] = useState('')
  /* Handoff: `notifySmsEmail` is an unsupported extra property — the server
     rejects the whole message with 400. Kept only as local notice text. */
  const [busy, setBusy] = useState('')

  /* Server data — GET /Patient/{id}/messages, send POST /Patient/{id}/messages */
  const list = usePatientMessages(patientId)
  const sendMessage = useSendPatientMessage(patientId)

  const threads = useMemo(() => (list.messages || []).map(msg => ({
    id: msg.id ?? msg.messageId,
    patientId,
    /* Round 55: server jo bheje wohi — 'portal' / 'clinical' invent nahi. */
    channel: msg.channel || '',
    category: msg.category || '',
    body: msg.body || msg.messageText || '',
    /* Handoff: message storage never sends SMS/email — no delivery status or SLA
       exists on the server, so show the real channel instead of a fake badge. */
    channelLabel: msg.channel ? (String(msg.channel) === 'internal' ? 'Internal' : 'Portal') : '',
    status: String(msg.status || ''),
    sentAt: (msg.sentAt || msg.createdAt || '').replace('T', ' ').slice(0, 19)
  })), [list.messages, patientId])

  const handleSend = async e => {
    e.preventDefault()
    if (!body.trim()) return
    if (!(Number(patientId) > 0)) {
      notifyPatient.warning('Save the patient first, then send the message.')
      return
    }
    setBusy('send')
    try {
      await sendMessage.mutateAsync({
        threadId: null,
        channel,
        category,
        body: body.trim(),
        idempotencyKey: patientsApi.newIdempotencyKey()
      })
      notifyPatient.success('Message sent.')
      setBody('')
      list.refetch()
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'message' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* AI draft — endpoint abhi swagger mein nahi. Contract `patientsApi.aiDraftReply()`
     mein final hai (payload: patientId, threadId, tone, lastMessages). Backend endpoint
     de de to sirf `request()` wali line live ho jayegi — ye handler waisa hi rahega. */
  const handleAiDraft = async () => {
    if (!(Number(patientId) > 0)) {
      notifyPatient.warning('Save the patient first, then generate an AI draft.')
      return
    }
    setBusy('ai')
    try {
      const result = await patientsApi.aiDraftReply({
        patientId,
        threadId: threads[0]?.id,
        /* Round 55: tone caller ka — 'concise' default invent nahi. */
        lastMessages: threads.slice(0, 5).map(thread => thread.body)
      })
      const draft = result?.draft || result?.text || result?.reply || ''
      if (draft) {
        setBody(prev => (prev ? `${prev}\n${draft}` : draft))
        notifyPatient.success('Draft ready — review it before sending.')
      } else {
        notifyPatient.info('The AI draft came back empty.', 'The server did not return a draft.')
      }
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'AI draft' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="d-flex flex-column gap-3">
      <form onSubmit={handleSend} className="border rounded-3 p-3 bg-light-subtle">
        <div className="row g-2 mb-2">
          <div className="col-md-4">
            <label className="form-label small fw-medium mb-1">Thread Type</label>
            <select className="form-select form-select-sm" value={channel} onChange={e => setChannel(e.target.value)}>
              <option value="portal">Patient / Caregiver Portal</option>
              <option value="internal">Internal Staff Thread</option>
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-medium mb-1">Category</label>
            <select className="form-select form-select-sm" value={category} onChange={e => setCategory(e.target.value)}>
              {MSG_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-medium mb-1">Template</label>
            <select
              className="form-select form-select-sm"
              onChange={e => { if (e.target.value) setBody(e.target.value) }}
              defaultValue=""
            >
              {MSG_TEMPLATES.map(t => <option key={t.label} value={t.text}>{t.label}</option>)}
            </select>
          </div>
        </div>

        <div className="mb-2">
          <textarea
            className="form-control form-control-sm"
            rows={3}
            placeholder="Write secure message..."
            value={body}
            onChange={e => setBody(e.target.value)}
          />
        </div>

        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          {/* Handoff: message storage never sends SMS/email, so this is shown as a
              note instead of a checkbox that would promise something the server
              cannot do. */}
          <span className="small text-muted">
            Messages are stored in the portal only. SMS / email delivery is not supported by the server.
          </span>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={handleAiDraft}>
              AI Draft Reply
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!body.trim() || busy === 'send'}>
              {busy === 'send' ? 'Sending…' : 'Send Message'}
            </button>
          </div>
        </div>
      </form>

      {list.isLoading ? (
        <div className="text-center text-muted small py-4 border rounded-3">Loading messages…</div>
      ) : list.error ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          {describeApiOutcome(list.error, { action: 'messages' }).text}
        </div>
      ) : threads.length === 0 ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          No messages in this patient&apos;s thread yet.
        </div>
      ) : (
        <div className="d-flex flex-column gap-2">
          {threads.map(msg => (
            <div key={msg.id} className="border rounded-3 p-3">
              <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-1">
                <div className="d-flex align-items-center gap-2">
                  <span className={`badge ${msg.channel === 'internal' ? 'text-bg-dark' : 'text-bg-primary'}`}>
                    {msg.channel === 'internal' ? 'Internal Staff' : 'Patient Portal'}
                  </span>
                  <span className="badge text-bg-secondary">{MSG_CATEGORIES.find(c => c.value === msg.category)?.label}</span>
                  {/* Handoff: the server stores messages only — no SLA and no SMS/email
                      delivery, so those two badges would be fabricated. */}
                  {msg.status ? (
                    <span className="badge text-bg-light border">{msg.status}</span>
                  ) : (
                    <span className="badge text-bg-light border">Stored</span>
                  )}
                </div>
                <span className="text-muted small">{msg.sentAt}</span>
              </div>
              <div className="small">{msg.body}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
