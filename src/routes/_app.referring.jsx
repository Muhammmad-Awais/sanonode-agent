/**
 * _app.referring.jsx — route for the Referring module.
 * ============================================================================
 * COPY TO:  src/routes/_app.referring.jsx
 *
 * Deliberately tiny, exactly like _app.patients.jsx: this file is a mount point,
 * not a screen. All referring logic lives in src/views/Referring, and there is no
 * auth, token or CSRF code here — which is what keeps a routing edit from
 * becoming a session bug.
 *
 * After copying, TanStack Router regenerates routeTree.gen.ts on the next
 * `npm run dev`, and /app/provider becomes available.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import Referring from '/src/views/Referring'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/referring')({
  component: () => <RoutePage component={Referring} path="/referring" />
})