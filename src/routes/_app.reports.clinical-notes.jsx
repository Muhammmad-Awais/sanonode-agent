import { createFileRoute } from '@tanstack/react-router'
import ClinicalNotes from '/src/views/Reports/ClinicalNotes/index'

export const Route = createFileRoute('/_app/reports/clinical-notes')({
  component: ClinicalNotes,
})