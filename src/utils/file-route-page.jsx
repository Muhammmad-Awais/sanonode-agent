import React from 'react';
import { Navigate, useLocation, useNavigate } from '@tanstack/react-router';
import PageAnimate from '/src/components/Animation/PageAnimate';
import { useAuth } from '/src/context/AuthContext';

/**
 * Which `right` (from the login / refresh / switch-practice response) a route
 * needs. Same keys the sidebar uses, so a hidden menu item is also an
 * unreachable URL. Routes not listed here (e.g. /welcome) need no right.
 * The longest matching prefix wins, so "/patients/12" is covered by "/patients".
 */
export const ROUTE_RIGHTS = Object.freeze({
  '/dashboard': 'Dashboard_view',
  '/patients': 'Patient_view',
  '/scheduler': 'Scheduler_view',
  '/claims': 'Claim_view',
  '/clinical-notes': 'Clinical_view',
  '/provider': 'Provider_view',
  '/tasks': 'Task_view',
  '/form-builder': 'Setting_view',
  '/provider-scheduler': 'ProviderScheduler_view',
  '/form-builder': 'form_builder',
  '/practice': 'Practices_view',
  '/diagnosis': 'Diagnosis_view',
  '/procedures': 'Procedure_view',
  '/insurance': 'Insurance_view',
  '/users': 'User_view',
  '/modules': 'Modules_view',
  '/facilities': 'Facilities_view',
});

export const rightForPath = (pathname = '') => {
  const match = Object.keys(ROUTE_RIGHTS)
    .filter((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  return match ? ROUTE_RIGHTS[match] : '';
};

export const RoutePage = ({ component: Component, path, right }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isBootstrapping, hasRight } = useAuth();

  const required = right === undefined ? rightForPath(path || location.pathname) : right;

  /* Rights arrive with the boot refresh; don't judge the URL before they do. */
  if (required && isBootstrapping) return null;

  /* No right for this module → back to no-permission (never to a blank
     screen and never to the login page — the user IS signed in). */
  if (required && !hasRight(required)) {
    return <Navigate to="/no-permission" replace />;
  }

  const routeProps = {
    history: {
      push: (to) => navigate({ to }),
      replace: (to) => navigate({ to, replace: true }),
    },
    location,
    match: {
      path,
      url: location.pathname,
      params: {},
    },
  };

  return <Component {...routeProps} />;
};

export const AnimatedRoutePage = (props) => (
  <PageAnimate>
    <RoutePage {...props} />
  </PageAnimate>
);
