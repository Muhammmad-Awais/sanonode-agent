import { createFileRoute } from '@tanstack/react-router';
import Tasks from '/src/views/Tasks';
import { RoutePage } from '/src/utils/file-route-page.jsx';

export const Route = createFileRoute('/_app/tasks')({
  component: () => <RoutePage component={Tasks} path="/tasks" />,
});
