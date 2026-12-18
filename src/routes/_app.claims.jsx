/**
 * _app.claims.jsx — the route file for the Claims screen (`/claims`).
 * Same file-based convention as `_app.insurance.jsx`; the route tree is
 * regenerated automatically by `npm run dev` / `npm run build`.
 */
import { createFileRoute } from '@tanstack/react-router'
import Claims from '/src/views/Claims'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/claims')({
  component: () => <RoutePage component={Claims} path="/claims" />
})
