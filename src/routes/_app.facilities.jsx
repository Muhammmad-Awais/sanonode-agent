import { createFileRoute } from '@tanstack/react-router'
import Facilities from '../views/Facilities/index'

export const Route = createFileRoute('/_app/facilities')({
  component: Facilities,
})