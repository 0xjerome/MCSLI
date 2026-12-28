import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { canRoleAccessPath, hasAtLeast, homeRouteFor, postLoginPath } from '@/domain/roles';
import { hasPaidCourseAccess, isAwaitingPayment } from '@/domain/access';
import type { UserRole } from '@/domain/types';
import { PageLoader, Alert, ErrorState } from '@/components/ui/Misc';
import { Button, ButtonLink } from '@/components/ui/Button';
import { StaffMfaGate } from '@/features/auth/Mfa';
import { useMyEnrollment } from '@/features/student/useEnrollment';
import { EnrollmentRequired } from '@/features/student/EnrollmentRequired';

/**
 * Route guard. Redirects anonymous users to /login (remembering where they were going) and
 * sends a signed-in user whose role cannot open the area back to their own home. This is a UX
 * layer only: the database enforces authorisation regardless of what the client renders.
 */
export function RequireAuth({ minRole, exactRoles }: { minRole?: UserRole; exactRoles?: UserRole[] }) {
  const { session, profile, loading, configured, role, profileError, refreshProfile, signOut } = useAuth();
  const location = useLocation();

  if (!configured) return <NotConfigured />;
  if (loading) return <PageLoader label="Checking your session" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (!profile) {
    return (
      <div className="container-x py-16">
        <ErrorState
          title="We could not load your profile"
          description={profileError ?? 'Your account is signed in, but the MCSLI profile is missing. Try again, or contact MCSLI support.'}
          onRetry={() => void refreshProfile()}
        />
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }
  if (profile.account_status === 'suspended') {
    return (
      <div className="container-x py-16">
        <Alert tone="danger" title="Your account is suspended">
          Please contact MCSLI at info@mcsli.org or 0701806993 for assistance.
        </Alert>
      </div>
    );
  }
  const ok = exactRoles ? exactRoles.includes(role!) : minRole ? hasAtLeast(role, minRole) : true;
  if (!ok) return <Navigate to={homeRouteFor(role)} replace />;
  // Trainer and admin areas: two-factor challenge / enforced enrolment (the database enforces it too).
  const staffArea =
    (exactRoles ?? []).some((r) => r === 'TRAINER' || r === 'REGISTRAR' || r === 'ADMIN' || r === 'SUPER_ADMIN') ||
    minRole === 'ADMIN' ||
    minRole === 'SUPER_ADMIN' ||
    minRole === 'TRAINER';
  if (staffArea) {
    return (
      <StaffMfaGate>
        <Outlet />
      </StaffMfaGate>
    );
  }
  return <Outlet />;
}

/** Sends a signed-in user away from an admin screen their role cannot open. */
export function RequireAdminPath() {
  const { role } = useAuth();
  const location = useLocation();
  if (!canRoleAccessPath(role, location.pathname + location.search)) {
    return <Navigate to={homeRouteFor(role)} replace />;
  }
  return <Outlet />;
}

/**
 * Course pages, lessons, practice, quizzes, assessments, exams, progress and certificates.
 * Unenrolled students see the enrollment prompt. Enrolled students whose Month 1 payment
 * is not confirmed are sent to /app/payments. The database still enforces the same rule.
 */
export function RequirePaidAccess() {
  const { enrollment, isLoading, error, refetch } = useMyEnrollment();
  const location = useLocation();

  if (isLoading) return <PageLoader label="Checking your enrollment" />;
  if (error) {
    return (
      <ErrorState
        title="We could not check your enrollment"
        description="Course access depends on your enrollment and payment status. Try again in a moment."
        onRetry={() => void refetch()}
      />
    );
  }
  if (!enrollment) return <EnrollmentRequired title="Course access" />;
  if (isAwaitingPayment(enrollment.status)) {
    return <Navigate to="/app/payments" replace state={{ from: location.pathname, paymentRequired: true }} />;
  }
  if (!hasPaidCourseAccess(enrollment.status)) {
    return (
      <div className="container-x py-16">
        <Alert tone="warning" title="This enrollment is not active">
          Course pages open after your enrollment is active. Contact MCSLI via Help if you need assistance.
        </Alert>
        <ButtonLink to="/app/help" variant="outline" className="mt-4">
          Get help
        </ButtonLink>
      </div>
    );
  }
  return <Outlet />;
}

/** Sends already-authenticated users away from the auth pages. */
export function RedirectIfAuthed() {
  const { session, role, loading, configured } = useAuth();
  const location = useLocation();
  if (!configured) return <Outlet />;
  if (loading) return <PageLoader />;
  if (session && role) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={postLoginPath(role, from)} replace />;
  }
  return <Outlet />;
}

export function NotConfigured() {
  return (
    <div className="container-x py-16">
      <div className="mx-auto max-w-xl">
        <Alert tone="warning" title="The learning platform is not connected yet">
          <p>
            This deployment has no Supabase project configured, so login, registration and the learning dashboard are unavailable. The
            public website works normally.
          </p>
          <p className="mt-2 text-sm">
            Developers: copy <code>.env.example</code> to <code>.env.local</code> and set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>. See the README for database setup.
          </p>
        </Alert>
        <ButtonLink to="/" variant="outline" className="mt-4">
          Back to the website
        </ButtonLink>
      </div>
    </div>
  );
}
