import { useState } from 'react'
import { Icon } from '../../../components/sn'
import { PATIENT_STATUS_OPTIONS } from '../constants'

export default function BulkActionsBar({
  selectedIds = [],
  onClearSelection,
  onBulkStatus,
  onBulkAddTag,
  onBulkExport,
  onMergeSelected,
  busy = false
}) {
  const [tagInput, setTagInput] = useState('')
  const [statusValue, setStatusValue] = useState('active')

  if (!selectedIds.length) return null

  const handleApplyTag = () => {
    const trimmed = tagInput.trim()
    if (!trimmed) return
    onBulkAddTag?.(selectedIds, trimmed)
    setTagInput('')
  }

  return (
    <div className="sn-bulk-bar" role="region" aria-label="Bulk patient actions">
      <div className="sn-bulk-bar__count">
        <strong>{selectedIds.length}</strong> selected
      </div>

      <div className="sn-bulk-bar__actions">
        <div className="sn-bulk-bar__group">
          <select
            className="sn-input sn-input--sm"
            value={statusValue}
            onChange={e => setStatusValue(e.target.value)}
            disabled={busy}
            aria-label="Bulk status"
          >
            {PATIENT_STATUS_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button
            type="button"
            className="sn-btn sn-btn--sm"
            onClick={() => onBulkStatus?.(selectedIds, statusValue)}
            disabled={busy}
          >
            Set status
          </button>
        </div>

        <div className="sn-bulk-bar__group">
          <input
            type="text"
            className="sn-input sn-input--sm"
            placeholder="Add tag..."
            value={tagInput}
            onChange={e => setTagInput(e.target.value)}
            disabled={busy}
            aria-label="Bulk tag"
          />
          <button
            type="button"
            className="sn-btn sn-btn--sm"
            onClick={handleApplyTag}
            disabled={busy || !tagInput.trim()}
          >
            Add tag
          </button>
        </div>

        <button
          type="button"
          className="sn-btn sn-btn--sm"
          onClick={() => onBulkExport?.(selectedIds)}
          disabled={busy}
        >
          <Icon name="download" size={14} />
          Export CSV
        </button>

        {selectedIds.length === 2 && (
          <button
            type="button"
            className="sn-btn sn-btn--sm sn-btn--primary"
            onClick={() => onMergeSelected?.(selectedIds[0], selectedIds[1])}
            disabled={busy}
          >
            Merge 2 patients
          </button>
        )}

        <button
          type="button"
          className="sn-btn sn-btn--sm sn-btn--ghost"
          onClick={onClearSelection}
          disabled={busy}
        >
          Clear
        </button>
      </div>
    </div>
  )
}
