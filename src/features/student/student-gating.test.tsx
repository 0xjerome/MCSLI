import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import type { PublicCohort } from '@/types/database';
import { studentNavItems } from '@/app/layouts/AppLayout';
import { trainerNavItems } from '@/app/layouts/TrainerLayout';
import { adminNavItems } from '@/app/layouts/AdminLayout';

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    profile: { nationality: 'ugandan', full_name: 'Test Student', role: 'STUDENT' },
    user: { id: 'student-1' },
    role: 'STUDENT',
    session: { user: { id: 'student-1' } },
    loading: false,
    configured: true,
  }),
}));

const useMyEnrollment = vi.fn(() => ({ enrollment: null as unknown, enrollments: [] as unknown[], isLoading: false, error: null as unknown, refetch: vi.fn() }));

vi.mock('@/features/student/useEnrollment', () => ({
  enrollmentKeys: { list: ['my-enrollments'], map: (id: string) => ['course-map', id] },
  useMyEnrollment: () => useMyEnrollment(),
  useCourseMap: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
}));

const listPublishedCourses = vi.fn();
const listPublicCohorts = vi.fn();
const listMyCohortApplications = vi.fn();

vi.mock('@/services/public', () => ({
  listPublishedCourses: () => listPublishedCourses(),
  listPublicCohorts: () => listPublicCohorts(),
}));

vi.mock('@/services/student', () => ({
  enrollInCourse: vi.fn(),
  listEnrollableCohorts: vi.fn(async () => []),
  listMyCohortApplications: () => listMyCohortApplications(),
  listMyEnrollments: vi.fn(async () => []),
}));

import CoursePage from './CoursePage';
import OnboardingPage from './OnboardingPage';
import AppLayout from '@/app/layouts/AppLayout';
import { EnrollmentRequired } from './EnrollmentRequired';
import { RequirePaidAccess } from '@/app/guards';

