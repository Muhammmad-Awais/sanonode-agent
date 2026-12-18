import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, X } from 'react-feather'
import { Button } from 'react-bootstrap'

import { Alert, ConfirmDialog, Field, FormGrid, Pill } from '../../../components/sn'
import HkBadge from '../../../components/@hk-badge/@hk-badge'
import HkDataTable from '../../../components/@hk-data-table'
import HkTooltip from '../../../components/@hk-tooltip/HkTooltip'
import PrimaryCell from '../../../components/sn/PrimaryCell'
import { getErrorMessage, notify } from '../../../utils/notifications'
import { insuranceApi } from '../insuranceApi'

const ROWS_PER_PAGE = 8

const dash = value =>
  value === '' || value === null || value === undefined ? '—' : value

const ruleKeys = {
  /* Prefix key: every search term for one plan, so a save or delete refreshes
     the list whatever the current Rule Name search is. */
  all: insuranceId => ['insurance', 'billingRules', Number(insuranceId) || 0],
  list: (insuranceId, ruleName = '') => [...ruleKeys.all(insuranceId), ruleName],
}

const RULE_FIELDS = [
  { name: 'ruleName', label: 'Rule Name', type: 'text', required: true, maxLength: 200, half: true },
  { name: 'cptCode', label: 'CPT Code', type: 'text', required: true, maxLength: 10, half: true },
  { name: 'ruleType', label: 'Rule Type', type: 'text', maxLength: 60, half: true },
  { name: 'description', label: 'Description', type: 'textarea', rows: 1, maxLength: 1000, wide: true },
  { name: 'mod1', label: 'Modifier 1', type: 'text', maxLength: 2, half: true },
  { name: 'mod2', label: 'Modifier 2', type: 'text', maxLength: 2, half: true },
  { name: 'mod3', label: 'Modifier 3', type: 'text', maxLength: 2, half: true },
  { name: 'mod4', label: 'Modifier 4', type: 'text', maxLength: 2, half: true },
  { name: 'icd', label: 'ICD', type: 'text', maxLength: 10, half: true },
  { name: 'drugcode', label: 'Drug Code', type: 'text', maxLength: 10, half: true },
  { name: 'units', label: 'Units', type: 'number', min: 0, step: 1, half: true },
]

const emptyRule = ({ insuranceId, practiceId, createdBy, updatedBy }) => ({
  id: 0,
  practiceId: Number(practiceId) || 0,
  insuranceId: Number(insuranceId) || 0,
  cptCode: '',
  ruleName: '',
  description: '',
  isdeleted: false,
  mod1: '',
  mod2: '',
  mod3: '',
  mod4: '',
  inActive: false,
  isauthorizationrequired: false,
  units: 0,
  icd: '',
  drugcode: '',
  createdDate: '',
  updatedDate: '',
  createdBy: createdBy || '',
  updatedBy: updatedBy || '',
  ruleType: '',
})

const textValue = value => String(value ?? '')

/* Field ids match the ones Field renders, so an invalid field can be focused. */
const RULE_FIELD_PREFIX = 'ins-rule-field-'

/* The API names fields in its own casing (CPTCode, RuleName, …). Normalise the
   key and map it onto the field that owns the message. */
const API_FIELD_ALIASES = {
  rulename: 'ruleName',
  cptcode: 'cptCode',
  ruletype: 'ruleType',
  mod1: 'mod1',
  mod2: 'mod2',
  mod3: 'mod3',
  mod4: 'mod4',
  icd: 'icd',
  drugcode: 'drugcode',
  units: 'units',
  description: 'description',
  inactive: 'inActive',
  isauthorizationrequired: 'isauthorizationrequired',
}

function apiFieldErrorsFor(error) {
  const source = error?.errors
  const fields = {}
  const rest = []
  if (!source || typeof source !== 'object') return { fields, rest }

  for (const [key, value] of Object.entries(source)) {
    const message = Array.isArray(value)
      ? value.filter(entry => entry != null && String(entry).trim()).join(' ')
      : String(value ?? '').trim()
    if (!message) continue

    const name = API_FIELD_ALIASES[String(key).replace(/[^A-Za-z0-9]/g, '').toLowerCase()]
    if (name) fields[name] = message
    else rest.push(message)
  }
  return { fields, rest }
}

