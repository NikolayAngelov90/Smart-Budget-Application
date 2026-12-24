/**
 * Providers — integration guard for the stable SWR provider.
 *
 * Regression: a full-page load of a data page hung on "Loading…" because the
 * provider was swapped in after mount, orphaning the request already in flight
 * from the first render. With a single stable provider the first-render fetch
 * resolves normally, and localStorage-persisted data is re-seeded after mount.
 */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import useSWR, { useSWRConfig } from 'swr';
import { Providers } from '@/app/providers';

jest.mock('@/hooks/usePWAAnalytics', () => ({ usePWAAnalytics: () => undefined }));
jest.mock('@/i18n/detectLocale', () => ({ detectAndSetLocale: () => undefined }));
// The auth state, driven by the tests (ForgetOnSignOut listens to it).
let authListener: ((event: string) => void) | undefined;
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string) => void) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
  }),
}));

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

// The signed-in person's owner tag (the middleware's cookie) and the saved cache's owner: the same,
// so saved figures may show. The owner tests below change one or the other.
const OWNER_A = 'a'.repeat(64);
const OWNER_B = 'b'.repeat(64);
const setOwnerCookie = (tag: string | null) => {
  document.cookie = tag
    ? `app-cache-owner=${tag}; path=/`
    : 'app-cache-owner=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(VERSION_KEY, '5');
  setOwnerCookie(OWNER_A);
  localStorage.setItem('smart-budget-cache-owner', OWNER_A);
});

