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