/**
 * A server sentence with no field map, e.g.
 * "Maximum 5 entries allowed for the same CPT Code against one Insurance."
 * If it names a field we know, that is the field to put it under; otherwise the
 * message has no home and is shown on its own.
 */
const MESSAGE_FIELD_HINTS = [
  [/rule\s*name/i, 'ruleName'],
  [/cpt/i, 'cptCode'],
  [/rule\s*type/i, 'ruleType'],
  [/description/i, 'description'],
  [/modifier\s*1|\bmod1\b/i, 'mod1'],
  [/modifier\s*2|\bmod2\b/i, 'mod2'],
  [/modifier\s*3|\bmod3\b/i, 'mod3'],
  [/modifier\s*4|\bmod4\b/i, 'mod4'],
  [/\bicd\b/i, 'icd'],
  [/drug/i, 'drugcode'],
  [/\bunits?\b/i, 'units']
]

function fieldFromMessage(message) {
  const text = String(message ?? '')
  if (!text) return ''
  const match = MESSAGE_FIELD_HINTS.find(([pattern]) => pattern.test(text))
  return match ? match[1] : ''
}

/**
 * Field-keyed validation. Messages are shown under the offending field, never in
 * a toast, so the user sees exactly where to type.
 */
function validateRule(source) {
  const errors = {}

  const ruleName = textValue(source.ruleName).trim()
  if (!ruleName) errors.ruleName = 'Rule Name is required.'
  else if (ruleName.length > 200) errors.ruleName = 'Rule Name must be 200 characters or fewer.'

  const cptCode = textValue(source.cptCode).trim()
  if (!cptCode) errors.cptCode = 'CPT Code is required.'
  else if (cptCode.length > 10) errors.cptCode = 'CPT Code must be 10 characters or fewer.'

  for (const name of ['mod1', 'mod2', 'mod3', 'mod4']) {
    const modifier = textValue(source[name]).trim()
    if (modifier.length > 2 || !/^[A-Za-z0-9]*$/.test(modifier)) {
      errors[name] = 'Use up to two letters or digits.'
    }
  }

  if (textValue(source.icd).trim().length > 10) {
    errors.icd = 'ICD must be 10 characters or fewer.'
  }
  if (textValue(source.drugcode).trim().length > 10) {
    errors.drugcode = 'Drug Code must be 10 characters or fewer.'
  }
  if (textValue(source.description).length > 1000) {
    errors.description = 'Description must be 1,000 characters or fewer.'
  }

  return errors
}

function rulePayload(draft, parent) {
  const now = new Date().toISOString()
  return {
    id: Number(draft.id) || 0,
    practiceId: Number(draft.practiceId) || Number(parent.practiceId) || 0,
    insuranceId: Number(parent.insuranceId) || 0,
    cptCode: textValue(draft.cptCode).trim(),
    mod1: textValue(draft.mod1).trim(),
    mod2: textValue(draft.mod2).trim(),
    mod3: textValue(draft.mod3).trim(),
    mod4: textValue(draft.mod4).trim(),
    inActive: Boolean(draft.inActive),
    isauthorizationrequired: Boolean(draft.isauthorizationrequired),
    units: Number(draft.units) || 0,
    icd: textValue(draft.icd).trim(),
    drugcode: textValue(draft.drugcode).trim(),
    createdDate: draft.createdDate || now,
    updatedDate: now,
    createdBy: draft.createdBy || parent.createdBy || '',
    updatedBy: parent.updatedBy || draft.updatedBy || draft.createdBy || '',
    ruleType: textValue(draft.ruleType).trim(),
    ruleName: textValue(draft.ruleName).trim(),
    description: textValue(draft.description).trim(),
    isdeleted: false,
  }
}

