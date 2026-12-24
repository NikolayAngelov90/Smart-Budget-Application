/**
 * GET /api/cron/weekly-digest — Route Tests
 * Story 11.7: Weekly Financial Digest
 *
 * - 401 when CRON_SECRET missing / invalid
 * - Calls generateDigestForUser for each eligible user
 * - Skips users with weekly_digest_enabled = false
 * - Returns metrics { success, usersProcessed, digestsGenerated, errors }
 * - Returns 500 on unexpected error
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextRequest: jest.fn(),
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    })),
  },
}));

jest.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: jest.fn(),
}));

jest.mock('@/lib/services/pushService', () => ({
  dispatchCategorizedPush: jest.fn().mockResolvedValue(undefined),
  // See the reengagement route test: without this the cohort abort fires and
  // every test in the file fails.
  isPushConfigured: jest.fn(() => true),
}));
const mockConvertPending = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/services/transactionConversion', () => ({
  convertPendingTransactions: (...args: unknown[]) => mockConvertPending(...args),
}));
jest.mock('@/lib/services/digestService', () => ({
  generateDigestForUser: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

// Account notices ride this daily run for their push retry
// (spec-account-deletion-notifications); its own module, with its own tests.
// Resolves by default (the real one always returns a promise); tests override ONCE,
// so nothing leaks into the next test in a randomised order.
jest.mock('@/lib/services/accountNoticeService', () => ({
  deliverAccountNoticePushes: jest.fn().mockResolvedValue(null),
}));

jest.mock('date-fns', () => ({
  startOfWeek: jest.fn(() => new Date('2026-03-23T00:00:00Z')),
  subWeeks: jest.fn(() => new Date('2026-03-26T08:00:00Z')),
}));

import { NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { generateDigestForUser } from '@/lib/services/digestService';
import { deliverAccountNoticePushes } from '@/lib/services/accountNoticeService';
import { logger } from '@/lib/utils/logger';

const mockCreateServiceRoleClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;
const mockGenerateDigest = generateDigestForUser as jest.MockedFunction<
  typeof generateDigestForUser
>;
const mockJsonResponse = NextResponse.json as jest.MockedFunction<typeof NextResponse.json>;

let GET: (request: Request) => Promise<unknown>;

beforeAll(async () => {
  const mod = await import('../route');
  GET = mod.GET as unknown as (request: Request) => Promise<unknown>;
});

const CRON_SECRET = 'test-cron-secret';

/*
 * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. Eight tests each built
 * the same hand-rolled client-and-chain and varied only the users read (the
 * `.limit()` result). Here that is user_profiles; notification_deliveries (the
 * DW-4 already-delivered lookup and the post-send marker) answers "nobody
 * delivered yet", as every hand-rolled copy did.
 */
function digestDb(users: { data: unknown; error: unknown }) {
  return createSupabaseMock({
    tables: {
      user_profiles: users,
      notification_deliveries: { data: [], error: null },
    },
  }).client;
}

function makeRequest(token?: string) {
  return {
    headers: {
      get: (header: string) =>
        header === 'authorization' ? (token ? `Bearer ${token}` : null) : null,
    },
  } as unknown as Request;
}

