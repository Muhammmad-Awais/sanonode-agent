import { useEffect, useMemo, useRef, useState } from 'react'

import Icon from '../../../components/sn/Icon'
import { DETAIL_FIELDS, DETAIL_GROUPS } from '../patientDetailFields'
import PatientDialog from './PatientDialog'

const STYLES = `
/* Patient detail settings dialog
   Brand colour: change --pat-ds-accent if your purple differs. */
.pat-ds {
  --pat-ds-accent: #7a3fa8;
  --pat-ds-accent-soft: color-mix(in srgb, var(--pat-ds-accent) 9%, #fff);
  --pat-ds-accent-line: color-mix(in srgb, var(--pat-ds-accent) 45%, #fff);
  --pat-ds-ink: #26202e;
  --pat-ds-muted: #6b6475;
  --pat-ds-line: #e8e4ee;
  --pat-ds-surface: #faf9fc;

  color: var(--pat-ds-ink);
  display: flex;
  flex-direction: column;
}

/* ---------- sticky bar ---------- */
.pat-ds__bar {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -0.25rem;
  padding: 0.25rem 0.25rem 0.85rem;
  background: #fff;
  border-bottom: 1px solid var(--pat-ds-line);
}

.pat-ds__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
}

.pat-ds__search {
  position: relative;
  flex: 1 1 16rem;
  min-width: 0;
}

.pat-ds__search-icon {
  position: absolute;
  left: 0.85rem;
  top: 50%;
  transform: translateY(-50%);
  color: var(--pat-ds-muted);
  pointer-events: none;
}

.pat-ds__search-input {
  width: 100%;
  height: 2.5rem;
  padding: 0 2.25rem 0 2.5rem;
  font-size: 0.875rem;
  color: var(--pat-ds-ink);
  background: var(--pat-ds-surface);
  border: 1px solid var(--pat-ds-line);
  border-radius: 0.6rem;
  transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
}

.pat-ds__search-input::placeholder {
  color: #9a93a4;
}

.pat-ds__search-input:focus {
  outline: none;
  background: #fff;
  border-color: var(--pat-ds-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pat-ds-accent) 16%, transparent);
}

.pat-ds__search-clear {
  position: absolute;
  right: 0.5rem;
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  color: var(--pat-ds-muted);
  background: transparent;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}

.pat-ds__search-clear:hover {
  background: #ece8f2;
  color: var(--pat-ds-ink);
}

.pat-ds__search-clear[hidden] {
  display: none;
}

.pat-ds__actions {
  display: flex;
  gap: 0.5rem;
}

/* ---------- buttons ---------- */
.pat-ds__tool {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  height: 2.5rem;
  padding: 0 0.9rem;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  color: var(--pat-ds-accent);
  background: #fff;
  border: 1px solid var(--pat-ds-accent-line);
  border-radius: 0.6rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}

.pat-ds__tool:hover:not(:disabled) {
  background: var(--pat-ds-accent-soft);
  border-color: var(--pat-ds-accent);
}

.pat-ds__tool:focus-visible {
  outline: 2px solid var(--pat-ds-accent);
  outline-offset: 2px;
}

.pat-ds__tool:disabled {
  color: #a9a3b3;
  border-color: var(--pat-ds-line);
  background: var(--pat-ds-surface);
  cursor: not-allowed;
}

.pat-ds__tool--ghost {
  height: 2rem;
  padding: 0 0.7rem;
  color: var(--pat-ds-muted);
  border-color: transparent;
  background: transparent;
}

.pat-ds__tool--ghost:hover:not(:disabled) {
  color: var(--pat-ds-accent);
  background: var(--pat-ds-accent-soft);
  border-color: transparent;
}

/* ---------- summary row ---------- */
.pat-ds__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  margin-top: 0.75rem;
}

.pat-ds__summary-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.pat-ds__rows {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0;
  font-size: 0.8125rem;
  color: var(--pat-ds-muted);
  cursor: pointer;
}

.pat-ds__rows input {
  margin: 0;
  accent-color: var(--pat-ds-accent);
  cursor: pointer;
}

.pat-ds__count {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 0;
  font-size: 0.8125rem;
  color: var(--pat-ds-muted);
}

.pat-ds__count strong {
  color: var(--pat-ds-ink);
  font-weight: 700;
}

.pat-ds__meter {
  position: relative;
  width: 6.5rem;
  height: 0.3rem;
  overflow: hidden;
  background: #ece8f2;
  border-radius: 999px;
}

.pat-ds__meter-fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--pat-ds-accent);
  border-radius: inherit;
  transition: width 0.25s ease;
}

/* ---------- body / accordion ---------- */
.pat-ds__body {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding-top: 1rem;
}

.pat-ds__group {
  background: var(--pat-ds-surface);
  border: 1px solid var(--pat-ds-line);
  border-radius: 0.85rem;
  transition: border-color 0.15s, background 0.15s;
}

.pat-ds__group--open {
  border-color: var(--pat-ds-accent-line);
}

.pat-ds__group-head {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.2rem 0.6rem 0.2rem 0.9rem;
}

.pat-ds__group-check {
  flex: none;
  width: 1.05rem;
  height: 1.05rem;
  margin: 0;
  accent-color: var(--pat-ds-accent);
  cursor: pointer;
}

.pat-ds__group-toggle {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 0.4rem;
  font: inherit;
  font-size: 0.9375rem;
  font-weight: 700;
  text-align: left;
  color: var(--pat-ds-ink);
  background: transparent;
  border: 0;
  border-radius: 0.6rem;
  cursor: pointer;
}

.pat-ds__group-toggle:focus-visible {
  outline: 2px solid var(--pat-ds-accent);
  outline-offset: -2px;
}

.pat-ds__group-name {
  flex: 1;
  min-width: 0;
}

.pat-ds__chevron {
  flex: none;
  color: var(--pat-ds-muted);
  transition: transform 0.2s ease;
}

.pat-ds__group--open .pat-ds__chevron {
  transform: rotate(180deg);
  color: var(--pat-ds-accent);
}

.pat-ds__pill {
  flex: none;
  padding: 0.15rem 0.55rem;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--pat-ds-accent);
  background: var(--pat-ds-accent-soft);
  border-radius: 999px;
}

.pat-ds__pill--full {
  color: #fff;
  background: var(--pat-ds-accent);
}

.pat-ds__pill--empty {
  color: var(--pat-ds-muted);
  background: #ece8f2;
}

/* collapsible panel: closed panels are hidden from view and from tab order */
.pat-ds__panel {
  display: grid;
  grid-template-rows: 0fr;
  visibility: hidden;
  transition: grid-template-rows 0.22s ease, visibility 0s linear 0.22s;
}

.pat-ds__panel--open {
  grid-template-rows: 1fr;
  visibility: visible;
  transition: grid-template-rows 0.22s ease, visibility 0s;
}

.pat-ds__panel-inner {
  min-height: 0;
  overflow: hidden;
}

/* ---------- field tiles ---------- */
.pat-ds__grid {
  padding: 0.1rem 0.9rem 0.95rem;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 0.5rem;
}

.pat-ds__check {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-height: 2.6rem;
  margin: 0;
  padding: 0.5rem 0.8rem;
  font-size: 0.875rem;
  color: var(--pat-ds-ink);
  background: #fff;
  border: 1px solid var(--pat-ds-line);
  border-radius: 0.6rem;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
}

.pat-ds__check:hover {
  border-color: var(--pat-ds-accent-line);
}

.pat-ds__check:focus-within {
  border-color: var(--pat-ds-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pat-ds-accent) 16%, transparent);
}

.pat-ds__check--on {
  background: var(--pat-ds-accent-soft);
  border-color: var(--pat-ds-accent-line);
  font-weight: 600;
}

.pat-ds__check .sn-check__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pat-ds__tag {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  flex: none;
  padding: 0.12rem 0.45rem;
  font-size: 0.6875rem;
  font-weight: 600;
  color: #8a5a00;
  background: #fff4d6;
  border-radius: 999px;
}

/* ---------- empty state ---------- */
.pat-ds__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--pat-ds-muted);
  border: 1px dashed var(--pat-ds-accent-line);
  border-radius: 0.85rem;
}

.pat-ds__empty p {
  margin: 0;
  font-size: 0.875rem;
}

@media (max-width: 575.98px) {
  .pat-ds__actions {
    width: 100%;
  }
  .pat-ds__actions .pat-ds__tool {
    flex: 1;
    justify-content: center;
  }
  .pat-ds__grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pat-ds *,
  .pat-ds *::before {
    transition: none !important;
  }
}
`

