/**
 * @jest-environment node
 *
 * Budgets API Route Tests — ADR-025
 * (pragma must live in the FIRST docblock — Jest ignores later ones)
 *
 * GET /api/budgets — list with current-month spend + status
 * PUT /api/budgets — upsert a category budget
 * DELETE /api/budgets/:id — remove a budget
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
}));

jest.mock('@/lib/services/budgetService', () => {
  const actual = jest.requireActual('@/lib/services/budgetService');
  return {
    ...actual,
    listBudgets: jest.fn(),
    upsertBudget: jest.fn(),
    deleteBudget: jest.fn(),
  };
});

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  listBudgets,
  upsertBudget,
  deleteBudget,
  BudgetNotFoundError,
  CategoryNotBudgetableError,
} from '@/lib/services/budgetService';
import { GET, PUT } from '../route';
import { DELETE } from '../[id]/route';
import { createSupabaseMock } from '@/test-utils/supabaseChain';

/**
 * GET now takes the request so it can read `?today=` — the client's local day,
 * because the server runs UTC and would otherwise put the month boundary in the
 * wrong place. Omitting the param falls back to the server clock, which is the
 * behaviour these tests already assume.
 */
import { logger } from '@/lib/utils/logger';
const getRequest = (query = '') =>
  ({ url: `http://localhost:3000/api/budgets${query}` }) as Parameters<typeof GET>[0];

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockListBudgets = listBudgets as jest.MockedFunction<typeof listBudgets>;
const mockUpsertBudget = upsertBudget as jest.MockedFunction<typeof upsertBudget>;
const mockDeleteBudget = deleteBudget as jest.MockedFunction<typeof deleteBudget>;

// MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`.
// The hand-rolled `from` returned `transactions` rows for every table it did
// not name; the routes read only categories, transactions and user_profiles
// (the DW-1 preferred-currency lookup), so per-table results are faithful.
function makeSupabase(
  overrides: {
    user?: object | null;
    categories?: object[];
    transactions?: object[];
    /** The 3 months before (what tells a regular bill), or its error. */
    history?: object[] | { message: string };
  } = {}
) {
  const { user = { id: 'user-1' }, categories = [], transactions = [], history = [] } = overrides;
  return createSupabaseMock({
    user: user as { id: string } | null,
    tables: {
      categories: { data: categories, error: null },
      transactions: [
        { data: transactions, error: null },
        Array.isArray(history)
          ? { data: history, error: null }
          : { data: null, error: history as never },
      ],
      user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
    },
  }).client;
}

const makeRequest = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest;
const paramsFor = (id: string) => ({ params: Promise.resolve({ id }) });

const BUDGET_ROW = {
  id: 'b-1',
  user_id: 'user-1',
  household_id: null,
  category_id: 'cat-1',
  period: 'monthly' as const,
  limit_amount: 300,
  created_at: '2026-07-01T00:00:00Z',
  updated_at: '2026-07-01T00:00:00Z',
};

/** An expense as the database stores it: the entered amount (1) is never what is added. */
const stored = (category_id: string, base_amount: number | null) => ({
  category_id,
  type: 'expense',
  currency: 'USD',
  amount: 1,
  exchange_rate: 5,
  base_amount,
  base_currency: base_amount === null ? null : 'EUR',
});

const VALID_UUID = '9f8b6a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

beforeEach(() => jest.clearAllMocks());

