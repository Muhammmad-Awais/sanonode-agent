/**
 * SearchSelect.jsx — searchable dropdown with mode chips and word highlight.
 * ============================================================================
 *
 * WHY A SHARED FILE
 *
 *   Round 37 ne Referring Provider aur Assigned To ke liye search-autocomplete
 *   banaya. Round 38 kehta hai wahi control har us dropdown par ho jahan patient
 *   insurance mein dropdown hai — aur list ke andar jo word type kiya gaya hai wo
 *   highlight ho (screenshot: "za" → **za**i, QAUniqB ...).
 *
 *   Do copies rakhte to dono jagah behaviour alag ho jata. Is liye control ek hi
 *   file mein hai:
 *     - `components/PatientForm.jsx`   → Referring Provider, Assigned To
 *     - `components/InsuranceForm.jsx` → Payer, Plan, Coverage Type, Relationship,
 *                                        Coverage Profile, COB, Authorization Type
 *
 * BEHAVIOUR (jo pehle se tay tha)
 *
 *   - List API se aati hai jaisi hai waisi hi (koi fallback / koi guess nahi);
 *     typing sirf usi list par CLIENT-SIDE filter karta hai — koi naya request
 *     nahi jata.
 *   - Field ke TOP par mode chips: `All` + woh keys jo us field ki API row
 *     waqai deti hai (Name / Payer ID / Number / Username / NPI ...).
 *   - **List khud se nahi khulti** (round 39): focus/click par kuch nahi hota;
 *     sirf jab user kam az kam 3 harf type kare tab list khulti hai aur usi term
 *     par filter hoti hai. Ye wohi rule hai jo patient search par hai.
 *   - Keyboard: ↑ / ↓ / Enter (select) / Esc (band) / Tab (band).
 *   - List `document.body` par portal mein `position: fixed` — dialog ka
 *     `overflow-y: auto` body inline list ko clip kar deta hai.
 *   - patients.css chhua nahi gaya: styling `SearchSelectStyles` ke scoped rules
 *     se aati hai (jahan `patients.css` load na ho wahan bhi same look).
 */

import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'

/* Har field ke liye selectable modes. Keys = option object ki keys. */
export const AC_MODES = Object.freeze({ all: 'All' })

const escapeRegExp = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* Type kiya hua word list ke andar highlight — sab occurrences, case-insensitive
   (screenshot jaisa: "za" → zai, QAUniqB ke andar bhi). */
function Highlight({ text, term }) {
  const value = String(text ?? '')
  const needle = String(term || '').trim()
  if (!needle) return value
  let regex
  try {
    regex = new RegExp(`(${escapeRegExp(needle)})`, 'gi')
  } catch {
    return value
  }
  const parts = value.split(regex)
  if (parts.length < 2) return value
  return parts.map((part, index) =>
    part.toLowerCase() === needle.toLowerCase()
      ? <mark key={`m-${index}`} className="ac__mark">{part}</mark>
      : <span key={`p-${index}`}>{part}</span>
  )
}

/* Kis key par match karna hai — mode chip. Khaali term = kuch bhi filter nahi. */
/* Option ki saari visible text (label + details) — "All" mode isi par match karta
   hai, is liye jo list mein nazar aa raha hai (naam, @username, role, provider
   name, NPI ...) us se search ho jati hai. */
function optionText(option) {
  const hints = Array.isArray(option.hint) ? option.hint : (option.hint ? [option.hint] : [])
  return [option.label, ...hints].filter(Boolean).join(' ').toLowerCase()
}

function matchesMode(option, term, mode) {
  if (!term) return true
  if (mode === 'npi') return String(option.npi || '').toLowerCase().includes(term)
  if (mode === 'payerId') return String(option.payerId || '').toLowerCase().includes(term)
  if (mode === 'userName') return String(option.userName || '').toLowerCase().includes(term)
  if (mode === 'number') return String(option.number ?? option.value ?? '').toLowerCase().includes(term)
  if (mode === 'id') return String(option.id ?? option.value ?? '').toLowerCase().includes(term)
  return optionText(option).includes(term)
}

