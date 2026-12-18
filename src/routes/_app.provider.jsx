/**
 * _app.provider.jsx — route for the Provider module.
 * ============================================================================
 * COPY TO:  src/routes/_app.provider.jsx
 *
 * Deliberately tiny, exactly like _app.patients.jsx: this file is a mount point,
 * not a screen. All provider logic lives in src/views/Provider, and there is no
 * auth, token or CSRF code here — which is what keeps a routing edit from
 * becoming a session bug.
 *
 * After copying, TanStack Router regenerates routeTree.gen.ts on the next
 * `npm run dev`, and /app/provider becomes available.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import Provider from '/src/views/Provider'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/provider')({
  component: () => <RoutePage component={Provider} path="/provider" />
})