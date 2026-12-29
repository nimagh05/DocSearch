import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { fa } from '../i18n/fa';
import { useToast } from './Toast';

export interface ProtectedRouteProps {
  children: ReactNode;
  requiredRole?: string;
}

export function ProtectedRoute({ children, requiredRole }: ProtectedRouteProps) {
  const { user, isAuthenticated, isInitializing, wasExplicitLogout } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const hasNotifiedRef = useRef(false);

  const isMissingRole =
    !isInitializing &&
    isAuthenticated &&
    Boolean(requiredRole) &&
    !(user?.roles.includes(requiredRole as string) ?? false);

  useEffect(() => {
    if (!isMissingRole) {
      hasNotifiedRef.current = false;
      return;
    }
    if (hasNotifiedRef.current) {
      return;
    }
    hasNotifiedRef.current = true;
    showToast(fa.admin.unauthorizedToast, 'error', 5000);
    navigate('/collections', { replace: true });
  }, [isMissingRole, navigate, showToast]);

  if (isInitializing) {
    return (
      <div
        className="mx-auto flex min-h-dvh w-full max-w-[1200px] items-center justify-center gap-2.5 px-4 py-10 text-sm text-muted"
        role="status"
        aria-live="polite"
      >
        <LoaderCircle
          className="h-5 w-5 shrink-0 animate-spin text-brand motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span>{fa.common.loading}</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={wasExplicitLogout ? undefined : { from: location }}
      />
    );
  }

  if (isMissingRole) {
    return null;
  }

  return <>{children}</>;
}
