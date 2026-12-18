import { forwardRef } from 'react'

import './sn-ui.css'

/**
 * FormGrid — the two-column field grid from Patients.
 *
 *   <FormGrid>…fields…</FormGrid>            → 2 columns (1 under 720px)
 *   <FormGrid columns={3}>…</FormGrid>       → 3 columns (collapses the same way)
 *
 * Children opt into a full-width row with the `wide` field flag
 * (`.sn-field--wide`) — textareas do so on their own.
 */
const FormGrid = forwardRef(function FormGrid({ columns = 2, className = '', style, children, ...rest }, ref) {
  /* sn-ui.css does `repeat(var(--sn-ui-columns), minmax(0, 1fr))`, so the
     variable must be the bare number — wrapping it in repeat() here produced
     an invalid value and the grid silently fell back to one column. */
  const inline = { ...style, '--sn-ui-columns': Number(columns) || 2 }
  return (
    <div ref={ref} className={`sn-ui sn-form-grid ${className}`.trim()} style={inline} {...rest}>
      {children}
    </div>
  )
})

export default FormGrid
