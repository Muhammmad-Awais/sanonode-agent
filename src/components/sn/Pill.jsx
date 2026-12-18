import './sn-ui.css'

/**
 * Pill — a small status chip.  tone: ok · muted · warn · info · danger.
 *   <Pill tone="ok" dot>Active</Pill>
 */
export default function Pill({ tone = 'muted', dot = false, label, className = '', children, ...rest }) {
  return (
    <span className={`sn-ui sn-pill sn-pill--${tone} ${className}`.trim()} aria-label={label} {...rest}>
      {dot ? <span className="sn-pill__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  )
}
