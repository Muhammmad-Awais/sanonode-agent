import * as Icons from 'tabler-icons-react';

// `right` = key of the login response's `right` map that must be true for the
// item to show. A parent with children (Settings) shows when ANY child shows.

export const SidebarMenu = [
    {
        group: '',
        contents: [
            {
                name: 'Dashboard',
                right: 'Dashboard_view',
                icon: <Icons.LayoutDashboard />,
                path: '/dashboard',
            },
            {
                name: 'Patients',
                right: 'Patient_view',
                icon: <Icons.Stethoscope />,
                path: '/patients',
            },
            {
                name: 'Scheduler',
                right: 'Scheduler_view',
                icon: <Icons.CalendarEvent />,
                path: '/scheduler',
            },
            {
                name: 'Claims',
                right: 'Claim_view',
                icon: <Icons.FileInvoice />,
                path: '/claims',
            },
            {
                name: 'Clinical Notes',
                right: 'Clinical_view',
                icon: <Icons.Notes />,
                path: '/clinical-notes',
            },
            {
                name: 'Providers',
                right: 'Provider_view',
                icon: <Icons.UserPlus />,
                childrens: [
                    {
                        name: 'Providers List',
                        right: 'Provider_view',
                        icon: <Icons.UserPlus />,
                        path: '/provider',
                    },
                    {
                        name: 'Referring',
                        right: 'Provider_view',
                        icon: <Icons.UserCheck />,
                        path: '/referring',
                    },
                ],
            },
            {
                name: 'Settings',
                icon: <Icons.Settings />,
                id: 'sidebar-settings',
                childrens: [
                    {
                        name: 'Prov. Scheduler',
                        right: 'ProviderScheduler_view',
                        icon: <Icons.CalendarTime />,
                        path: '/provider-scheduler',
                    },
                    {
                        name: 'Form Builder',
                        right: 'form_builder',
                        icon: <Icons.Forms />,
                        path: '/form-builder',
                    },
                    {
                        name: 'Practices',
                        right: 'Practices_view',
                        icon: <Icons.Users />,
                        path: '/practice',
                    },
                    {
                        name: 'Diagnosis',
                        right: 'Diagnosis_view',
                        icon: <Icons.ReportMedical />,
                        path: '/diagnosis',
                    },
                    {
                        name: 'Procedures',
                        right: 'Procedure_view',
                        icon: <Icons.ListNumbers />,
                        path: '/procedures',
                    },
                    {
                        name: 'Insurance',
                        right: 'Insurance_view',
                        icon: <Icons.ShieldCheck />,
                        path: '/insurance',
                    },
                    {
                        name: 'Users',
                        right: 'User_view',
                        icon: <Icons.Users />,
                        path: '/users',
                    },
                    {
                        name: 'Modules',
                        right: 'Modules_view',
                        icon: <Icons.Apps />,
                        path: '/modules',
                    },
                    {
                        name: 'Goals',
                        right: 'Goals_view',
                        icon: <Icons.Target />,
                        path: '/goals',
                    },
                    {
                        name: 'Facilities',
                        right: 'Facilities_view',
                        icon: <Icons.Building />,
                        path: '/facilities',
                    },
                    {
                        name: 'Tasks',
                        right: 'Task_view',
                        icon: <Icons.Checklist />,
                        path: '/tasks',
                    },
                    {
                        name: "Support",
                        right: 'Facilities_view',
                        icon: <Icons.Headset />,
                        path: "/support",
                    },
                ],
            },
        ],
    },
];
