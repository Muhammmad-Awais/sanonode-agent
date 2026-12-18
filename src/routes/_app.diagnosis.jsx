/**
 * _app.diagnosis.jsx — the route file for the Diagnosis screen (`/diagnosis`).
 * Same file-based convention as `_app.claims.jsx`; the route tree is
 * regenerated automatically by `npm run dev` / `npm run build`.
 */
import { createFileRoute } from '@tanstack/react-router'
import Diagnosis from '/src/views/Diagnosis'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/diagnosis')({
  component: () => <RoutePage component={Diagnosis} path="/diagnosis" />
})
