/**
 * _app.procedures.jsx — the route file for the Procedures screen (`/procedures`).
 * Same file-based convention as `_app.diagnosis.jsx`; the route tree is
 * regenerated automatically by `npm run dev` / `npm run build`.
 */
import { createFileRoute } from '@tanstack/react-router'
import Procedures from '/src/views/Procedures'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/procedures')({
  component: () => <RoutePage component={Procedures} path="/procedures" />
})
