import { useState } from 'react'
import { Eye, EyeOff } from 'react-feather'

export default function SecretField({ field, value = '', error, onChange, disabled }) {
  const [revealed, setRevealed] = useState(false)
  const id = `sn-${field.name}`
  const errorId = `${id}-error`
  const helpId = `${id}-help`

  return (
    <div className="sn-field">
      <label htmlFor={id} className="sn-field__label">
        {field.label}
      </label>

      <div className="input-group">
        <input
          id={id}
          name={field.name}
          type={revealed ? 'text' : 'password'}
          className={`form-control${error ? ' is-invalid' : ''}`}
          value={value}
          onChange={event => onChange(field.name, event.target.value)}
          disabled={disabled}
          maxLength={field.maxLength || 200}
          autoComplete="new-password"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errorId : '', field.help ? helpId : ''].filter(Boolean).join(' ') || undefined}
        />
        <button
          type="button"
          className="btn btn-outline-light"
          onClick={() => setRevealed(current => !current)}
          aria-pressed={revealed}
          aria-label={revealed ? `Hide ${field.label}` : `Show ${field.label}`}
          title={revealed ? 'Hide' : 'Show'}
          disabled={disabled}
        >
          {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>

      {field.help ? <p id={helpId} className="sn-field__help">{field.help}</p> : null}
      {error ? <p id={errorId} className="sn-field__error">{error}</p> : null}
    </div>
  )
}
