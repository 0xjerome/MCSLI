import { Lock } from 'lucide-react';
import { usePageMeta } from '@/lib/seo';
import { PageHeader } from '@/app/layouts/Shell';
import { EmptyState } from '@/components/ui/Misc';
import { ButtonLink } from '@/components/ui/Button';

/** Shown on enrollment-gated student pages instead of silently bouncing to onboarding. */
export function EnrollmentRequired({ title }: { title: string }) {
  usePageMeta({ title, noIndex: true });
  return (
    <>
      <PageHeader eyebrow="Enrollment" title={title} description="This area opens after you enroll in a course." />
      <EmptyState
        icon={<Lock className="h-6 w-6" />}
        title="Enroll in a course to continue"
        description="My Course, Practice, Assessments, Exams, Progress, Payments and Certificate open after you enroll. Discussion, Help, notifications and your profile stay available."
        action={
          <ButtonLink to="/app/onboarding" variant="primary">
            Continue enrollment
          </ButtonLink>
        }
      />
    </>
  );
}
