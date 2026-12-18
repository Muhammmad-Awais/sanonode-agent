import { Select } from '../../../components/sn'

const PAGE_SIZES = [10, 50, 100]
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(size => ({ value: String(size), label: String(size) }))

/* Page number list with ellipsis: 1 … 4 5 6 … 20 */
function patientPageItems(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const items = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) items.push('…')
  for (let page = start; page <= end; page += 1) items.push(page)
  if (end < total - 1) items.push('…')
  items.push(total)
  return items
}

/** Server-driven Patients pager, matching the Claims pagination footer.
 *  Flat props (pageNumber / pageSize / totalRecords / totalPages / rowCount) —
 *  an older `page` object shape is still accepted so no caller breaks. */
export default function PatientPager({
  page,
  pageNumber: pageNumberProp,
  pageSize: pageSizeProp,
  totalRecords: totalRecordsProp,
  totalPages: totalPagesProp,
  rowCount = 0,
  loading = false,
  fetching = false,
  disabled = false,
  onPage,
  onPageSize,
  onPageChange,
  onPageSizeChange
}) {
  const source = page && typeof page === 'object' ? page : {}
  /* Older shape `page` object mein rows ki ginti rakhta tha — usi se rowCount. */
  const legacyRowCount = Array.isArray(source.rows) ? source.rows.length : 0

  const pageSizeValue = Number(pageSizeProp ?? source.pageSize)
  const pageSize = PAGE_SIZES.includes(pageSizeValue) ? pageSizeValue : PAGE_SIZES[0]
  const totalRecords = Math.max(0, Number(totalRecordsProp ?? source.totalRecords) || 0)
  const totalPages = Math.max(1, Number(totalPagesProp ?? source.totalPages) || 1)
  const rawPage = Number(pageNumberProp ?? source.pageNumber)
  const pageNumber = Math.min(totalPages, Math.max(1, Number.isFinite(rawPage) ? rawPage : 1))
  const visibleRows = Math.max(0, Number(rowCount) || legacyRowCount)
  const from = totalRecords && visibleRows ? (pageNumber - 1) * pageSize + 1 : 0
  const to = from ? Math.min(from + visibleRows - 1, totalRecords) : 0
  const busy = Boolean(loading || disabled)
  const goPage = onPageChange || onPage
  const changePageSize = onPageSizeChange || onPageSize

  const go = next => {
    const target = Math.min(Math.max(1, next), totalPages)
    if (target !== pageNumber) goPage?.(target)
  }

  return (
    <nav className="pat-pagebar" aria-label="Patient table pagination">
      <p className="pat-pagebar__info" role="status" aria-live="polite">
        {totalRecords && visibleRows ? (
          <>
            Showing <b>{from}–{to}</b> of <b>{totalRecords}</b> {totalRecords === 1 ? 'patient' : 'patients'}
          </>
        ) : busy ? (
          'Loading patients…'
        ) : (
          'No patients to show'
        )}
        {fetching && !busy ? <span className="pat-pagebar__busy"> · Loading…</span> : null}
      </p>

      <div className="pat-pagebar__right">
        <label className="pat-pagebar__rows">
          <span>Rows per page</span>
          <div className="pat-pagebar__size">
            <Select
              id="pat-page-size"
              name="pageSize"
              options={PAGE_SIZE_OPTIONS}
              value={String(pageSize)}
              onChange={value => changePageSize?.(Number(value))}
              disabled={busy}
              isClearable={false}
              isSearchable={false}
              aria-label="Rows per page"
            />
          </div>
        </label>

        <div className="pat-pagebar__pages" role="group" aria-label="Page navigation">
          <button
            type="button"
            className="pat-pagebar__btn pat-pagebar__btn--nav"
            onClick={() => go(pageNumber - 1)}
            disabled={busy || pageNumber <= 1}
            aria-label="Previous page"
          >
            <span aria-hidden="true">‹</span> Prev
          </button>

          {patientPageItems(pageNumber, totalPages).map((item, index) => item === '…' ? (
            <span key={`gap-${index}`} className="pat-pagebar__dots" aria-hidden="true">…</span>
          ) : (
            <button
              key={item}
              type="button"
              className={`pat-pagebar__btn${item === pageNumber ? ' is-current' : ''}`}
              onClick={() => go(item)}
              disabled={busy}
              aria-current={item === pageNumber ? 'page' : undefined}
              aria-label={`Page ${item}`}
            >
              {item}
            </button>
          ))}

          <button
            type="button"
            className="pat-pagebar__btn pat-pagebar__btn--nav"
            onClick={() => go(pageNumber + 1)}
            disabled={busy || pageNumber >= totalPages}
            aria-label="Next page"
          >
            Next <span aria-hidden="true">›</span>
          </button>
        </div>
      </div>
    </nav>
  )
}
