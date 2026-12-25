/**
 * @jest-environment node
 *
 * What-If Context API Route Tests — Story 14.4
 * (pragma must live in the FIRST docblock — Jest ignores later ones)
 *
 * GET /api/what-if — category averages, subscription normalization,
 * nearest-goal pick, and honest degradation paths.
 */

// The day of the person's latest expense (Niki, 2026-12-25: what tells a kept subscription that
// stopped from a person who recorded nothing). Yesterday by default.
const mockLatestExpenseOn = jest.fn();
jest.mock('@/lib/subscriptions/latestExpense', () => ({
  getLatestExpenseOn: (...args: unknown[]) => mockLatestExpenseOn(...args),
}));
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
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/utils/date', () => ({
  // Spread the real module so a NEW export (e.g. resolveClientToday) does not
  // silently become undefined and 500 the route.
  ...jest.requireActual('@/lib/utils/date'),
  toLocalISODate: jest.fn((d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }),
}));

import { createClient } from '@/lib/supabase/server';
import { GET } from '../route';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { calendarDaysAgo } from '@/test-utils/calendarDays';

/**
 * GET now takes the request so it can read `?today=` — the client's local day,
 * because the server runs UTC and would otherwise put the month boundary in the
 * wrong place. Omitting the param falls back to the server clock, which is the
 * behaviour these tests already assume.
 */
const getRequest = (query = '') =>
  ({ url: `http://localhost:3000/api/what-if${query}` }) as Parameters<typeof GET>[0];

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

// MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The factory already records
// every chain per table (`chains`), in the same shape this file's hand-rolled
// stub kept, so the filter assertions read it unchanged.
type Plan = Record<string, { data: unknown; error: unknown }>;

function makeSupabase(plan: Plan = {}, user: object | null = { id: 'user-1' }) {
  const db = createSupabaseMock({ user: user as { id: string } | null, tables: plan });
  return Object.assign(db.client, { chains: db.chains });
}

/** An expense as the database stores it: the entered amount (1) is never what is added. */
const stored = (category_id: string, base_amount: number | null, date: string) => ({
  category_id,
  type: 'expense',
  currency: 'USD',
  amount: 1,
  exchange_rate: 5,
  base_amount,
  base_currency: base_amount === null ? null : 'EUR',
  date,
});

// Use month keys relative to "prior 3 months" — any past YYYY-MM works because
// averages bucket by the month-key string of whatever rows are returned.
const HISTORY = [
  stored('cat-1', 300, '2026-05-10'),
  stored('cat-1', 500, '2026-06-15'),
  stored('cat-2', 90, '2026-06-20'),
];

const CATEGORIES = [
  { id: 'cat-1', name: 'Dining', system_key: 'dining', user_id: 'user-1', color: '#aaa' },
  { id: 'cat-2', name: 'Transport', system_key: 'transport', user_id: 'partner', color: '#bbb' },
  { id: 'cat-3', name: 'Never Used', color: '#ccc' },
];

beforeEach(() => jest.clearAllMocks());

/** A last charge `n` calendar days ago, as stored (an ISO timestamp). */
const daysAgo = (n: number) => calendarDaysAgo(n);

beforeEach(() => {
  mockLatestExpenseOn.mockResolvedValue(
    new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  );
});

