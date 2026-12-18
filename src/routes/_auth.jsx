import React, { Suspense, useEffect } from 'react';
import { Navigate, Outlet, createFileRoute, useLocation } from '@tanstack/react-router';
import { AnimatePresence } from 'framer-motion';
import { useAuth } from '/src/context/AuthContext';

export const Route = createFileRoute('/_auth')({
  component: AuthLayoutRoute,
});

function AuthLayoutRoute() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const location = useLocation();

  useEffect(() => {
    document.title = 'SanoNode Healthcare';
  }, []);

  if (isBootstrapping) {
    return (
      <div className="preloader-it" role="status" aria-live="polite">
        <div className="loader-pendulums" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return (
    <AnimatePresence>
      <Suspense
        fallback={
          <div className="preloader-it">
            <div className="loader-pendulums" />
          </div>
        }
      >
        <div className="hk-wrapper hk-pg-auth" data-footer="simple">
          <Outlet />
        </div>
      </Suspense>
    </AnimatePresence>
  );
}