export default function BillingRulesPanel({ insuranceId, practiceId, createdBy, updatedBy, enabled = false, disabled = false }) {
  const queryClient = useQueryClient()
  const insuranceNumber = Number(insuranceId) || 0
  const parent = useMemo(() => ({ insuranceId: insuranceNumber, practiceId, createdBy, updatedBy }), [insuranceNumber, practiceId, createdBy, updatedBy])
  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState(() => emptyRule(parent))
  const [errors, setErrors] = useState({})
  const [loadingEdit, setLoadingEdit] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [ruleNameInput, setRuleNameInput] = useState('')
  const [ruleNameSearch, setRuleNameSearch] = useState('')

  /* One second after the last keystroke the typed value becomes the applied
     search, which refetches the list. Typing again restarts the timer. */
  useEffect(() => {
    const next = ruleNameInput.trim()
    if (next === ruleNameSearch) return undefined
    const timer = setTimeout(() => setRuleNameSearch(next), 1000)
    return () => clearTimeout(timer)
  }, [ruleNameInput, ruleNameSearch])

  const list = useQuery({
    queryKey: ruleKeys.list(insuranceNumber, ruleNameSearch),
    queryFn: ({ signal }) => ruleNameSearch
      ? insuranceApi.searchBillingRules(ruleNameSearch, signal)
      : insuranceApi.getBillingRules(insuranceNumber, signal),
    enabled: enabled && insuranceNumber > 0,
    staleTime: 15_000,
  })

  const ruleById = useMemo(() => {
    const map = new Map()
    for (const rule of list.data ?? []) map.set(rule.id, rule)
    return map
  }, [list.data])

  const saveMutation = useMutation({
    mutationFn: payload => insuranceApi.saveBillingRule(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ruleKeys.all(insuranceNumber) }),
  })
  const deleteMutation = useMutation({
    mutationFn: id => insuranceApi.deleteBillingRule(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ruleKeys.all(insuranceNumber) }),
  })

  const clearSearch = () => {
    setRuleNameInput('')
    setRuleNameSearch('')
  }

  const startCreate = () => {
    setDraft(emptyRule(parent))
    setErrors({})
    setEditorOpen(true)
  }

  const startEdit = async row => {
    if (!row?.id || loadingEdit) return
    setLoadingEdit(true)
    try {
      const detail = await insuranceApi.getBillingRuleById(row.id)
      setErrors({})
      setDraft({ ...emptyRule(parent), ...detail, insuranceId: insuranceNumber })
      setEditorOpen(true)
    } catch (error) {
      notify.error(getErrorMessage(error, 'The billing rule could not be loaded.'))
    } finally {
      setLoadingEdit(false)
    }
  }

  const focusField = name => {
    const field = document.getElementById(`${RULE_FIELD_PREFIX}${name}`)
    if (!field) return
    field.focus({ preventScroll: true })
    field.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  const saveRule = () => {
    if (saveMutation.isPending || disabled || !insuranceNumber) return

    const found = validateRule(draft)
    setErrors(found)

    const firstInvalid = Object.keys(found)[0]
    if (firstInvalid) {
      focusField(firstInvalid)
      return
    }

    saveMutation.mutate(rulePayload(draft, parent), {
      onSuccess: response => {
        notify.success(response?.message || response?.data?.message || 'Billing rule saved successfully.')
        setErrors({})
        setEditorOpen(false)
      },
      onError: error => {
        const { fields, rest } = apiFieldErrorsFor(error)
        const apiText = getErrorMessage(error, rest[0] || 'The billing rule could not be saved.')

        if (Object.keys(fields).length) {
          setErrors(current => ({ ...current, ...fields }))
          focusField(Object.keys(fields)[0])
          notify.error(apiText)
          return
        }

        /* No field map — but the sentence may still name the field it is about
           (“…same CPT Code against one Insurance.”), so it belongs under that
           field rather than in a toast. */
        const hinted = fieldFromMessage(apiText)
        if (hinted) {
          setErrors(current => ({ ...current, [hinted]: apiText }))
          focusField(hinted)
          return
        }

        notify.error(apiText)
      },
    })
  }

  const confirmDelete = () => {
    if (!deleteTarget || deleteMutation.isPending) return
    const target = deleteTarget
    deleteMutation.mutate(target.id, {
      onSuccess: response => {
        notify.success(response?.message || response?.data?.message || 'Billing rule deleted.')
        setDeleteTarget(null)
      },
      onError: error => notify.error(getErrorMessage(error, 'The billing rule could not be deleted.')),
    })
  }

  const updateDraft = (name, value) => {
    const next = { ...draft, [name]: value }
    setDraft(next)
    setErrors(current => {
      if (!current[name]) return current
      const message = validateRule(next)[name]
      const updated = { ...current }
      if (message) updated[name] = message
      else delete updated[name]
      return updated
    })
  }
  const busy = disabled || saveMutation.isPending || deleteMutation.isPending || loadingEdit

  if (!insuranceNumber) {
    return <Alert tone="info">{disabled ? 'Loading insurance plan…' : 'Save the insurance plan first, then open it to add billing rules.'}</Alert>
  }

  return (
    <div className="insurance-billing-rules">
      {list.error ? <Alert tone="error">{getErrorMessage(list.error, 'Billing rules could not be loaded.')}</Alert> : null}

      {!editorOpen ? (
        <div className="insurance-billing-rules__toolbar">
          <h3 className="sn-card__title">Billing Rules</h3>
          {!list.isLoading ? (
            <Pill tone={ruleNameSearch ? 'info' : 'muted'}>
              {(() => {
                const count = list.data?.length ?? 0
                if (ruleNameSearch) return `${count} ${count === 1 ? 'match' : 'matches'}`
                return `${count} ${count === 1 ? 'rule' : 'rules'}`
              })()}
            </Pill>
          ) : null}
          <div className="insurance-billing-rules__search-block">
            {/* The border lives on this box and the input is borderless inside
                it, so the clear button is a plain sibling that sits beside the
                input — nothing is layered, nothing can be painted over. */}
            <div className="insurance-billing-rules__search-field">
              <input
                type="search"
                id="insurance-billing-rule-search"
                className="insurance-billing-rules__search-input"
                value={ruleNameInput}
                onChange={event => setRuleNameInput(event.target.value)}
                placeholder="Search by Rule Name"
                aria-label="Rule Name"
                autoComplete="off"
                spellCheck="false"
                disabled={disabled}
              />
              <label className="visually-hidden" htmlFor="insurance-billing-rule-search">Rule Name</label>
              {ruleNameInput ? (
                <button
                  type="button"
                  className="insurance-billing-rules__search-clear"
                  onClick={clearSearch}
                  aria-label="Clear the Rule Name search"
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>
            <span className="insurance-billing-rules__search-hint" role="status" aria-live="polite">
              {list.isFetching
                ? 'Searching…'
                : ruleNameSearch
                  ? `${list.data?.length ?? 0} match${(list.data?.length ?? 0) === 1 ? '' : 'es'} for “${ruleNameSearch}”`
                  : ''}
            </span>
          </div>
          <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={startCreate} disabled={busy}>
            <Plus size={15} /> Add billing rule
          </button>
        </div>
      ) : (
        <section className="insurance-billing-rule-editor" aria-labelledby="insurance-rule-editor-title">
          <div className="insurance-billing-rules__toolbar">
            <h3 className="sn-card__title" id="insurance-rule-editor-title">{draft.id ? 'Edit billing rule' : 'Add billing rule'}</h3>
            {loadingEdit ? <Pill tone="muted">Loading…</Pill> : null}
          </div>
          <FormGrid columns={3}>
            {RULE_FIELDS.map(field => (
              <Field
                key={field.name}
                field={field}
                idPrefix={RULE_FIELD_PREFIX}
                value={draft[field.name]}
                error={errors[field.name]}
                onChange={updateDraft}
                disabled={busy}
                guard={false}
              />
            ))}
            <Field
              field={{ name: 'inActive', label: 'Inactive Rule', type: 'checkbox', checkLabel: 'Inactive' }}
              value={Boolean(draft.inActive)}
              onChange={updateDraft}
              disabled={busy}
              guard={false}
            />
            <Field
              field={{ name: 'isauthorizationrequired', label: 'Authorization', type: 'checkbox', checkLabel: 'Authorization required' }}
              value={Boolean(draft.isauthorizationrequired)}
              onChange={updateDraft}
              disabled={busy}
              guard={false}
            />
          </FormGrid>
          <div className="insurance-billing-rules__editor-actions">
            <button type="button" className="btn btn-outline-light" onClick={() => { setErrors({}); setEditorOpen(false) }} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={saveRule} disabled={busy || loadingEdit}>
              {saveMutation.isPending ? 'Saving…' : 'Save rule'}
            </button>
          </div>
        </section>
      )}

      {!editorOpen ? (
        list.isLoading && !list.data ? (
          <div className="sn-skeleton" role="status" aria-live="polite">
            <span className="visually-hidden">Loading billing rules…</span>
            {[0, 1, 2, 3, 4].map(index => (
              <span key={index} className="sn-skeleton__row" aria-hidden="true" />
            ))}
          </div>
        ) : !list.data?.length ? (
          <p className="sn-empty">
            {ruleNameSearch
              ? `No billing rule matches “${ruleNameSearch}”. Clear the search to see every rule.`
              : 'No billing rules yet. Add the first one.'}
          </p>
        ) : (
          <div
            className={`sn-card insurance-billing-rules__card insurance-table-scroll${list.isFetching && !list.isLoading ? ' is-refreshing' : ''}`}
            aria-busy={list.isFetching ? 'true' : 'false'}
          >
            <HkDataTable
              column={[
                {
                  accessor: 'ruleName',
                  title: 'Rule Name',
                  sort: true,
                  sortValue: (value, row) => row.ruleNameSort,
                  className: 'sn-col--primary sn-col--primary--link',
                  tdClasses: 'sn-col--primary sn-col--primary--link',
                  cellFormatter: value => value,
                },
                { accessor: 'cptCode', title: 'CPT Code', sort: true },
                { accessor: 'modifiers', title: 'Modifiers' },
                { accessor: 'units', title: 'Units', sort: true },
                {
                  accessor: 'status',
                  title: 'Status',
                  className: 'insurance-status-cell',
                  tdClasses: 'insurance-status-cell',
                  cellFormatter: label => (
                    <HkBadge bg={label === 'Active' ? 'success' : 'secondary'} soft>
                      {label}
                    </HkBadge>
                  ),
                },
                {
                  accessor: 'actions',
                  title: 'Actions',
                  className: 'text-end',
                  tdClasses: 'text-end',
                  cellFormatter: id => {
                    const rule = ruleById.get(id)
                    if (!rule) return null
                    const label = rule.ruleName || rule.cptCode || rule.id

                    return (
                      <div className="d-inline-flex align-items-center gap-1">
                        <HkTooltip id={`ins-rule-delete-${rule.id}`} placement="top" title="Delete">
                          <Button
                            variant="flush-dark"
                            className="btn-icon btn-rounded flush-soft-hover ins-delete-action"
                            disabled={busy}
                            onClick={() => setDeleteTarget(rule)}
                            aria-label={`Delete ${label}`}
                          >
                            <span className="icon">
                              <span className="feather-icon">
                                <Trash2 size={15} />
                              </span>
                            </span>
                          </Button>
                        </HkTooltip>
                      </div>
                    )
                  },
                },
              ]}
              rowData={list.data.map(rule => ({
                id: rule.id,
                /* Clicking the name opens the same editor the row action used to. */
                ruleName: (
                  <PrimaryCell onClick={() => startEdit(rule)} title="Open this rule">
                    <span className="fw-semibold text-high-em">{dash(rule.ruleName)}</span>
                  </PrimaryCell>
                ),
                ruleNameSort: rule.ruleName,
                cptCode: dash(rule.cptCode),
                modifiers: [rule.mod1, rule.mod2, rule.mod3, rule.mod4].filter(Boolean).join(', ') || '—',
                units: rule.units ?? 0,
                status: rule.inActive ? 'Inactive' : 'Active',
                actions: rule.id,
              }))}
              rowsPerPage={ROWS_PER_PAGE}
              paginatorSize="sm"
              hover
              responsive
              classes="align-middle insurance-register insurance-rules-register"
            />
          </div>
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        idPrefix="insurance-billing-rule-delete"
        title="Delete billing rule?"
        text={deleteTarget ? `${deleteTarget.cptCode || 'This billing rule'} will be deleted.` : ''}
        confirmLabel="Delete rule"
        tone="danger"
        busy={deleteMutation.isPending}
        onConfirm={confirmDelete}
        onCancel={() => { if (!deleteMutation.isPending) setDeleteTarget(null) }}
      />
    </div>
  )
}
