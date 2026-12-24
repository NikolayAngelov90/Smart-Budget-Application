/**
 * OAuth Callback Route Tests
 * Story 11.1: Streamlined Onboarding Flow
 *
 * Test Coverage:
 * AC-1: OAuth display name pre-fill
 * Task 4: Auth callback updates for streamlined flow
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextResponse: {
    redirect: jest.fn((url: string | URL) => ({
      status: 307,
      headers: new Headers({ Location: url.toString() }),
    })),
  },
}));

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock, type SupabaseMock } from '@/test-utils/supabaseChain';
import { logger } from '@/lib/utils/logger';

jest.mock('@/lib/supabase/server');
const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

describe('GET /auth/callback', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockSupabase: any;
  let db: SupabaseMock;

  const mockUserId = '550e8400-e29b-41d4-a716-446655440000';

  beforeEach(() => {
    jest.clearAllMocks();

    // MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The callback checks
    // categories (to seed defaults), updates user_profiles.display_name, and
    // calls the seed rpc. The old hand-rolled update side-channels are now reads
    // of the user_profiles calls.
    db = createSupabaseMock({
      tables: {
        categories: { data: [], error: null },
        user_profiles: { data: null, error: null },
      },
    });
    mockSupabase = db.client;
    mockSupabase.auth.exchangeCodeForSession = jest.fn();
    mockCreateClient.mockResolvedValue(mockSupabase);
  });

  it('pre-fills display_name from OAuth full_name metadata', async () => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: {
        user: {
          id: mockUserId,
          user_metadata: { full_name: 'John Doe' },
        },
      },
      error: null,
    });

    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback?code=test-code');
    await GET(request as never);

    // Verify display name was pre-filled with correct value and user ID
    expect(mockSupabase.from).toHaveBeenCalledWith('user_profiles');
    expect(db.allCallsTo('user_profiles', 'update')).toContainEqual([{ display_name: 'John Doe' }]);
    expect(db.allCallsTo('user_profiles', 'eq')).toContainEqual(['id', mockUserId]);
  });

  it('pre-fills display_name from OAuth name metadata when full_name is absent', async () => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: {
        user: {
          id: mockUserId,
          user_metadata: { name: 'Jane Smith' },
        },
      },
      error: null,
    });

    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback?code=test-code');
    await GET(request as never);

    expect(mockSupabase.from).toHaveBeenCalledWith('user_profiles');
    expect(db.allCallsTo('user_profiles', 'update')).toContainEqual([
      { display_name: 'Jane Smith' },
    ]);
    expect(db.allCallsTo('user_profiles', 'eq')).toContainEqual(['id', mockUserId]);
  });

  it('does not update display_name when no OAuth name metadata is available', async () => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: {
        user: {
          id: mockUserId,
          user_metadata: {},
        },
      },
      error: null,
    });

    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback?code=test-code');
    await GET(request as never);

    // Should only call from('categories') for seeding check, not from('user_profiles')
    const fromCalls = mockSupabase.from.mock.calls.map((c: string[]) => c[0]);
    expect(fromCalls).toContain('categories');
    expect(fromCalls).not.toContain('user_profiles');
  });

  describe('back where the person was going (2026-12-24)', () => {
    const signIn = async (cookie?: string) => {
      mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
        data: { user: { id: mockUserId, user_metadata: {} } },
        error: null,
      });
      const { GET } = await import('@/app/auth/callback/route');
      const request = new Request('http://localhost:3000/auth/callback?code=c', {
        headers: cookie ? { cookie } : {},
      });
      return (await GET(request as never)) as unknown as { headers: Headers };
    };

    it('returns to the remembered same-site path, query included, and forgets it', async () => {
      const response = await signIn(`a=1; app-return-path=${encodeURIComponent('/join?token=t1')}`);
      expect(response.headers.get('Location')).toBe('http://localhost:3000/join?token=t1');
      expect(response.headers.get('Set-Cookie')).toContain('app-return-path=; Path=/; Max-Age=0');
    });

    it.each([
      encodeURIComponent('https://evil.example/'),
      encodeURIComponent('//evil.example'),
      encodeURIComponent('/\\evil.example'),
      '%E0%A4%A', // malformed: never a 500
    ])('an unsafe or malformed remembered path (%s): the start page', async (value) => {
      const response = await signIn(`app-return-path=${value}`);
      expect(response.headers.get('Location')).toBe('http://localhost:3000/');
    });

    it('nothing remembered: the start page', async () => {
      const response = await signIn();
      expect(response.headers.get('Location')).toBe('http://localhost:3000/');
    });
  });

  it('redirects to login when no code is present', async () => {
    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback');
    await GET(request as never);

    expect(NextResponse.redirect).toHaveBeenCalledWith(
      expect.stringContaining('/login?error=missing_code')
    );
  });

  it('redirects to login on auth error', async () => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: null,
      error: { message: 'Invalid code' },
    });

    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback?code=bad-code');
    await GET(request as never);

    expect(NextResponse.redirect).toHaveBeenCalledWith(
      expect.stringContaining('/login?error=auth_failed')
    );
  });

  it('seeds categories for new users', async () => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: {
        user: {
          id: mockUserId,
          user_metadata: { full_name: 'Test User' },
        },
      },
      error: null,
    });

    const { GET } = await import('@/app/auth/callback/route');

    const request = new Request('http://localhost:3000/auth/callback?code=test-code');
    await GET(request as never);

    expect(mockSupabase.rpc).toHaveBeenCalledWith('seed_user_categories', {
      target_user_id: mockUserId,
    });
  });

  // spec-cyrillic-names: the provider's name follows the shared name rule.
  it.each([
    ['a Bulgarian name, normalised', '  Иван   Петров ', 'Иван Петров'],
    ['a decomposed letter, composed (NFC)', 'Чай'.normalize('NFD'), 'Чай'],
  ])('pre-fills %s', async (_label, fullName, stored) => {
    mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: { id: mockUserId, user_metadata: { full_name: fullName } } },
      error: null,
    });
    const { GET } = await import('@/app/auth/callback/route');
    await GET(new Request('http://localhost:3000/auth/callback?code=test-code') as never);
    expect(db.allCallsTo('user_profiles', 'update')).toEqual([[{ display_name: stored }]]);
  });

  it.each([
    ['an emoji family (zero-width joiners)', 'Ivan \u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    ['a control character', 'Iva\u0007n'],
  ])(
    'does not pre-fill a name the rule refuses: %s - sign-in still completes',
    async (_label, fullName) => {
      mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
        data: { user: { id: mockUserId, user_metadata: { full_name: fullName } } },
        error: null,
      });
      const { GET } = await import('@/app/auth/callback/route');
      const response = await GET(
        new Request('http://localhost:3000/auth/callback?code=test-code') as never
      );
      expect(db.allCallsTo('user_profiles', 'update')).toEqual([]);
      expect(response.headers.get('location')).toBe('http://localhost:3000/');
    }
  );

  // supabase-js RETURNS a refused write as { error }; the pre-fill logs it, and sign-in still completes.
  it('logs a refused display-name pre-fill (returned, not thrown) and still signs in', async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    db = createSupabaseMock({
      tables: {
        categories: { data: [], error: null },
        user_profiles: {
          data: null,
          error: { message: 'violates check constraint', code: '23514' },
        },
      },
    });
    mockSupabase = db.client;
    mockSupabase.auth.exchangeCodeForSession = jest.fn().mockResolvedValue({
      data: { user: { id: mockUserId, user_metadata: { full_name: 'Иван' } } },
      error: null,
    });
    mockCreateClient.mockResolvedValue(mockSupabase);
    const { GET } = await import('@/app/auth/callback/route');
    const response = await GET(
      new Request('http://localhost:3000/auth/callback?code=test-code') as never
    );
    expect(db.allCallsTo('user_profiles', 'update')).toEqual([[{ display_name: 'Иван' }]]);
    expect(errorSpy).toHaveBeenCalledWith(
      'AuthCallback',
      'Failed to pre-fill display name:',
      'violates check constraint'
    );
    expect(response.headers.get('location')).toBe('http://localhost:3000/');
    errorSpy.mockRestore();
  });

  // The language of Supabase's emails (src/lib/auth/emailLocale.ts): set from the
  // language cookie when the account has none (a Google account never does).
  describe('email language', () => {
    const signIn = async (metadata: Record<string, unknown>, cookie?: string) => {
      mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
        data: { user: { id: mockUserId, user_metadata: metadata } },
        error: null,
      });
      mockSupabase.auth.updateUser = jest.fn().mockResolvedValue({ data: {}, error: null });
      const { GET } = await import('@/app/auth/callback/route');
      const request = new Request('http://localhost:3000/auth/callback?code=test-code', {
        headers: cookie ? { cookie } : {},
      });
      return GET(request as never);
    };

    it('stores the cookie language when the account has none', async () => {
      await signIn({ full_name: 'Иван' }, 'NEXT_LOCALE=bg');
      expect(mockSupabase.auth.updateUser).toHaveBeenCalledWith({ data: { locale: 'bg' } });
    });

    it('never overwrites a language the account already has', async () => {
      await signIn({ locale: 'en' }, 'NEXT_LOCALE=bg');
      expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
    });

    it('stores nothing without a supported language cookie', async () => {
      await signIn({}, 'NEXT_LOCALE=de');
      await signIn({});
      expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
    });

    // Push notifications are written in preferences.language. The same cases run
    // against the real database in signup-language.rls.test.ts.
    it.each([
      ['none stored: the app language is', { currency_format: 'EUR' }, 'NEXT_LOCALE=bg', 'bg'],
      ['English stored: it stays', { language: 'en' }, 'NEXT_LOCALE=bg', null],
      ['no supported cookie: nothing is', {}, 'NEXT_LOCALE=de', null],
    ])('push language, %s', async (_what, preferences, cookie, expected) => {
      const withProfile = createSupabaseMock({
        tables: {
          categories: { data: [{ id: 'c' }], error: null },
          user_profiles: { data: { preferences }, error: null },
        },
      });
      withProfile.client.auth.exchangeCodeForSession = mockSupabase.auth
        .exchangeCodeForSession as never;
      mockSupabase = withProfile.client;
      mockCreateClient.mockResolvedValue(mockSupabase);
      const response = await signIn({ locale: 'en' }, cookie);
      expect(mockSupabase.rpc.mock.calls).toEqual(
        expected ? [['patch_user_preferences', { p_patch: { language: expected } }]] : []
      );
      expect(response.headers.get('location')).toBe('http://localhost:3000/');
    });

    it('a failure to store the push language never blocks the sign-in', async () => {
      db = createSupabaseMock({
        tables: {
          categories: { data: [{ id: 'c' }], error: null },
          user_profiles: { data: { preferences: {} }, error: null },
        },
      });
      db.client.auth.exchangeCodeForSession = mockSupabase.auth.exchangeCodeForSession as never;
      mockSupabase = db.client;
      mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
      mockCreateClient.mockResolvedValue(mockSupabase);
      const response = await signIn({ locale: 'bg' }, 'NEXT_LOCALE=bg');
      expect(mockSupabase.rpc).toHaveBeenCalledTimes(1);
      expect(response.headers.get('location')).toBe('http://localhost:3000/');
    });

    it('a failure to store it never blocks the sign-in', async () => {
      mockSupabase.auth.exchangeCodeForSession.mockResolvedValue({
        data: { user: { id: mockUserId, user_metadata: {} } },
        error: null,
      });
      mockSupabase.auth.updateUser = jest
        .fn()
        .mockResolvedValue({ data: null, error: { message: 'boom' } });
      const { GET } = await import('@/app/auth/callback/route');
      const response = await GET(
        new Request('http://localhost:3000/auth/callback?code=test-code', {
          headers: { cookie: 'NEXT_LOCALE=bg' },
        }) as never
      );
      expect(mockSupabase.auth.updateUser).toHaveBeenCalled();
      expect(response.headers.get('location')).toBe('http://localhost:3000/');
    });
  });
});
