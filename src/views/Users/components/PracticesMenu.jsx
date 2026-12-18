import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, Check } from 'react-feather'

import usePracticeRows from './usePracticeRows'
import './practices-menu.css'
import { notify } from '../../../utils/notifications'

/**
 * PracticesMenu — the navbar practice switcher, in the **same shape and styling
 * as the PracticeSwitcher it replaces** (`.prc-switcher`, eyebrow + value, round
 * button, custom listbox with a Check on the current row). Only the source of
 * the rows changed:
 *
 *   before: usePracticeOptions()   → /Practice/getPracticeList  (every practice)
 *   now:    usePracticeRows()      → /UserPractices/getUserPractices { userId }
 *                                    (just the practices this user is linked to,
 *                                     with the role they hold in each)
 *
 * Drop it in exactly where PracticeSwitcher was:
 *
 *   import PracticesMenu from '/src/views/Users/components/PracticesMenu';
 *   <Nav.Item className="d-flex align-items-center me-xl-2"><PracticesMenu /></Nav.Item>
 */
export default function PracticesMenu({ userId = 0, currentPracticeId = 0, onSelect, className = '', label = 'Practice' }) {
  const practices = usePracticeRows({ userId, currentPracticeId })
  const { rows, currentRow, isLoading, error, isSwitching, switchFailure, selectPractice } = practices

  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState(null)
  const [message, setMessage] = useState('')

  /* The inline notice is a floating bubble under the chip; hide it by itself
     after a few seconds (the toast already carried the message). */
  useEffect(() => {
    if (!message) return undefined
    const timer = setTimeout(() => setMessage(''), 6000)
    return () => clearTimeout(timer)
  }, [message])

  const wrapRef = useRef(null)

  /* Same dismissal behaviour as the Practice switcher: click away or Escape. */
  useEffect(() => {
    if (!open) return undefined

    const onPointerDown = event => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false)
    }
    const onKeyDown = event => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const currentId = Number(chosen) || practices.currentPracticeId
  const current = currentRow || rows.find(row => row.practiceId === currentId) || null

  const select = useCallback(
    async row => {
      setMessage('')
      setOpen(false)

      if (!row || row.practiceId === currentId) return
      if (!row.active) {
        setMessage('That practice was removed from your account and cannot be selected.')
        return
      }

      if (onSelect) {
        onSelect(row.practiceId, row)
        return
      }

      setChosen(row.practiceId)
      try {
        const result = await selectPractice(row.practiceId)
        if (result && result.ok === false && result.reason === 'failed') {
          // Server refused: stay on the current practice, no reload, show ITS message.
          const text = result.message || 'That practice could not be switched to.'
          setChosen(null)
          setMessage(text)
          notify.error(text)
        }
      } catch (error) {
        const text = error?.serverMessage || 'That practice could not be switched to.'
        setChosen(null)
        setMessage(text)
        notify.error(text)
      }
    },
    [currentId, onSelect, selectPractice]
  )

  const value = current?.name || (isLoading ? 'Loading…' : 'Select practice')

  return (
    <div className={`prc-switcher ${className}`.trim()} ref={wrapRef}>
      <button
        type="button"
        className="prc-switcher__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(open => !open)}
        disabled={isSwitching}
        title={current ? `Practice: ${current.name}` : 'Your practices'}
      >
        <Activity size={15} />
        <span className="prc-switcher__label">
          <span className="prc-switcher__eyebrow">{label}</span>
          <span className="prc-switcher__value">{isSwitching ? 'Switching…' : value}</span>
        </span>

        <span className="prc-switcher__caret" aria-hidden="true" />
      </button>

      {open ? (
        <ul className="prc-switcher__list" role="listbox" aria-label="Switch practice">
          {isLoading ? <li className="prc-switcher__empty">Loading…</li> : null}

          {error ? (
            <li className="prc-switcher__empty">
              {error.message}
              <button type="button" className="prc-switcher__retry" onClick={() => void practices.refetch()}>
                Try again
              </button>
            </li>
          ) : null}

          {!isLoading && !error && !rows.length ? (
            <li className="prc-switcher__empty">No practice is linked to your account yet.</li>
          ) : null}

          {rows.map(row => {
            const isCurrent = row.practiceId === currentId
            const meta = isCurrent ? 'Current' : !row.active ? 'Removed' : row.roleName

            return (
              <li key={`${row.linkId}-${row.practiceId}`} role="option" aria-selected={isCurrent}>
                <button
                  type="button"
                  className={`prc-switcher__item${isCurrent ? ' prc-switcher__item--current' : ''}`}
                  onClick={() => void select(row)}
                  disabled={!row.active || isSwitching}
                  title={
                    row.active
                      ? [row.name, row.roleName, row.providerName].filter(Boolean).join(' · ')
                      : 'This practice was removed from your account'
                  }
                >
                  <span className="prc-switcher__item-name">{row.name}</span>
                  <span className="prc-switcher__item-meta">{meta}</span>
                  {isCurrent ? <Check size={14} /> : null}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}

      {message ? (
        <p className="prc-switcher__message" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  )
}
