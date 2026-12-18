import React, { Suspense, useEffect } from 'react';
import { Outlet, createFileRoute, useNavigate, useLocation } from '@tanstack/react-router';
import LayoutClassic from '/src/layout/MainLayout/ClassicLayout';
import { ChromeProvider } from '/src/layout/ChromeContext';
import { useAuth } from '/src/context/AuthContext';
import { mustResetPassword } from '/src/services/authStorage';

export const Route = createFileRoute('/_app')({
  component: AppLayoutRoute,
});

function AppLayoutRoute() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    isAuthenticated,
    isBootstrapping,
    mustResetPassword: passwordResetRequired,
  } = useAuth();

  const requiresPasswordReset = passwordResetRequired || mustResetPassword(user);
  const isLoginPage = location.pathname === '/auth/login';
  const blocked = !isBootstrapping && !isLoginPage && (!isAuthenticated || requiresPasswordReset);

  useEffect(() => {
    if (blocked) {
      navigate({ to: '/auth/login', replace: true });
    }
  }, [blocked, navigate]);

  if (isBootstrapping || blocked) {
    return (
      <div className="preloader-it" role="status" aria-live="polite">
        <div className="loader-pendulums" />
      </div>
    );
  }

  /*
   * Fail closed (HIPAA §3.1.3 / §4.4): never mount LayoutClassic or PHI-bearing
   * child routes while unauthenticated or while a forced password reset is pending.
   */
  if (blocked) {
    return null;
  }

  return (
    <Suspense
      fallback={
        <div className="preloader-it">
          <div className="loader-pendulums" />
        </div>
      }
    >
      <ChromeProvider>
        <LayoutClassic>
          <Outlet />
        </LayoutClassic>
      </ChromeProvider>
    </Suspense>
  );
}
