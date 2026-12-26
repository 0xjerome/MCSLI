import { LayoutDashboard, Users, ClipboardCheck, RotateCcw, ListChecks, FileText, MessageSquare } from 'lucide-react';
import { Shell, type NavItem } from './Shell';
import { useAuth } from '@/features/auth/AuthProvider';
import { hasAtLeast } from '@/domain/roles';
import type { UserRole } from '@/domain/types';

const trainerItems: NavItem[] = [
  { label: 'Dashboard', to: '/trainer', icon: LayoutDashboard, end: true, primary: true },
  { label: 'Students', to: '/trainer/students', icon: Users, primary: true },
  { label: 'Assessments', to: '/trainer/assessments', icon: ClipboardCheck, primary: true },
  { label: 'Reassessments', to: '/trainer/reassessments', icon: RotateCcw },
  { label: 'Quiz results', to: '/trainer/quizzes', icon: ListChecks },
  { label: 'Examinations', to: '/trainer/exams', icon: FileText },
  { label: 'Discussions', to: '/trainer/discussions', icon: MessageSquare, primary: true },
];

export function trainerNavItems(role: UserRole | null | undefined): NavItem[] {
  return hasAtLeast(role, 'TRAINER') ? trainerItems : [];
}

export default function TrainerLayout() {
  const { role } = useAuth();
  return <Shell items={trainerNavItems(role)} areaLabel="Trainer" areaTone="trainer" basePath="/trainer" />;
}
