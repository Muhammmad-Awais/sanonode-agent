import { createFileRoute } from '@tanstack/react-router';
import ClinicalNotes from '/src/views/ClinicalNotes';

export const Route = createFileRoute('/_app/clinical-notes')({
  component: ClinicalNotes,
});