describe('Providers — stable SWR provider', () => {
  // The PR #10 regression test: the hung page (a provider swapped after mount orphaned this request).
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
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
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

  it('a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1)', async () => {
    persist('/api/test', { value: 'CACHED' });
    const answer = deferred();
    global.fetch = jest.fn().mockReturnValue(answer.promise) as jest.Mock;

    render(
      <Providers>
        <Consumer />
      </Providers>
    );
    // Consumer renders "loading-state" while isLoading: the request is still held here.
    expect(await screen.findByText('value:CACHED')).toBeInTheDocument();
    answer.resolve({ ok: true, json: async () => ({ value: 'FRESH' }) });
    expect(await screen.findByText('value:FRESH')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('a fresh answer that arrives before the seeder is not replaced by saved data (review P6)', async () => {
    persist('/api/test', { value: 'CACHED' });
    global.fetch = jest.fn().mockReturnValue(new Promise(() => undefined)) as jest.Mock;
    // Every live answer is also saved, so the seeder normally reads back the fresh value. The
    // guard matters when that save failed (storage full, an entry too big): the saved copy is
    // then older than the live answer.
    const realSetItem = Storage.prototype.setItem;
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === `${PREFIX}-/api/test`) throw new DOMException('full', 'QuotaExceededError');
      return realSetItem.call(this, key, value);
    });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      // An answer already in the live cache when the seeder runs: written in a layout effect,
      // which runs before the seeder's passive effect (as an answer landing between the commit
      // and the seeding would).
      function FreshAnswer() {
        const { mutate } = useSWRConfig();
        React.useLayoutEffect(() => {
          void mutate('/api/test', { value: 'FRESH' }, { revalidate: false });
        }, [mutate]);
        return null;
      }
      render(
        <Providers>
          <FreshAnswer />
          <DataProbe />
        </Providers>
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(screen.getByText('data:FRESH')).toBeInTheDocument();
    } finally {
      setItem.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('a part that hydrates late still matches the server HTML: no hydration error (#418)', async () => {
    persist('/api/late', { value: 'CACHED-LATE' });
    global.fetch = jest.fn().mockReturnValue(new Promise(() => undefined)) as jest.Mock;
    function LateProbe() {
      const { data } = useSWR('/api/late', fetcher);
      return <p>late:{data?.value ?? 'none'}</p>;
    }
    // The server renders the part; on the client it is code-split and still loading when the
    // page hydrates, so its boundary hydrates after the first commit (and after the seeder).
    const serverHtml = renderToString(
      <Providers>
        <React.Suspense fallback={<p>wait</p>}>
          <LateProbe />
        </React.Suspense>
      </Providers>
    );
    let loadPart: () => void = () => undefined;
    const LatePart = React.lazy(
      () =>
        new Promise<{ default: typeof LateProbe }>((res) => {
          loadPart = () => res({ default: LateProbe });
        })
    );
    const container = document.createElement('div');
    container.innerHTML = serverHtml;
    document.body.appendChild(container);
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(
        container,
        <Providers>
          <React.Suspense fallback={<p>wait</p>}>
            <LatePart />
          </React.Suspense>
        </Providers>,
        { onRecoverableError: (error) => errors.push(error) }
      );
    });
    await act(async () => {
      loadPart();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(errors).toEqual([]);
    // ...and then the saved figure shows (seeded, the request still held)
    expect(container.textContent).toContain('late:CACHED-LATE');
    container.remove();
  });

  it('another tab clears the saved cache: this tab forgets its live cache too (review P3)', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ value: 'A' }) }) as jest.Mock;
    let live: Map<string, unknown> | undefined;
    function Probe() {
      live = useSWRConfig().cache as unknown as Map<string, unknown>;
      return <DataProbe />;
    }
    render(
      <Providers>
        <Probe />
      </Providers>
    );
    expect(await screen.findByText('data:A')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: META_KEY, newValue: null }));
    });
    expect(live!.get('/api/test')).toBeUndefined();
  });

  it('control: another storage change leaves the live cache alone', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ value: 'A' }) }) as jest.Mock;
    let live: Map<string, unknown> | undefined;
    function Probe() {
      live = useSWRConfig().cache as unknown as Map<string, unknown>;
      return <DataProbe />;
    }
    render(
      <Providers>
        <Probe />
      </Providers>
    );
    expect(await screen.findByText('data:A')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'something-else', newValue: null }));
    });
    expect(live!.get('/api/test')).toBeDefined();
  });

  it('the session ends (SIGNED_OUT): the live cache and the saved copy are forgotten (review P3)', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ value: 'A' }) }) as jest.Mock;
    let live: Map<string, unknown> | undefined;
    function Probe() {
      live = useSWRConfig().cache as unknown as Map<string, unknown>;
      return <DataProbe />;
    }
    render(
      <Providers>
        <Probe />
      </Providers>
    );
    expect(await screen.findByText('data:A')).toBeInTheDocument();
    expect(localStorage.getItem(`${PREFIX}-/api/test`)).not.toBeNull();
    act(() => authListener!('SIGNED_OUT'));
    expect(live!.get('/api/test')).toBeUndefined();
    expect(localStorage.getItem(`${PREFIX}-/api/test`)).toBeNull();
  });

  it('a later-mounting component that waits on isLoading shows the saved figure on its first render', async () => {
    persist('/api/later', { value: 'CACHED-LATER' });
    global.fetch = jest.fn().mockReturnValue(new Promise(() => undefined)) as jest.Mock;
    function LaterConsumer() {
      const { data, isLoading } = useSWR('/api/later', fetcher);
      return <div>{isLoading ? 'later-loading' : `later:${data?.value}`}</div>;
    }
    function Page() {
      const [open, setOpen] = React.useState(false);
      return open ? <LaterConsumer /> : <button onClick={() => setOpen(true)}>open</button>;
    }
    render(
      <Providers>
        <Page />
      </Providers>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10)); // the seeder has run
    });
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    // Synchronously after the click's render: before SWR's deferred revalidation (rAF) runs.
    expect(screen.getByText('later:CACHED-LATER')).toBeInTheDocument();
  });

  describe('whose saved figures (the owner tag, 2026-12-24)', () => {
    const seededProbe = async () => {
      persist('/api/test', { value: 'CACHED-OF-A' });
      global.fetch = jest.fn().mockReturnValue(new Promise(() => undefined)) as jest.Mock;
      render(
        <Providers>
          <DataProbe />
        </Providers>
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    };

    it("control: the saved cache is the signed-in person's: shown", async () => {
      await seededProbe();
      expect(screen.getByText('data:CACHED-OF-A')).toBeInTheDocument();
    });

    it('another person signed in (the cookie names someone else): forgotten, never shown', async () => {
      setOwnerCookie(OWNER_B);
      await seededProbe();
      expect(screen.queryByText('data:CACHED-OF-A')).toBeNull();
      expect(localStorage.getItem(`${PREFIX}-/api/test`)).toBeNull();
      // ...and the saved cache now belongs to the person signed in
      expect(localStorage.getItem('smart-budget-cache-owner')).toBe(OWNER_B);
    });

    it('nobody signed in (no cookie): forgotten, never shown', async () => {
      setOwnerCookie(null);
      await seededProbe();
      expect(screen.queryByText('data:CACHED-OF-A')).toBeNull();
      expect(localStorage.getItem(`${PREFIX}-/api/test`)).toBeNull();
      expect(localStorage.getItem('smart-budget-cache-owner')).toBeNull();
    });

    it('a session that began on /login keeps its saved figures on the next load', async () => {
      // /login: nobody signed in, the seeder clears (and returns early)
      localStorage.clear();
      setOwnerCookie(null);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ value: 'SAVED-AFTER-SIGN-IN' }),
      }) as jest.Mock;
      const first = render(<Providers>{null}</Providers>);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      // signed in (the middleware set the cookie); the dashboard saves its answer
      setOwnerCookie(OWNER_A);
      first.rerender(
        <Providers>
          <DataProbe />
        </Providers>
      );
      expect(await screen.findByText('data:SAVED-AFTER-SIGN-IN')).toBeInTheDocument();
      first.unmount();
      // the next full load, the request still in flight: the saved figure shows
      global.fetch = jest.fn().mockReturnValue(new Promise(() => undefined)) as jest.Mock;
      render(
        <Providers>
          <DataProbe />
        </Providers>
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(screen.getByText('data:SAVED-AFTER-SIGN-IN')).toBeInTheDocument();
    });

    it("another tab holding someone else's figures cannot save them under this person's name", async () => {
      // The saved cache is recorded as B's (B signed in in another tab); this tab's cookie is A's.
      localStorage.setItem('smart-budget-cache-owner', OWNER_B);
      global.fetch = jest
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({ value: 'FIGURES-OF-A' }),
        }) as jest.Mock;
      // Skip the seeder's forget (it would re-record): mount only the probe under the provider
      // after the seeder has run, then restore B's record and let A's answer arrive.
      render(
        <Providers>
          <DataProbe />
        </Providers>
      );
      localStorage.setItem('smart-budget-cache-owner', OWNER_B);
      expect(await screen.findByText('data:FIGURES-OF-A')).toBeInTheDocument();
      expect(localStorage.getItem(`${PREFIX}-/api/test`)).toBeNull();
    });

    it('control: the same person saves', async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({ value: 'FIGURES-OF-A' }),
        }) as jest.Mock;
      render(
        <Providers>
          <DataProbe />
        </Providers>
      );
      expect(await screen.findByText('data:FIGURES-OF-A')).toBeInTheDocument();
      expect(localStorage.getItem(`${PREFIX}-/api/test`)).not.toBeNull();
    });

    it('a saved cache with no recorded owner (from before this check): forgotten', async () => {
      localStorage.removeItem('smart-budget-cache-owner');
      await seededProbe();
      expect(screen.queryByText('data:CACHED-OF-A')).toBeNull();
    });
  });
});
