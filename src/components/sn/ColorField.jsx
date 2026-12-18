import { useEffect, useState } from 'react'

import Icon from './Icon'
import { isHex, normalizeHex } from '../../theme/themeTokens'
import './sn-ui.css'

/**
 * ColorField — the Patients field look, for a colour:
 *   label · [swatch picker] [#hex text]  · error lane
 * Emits a normalised 6-digit hex, or '' while the text is not a colour yet.
 */
export default function ColorField({ id, label, hint, value, onChange, disabled, error, defaultValue }) {
  const [text, setText] = useState(value || '')
  useEffect(() => setText(value || ''), [value])

  const invalid = Boolean(error) || (text !== '' && !isHex(text.startsWith('#') ? text : `#${text}`))
  const commit = raw => {
    setText(raw)
    const clean = normalizeHex(raw)
    if (clean) onChange(clean)
  }

  return (
    <div className={`sn-ui sn-field sn-color${invalid ? ' sn-field--invalid' : ''}`}>
      <label className="sn-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="sn-color__row">
        <span className="sn-color__swatch" style={{ background: normalizeHex(text) || '#ffffff' }}>
          <input id={`${id}-picker`} type="color" className="sn-color__picker" value={normalizeHex(text) || '#ffffff'} onChange={event => commit(event.target.value)} disabled={disabled} aria-label={`${label} colour picker`} />
        </span>
        <input id={id} className="form-control sn-color__hex" type="text" inputMode="text" autoComplete="off" spellCheck="false" maxLength={7} value={text} onChange={event => commit(event.target.value)} onBlur={() => setText(normalizeHex(text) || value || '')} placeholder="#000000" disabled={disabled} aria-invalid={invalid ? 'true' : undefined} aria-describedby={hint ? `${id}-hint` : undefined} />
        {defaultValue && normalizeHex(text) !== defaultValue ? (
          <button type="button" className="btn btn-icon sn-color__reset" onClick={() => commit(defaultValue)} disabled={disabled} title="Back to default" aria-label={`Reset ${label} to default`}>
            <Icon icon="refresh" size={13} />
          </button>
        ) : null}
      </div>
      {hint ? (
        <span id={`${id}-hint`} className="visually-hidden">
          {hint}
        </span>
      ) : null}
      {invalid ? (
        <p className="sn-field__error" role="alert">
          <Icon icon="alert" size={11} />
          <span>{error || 'Enter a colour like #d6531b.'}</span>
        </p>
      ) : null}
    </div>
  )
}
