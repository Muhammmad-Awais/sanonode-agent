/**
 * _app.provider-scheduler.jsx — route for the Provider Scheduler module.
 * ============================================================================
 * COPY TO:  src/routes/_app.provider-scheduler.jsx
 *
 * Deliberately tiny, exactly like _app.patients.jsx: this file is a mount point,
 * not a screen. All provider-scheduler logic lives in
 * src/views/ProviderScheduler, and there is no auth, token or CSRF code here —
 * which is what keeps a routing edit from becoming a session bug.
 *
 * After copying, TanStack Router regenerates routeTree.gen.ts on the next
 * `npm run dev`, and /app/provider-scheduler becomes available.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import ProviderScheduler from '/src/views/ProviderScheduler'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/provider-scheduler')({
  component: () => <RoutePage component={ProviderScheduler} path="/provider-scheduler" />
})