const cohort10: PublicCohort = {
  id: 'c10',
  slug: 'cohort-10',
  name: 'Ugandan Sign Language Training – Cohort 10',
  cohort_number: 10,
  tagline: 'Learn basic Ugandan Sign Language in three months.',
  description: null,
  delivery_mode: 'hybrid',
  physical_location: 'Kampala',
  online_details: null,
  schedule_notes: null,
  start_date: '2027-01-18',
  end_date: '2027-05-14',
  application_opens_at: null,
  application_deadline: '2027-01-31',
  capacity: null,
  is_featured: true,
  hero_image_path: null,
  announcement_url: null,
  certificate_description: null,
  eligibility: null,
  registration_fee: 20000,
  tuition_online: 350000,
  tuition_physical: 300000,
  currency: 'UGX',
  fallback_form_url: null,
  verified_participant_count: null,
  completion_summary: null,
  sources: [],
  phase: 'upcoming',
  applications: 'open',
  course: { id: 'course-1', slug: 'usl', title: 'MCSLI Sign Language Foundation Course', short_description: null, duration_months: 3, certificate_title: null, is_published: false },
};

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/app/course" element={<CoursePage />} />
              <Route path="/app/onboarding" element={<OnboardingPage />} />
              <Route path="/app/help" element={<p>help page</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('role and enrollment navigation', () => {
  it('hides enrollment-gated student links until the student is enrolled', () => {
    expect(studentNavItems(false).map((i) => i.label)).toEqual(['Enroll', 'Discussion', 'AI features', 'Help']);
    expect(studentNavItems(true).map((i) => i.label)).toContain('My Course');
    expect(studentNavItems(true).map((i) => i.label)).toContain('Payments');
  });

  it('hides paid-only student links until Month 1 payment is confirmed', () => {
    expect(studentNavItems('unpaid').map((i) => i.label)).toEqual(['Payments', 'Discussion', 'AI features', 'Help']);
    expect(studentNavItems('unpaid').map((i) => i.label)).not.toContain('My Course');
    expect(studentNavItems('paid').map((i) => i.label)).toContain('My Course');
    expect(studentNavItems('paid').map((i) => i.label)).toContain('Quizzes');
  });

  it('shows trainer and admin links only to roles that can open those areas', () => {
    expect(trainerNavItems('STUDENT')).toEqual([]);
    expect(trainerNavItems('TRAINER').map((i) => i.to)).toContain('/trainer/students');
    expect(adminNavItems('TRAINER')).toEqual([]);
    expect(adminNavItems('ADMIN').map((i) => i.to)).toContain('/admin/payments');
    expect(adminNavItems('ADMIN').map((i) => i.to)).toContain('/admin/settings');
    expect(adminNavItems('REGISTRAR').map((i) => i.to)).toEqual(['/admin', '/admin/students', '/admin/cohorts', '/admin/enrollments', '/admin/payments', '/admin/support']);
    expect(adminNavItems('REGISTRAR').map((i) => i.to)).not.toContain('/admin/staff');
    expect(adminNavItems('REGISTRAR').map((i) => i.to)).not.toContain('/admin/settings');
  });
});

describe('unenrolled student gating', () => {
  beforeEach(() => {
    useMyEnrollment.mockReturnValue({ enrollment: null, enrollments: [], isLoading: false, error: null, refetch: vi.fn() });
    listPublishedCourses.mockReset();
    listPublicCohorts.mockReset();
    listMyCohortApplications.mockReset();
    listMyCohortApplications.mockResolvedValue([]);
  });

  it('guards direct access to My Course and points the student back to enrollment', async () => {
    render(
      <MemoryRouter>
        <EnrollmentRequired title="My course" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'My course' })).toBeInTheDocument();
    expect(screen.getByText(/enroll in a course to continue/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue enrollment/i })).toHaveAttribute('href', '/app/onboarding');
  });

  it('omits gated sidebar items and keeps Help available', async () => {
    listPublishedCourses.mockResolvedValue([]);
    listPublicCohorts.mockResolvedValue([cohort10]);
    renderApp('/app/course');
    expect(await screen.findByRole('heading', { name: 'My course' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'My Course' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Practice' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Help' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Enroll' }).every((el) => el.getAttribute('href') === '/app/onboarding')).toBe(true);
  });

  it('lists open cohorts when no course is published', async () => {
    listPublishedCourses.mockResolvedValue([]);
    listPublicCohorts.mockResolvedValue([cohort10]);
    renderApp('/app/onboarding');
    expect(await screen.findByText(/apply to join the next intake/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /cohort 10/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /apply now/i })).toHaveAttribute('href', '/cohorts/cohort-10/apply');
    expect(screen.queryByText(/no course is open for enrollment right now/i)).not.toBeInTheDocument();
  });
});

describe('unpaid student gating', () => {
  it('sends an enrolled student who has not paid to the payments page', async () => {
    useMyEnrollment.mockReturnValue({
      enrollment: { id: 'enr-1', status: 'pending_payment' } as never,
      enrollments: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter initialEntries={['/app/course']}>
        <Routes>
          <Route element={<RequirePaidAccess />}>
            <Route path="/app/course" element={<p>course content</p>} />
          </Route>
          <Route path="/app/payments" element={<p>payments page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('payments page')).toBeInTheDocument();
    expect(screen.queryByText('course content')).not.toBeInTheDocument();
  });

  it('shows a retry screen when the enrollment lookup fails instead of asking the student to enroll again', async () => {
    useMyEnrollment.mockReturnValue({
      enrollment: null,
      enrollments: [],
      isLoading: false,
      error: new Error('network'),
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter initialEntries={['/app/course']}>
        <Routes>
          <Route element={<RequirePaidAccess />}>
            <Route path="/app/course" element={<p>course content</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/could not check your enrollment/i)).toBeInTheDocument();
    expect(screen.queryByText(/enroll in a course to continue/i)).not.toBeInTheDocument();
  });
});
