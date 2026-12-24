/**
 * Middleware Unit Tests
 * AC-11.5.4; rewritten 2026-12-24 (Niki: protect every signed-in page, tag the saved cache).
 *
 * - every page but the public ones needs a session; without one: /login with the full path and
 *   query, and back there after signing in (same-site only);
 * - "no valid session" and "the auth service did not answer" differ: an outage never redirects;
 * - with a session, the owner cookie (a hash of the user id) is set; without, it is deleted;
 * - no Supabase session cookie: no auth request at all;
 * - BENCHMARK_MODE bypass; /api passes through.
 */

/** @jest-environment node */

import { NextRequest } from 'next/server';

// Mock @supabase/ssr
const mockGetUser = jest.fn();

// The cookie options the middleware passes, so a test can make "Supabase" write cookies.
type CookieOptions = {
  cookies: { setAll: (c: { name: string; value: string; options?: object }[]) => void };
};
let lastOptions: CookieOptions | undefined;
jest.mock('@supabase/ssr', () => ({
  createServerClient: jest.fn((_url: string, _key: string, options: CookieOptions) => {
    lastOptions = options;
    return {
      auth: {
        getUser: () => mockGetUser(),
      },
    };
  }),
}));

// next/server's test environment replaces the global crypto without `subtle`; the Edge runtime
// and browsers have it (the owner tag hashes with it). Put Node's Web Crypto back.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis.crypto, 'subtle', {
    value: jest.requireActual<typeof import('node:crypto')>('node:crypto').webcrypto.subtle,
  });
}

// Must import after mocks
import { middleware } from '@/middleware';
import { AUTH_TIMEOUT_MS } from '@/lib/auth/routeAccess';
import { OWNER_COOKIE, ownerTag } from '@/lib/auth/cacheOwner';

const SESSION = 'sb-test-auth-token=session';
const req = (url: string, { session = true }: { session?: boolean } = {}) =>
  new NextRequest(`http://localhost:3000${url}`, {
    headers: session ? { cookie: SESSION } : {},
  });
const signedIn = (id = 'user-123') => mockGetUser.mockResolvedValueOnce({ data: { user: { id } } });
const noSession = () =>
  mockGetUser.mockResolvedValueOnce({
    data: { user: null },
    error: { name: 'AuthApiError', status: 401, message: 'invalid JWT' },
  });
const location = (response: Response) => response.headers.get('location');
const returnPath = (response: Response) =>
  new URL(location(response)!).searchParams.get('redirect');

