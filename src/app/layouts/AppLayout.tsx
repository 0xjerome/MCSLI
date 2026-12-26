import { Home, BookOpen, Hand, ClipboardCheck, MessageSquare, TrendingUp, CreditCard, LifeBuoy, Award, FileText, Sparkles, ClipboardList, ListChecks } from 'lucide-react';
import { Shell, type NavItem } from './Shell';
import { useMyEnrollment } from '@/features/student/useEnrollment';
import { hasPaidCourseAccess } from '@/domain/access';

const enrolledItems: NavItem[] = [
  { label: 'Home', to: '/app', icon: Home, end: true, primary: true },
  { label: 'My Course', to: '/app/course', icon: BookOpen, primary: true },
  { label: 'Practice', to: '/app/practice', icon: Hand, primary: true },
  { label: 'Quizzes', to: '/app/quizzes', icon: ListChecks },
  { label: 'Assessments', to: '/app/assessments', icon: ClipboardCheck },
  { label: 'Exams', to: '/app/exams', icon: FileText },
  { label: 'Discussion', to: '/app/discussions', icon: MessageSquare },
  { label: 'Progress', to: '/app/progress', icon: TrendingUp, primary: true },
  { label: 'Payments', to: '/app/payments', icon: CreditCard },
  { label: 'Certificate', to: '/app/certificate', icon: Award },
  { label: 'AI features', to: '/app/ai', icon: Sparkles },
  { label: 'Help', to: '/app/help', icon: LifeBuoy },
];

/** Pages an unenrolled student can open without being bounced or shown a gate. */
const unenrolledItems: NavItem[] = [
  { label: 'Enroll', to: '/app/onboarding', icon: ClipboardList, end: true, primary: true },
  { label: 'Discussion', to: '/app/discussions', icon: MessageSquare, primary: true },
  { label: 'AI features', to: '/app/ai', icon: Sparkles },
  { label: 'Help', to: '/app/help', icon: LifeBuoy, primary: true },
];

/** Enrolled, but Month 1 payment is not confirmed: course items stay hidden. */
const unpaidItems: NavItem[] = [
  { label: 'Payments', to: '/app/payments', icon: CreditCard, end: true, primary: true },
  { label: 'Discussion', to: '/app/discussions', icon: MessageSquare, primary: true },
  { label: 'AI features', to: '/app/ai', icon: Sparkles },
  { label: 'Help', to: '/app/help', icon: LifeBuoy, primary: true },
];

export type StudentNavState = 'unenrolled' | 'unpaid' | 'paid';

export function studentNavItems(state: StudentNavState | boolean): NavItem[] {
  // Boolean kept so older tests that pass enrolled/unenrolled still type-check.
  if (state === true || state === 'paid') return enrolledItems;
  if (state === 'unpaid') return unpaidItems;
  return unenrolledItems;
}

export default function AppLayout() {
  const { enrollment, isLoading, error } = useMyEnrollment();
  // Hide gated links until we know the student is enrolled and paid for Month 1.
  // A failed enrollment lookup must not look like "not enrolled".
  const state: StudentNavState = isLoading
    ? 'unenrolled'
    : error
      ? enrollment
        ? hasPaidCourseAccess(enrollment.status)
          ? 'paid'
          : 'unpaid'
        : 'unpaid'
      : !enrollment
        ? 'unenrolled'
        : hasPaidCourseAccess(enrollment.status)
          ? 'paid'
          : 'unpaid';
  const items = studentNavItems(state);
  const homePath = state === 'paid' ? '/app' : state === 'unpaid' ? '/app/payments' : '/app/onboarding';
  return <Shell items={items} areaLabel="Student" areaTone="student" basePath="/app" homePath={homePath} />;
}
