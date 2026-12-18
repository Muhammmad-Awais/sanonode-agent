
import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw } from 'react-feather'

import { Alert, ConfirmDialog, PageHeader, Pill, SnackbarStack, useSnackbar } from '../../components/sn'
import { EMPTY_FILTERS } from './constants'
import { mapApiError } from './errors'
import { DEFAULT_PAGE_SIZE, fullName, summarise } from './usersHelpers'
import { useDeactivateUser, useDeleteUser, useReactivateUser, useSaveUser, useUserList } from '../../query/hooks/useUsers'
import UserFilters from './components/UserFilters'
import UserFormDialog from './components/UserFormDialog'
import UserTable from './components/UserTable'
import UsersPager from './components/UsersPager'
import './users.css'

/**
 * Users — same page shell as Patients and Practice:
 *
 *   sn-page → PageHeader → sn-stack
 *     ├ sn-card (filters)
 *     ├ sn-alert (only when the list fails)
 *     └ sn-card "Results" (legend + HkDataTable + the server pager)
 *
 * Paging is SERVER-side: getUsers takes { pageNumber, pageSize } and answers
 * { data, totalRecords, pageNumber, pageSize, totalPages }. Search, Clear and
 * a page-size change go back to page 1; Refresh and edits keep the page.
 *
 * Data comes from the query hooks (../../query/hooks/useUsers), which call
 * usersApi, which calls services/apiFetch — that transport sends the bearer
 * token and the CSRF token, so this file has no auth code at all.
 */