describe('middleware', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    // and the queued answers: one left unused by a failing test must not leak into the next
    mockGetUser.mockReset();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
      NODE_ENV: 'development',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('every page but the public ones needs a session', () => {
    it.each(['/dashboard', '/insights', '/insights/forecast', '/categories', '/settings/security'])(
      '%s without a valid session goes to /login, with the way back',
      async (path) => {
        noSession();
        const response = await middleware(req(path));
        expect(response.status).toBe(307);
        expect(new URL(location(response)!).pathname).toBe('/login');
        expect(returnPath(response)).toBe(path);
      }
    );

    it('keeps the full original path AND query (an invite link)', async () => {
      noSession();
      const response = await middleware(req('/join?token=abc%2Bdef&x=1'));
      expect(returnPath(response)).toBe('/join?token=abc%2Bdef&x=1');
    });

    it('no Supabase session cookie: no auth request, straight to /login', async () => {
      const response = await middleware(req('/insights?period=year', { session: false }));
      expect(mockGetUser).not.toHaveBeenCalled();
      expect(returnPath(response)).toBe('/insights?period=year');
    });

    it.each(['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email'])(
      '%s is public',
      async (path) => {
        noSession();
        const response = await middleware(req(path));
        expect(response.status).toBe(200);
      }
    );

    it.each(['/sw.js', '/offline.html', '/workbox-1275fb74.js', '/manifest/bg'])(
      '%s (a public file or the manifest) is never redirected',
      async (path) => {
        const response = await middleware(req(path, { session: false }));
        expect(response.status).toBe(200);
      }
    );

    it('a file never triggers a session check, even with a session cookie', async () => {
      for (const file of ['/sw.js', '/workbox-1275fb74.js', '/offline.html', '/icon-192x192.png']) {
        const response = await middleware(req(file));
        expect(response.status).toBe(200);
      }
      expect(mockGetUser).not.toHaveBeenCalled();
    });

    it('a dotted segment of a page is still a page (protected), not a file', async () => {
      noSession();
      const response = await middleware(req('/goals/a.b'));
      expect(response.status).toBe(307);
    });

    it('a session split into chunks (sb-…-auth-token.0, .1) is a session', async () => {
      signedIn();
      const response = await middleware(
        new NextRequest('http://localhost:3000/insights', {
          headers: { cookie: 'sb-ref-auth-token.0=part1; sb-ref-auth-token.1=part2' },
        })
      );
      expect(response.status).toBe(200);
      expect(mockGetUser).toHaveBeenCalledTimes(1);
    });

    it('allows a signed-in person through, with ONE auth request', async () => {
      signedIn();
      const response = await middleware(req('/insights'));
      expect(response.status).toBe(200);
      expect(mockGetUser).toHaveBeenCalledTimes(1);
    });
  });

  describe('an auth service that does not answer is not "no session"', () => {
    it.each([
      ['a network failure', { name: 'AuthRetryableFetchError', status: 0 }],
      ['a 503', { name: 'AuthRetryableFetchError', status: 503 }],
      ['a non-JSON reply', { name: 'AuthUnknownError' }],
      ['a 500 from the API', { name: 'AuthApiError', status: 500 }],
    ])('%s: the page loads, no redirect, the owner cookie is left alone', async (_label, error) => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null }, error });
      const response = await middleware(req('/dashboard'));
      expect(response.status).toBe(200);
      expect(location(response)).toBeNull();
      expect(response.cookies.get(OWNER_COOKIE)).toBeUndefined();
    });

    it('no answer within the time limit: the page loads, no redirect', async () => {
      jest.useFakeTimers();
      try {
        mockGetUser.mockReturnValueOnce(new Promise(() => undefined)); // never answers
        const pending = middleware(req('/dashboard'));
        await jest.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);
        const response = await pending;
        expect(response.status).toBe(200);
        expect(location(response)).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('control: an answer just inside the time limit is used (a 401 redirects)', async () => {
      jest.useFakeTimers();
      try {
        mockGetUser.mockReturnValueOnce(
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ data: { user: null }, error: { name: 'AuthApiError', status: 401 } }),
              AUTH_TIMEOUT_MS - 10
            )
          )
        );
        const pending = middleware(req('/dashboard'));
        await jest.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS);
        expect((await pending).status).toBe(307);
      } finally {
        jest.useRealTimers();
      }
    });

    it('a 429 (rate-limited) is not "signed out": the page loads', async () => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: null },
        error: { name: 'AuthApiError', status: 429 },
      });
      const response = await middleware(req('/dashboard'));
      expect(response.status).toBe(200);
    });

    it('a call that throws is "not answering", not a 500', async () => {
      mockGetUser.mockRejectedValueOnce(new Error('socket hang up'));
      const response = await middleware(req('/dashboard'));
      expect(response.status).toBe(200);
    });

    it('control: an invalid session (401) does redirect', async () => {
      noSession();
      const response = await middleware(req('/dashboard'));
      expect(response.status).toBe(307);
    });
  });

  describe('the owner cookie', () => {
    it('is set to the hash of the user id, readable by the page, never the id itself', async () => {
      signedIn('user-abc');
      const response = await middleware(req('/dashboard'));
      const cookie = response.cookies.get(OWNER_COOKIE)!;
      expect(cookie.value).toBe(await ownerTag('user-abc'));
      expect(cookie.value).not.toContain('user-abc');
      expect(cookie.httpOnly).toBeFalsy();
      expect(cookie.sameSite).toBe('lax');
    });

    const withOwner = (path: string, tag: string) =>
      new NextRequest(`http://localhost:3000${path}`, {
        headers: { cookie: `${SESSION}; ${OWNER_COOKIE}=${tag}` },
      });

    it('is deleted without a session (on a public page, and on the redirect to /login)', async () => {
      noSession();
      const onPublic = await middleware(withOwner('/', 'a'.repeat(64)));
      expect(onPublic.cookies.get(OWNER_COOKIE)?.value).toBe('');
      noSession();
      const onProtected = await middleware(withOwner('/dashboard', 'a'.repeat(64)));
      expect(onProtected.cookies.get(OWNER_COOKIE)?.value).toBe('');
    });

    it('is not written again when the browser already has it (no Set-Cookie)', async () => {
      signedIn('user-abc');
      const response = await middleware(withOwner('/dashboard', await ownerTag('user-abc')));
      expect(response.cookies.get(OWNER_COOKIE)).toBeUndefined();
      expect(response.headers.get('set-cookie') ?? '').not.toContain(OWNER_COOKIE);
    });

    it("is replaced when the browser has someone else's", async () => {
      signedIn('user-abc');
      const response = await middleware(withOwner('/dashboard', 'b'.repeat(64)));
      expect(response.cookies.get(OWNER_COOKIE)?.value).toBe(await ownerTag('user-abc'));
    });

    it('without a session and without the cookie, nothing to delete (no Set-Cookie)', async () => {
      noSession();
      const response = await middleware(req('/'));
      expect(response.headers.get('set-cookie') ?? '').not.toContain(OWNER_COOKIE);
    });
  });

  describe('the cookies Supabase asks to set survive a redirect (a rotated or cleared token)', () => {
    const writesCookie = (answer: object) =>
      mockGetUser.mockImplementationOnce(async () => {
        lastOptions!.cookies.setAll([{ name: 'sb-ref-auth-token', value: 'rotated', options: {} }]);
        return answer;
      });

    it('on the redirect to /login (rule 1)', async () => {
      writesCookie({ data: { user: null }, error: { name: 'AuthApiError', status: 401 } });
      const response = await middleware(req('/dashboard'));
      expect(response.status).toBe(307);
      expect(response.cookies.get('sb-ref-auth-token')?.value).toBe('rotated');
    });

    it('on the redirect away from /login (rule 2)', async () => {
      writesCookie({ data: { user: { id: 'user-123' } }, error: null });
      const response = await middleware(req('/login'));
      expect(response.status).toBe(307);
      expect(response.cookies.get('sb-ref-auth-token')?.value).toBe('rotated');
    });
  });

  describe('the owner cookie is Secure on https only (a local or LAN build is plain http)', () => {
    it.each([
      ['https://app.example', true],
      ['http://localhost:3000', false],
    ])('%s → Secure %s', async (origin, secure) => {
      signedIn('user-abc');
      const response = await middleware(
        new NextRequest(`${origin}/dashboard`, { headers: { cookie: SESSION } })
      );
      expect(!!response.cookies.get(OWNER_COOKIE)?.secure).toBe(secure);
    });
  });

  describe('a signed-in person on /login or /signup', () => {
    it.each(['/login', '/signup'])('%s goes to the dashboard', async (path) => {
      signedIn();
      const response = await middleware(req(path));
      expect(response.status).toBe(307);
      expect(new URL(location(response)!).pathname).toBe('/dashboard');
    });

    it('goes where they were going (same-site path with its query)', async () => {
      signedIn();
      const response = await middleware(
        req(`/login?redirect=${encodeURIComponent('/join?token=t1')}`)
      );
      const to = new URL(location(response)!);
      expect(`${to.pathname}${to.search}`).toBe('/join?token=t1');
      expect(to.origin).toBe('http://localhost:3000');
    });

    it.each(['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
      'never to an outside address: %s',
      async (target) => {
        signedIn();
        const response = await middleware(req(`/login?redirect=${encodeURIComponent(target)}`));
        const to = new URL(location(response)!);
        expect(to.origin).toBe('http://localhost:3000');
        expect(to.pathname).toBe('/dashboard');
      }
    );
  });

  it('MUST-FIND: without the publishable key it refuses, and the old name is not read', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_old_name';
    await expect(middleware(req('/dashboard'))).rejects.toThrow(
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are set'
    );
  });

  it('passes /api routes through WITHOUT a Supabase auth round-trip', async () => {
    const response = await middleware(req('/api/dashboard/stats'));
    expect(response.status).toBe(200);
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it('bypasses auth in BENCHMARK_MODE', async () => {
    process.env.BENCHMARK_MODE = 'true';
    const response = await middleware(req('/dashboard'));
    expect(response.status).toBe(200);
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it('bypasses auth in BENCHMARK_MODE even in production', async () => {
    process.env.BENCHMARK_MODE = 'true';
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const response = await middleware(req('/dashboard'));
    // CI benchmarks run with `npm run start`, which sets NODE_ENV=production
    expect(response.status).toBe(200);
    expect(mockGetUser).not.toHaveBeenCalled();
  });
});