describe('GET /api/cron/weekly-digest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CRON_SECRET = CRON_SECRET;
    mockJsonResponse.mockImplementation(
      (body: unknown, init?: { status?: number }) =>
        ({
          status: init?.status ?? 200,
          json: async () => body,
        }) as never
    );
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it('returns 401 when Authorization header is missing', async () => {
    const response = (await GET(makeRequest())) as { status: number; json: () => Promise<unknown> };
    expect(response.status).toBe(401);
    expect(deliverAccountNoticePushes).not.toHaveBeenCalled();
  });

  it('retries owed account-notice pushes once per run, and reports their counts', async () => {
    const counts = { considered: 2, sent: 1, deferred: 1, notDelivered: 0, skipped: 0 };
    (deliverAccountNoticePushes as jest.Mock).mockResolvedValueOnce(counts);
    mockCreateServiceRoleClient.mockReturnValue(digestDb({ data: [], error: null }) as never);

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };

    expect(response.status).toBe(200);
    // No `since`: the cron takes the whole 7-day retry window.
    expect(deliverAccountNoticePushes).toHaveBeenCalledTimes(1);
    expect(deliverAccountNoticePushes).toHaveBeenCalledWith();
    expect(((await response.json()) as { noticePushes: unknown }).noticePushes).toEqual(counts);
  });

  // detector: expected-swallow — the non-fatal contract IS the subject: the notice retry is made to fail, the job must still succeed
  it('a failing notice retry never fails the digest', async () => {
    (deliverAccountNoticePushes as jest.Mock).mockRejectedValueOnce(new Error('regression'));
    mockCreateServiceRoleClient.mockReturnValue(digestDb({ data: [], error: null }) as never);

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };

    expect(response.status).toBe(200);
    expect(((await response.json()) as { noticePushes: unknown }).noticePushes).toBeNull();
    expect(logger.error).toHaveBeenCalledWith(
      'WeeklyDigestCron',
      expect.stringContaining('account notice retry failed (non-fatal)'),
      expect.objectContaining({ message: 'regression' })
    );
  });

  it('returns 401 when CRON_SECRET is wrong', async () => {
    const response = (await GET(makeRequest('wrong-secret'))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(401);
  });

  it('calls generateDigestForUser for each enabled user', async () => {
    const users = [
      { id: 'user-1', preferences: {} },
      { id: 'user-2', preferences: { weekly_digest_enabled: true } },
    ];
    const supabaseMock = digestDb({ data: users, error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('written');

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(200);
    expect(mockGenerateDigest).toHaveBeenCalledTimes(2);
    const body = (await response.json()) as {
      success: boolean;
      digestsGenerated: number;
      usersProcessed: number;
    };
    expect(body.success).toBe(true);
    expect(body.digestsGenerated).toBe(2);
    expect(body.usersProcessed).toBe(2);
  });

  it('dispatches a digest-ready push through the category gate (Story 15.5)', async () => {
    const { dispatchCategorizedPush } = jest.requireMock('@/lib/services/pushService') as {
      dispatchCategorizedPush: jest.Mock;
    };
    const supabaseMock = digestDb({ data: [{ id: 'user-1', preferences: {} }], error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('written');

    await GET(makeRequest(CRON_SECRET));

    expect(dispatchCategorizedPush).toHaveBeenCalledWith(
      'user-1',
      'digest',
      expect.objectContaining({
        type: 'digest',
        message: { event: 'weekly_digest' },
        data: { url: '/insights/digest' },
      })
    );
  });

  it('MUST-FIND: a digest that waits for a rate has no push and no mark, and is tried again', async () => {
    const { dispatchCategorizedPush } = jest.requireMock('@/lib/services/pushService') as {
      dispatchCategorizedPush: jest.Mock;
    };
    const supabaseMock = digestDb({ data: [{ id: 'user-1', preferences: {} }], error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('waiting');

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      json: () => Promise<{ digestsGenerated: number; digestsWaiting: number }>;
    };

    expect(await response.json()).toMatchObject({ digestsGenerated: 0, digestsWaiting: 1 });
    expect(dispatchCategorizedPush).not.toHaveBeenCalled();
    // The waiting amounts got their chance before any digest was made.
    expect(mockConvertPending.mock.invocationCallOrder[0]).toBeLessThan(
      mockGenerateDigest.mock.invocationCallOrder[0]!
    );
  });

  it('passes user currency_format preference to generateDigestForUser', async () => {
    const users = [{ id: 'user-1', preferences: { currency_format: 'USD' } }];
    const supabaseMock = digestDb({ data: users, error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('written');

    await GET(makeRequest(CRON_SECRET));

    expect(mockGenerateDigest).toHaveBeenCalledWith('user-1', expect.any(Date), 'USD');
  });

  it('falls back to EUR when currency_format preference is missing', async () => {
    const users = [{ id: 'user-1', preferences: {} }];
    const supabaseMock = digestDb({ data: users, error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('written');

    await GET(makeRequest(CRON_SECRET));

    expect(mockGenerateDigest).toHaveBeenCalledWith('user-1', expect.any(Date), 'EUR');
  });

  it('returns 500 when user_profiles DB query returns an error', async () => {
    const supabaseMock = digestDb({ data: null, error: { message: 'DB connection timeout' } });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(500);
    const body = (await response.json()) as { success: boolean; details: string };
    expect(body.success).toBe(false);
    expect(body.details).toBe('DB connection timeout');
  });

  it('skips users with weekly_digest_enabled = false', async () => {
    const users = [
      { id: 'user-1', preferences: { weekly_digest_enabled: false } },
      { id: 'user-2', preferences: {} },
    ];
    const supabaseMock = digestDb({ data: users, error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest.mockResolvedValue('written');

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(mockGenerateDigest).toHaveBeenCalledTimes(1);
    expect(mockGenerateDigest).toHaveBeenCalledWith('user-2', expect.any(Date), 'EUR');
    const body = (await response.json()) as { digestsGenerated: number };
    expect(body.digestsGenerated).toBe(1);
  });

  it('records errors and continues processing remaining users', async () => {
    const users = [
      { id: 'user-1', preferences: {} },
      { id: 'user-2', preferences: {} },
    ];
    const supabaseMock = digestDb({ data: users, error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);
    mockGenerateDigest
      .mockRejectedValueOnce(new Error('DB timeout'))
      .mockResolvedValueOnce('written');

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      digestsGenerated: number;
      errors: Array<{ userId: string; error: string }>;
    };
    expect(body.digestsGenerated).toBe(1);
    expect(body.errors).toHaveLength(1);
    expect(body.errors[0]?.userId).toBe('user-1');
  });

  it('returns 200 with zero counts when no users exist', async () => {
    const supabaseMock = digestDb({ data: [], error: null });
    mockCreateServiceRoleClient.mockReturnValue(supabaseMock as never);

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(200);
    const body = (await response.json()) as { usersProcessed: number };
    expect(body.usersProcessed).toBe(0);
    expect(mockGenerateDigest).not.toHaveBeenCalled();
  });

  it('returns 500 on fatal error', async () => {
    mockCreateServiceRoleClient.mockImplementation(() => {
      throw new Error('Connection refused');
    });

    const response = (await GET(makeRequest(CRON_SECRET))) as {
      status: number;
      json: () => Promise<unknown>;
    };
    expect(response.status).toBe(500);
    const body = (await response.json()) as { success: boolean };
    expect(body.success).toBe(false);
  });
});
