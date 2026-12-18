import { useState } from 'react'
import { schedulerApi } from '../schedulerApi'
import { isApprovedMeetingUrl } from '../schedulerHelpers'
import { useAsyncList, normalizeRoom } from './tabData'

export default function TelehealthTab({ onNotify, onError }) {
  const { rows: rooms, loading } = useAsyncList(schedulerApi.getTelehealthRooms, normalizeRoom, onError)
  const [deviceStatus, setDeviceStatus] = useState('Not tested')

  /* Real device check: asks the browser for camera + microphone access. */
  const runDeviceTest = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setDeviceStatus('Camera/microphone not supported in this browser')
      onError?.('Camera/microphone access is not supported in this browser.')
      return
    }
    setDeviceStatus('Testing…')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      stream.getTracks().forEach(track => track.stop())
      setDeviceStatus('Camera: OK · Microphone: OK')
      onNotify?.('Device test passed')
    } catch {
      setDeviceStatus('Camera or microphone blocked / unavailable')
      onError?.('Could not access the camera or microphone. Check browser permissions.')
    }
  }

  const joinRoom = room => {
    if (!isApprovedMeetingUrl(room.link)) return
    window.open(room.link, '_blank', 'noopener,noreferrer')
  }

  const copyLink = async room => {
    if (!isApprovedMeetingUrl(room.link)) return
    try {
      await navigator.clipboard.writeText(room.link)
      onNotify?.('Visit link copied')
    } catch {
      onError?.('Unable to copy the link.')
    }
  }

  return (
    <div className="sched-tab-panel">
      <div className="sched-card">
        <div className="sched-card__head d-flex justify-content-between align-items-center">
          <h5>Telehealth Visit Links & Waiting Room</h5>
          <div className="d-flex align-items-center gap-2">
            <span className="small text-muted">{deviceStatus}</span>
            <button type="button" className="btn btn-outline-primary btn-sm" onClick={runDeviceTest}>
              Test Camera & Mic
            </button>
          </div>
        </div>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th>Room ID</th>
                <th>Patient</th>
                <th>Provider</th>
                <th>Time</th>
                <th>Waiting Room</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map(r => {
                const linkOk = isApprovedMeetingUrl(r.link)
                return (
                  <tr key={r.id}>
                    <td><code>{r.id}</code></td>
                    <td><strong>{r.patient || '—'}</strong></td>
                    <td>{r.provider || '—'}</td>
                    <td>{r.time || '—'}</td>
                    <td>
                      <span
                        className={`badge ${r.waitingRoom.includes('Waiting') ? 'bg-warning text-dark' : 'bg-light text-dark'}`}
                      >
                        {r.waitingRoom}
                      </span>
                    </td>
                    <td className="d-flex gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!linkOk}
                        onClick={() => joinRoom(r)}
                      >
                        Join Video Room
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        disabled={!linkOk}
                        onClick={() => copyLink(r)}
                      >
                        Copy Link
                      </button>
                    </td>
                  </tr>
                )
              })}
              {!rooms.length && (
                <tr>
                  <td colSpan={6} className="text-center text-muted small py-3">
                    {loading ? 'Loading…' : 'No telehealth rooms right now.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