describe('GET /api/budgets', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase({ user: null }) as never);
    const res = await GET(getRequest());
    expect(res.status).toBe(401);
  });

  it('returns an empty list without querying spend when no budgets exist', async () => {
    const supabase = makeSupabase();
    mockCreateClient.mockResolvedValue(supabase as never);
    mockListBudgets.mockResolvedValue([]);

    const res = await GET(getRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.budgets).toEqual([]);
    expect(body.month).toMatch(/^\d{4}-\d{2}$/);
    expect(body).toMatchObject({ baseCurrency: 'EUR', pendingCount: 0 });
    expect(supabase.from).not.toHaveBeenCalledWith('transactions');
  });

  it('computes spent, remaining, pct_used and status per budget', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        categories: [{ id: 'cat-1', name: 'Dining', color: '#aaa' }],
        transactions: [stored('cat-1', 150), stored('cat-1', 90)],
      }) as never
    );
    mockListBudgets.mockResolvedValue([BUDGET_ROW]);

    const res = await GET(getRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.budgets).toHaveLength(1);
    expect(body.budgets[0]).toMatchObject({
      category_id: 'cat-1',
      category_name: 'Dining',
      limit_amount: 300,
      spent: 240,
      remaining: 60,
      pct_used: 80,
      status: 'warning',
    });
  });

  describe('a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01)', () => {
    const TODAY = '?today=2027-01-15';
    const rent = { ...BUDGET_ROW, limit_amount: 650 };
    const paid = (...amounts: number[]) =>
      ['2026-10-01', '2026-11-01', '2026-12-01'].flatMap((date) =>
        amounts.map((a) => ({ ...stored('cat-1', a), date }))
      );
    const statusOf = async (spent: number, history: object[] | { message: string }) => {
      jest.useFakeTimers({ now: new Date('2027-01-15T10:00:00Z'), doNotFake: ['nextTick'] });
      try {
        const client = makeSupabase({
          categories: [{ id: 'cat-1', name: 'Rent', color: '#aaa' }],
          transactions: [stored('cat-1', spent)],
          history,
        });
        mockCreateClient.mockResolvedValue(client as never);
        mockListBudgets.mockResolvedValue([rent]);
        const res = await GET(getRequest(TODAY));
        return res.status === 200 ? (await res.json()).budgets[0].status : res.status;
      } finally {
        jest.useRealTimers();
      }
    };

    it.each([
      ['650 of 650, a bill', 650, paid(650), 'ok'],
      ['above it, a bill', 650.01, paid(650), 'over'],
      ['650 of 650, not a bill (3 payments a month)', 650, paid(200, 200, 250), 'warning'],
      ['650 of 650, a new bill (no history)', 650, [], 'warning'],
      [
        'the history cannot be read: the ordinary rule, never a 500',
        650,
        { message: 'x' },
        'warning',
      ],
      [
        'a history cut at the 1000 rows the API answers with is not known either',
        650,
        [...paid(650), ...Array(997).fill({ ...stored('cat-2', 1), date: '2026-12-02' })],
        'warning',
      ],
      [
        '999 rows are the whole history',
        650,
        [...paid(650), ...Array(996).fill({ ...stored('cat-2', 1), date: '2026-12-02' })],
        'ok',
      ],
    ])('%s', async (_what, spent, history, status) => {
      jest.mocked(logger.warn).mockClear();
      expect(await statusOf(spent, history)).toBe(status);
      // A history that is not known is said in the log.
      const known = Array.isArray(history) && history.length < 1000;
      expect(jest.mocked(logger.warn).mock.calls.length).toBe(known ? 0 : 1);
    });

    it("the person's day decides the months, not the server's (a month boundary)", async () => {
      // The server is on 31 December (at noon, so in every time zone the tests run in); the
      // person says 1 January, so December is history.
      jest.useFakeTimers({ now: new Date('2026-12-31T10:00:00Z'), doNotFake: ['nextTick'] });
      try {
        mockCreateClient.mockResolvedValue(
          makeSupabase({
            categories: [{ id: 'cat-1', name: 'Rent', color: '#aaa' }],
            transactions: [stored('cat-1', 650)],
            history: paid(650),
          }) as never
        );
        mockListBudgets.mockResolvedValue([rent]);
        const body = await (await GET(getRequest('?today=2027-01-01'))).json();
        expect([body.month, body.budgets[0].status]).toEqual(['2027-01', 'ok']);
      } finally {
        jest.useRealTimers();
      }
    });

    it('asks for the 3 months before, own expenses, in the budgeted categories, apart from this month', async () => {
      const db = createSupabaseMock({
        user: { id: 'user-1' },
        tables: {
          categories: { data: [{ id: 'cat-1', name: 'Rent', color: '#aaa' }], error: null },
          transactions: { data: [], error: null },
          user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
        },
      });
      mockCreateClient.mockResolvedValue(db.client as never);
      mockListBudgets.mockResolvedValue([rent]);
      const body = await (await GET(getRequest())).json();
      const monthStart = (db.callsTo('transactions', 'gte', 0)[0] as string[])[1]!;
      expect(monthStart.slice(0, 7)).toBe(body.month);
      expect(db.callsTo('transactions', 'lt', 1)).toEqual([['date', monthStart]]);
      const from = (db.callsTo('transactions', 'gte', 1)[0] as string[])[1]!;
      const months =
        (Number(monthStart.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
        Number(monthStart.slice(5, 7)) -
        Number(from.slice(5, 7));
      expect(months).toBe(3);
      expect(db.callsTo('transactions', 'eq', 1)).toEqual([
        ['user_id', 'user-1'],
        ['type', 'expense'],
      ]);
      expect(db.callsTo('transactions', 'in', 1)).toEqual([['category_id', ['cat-1']]]);
    });
  });

  it('MUST-FIND: adds the STORED amounts, in cents, and counts what has none yet', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        categories: [{ id: 'cat-1', name: 'Dining', color: '#aaa' }],
        transactions: [stored('cat-1', 0.1), stored('cat-1', 0.2), stored('cat-1', null)],
      }) as never
    );
    mockListBudgets.mockResolvedValue([BUDGET_ROW]);

    const body = await (await GET(getRequest())).json();
    expect(body).toMatchObject({ baseCurrency: 'EUR', pendingCount: 1 });
    expect(body.budgets[0]).toMatchObject({ spent: 0.3, remaining: 299.7 });
  });

  it('sorts over-budget categories first', async () => {
    mockCreateClient.mockResolvedValue(
      makeSupabase({
        categories: [
          { id: 'cat-1', name: 'Dining', color: '#aaa' },
          { id: 'cat-2', name: 'Transport', color: '#bbb' },
        ],
        transactions: [
          stored('cat-1', 10), // 3% of 300 → ok
          stored('cat-2', 120), // 120% of 100 → over
        ],
      }) as never
    );
    mockListBudgets.mockResolvedValue([
      BUDGET_ROW,
      { ...BUDGET_ROW, id: 'b-2', category_id: 'cat-2', limit_amount: 100 },
    ]);

    const res = await GET(getRequest());
    const body = await res.json();
    expect(body.budgets[0].category_id).toBe('cat-2');
    expect(body.budgets[0].status).toBe('over');
    expect(body.budgets[0].remaining).toBe(-20);
    expect(body.budgets[1].status).toBe('ok');
  });
});

