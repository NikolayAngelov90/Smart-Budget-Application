/**
 * Subscription Detection Cron Job Tests
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * Task 7.3: Integration test for cron endpoint
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status || 200,
      json: async () => body,
    })),
  },
}));

jest.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: jest.fn(),
}));

jest.mock('@/lib/services/subscriptionService', () => ({
  detectSubscriptions: jest.fn(),
  flagUnusedSubscriptions: jest.fn(),
  hasEnoughHistory: jest.fn(),
}));

// The second daily retry slot for account-notice pushes (spec-account-deletion-notifications).
// Resolves by default (the real one always returns a promise); tests override ONCE,
// so nothing leaks into the next test in a randomised order.
jest.mock('@/lib/services/accountNoticeService', () => ({
  deliverAccountNoticePushes: jest.fn().mockResolvedValue(null),
}));

jest.mock('@/lib/services/transactionConversion', () => ({
  convertPendingTransactions: jest
    .fn()
    .mockResolvedValue({ considered: 0, converted: 0, stillPending: 0 }),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import { NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { deliverAccountNoticePushes } from '@/lib/services/accountNoticeService';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
import {
  detectSubscriptions,
  flagUnusedSubscriptions,
  hasEnoughHistory,
} from '@/lib/services/subscriptionService';
import { logger } from '@/lib/utils/logger';

const mockCreateServiceRoleClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;
const mockDetectSubscriptions = detectSubscriptions as jest.MockedFunction<
  typeof detectSubscriptions
>;
const mockFlagUnused = flagUnusedSubscriptions as jest.MockedFunction<
  typeof flagUnusedSubscriptions
>;
const mockHasEnoughHistory = hasEnoughHistory as jest.MockedFunction<typeof hasEnoughHistory>;
const mockJsonResponse = NextResponse.json as jest.MockedFunction<typeof NextResponse.json>;

// MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`: four tests each built a
// hand-rolled from().select().limit() for the route's one read, the eligible
// users from user_profiles.
function usersDb(users: { id: string }[]) {
  return createSupabaseMock({ tables: { user_profiles: { data: users, error: null } } }).client;
}

// Dynamic import to load after mocks are set up
let GET: (request: Request) => Promise<unknown>;
let POST: () => Promise<unknown>;

beforeAll(async () => {
  const mod = await import('../route');
  GET = mod.GET as unknown as (request: Request) => Promise<unknown>;
  POST = mod.POST as unknown as () => Promise<unknown>;
});

describe('GET /api/cron/subscription-detect', () => {
  const CRON_SECRET = 'test-cron-secret-value';

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = CRON_SECRET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  function createRequest(token?: string) {
    const headers = new Headers();
    if (token) {
      headers.set('authorization', `Bearer ${token}`);
    }
    return {
      headers: {
        get: (name: string) => headers.get(name),
      },
    } as unknown as Request;
  }

  it('returns 401 when no authorization header is provided', async () => {
    const request = createRequest();
    await GET(request);

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, error: 'Unauthorized' }),
      expect.objectContaining({ status: 401 })
    );
  });

  it('returns 401 when token is invalid', async () => {
    const request = createRequest('wrong-secret');
    await GET(request);

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, error: 'Unauthorized' }),
      expect.objectContaining({ status: 401 })
    );
  });

  it('is the SECOND retry slot for account-notice pushes: runs once, even with no users, and reports its counts', async () => {
    const counts = { considered: 1, sent: 1, deferred: 0, notDelivered: 0, skipped: 0 };
    (deliverAccountNoticePushes as jest.Mock).mockResolvedValueOnce(counts);
    mockCreateServiceRoleClient.mockReturnValue(
      usersDb([]) as unknown as ReturnType<typeof createServiceRoleClient>
    );

    await GET(createRequest(CRON_SECRET));

    expect(deliverAccountNoticePushes).toHaveBeenCalledTimes(1);
    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, noticePushes: counts }),
      expect.objectContaining({ status: 200 })
    );
  });

  it('sweeps transactions still waiting for an ECB rate, and reports it (currencies 10.1)', async () => {
    const counts = { considered: 2, converted: 1, stillPending: 1 };
    (convertPendingTransactions as jest.Mock).mockResolvedValueOnce(counts);
    mockCreateServiceRoleClient.mockReturnValue(
      usersDb([]) as unknown as ReturnType<typeof createServiceRoleClient>
    );

    await GET(createRequest(CRON_SECRET));

    expect(convertPendingTransactions).toHaveBeenCalledWith(expect.anything(), { limit: 1000 });
    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, conversions: counts }),
      expect.objectContaining({ status: 200 })
    );
  });

  // detector: expected-swallow — the non-fatal contract IS the subject: the sweep is made to fail, the job must still succeed
  it('a failing conversion sweep never fails this job', async () => {
    (convertPendingTransactions as jest.Mock).mockRejectedValueOnce(new Error('regression'));
    mockCreateServiceRoleClient.mockReturnValue(
      usersDb([]) as unknown as ReturnType<typeof createServiceRoleClient>
    );

    await GET(createRequest(CRON_SECRET));

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, conversions: null }),
      expect.objectContaining({ status: 200 })
    );
    expect(logger.error).toHaveBeenCalledWith(
      'SubscriptionCron',
      expect.stringContaining('pending conversion failed (non-fatal)'),
      expect.objectContaining({ message: 'regression' })
    );
  });

  // detector: expected-swallow — the non-fatal contract IS the subject: the notice retry is made to fail, the job must still succeed
  it('a failing notice retry never fails this job', async () => {
    (deliverAccountNoticePushes as jest.Mock).mockRejectedValueOnce(new Error('regression'));
    mockCreateServiceRoleClient.mockReturnValue(
      usersDb([]) as unknown as ReturnType<typeof createServiceRoleClient>
    );

    await GET(createRequest(CRON_SECRET));

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, noticePushes: null }),
      expect.objectContaining({ status: 200 })
    );
    expect(logger.error).toHaveBeenCalledWith(
      'SubscriptionCron',
      expect.stringContaining('account notice retry failed (non-fatal)'),
      expect.objectContaining({ message: 'regression' })
    );
  });

  it('processes eligible users successfully', async () => {
    const mockSupabase = usersDb([{ id: 'user-1' }, { id: 'user-2' }]);
    mockCreateServiceRoleClient.mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof createServiceRoleClient>
    );
    mockHasEnoughHistory.mockResolvedValue(true);
    mockDetectSubscriptions.mockResolvedValue({ found: 0, inserted: 0, updated: 0, failed: 0 });
    mockFlagUnused.mockResolvedValue(0);

    const request = createRequest(CRON_SECRET);
    await GET(request);

    expect(mockHasEnoughHistory).toHaveBeenCalledTimes(2);
    expect(mockDetectSubscriptions).toHaveBeenCalledTimes(2);
    expect(mockFlagUnused).toHaveBeenCalledTimes(2);

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        usersProcessed: 2,
      }),
      expect.objectContaining({ status: 200 })
    );
  });

  it('skips users without enough history', async () => {
    const mockSupabase = usersDb([{ id: 'user-1' }]);
    mockCreateServiceRoleClient.mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof createServiceRoleClient>
    );
    mockHasEnoughHistory.mockResolvedValue(false);

    const request = createRequest(CRON_SECRET);
    await GET(request);

    expect(mockDetectSubscriptions).not.toHaveBeenCalled();
    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        usersProcessed: 0,
      }),
      expect.objectContaining({ status: 200 })
    );
  });

  it('reports what was really written: found, new, updated, failed, flagged', async () => {
    const mockSupabase = usersDb([{ id: 'user-1' }]);
    mockCreateServiceRoleClient.mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof createServiceRoleClient>
    );
    mockHasEnoughHistory.mockResolvedValue(true);
    // Five patterns found: one new row, two updated, one failed, one left as it was.
    mockDetectSubscriptions.mockResolvedValue({ found: 5, inserted: 1, updated: 2, failed: 1 });
    mockFlagUnused.mockResolvedValue(1);

    const request = createRequest(CRON_SECRET);
    await GET(request);

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        usersProcessed: 1,
        subscriptionsFound: 5,
        subscriptionsInserted: 1,
        subscriptionsUpdated: 2,
        subscriptionsUnchanged: 1,
        subscriptionsFailed: 1,
        subscriptionsFlagged: 1,
      }),
      expect.objectContaining({ status: 200 })
    );
    // The old key counted patterns found as if each were a new subscription.
    expect(mockJsonResponse.mock.calls[0]![0]).not.toHaveProperty('subscriptionsDetected');
    expect(logger.info).toHaveBeenCalledWith(
      'SubscriptionCron',
      'User user-1: 5 found, 1 new, 2 updated, 1 unchanged, 1 failed'
    );
    expect(logger.info).toHaveBeenCalledWith('SubscriptionCron', 'User user-1: 1 flagged unused');
    expect(logger.info).toHaveBeenCalledWith(
      'SubscriptionCron',
      expect.stringMatching(
        /^Completed: 1\/1 users, 5 found, 1 new, 2 updated, 1 unchanged, 1 failed, 1 flagged unused, 0 errors, \d+ms$/
      )
    );
  });

  it('what detection wrote is reported even when the unused check then fails', async () => {
    const mockSupabase = usersDb([{ id: 'user-1' }]);
    mockCreateServiceRoleClient.mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof createServiceRoleClient>
    );
    mockHasEnoughHistory.mockResolvedValue(true);
    mockDetectSubscriptions.mockResolvedValue({ found: 2, inserted: 1, updated: 1, failed: 0 });
    mockFlagUnused.mockRejectedValue(new Error('read failed'));

    await GET(createRequest(CRON_SECRET));

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriptionsInserted: 1,
        subscriptionsUpdated: 1,
        subscriptionsFlagged: 0,
        errorCount: 1,
      }),
      expect.objectContaining({ status: 200 })
    );
    expect(logger.info).toHaveBeenCalledWith(
      'SubscriptionCron',
      'User user-1: 2 found, 1 new, 1 updated, 0 unchanged, 0 failed'
    );
  });

  it('handles errors gracefully and continues processing', async () => {
    const mockSupabase = usersDb([{ id: 'user-1' }, { id: 'user-2' }]);
    mockCreateServiceRoleClient.mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof createServiceRoleClient>
    );
    mockHasEnoughHistory.mockResolvedValue(true);
    mockDetectSubscriptions
      .mockRejectedValueOnce(new Error('Database error'))
      .mockResolvedValueOnce({ found: 0, inserted: 0, updated: 0, failed: 0 });
    mockFlagUnused.mockResolvedValue(0);

    const request = createRequest(CRON_SECRET);
    await GET(request);

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        usersProcessed: 1,
        errorCount: 1,
      }),
      expect.objectContaining({ status: 200 })
    );
  });
});

describe('POST /api/cron/subscription-detect', () => {
  // Its own clean mocks (issue #111's shape): the GET block's beforeEach does not run here.
  beforeEach(() => jest.clearAllMocks());

  it('returns 405 Method Not Allowed', async () => {
    await POST();

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Method not allowed. Use GET for cron job execution.' }),
      expect.objectContaining({ status: 405 })
    );
  });
});
