/**
 * _app.modules.jsx → copy to: src/routes/_app.modules.jsx
 * ============================================================================
 * Deliberately tiny. All UI lives in src/views/Modules so this file never needs
 * to change when the feature does. It contains NO auth code and NO hooks, which
 * is what keeps it immune to the "hooks pasted below the component" crash.
 *
 * After copying, TanStack Router regenerates routeTree.gen.ts on the next
 * `npm run dev`, and /app/modules becomes available.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import ModulesOverview from '/src/views/Modules'

export const Route = createFileRoute('/_app/modules')({
  component: ModulesOverview
})
