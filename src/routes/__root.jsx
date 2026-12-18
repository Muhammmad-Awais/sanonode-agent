import React from 'react';
import { Navigate, Outlet, createRootRoute } from '@tanstack/react-router';
import ScrollToTop from '/src/utils/ScrollToTop';
{/* useAuth not needed at root: each layout gate handles bootstrapping/redirects */}

export const Route = createRootRoute({
  component: RootComponent,
  notFoundComponent: () => <Navigate to="/auth/login" replace />,
});

function RootComponent() {
  return (
    <ScrollToTop>
      <Outlet />
    </ScrollToTop>
  );
}
