import { Icon, Select } from '../../../components/sn'
import { emptyProcedure } from '../claimsHelpers'

const PREFIX = 'clm-proc-'

/**
 * Procedure lines — a compact service-line table (how PM systems lay out
 * CMS-1500 box 24): ONE header row, then one row per line:
 *
 *   #  DATE OF SERVICE  [TO]  PROCEDURE  MOD 1-4  DX PTR  UNITS  CHARGES  ⋯
 *
 * Dx pointers are four small inputs (point1..point4, values 1–12). Choosing
 * Diagnosis A–D in section 4 fills pointer 1–4 on every line automatically.
 * The "to" date column only appears when the claim uses a date range.
 * Removing a line marks it `inActive`; "+ Add line" sits under the table.
 */
export default function ProcedureLines({ lines = [], errors = {}, procedures = [], proceduresLoading, dateOfService, dateRange = false, disabled, onChange }) {
  const live = lines.map((line, index) => ({ line, index })).filter(({ line }) => !line.inActive)

  const setLine = (index, patch) => onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)))

  const pickProcedure = (index, code) => {
    const found = procedures.find(option => option.value === code)
    if (!found) return setLine(index, { code })
    /* NOTE: never copy `found.id` — that is the catalogue row in the Procedures
       table. `line.id` is the claimProcedure row: 0 for a new line, or the id the
       server gave us when the claim was loaded. */
    setLine(index, {
      code,
      description: found.label,
      units: found.units ?? '',
      charges: found.charges ?? '',
      modifier1: found.modifier1,
      modifier2: found.modifier2,
      modifier3: found.modifier3,
      modifier4: found.modifier4,
      point1: lines[index]?.point1 || '1',
      point2: lines[index]?.point2 || '',
      point3: lines[index]?.point3 || '',
      point4: lines[index]?.point4 || ''
    })
  }

  const add = () => onChange([...lines, emptyProcedure(dateOfService || '')])
  const remove = index => setLine(index, { inActive: true })
  const errorFor = (index, key) => errors[`procedure.${index}.${key}`]
  const cell = (extra, bad) => `clm-proc__cell${extra ? ` ${extra}` : ''}${bad ? ' clm-proc__cell--invalid' : ''}`

  const rowErrors = index =>
    ['code', 'charges', 'units', 'point1', 'dos1'].map(key => errorFor(index, key)).filter(Boolean)

  return (
    <div className={`clm-proc${dateRange ? ' clm-proc--range' : ''}`}>
      {errors.procedure ? (
        <p className="sn-field__error" role="alert" title={errors.procedure}>
          <Icon icon="alert" size={11} />
          <span>{errors.procedure}</span>
        </p>
      ) : null}

      <div className="clm-proc__table" role="table" aria-label="Procedure lines">
        <div className="clm-proc__head" role="row">
          <span className="clm-proc__cell clm-proc__cell--n" role="columnheader">#</span>
          <span className="clm-proc__cell clm-proc__cell--dos" role="columnheader">Date of service</span>
          {dateRange ? <span className="clm-proc__cell clm-proc__cell--dos2" role="columnheader">To</span> : null}
          <span className="clm-proc__cell clm-proc__cell--code" role="columnheader">Procedure <i className="sn-field__required">*</i></span>
          <span className="clm-proc__cell clm-proc__cell--mods" role="columnheader">Modifiers</span>
          <span className="clm-proc__cell clm-proc__cell--ptr" role="columnheader" title="Diagnosis pointers 1–4 (A–D fill automatically)">Dx pointers</span>
          <span className="clm-proc__cell clm-proc__cell--units" role="columnheader">Units</span>
          <span className="clm-proc__cell clm-proc__cell--charges" role="columnheader">Charges <i className="sn-field__required">*</i></span>
          <span className="clm-proc__cell clm-proc__cell--act" role="columnheader" aria-label="Actions" />
        </div>

        {live.map(({ line, index }, position) => {
          const idp = `${PREFIX}${index}-`
          const set = name => event => setLine(index, { [name]: event.target.value })
          const problems = rowErrors(index)
          return (
            <div key={line.tempId || line.id || index} className={`clm-proc__line${problems.length ? ' clm-proc__line--invalid' : ''}`} role="row" aria-label={`Procedure line ${position + 1}`}>
              <span className="clm-proc__cell clm-proc__cell--n" role="cell">{position + 1}</span>

              <div className={cell('clm-proc__cell--dos', errorFor(index, 'dos1'))} role="cell">
                <input id={`${idp}dos1`} className="form-control" type="date" aria-label="Service date" value={line.dos1 || ''} onChange={event => setLine(index, dateRange ? { dos1: event.target.value } : { dos1: event.target.value, dos2: event.target.value })} disabled={disabled} />
              </div>
              {dateRange ? (
                <div className="clm-proc__cell clm-proc__cell--dos2" role="cell">
                  <input id={`${idp}dos2`} className="form-control" type="date" aria-label="Service date to" min={line.dos1 || undefined} value={line.dos2 || ''} onChange={set('dos2')} disabled={disabled} />
                </div>
              ) : null}

              <div className={cell('clm-proc__cell--code', errorFor(index, 'code'))} role="cell">
                <Select
                  id={`${idp}code`}
                  name="code"
                  options={procedures}
                  value={line.code}
                  placeholder="CPT / HCPCS…"
                  isClearable={false}
                  loading={proceduresLoading}
                  disabled={disabled}
                  invalid={Boolean(errorFor(index, 'code'))}
                  onChange={value => pickProcedure(index, value)}
                  /* renders the list inside the cell (not portalled to <body>), so
                     claims.css can make the popup wider than the field without
                     touching the shared sn/Select component. */
                  usePortal={false}
                  aria-label={`Procedure code, line ${position + 1}`}
                />
              </div>

              <div className="clm-proc__cell clm-proc__cell--mods" role="cell">
                {[1, 2, 3, 4].map(n => (
                  <input
                    key={n}
                    id={`${idp}modifier${n}`}
                    className="form-control text-uppercase"
                    type="text"
                    maxLength={2}
                    placeholder={`M${n}`}
                    aria-label={`Modifier ${n}`}
                    value={line[`modifier${n}`] || ''}
                    onChange={event => setLine(index, { [`modifier${n}`]: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    disabled={disabled}
                  />
                ))}
              </div>

              <div className={cell('clm-proc__cell--ptr', errorFor(index, 'point1'))} role="cell">
                {[1, 2, 3, 4].map(n => (
                  <input
                    key={n}
                    id={`${idp}point${n}`}
                    className="form-control"
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder={`P${n}`}
                    title={`Diagnosis pointer ${n} — 1 to 12`}
                    aria-label={`Diagnosis pointer ${n}`}
                    aria-invalid={n === 1 && errorFor(index, 'point1') ? 'true' : undefined}
                    value={line[`point${n}`] || ''}
                    onChange={event => {
                      const digits = event.target.value.replace(/\D/g, '')
                      const num = Number(digits)
                      setLine(index, { [`point${n}`]: digits && num >= 1 && num <= 12 ? String(num) : '' })
                    }}
                    disabled={disabled}
                  />
                ))}
              </div>

              <div className={cell('clm-proc__cell--units', errorFor(index, 'units'))} role="cell">
                <input id={`${idp}units`} className="form-control" type="number" min="0" step="1" inputMode="numeric" aria-label="Units" value={line.units ?? ''} onChange={set('units')} disabled={disabled} />
              </div>

              <div className={cell('clm-proc__cell--charges', errorFor(index, 'charges'))} role="cell">
                <input
                  id={`${idp}charges`}
                  className="form-control"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-label="Charges"
                  aria-invalid={errorFor(index, 'charges') ? 'true' : undefined}
                  value={line.charges ?? ''}
                  onChange={set('charges')}
                  disabled={disabled}
                />
              </div>

              <div className="clm-proc__cell clm-proc__cell--act" role="cell">
                <button type="button" className="btn btn-icon sn-icon-danger" onClick={() => remove(index)} disabled={disabled || live.length <= 1} aria-label={`Remove procedure line ${position + 1}`} title={live.length <= 1 ? 'A claim needs at least one line' : 'Remove line'}>
                  <Icon icon="trash" size={15} />
                </button>
              </div>

              {problems.length ? (
                <p className="clm-proc__err sn-field__error" role="alert">
                  <Icon icon="alert" size={11} />
                  <span>{problems.join(' · ')}</span>
                </p>
              ) : null}
            </div>
          )
        })}
      </div>

      <button type="button" className="vbtn sm clm-proc__add" onClick={add} disabled={disabled}>
        <Icon icon="plus" size={14} /> Add line
      </button>
    </div>
  )
}