export default function Users() {

  useEffect(() => {
    document.title = 'Users - SanoNode Healthcare'
  }, [])

  const { snackbar, items, dismiss } = useSnackbar()

  const [criteria, setCriteria] = useState({ ...EMPTY_FILTERS })
  const [draft, setDraft] = useState({ ...EMPTY_FILTERS })
  const [paging, setPaging] = useState({ pageNumber: 1, pageSize: DEFAULT_PAGE_SIZE })

  const [dialog, setDialog] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [busyId, setBusyId] = useState(0)

  const { rows, page, isLoading, isFetching, error: listFailure, refetch, dataUpdatedAt } = useUserList({
    ...criteria,
    ...paging
  })

  const saveUser = useSaveUser()
  const deactivateUser = useDeactivateUser()
  const deleteUser = useDeleteUser()
  const reactivateUser = useReactivateUser()

  const listError = listFailure ? mapApiError(listFailure, { action: 'load' }) : null
  const stats = useMemo(() => summarise(rows), [rows])

  /* Derived, not state: the empty-state copy shows once a response has landed. */
  const hasSearched = !isLoading || rows.length > 0

  const runSearch = next => {
    setCriteria({ ...next })
    setPaging(current => ({ ...current, pageNumber: 1 }))
  }

  const goToPage = pageNumber => setPaging(current => ({ ...current, pageNumber }))
  const changePageSize = pageSize => setPaging({ pageNumber: 1, pageSize })

  const resetSearch = () => {
    setDraft({ ...EMPTY_FILTERS })
    runSearch(EMPTY_FILTERS)
  }

  const refresh = async () => {
    const result = await refetch()
    if (result?.error) return

    const count = Array.isArray(result?.data) ? result.data.length : 0

    snackbar.success({
      title: 'List refreshed',
      message: `${count} ${count === 1 ? 'user' : 'users'} loaded from the server.`
    })
  }

  const openCreate = () => setDialog({ mode: 'create', row: null })
  const openEdit = row => setDialog({ mode: 'edit', row })

  const askDelete = row => {
    setConfirm({
      kind: 'delete',
      row,
      tone: 'danger',
      title: `Remove ${fullName(row)}?`,
      text: 'The account is deactivated, not erased: the user can no longer sign in, but the records they created stay attached to them.',
      detail: `User ID ${row.id}${row.practiceName ? ` · ${row.practiceName}` : ''}`,
      confirmLabel: 'Remove user'
    })
  }

  const askToggleStatus = row => {
    setConfirm({
      kind: 'toggle',
      row,
      tone: row.active ? 'warn' : 'ok',
      title: row.active ? `Deactivate ${fullName(row)}?` : `Reactivate ${fullName(row)}?`,
      text: row.active
        ? 'The user will not be able to sign in until someone reactivates the account. Their history stays intact.'
        : 'The user will be able to sign in to their linked practices again.',
      detail: `User ID ${row.id}${row.userName ? ` · ${row.userName}` : ''}`,
      confirmLabel: row.active ? 'Deactivate' : 'Reactivate'
    })
  }

  const runConfirm = async () => {
    if (!confirm) return

    const { kind, row } = confirm
    setConfirmBusy(true)
    setBusyId(row.id)

    try {
      if (kind === 'delete' || row.active) {
        if (kind === 'delete') {
          // Trash icon → POST /Users/deleteUser?id=
          await deleteUser.mutateAsync(row.id)
        } else {
          // Status toggle → POST /Users/userRegistration with inActive: true
          await deactivateUser.mutateAsync(row.id)
        }

        snackbar.warning({
          title: kind === 'delete' ? 'User removed' : 'User deactivated',
          message:
            kind === 'delete'
              ? `${fullName(row)} can no longer sign in. Turn on “Include inactive users” to find the account again.`
              : `${fullName(row)} keeps their history but cannot sign in until reactivated.`
        })
      } else {
        // Reactivation re-saves the whole record; the hook loads it first.
        await reactivateUser.mutateAsync(row.id)

        snackbar.success({
          title: 'User reactivated',
          message: `${fullName(row)} can sign in to their linked practices again.`
        })
      }

      setConfirm(null)
    } catch (error) {
      const normalized = mapApiError(error, { action: 'delete' })
      const send = normalized.severity === 'warning' || normalized.code === 'DUPLICATE' ? snackbar.warning : snackbar.error

      send({
        title: normalized.title,
        message: normalized.correlationId ? `${normalized.message} Reference ${normalized.correlationId}.` : normalized.message,
        sticky: true
      })

      setConfirm(null)
    } finally {
      setConfirmBusy(false)
      setBusyId(0)
    }
  }

  return (
    <div className="sn-page sn-users">
      <PageHeader title="Users">
        <button
          type="button"
          className="btn btn-outline-light d-flex align-items-center gap-2"
          onClick={() => void refresh()}
          disabled={isLoading || isFetching}
        >
          <RefreshCw size={15} />
          Refresh
        </button>

        <button
          type="button"
          className="btn btn-primary d-flex align-items-center gap-2"
          onClick={openCreate}
        >
          <Plus size={15} />
          New user
        </button>
      </PageHeader>

      <div className="sn-stack">
        <section className="sn-card" aria-label="User filters">
          <div className="sn-card__body">
            <UserFilters
              draft={draft}
              onChange={setDraft}
              onSubmit={() => runSearch(draft)}
              onReset={resetSearch}
              loading={isLoading}
              resultCount={page?.totalRecords ?? rows.length}
              hasSearched={hasSearched}
            />
          </div>
        </section>

        {listError ? (
          <Alert
            tone="error"
            action={
              <button type="button" className="btn btn-outline-light" onClick={() => void refetch()}>
                Retry
              </button>
            }
          >
            {listError.message}
          </Alert>
        ) : null}

        <section className="sn-card" aria-labelledby="usr-results-title">
          <div className="sn-card__head">
            <div>
              <h2 className="sn-card__title" id="usr-results-title">
                Results
              </h2>

              <p className="sn-card__hint">
                {isLoading
                  ? 'Loading…'
                  : page && page.totalRecords
                    ? `Showing ${page.from}–${page.to} of ${page.totalRecords} · ${stats.active} active · ${stats.inactive} inactive on this page`
                    : 'No users'}
              </p>
            </div>

            <div className="d-flex gap-2" aria-hidden="true">
              <Pill tone="ok">Active</Pill>
              <Pill tone="muted">Inactive</Pill>
            </div>
          </div>

          <UserTable
            rows={rows}
            loading={isLoading}
            hasSearched={hasSearched}
            busyId={busyId}
            onEdit={openEdit}
            onToggleStatus={askToggleStatus}
            onDelete={askDelete}
          />

          <UsersPager
            page={page}
            loading={isLoading}
            fetching={isFetching}
            onPage={goToPage}
            onPageSize={changePageSize}
          />
        </section>

        <p className="sn-page__foot">
          {isFetching && !isLoading ? 'Refreshing… · ' : ''}
          {page?.totalRecords ?? rows.length} {(page?.totalRecords ?? rows.length) === 1 ? 'user' : 'users'}
          {page && page.totalPages > 1 ? ` · page ${page.pageNumber} of ${page.totalPages}` : ''}
          {dataUpdatedAt ? ` · updated ${new Date(dataUpdatedAt).toLocaleTimeString()}` : ''}
        </p>
      </div>

      <UserFormDialog
        open={Boolean(dialog)}
        mode={dialog?.mode || 'create'}
        row={dialog?.row || null}
        onClose={() => setDialog(null)}
        onNotify={(kind, title, message) => (snackbar[kind] || snackbar.info)({ title, message })}
        saving={saveUser.isPending}
        onSave={async form => {
          const created = !Number(form.id)
          const user = await saveUser.mutateAsync(form)

          snackbar.success({
            title: created ? 'User created' : 'User updated',
            message: created
              ? `“${fullName(user)}” was added. Link a practice so they can sign in.`
              : `Changes to “${fullName(user)}” were saved.`
          })

          return user
        }}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        tone={confirm?.tone || 'warn'}
        title={confirm?.title || ''}
        text={confirm?.text || ''}
        detail={confirm?.detail || ''}
        confirmLabel={confirm?.confirmLabel || 'Confirm'}
        busy={confirmBusy}
        onConfirm={() => void runConfirm()}
        onCancel={() => (confirmBusy ? null : setConfirm(null))}
      />

      <SnackbarStack items={items} onDismiss={dismiss} />
    </div>
  )
}
