import { describe, expect, it } from 'vitest';
import { canAssignRole, canRoleAccessPath, homeRouteFor, isAdmin, isStaff, postLoginPath, safeInternalPath } from './roles';

describe('safeInternalPath', () => {
  it('accepts same-origin paths and rejects open redirects', () => {
    expect(safeInternalPath('/app/lessons/abc')).toBe('/app/lessons/abc');
    expect(safeInternalPath('/admin?tab=1')).toBe('/admin?tab=1');
    expect(safeInternalPath('https://evil.example/admin')).toBeNull();
    expect(safeInternalPath('//evil.example')).toBeNull();
    expect(safeInternalPath('/\\evil')).toBeNull();
    expect(safeInternalPath(null)).toBeNull();
  });
});

describe('postLoginPath', () => {
  it('sends each role to its own home when there is no remembered path', () => {
    expect(postLoginPath('STUDENT')).toBe('/app');
    expect(postLoginPath('TRAINER')).toBe('/trainer');
    expect(postLoginPath('ADMIN')).toBe('/admin');
    expect(postLoginPath('SUPER_ADMIN')).toBe('/admin');
    expect(postLoginPath('REGISTRAR')).toBe('/admin');
    expect(homeRouteFor('STUDENT')).toBe('/app');
    expect(homeRouteFor('REGISTRAR')).toBe('/admin');
  });

  it('honours from only when the signed-in role may open it', () => {
    expect(postLoginPath('STUDENT', '/app/lessons/abc')).toBe('/app/lessons/abc');
    expect(postLoginPath('STUDENT', '/admin')).toBe('/app');
    expect(postLoginPath('STUDENT', '/admin/students')).toBe('/app');
    expect(postLoginPath('STUDENT', '/trainer')).toBe('/app');
    expect(postLoginPath('TRAINER', '/trainer/students')).toBe('/trainer/students');
    expect(postLoginPath('TRAINER', '/admin')).toBe('/trainer');
    expect(postLoginPath('TRAINER', '/app/course')).toBe('/app/course');
    expect(postLoginPath('ADMIN', '/admin/payments')).toBe('/admin/payments');
    expect(postLoginPath('ADMIN', '/app')).toBe('/app');
    expect(postLoginPath('ADMIN', '/login')).toBe('/admin');
    expect(postLoginPath('REGISTRAR', '/admin/payments')).toBe('/admin/payments');
    expect(postLoginPath('REGISTRAR', '/admin/cohorts/abc')).toBe('/admin/cohorts/abc');
    expect(postLoginPath('REGISTRAR', '/admin/settings')).toBe('/admin');
    expect(postLoginPath('REGISTRAR', '/admin/staff')).toBe('/admin');
    expect(postLoginPath('REGISTRAR', '/trainer')).toBe('/admin');
  });

  it('does not treat a student as allowed on staff areas', () => {
    expect(canRoleAccessPath('STUDENT', '/admin')).toBe(false);
    expect(canRoleAccessPath('STUDENT', '/trainer/quizzes')).toBe(false);
    expect(canRoleAccessPath('ADMIN', '/admin/settings')).toBe(true);
    expect(canRoleAccessPath('TRAINER', '/trainer')).toBe(true);
  });

  it('lets a registrar open admissions screens and hides administrator screens', () => {
    expect(isStaff('REGISTRAR')).toBe(true);
    expect(isAdmin('REGISTRAR')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/students/abc')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/enrollments')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/cohorts')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/payments')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/support/t1')).toBe(true);
    expect(canRoleAccessPath('REGISTRAR', '/admin/staff')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/settings')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/courses')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/audit')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/identity')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/certificates')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/admin/ai-training')).toBe(false);
    expect(canRoleAccessPath('REGISTRAR', '/trainer')).toBe(false);
    expect(canAssignRole('ADMIN', 'REGISTRAR')).toBe(true);
    expect(canAssignRole('REGISTRAR', 'TRAINER')).toBe(false);
    expect(canAssignRole('TRAINER', 'REGISTRAR')).toBe(false);
  });
});
