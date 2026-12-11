/**
 * @jest-environment node
 *
 * Re-engagement Push Cron Tests — Story 15.5
 * (pragma must live in the FIRST docblock — Jest ignores later ones)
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
  createServiceRoleClient: jest.fn(),
}));

jest.mock('@/lib/services/pushService', () => ({
  dispatchCategorizedPush: jest.fn(),
  // The route now aborts the whole cohort when push is unconfigured, rather than
  // marking every user as delivered. A mock without this returns undefined, the
  // route aborts, and every test fails — which is the shape-blind stub failing
  // LOUDLY rather than silently skipping the work.
  isPushConfigured: jest.fn(() => true),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createServiceRoleClient } from '@/lib/supabase/server';
import { dispatchCategorizedPush } from '@/lib/services/pushService';
import { localDayKey } from '@/lib/ai/streakEngine';
import { logger } from '@/lib/utils/logger';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { GET } from '../route';

const mockServiceClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;
const mockDispatch = dispatchCategorizedPush as jest.MockedFunction<typeof dispatchCategorizedPush>;

/**
 * Uses the shared chain mock (`@/test-utils/supabaseChain`).
 *
 * This suite is why that helper exists: it broke twice in one epic — first when
 * the route began reading `notification_deliveries`, then again when the cohort
 * scan moved from `.eq()` to `.gte()/.lte()`. Both times a hand-rolled stub
 * returned `undefined` for the new method, the call threw into a catch, and the
 * route degraded to a 500 that looked like a behaviour bug.
 *
 * The shared chain answers any method, so neither change would break it now.
 */
function makeClient(pages: Array<{ data: unknown; error: unknown }>) {
  const db = createSupabaseMock({
    tables: {
      streaks: pages,
      // Nothing delivered yet, so every eligible user is still pending.
      notification_deliveries: { data: [], error: null },
    },
  });
  return {
    ...db.client,
    // Kept so existing assertions on the streaks query keep reading naturally.
    get chain() {
      return db.chainFor('streaks');
    },
    db,
  };
}

const req = (auth?: string) => ({ headers: { get: () => auth ?? null } }) as never;

const OLD_ENV = process.env;

// Computed ONCE before any GET runs — recomputing at assertion time can
// disagree with the route's key when the test straddles midnight (review 15-5)
const sevenAgo = new Date();
sevenAgo.setDate(sevenAgo.getDate() - 7);
const expectedDayKey = localDayKey(sevenAgo);

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...OLD_ENV, CRON_SECRET: 'shhh-secret-42' };
  mockDispatch.mockResolvedValue('sent');
});

afterEach(() => {
  process.env = OLD_ENV;
});

describe('GET /api/cron/reengagement-push', () => {
  it('401s without the cron secret', async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('pushes exactly the day-7 users through the gate (opt-in enforced there)', async () => {
    const client = makeClient([
      {
        data: [
          { user_id: 'u-1', last_log_date: expectedDayKey },
          { user_id: 'u-2', last_log_date: expectedDayKey },
        ],
        error: null,
      },
    ]);
    mockServiceClient.mockReturnValue(client as never);

    const res = await GET(req('Bearer shhh-secret-42'));
    const body = await res.json();

    expect(res.status).toBe(200);
    // DW-4: `pending` (cohort minus already-delivered) and `deferred` (quiet
    // hours, retried next run) are part of the telemetry now — a deferral must
    // not be reported as a suppression.
    expect(body).toEqual({
      success: true,
      usersFound: 2,
      pending: 2,
      sent: 2,
      deferred: 0,
      suppressed: 0,
      failed: 0,
    });
    // Scans a WINDOW of inactivity days, not a single instant: Vercel Hobby
    // allows one cron run per day, so the window is what makes a missed run
    // recoverable. The per-EPISODE marker (period key = last_log_date) is what
    // stops a 4-day window becoming 4 pushes.
    expect(client.chain.callsTo('gte')[0]![0]).toBe('last_log_date');
    expect(client.chain.calledWith('lte', 'last_log_date', expectedDayKey)).toBe(true);
    expect(mockDispatch).toHaveBeenCalledWith(
      'u-1',
      'reengagement',
      expect.objectContaining({
        type: 'comeback',
        message: { event: 'welcome_back' },
        data: { url: '/dashboard' },
      })
    );
    expect(mockDispatch).toHaveBeenCalledTimes(2);
  });

  it('counts gate outcomes truthfully (the gate never throws — outcomes ARE the telemetry)', async () => {
    const client = makeClient([
      {
        data: [
          { user_id: 'u-1', last_log_date: expectedDayKey },
          { user_id: 'u-2', last_log_date: expectedDayKey },
          { user_id: 'u-3', last_log_date: expectedDayKey },
        ],
        error: null,
      },
    ]);
    mockServiceClient.mockReturnValue(client as never);
    mockDispatch
      .mockResolvedValueOnce('sent')
      .mockResolvedValueOnce('suppressed') // opted out or quiet hours
      .mockResolvedValueOnce('failed'); // prefs unreadable / internal error

    const res = await GET(req('Bearer shhh-secret-42'));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toEqual({
      success: true,
      usersFound: 3,
      pending: 3,
      sent: 1,
      deferred: 0,
      suppressed: 1,
      failed: 1,
    });
  });

  it('paginates past a full page instead of truncating the cohort', async () => {
    const fullPage = Array.from({ length: 500 }, (_, i) => ({
      user_id: `u-${i}`,
      last_log_date: expectedDayKey,
    }));
    const client = makeClient([
      { data: fullPage, error: null },
      { data: [{ user_id: 'u-500', last_log_date: expectedDayKey }], error: null },
    ]);
    mockServiceClient.mockReturnValue(client as never);

    const res = await GET(req('Bearer shhh-secret-42'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.usersFound).toBe(501);
    // Pagination calls from() once per page, so the range() calls live on
    // different chains — asserting on the first alone would check one page.
    expect(client.db.allCallsTo('streaks', 'range')).toEqual([
      [0, 499],
      [500, 999],
    ]);
    expect(mockDispatch).toHaveBeenCalledTimes(501);
  });

  it('warns when the cohort hits the hard cap (remainder is permanently skipped)', async () => {
    const fullPage = Array.from({ length: 500 }, (_, i) => ({
      user_id: `u-${i}`,
      last_log_date: expectedDayKey,
    }));
    // Every page full — the route stops at MAX_USERS (5000 = 10 pages)
    const client = makeClient([{ data: fullPage, error: null }]);
    mockServiceClient.mockReturnValue(client as never);

    const res = await GET(req('Bearer shhh-secret-42'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.usersFound).toBe(5000);
    // Again across chains: one from() per page.
    expect(client.db.allCallsTo('streaks', 'range')).toHaveLength(10);
    expect(logger.warn).toHaveBeenCalledWith(
      'ReengagementPushCron',
      expect.stringContaining('cap')
    );
  });

  it('500s when the streaks scan fails (never silently succeeds)', async () => {
    mockServiceClient.mockReturnValue(
      makeClient([{ data: null, error: { message: 'boom' } }]) as never
    );
    const res = await GET(req('Bearer shhh-secret-42'));
    expect(res.status).toBe(500);
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
