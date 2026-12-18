import { Select } from '/src/components/sn'

const PAGE_SIZES = [10, 50, 100]
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(size => ({ value: String(size), label: String(size) }))

/** Server-driven pager, styled and behaved like the Claims pagination footer. */
export default function ReferringPager({ page, loading = false, fetching = false, onPage, onPageSize }) {
  if (!page) return null

  const pageNumber = Math.max(1, Number(page.pageNumber) || 1)
  const pageSize = PAGE_SIZES.includes(Number(page.pageSize)) ? Number(page.pageSize) : PAGE_SIZES[0]
  const totalRecords = Math.max(0, Number(page.totalRecords) || 0)
  const totalPages = Math.max(1, Number(page.totalPages) || 1)
  const from = totalRecords ? (page.from || (pageNumber - 1) * pageSize + 1) : 0
  const to = totalRecords ? (page.to || Math.min(totalRecords, pageNumber * pageSize)) : 0

  const go = next => {
    const target = Math.min(Math.max(1, next), totalPages)
    if (target !== pageNumber) onPage?.(target)
  }

  return (
    <nav className="prov-pagebar" aria-label="Provider table pagination">
      <p className="prov-pagebar__summary" aria-live="polite">
        {totalRecords ? (
          <>
            Showing <strong>{from}–{to}</strong> of <strong>{totalRecords}</strong> {totalRecords === 1 ? 'provider' : 'providers'}
          </>
        ) : (
          'Showing 0–0 of 0 providers'
        )}
        {fetching && !loading ? <span className="prov-pagebar__busy"> · Loading…</span> : null}
      </p>

      <div className="prov-pagebar__controls">
        <label className="prov-pagebar__rows">
          <span>Rows per page</span>
          <Select
            className="prov-pagebar__select"
            classNamePrefix="prov-pagebar-select"
            options={PAGE_SIZE_OPTIONS}
            value={String(pageSize)}
            onChange={value => onPageSize?.(Number(value))}
            disabled={loading}
            size="md"
            isClearable={false}
            isSearchable={false}
            aria-label="Rows per page"
          />
        </label>

        <div className="prov-pagebar__pages" role="group" aria-label="Page navigation">
          <button
            type="button"
            className="prov-pagebar__button prov-pagebar__button--nav"
            onClick={() => go(pageNumber - 1)}
            disabled={loading || pageNumber <= 1}
            aria-label="Previous page"
          >
            <span aria-hidden="true">‹</span> Prev
          </button>
          {providerPageItems(pageNumber, totalPages).map((item, index) => item === '…' ? (
            <span key={`gap-${index}`} className="prov-pagebar__ellipsis" aria-hidden="true">…</span>
          ) : (
            <button
              key={item}
              type="button"
              className={`prov-pagebar__button${item === pageNumber ? ' is-current' : ''}`}
              onClick={() => go(item)}
              disabled={loading}
              aria-current={item === pageNumber ? 'page' : undefined}
              aria-label={`Page ${item}`}
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            className="prov-pagebar__button prov-pagebar__button--nav"
            onClick={() => go(pageNumber + 1)}
            disabled={loading || pageNumber >= totalPages}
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
export function providerPageItems(current, total) {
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
