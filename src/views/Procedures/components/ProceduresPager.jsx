import { Select } from '../../../components/sn'

const PAGE_SIZES = [10, 50, 100]
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(size => ({ value: String(size), label: String(size) }))

/**
 * Server-driven pager for the procedures register — same footer as Insurance,
 * Providers and Facilities.
 *
 * GET /Procedures/GetProceduresList is asked for one page at a time, so the
 * table only holds what the server sent and this footer owns the navigation.
 * Prev / Next trust `hasPreviousPage` / `hasNextPage` when the API sends them.
 */
export default function ProceduresPager({ page, loading = false, fetching = false, onPage, onPageSize }) {
  if (!page) return null

  const pageNumber = Math.max(1, Number(page.pageNumber) || 1)
  const pageSize = PAGE_SIZES.includes(Number(page.pageSize)) ? Number(page.pageSize) : PAGE_SIZES[0]
  const totalRecords = Math.max(0, Number(page.totalRecords) || 0)
  const totalPages = Math.max(1, Number(page.totalPages) || 1)
  const from = totalRecords ? (page.from || (pageNumber - 1) * pageSize + 1) : 0
  const to = totalRecords ? (page.to || Math.min(totalRecords, pageNumber * pageSize)) : 0

  const hasPrev = typeof page.hasPreviousPage === 'boolean' ? page.hasPreviousPage : pageNumber > 1
  const hasNext = typeof page.hasNextPage === 'boolean' ? page.hasNextPage : pageNumber < totalPages

  /* `placeholderData` keeps the old page painted during a page change, so
     `loading` is false then — disabling on `fetching` too stops a second click
     racing the first request. */
  const busy = loading || fetching

  const go = next => {
    const target = Math.min(Math.max(1, next), totalPages)
    if (target !== pageNumber) onPage?.(target)
  }

  return (
    <nav className="proc-pagebar" aria-label="Procedures pagination">
      <p className="proc-pagebar__summary" aria-live="polite">
        {totalRecords ? (
          <>
            Showing <strong>{from}–{to}</strong> of <strong>{totalRecords}</strong>{' '}
            {totalRecords === 1 ? 'procedure' : 'procedures'}
          </>
        ) : (
          'Showing 0–0 of 0 procedures'
        )}
        {fetching && !loading ? <span className="proc-pagebar__busy"> · Loading…</span> : null}
      </p>

      <div className="proc-pagebar__controls">
        <label className="proc-pagebar__rows">
          <span>Rows per page</span>
          <Select
            className="proc-pagebar__select"
            classNamePrefix="proc-pagebar-select"
            options={PAGE_SIZE_OPTIONS}
            value={String(pageSize)}
            onChange={value => onPageSize?.(Number(value))}
            disabled={busy}
            size="md"
            isClearable={false}
            isSearchable={false}
            aria-label="Rows per page"
          />
        </label>

        <div className="proc-pagebar__pages" role="group" aria-label="Page navigation">
          <button
            type="button"
            className="proc-pagebar__button proc-pagebar__button--nav"
            onClick={() => go(pageNumber - 1)}
            disabled={busy || !hasPrev}
            aria-label="Previous page"
          >
            <span aria-hidden="true">‹</span> Prev
          </button>

          {procedurePageItems(pageNumber, totalPages).map((item, index) =>
            item === '…' ? (
              <span key={`gap-${index}`} className="proc-pagebar__ellipsis" aria-hidden="true">…</span>
            ) : (
              <button
                key={item}
                type="button"
                className={`proc-pagebar__button${item === pageNumber ? ' is-current' : ''}`}
                onClick={() => go(item)}
                disabled={busy}
                aria-current={item === pageNumber ? 'page' : undefined}
                aria-label={`Page ${item}`}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            className="proc-pagebar__button proc-pagebar__button--nav"
            onClick={() => go(pageNumber + 1)}
            disabled={busy || !hasNext}
            aria-label="Next page"
          >
            Next <span aria-hidden="true">›</span>
          </button>
        </div>
      </div>
    </nav>
  )
}

/** First, last, current and adjacent pages, with ellipses for gaps. */
export function procedurePageItems(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const items = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach(value => items.add(value))
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach(value => items.add(value))
  const sorted = [...items].filter(value => value >= 1 && value <= total).sort((a, b) => a - b)
  const output = []
  sorted.forEach((value, index) => {
    if (index && value - sorted[index - 1] > 1) output.push('…')
    output.push(value)
  })
  return output
}