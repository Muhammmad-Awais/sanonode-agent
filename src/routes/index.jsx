import React from 'react';
import { Navigate, createFileRoute } from '@tanstack/react-router';
import { useAuth } from '../context/AuthContext';
import { SidebarMenu } from '../layout/Sidebar/SidebarMenu';
import { hasAnyRight } from '../utils/rights';

/* After sign-in (Login pushes "/") — find the first module the user has rights for.
   This replaces the hard-coded Dashboard redirect with smart routing based on permissions. */
export const Route = createFileRoute('/')({
  component: () => {
    const { hasRight, rights, isAuthenticated, isBootstrapping } = useAuth();

    // Direct entry / logged-out: the _app guard never mounts here (index is a
    // root child, not under _app), so route explicitly instead of returning null.
    if (isBootstrapping) {
      return (
        <div className="preloader-it" role="status" aria-live="polite">
          <div className="loader-pendulums" />
        </div>
      );
    }
    if (!isAuthenticated) {
      return <Navigate to="/auth/login" replace />;
    }

    // Flatten SidebarMenu into [{ name, path, right, group }] leaf links.
    const flattenMenu = (menu = []) =>
      menu.flatMap(group =>
        (group.contents || []).flatMap(item =>
          item.childrens
            ? item.childrens.map(child => ({ ...child, group: item.name }))
            : [{ ...item, group: '' }]
        )
      );

    const allMenuItems = flattenMenu(SidebarMenu);

    // Find the first route in SidebarMenu order that the user has permission for
    const firstAllowedRoute = allMenuItems
      .filter(item => item.path && (!item.right || hasRight(item.right)))
      .map(item => item.path)[0];

    if (firstAllowedRoute) {
      return <Navigate to={firstAllowedRoute} replace />;
    } else if (hasAnyRight(rights) && hasRight('Dashboard_view')) {
      return <Navigate to="/dashboard" replace />;
    } else if (hasAnyRight(rights)) {
      // If user has rights but no matching menu item is found (e.g., only settings rights)
      return <Navigate to="/no-permission" replace />;
    }

    // If no rights at all, the RoutePage guard will redirect to /no-permission
    return null;
  },
});
