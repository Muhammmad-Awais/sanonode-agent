import { createFileRoute } from '@tanstack/react-router'
import Profile from '../views/Profiles/Profile/index'

export const Route = createFileRoute('/_app/profile')({
  component: Profile,
})