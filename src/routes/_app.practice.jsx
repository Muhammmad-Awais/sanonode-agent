/**
 * _app.practice.jsx — route for the Practice module.
 * ============================================================================
 * COPY TO:  src/routes/_app.practice.jsx
 *
 * Deliberately tiny, exactly like _app.patients.jsx: this file is a mount point,
 * not a screen. All practice logic lives in src/views/Practice, and there is no
 * auth, token or CSRF code here — which is what keeps a routing edit from
 * becoming a session bug.
 *
 * After copying, TanStack Router regenerates routeTree.gen.ts on the next
 * `npm run dev`, and /app/practice becomes available.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import Practice from '/src/views/Practice'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/practice')({
  component: () => <RoutePage component={Practice} path="/practice" />
})
