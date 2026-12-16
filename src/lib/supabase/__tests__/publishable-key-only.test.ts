/**
 * @jest-environment node
 *
 * The client and the server read NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and nothing
 * else (2026-12-16). The legacy anon key is disabled for this project, and a fallback
 * to its name once let a missing key pass unnoticed.
 */
const mockBrowser = jest.fn(() => ({ kind: 'browser' }));
const mockServer = jest.fn(() => ({ kind: 'server' }));
// Wrapped: jest.mock is hoisted above the consts, so they are read only when called.
jest.mock('@supabase/ssr', () => ({
  createBrowserClient: (...args: unknown[]) => (mockBrowser as jest.Mock)(...args),
  createServerClient: (...args: unknown[]) => (mockServer as jest.Mock)(...args),
}));
jest.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { createClient as createBrowser } from '@/lib/supabase/client';
import { createClient as createServer } from '@/lib/supabase/server';

const URL = 'https://test.supabase.co';
const env = process.env;
beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...env, NEXT_PUBLIC_SUPABASE_URL: URL };
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
});
afterAll(() => {
  process.env = env;
});

describe.each([
  ['the browser client', async () => createBrowser(), mockBrowser],
  ['the server client', async () => createServer(), mockServer],
])('%s', (_what, make, factory) => {
  test('CONTROL: with the publishable key it is made with that key', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_x';
    await make();
    // The URL and the key are the first two arguments (the server client adds cookies).
    expect((factory as jest.Mock).mock.calls[0]?.slice(0, 2)).toEqual([URL, 'sb_publishable_x']);
  });

  test('MUST-FIND: without it, it refuses, and names the key', async () => {
    await expect(make()).rejects.toThrow('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are set');
    expect(factory).not.toHaveBeenCalled();
  });

  test('MUST-FIND: the old name is not read', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_old_name';
    await expect(make()).rejects.toThrow('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(factory).not.toHaveBeenCalled();
  });
});
