import { createFileRoute } from '@tanstack/react-router';
import Users from '/src/views/Users';
import { RoutePage } from '/src/utils/file-route-page.jsx';

export const Route = createFileRoute('/_app/users')({
    component: () => <RoutePage component={Users} path="/users" />,
});
