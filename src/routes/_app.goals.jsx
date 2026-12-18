/**
 * _app.goals.jsx — Goals Route Handler
 * ============================================================================
 * Deliberately tiny. All UI lives in src/views/Goals so this file never needs
 * to change when the feature does. It contains NO auth code and NO hooks.
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import GoalsOverview from '/src/views/Goals'

export const Route = createFileRoute('/_app/goals')({
  component: GoalsOverview
})