export function SearchSelect({
  /* `value` = selected ka label (field ke andar dikhta hai); `displayValue` optional
     — jab diya ho to field ke andar wohi dikhta hai (e.g. multi-select chips ke liye
     khaali), warna `value`. */
  id, value = '', displayValue = null, disabled = false, loading = false, placeholder = '',
  options = [], modes = null, mode = 'all', onModeChange = null,
  onSelect, onBlur, emptyText = 'No matches', minChars = 3
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const [rect, setRect] = useState(null)
  /* Mode menu: chips pehle field ke UPAR ek row thi — us row ki height ki wajah se
     us column ke inputs baqi rows se ~20px neeche ho jate thay ("field opper nechay").
     Ab current mode ek chhoti pill hai control ke ANDAR; click par mode list khulti hai.
     Height bilkul normal control jaisi rehti hai. */
  const [modeMenu, setModeMenu] = useState(false)
  const [modeRect, setModeRect] = useState(null)
  /* Round 50 — mode menu ka "List" option: poori list bina kuch type kiye khulti hai
     (All / Name / NPI ... ke sath). `browse` sirf isi soorat mein true hota hai;
     focus/click par list phir bhi khud se nahi khulti (round 39 ka rule barqarar). */
  const [browse, setBrowse] = useState(false)
  const hostRef = useRef(null)
  const listRef = useRef(null)
  const menuId = `${id}-menu`

  const place = () => {
    const el = hostRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    setRect({ left: box.left, top: box.bottom + 2, width: box.width })
  }

  useEffect(() => {
    if (!open) return undefined
    place()
    const onDocDown = event => {
      const menu = document.getElementById(menuId)
      if (hostRef.current?.contains(event.target) || menu?.contains(event.target)) return
      setOpen(false)
    }
    const onKey = event => { if (event.key === 'Escape') setOpen(false) }
    const onMove = () => place()
    document.addEventListener('mousedown', onDocDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDocDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, menuId])

  const term = query.trim().toLowerCase()
  /* 3 harf se kam par list nahi khulti — na focus par, na click par. Sirf tab jab
     user ne mode menu se "List" chuna ho (browse). */
  const ready = browse || term.length >= minChars
  const shown = useMemo(
    () => (ready ? options.filter(option => matchesMode(option, term, mode)) : []),
    [options, term, mode, ready]
  )

  /* `disabled` options list mein dikhte hain (e.g. "Already assigned") magar
     select nahi ho sakte. Keyboard nav aur Enter in ko skip karte hain. */
  const firstEnabled = useMemo(() => shown.findIndex(option => !option.disabled), [shown])
  useEffect(() => { setActive(firstEnabled) }, [term, mode, shown.length, firstEnabled])

  /* Query chhoti ho jaye to list band (aur koi purani list nahi dikhti). */
  useEffect(() => { if (!ready) setOpen(false) }, [ready])
  useEffect(() => { if (!open) setBrowse(false) }, [open])
  useEffect(() => { if (!modeMenu) return undefined
    const close = () => setModeMenu(false)
    document.addEventListener('mousedown', close)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [modeMenu])

  const commit = option => {
    if (!option) return
    setQuery('')
    setOpen(false)
    onSelect?.(option.value, option)
  }

  /* Selected value hatao. `onSelect(option.value, option)` ka wohi contract hai
     jo commit use karta hai — form ke changeField ke liye khaali value = clear
     (patient form ke update mein touched key hi clear karti hai). */
  const clearValue = () => {
    setQuery('')
    setOpen(false)
    onSelect?.('', { value: '', label: '' })
  }

  const onKeyDown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!ready) { setOpen(false); return }
      if (!open) { setOpen(true); return }
      if (!shown.length || firstEnabled < 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      let next = active
      for (let guard = 0; guard < shown.length; guard += 1) {
        next = (next + step + shown.length) % shown.length
        if (!shown[next]?.disabled) break
      }
      setActive(next)
      listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (open && shown.length) {
        const pick = shown[active] && !shown[active].disabled ? shown[active] : shown[firstEnabled]
        if (pick && !pick.disabled) commit(pick)
      }
      return
    }
    /* Backspace: pehle typed text mit-ta hai (native), text khatam ho to
       SELECTED value clear hoti hai — warna field "backspace hi nahi hota" lagti thi. */
    if (event.key === 'Backspace' && !query && (displayValue ?? value)) {
      event.preventDefault()
      clearValue()
      return
    }
    if (event.key === 'Escape') { setQuery(''); setOpen(false); return }
    if (event.key === 'Tab') setOpen(false)
  }

  return (
    <div className="ac" ref={hostRef}>
      <div className={`ac__control${open ? ' ac__control--open' : ''}${disabled ? ' ac__control--disabled' : ''}`}>
        {modes ? (
          <button
            type="button"
            className={`ac__mode${modeMenu ? ' ac__mode--open' : ''}`}
            aria-label={`Search by ${modes[mode] || 'All'} — change`}
            aria-haspopup="listbox"
            aria-expanded={modeMenu}
            title={`Search by: ${modes[mode] || 'All'}`}
            disabled={disabled}
            onMouseDown={event => event.preventDefault()}
            onClick={event => {
              const box = event.currentTarget.getBoundingClientRect()
              setModeRect({ left: box.left, top: box.bottom + 2, width: 132 })
              setModeMenu(!modeMenu)
            }}
          >
            <span className="ac__mode-text">{modes[mode] || 'All'}</span>
            <span className="ac__mode-caret" aria-hidden="true" />
          </button>
        ) : null}
        <input
          id={id}
          type="text"
          className="ac__input"
          role="combobox"
          aria-expanded={open}
          aria-controls={menuId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          placeholder={loading ? 'Loading…' : (placeholder || `Type at least ${minChars} letters…`)}
          /* Jo type kiya wo HAMESHA dikhe. Pehle `open` false hone par input
             wapas `value` (selected label) dikha raha tha, is liye 1–2 harf
             type karte hi ghayab ho jate thay aur field "lock" lagti thi. */
          value={query || (open ? '' : (displayValue ?? value ?? ''))}
          /* Focus/click par list NAHI khulti — user pehle type karta hai. */
          onChange={event => {
            const next = event.target.value
            setBrowse(false)
            setQuery(next)
            setOpen(!disabled && next.trim().length >= minChars)
          }}
          /* Field mein selected naam likha hota hai — focus par poora text select
             ho jata hai, is liye type karte hi purana naam replace hota hai
             (aisa hi native select/react-select karta hai). */
          onFocus={event => { if (!open) event.target.select?.() }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            /* Bina select kiye bahar nikalna = search cancel (label wapas). */
            setQuery('')
            setOpen(false)
            onBlur?.()
          }}
        />
        {(displayValue ?? value) && !disabled ? (
          <button
            type="button"
            className="ac__clear"
            tabIndex={-1}
            aria-label="Clear selection"
            title="Clear"
            onMouseDown={event => event.preventDefault()}
            onClick={clearValue}
          >
            ×
          </button>
        ) : null}
        <button
          type="button"
          className="ac__toggle"
          tabIndex={-1}
          aria-label={open ? 'Close list' : 'Focus search'}
          disabled={disabled}
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            if (open) { setOpen(false); setQuery(''); setBrowse(false); return }
            /* Arrow = poori list (isi tarah "List" option bhi karta hai). */
            document.getElementById(id)?.focus?.()
            setBrowse(true)
            setOpen(true)
            place()
          }}
        >
          <span className="ac__chevron" aria-hidden="true" />
        </button>
      </div>
      {/* Chhota hint: list tab khulti hai jab 3 harf type ho jayein (auto-open nahi). */}
      <div className="ac__help" aria-live="polite">
        {(!value || open) && term && !ready
          ? `Type ${minChars - term.length} more letter${minChars - term.length === 1 ? '' : 's'} to search`
          : ''}
      </div>
      {modeMenu && modes ? createPortal(
        <div
          className="ac__mode-menu"
          role="listbox"
          aria-label="Search by"
          style={{
            position: 'fixed',
            left: modeRect ? `${modeRect.left}px` : '-9999px',
            top: modeRect ? `${modeRect.top}px` : '-9999px',
            minWidth: modeRect ? `${modeRect.width}px` : undefined,
            zIndex: 1086
          }}
          onMouseDown={event => event.stopPropagation()}
        >
          {/* "List" — poori list yahin se khul jati hai (bina type kiye) */}
          <button
            type="button"
            role="option"
            className="ac__mode-option ac__mode-option--list"
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              setModeMenu(false)
              setQuery('')
              setBrowse(true)
              setOpen(true)
              requestAnimationFrame?.(() => place())
            }}
          >
            List <span className="ac__mode-option-hint">— saare options</span>
          </button>
          <div className="ac__mode-sep" role="separator" />
          {Object.keys(modes).map(key => (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={mode === key}
              aria-pressed={mode === key}
              className={`ac__mode-option${mode === key ? ' ac__mode-option--on' : ''}`}
              onMouseDown={event => event.preventDefault()}
              onClick={() => { onModeChange?.(key); setQuery(''); setOpen(false); setBrowse(false); setModeMenu(false) }}
            >
              {modes[key]}
            </button>
          ))}
        </div>,
        document.body
      ) : null}
      {open && ready ? createPortal(
        <div
          id={menuId}
          ref={listRef}
          className="ac__menu"
          role="listbox"
          style={{
            position: 'fixed',
            left: rect ? `${rect.left}px` : '-9999px',
            top: rect ? `${rect.top}px` : '-9999px',
            width: rect ? `${rect.width}px` : undefined,
            zIndex: 1085
          }}
        >
          {shown.length ? shown.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              data-index={index}
              aria-selected={index === active && !option.disabled}
              aria-disabled={option.disabled ? 'true' : undefined}
              className={`ac__option${index === active && !option.disabled ? ' ac__option--active' : ''}${option.disabled ? ' ac__option--disabled' : ''}`}
              onMouseDown={event => event.preventDefault()}
              onMouseEnter={() => { if (!option.disabled) setActive(index) }}
              onClick={() => { if (!option.disabled) commit(option) }}
            >
              <span className="ac__label">
                <Highlight text={option.label} term={term} />
              </span>
              {/* API jo de rahi hai wohi extra details (NPI, specialty, username,
                  payer id, plan) — koi value invent nahi hoti. `hint` string ya
                  array dono chalte hain. */}
              {(Array.isArray(option.hint) ? option.hint : (option.hint ? [option.hint] : []))
                .filter(Boolean)
                .map((hint, hintIndex) => (
                  <span className="ac__hint" key={`h-${hintIndex}`}>
                    {hintIndex > 0 ? <span className="ac__hint-sep">·</span> : null}
                    <Highlight text={hint} term={term} />
                  </span>
                ))}
            </button>
          )) : (
            /* `\n` wala multi-line text (debug) line-by-line render hota hai. */
            <div className="ac__empty">
              {loading ? 'Loading…' : String(emptyText || '').split('\n').map((line, lineIndex) => (
                line ? <div key={`e-${lineIndex}`} className={lineIndex === 0 ? undefined : 'ac__empty-detail'}>{line}</div> : <div key={`e-${lineIndex}`} style={{ height: 4 }} />
              ))}
            </div>
          )}
        </div>,
        document.body
      ) : null}
    </div>
  )
}

