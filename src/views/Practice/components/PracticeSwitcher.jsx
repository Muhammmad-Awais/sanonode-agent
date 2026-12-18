import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Check } from 'react-feather'
import { useAuth } from '../../../context/AuthContext'
import { usePracticeOptions, useSwitchPractice } from '../../../query/hooks/usePractices'
import { STATUS_LABELS } from '../constants'
import '../practice.css'

function practiceIdFromSession(user) {
  if (!user || typeof user !== 'object') return null
  const candidates = [user.practiceId, user.PracticeId, user.defaultpracticeId, user.practice?.id]
  for (const candidate of candidates) {
    const id = Number(candidate)
    if (Number.isSafeInteger(id) && id > 0) return id
  }
  return null
}

export default function PracticeSwitcher({ className = '' }) {
  const { user } = useAuth()
  const { options, isLoading, error } = usePracticeOptions()
  const { switchTo, isSwitching, failure } = useSwitchPractice()

  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState(null)
  const [message, setMessage] = useState('')

  const wrapRef = useRef(null)

  const currentId = chosen ?? practiceIdFromSession(user)
  const current = useMemo(
    () => options.find(option => option.id === currentId) || null,
    [options, currentId]
  )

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

  const select = useCallback(
    async option => {
      setMessage('')
      setOpen(false)

      if (!option || option.id === currentId) return
      if (option.inactive) {
        setMessage('That practice is inactive and cannot be selected.')
        return
      }

      setChosen(option.id)
      try {
        const result = await switchTo(option.id)

        if (result && result.ok === false) {
          setChosen(null)
          setMessage(
            result.reason === 'expired'
              ? 'Your session expired. Please sign in again.'
              : result.reason === 'no-token'
                ? 'The practice changed but the server did not issue a token. Please sign in again.'
                : 'That practice could not be switched to.'
          )
        }
      } catch {
        setChosen(null)
        setMessage('That practice could not be switched to.')
      }
    },
    [currentId, switchTo]
  )

  const label = current?.name || (isLoading ? 'Loading practices…' : 'Select practice')

  return (
    <div className={`prc-switcher ${className}`.trim()} ref={wrapRef}>
      <button
        type="button"
        className="prc-switcher__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        disabled={isSwitching}
      >
        <Activity size={15} />
        <span className="prc-switcher__label">
          <span className="prc-switcher__eyebrow">Practice</span>
          <span className="prc-switcher__value">{isSwitching ? 'Switching…' : label}</span>
        </span>

        <span className="prc-switcher__caret" aria-hidden="true" />
      </button>

      {open ? (
        <ul className="prc-switcher__list" role="listbox" aria-label="Switch practice">
          {isLoading ? <li className="prc-switcher__empty">Loading…</li> : null}
          {error ? <li className="prc-switcher__empty">Could not load practices.</li> : null}
          {!isLoading && !error && !options.length ? (
            <li className="prc-switcher__empty">No practices available.</li>
          ) : null}

          {options.map(option => {
            const isCurrent = option.id === currentId
            return (
              <li key={option.id} role="option" aria-selected={isCurrent}>
                <button
                  type="button"
                  className={`prc-switcher__item${isCurrent ? ' prc-switcher__item--current' : ''}`}
                  onClick={() => select(option)}
                  disabled={option.inactive || isSwitching}
                  title={option.inactive ? 'Inactive practice' : option.name}
                >
                  <span className="prc-switcher__item-name">{option.name}</span>
                  <span className="prc-switcher__item-meta">
                    {isCurrent ? 'Current' : option.inactive ? STATUS_LABELS.inactive : ''}
                  </span>
                  {isCurrent ? <Check size={14} /> : null}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}

      {message || failure ? (
        <p className="prc-switcher__message" role="alert">
          {message || 'That practice could not be switched to.'}
        </p>
      ) : null}
    </div>
  )
}
