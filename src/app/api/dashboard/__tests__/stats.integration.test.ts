/**
 * Dashboard Stats API Integration Tests
 * Story 10.9: AC-10.9.4 — Dashboard data aggregation integration tests
 *
 * Tests GET /api/dashboard/stats covering:
 * - Correct income/expense aggregation and balance calculation
 * - Month parameter changes date range
 * - Trend calculation (current vs previous month)
 * - Currencies step 4: the STORED base amount is summed, nothing is converted here;
 *   a pending row (or one stored in an earlier base currency) is left out and counted
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((data, init) => ({
      json: async () => data,
      status: init?.status || 200,
      headers: new Headers(),
    })),
  },
}));

import { GET } from '@/app/api/dashboard/stats/route';
import { createClient } from '@/lib/supabase/server';
import {
  createSupabaseMock,
  type QueryResult,
  type SupabaseMock,
} from '@/test-utils/supabaseChain';

jest.mock('@/lib/supabase/server');
const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

// Mock exchange rate service to avoid live API calls
jest.mock('@/lib/services/exchangeRateService', () => ({
  getExchangeRates: jest.fn().mockResolvedValue({
    base: 'EUR',
    rates: { USD: 1.08, GBP: 0.86, EUR: 1 },
    date: '2026-01-01',
    cached: true,
    lastFetched: '2026-01-01T00:00:00Z',
  }),
}));

import { getExchangeRates } from '@/lib/services/exchangeRateService';
const mockGetExchangeRates = getExchangeRates as jest.MockedFunction<typeof getExchangeRates>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockRequest(url: string): any {
  return {
    url,
    method: 'GET',
    headers: new Headers(),
    nextUrl: new URL(url),
  };
}

describe('Dashboard Stats Integration Tests (AC-10.9.4)', () => {
  /*
   * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. One hand-rolled
   * client-and-chain answered every await from a modulo counter, and tests
   * re-pointed its `then` to change the rows. The route makes two
   * `transactions` reads (current month, previous month), so the rows are a
   * transactions QUEUE set per test by `txReturn`.
   */
  let db: SupabaseMock;
  function txReturn(
    results: QueryResult | QueryResult[],
    profile: QueryResult = { data: { preferences: { currency_format: 'EUR' } }, error: null }
  ) {
    db = createSupabaseMock({
      user: { id: userId },
      tables: { transactions: results, user_profiles: profile },
    });
    mockCreateClient.mockResolvedValue(db.client);
  }

  const userId = 'user-123';

  /** A row as the database stores it in EUR: converted at exactly 1. */
  const eur = (amount: number, type: 'income' | 'expense') => ({
    type,
    currency: 'EUR',
    base_currency: 'EUR',
    base_amount: amount,
  });

  // Current month: January 2026 income/expense data (all EUR)
  const currentMonthTransactions = [eur(3000, 'income'), eur(1200, 'expense'), eur(500, 'expense')];

  // Previous month: December 2025
  const previousMonthTransactions = [eur(2800, 'income'), eur(1100, 'expense')];

  beforeEach(() => {
    jest.clearAllMocks();

    txReturn([
      { data: currentMonthTransactions, error: null },
      { data: previousMonthTransactions, error: null },
    ]);

    // Reset exchange rate mock to default
    mockGetExchangeRates.mockResolvedValue({
      base: 'EUR',
      rates: { USD: 1.08, GBP: 0.86, EUR: 1 },
      date: '2026-01-01',
      cached: true,
      lastFetched: '2026-01-01T00:00:00Z',
    });
  });

  test('returns correct income, expenses, and balance for current month', async () => {
    const request = createMockRequest('http://localhost:3000/api/dashboard/stats?month=2026-01');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    // Income: 3000, Expenses: 1200 + 500 = 1700, Balance: 1300
    expect(data.income.current).toBe(3000);
    expect(data.expenses.current).toBe(1700);
    expect(data.balance).toBe(1300);
  });

  test('returns trend comparing current vs previous month', async () => {
    const request = createMockRequest('http://localhost:3000/api/dashboard/stats?month=2026-01');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    // Previous income: 2800, current: 3000 — positive trend
    expect(data.income.previous).toBe(2800);
    expect(data.income.trend).toBeGreaterThan(0);
    // Previous expenses: 1100, current: 1700 — positive trend (increased spending)
    expect(data.expenses.previous).toBe(1100);
    expect(data.expenses.trend).toBeGreaterThan(0);
  });

  test('returns correct month format in response', async () => {
    const request = createMockRequest('http://localhost:3000/api/dashboard/stats?month=2026-01');
    const response = await GET(request);
    const data = await response.json();

    expect(data.month).toBe('2026-01');
  });

  test('uses current month when no month param provided', async () => {
    const request = createMockRequest('http://localhost:3000/api/dashboard/stats');
    const response = await GET(request);

    expect(response.status).toBe(200);
    // Month queries should have been made
    expect(db.allCallsTo('transactions', 'gte').length).toBeGreaterThan(0);
    expect(db.allCallsTo('transactions', 'lte').length).toBeGreaterThan(0);
  });

  test('returns 401 when unauthenticated', async () => {
    db.client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: new Error('Unauthorized'),
    });

    const request = createMockRequest('http://localhost:3000/api/dashboard/stats');
    const response = await GET(request);

    expect(response.status).toBe(401);
  });

  test('sums the STORED base amount, not amount x a rate', async () => {
    // 100 USD; the browser's old exchange_rate says 0.5, the database stored 93 EUR.
    txReturn([
      {
        data: [
          {
            type: 'expense',
            currency: 'USD',
            exchange_rate: 0.5,
            base_currency: 'EUR',
            base_amount: 93,
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ]);

    const response = await GET(
      createMockRequest('http://localhost:3000/api/dashboard/stats?currency=EUR')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.expenses.current).toBe(93);
    expect(data.baseCurrency).toBe('EUR');
    expect(data.pendingCount).toBe(0);
    expect(mockGetExchangeRates).not.toHaveBeenCalled(); // nothing is converted here
    // Both reads select the stored columns.
    expect(db.allCallsTo('transactions', 'select').map((args) => args[0])).toEqual([
      'type, currency, base_amount, base_currency',
      'type, currency, base_amount, base_currency',
    ]);
  });

  test('MUST-FIND: a pending row is left out of the figures and counted', async () => {
    txReturn([
      {
        data: [
          eur(10, 'expense'),
          {
            type: 'expense',
            currency: 'USD',
            exchange_rate: 0.93, // a browser rate is not a stored amount
            base_currency: null,
            base_amount: null,
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ]);

    const response = await GET(
      createMockRequest('http://localhost:3000/api/dashboard/stats?currency=EUR')
    );
    const data = await response.json();

    expect(data.expenses.current).toBe(10);
    expect(data.pendingCount).toBe(1);
  });

  test('a row stored in an earlier base currency is not an amount in this one', async () => {
    // Stored in EUR while the person's base is USD. Counting 100 EUR as 100 USD
    // would be a wrong total. The page still asks in EUR: the profile decides.
    txReturn(
      [
        { data: [eur(100, 'expense')], error: null },
        { data: [], error: null },
      ],
      { data: { preferences: { currency_format: 'USD' } }, error: null }
    );

    const response = await GET(
      createMockRequest('http://localhost:3000/api/dashboard/stats?currency=EUR')
    );
    const data = await response.json();

    expect(data.expenses.current).toBe(0);
    expect(data.pendingCount).toBe(1);
    expect(data.baseCurrency).toBe('USD');
  });

  test('a base currency that cannot be read is an error, never a guess of EUR', async () => {
    txReturn({ data: [], error: null }, { data: null, error: { message: 'down' } });
    const response = await GET(createMockRequest('http://localhost:3000/api/dashboard/stats'));
    expect(response.status).toBe(500);
  });

  test('does not fetch live rates when all transactions match preferred currency', async () => {
    // EUR transactions with base currency EUR
    const request = createMockRequest('http://localhost:3000/api/dashboard/stats?currency=EUR');
    await GET(request);

    expect(mockGetExchangeRates).not.toHaveBeenCalled();
  });

  test('returns 500 when database query fails', async () => {
    txReturn({ data: null, error: new Error('DB error') });

    const request = createMockRequest('http://localhost:3000/api/dashboard/stats');
    const response = await GET(request);

    expect(response.status).toBe(500);
  });

  test('balance is zero when no transactions exist', async () => {
    txReturn({ data: [], error: null });

    const request = createMockRequest('http://localhost:3000/api/dashboard/stats');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.balance).toBe(0);
    expect(data.income.current).toBe(0);
    expect(data.expenses.current).toBe(0);
  });
});
