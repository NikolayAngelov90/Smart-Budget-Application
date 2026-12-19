/**
 * Dashboard stats route — period support (Story 16.6).
 *
 * The range arithmetic itself is covered in
 * `src/lib/utils/__tests__/dashboardPeriod.test.ts`. What matters here is the
 * wiring: that `period` reaches the QUERY, that the two queries cover the
 * selected window and the one before it, and — the part most likely to break
 * quietly — that requests without `period` behave exactly as they did before
 * this story, since other callers still make them.
 *
 * Filter arguments are asserted, not just call counts: an arg-blind stub lets
 * the whole period feature silently degrade to "current month" while every
 * test stays green.
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    })),
  },
}));

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/services/exchangeRateService', () => ({ getExchangeRates: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { GET } from '../route';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

interface Captured {
  gte: string[];
  lte: string[];
  gteCols: string[];
  lteCols: string[];
  eq: [string, unknown][];
}

/**
 * Each `.from('transactions')` call returns a fresh chain, so the two queries
 * (current window, previous window) can be told apart by call order.
 */
/** Explicit, because `gte` returns the chain it is defined in. */
/*
 * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The hand-rolled client
 * pushed every filter into a side-channel as it was called and indexed rows by
 * a call counter. The route reads only `transactions` (current period, then the
 * previous one), so the rows are a transactions QUEUE, and `captured` is rebuilt
 * after the request from allCallsTo - which flattens the chains in from() order,
 * the same order the side-channel recorded them in.
 */
const request = (query: string) =>
  ({ url: `http://localhost:3000/api/dashboard/stats${query}` }) as Parameters<typeof GET>[0];

const run = async (query: string, rows: object[][] = [[], []]) => {
  const db = createSupabaseMock({
    user: { id: 'user-1' },
    tables: { transactions: rows.map((data) => ({ data, error: null })) },
  });
  mockCreateClient.mockResolvedValue(db.client);
  const res = await GET(request(query));

  const calls = (method: string) => db.allCallsTo('transactions', method) as [string, unknown][];
  const captured: Captured = {
    gte: calls('gte').map(([, v]) => v as string),
    gteCols: calls('gte').map(([c]) => c),
    lte: calls('lte').map(([, v]) => v as string),
    lteCols: calls('lte').map(([c]) => c),
    eq: calls('eq'),
  };
  return { body: await res.json(), captured, status: res.status };
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date('2026-07-29T12:00:00'));
});

afterEach(() => {
  jest.useRealTimers();
});

