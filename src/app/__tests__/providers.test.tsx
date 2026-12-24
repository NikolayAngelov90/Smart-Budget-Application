/**
 * Providers — integration guard for the stable SWR provider.
 *
 * Regression: a full-page load of a data page hung on "Loading…" because the
 * provider was swapped in after mount, orphaning the request already in flight
 * from the first render. With a single stable provider the first-render fetch
 * resolves normally, and localStorage-persisted data is re-seeded after mount.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import useSWR from 'swr';
import { Providers } from '@/app/providers';

jest.mock('@/hooks/usePWAAnalytics', () => ({ usePWAAnalytics: () => undefined }));
jest.mock('@/i18n/detectLocale', () => ({ detectAndSetLocale: () => undefined }));

const PREFIX = 'smart-budget-swr-cache';
const META_KEY = 'smart-budget-cache-metadata';
const VERSION_KEY = 'smart-budget-cache-version';

const fetcher = async (url: string) => {
  const r = await fetch(url);
  return r.json();
};

// Gated on isLoading — proves the initial fetch resolves (isn't orphaned).
function Consumer() {
  const { data, isLoading } = useSWR('/api/test', fetcher);
  if (isLoading) return <div>loading-state</div>;
  return <div>value:{data?.value}</div>;
}

// Reports data whenever present — proves cached data is seeded, independent of
// the isLoading flag (which stays true while the mount fetch is still in flight).
function DataProbe() {
  const { data } = useSWR('/api/test', fetcher);
  return <div>data:{data?.value ?? 'none'}</div>;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(VERSION_KEY, '5');
});

describe('Providers — stable SWR provider', () => {
  it('resolves a fetch started on the first render (request is not orphaned)', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ value: 'FRESH' }) }) as jest.Mock;

    render(
      <Providers>
        <Consumer />
      </Providers>
    );

    // The fetched value appears — the provider is stable, so the first-render
    // request lands in the live cache instead of being orphaned by a swap.
    expect(await screen.findByText('value:FRESH')).toBeInTheDocument();
  });

  it('hydrates localStorage-persisted data after mount, then revalidates', async () => {
    // Pre-seed a cached entry the way SWR persists its cache value ({ data, ... }).
    localStorage.setItem(`${PREFIX}-/api/test`, JSON.stringify({ data: { value: 'CACHED' } }));
    localStorage.setItem(
      META_KEY,
      JSON.stringify({ totalSize: 0, keys: ['/api/test'], cacheTimestamp: 0 })
    );

    // Fetch stays pending (single shared deferred) so the cached value is what
    // we observe first; resolving it later delivers the fresh value to all callers.
    let resolveFetch: (v: unknown) => void = () => {};
    const pending = new Promise((res) => {
      resolveFetch = res;
    });
    global.fetch = jest.fn().mockReturnValue(pending) as jest.Mock;

    render(
      <Providers>
        <DataProbe />
      </Providers>
    );

    // Cached data hydrated in (loadPersistedEntries + mutate) — shown before the
    // in-flight fetch resolves. The loading-state write must NOT have clobbered
    // the persisted data (persistence skips data-less states).
    expect(await screen.findByText('data:CACHED')).toBeInTheDocument();

    // Live fetch then refreshes it (stale-while-revalidate).
    resolveFetch({ ok: true, json: async () => ({ value: 'FRESH' }) });
    expect(await screen.findByText('data:FRESH')).toBeInTheDocument();
  });

  // 2026-12-24: saved figures at once AND one request per route. The old seeder called mutate()
  // for a key whose hook already had its request in flight, which discards that request, so
  // every route was fetched twice on every repeat visit.
  const persist = (key: string, value: unknown) => {
    localStorage.setItem(`${PREFIX}-${key}`, JSON.stringify({ data: value }));
    const meta = JSON.parse(
      localStorage.getItem(META_KEY) ?? '{"totalSize":0,"keys":[],"cacheTimestamp":0}'
    );
    meta.keys.push(key);
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  };
  const deferred = () => {
    let resolve: (v: unknown) => void = () => {};
    let reject: (e: unknown) => void = () => {};
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  it('a repeat visit: the saved figure at once, and ONE request for the route', async () => {
    persist('/api/test', { value: 'CACHED' });
    const answer = deferred();
    global.fetch = jest.fn().mockReturnValue(answer.promise) as jest.Mock;

    render(
      <Providers>
        <DataProbe />
      </Providers>
    );

    expect(await screen.findByText('data:CACHED')).toBeInTheDocument();
    answer.resolve({ ok: true, json: async () => ({ value: 'FRESH' }) });
    // The saved figure is replaced when the request returns (stale data does not stay).
    expect(await screen.findByText('data:FRESH')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('a key no hook uses yet: seeded, shown when its hook mounts, and requested once then', async () => {
    persist('/api/later', { value: 'CACHED-LATER' });
    const answer = deferred();
    global.fetch = jest.fn().mockReturnValue(answer.promise) as jest.Mock;
    function Later() {
      const { data } = useSWR('/api/later', fetcher);
      return <div>later:{data?.value ?? 'none'}</div>;
    }
    function Page() {
      const [open, setOpen] = React.useState(false);
      return open ? <Later /> : <button onClick={() => setOpen(true)}>open</button>;
    }

    render(
      <Providers>
        <Page />
      </Providers>
    );
    expect(global.fetch).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'open' }).click();
    expect(await screen.findByText('later:CACHED-LATER')).toBeInTheDocument();
    answer.resolve({ ok: true, json: async () => ({ value: 'FRESH-LATER' }) });
    expect(await screen.findByText('later:FRESH-LATER')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('offline: the request fails and the saved figure stays', async () => {
    persist('/api/test', { value: 'CACHED' });
    const answer = deferred();
    global.fetch = jest.fn().mockReturnValue(answer.promise) as jest.Mock;

    render(
      <Providers>
        <DataProbe />
      </Providers>
    );
    expect(await screen.findByText('data:CACHED')).toBeInTheDocument();
    answer.reject(new TypeError('Failed to fetch'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText('data:CACHED')).toBeInTheDocument();
  });
});
