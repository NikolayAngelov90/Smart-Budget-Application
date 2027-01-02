/**
 * POST /api/transactions — allowance tagging (Story 13.6)
 *
 * Verifies that tagging a transaction to a personal allowance forces it personal
 * (household_id NULL) and that a shared category cannot be tagged.
 */

/**
 * @jest-environment node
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
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { POST } from '@/app/api/transactions/route';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock, type SupabaseMock } from '@/test-utils/supabaseChain';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

const PERSONAL_CAT = {
  id: 'cat-p',
  name: 'Snacks',
  color: '#111111',
  type: 'expense',
  household_id: null,
};
const SHARED_CAT = {
  id: 'cat-s',
  name: 'Groceries',
  color: '#222222',
  type: 'expense',
  household_id: 'h-1',
};
const ALLOWANCE = { id: 'allw-1', household_id: 'h-1' };
const FORMER = { id: 'allw-0', household_id: 'h-0' };

interface MockOpts {
  category: object | null;
  allowances?: object[];
  membership?: { data: unknown; error: unknown };
}

/*
 * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The hand-rolled
 * "universal" stub answered by table AND terminal. Per table here, faithful to
 * what each query actually received: transactions is a QUEUE - the insert, then
 * [] for every later read (a dry queue repeats); user_profiles is read with
 * maybeSingle(), so it gets what the stub's maybeSingle() returned.
 */
let db: SupabaseMock;

function makeClient({
  category,
  allowances = [ALLOWANCE],
  membership = { data: { household_id: 'h-1' }, error: null },
}: MockOpts) {
  db = createSupabaseMock({
    user: { id: 'user-1' },
    tables: {
      categories: { data: category, error: category ? null : { message: 'x' } },
      personal_allowances: { data: allowances, error: null },
      household_members: membership as never,
      transactions: [
        { data: { id: 'tx-new' }, error: null },
        { data: [], error: null },
      ],
      user_profiles: { data: { preferences: {} }, error: null },
    },
  });
  return db.client;
}

/** The payload POST inserted into transactions (the old stub captured it by hand). */
const insertArg = () =>
  db.allCallsTo('transactions', 'insert')[0]?.[0] as Record<string, unknown> | undefined;

function req(body: unknown) {
  return { json: async () => body } as never;
}

const base = { amount: 10, type: 'expense', date: '2026-06-05' };

beforeEach(() => jest.clearAllMocks());

it('tagging a personal-category expense to the allowance forces household_id NULL', async () => {
  mockCreateClient.mockResolvedValue(makeClient({ category: PERSONAL_CAT }) as never);
  const res = await POST(req({ ...base, category_id: 'cat-p', allowance_id: 'allw-1' }));
  expect(res.status).toBe(201);
  expect(insertArg()?.allowance_id).toBe('allw-1');
  expect(insertArg()?.household_id).toBeNull();
});

it('rejects tagging a SHARED category to the allowance (400)', async () => {
  mockCreateClient.mockResolvedValue(makeClient({ category: SHARED_CAT }) as never);
  const res = await POST(req({ ...base, category_id: 'cat-s', allowance_id: 'allw-1' }));
  expect(res.status).toBe(400);
});

it('rejects an unknown allowance id (400)', async () => {
  mockCreateClient.mockResolvedValue(
    makeClient({ category: PERSONAL_CAT, allowances: [] }) as never
  );
  const res = await POST(req({ ...base, category_id: 'cat-p', allowance_id: 'nope' }));
  expect(res.status).toBe(400);
});

it('rejects the allowance of a former household, and takes the current one (2027-01-01)', async () => {
  const both = { category: PERSONAL_CAT, allowances: [FORMER, ALLOWANCE] };
  mockCreateClient.mockResolvedValue(makeClient(both) as never);
  const old = await POST(req({ ...base, category_id: 'cat-p', allowance_id: 'allw-0' }));
  expect(old.status).toBe(400);
  expect(insertArg()).toBeUndefined();

  mockCreateClient.mockResolvedValue(makeClient(both) as never);
  const now = await POST(req({ ...base, category_id: 'cat-p', allowance_id: 'allw-1' }));
  expect(now.status).toBe(201);
  expect(insertArg()?.allowance_id).toBe('allw-1');
});

it('a failed membership lookup is a 500, not "invalid allowance", and nothing is saved', async () => {
  mockCreateClient.mockResolvedValue(
    makeClient({
      category: PERSONAL_CAT,
      membership: { data: null, error: { message: 'down' } },
    }) as never
  );
  const res = await POST(req({ ...base, category_id: 'cat-p', allowance_id: 'allw-1' }));
  expect(res.status).toBe(500);
  expect(insertArg()).toBeUndefined();
});

it('rejects tagging an INCOME transaction to the allowance (400)', async () => {
  mockCreateClient.mockResolvedValue(
    makeClient({ category: { ...PERSONAL_CAT, type: 'income' } }) as never
  );
  const res = await POST(
    req({ ...base, type: 'income', category_id: 'cat-p', allowance_id: 'allw-1' })
  );
  expect(res.status).toBe(400);
});

it('a normal personal expense without a tag has null allowance_id', async () => {
  mockCreateClient.mockResolvedValue(makeClient({ category: PERSONAL_CAT }) as never);
  const res = await POST(req({ ...base, category_id: 'cat-p' }));
  expect(res.status).toBe(201);
  expect(insertArg()?.allowance_id).toBeNull();
});
