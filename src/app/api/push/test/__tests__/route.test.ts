/**
 * /api/push/test POST — test notification delivery
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    })),
  },
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/services/pushService', () => ({ sendPushToUser: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { sendPushToUser } from '@/lib/services/pushService';
import bgMessages from '../../../../../../messages/bg.json';
import { POST } from '../route';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockServiceClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;
const mockPush = sendPushToUser as jest.MockedFunction<typeof sendPushToUser>;

const ORIGINAL_ENV = process.env;

// MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`: the factory supplies
// auth.getUser for `user` (null -> unauthenticated) and the count query below.
const authClient = (user: { id: string } | null) => createSupabaseMock({ user }).client;
/** The service-role count of this user's subscribed devices. */
const countDb = (count: number, language?: string) =>
  createSupabaseMock({
    tables: {
      push_subscriptions: { data: null, count, error: null },
      user_profiles: { data: { preferences: { language } }, error: null },
    },
  });

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ORIGINAL_ENV, VAPID_PRIVATE_KEY: 'priv', NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub' };
});
afterAll(() => {
  process.env = ORIGINAL_ENV;
});

it('401 when unauthenticated', async () => {
  mockCreateClient.mockResolvedValue(authClient(null) as never);
  expect((await POST()).status).toBe(401);
});

it('503 when VAPID is not configured', async () => {
  delete process.env.VAPID_PRIVATE_KEY;
  mockCreateClient.mockResolvedValue(authClient({ id: 'u' }) as never);
  expect((await POST()).status).toBe(503);
});

it('returns sent:0 and does not push when the user has no subscribed devices', async () => {
  mockCreateClient.mockResolvedValue(authClient({ id: 'u' }) as never);
  const db = countDb(0);
  mockServiceClient.mockReturnValue(db.client);
  const res = await POST();
  expect(res.status).toBe(200);
  expect((await res.json()).data.sent).toBe(0);
  // PAIRED: the count was read, for THIS user - so "no push" is the answer to
  // zero devices, not a path that never asked.
  expect(db.callsTo('push_subscriptions', 'eq')).toContainEqual(['user_id', 'u']);
  expect(mockPush).not.toHaveBeenCalled();
});

it('sends a test push to each subscribed device', async () => {
  mockCreateClient.mockResolvedValue(authClient({ id: 'u' }) as never);
  mockServiceClient.mockReturnValue(countDb(2).client);
  const res = await POST();
  expect(res.status).toBe(200);
  expect((await res.json()).data.sent).toBe(2);
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush.mock.calls[0]![2].type).toBe('test');
});

it('the test push is in the stored language, as every real push is', async () => {
  mockCreateClient.mockResolvedValue(authClient({ id: 'u' }) as never);
  const db = countDb(1, 'bg');
  mockServiceClient.mockReturnValue(db.client);
  await POST();
  expect(db.callsTo('user_profiles', 'eq')).toContainEqual(['id', 'u']);
  expect(mockPush.mock.calls[0]![2].text).toEqual({
    title: bgMessages.push.testTitle,
    body: bgMessages.push.testBody,
  });
});
