import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import type { UserRole } from '@/domain/types';
import { RedirectIfAuthed } from '@/app/guards';

const auth = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    configured: true,
    session: null as null | { user: { id: string } },
    role: null as UserRole | null,
    loading: false,
    nextRole: 'STUDENT' as UserRole,
    signIn: vi.fn(),
    resendVerification: vi.fn(),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(partial: Record<string, unknown>) {
      Object.assign(state, partial);
      listeners.forEach((l) => l());
    },
    reset() {
      state.session = null;
      state.role = null;
      state.loading = false;
      state.nextRole = 'STUDENT';
      state.signIn.mockReset();
      state.resendVerification.mockReset();
      listeners.forEach((l) => l());
    },
  };
  return state;
});

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => {
    const [, setTick] = useState(0);
    useEffect(() => auth.subscribe(() => setTick((n) => n + 1)), []);
    return auth;
  },
}));

import LoginPage from './LoginPage';

function renderAt(path = '/login', state?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes>
        <Route element={<RedirectIfAuthed />}>
          <Route path="/login" element={<LoginPage />} />
        </Route>
        <Route path="/app" element={<p>student home</p>} />
        <Route path="/app/lessons/abc" element={<p>lesson page</p>} />
        <Route path="/trainer" element={<p>trainer home</p>} />
        <Route path="/admin" element={<p>admin home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submitLogin(email: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/e-mail/i), email);
  await user.type(screen.getByLabelText(/password/i), 'secret123');
  await user.click(screen.getByRole('button', { name: /log in/i }));
}

describe('LoginPage', () => {
  beforeEach(() => {
    auth.reset();
    auth.signIn.mockImplementation(async () => {
      auth.set({ session: { user: { id: 'user-1' } }, role: auth.nextRole, loading: false });
    });
  });

  it('shows a friendly error for wrong credentials and offers to resend verification when unconfirmed', async () => {
    const user = userEvent.setup();
    auth.signIn.mockRejectedValueOnce(new Error('Invalid login credentials'));
    renderAt();
    await user.type(screen.getByLabelText(/e-mail/i), 'a@b.test');
    await user.type(screen.getByLabelText(/password/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByText(/incorrect e-mail or password/i)).toBeInTheDocument();

    auth.signIn.mockRejectedValueOnce(new Error('Email not confirmed'));
    await user.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByText(/confirm your e-mail/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /resend verification/i }));
    expect(auth.resendVerification).toHaveBeenCalledWith('a@b.test', undefined); // no captcha token when Turnstile is off
  });

  it('sends a student to the student home after login', async () => {
    auth.nextRole = 'STUDENT';
    renderAt();
    await submitLogin('student@mcsli.org');
    expect(await screen.findByText('student home')).toBeInTheDocument();
  });

  it('sends an admin to the admin home after login', async () => {
    auth.nextRole = 'ADMIN';
    renderAt();
    await submitLogin('admin@mcsli.org');
    expect(await screen.findByText('admin home')).toBeInTheDocument();
  });

  it('returns the user to the page they wanted after login', async () => {
    auth.nextRole = 'STUDENT';
    renderAt('/login', { from: '/app/lessons/abc' });
    await submitLogin('a@b.test');
    expect(await screen.findByText('lesson page')).toBeInTheDocument();
  });

  it('does not send a student to a remembered admin path', async () => {
    auth.nextRole = 'STUDENT';
    renderAt('/login', { from: '/admin' });
    await submitLogin('student@mcsli.org');
    expect(await screen.findByText('student home')).toBeInTheDocument();
    expect(screen.queryByText('admin home')).not.toBeInTheDocument();
  });

  it('honours a remembered admin path for an admin account', async () => {
    auth.nextRole = 'ADMIN';
    renderAt('/login', { from: '/admin' });
    await submitLogin('admin@mcsli.org');
    expect(await screen.findByText('admin home')).toBeInTheDocument();
  });
});