describe('GET /api/dashboard/stats — period', () => {
  it('queries the selected week and the week before it', async () => {
    const { body, captured } = await run('?period=week');

    expect(captured.gte).toEqual(['2026-07-27', '2026-07-20']);
    expect(captured.lte).toEqual(['2026-08-02', '2026-07-22']);
    expect(body.period).toBe('week');
    expect(body.periodStart).toBe('2026-07-27');
    expect(body.periodEnd).toBe('2026-08-02');
  });

  it('queries a rolling 3 months for quarter', async () => {
    const { body, captured } = await run('?period=quarter');

    expect(captured.gte).toEqual(['2026-05-01', '2026-02-01']);
    // 90 days elapsed (May 1 -> Jul 29), but Feb-Apr is only 89 days long, so
    // the truncation clamps to the end of the previous window rather than
    // spilling into May and double-counting it.
    expect(captured.lte).toEqual(['2026-07-31', '2026-04-30']);
    expect(body.period).toBe('quarter');
  });

  it('queries the calendar year and the same span of the previous year', async () => {
    const { captured } = await run('?period=year');

    expect(captured.gte).toEqual(['2026-01-01', '2025-01-01']);
    // Not 2025-12-31: comparing 7 months of this year against 12 of last would
    // read as a collapse every year until December.
    expect(captured.lte).toEqual(['2026-12-31', '2025-07-29']);
  });

  it('compares like-for-like: previous covers the same elapsed days', async () => {
    const { captured } = await run('?period=week');
    // Wed 2026-07-29 is day 3 of the week, so the previous week is Mon-Wed too.
    expect(captured.gte).toEqual(['2026-07-27', '2026-07-20']);
    expect(captured.lte).toEqual(['2026-08-02', '2026-07-22']);
  });

  it('scopes both queries to the authenticated user and the date column', async () => {
    const { captured } = await run('?period=week');

    // Without these, a dropped user filter or a wrong column keeps every other
    // assertion green while leaking or mis-reading data.
    expect(captured.eq).toEqual([
      ['user_id', 'user-1'],
      ['user_id', 'user-1'],
    ]);
    expect(captured.gteCols).toEqual(['date', 'date']);
    expect(captured.lteCols).toEqual(['date', 'date']);
  });

  it('uses the client local date so windows match the user day, not UTC', async () => {
    // Server sits on 2026-07-29; a user just past midnight in UTC+3 is on the 30th.
    const { captured } = await run('?period=week&today=2026-07-30');
    expect(captured.gte[0]).toBe('2026-07-27');
    // Elapsed is 4 days (Mon-Thu), so the previous window runs Mon-Thu too.
    expect(captured.lte[1]).toBe('2026-07-23');
  });

  it('ignores a client date more than a day from the server clock', async () => {
    const { captured } = await run('?period=month&today=2020-01-15');
    expect(captured.gte).toEqual(['2026-07-01', '2026-06-01']);
  });

  it('ignores a malformed client date', async () => {
    const { captured } = await run('?period=month&today=not-a-date');
    expect(captured.gte).toEqual(['2026-07-01', '2026-06-01']);
  });

  it('defaults to the current month when no period is given', async () => {
    const { body, captured } = await run('');

    expect(captured.gte).toEqual(['2026-07-01', '2026-06-01']);
    // No `period` means a pre-16.6 caller: whole previous month, as before.
    expect(captured.lte).toEqual(['2026-07-31', '2026-06-30']);
    expect(body.period).toBe('month');
  });

  it('falls back to month for an unrecognised period instead of failing', async () => {
    const { body, captured } = await run('?period=fortnight');

    expect(captured.gte).toEqual(['2026-07-01', '2026-06-01']);
    expect(body.period).toBe('month');
  });

  it('keeps month=YYYY-MM pinned to that month, ignoring period', async () => {
    const { body, captured } = await run('?month=2026-03&period=year');

    expect(captured.gte).toEqual(['2026-03-01', '2026-02-01']);
    expect(captured.lte).toEqual(['2026-03-31', '2026-02-28']);
    expect(body.month).toBe('2026-03');
    expect(body.period).toBe('month');
  });

  it('aggregates the selected window into balance/income/expenses', async () => {
    const { body } = await run('?period=week', [
      [
        {
          type: 'income',
          currency: 'EUR',
          conversion_status: 'converted',
          base_currency: 'EUR',
          base_amount: 2000,
        },
        {
          type: 'expense',
          currency: 'EUR',
          conversion_status: 'converted',
          base_currency: 'EUR',
          base_amount: 500,
        },
      ],
      [
        {
          type: 'income',
          currency: 'EUR',
          conversion_status: 'converted',
          base_currency: 'EUR',
          base_amount: 1000,
        },
      ],
    ]);

    expect(body.income.current).toBe(2000);
    expect(body.expenses.current).toBe(500);
    expect(body.balance).toBe(1500);
    // Previous window feeds the trend chip.
    expect(body.income.previous).toBe(1000);
  });

  it('returns 401 without a session', async () => {
    // user: null -> the factory's unauthenticated client.
    mockCreateClient.mockResolvedValue(createSupabaseMock({ user: null }).client);

    const res = await GET(request('?period=week'));
    expect(res.status).toBe(401);
  });
});
