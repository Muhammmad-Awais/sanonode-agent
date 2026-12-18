import Pill from './Pill'
import './sn-ui.css'

/**
 * FormSection — a flat, always-open titled block inside a dialog.
 *
 *   <FormSection id="plan" title="Plan & payer" count={2}>
 *     <FormGrid columns={3}>…</FormGrid>
 *   </FormSection>
 *
 * `count` > 0 shows the warning pill and the left accent border.
 */
export default function FormSection({ id, idPrefix = 'sn-section', title, subtitle, count = 0, action, className = '', children }) {
  const headingId = `${idPrefix}-${id}`
  return (
    <section className={`sn-ui sn-section${count ? ' sn-section--invalid' : ''} ${className}`.trim()} aria-labelledby={title ? headingId : undefined}>
      {title || action ? (
        <div className="sn-section__head d-flex align-items-start justify-content-between gap-2">
          <div>
            {title ? (
              <h4 className="sn-section__title" id={headingId}>
                {title}
                {count ? <Pill tone="warn" label={`${count} ${count === 1 ? 'field needs' : 'fields need'} attention`}>{count}</Pill> : null}
              </h4>
            ) : null}
            {subtitle ? <p className="sn-section__subtitle">{subtitle}</p> : null}
          </div>
          {action ? <div className="sn-section__action">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
