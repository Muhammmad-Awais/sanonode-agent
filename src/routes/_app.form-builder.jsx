import { createFileRoute } from '@tanstack/react-router';
import FormBuilder from '/src/views/FormBuilder';

export const Route = createFileRoute('/_app/form-builder')({
  component: FormBuilder,
});
