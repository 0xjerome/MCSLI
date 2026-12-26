import type { EnrollmentStatus } from './types';

/** Enrollment statuses that mean Month 1 payment has been confirmed and the course may open. */
export function hasPaidCourseAccess(status: EnrollmentStatus | null | undefined): boolean {
  return status === 'active' || status === 'completed';
}

/** Enrolled, but Month 1 payment is not yet confirmed. */
export function isAwaitingPayment(status: EnrollmentStatus | null | undefined): boolean {
  return status === 'pending_payment';
}
