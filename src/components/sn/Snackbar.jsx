import { useCallback, useEffect, useRef, useState } from 'react'

import Icon from './Icon'
import './sn-ui.css'

const ICONS = { success: 'check', warning: 'alert', error: 'alert', info: 'info' }
const LABELS = { success: 'Success', warning: 'Warning', error: 'Error', info: 'Information' }

/**
 * Snackbar stack — the reference implementation's MUI Snackbar, rebuilt with
 * the app's own tokens. Announcements are polite for success/info and
 * assertive for errors, and each toast can be dismissed with the keyboard.
 */
export function useSnackbar() {
  const [items, setItems] = useState([])
  const nextId = useRef(1)
  const timers = useRef(new Map())

  const dismiss = useCallback(id => {
    setItems(current => current.filter(item => item.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const push = useCallback(
    (tone, payload) => {
      const id = nextId.current
      nextId.current += 1
      const item = typeof payload === 'string' ? { title: payload } : { ...(payload || {}) }
      setItems(current => [...current.slice(-2), { id, tone, duration: 6000, ...item }])
      if (item.sticky !== true) {
        const timer = setTimeout(() => dismiss(id), item.duration || 6000)
        timers.current.set(id, timer)
      }
      return id
    },
    [dismiss]
  )

  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer)
      timers.current.clear()
    },
    []
  )

  const snackbar = {
    success: payload => push('success', payload),
    warning: payload => push('warning', payload),
    error: payload => push('error', payload),
    info: payload => push('info', payload)
  }

  return { snackbar, items, dismiss }
}

export function SnackbarStack({ items, onDismiss }) {
  if (!items?.length) return null

  return (
    <div className="sn-ui sn-snackbar" role="region" aria-label="Notifications">
      {items.map(item => (
        <div
          key={item.id}
          className={`sn-snackbar__item sn-snackbar__item--${item.tone}`}
          role={item.tone === 'error' ? 'alert' : 'status'}
          aria-live={item.tone === 'error' ? 'assertive' : 'polite'}
        >
          <span className="sn-snackbar__icon" aria-hidden="true">
            <Icon icon={ICONS[item.tone] || 'info'} size={17} />
          </span>
          <div className="sn-snackbar__body">
            <p className="sn-snackbar__title">
              <span className="visually-hidden">{LABELS[item.tone] || 'Notice'}: </span>
              {item.title || LABELS[item.tone]}
            </p>
            {item.message ? <p className="sn-snackbar__text">{item.message}</p> : null}
          </div>
          <button
            type="button"
            className="btn btn-icon sn-snackbar__close"
            onClick={() => onDismiss(item.id)}
            aria-label="Dismiss notification"
            title="Dismiss"
          >
            <Icon icon="x" size={15} />
          </button>
        </div>
      ))}
    </div>
  )
}

export default SnackbarStack
