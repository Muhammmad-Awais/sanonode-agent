import { createFileRoute } from '@tanstack/react-router';
import Patients from '/src/views/Patients';
import { RoutePage } from '/src/utils/file-route-page.jsx';

export const Route = createFileRoute('/_app/patients')({
    component: () => <RoutePage component={Patients} path="/patients" />,
});
