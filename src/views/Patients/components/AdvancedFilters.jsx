import { useState } from 'react'
import { createPortal } from 'react-dom'

import { ConfirmDialog, Field, Icon, Pill, Select } from '../../../components/sn'
import {
  CONJUNCTIONS,
  RULE_FIELDS,
  STATUS_OPTIONS,
  completeRules,
  emptyRule,
  operatorOf,
  operatorsFor,
  withField,
  withOperator
} from '../filterRules'

/**
 * AdvancedFilters — the inline rule builder under the quick fields (option B).
 *
 *   AND/OR ▾ | Field ▾ | Condition ▾ | Value … | 🗑
 *
 * Each rule after the first carries its own AND / OR dropdown (AND binds
 * tighter than OR). Owns nothing: `rules`, `open` and the saved list are state in the
 * page; this component only renders and reports changes. Everything is built
 * from the shared form layer so it looks like the rest of the module.
 */
export default function AdvancedFilters({
  rules,
  onRulesChange,
  open,
  onToggle,
  providers = [],
  savedFilters = [],
  selectedSavedId = '',
  onLoadSaved,
  onSaveAs,
  onUpdateSaved,
  onDeleteSaved,
  disabled = false
}) {
  const [saveName, setSaveName] = useState('')
  const [naming, setNaming] = useState(false)
  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [draftRule, setDraftRule] = useState(() => emptyRule())

  const activeCount = completeRules(rules).length
  const fieldOptions = RULE_FIELDS.map(field => ({ value: field.key, label: field.label }))
  const providerOptions = (providers || []).map(provider => ({ value: String(provider.id), label: provider.name }))
  const savedOptions = savedFilters.map(item => ({ value: item.id, label: item.name }))
  const selectedSaved = savedFilters.find(item => item.id === selectedSavedId) || null

  const update = (id, patch) => onRulesChange(rules.map(rule => (rule.id === id ? { ...rule, ...patch } : rule)))
  const replace = (id, next) => onRulesChange(rules.map(rule => (rule.id === id ? next : rule)))
  const remove = id => onRulesChange(rules.filter(rule => rule.id !== id))
  const add = () => onRulesChange([...rules, emptyRule(RULE_FIELDS[1].key)])

  const renderValue = rule => {
    const op = operatorOf(rule)
    const field = RULE_FIELDS.find(item => item.key === rule.field)
    if (!op || !field || op.arity === 0) return <div className="pat-adv__value" aria-hidden="true" />

    const common = { idPrefix: `pat-rule-${rule.id}-`, disabled, guard: false }

    if (field.type === 'provider') {
      return (
        <div className="pat-adv__value">
          <Select
            id={`pat-rule-${rule.id}-value`}
            name="value"
            options={providerOptions}
            value={Array.isArray(rule.value) ? rule.value : []}
            onChange={value => update(rule.id, { value: Array.isArray(value) ? value : value ? [value] : [] })}
            isMulti
            isClearable
            placeholder="Choose providers…"
            disabled={disabled}
            aria-label="Providers"
          />
        </div>
      )
    }

    if (field.type === 'status') {
      return (
        <div className="pat-adv__value">
          <Field {...common} name="value" label="Status" type="select" options={STATUS_OPTIONS} isSearchable={false} isClearable={false} value={rule.value} onChange={value => update(rule.id, { value })} />
        </div>
      )
    }

    const type = field.type === 'date' ? 'date' : field.type === 'number' ? 'text' : field.type === 'phone' ? 'tel' : 'text'
    const mask = field.type === 'number' ? 'digits' : undefined
    const placeholder = field.type === 'number' ? 'e.g. 1024' : field.type === 'text' ? 'Type a value' : undefined

    return (
      <div className="pat-adv__value">
        <Field {...common} name="value" label={op.arity === 2 ? 'From' : 'Value'} type={type} mask={mask} placeholder={placeholder} maxLength={60} value={rule.value} onChange={value => update(rule.id, { value })} />
        {op.arity === 2 ? (
          <>
            <span className="pat-adv__and" aria-hidden="true">and</span>
            <Field {...common} name="value2" label="To" type={type} mask={mask} placeholder={placeholder} maxLength={60} value={rule.value2} onChange={value2 => update(rule.id, { value2 })} />
          </>
        ) : null}
      </div>
    )
  }

  return (
    <section className="pat-adv" aria-labelledby="pat-adv-title">
      <header className="pat-adv__head">
        <button type="button" className="pat-adv__toggle" id="pat-adv-title" aria-expanded={open} aria-controls="pat-adv-panel" onClick={onToggle}>
          <Icon icon="filter" size={15} />
          <span>Advanced filters</span>
          {activeCount ? <Pill tone="ok">{activeCount} active</Pill> : null}
          <Icon icon={open ? 'chevronUp' : 'chevronDown'} size={15} className="pat-adv__chev" />
        </button>

      </header>

      <div className="pat-adv__panel" id="pat-adv-panel" hidden={!open}>
        {rules.length === 0 ? (
          <p className="pat-adv__empty">No rules yet. Add one to narrow the list by any column.</p>
        ) : (
          <ol className="pat-adv__rows">
            {rules.map((rule, index) => {
              const fieldLabel = RULE_FIELDS.find(f => f.key === rule.field || f.value === rule.field)?.label || rule.field
              const opLabel = operatorsFor(rule.field).find(o => o.value === rule.op || o.value === rule.operator)?.label || rule.op || rule.operator
              return (
                <li className="d-flex align-items-center justify-content-between gap-2 p-2 mb-1 border rounded-2 bg-light-subtle small" key={rule.id}>
                  <div className="text-truncate">
                    <span className="text-muted me-1">{index === 0 ? "Where" : (rule.conj || rule.conjunction || "AND").toUpperCase()}</span>
                    <strong>{fieldLabel}</strong>
                    <span className="mx-1 text-muted">{opLabel}</span>
                    {rule.value ? <span>&ldquo;{rule.value}&rdquo;</span> : null}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-link text-danger p-0 text-decoration-none flex-shrink-0"
                    onClick={() => remove(rule.id)}
                    aria-label="Remove rule"
                    title="Remove rule"
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ol>
        )}

        <div className="pat-adv__foot">
          <button
            type="button"
            className="btn btn-outline-light d-flex align-items-center gap-2"
            onClick={() => {
              setDraftRule(emptyRule())
              setRuleModalOpen(true)
            }}
            disabled={disabled}
          >
            <Icon icon="plus" size={14} />
            Add rule
          </button>

          <div className="pat-adv__saved">
            <span className="pat-adv__saved-label" title="Saved filters are kept only while this page is open">Saved · session only</span>
            <div className="pat-adv__saved-select">
              <Select
                id="pat-adv-saved"
                name="saved"
                options={savedOptions}
                value={selectedSavedId}
                onChange={value => onLoadSaved?.(value || '')}
                isClearable
                placeholder={savedOptions.length ? 'Choose a saved filter…' : 'No saved filters yet'}
                disabled={disabled || savedOptions.length === 0}
                aria-label="Saved filters"
              />
            </div>

            {naming ? (
              <form
                className="pat-adv__name"
                onSubmit={event => {
                  event.preventDefault()
                  const name = saveName.trim()
                  if (!name) return
                  onSaveAs?.(name)
                  setSaveName('')
                  setNaming(false)
                }}
              >
                <input className="form-control" aria-label="Filter name" placeholder="Filter name" maxLength={60} value={saveName} onChange={event => setSaveName(event.target.value)} autoFocus />
                <button type="submit" className="btn btn-primary" disabled={!saveName.trim()}>
                  Save
                </button>
                <button type="button" className="btn btn-outline-light" onClick={() => setNaming(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <>
                {selectedSaved ? (
                  <>
                    <button type="button" className="btn btn-outline-light" onClick={() => onUpdateSaved?.(selectedSaved.id)} disabled={disabled || activeCount === 0} title="Overwrite this saved filter with the current rules">
                      Update
                    </button>
                    <button type="button" className="btn btn-icon" onClick={() => onDeleteSaved?.(selectedSaved.id)} aria-label={`Delete saved filter ${selectedSaved.name}`} title="Delete saved filter" disabled={disabled}>
                      <Icon icon="trash" size={15} />
                    </button>
                  </>
                ) : null}
                <button type="button" className="btn btn-outline-light" onClick={() => setNaming(true)} disabled={disabled || activeCount === 0}>
                  Save as…
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {ruleModalOpen && createPortal(
        <div
          className="modal d-block"
          tabIndex={-1}
          role="dialog"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)', zIndex: 2000 }}
        >
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title fs-6 fw-semibold">Add Filter Rule</h5>
                <button type="button" className="btn-close" onClick={() => setRuleModalOpen(false)} aria-label="Close" />
              </div>
              <div className="modal-body d-flex flex-column gap-3">
                {rules.length > 0 && (
                  <div>
                    <label className="form-label small fw-medium mb-1">Combine with</label>
                    <select
                      className="form-select form-select-sm"
                      value={draftRule.conjunction || 'AND'}
                      onChange={e => setDraftRule(prev => ({ ...prev, conjunction: e.target.value }))}
                    >
                      {CONJUNCTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label className="form-label small fw-medium mb-1">Field</label>
                  <select
                    className="form-select form-select-sm"
                    value={draftRule.field}
                    onChange={e => setDraftRule(prev => withField(prev, e.target.value))}
                  >
                    {RULE_FIELDS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label small fw-medium mb-1">Condition</label>
                  <select
                    className="form-select form-select-sm"
                    value={draftRule.op || draftRule.operator || ''}
                    onChange={e => setDraftRule(prev => withOperator(prev, e.target.value))}
                  >
                    {(operatorsFor(draftRule.field).length
                      ? operatorsFor(draftRule.field)
                      : [
                          { value: 'eq', label: 'Equal' },
                          { value: 'neq', label: 'Not Equal' },
                          { value: 'contains', label: 'Contains' },
                          { value: 'not_contains', label: 'Not Contains' }
                        ]
                    ).map(op => (
                      <option key={op.value} value={op.value}>{op.label}</option>
                    ))}
                  </select>
                </div>
                {operatorOf(draftRule.field, draftRule.operator)?.needsValue !== false && (
                  <div>
                    <label className="form-label small fw-medium mb-1">Value</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Type a value"
                      value={draftRule.value || ''}
                      onChange={e => setDraftRule(prev => ({ ...prev, value: e.target.value }))}
                    />
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setRuleModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onRulesChange([...rules, draftRule])
                    setRuleModalOpen(false)
                  }}
                >
                  Add Rule
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  )
}