export default function PatientDetailSettings({
  open,
  value,
  onApply,
  onCancel,
  patients = [],
  openIds = [],
  onApplyExpansion
}) {
  const [draft, setDraft] = useState(() => new Set(value || []))
  const [expanded, setExpanded] = useState(() => new Set(openIds || []))
  const [query, setQuery] = useState('')
  const [openGroups, setOpenGroups] = useState({})
  const searchRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    setDraft(new Set(value || []))
    setExpanded(new Set(openIds || []))
    setQuery('')
    setOpenGroups({})

    const focusTimer = setTimeout(() => searchRef.current?.focus(), 0)
    return () => clearTimeout(focusTimer)
  }, [open, value, openIds])

  const normalisedQuery = query.trim().toLowerCase()

  const visibleGroups = useMemo(
    () =>
      DETAIL_GROUPS.map(group => ({
        ...group,
        fields: DETAIL_FIELDS.filter(
          field =>
            field.group === group.key &&
            (!normalisedQuery || `${field.label} ${group.label}`.toLowerCase().includes(normalisedQuery))
        )
      })).filter(group => group.fields.length),
    [normalisedQuery]
  )

  const visibleFields = useMemo(() => visibleGroups.flatMap(group => group.fields), [visibleGroups])
  const visibleCount = visibleFields.length
  const visibleSelected = visibleFields.filter(field => draft.has(field.key)).length
  const allVisibleSelected = visibleCount > 0 && visibleSelected === visibleCount

  const totalSelected = draft.size
  const progress = DETAIL_FIELDS.length ? Math.round((totalSelected / DETAIL_FIELDS.length) * 100) : 0

  const toggle = key =>
    setDraft(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const selectAll = () =>
    setDraft(current => {
      const next = new Set(current)
      for (const field of visibleFields) next.add(field.key)
      return next
    })

  const clearAll = () =>
    setDraft(current => {
      const next = new Set(current)
      for (const field of visibleFields) next.delete(field.key)
      return next
    })

  const ordered = useMemo(
    () => DETAIL_FIELDS.filter(field => draft.has(field.key)).map(field => field.key),
    [draft]
  )

  /* ---- which patients are expanded under the results table ---- */
  const allExpanded = patients.length > 0 && patients.every(patient => expanded.has(patient.id))

  const setAllExpanded = () =>
    setExpanded(() => (allExpanded ? new Set() : new Set(patients.map(patient => patient.id))))

  /* ---- accordion: groups start collapsed; a search opens every matching group ---- */
  const searching = Boolean(normalisedQuery)
  const allGroupsOpen = DETAIL_GROUPS.length > 0 && DETAIL_GROUPS.every(group => openGroups[group.key])

  const toggleGroupOpen = key => setOpenGroups(current => ({ ...current, [key]: !current[key] }))

  const toggleAllGroups = () =>
    setOpenGroups(() =>
      allGroupsOpen ? {} : Object.fromEntries(DETAIL_GROUPS.map(group => [group.key, true]))
    )

  if (!open) return null

  return (
    <PatientDialog
      open
      title="Patient details to show"
      subtitle="Ticked fields appear under each patient, in this order. Choices reset when the page is refreshed."
      icon="settings"
      onClose={onCancel}
      closeLabel="Close settings"
      labelledBy="pat-ds-title"
      describedBy="pat-ds-text"
      width="58rem"
      footer={
        <div className="pat-dialog__foot-inner">
          <p className="pat-dialog__foot-note mb-0">
            {totalSelected
              ? `${ordered.length} ${ordered.length === 1 ? 'line' : 'lines'} will appear under each patient.`
              : 'Nothing ticked — expanded rows will say no details are selected.'}
          </p>
          <div className="pat-dialog__foot-actions">
            <button type="button" className="btn pat-dialog__btn" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="btn pat-dialog__btn pat-dialog__btn--primary"
              onClick={() => {
                onApply(ordered)
                onApplyExpansion?.([...expanded])
              }}
            >
              <Icon icon="save" size={15} />
              Save changes
            </button>
          </div>
        </div>
      }
    >
      <div className="pat-ds">
        <style>{STYLES}</style>
        {/* Sticky bar: search, bulk actions, progress */}
        <div className="pat-ds__bar">
          <div className="pat-ds__tools">
            <div className="pat-ds__search">
              <Icon icon="search" size={16} className="pat-ds__search-icon" />
              <input
                ref={searchRef}
                id="pat-ds-search"
                className="pat-ds__search-input"
                type="text"
                autoComplete="off"
                spellCheck="false"
                placeholder="Search fields"
                value={query}
                onChange={event => setQuery(event.target.value)}
                aria-label="Search fields"
              />
              <button
                type="button"
                className="pat-ds__search-clear"
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}
                aria-label="Clear the search"
                title="Clear"
                hidden={!query}
              >
                <Icon icon="x" size={14} />
              </button>
            </div>

            <div className="pat-ds__actions">
              <button
                type="button"
                className="pat-ds__tool"
                onClick={selectAll}
                disabled={allVisibleSelected || !visibleCount}
              >
                <Icon icon="check" size={14} />
                Select all
              </button>
              <button type="button" className="pat-ds__tool" onClick={clearAll} disabled={!visibleSelected}>
                <Icon icon="x" size={14} />
                Clear
              </button>
            </div>
          </div>

          <div className="pat-ds__summary">
            <div className="pat-ds__count" role="status" aria-live="polite">
              <span>
                <strong>{totalSelected}</strong> of {DETAIL_FIELDS.length} fields selected
              </span>
              <span className="pat-ds__meter" aria-hidden="true">
                <span className="pat-ds__meter-fill" style={{ width: `${progress}%` }} />
              </span>
            </div>

            <div className="pat-ds__summary-actions">
              <button
                type="button"
                className="pat-ds__tool pat-ds__tool--ghost"
                onClick={toggleAllGroups}
                disabled={searching}
                aria-pressed={allGroupsOpen}
              >
                <Icon icon={allGroupsOpen ? 'ChevronsUp' : 'ChevronsDown'} size={14} />
                {allGroupsOpen ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
          </div>
        </div>

        <div className="pat-ds__body">
          {visibleGroups.length ? (
            visibleGroups.map(group => {
              const selectedInGroup = group.fields.filter(field => draft.has(field.key)).length
              const allInGroup = selectedInGroup === group.fields.length && group.fields.length > 0
              const someInGroup = selectedInGroup > 0 && !allInGroup
              const headingId = `pat-ds-group-${group.key}`
              const panelId = `pat-ds-panel-${group.key}`
              const isOpen = searching || Boolean(openGroups[group.key])

              const toggleGroup = () =>
                setDraft(prev => {
                  const next = new Set(prev)
                  group.fields.forEach(f => (allInGroup ? next.delete(f.key) : next.add(f.key)))
                  return next
                })

              return (
                <section
                  className={`pat-ds__group${isOpen ? ' pat-ds__group--open' : ''}`}
                  key={group.key}
                  role="group"
                  aria-labelledby={headingId}
                >
                  <header className="pat-ds__group-head">
                    <input
                      type="checkbox"
                      className="pat-ds__group-check"
                      checked={allInGroup}
                      ref={el => {
                        if (el) el.indeterminate = someInGroup
                      }}
                      onChange={toggleGroup}
                      aria-label={`Select all in ${group.label}`}
                    />
                    <button
                      type="button"
                      className="pat-ds__group-toggle"
                      onClick={() => toggleGroupOpen(group.key)}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                    >
                      <span className="pat-ds__group-name" id={headingId}>
                        {group.label}
                      </span>
                      <span
                        className={`pat-ds__pill${allInGroup ? ' pat-ds__pill--full' : ''}${
                          selectedInGroup === 0 ? ' pat-ds__pill--empty' : ''
                        }`}
                      >
                        {selectedInGroup} / {group.fields.length}
                      </span>
                      <svg
                        className="pat-ds__chevron"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </header>

                  <div id={panelId} className={`pat-ds__panel${isOpen ? ' pat-ds__panel--open' : ''}`}>
                    <div className="pat-ds__panel-inner">
                      <div className="pat-ds__grid">
                        {group.fields.map(field => {
                          const id = `pat-ds-field-${field.key}`
                          const checked = draft.has(field.key)
                          return (
                            <label
                              key={field.key}
                              className={`sn-check pat-ds__check${checked ? ' pat-ds__check--on' : ''}`}
                              htmlFor={id}
                            >
                              <input
                                id={id}
                                className="sn-check__input"
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggle(field.key)}
                              />
                              <span className="sn-check__box" aria-hidden="true" />
                              <span className="sn-check__label">{field.label}</span>
                              {field.sensitive ? (
                                <span className="pat-ds__tag" title="Masked when shown">
                                  <Icon icon="shield" size={11} />
                                  Masked
                                </span>
                              ) : null}
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </section>
              )
            })
          ) : (
            <div className="pat-ds__empty">
              <Icon icon="search" size={20} />
              <p>No field matches “{query.trim()}”.</p>
              <button type="button" className="pat-ds__tool" onClick={() => setQuery('')}>
                Clear search
              </button>
            </div>
          )}
        </div>
      </div>
    </PatientDialog>
  )
}
