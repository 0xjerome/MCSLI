import { describe, expect, it } from 'vitest';
import { canRoleAccessPath, homeRouteFor, postLoginPath, safeInternalPath } from './roles';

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
    expect(homeRouteFor('STUDENT')).toBe('/app');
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
  });

  it('does not treat a student as allowed on staff areas', () => {
    expect(canRoleAccessPath('STUDENT', '/admin')).toBe(false);
    expect(canRoleAccessPath('STUDENT', '/trainer/quizzes')).toBe(false);
    expect(canRoleAccessPath('ADMIN', '/admin/settings')).toBe(true);
    expect(canRoleAccessPath('TRAINER', '/trainer')).toBe(true);
  });
});
