/**
 * App.jsx — CHANGED: the query client now comes from query/queryClient.js.
 * ============================================================================
 * COPY TO:  src/App.jsx   (replaces the current file — 3 lines differ)
 *
 * BEFORE
 *     const queryClient = new QueryClient()            // inline, bare, no rules
 *
 * AFTER
 *     import queryClient from './query/queryClient'    // configured once
 *
 * Two lines disappeared and two appeared. Everything else is exactly as you had
 * it — the ToastContainer, the devtools, the chunk-reload cleanup.
 *
 * ALSO CHANGED (refresh-token work): <AuthProvider> wraps the router.
 * It is what turns a reload into a silent refresh instead of a trip to /login,
 * and it is where every component reads the user and their rights from. It sits
 * INSIDE QueryClientProvider because it needs nothing from the cache, and
 * OUTSIDE RouterProvider because the route guard reads it.
 *
 * WHAT YOU GET
 *   · sensible cache lifetimes and a retry policy that does not hammer a failed
 *     endpoint
 *   · the global 401 → /login rule, because queryClient.js is now loaded by the
 *     same import that provides the provider. You do not have to remember to
 *     start it.
 * ============================================================================
 */
import React, { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { RouterProvider } from '@tanstack/react-router';
import { ToastContainer } from 'react-toastify';
import "bootstrap/js/src/collapse";
import 'react-toastify/dist/ReactToastify.css';
import queryClient from './query/queryClient';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './theme/ThemeProvider';
import { RealtimeProvider } from './realtime/RealtimeProvider';

function App({ router }) {
  useEffect(() => {
    sessionStorage.removeItem('chunk-reload');
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* The session lives in memory; this provider renews it from the HttpOnly
          refresh cookie on load and hands components the user and their rights.
          It never puts a token in Context — see context/AuthContext.jsx. */}
      <AuthProvider>
        {/* Per-user colours: loads the signed-in user's theme and applies it to
            <html>; the Users › Design Customizations tab previews/saves through it. */}
        <ThemeProvider>
          {/* Realtime (SignalR): one hub connection for the signed-in session.
              Starts after login, stops on sign-out, re-joins groups on reconnect.
              Domain handlers (appointments…) live in src/realtime/handlers. */}
          <RealtimeProvider>
            <RouterProvider router={router} />
          </RealtimeProvider>
        </ThemeProvider>
      </AuthProvider>
      <ToastContainer newestOnTop limit={4} />
      {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}

export default App;
