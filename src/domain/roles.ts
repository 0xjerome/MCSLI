import type { UserRole } from './types';

const rank: Record<UserRole, number> = { STUDENT: 0, TRAINER: 1, REGISTRAR: 1, ADMIN: 2, SUPER_ADMIN: 3 };

export function isStaff(role: UserRole | null | undefined): boolean {
  return role === 'TRAINER' || role === 'REGISTRAR' || role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export function isAdmin(role: UserRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export function isRegistrar(role: UserRole | null | undefined): boolean {
  return role === 'REGISTRAR';
}

/** Admin area: full administrators and the admissions/finance registrar. */
export function canAccessAdminArea(role: UserRole | null | undefined): boolean {
  return isAdmin(role) || isRegistrar(role);
}

export function hasAtLeast(role: UserRole | null | undefined, required: UserRole): boolean {
  if (!role) return false;
  // REGISTRAR is a parallel staff role, not a step on the trainer → admin ladder.
  if (role === 'REGISTRAR' || required === 'REGISTRAR') {
    return role === required || (required === 'STUDENT' && role === 'REGISTRAR') || (required === 'REGISTRAR' && isAdmin(role));
  }
  return rank[role] >= rank[required];
}

/** Human label for staff screens. REGISTRAR is shown as Admissions & Finance. */
export function roleLabel(role: UserRole | null | undefined): string {
  if (role === 'REGISTRAR') return 'Admissions & Finance';
  if (role === 'SUPER_ADMIN') return 'Super admin';
  if (role === 'ADMIN') return 'Administrator';
  if (role === 'TRAINER') return 'Trainer';
  if (role === 'STUDENT') return 'Student';
  return '';
}

/** Where a user lands after login. */
export function homeRouteFor(role: UserRole | null | undefined): string {
  switch (role) {
    case 'TRAINER':
      return '/trainer';
    case 'REGISTRAR':
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return '/admin';
    default:
      return '/app';
  }
}

/** Same-origin path only. Rejects protocol-relative and absolute URLs. */
export function safeInternalPath(from: string | null | undefined): string | null {
  if (!from) return null;
  if (!from.startsWith('/') || from.startsWith('//') || from.includes('\\')) return null;
  return from;
}

function pathOnly(path: string): string {
  return path.split(/[?#]/)[0] ?? path;
}

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

const AUTH_PATHS = new Set(['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/accept-invite']);

/** Screens a registrar may open. Everything else under /admin is administrator-only. */
const REGISTRAR_ADMIN_PREFIXES = [
  '/admin/students',
  '/admin/enrollments',
  '/admin/cohorts',
  '/admin/payments',
  '/admin/support',
  '/admin/notifications',
  '/admin/profile',
];

export function canRegistrarAccessAdminPath(path: string): boolean {
  const pathname = pathOnly(path);
  if (pathname === '/admin') return true;
  return REGISTRAR_ADMIN_PREFIXES.some((base) => isUnder(pathname, base));
}

/** Whether `role` is allowed to open this in-app path (UX check; the database still enforces access). */
export function canRoleAccessPath(role: UserRole | null | undefined, path: string): boolean {
  const safe = safeInternalPath(path);
  if (!safe || !role) return false;
  const pathname = pathOnly(safe);
  if (AUTH_PATHS.has(pathname)) return false;
  if (isUnder(pathname, '/admin')) {
    if (isAdmin(role)) return true;
    if (isRegistrar(role)) return canRegistrarAccessAdminPath(pathname);
    return false;
  }
  if (isUnder(pathname, '/trainer')) return role === 'TRAINER' || isAdmin(role);
  if (isUnder(pathname, '/app')) return hasAtLeast(role, 'STUDENT');
  return true;
}

/**
 * Destination after a successful login. Honours a remembered `from` path only when
 * the signed-in role may open it; otherwise sends the user to their own home.
 */
export function postLoginPath(role: UserRole | null | undefined, from?: string | null): string {
  const safe = safeInternalPath(from);
  if (safe && canRoleAccessPath(role, safe)) return safe;
  return homeRouteFor(role);
}

/** Who may change whose role. Only SUPER_ADMIN may grant ADMIN/SUPER_ADMIN. ADMIN may grant REGISTRAR. */
export function canAssignRole(actor: UserRole, target: UserRole): boolean {
  if (actor === 'SUPER_ADMIN') return true;
  if (actor === 'ADMIN') return target === 'STUDENT' || target === 'TRAINER' || target === 'REGISTRAR';
  return false;
}
