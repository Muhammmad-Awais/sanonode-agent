/**
 * _app.insurance.jsx — the route file for the Insurance screen.
 *
 * This is the file-based route convention the project already uses (see
 * `_app.patients.jsx`). TanStack Router's Vite plugin walks `src/routes/`, so
 * dropping this file in creates `/insurance` — no route-tree edit, no manual
 * registration. It is wrapped in the same `RoutePage` helper as Patients, so the
 * page title/permission plumbing is identical.
 *
 * After adding this file, the generated tree needs one rebuild (`npm run dev` or
 * `npm run build` regenerates it automatically).
 */
import { createFileRoute } from '@tanstack/react-router'
import Insurance from '/src/views/Insurance'
import { RoutePage } from '/src/utils/file-route-page.jsx'

export const Route = createFileRoute('/_app/insurance')({
  component: () => <RoutePage component={Insurance} path="/insurance" />
})