/* Control ka look. patients.css ko haath nahi lagaya gaya — ye scoped rules hain,
   aur inline <style> har form ke andar render hota hai (jahan patients.css load
   na ho wahan bhi same look rehta hai). */
export function SearchSelectStyles() {
  return (
    <style>{`
      /* Control ka look patient module ke baqi controls (input.form-control /
         react-select) ke bilkul jaisa: wohi height, border, radius, surface aur
         focus ring — variables patients.css se aate hain, aur jahan woh load na
         ho wahan fallback wohi values hain. patients.css chhua nahi gaya. */
      .ac { position: relative; display: flex; flex-direction: column; }
      /* Mode pill — control ke ANDAR, is liye field ki height normal control jaisi. */
      .ac__mode { flex: 0 0 auto; display: inline-flex; align-items: center; gap: .25rem; height: 1.4rem; margin-left: .5rem; padding: 0 .45rem; border: 1px solid var(--patient-control-border, #d8d4cb); border-radius: 999px; background: #fff; color: var(--patient-muted-color, #6b7280); font-size: .68rem; font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease; }
      .ac__mode:hover:not(:disabled), .ac__mode--open { border-color: var(--patient-control-focus, #b64b20); color: var(--patient-label-color, #263a35); }
      .ac__mode:disabled { opacity: .55; cursor: not-allowed; }
      .ac__mode-caret { width: .32rem; height: .32rem; border-right: 1.3px solid currentColor; border-bottom: 1.3px solid currentColor; transform: rotate(45deg) translateY(-1px); }
      .ac__mode-menu { background: var(--patient-control-surface, #fffefc); border: 1px solid var(--patient-control-border, #d8d4cb); border-radius: .6rem; box-shadow: 0 .5rem 1rem rgba(0,0,0,.15); padding: .25rem 0; }
      .ac__mode-option { display: block; width: 100%; text-align: left; border: 0; background: transparent; padding: .3rem .7rem; font-size: .8rem; color: var(--patient-label-color, #263a35); }
      .ac__mode-option:hover { background: #f3ede2; }
      .ac__mode-option--on { color: var(--patient-control-danger, #b83a32); font-weight: 600; }
      .ac__mode-option--list { font-weight: 600; }
      .ac__mode-option-hint { font-weight: 400; color: var(--patient-muted-color, #6b7280); font-size: .72rem; }
      .ac__mode-sep { height: 1px; margin: .25rem 0; background: var(--patient-control-border, #d8d4cb); }
      .ac__control { display: flex; align-items: center; min-height: var(--patient-control-height, 2.55rem); padding: 0; background: var(--patient-control-surface, #fffefc); border: 1px solid var(--patient-control-border, #d8d4cb); border-radius: 0.6rem; transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease; }
      /* hover sirf tab jab na open ho na focus — warna open/focus ka ring hover se dab jata tha */
      .ac__control:hover:not(.ac__control--disabled):not(.ac__control--open):not(:focus-within) { border-color: var(--patient-control-hover, #bdb8ae); }
      .ac__control--open, .ac__control:focus-within { border-color: var(--patient-control-focus, #b64b20); box-shadow: 0 0 0 0.2rem rgba(182, 75, 32, 0.12); }
      .ac__control--disabled { background: var(--patient-control-disabled, #f5f3ef); }
      .ac__input { flex: 1 1 auto; min-width: 0; height: calc(var(--patient-control-height, 2.55rem) - 2px); border: 0; border-radius: inherit; background: transparent; padding: 0.5rem 0.75rem; font-size: 0.875rem; line-height: 1.35; color: var(--patient-label-color, #263a35); outline: none; }
      .ac__input::placeholder { color: #9aa0a6; opacity: 1; }
      .ac__input:disabled { color: var(--patient-muted-color, #6b7280); background: transparent; }
      .ac__clear { flex: 0 0 auto; display: flex; align-items: center; justify-content: center; width: 1.4rem; height: 1.4rem; margin-right: .1rem; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--patient-muted-color, #6b7280); font-size: 1rem; line-height: 1; cursor: pointer; }
      .ac__clear:hover { color: var(--patient-control-danger, #b83a32); }
      .ac__toggle { flex: 0 0 auto; display: flex; align-items: center; justify-content: center; width: 2rem; height: 100%; padding: 0; border: 0; background: transparent; cursor: pointer; }
      .ac__toggle:disabled { opacity: .5; cursor: not-allowed; }
      .ac__chevron { width: .45rem; height: .45rem; border-right: 1.5px solid var(--patient-muted-color, #6b7280); border-bottom: 1.5px solid var(--patient-muted-color, #6b7280); transform: rotate(45deg) translateY(-2px); }
      .ac__menu { background: var(--patient-control-surface, #fffefc); border: 1px solid var(--patient-control-border, #d8d4cb); border-radius: .6rem; box-shadow: 0 .5rem 1rem rgba(0,0,0,.15); max-height: 16rem; overflow-y: auto; padding: .25rem 0; }
      .ac__option { display: flex; align-items: baseline; gap: .35rem; flex-wrap: wrap; width: 100%; text-align: left; border: 0; background: transparent; padding: .4rem .75rem; font-size: .95rem; color: #212529; }
      /* Highlight bhi patient module ke warm tones mein (pehle Bootstrap blue). */
      .ac__option--active { background: #f3ede2; color: var(--patient-label-color, #263a35); }
      .ac__option--active .ac__label { color: var(--patient-control-danger, #b83a32); }
      .ac__option--active .ac__hint { color: var(--patient-muted-color, #6b7280); }
      .ac__option--disabled { cursor: not-allowed; color: #6c757d; }
      .ac__option--disabled .ac__label { font-weight: 400; }
      .ac__option--disabled:hover { background: transparent; }
      .ac__label { min-width: 0; font-weight: 500; }
      .ac__hint-sep { margin: 0 .35rem; opacity: .6; }
      .ac__hint { font-size: .8rem; color: #6c757d; }
      .ac__mark { background: #ffe066; color: #212529; padding: 0 1px; border-radius: 2px; }
      .ac__empty { padding: .5rem .75rem; font-size: .9rem; color: var(--patient-muted-color, #6b7280); }
      .ac__empty-detail { font-size: .74rem; line-height: 1.45; color: var(--patient-muted-color, #6b7280); font-variant-numeric: tabular-nums; }
      .ac__help { font-size: .72rem; line-height: 1.3; color: var(--patient-muted-color, #6b7280); min-height: 0; margin-top: 2px; }
      .ac__help:empty { display: none; }
    `}</style>
  )
}
