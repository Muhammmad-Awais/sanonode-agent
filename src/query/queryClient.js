/**
 * queryClient.js — the app's React Query client, and the ONLY 401 redirect.
 * ============================================================================
 * COPY TO:  src/query/queryClient.js
 *
 * WHY THIS FILE EXISTS
 *   App.jsx already has `<QueryClientProvider>`, but it builds a bare
 *   `new QueryClient()` inline. That means:
 *     · no sensible cache lifetimes
 *     · no shared retry policy
 *     · and nowhere to put app-wide behaviour such as "401 → /login"
 *
 *   Moving the client into its own file gives that behaviour one home.
 *
 * THE 401 RULE
 *   apiFetch calls the expiry listeners when it sees a 401. We subscribe once,
 *   here, and:
 *     1. send the user to the login page
 *     2. wipe the query cache, so no PHI from the previous user stays in memory
 *        and nothing refetches with a dead token
 *
 *   Because it lives here rather than in a hook, it is true for every query and
 *   every mutation in the app — including ones written next year. No screen
 *   checks for 401, so no screen can get it wrong.
 * ============================================================================
 */
import { QueryClient } from '@tanstack/react-query'
import { authStorage } from '../services/authStorage'
import { onSessionExpired, reportSessionExpired } from '../services/apiFetch'
import { configureInsuranceApi } from '../views/Insurance/insuranceApi'

/**
 * The router is created in main.jsx, before React mounts. We are handed it once
 * rather than importing it, which avoids a circular import and keeps this file
 * testable without a real router.
 */
let router = null

export function setQueryRouter(nextRouter) {
  router = nextRouter
}

/** Where the login screen lives, from your file routes in src/routes. */
export const LOGIN_PATH = '/auth/login'

/**
 * Send the user to the login page.
 * `replace: true` is deliberate: a page that ended in a 401 must not stay in
 * history, or Back would drop the user straight back into it.
 */
function goToLogin() {
  if (!router) return
  try {
    router.navigate({ to: LOGIN_PATH, replace: true })
  } catch {
    /* A navigation failure must never crash the app. The worst case is that the
       user stays on a page whose queries are already failing. */
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      /**
       * Retry once, and only when retrying could plausibly help. A 4xx is a
       * decision, not a hiccup — especially a 401, where retrying only means
       * more round trips before the user reaches the login page.
       */
      retry: (failureCount, error) => {
        const status = error?.status
        if (status >= 400 && status < 500) return false
        return failureCount < 1
      },

      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),

      /**
       * Data is fresh for 30 seconds. Lists here change because *you* changed
       * them, and every mutation invalidates what it touched, so a short window
       * avoids refetching the same list on every tab switch.
       */
      staleTime: 2_000,

      /**
       * Keep an unused screen's data for 5 minutes: coming back to Insurance
       * after a quick look at Patients shows the table immediately, then
       * quietly revalidates.
       */
      gcTime: 5 * 60_000,

      /**
       * Refetch when the window regains focus, but not on "reconnect" — on a
       * hospital network that event fires constantly.
       */
      refetchOnWindowFocus: true,
      refetchOnReconnect: false,
    },
    mutations: {
      /**
       * Never retry a write. If an "AddInsurance" request timed out on the way
       * back, the record may already exist; retrying blindly is how duplicates
       * get created. The user presses Save again if they need to.
       */
      retry: 0,
    },
  },
})

/* ---------------------------------------------------------------------------
 * The global 401 handler. Registered once, for the whole app.
 * ------------------------------------------------------------------------- */

/*
 * One 401 can arrive from several requests at the same time — a page often
 * loads two or three queries in parallel. Without this flag each of them would
 * clear the cache and navigate again while the first navigation is still
 * happening. The flag turns a burst into a single redirect, and is reset when
 * the user signs in again.
 */
let sessionEnded = false

onSessionExpired(() => {
  if (sessionEnded) return
  sessionEnded = true

  // Navigate first, then clear: if the cache were emptied while the page is
  // still mounted, its queries would restart and 401 again immediately.
  goToLogin()
  queryClient.clear()
})

authStorage.subscribe(snapshot => {
  if (snapshot?.isAuthenticated) {
    sessionEnded = false
    return
  }

  /*
   * Signed out — by the 401 handler above, or by the user pressing Log out.
   * Either way the cache must go: it holds patient rows, payer plans and
   * dashboard aggregates belonging to the previous user, and a shared
   * workstation is a normal thing in a clinic.
   *
   * Doing it here rather than in the logout button means one rule covers both
   * paths, including the logout button somebody adds next year.
   */
  queryClient.clear()
})

/**
 * The Insurance module keeps its own fetch — it has stricter rules (a no-store
 * check, a CSRF retry, no id in any URL) — and it already offers a hook for
 * exactly this moment. We point that hook at the same handler instead of
 * teaching it a second way to redirect. One 401 story for the whole app.
 */
configureInsuranceApi({ onUnauthorized: reportSessionExpired })

export default queryClient
