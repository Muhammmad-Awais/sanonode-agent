import { createFileRoute } from '@tanstack/react-router'
import Support from '../views/Support/index'

export const Route = createFileRoute('/_app/support')({
  component: Support,
})