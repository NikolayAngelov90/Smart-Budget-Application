/**
 * The header's hook and the preferences hook share ONE SWR cache entry. Real SWR,
 * both hooks at once, as on every page: whichever writes last, the person's own
 * currency and date format must be what is read.
 */
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { refreshProfile, useUserProfile } from '@/hooks/useUserProfile';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';

const PROFILE = {
  id: 'u1',
  display_name: 'Test',
  preferences: { currency_format: 'USD', date_format: 'DD/MM/YYYY' },
};

function Page() {
  const { data: header } = useUserProfile();
  const { preferences } = useUserPreferences();
  return (
    <p>
      {header?.display_name ?? 'no header'} {preferences?.currency_format}{' '}
      {preferences?.date_format}
    </p>
  );
}

test('MUST-FIND: a person on USD keeps USD after the header has written the cache', async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({ data: PROFILE }),
  })) as never;
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Page />
    </SWRConfig>
  );
  await waitFor(() => expect(screen.getByText('Test USD DD/MM/YYYY')).toBeInTheDocument());
  // The header writes last, as it does when a profile is refreshed.
  await act(async () => {
    refreshProfile();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(screen.getByText('Test USD DD/MM/YYYY')).toBeInTheDocument();
});

test('MUST-FIND: the header, the hero and the preferences on one page make ONE request (17-6)', async () => {
  const fetchMock = jest.fn(async () => ({
    ok: true,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({ data: PROFILE }),
  }));
  global.fetch = fetchMock as never;
  function Home() {
    const header = useUserProfile();
    const hero = useUserProfile(true);
    const { preferences } = useUserPreferences();
    return (
      <p>
        {header.data?.display_name} {hero.data?.display_name} {preferences?.currency_format}
      </p>
    );
  }
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Home />
    </SWRConfig>
  );
  await waitFor(() => expect(screen.getByText('Test Test USD')).toBeInTheDocument());
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('a disabled reader (the header before sign-in) asks for nothing', async () => {
  const fetchMock = jest.fn();
  global.fetch = fetchMock as never;
  function Header() {
    const { data } = useUserProfile(false);
    return <p>{data ? 'profile' : 'none'}</p>;
  }
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Header />
    </SWRConfig>
  );
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.getByText('none')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('MUST-FIND: refreshProfile() refetches once, and every reader shows the new answer', async () => {
  let name = 'Old';
  const fetchMock = jest.fn(async () => ({
    ok: true,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({ data: { ...PROFILE, display_name: name } }),
  }));
  global.fetch = fetchMock as never;
  function Two() {
    const a = useUserProfile();
    const b = useUserProfile();
    return (
      <p>
        {a.data?.display_name} {b.data?.display_name}
      </p>
    );
  }
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Two />
    </SWRConfig>
  );
  await waitFor(() => expect(screen.getByText('Old Old')).toBeInTheDocument());
  const before = fetchMock.mock.calls.length;
  name = 'New';
  await act(async () => {
    refreshProfile();
  });
  await waitFor(() => expect(screen.getByText('New New')).toBeInTheDocument());
  expect(fetchMock.mock.calls.length - before).toBe(1);
});

test('an answer that is not JSON is an error, never a cached empty profile (euro by default)', async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    headers: new Map([['content-type', 'text/html']]),
    json: async () => ({}),
  })) as never;
  function Prefs() {
    const { error } = useUserPreferences();
    return <p>{error ? 'error' : 'no error'}</p>;
  }
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <Prefs />
    </SWRConfig>
  );
  await waitFor(() => expect(screen.getByText('error')).toBeInTheDocument());
});
