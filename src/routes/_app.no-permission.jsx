import { createFileRoute } from '@tanstack/react-router'
import NoPermission from '/src/views/NoPermission'
import { ChromeHidden } from '/src/layout/ChromeContext'

export const Route = createFileRoute('/_app/no-permission')({
  component: () => (
    <>
      <ChromeHidden />
      <NoPermission />
    </>
  ),
})