import Icon from './Icon'
import './sn-ui.css'

/**
 * AccordionSection — the numbered, collapsible form section from Patients.
 *
 *   <AccordionSection id="basic" index={0} title="Basic information"
 *                     count={errorsInSection} open={isOpen} onToggle={…}>
 *     <FormGrid>…</FormGrid>
 *   </AccordionSection>
 *
 * • `count` > 0 paints the red badge and the invalid border.
 * • `action` renders at the right of the header (e.g. a "Mark primary" button).
 * • `idPrefix` keeps per-module ids stable (pat-section-, prov-section-, …).
 */
export default function AccordionSection({
  id,
  idPrefix = 'sn-section',
  index = 0,
  title,
  subtitle,
  count = 0,
  action,
  open,
  onToggle,
  children
}) {
  const headingId = `${idPrefix}-${id}`
  const buttonId = `${headingId}-toggle`
  const panelId = `${headingId}-panel`

  return (
    <section
      className={`sn-ui sn-accordion__section${open ? ' sn-accordion__section--open' : ''}${count ? ' sn-accordion__section--invalid' : ''}`}
      aria-labelledby={headingId}
    >
      <div className="sn-accordion__head">
        <h4 className="sn-accordion__heading" id={headingId}>
          <button
            type="button"
            className={`sn-accordion__trigger${open ? ' sn-accordion__trigger--open' : ''}`}
            id={buttonId}
            aria-expanded={Boolean(open)}
            aria-controls={panelId}
            onClick={onToggle}
          >
            <span className="sn-accordion__index" aria-hidden="true">
              {index + 1}
            </span>
            <span className="sn-accordion__text">
              <span className="sn-accordion__title-row">
                <span className="sn-accordion__title">{title}</span>
                {count ? (
                  <span className="sn-accordion__badge" aria-label={`${count} ${count === 1 ? 'error' : 'errors'} in this section`}>
                    {count}
                  </span>
                ) : null}
              </span>
              {subtitle ? <span className="sn-accordion__subtitle">{subtitle}</span> : null}
            </span>
            <Icon icon="chevronDown" size={16} className={`sn-accordion__chevron${open ? ' sn-accordion__chevron--open' : ''}`} />
          </button>
        </h4>
        {action ? <div className="sn-accordion__action">{action}</div> : null}
      </div>
      <div className="sn-accordion__panel" id={panelId} role="region" aria-labelledby={buttonId} hidden={!open}>
        {children}
      </div>
    </section>
  )
}
