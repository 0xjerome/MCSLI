import { LayoutDashboard, Users, UserCog, UserPlus, BookOpen, ClipboardList, ShieldCheck, CreditCard, ClipboardCheck, FileText, Award, MessageSquare, LifeBuoy, Globe, Settings, ScrollText, BrainCircuit } from 'lucide-react';
import { Shell, type NavItem } from './Shell';
import { useAuth } from '@/features/auth/AuthProvider';
import { canAccessAdminArea, canRoleAccessPath, isRegistrar } from '@/domain/roles';
import type { UserRole } from '@/domain/types';

const adminItems: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true, primary: true },
  { label: 'Students', to: '/admin/students', icon: Users, primary: true },
  { label: 'Staff', to: '/admin/staff', icon: UserPlus },
  { label: 'Trainers', to: '/admin/trainers', icon: UserCog },
  { label: 'Courses', to: '/admin/courses', icon: BookOpen },
  { label: 'Cohorts', to: '/admin/cohorts', icon: Users },
  { label: 'AI Training', to: '/admin/ai-training', icon: BrainCircuit },
  { label: 'Enrollments', to: '/admin/enrollments', icon: ClipboardList },
  { label: 'Identity', to: '/admin/identity', icon: ShieldCheck },
  { label: 'Payments', to: '/admin/payments', icon: CreditCard, primary: true },
  { label: 'Assessments', to: '/admin/assessments', icon: ClipboardCheck },
  { label: 'Examinations', to: '/admin/exams', icon: FileText },
  { label: 'Certificates', to: '/admin/certificates', icon: Award },
  { label: 'Discussions', to: '/admin/discussions', icon: MessageSquare },
  { label: 'Support', to: '/admin/support', icon: LifeBuoy, primary: true },
  { label: 'Website', to: '/admin/content', icon: Globe },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
  { label: 'Audit log', to: '/admin/audit', icon: ScrollText },
];

export function adminNavItems(role: UserRole | null | undefined): NavItem[] {
  if (!canAccessAdminArea(role)) return [];
  return adminItems.filter((item) => canRoleAccessPath(role, item.to));
}

export default function AdminLayout() {
  const { role } = useAuth();
  const registrar = isRegistrar(role);
  return (
    <Shell
      items={adminNavItems(role)}
      areaLabel={registrar ? 'Admissions & Finance' : 'Admin'}
      areaTone="admin"
      basePath="/admin"
    />
  );
}
