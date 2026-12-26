import { describe, expect, it } from 'vitest';
import { hasPaidCourseAccess, isAwaitingPayment } from './access';

describe('paid course access', () => {
  it('opens the course only after the enrollment is active or completed', () => {
    expect(hasPaidCourseAccess('pending_payment')).toBe(false);
    expect(hasPaidCourseAccess('suspended')).toBe(false);
    expect(hasPaidCourseAccess('withdrawn')).toBe(false);
    expect(hasPaidCourseAccess(null)).toBe(false);
    expect(hasPaidCourseAccess('active')).toBe(true);
    expect(hasPaidCourseAccess('completed')).toBe(true);
  });

  it('treats pending_payment as awaiting confirmation', () => {
    expect(isAwaitingPayment('pending_payment')).toBe(true);
    expect(isAwaitingPayment('active')).toBe(false);
  });
});