describe('PUT /api/budgets', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase({ user: null }) as never);
    const res = await PUT(makeRequest({ category_id: VALID_UUID, limit_amount: 100 }));
    expect(res.status).toBe(401);
  });

  it.each([
    ['negative amount', { category_id: VALID_UUID, limit_amount: -5 }],
    [
      'zero amount (surfaces must agree on 0 = no baseline)',
      { category_id: VALID_UUID, limit_amount: 0 },
    ],
    [
      'amount above NUMERIC(12,2) capacity',
      { category_id: VALID_UUID, limit_amount: 10_000_000_000 },
    ],
    ['3 decimal places', { category_id: VALID_UUID, limit_amount: 10.123 }],
    ['non-uuid category', { category_id: 'nope', limit_amount: 100 }],
    ['missing body', null],
  ])('returns 400 for %s', async (_label, body) => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    const res = await PUT(makeRequest(body));
    expect(res.status).toBe(400);
    expect(mockUpsertBudget).not.toHaveBeenCalled();
  });

  it('saves a valid budget', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    mockUpsertBudget.mockResolvedValue(BUDGET_ROW);

    const res = await PUT(makeRequest({ category_id: VALID_UUID, limit_amount: 300 }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toEqual(BUDGET_ROW);
    expect(mockUpsertBudget).toHaveBeenCalledWith('user-1', VALID_UUID, 300);
  });

  it('returns 404 when the category is not the caller’s', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    mockUpsertBudget.mockRejectedValue(new BudgetNotFoundError());
    const res = await PUT(makeRequest({ category_id: VALID_UUID, limit_amount: 300 }));
    expect(res.status).toBe(404);
  });

  it('returns 400 for income categories', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    mockUpsertBudget.mockRejectedValue(new CategoryNotBudgetableError('income'));
    const res = await PUT(makeRequest({ category_id: VALID_UUID, limit_amount: 300 }));
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/budgets/:id', () => {
  it('returns 401 when unauthenticated', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase({ user: null }) as never);
    const res = await DELETE(makeRequest(null), paramsFor(VALID_UUID));
    expect(res.status).toBe(401);
  });

  it('returns 400 for a non-uuid id', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    const res = await DELETE(makeRequest(null), paramsFor('nope'));
    expect(res.status).toBe(400);
    expect(mockDeleteBudget).not.toHaveBeenCalled();
  });

  it('deletes an owned budget', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    mockDeleteBudget.mockResolvedValue(undefined);
    const res = await DELETE(makeRequest(null), paramsFor(VALID_UUID));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(mockDeleteBudget).toHaveBeenCalledWith('user-1', VALID_UUID);
  });

  it('returns 404 for an unknown or foreign budget', async () => {
    mockCreateClient.mockResolvedValue(makeSupabase() as never);
    mockDeleteBudget.mockRejectedValue(new BudgetNotFoundError());
    const res = await DELETE(makeRequest(null), paramsFor(VALID_UUID));
    expect(res.status).toBe(404);
  });
});
