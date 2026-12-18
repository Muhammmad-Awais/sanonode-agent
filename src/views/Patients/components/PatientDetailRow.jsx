import { Fragment, useMemo, useState } from 'react'

import Icon from '../../../components/sn/Icon'
import { buildDetailRows } from '../patientDetailFields'

const EMPTY_TEXT = /^(not recorded|not available|n\/?a|none|-{1,2}|—)$/i

function DetailValue({ pair, revealSensitive }) {
  const [revealed, setRevealed] = useState(false)

  if (!pair.value || EMPTY_TEXT.test(String(pair.value).trim())) {
    return (
      <span className="pat-detail__value pat-detail__value--empty" title="Not recorded">
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">Not recorded</span>
      </span>
    )
  }

  const canReveal = pair.sensitive && revealSensitive
  const masked = pair.sensitive && !revealed
  const shown = masked ? pair.value : pair.unmasked || pair.value

  return (
    <>
      <span className={`pat-detail__value${masked ? ' pat-detail__value--mask' : ''}`}>{shown}</span>
      {canReveal ? (
        <button
          type="button"
          className="pat-detail__reveal"
          onClick={() => setRevealed(current => !current)}
          onMouseDown={event => event.preventDefault()}
          aria-pressed={revealed}
        >
          {revealed ? 'Hide' : 'Show'}
        </button>
      ) : null}
    </>
  )
}

export default function PatientDetailRow({
  onOpenSettings,
  patientId,
  row,
  detail,
  loading,
  error,
  onRetry = () => {},
  selectedKeys,
  colSpan
}) {
  /* `searchRow` = list row (practicePatientNo, mrn, version…). Detail response ke
     paas ye keys nahi hotin, is liye field reader inhein wahin se leta hai. */
  const source = useMemo(() => ({ ...(row || {}), ...(detail || {}), searchRow: row || null }), [row, detail])
  const groups = useMemo(() => {
    const df = row?.displayFields
    if (df && typeof df === 'object') {
      const pairs = Object.entries(df)
        .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
        .map(([k, v]) => ({
          key: k,
          label: k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()),
          value: String(v),
        }))
      return pairs.length ? [{ key: 'display', label: 'Details', pairs }] : []
    }
    return buildDetailRows(source, selectedKeys)
  }, [row?.displayFields, source, selectedKeys])

  const uid = `pat-detail-${patientId}`

  return (
    <tr className="pat-detail-tr" data-patient-detail={patientId}>
      <td colSpan={colSpan} className="pat-detail-tr__cell">
        <div className="pat-detail" id={uid} role="region" aria-label={`Details for patient ${patientId}`}>
          {error && !detail ? (
            <div className="pat-detail__state pat-detail__state--error" role="alert">
              <Icon icon="alert" size={15} />
              <p className="mb-0">The full record could not be loaded. The values below come from the list row.</p>
              <button type="button" className="btn btn-outline-light pat-detail__retry" onClick={onRetry}>
                <Icon icon="refresh" size={14} />
                Try again
              </button>
            </div>
          ) : !detail && loading ? (
            <div className="pat-detail__state" role="status" aria-live="polite">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              Loading the full record…
            </div>
          ) : groups.length ? (
            <div className="pat-detail__list">
              {/* No section headings: one flat grid of labelled fields. The pairs
                  carry their own label, so a heading only repeated what the group
                  name already said — and it left the row looking left-aligned and
                  half empty. */}
              {groups.map(group => (
                <Fragment key={group.key}>
                  <div className={`pat-detail__cells${group.key === groups[0].key ? ' pat-detail__cells--first' : ''}`}>
                    {group.pairs.map(pair => (
                      <div
                        className={`pat-detail__pair${pair.span ? ' pat-detail__pair--wide' : ''}`}
                        key={pair.key}
                        title={`${pair.label}: ${pair.unmasked || pair.value || 'not recorded'}`}
                      >
                        <span className="pat-detail__label">{pair.label}</span>
                        <span className="pat-detail__value-cell">
                          <DetailValue pair={pair} revealSensitive />
                        </span>
                      </div>
                    ))}
                  </div>
                </Fragment>
              ))}
            </div>
          ) : (
            <div className="pat-detail__state">
              <Icon icon="settings" size={15} />
              <p className="mb-0">No details are selected. Open the settings and tick at least one field to show details here.</p>
              <button type="button" className="btn btn-outline-light pat-detail__choose" onClick={onOpenSettings}>
                Choose fields
              </button>
            </div>
          )}
        </div>
      </td>
    </tr>
  )
}
