/**
 * The sign-in pages carry the person back where they were going (review A5/A6, 2026-12-24):
 * Google and sign-up write the return-path cookie BEFORE the auth call (the trip leaves the site
 * and comes back through /auth/callback), and the login page's "Sign up" and "Forgot password"
 * links keep the checked ?redirect=.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { RETURN_PATH_COOKIE } from '@/lib/auth/routeAccess';

const db = createSupabaseMock({ user: null });
const auth = db.client.auth;
const cookieAtCall: string[] = [];
const returnPathCookie = () =>
  decodeURIComponent(
    document.cookie
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${RETURN_PATH_COOKIE}=`))
      ?.slice(RETURN_PATH_COOKIE.length + 1) ?? ''
  );
auth.signInWithOAuth = jest.fn(async () => {
  cookieAtCall.push(returnPathCookie());
  return { data: {}, error: null };
});
auth.signUp = jest.fn(async () => {
  cookieAtCall.push(returnPathCookie());
  return { data: { user: { id: 'u' }, session: null }, error: null };
});
auth.resetPasswordForEmail = jest.fn(async () => {
  cookieAtCall.push(returnPathCookie());
  return { data: {}, error: null };
});
auth.onAuthStateChange = jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } }));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => db.client }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

/* eslint-disable import/first */
import LoginPage from '@/app/(auth)/login/page';
import SignupPage from '@/app/(auth)/signup/page';
import ForgotPasswordPage from '@/app/(auth)/forgot-password/page';
/* eslint-enable import/first */

const INVITE = '/join?token=t1';

beforeEach(() => {
  cookieAtCall.length = 0;
  document.cookie = `${RETURN_PATH_COOKIE}=; Path=/; Max-Age=0`;
});

it('Google on /login?redirect=… remembers the way back before leaving', async () => {
  window.history.pushState({}, '', `/login?redirect=${encodeURIComponent(INVITE)}`);
  render(<LoginPage />);
  const google = screen
    .getAllByRole('button')
    .find(
      (b) =>
        /google/i.test(b.textContent ?? '') || /google/i.test(b.getAttribute('aria-label') ?? '')
    );
  expect(google).toBeDefined();
  await act(async () => {
    fireEvent.click(google!);
  });
  expect(auth.signInWithOAuth).toHaveBeenCalled();
  expect(cookieAtCall[0]).toBe(INVITE);
});

it('"Sign up" and "Forgot password" on /login keep the way back', async () => {
  window.history.pushState({}, '', `/login?redirect=${encodeURIComponent(INVITE)}`);
  render(<LoginPage />);
  await waitFor(() => {
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    expect(hrefs).toContain(`/signup?redirect=${encodeURIComponent(INVITE)}`);
    expect(hrefs).toContain(`/forgot-password?redirect=${encodeURIComponent(INVITE)}`);
  });
});

it('sign-up on /signup?redirect=… remembers it before the confirm-email trip', async () => {
  window.history.pushState({}, '', `/signup?redirect=${encodeURIComponent(INVITE)}`);
  const { container } = render(<SignupPage />);
  const set = (id: string, value: string) =>
    fireEvent.change(container.querySelector(`#${id}`)!, { target: { value } });
  await act(async () => {
    set('email', 'b@example.test');
    set('password', 'Entry-check-1!');
    set('confirmPassword', 'Entry-check-1!');
  });
  const submit = container.querySelector('form button[type=submit]') as HTMLButtonElement;
  await waitFor(() => expect(submit.disabled).toBe(false));
  await act(async () => {
    fireEvent.click(submit);
  });
  await waitFor(() => expect(auth.signUp).toHaveBeenCalled());
  expect(cookieAtCall[0]).toBe(INVITE);
});

it('"Forgot password" remembers the way back for the end of the reset', async () => {
  window.history.pushState({}, '', `/forgot-password?redirect=${encodeURIComponent(INVITE)}`);
  const { container } = render(<ForgotPasswordPage />);
  await act(async () => {
    fireEvent.change(container.querySelector('#email')!, { target: { value: 'b@example.test' } });
  });
  const submit = container.querySelector('button[type=submit]') as HTMLButtonElement;
  await waitFor(() => expect(submit.disabled).toBe(false));
  await act(async () => {
    fireEvent.click(submit);
  });
  await waitFor(() => expect(auth.resetPasswordForEmail).toHaveBeenCalled());
  expect(cookieAtCall[0]).toBe(INVITE);
});
