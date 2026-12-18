import { Plus } from 'react-feather'

export default function PageHeader({ title, subtitle, actionLabel, onAction, children }) {
  return (
    <div className="sn-page__head">
      <div>
        <h1 className="sn-page__title">{title}</h1>
        {subtitle ? <p className="sn-page__subtitle">{subtitle}</p> : null}
      </div>
      <div className="d-flex align-items-center gap-2">
        {children}
        {actionLabel ? (
          <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={onAction}>
            <Plus size={16} />
            {actionLabel}
          </button>
        ) : null}
      </div>
    </div>
  )
}
