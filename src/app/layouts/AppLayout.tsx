import { Home, BookOpen, Hand, ClipboardCheck, MessageSquare, TrendingUp, CreditCard, LifeBuoy, Award, FileText, Sparkles } from 'lucide-react';
import { Shell, type NavItem } from './Shell';
import { useMyEnrollment } from '@/features/student/useEnrollment';

const GATED = new Set(['/app/course', '/app/practice', '/app/assessments', '/app/exams', '/app/progress', '/app/payments', '/app/certificate']);
const LOCK_HINT = 'Enroll in a course to unlock';

const baseItems: NavItem[] = [
  { label: 'Home', to: '/app', icon: Home, end: true, primary: true },
  { label: 'My Course', to: '/app/course', icon: BookOpen, primary: true },
  { label: 'Practice', to: '/app/practice', icon: Hand, primary: true },
  { label: 'Assessments', to: '/app/assessments', icon: ClipboardCheck },
  { label: 'Exams', to: '/app/exams', icon: FileText },
  { label: 'Discussion', to: '/app/discussions', icon: MessageSquare },
  { label: 'Progress', to: '/app/progress', icon: TrendingUp, primary: true },
  { label: 'Payments', to: '/app/payments', icon: CreditCard },
  { label: 'Certificate', to: '/app/certificate', icon: Award },
  { label: 'AI features', to: '/app/ai', icon: Sparkles },
  { label: 'Help', to: '/app/help', icon: LifeBuoy },
];

export default function AppLayout() {
  const { enrollment, isLoading } = useMyEnrollment();
  const unenrolled = !isLoading && !enrollment;
  const items = baseItems.map((item) => {
    if (!unenrolled) return item;
    if (item.to === '/app') return { ...item, to: '/app/onboarding' };
    if (GATED.has(item.to)) return { ...item, locked: true, lockedHint: LOCK_HINT };
    return item;
  });
  return <Shell items={items} areaLabel="Student" areaTone="student" basePath="/app" />;
}
