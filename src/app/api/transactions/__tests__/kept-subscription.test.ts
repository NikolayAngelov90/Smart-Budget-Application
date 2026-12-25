/**
 * A kept subscription counts again after any newer charge from the same merchant (Niki,
 * 2026-12-25): the transaction POST moves its last charge at once, best-effort.
 *
 * (Mocks below are this folder's streak-hook test's.)
 */
/**
 * @jest-environment node
 *
 * POST /api/transactions — streak recording hook (Story 15.1)
 *
 * Streak recording is non-fatal enrichment (degradation policy): it runs for
 * ALL transaction types (income counts as logging) and its failure must never
 * fail the POST. The response carries `streak` like it carries `nudge`.
 */

// The ECB conversion after a write is its own seam, tested on the real stack
// (currency-save-path.rls.test.ts); this suite is about other behaviour.
jest.mock('@/lib/services/transactionConversion', () => ({
  convertAfterWrite: jest.fn().mockResolvedValue('converted'),
  convertPendingTransactions: jest.fn(),
}));

jest.mock('next/server', () => ({
  // The route schedules insight generation with `after()`. Running the
  // callback here matches production: the work happens, just not before
  // the response. A no-op stub would silently skip the trigger entirely.
  after: (fn: () => unknown) => {
    void fn();
  },
  NextResponse: {
    json: jest.fn((data, init) => ({
      json: async () => data,
      status: init?.status || 200,
      headers: new Headers(),
    })),
  },
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(() => ({})),
}));
jest.mock('@/lib/services/insightService', () => ({
  checkAndTriggerForTransactionCount: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/lib/ai/nudgeEngine', () => ({ evaluateNudge: jest.fn(() => null) }));
jest.mock('@/lib/services/pushService', () => ({
  dispatchCategorizedPush: jest.fn().mockResolvedValue('sent'),
}));
jest.mock('@/lib/services/streakService', () => ({
  recordLogActivity: jest.fn(),
}));
jest.mock('@/lib/services/featureStateService', () => ({
  recordFeatureActivity: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/lib/services/comebackService', () => ({
  getLatestChallenge: jest.fn().mockResolvedValue(null),
  createChallenge: jest.fn(),
  completeChallengeIfEarned: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/services/achievementService', () => ({
  getUnlocked: jest.fn().mockResolvedValue([]),
  unlockAchievements: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/services/subscriptionService', () => ({ moveKeptLastCharge: jest.fn() }));

import { POST } from '@/app/api/transactions/route';
import { createClient } from '@/lib/supabase/server';
import { recordLogActivity } from '@/lib/services/streakService';
import { getUnlocked } from '@/lib/services/achievementService';
import { getLatestChallenge } from '@/lib/services/comebackService';
import { moveKeptLastCharge } from '@/lib/services/subscriptionService';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { logger } from '@/lib/utils/logger';

const mockMove = moveKeptLastCharge as jest.Mock;
const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

function makeClient(category: object) {
  const db = createSupabaseMock({
    user: { id: 'user-1' },
    tables: {
      categories: { data: category, error: null },
      transactions: [
        { data: { id: 'tx-new' }, error: null },
        { data: [], error: null },
      ],
      user_profiles: { data: null, error: null },
    },
  });
  return db.client;
}
const EXPENSE = {
  id: 'cat-e',
  name: 'Streaming',
  color: '#111111',
  type: 'expense',
  household_id: null,
};
const INCOME = {
  id: 'cat-i',
  name: 'Salary',
  color: '#222222',
  type: 'income',
  household_id: null,
};
const req = (body: unknown) => ({ json: async () => body }) as never;
const body = (over: Record<string, unknown>) => ({
  amount: 9.99,
  type: 'expense',
  category_id: 'cat-e',
  date: '2026-12-20',
  notes: 'Netflix',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  (recordLogActivity as jest.Mock).mockResolvedValue({
    state: {
      current_streak: 4,
      longest_streak: 5,
      weekly_streak: 2,
      last_log_date: '2026-12-20',
      last_log_week: '2026-W51',
      freeze_used_on: null,
    },
    event: 'extended',
  });
  (getUnlocked as jest.Mock).mockResolvedValue([]);
  (getLatestChallenge as jest.Mock).mockResolvedValue(null);
  mockMove.mockResolvedValue(1);
});

test('an expense with a merchant moves a kept subscription of it, with that day', async () => {
  const client = makeClient(EXPENSE);
  mockCreateClient.mockResolvedValue(client as never);
  const res = await POST(req(body({})));
  expect(res.status).toBe(201);
  expect(mockMove).toHaveBeenCalledWith(client, 'user-1', 'Netflix', '2026-12-20');
});

test('no notes, or income: nothing to move', async () => {
  mockCreateClient.mockResolvedValue(makeClient(EXPENSE) as never);
  await POST(req(body({ notes: '' })));
  mockCreateClient.mockResolvedValue(makeClient(INCOME) as never);
  await POST(req(body({ type: 'income', category_id: 'cat-i' })));
  expect(mockMove).not.toHaveBeenCalled();
});

test('a failed move never fails the transaction (logged; the nightly run moves it too)', async () => {
  mockCreateClient.mockResolvedValue(makeClient(EXPENSE) as never);
  mockMove.mockRejectedValue(new Error('db down'));
  const res = await POST(req(body({})));
  expect(res.status).toBe(201);
  expect(logger.warn).toHaveBeenCalledWith(
    'Transactions',
    expect.stringContaining('[SUBS_KEPT]'),
    expect.any(Error)
  );
});
