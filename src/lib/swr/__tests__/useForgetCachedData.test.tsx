/**
 * The next person to sign in never sees the previous person's figures: the pages reached with
 * nobody signed in (/login, /signup) forget SWR's live cache and the saved copy.
 */
import fs from 'fs';
import path from 'path';
import { render, screen, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import { localStorageProvider } from '@/lib/swr/localStorageProvider';
import { useForgetCachedData } from '@/lib/swr/useForgetCachedData';

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

const PREFIX = 'smart-budget-swr-cache';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('smart-budget-cache-version', '5');
  // Saves happen only for the person signed in (the middleware's owner cookie).
  document.cookie = `app-cache-owner=${'a'.repeat(64)}; path=/`;
});

it('forgets the live cache and the saved copy', async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ who: 'A' }) }) as jest.Mock;
  const fetcher = (url: string) => fetch(url).then((r) => (r as Response).json());
  let liveCache: Map<string, unknown> | undefined;
  function SignedIn() {
    const { data } = useSWR('/api/me', fetcher);
    liveCache = useSWRConfig().cache as unknown as Map<string, unknown>;
    return <div>who:{data?.who ?? 'none'}</div>;
  }
  function Login() {
    useForgetCachedData();
    return <div>login</div>;
  }
  const { rerender } = render(
    <SWRConfig value={{ provider: localStorageProvider }}>
      <SignedIn />
    </SWRConfig>
  );
  expect(await screen.findByText('who:A')).toBeInTheDocument();
  expect(localStorage.getItem(`${PREFIX}-/api/me`)).not.toBeNull(); // saved

  // the same provider instance across the "navigation" (the root layout keeps it)
  rerender(
    <SWRConfig value={{ provider: localStorageProvider }}>
      <Login />
    </SWRConfig>
  );
  await waitFor(() => expect(localStorage.getItem(`${PREFIX}-/api/me`)).toBeNull());
  expect(liveCache!.get('/api/me')).toBeUndefined();
});

it.each(['src/app/(auth)/login/page.tsx', 'src/app/(auth)/signup/page.tsx'])(
  '%s forgets the cached figures',
  (file) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    expect(source).toMatch(/^\s*useForgetCachedData\(\);/m);
  }
);

// Review P2: a sign-out reloads the page, ending every request still in flight and all of SWR's
// state, so no answer of the previous person reaches the next person's cache.
it('the header signs out with the app sign-out (which clears the saved cache) and reloads onto /login', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'src/components/layout/Header.tsx'),
    'utf8'
  );
  const logout = source
    .slice(source.indexOf('const handleLogout'), source.indexOf('const displayName'))
    .replace(/\/\/.*$/gm, ''); // code only: the comments name what it does NOT do
  expect(logout).toMatch(/await signOut\(\);/);
  expect(logout).toMatch(/window\.location\.assign\('\/login'\)/);
  // the service worker's caches cleared BEFORE the reload, not cut off by it
  expect(logout.indexOf('await clearServiceWorkerCaches();')).toBeGreaterThan(-1);
  expect(logout.indexOf('await clearServiceWorkerCaches();')).toBeLessThan(
    logout.indexOf("window.location.assign('/login')")
  );
  expect(logout).not.toMatch(/router\.push|supabase\.auth\.signOut/);
});

it('the password reset reloads onto /login after signing out', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(auth)/reset-password/page.tsx'),
    'utf8'
  );
  expect(source).toMatch(/window\.location\.assign\('\/login'\)/);
  expect(source).not.toMatch(/router\.push\('\/login'\)/);
});
