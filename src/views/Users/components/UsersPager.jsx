import { ChevronLeft, ChevronRight } from 'react-feather'

import { PAGE_SIZES } from '../usersHelpers'

/**
 * Pagination bar for the Users results card (design "Option A"):
 *
 *   Showing 1–10 of 12 users        Rows per page [10 ▾]   ‹ Prev  [1] 2  Next ›
 *
 * Driven entirely by the server's page meta (pageNumber / pageSize /
 * totalRecords / totalPages). Page buttons collapse to `1 … 5 [6] 7 … 14` when
 * there are many pages, and disappear when there is only one page — the
 * rows-per-page select stays so the user can still widen the page.
 */
export default function UsersPager({ page, loading = false, fetching = false, onPage, onPageSize }) {
  if (!page) return null

  const { pageNumber, pageSize, totalRecords, totalPages, from, to } = page
  const many = totalPages > 1

  const go = next => {
    const target = Math.min(Math.max(1, next), Math.max(1, totalPages))
    if (target !== pageNumber) onPage?.(target)
  }

  return (
    <nav className="usr-pagebar" aria-label="Users pages">
      <p className="usr-pagebar__info" role="status" aria-live="polite">
        {totalRecords ? (
          <>
            Showing <b>{from}–{to}</b> of <b>{totalRecords}</b> {totalRecords === 1 ? 'user' : 'users'}
          </>
        ) : (
          'No users to show'
        )}
        {fetching && !loading ? <span className="usr-pagebar__busy"> · Loading…</span> : null}
      </p>

      <div className="usr-pagebar__right">
        <label className="usr-pagebar__rows">
          <span>Rows per page</span>
          <select
            className="form-select form-select-sm"
            value={pageSize}
            onChange={event => onPageSize?.(Number(event.target.value))}
            disabled={loading}
            aria-label="Rows per page"
          >
            {PAGE_SIZES.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        {many ? (
          <ul className="usr-pagebar__pages">
            <li>
              <button
                type="button"
                className="usr-pagebar__btn usr-pagebar__btn--nav"
                onClick={() => go(pageNumber - 1)}
                disabled={loading || pageNumber <= 1}
                aria-label="Previous page"
              >
                <ChevronLeft size={15} />
                Prev
              </button>
            </li>
            {pageItems(pageNumber, totalPages).map((item, index) =>
              item === '…' ? (
                <li key={`gap-${index}`} className="usr-pagebar__dots" aria-hidden="true">
                  …
                </li>
              ) : (
                <li key={item}>
                  <button
                    type="button"
                    className={`usr-pagebar__btn${item === pageNumber ? ' is-current' : ''}`}
                    onClick={() => go(item)}
                    disabled={loading}
                    aria-current={item === pageNumber ? 'page' : undefined}
                    aria-label={`Page ${item}`}
                  >
                    {item}
                  </button>
                </li>
              )
            )}
            <li>
              <button
                type="button"
                className="usr-pagebar__btn usr-pagebar__btn--nav"
                onClick={() => go(pageNumber + 1)}
                disabled={loading || pageNumber >= totalPages}
                aria-label="Next page"
              >
                Next
                <ChevronRight size={15} />
              </button>
            </li>
          </ul>
        ) : null}
      </div>
    </nav>
  )
}

/** 1 … 5 [6] 7 … 14 — always the first, last, current and its neighbours. */
export function pageItems(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const items = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach(n => items.add(n))
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach(n => items.add(n))
  const sorted = [...items].filter(n => n >= 1 && n <= total).sort((a, b) => a - b)
  const out = []
  sorted.forEach((n, index) => {
    if (index && n - sorted[index - 1] > 1) out.push('…')
    out.push(n)
  })
  return out
}
