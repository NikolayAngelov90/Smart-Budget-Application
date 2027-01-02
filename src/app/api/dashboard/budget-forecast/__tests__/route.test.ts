/**
 * Budget Forecast API Route Tests
 * Story 12.2: End-of-Month Budget Projections
 *
 * Tests for GET /api/dashboard/budget-forecast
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
}));

jest.mock('@/lib/ai/forecastEngine', () => ({
  computeEndOfMonthForecasts: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/utils/date', () => ({
  // Spread the real module so a NEW export (e.g. resolveClientToday) does not
  // silently become undefined and 500 the route.
  ...jest.requireActual('@/lib/utils/date'),
  toLocalISODate: jest.fn((d: Date) => d.toISOString().substring(0, 10)),
}));

import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { computeEndOfMonthForecasts } from '@/lib/ai/forecastEngine';
import { GET } from '../route';
import { asStoredName } from '@/lib/categories/categoryName';

/**
 * GET now takes the request so it can read `?today=` — the client's local day,
 * because the server runs UTC and would otherwise put the month boundary in the
 * wrong place. Omitting the param falls back to the server clock, which is the
 * behaviour these tests already assume.
 */
const getRequest = (query = '') =>
  ({ url: `http://localhost:3000/api/dashboard/budget-forecast${query}` }) as Parameters<
    typeof GET
  >[0];

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockComputeForecasts = computeEndOfMonthForecasts as jest.MockedFunction<
  typeof computeEndOfMonthForecasts
>;

// Minimal chainable Supabase mock
function makeSupabaseMock(overrides: {
  user?: object | null;
  currentTx?: object[];
  historicalTx?: object[];
  categories?: object[];
  budgets?: object[];
  dbError?: object | null;
}) {
  const {
    user = { id: 'user-1' },
    currentTx = [],
    historicalTx = [],
    categories = [],
    budgets = [],
    dbError = null,
  } = overrides;

  /*
   * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The hand-rolled mock
   * dispatched by a CALL COUNTER (1 current tx, 2 historical tx, 3 categories,
   * 4+ budgets), correct only while the route's Promise.all keeps that order.
   * Per-table results need only the order WITHIN transactions: current month,
   * then history - which the "returns forecasts" test pins, because it asserts
   * the current-month rows reach the engine.
   */
  return createSupabaseMock({
    user: user as { id: string } | null,
    tables: {
      transactions: [
        { data: currentTx, error: dbError },
        { data: historicalTx, error: dbError },
      ],
      categories: { data: categories, error: dbError },
      category_budgets: { data: budgets, error: dbError }, // ADR-025
    },
  }).client;
}

describe('GET /api/dashboard/budget-forecast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockComputeForecasts.mockReturnValue([]);
  });

  it('returns 401 when user is not authenticated', async () => {
    mockCreateClient.mockResolvedValue(makeSupabaseMock({ user: null }) as never);
    const res = await GET(getRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.message).toBe('Unauthorized');
  });

  it('returns hasCurrentMonthData: false when no current-month transactions', async () => {
    mockCreateClient.mockResolvedValue(makeSupabaseMock({ currentTx: [] }) as never);
    const res = await GET(getRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasCurrentMonthData).toBe(false);
    expect(body.forecasts).toHaveLength(0);
    expect(mockComputeForecasts).not.toHaveBeenCalled();
  });

  it('calls computeEndOfMonthForecasts and returns forecasts when data exists', async () => {
    const fakeTx = {
      id: 't1',
      user_id: 'user-1',
      category_id: 'cat-1',
      amount: 100,
      type: 'expense',
      date: '2026-06-05',
      notes: null,
      currency: 'USD',
      exchange_rate: null,
      base_amount: 93,
      created_at: '2026-06-05T00:00:00Z',
      updated_at: '2026-06-05T00:00:00Z',
    };
    const fakeForecast = {
      category_id: 'cat-1',
      category_name: asStoredName('Dining'),
      category_color: '#aaa',
      spent_so_far: 100,
      projected_eom: 300,
      historical_avg: 200,
      is_at_risk: true,
      days_elapsed: 10,
      days_in_month: 30,
      budget_amount: 200,
      budget_source: 'historical_average' as const,
    };

    mockCreateClient.mockResolvedValue(
      makeSupabaseMock({ currentTx: [fakeTx], categories: [{ id: 'cat-1' }] }) as never
    );
    mockComputeForecasts.mockReturnValue([fakeForecast]);

    const res = await GET(getRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasCurrentMonthData).toBe(true);
    expect(body.forecasts).toHaveLength(1);
    expect(body.forecasts[0].category_id).toBe('cat-1');
    expect(mockComputeForecasts).toHaveBeenCalledWith(
      // The stored base amount: the limits it is compared with are in that currency.
      expect.objectContaining({ currentMonthTransactions: [fakeTx] })
    );
  });

  it('tells the engine which categories have an amount this month waiting for conversion', async () => {
    const row = (id: string, category_id: string, base_amount: number | null) => ({
      id,
      user_id: 'user-1',
      category_id,
      amount: 10,
      type: 'expense',
      date: '2026-06-05',
      currency: 'USD',
      base_amount,
    });
    mockCreateClient.mockResolvedValue(
      makeSupabaseMock({
        categories: [{ id: 'cat-1' }, { id: 'cat-2' }, { id: 'cat-3' }],
        currentTx: [row('t1', 'cat-1', 9), row('t2', 'cat-2', null), row('t3', 'cat-3', 4)],
      }) as never
    );
    await GET(getRequest());
    const input = mockComputeForecasts.mock.calls[0]![0];
    expect([...(input.pendingCategoryIds ?? [])]).toEqual(['cat-2']);
    expect([...(input.pendingHistoryCategoryIds ?? [])]).toEqual([]);
    // The waiting row is in no figure: only converted rows reach the engine.
    expect(input.currentMonthTransactions.map((t) => t.id)).toEqual(['t1', 't3']);
  });

  it('counts every amount waiting in the 3 months before, and names those categories', async () => {
    const row = (id: string, category_id: string, base_amount: number | null, date: string) => ({
      id,
      user_id: 'user-1',
      category_id,
      amount: 10,
      type: 'expense',
      date,
      currency: 'USD',
      base_amount,
    });
    mockCreateClient.mockResolvedValue(
      makeSupabaseMock({
        categories: [{ id: 'cat-1' }, { id: 'cat-9' }],
        currentTx: [row('t1', 'cat-1', 9, '2026-06-05')],
        // cat-9 has no spending this month and no budget: its waiting row still counts, because
        // its history decides whether an unpaid bill is expected
        historicalTx: [row('h1', 'cat-9', null, '2026-05-28'), row('h2', 'cat-1', 7, '2026-05-02')],
      }) as never
    );
    const res = await GET(getRequest());
    expect((await res.json()).pendingCount).toBe(1);
    const input = mockComputeForecasts.mock.calls[0]![0];
    expect([...(input.pendingHistoryCategoryIds ?? [])]).toEqual(['cat-9']);
  });

  it('returns 500 on database error', async () => {
    // Auth succeeds, the reads fail. The route throws the current-month error
    // into its catch, which answers 500 - the same catch the old rejecting
    // chains reached. (The old test built a dbError client and then replaced
    // it before use; this keeps the one that was actually exercised.)
    mockCreateClient.mockResolvedValue(
      makeSupabaseMock({ currentTx: [], dbError: { message: 'DB failure' } }) as never
    );

    const res = await GET(getRequest());
    expect(res.status).toBe(500);
  });
});