describe('GET /api/what-if', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase({}, null) as never);
    const res = await GET(getRequest());
    expect(res.status).toBe(401);
  });

  it('computes per-category month-bucket averages, excludes zero-average categories, sorts desc', async () => {
    const supabase = makeSupabase({
      transactions: { data: HISTORY, error: null },
      categories: { data: CATEGORIES, error: null },
    });
    mockCreateClient.mockResolvedValue(supabase as never);

    const res = await GET(getRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.hasData).toBe(true);
    expect(body.categories).toEqual([
      // cat-1: (300 + 500) / FIXED 3-month window = 266.67 (retro ÷3 decision)
      {
        category_id: 'cat-1',
        name: 'Dining',
        system_key: 'dining',
        isOwn: true,
        color: '#aaa',
        avg_monthly: 266.67,
      },
      // cat-2: 90 / 3 = 30
      {
        category_id: 'cat-2',
        name: 'Transport',
        system_key: 'transport',
        isOwn: false, // the partner shares it
        color: '#bbb',
        avg_monthly: 30,
      },
      // cat-3 excluded (no spend)
    ]);

    // The history query MUST be user-scoped and bounded before the current month
    const txChain = supabase.chains['transactions']![0]! as Record<string, jest.Mock>;
    expect(txChain.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(txChain.eq).toHaveBeenCalledWith('type', 'expense');
    expect(txChain.gte).toHaveBeenCalledWith('date', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(txChain.lt).toHaveBeenCalledWith('date', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it('offers subscriptions-only simulation when there is no recent categorized spend (AC #2)', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: [], error: null },
        categories: { data: CATEGORIES, error: null },
        detected_subscriptions: {
          data: [
            {
              id: 's-1',
              merchant_pattern: 'Netflix',
              estimated_amount: 15,
              currency: 'EUR',
              frequency: 'monthly',
              status: 'active',
              last_seen_at: daysAgo(5),
            },
          ],
          error: null,
        },
      }) as never
    );

    const res = await GET(getRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.hasData).toBe(true); // subscriptions alone are simulatable
    expect(body.categories).toEqual([]);
    expect(body.subscriptions).toHaveLength(1);
  });

  it('MUST-FIND: stored amounts only; subscriptions at the stored rate; the rest counted', async () => {
    const sub = {
      merchant_pattern: 'x',
      frequency: 'monthly',
      status: 'active',
      last_seen_at: daysAgo(5),
    };
    const db = createSupabaseMock({
      user: { id: 'user-1' },
      tables: {
        transactions: [
          {
            data: [
              stored('cat-1', 200, '2026-06-01'),
              stored('cat-1', null, '2026-05-01'), // waiting: no month of 0 either
            ],
            error: null,
          },
          { data: { base_rate: 0.92421 }, error: null }, // USD -> EUR
          { data: null, error: null }, // GBP: none
        ],
        categories: { data: [CATEGORIES[0]], error: null },
        detected_subscriptions: {
          data: [
            { ...sub, id: 'usd', estimated_amount: 10, currency: 'USD' },
            { ...sub, id: 'gbp', estimated_amount: 10, currency: 'GBP' },
          ],
          error: null,
        },
        user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
      },
    });
    mockCreateClient.mockResolvedValue(db.client as never);

    const body = await (await GET(getRequest())).json();
    expect(body).toMatchObject({ baseCurrency: 'EUR', pendingCount: 2 });
    expect(body.categories[0].avg_monthly).toBe(66.67); // 200 / 3
    expect(body.subscriptions).toEqual([{ id: 'usd', name: 'x', monthly_amount: 9.24 }]);
    // Savings only count towards a goal in the same currency.
    expect(db.allCallsTo('goals', 'eq')).toContainEqual(['currency', 'EUR']);
    // Only this person's subscriptions, active or kept (the shared rule then drops overdue ones):
    // a removed ('dismissed') or possibly unused one is never offered.
    expect(db.allCallsTo('detected_subscriptions', 'eq')).toEqual([['user_id', 'user-1']]);
    expect(db.allCallsTo('detected_subscriptions', 'in')).toEqual([['status', ['active', 'kept']]]);
  });

  it('kept subscriptions are offered too, overdue kept ones are not (the one shared rule)', async () => {
    const row = (id: string, status: string, last_seen_at: string) => ({
      id,
      merchant_pattern: id,
      estimated_amount: 10,
      currency: 'EUR',
      frequency: 'monthly',
      status,
      last_seen_at,
    });
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: HISTORY, error: null },
        categories: { data: CATEGORIES, error: null },
        detected_subscriptions: {
          data: [
            row('active-recent', 'active', daysAgo(10)),
            row('kept-recent', 'kept', daysAgo(10)),
            // Monthly, no charge for 60 days (> 45): out of every total until a new charge.
            row('kept-overdue', 'kept', daysAgo(60)),
            row('active-overdue', 'active', daysAgo(60)),
          ],
          error: null,
        },
      }) as never
    );

    const body = await (await GET(getRequest())).json();
    // An overdue ACTIVE one still counts: the nightly check makes it 'unused' (Niki named kept).
    expect(body.subscriptions.map((s: { id: string }) => s.id)).toEqual([
      'active-recent',
      'kept-recent',
      'active-overdue',
    ]);

    // Nothing recorded since its due day: it has not shown it stopped, so it is offered.
    mockLatestExpenseOn.mockResolvedValue(null);
    const again = await (await GET(getRequest())).json();
    expect(again.subscriptions.map((s: { id: string }) => s.id)).toContain('kept-overdue');
  });

  it.each([
    ['weekly', 12, 52],
    ['monthly', 15, 15],
    ['quarterly', 30, 10],
    ['annual', 120, 10],
  ])('normalizes %s subscriptions to a monthly amount', async (frequency, amount, expected) => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: HISTORY, error: null },
        categories: { data: CATEGORIES, error: null },
        detected_subscriptions: {
          data: [
            {
              id: 's-1',
              merchant_pattern: 'Netflix',
              estimated_amount: amount,
              currency: 'EUR',
              frequency,
              status: 'active',
              last_seen_at: daysAgo(1),
            },
          ],
          error: null,
        },
      }) as never
    );

    const res = await GET(getRequest());
    const body = await res.json();
    expect(body.subscriptions).toEqual([{ id: 's-1', name: 'Netflix', monthly_amount: expected }]);
  });

  it('picks the first unmet future-deadline goal', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: HISTORY, error: null },
        categories: { data: CATEGORIES, error: null },
        goals: {
          data: [
            { name: 'Met', target_amount: 100, current_amount: 100, deadline: '2199-01-01' },
            { name: 'Vacation', target_amount: 2000, current_amount: 500, deadline: '2199-06-01' },
          ],
          error: null,
        },
      }) as never
    );

    const res = await GET(getRequest());
    const body = await res.json();
    expect(body.goal).toEqual({
      name: 'Vacation',
      target_amount: 2000,
      current_amount: 500,
      deadline: '2199-06-01',
    });
  });

  it('degrades subscriptions and goal independently (AC #6)', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: HISTORY, error: null },
        categories: { data: CATEGORIES, error: null },
        detected_subscriptions: { data: null, error: { message: 'boom' } },
        goals: { data: null, error: { message: 'boom' } },
      }) as never
    );

    const res = await GET(getRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.hasData).toBe(true);
    expect(body.subscriptions).toEqual([]);
    expect(body.goal).toBeNull();
  });

  it('returns 500 (error alert, never a fake "no history" empty state) when the history query errors', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: null, error: { message: 'relation missing' } },
        categories: { data: CATEGORIES, error: null },
      }) as never
    );

    const res = await GET(getRequest());
    expect(res.status).toBe(500);
  });

  it('returns hasData:false when no category has a positive average', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        transactions: { data: [], error: null },
        categories: { data: CATEGORIES, error: null },
      }) as never
    );

    const res = await GET(getRequest());
    const body = await res.json();
    expect(body.hasData).toBe(false);
    expect(body.categories).toEqual([]);
  });
});
