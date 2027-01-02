/**
 * @jest-environment node
 */

/**
 * `?period=` on the category donut — HP-1.
 *
 * The donut follows the dashboard period selector, so this route now resolves
 * four windows instead of one. What is worth pinning is not that the numbers add
 * up — the aggregation was already covered — but the WINDOW: which day strings
 * reach the `date` column, which parameter wins when two are supplied, and what
 * an unrecognised period does.
 *
 * Uses the shared chain mock so a filter the route adds later cannot silently
 * turn into a 500 here.
 */

import { NextRequest } from 'next/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';

const mockCreateClient = jest.fn();
jest.mock('@/lib/supabase/server', () => ({
  createClient: () => mockCreateClient(),
}));

import { GET } from '../route';

const USER = 'user-1';
/** A Wednesday, deliberately mid-month and mid-week. */
const TODAY = '2026-07-15';

// `resolveClientToday` clamps `?today=` to +/-1 day of the SERVER's date, so a
// stale or hostile client cannot shift the window arbitrarily. The server clock
// therefore has to be pinned alongside the parameter, or every window silently
// snaps back to the real today and the assertions below stop meaning anything.
beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick'] });
  jest.setSystemTime(new Date(`${TODAY}T09:00:00`));
});

afterEach(() => {
  // Reset here, not at the end of a test body: a failed assertion skips the
  // rest of the body, leaving every later test on the wrong system date and
  // failing them for an unrelated reason.
  jest.setSystemTime(new Date(`${TODAY}T09:00:00`));
});

afterAll(() => {
  jest.useRealTimers();
});

function makeDb(rows: unknown[] = []) {
  const db = createSupabaseMock({
    tables: { transactions: { data: rows, error: null } },
    user: { id: USER },
  });
  mockCreateClient.mockResolvedValue(db.client);
  return db;
}

function call(query: string) {
  return GET(new NextRequest(`http://localhost/api/dashboard/spending-by-category${query}`));
}

/** The `[gte, lte]` day strings the route sent to the DATE column. */
function windowOf(db: ReturnType<typeof makeDb>): [string, string] {
  const gte = db.allCallsTo('transactions', 'gte').find((a) => a[0] === 'date');
  const lte = db.allCallsTo('transactions', 'lte').find((a) => a[0] === 'date');
  return [gte![1] as string, lte![1] as string];
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('period windows', () => {
  it.each([
    // Monday-start week containing Wed 15 Jul 2026 -> 13th..19th.
    ['week', '2026-07-13', '2026-07-19'],
    ['month', '2026-07-01', '2026-07-31'],
    // Rolling 3 months: May, June, July — not the calendar quarter, because the
    // control is labelled "3 Months".
    ['quarter', '2026-05-01', '2026-07-31'],
    ['year', '2026-01-01', '2026-12-31'],
  ])('?period=%s aggregates %s..%s', async (period, start, end) => {
    const db = makeDb();

    await call(`?period=${period}&today=${TODAY}`);

    expect(windowOf(db)).toEqual([start, end]);
  });

  it('defaults to the month when no period is given', async () => {
    const db = makeDb();

    await call(`?today=${TODAY}`);

    expect(windowOf(db)).toEqual(['2026-07-01', '2026-07-31']);
  });

  it('falls back to the month for an unrecognised period', async () => {
    // A chart that renders the default window beats one that renders an error
    // because a stale client sent a period this build no longer knows.
    const db = makeDb();

    const response = await call(`?period=fortnight&today=${TODAY}`);

    expect(response.status).toBe(200);
    expect(windowOf(db)).toEqual(['2026-07-01', '2026-07-31']);
    await expect(response.json()).resolves.toMatchObject({ period: 'month' });
  });

  it.each(['banana', '2026-13', '2026', '2026-3', ''])(
    'falls back to the period window for ?month=%s',
    async (bad) => {
      // Unvalidated, `new Date("banana-01T00:00:00")` was an Invalid Date, so
      // getFullYear() was NaN and `NaN-NaN-NaN` reached the DATE filter —
      // Postgres rejected it and the donut 500'd. `?period=` was given a
      // documented fallback for exactly this reasoning; the parameter that
      // WINS over it had none.
      const db = makeDb();

      const response = await call(`?month=${bad}&period=year&today=${TODAY}`);

      expect(response.status).toBe(200);
      expect(windowOf(db)).toEqual(['2026-01-01', '2026-12-31']);
    }
  );

  it('lets an explicit ?month= win over ?period=', async () => {
    // `?month=` is a drill-down at a named month; it has no "year" reading.
    const db = makeDb();

    await call(`?month=2026-03&period=year&today=${TODAY}`);

    expect(windowOf(db)).toEqual(['2026-03-01', '2026-03-31']);
  });

  it('echoes the window it actually aggregated', async () => {
    // The client labels from THIS, not from its own pending selection —
    // keepPreviousData holds the outgoing figures on screen while the next
    // window loads, so labelling by selection prints "This year" over last
    // month's money (the Story 16-6 lesson).
    makeDb();

    const body = await (await call(`?period=year&today=${TODAY}`)).json();

    expect(body.period).toBe('year');
  });

  it('keeps `month` in the response for the categories screen', async () => {
    makeDb();

    const body = await (await call(`?period=week&today=${TODAY}`)).json();

    expect(body.month).toBe('2026-07');
  });
});

describe('window boundaries stay on the user calendar day', () => {
  it('sends yyyy-MM-dd strings, never ISO timestamps', async () => {
    // `transactions.date` is a DATE column: local midnight through toISOString()
    // lands on the PREVIOUS UTC day for anyone east of UTC.
    const db = makeDb();

    await call(`?period=month&today=${TODAY}`);

    for (const bound of windowOf(db)) {
      expect(bound).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('honours the client day across a month boundary', async () => {
    // The real failure: server still on 31 Jul, user already on 1 Aug. The
    // transaction they just logged must land in the window they are looking at.
    jest.setSystemTime(new Date('2026-07-31T22:30:00'));
    const db = makeDb();

    await call('?period=month&today=2026-08-01');

    expect(windowOf(db)).toEqual(['2026-08-01', '2026-08-31']);
  });

  it('ignores a client day beyond the clamp', async () => {
    // A stale or hostile value must not shift the window arbitrarily.
    const db = makeDb();

    await call('?period=month&today=2026-01-05');

    expect(windowOf(db)).toEqual(['2026-07-01', '2026-07-31']);
  });
});

describe('stored amounts (currencies step 6)', () => {
  const cat = (id: string, user_id = USER) => ({ id, name: id, color: '#0B5E4A', user_id });
  const row = (id: string, base_amount: number | null, extra = {}) => ({
    category_id: id,
    type: 'expense',
    currency: 'EUR',
    base_amount,
    base_currency: base_amount === null ? null : 'EUR',
    categories: cat(id),
    ...extra,
  });
  const month = async (rows: unknown[]) =>
    (await (makeDb(rows), call(`?period=month&today=${TODAY}`))).json();

  it('adds the STORED amounts, in cents, whatever was entered', async () => {
    const body = await month([
      row('food', 0.1),
      // 50 USD, stored as 45 EUR; the old column says another rate and is not read.
      row('travel', 45, { amount: 50, currency: 'USD', exchange_rate: 0.5 }),
      row('food', 0.2),
    ]);
    expect(body).toMatchObject({ baseCurrency: 'EUR', pendingCount: 0, total: 45.3 });
    expect(body.categories).toMatchObject([
      { category_id: 'travel', total: 45, transaction_count: 1, isOwn: true },
      { category_id: 'food', total: 0.3, transaction_count: 2 },
    ]);
    expect(body.categories[0].percentage).toBeCloseTo((45 / 45.3) * 100, 10);
  });

  it('MUST-FIND: what is not converted yet is counted, with no slice of 0', async () => {
    const body = await month([row('food', 10), row('food', null), row('travel', null)]);
    expect(body).toMatchObject({ total: 10, pendingCount: 2 });
    expect(body.categories).toMatchObject([
      { category_id: 'food', total: 10, transaction_count: 1, percentage: 100 },
    ]);
  });

  it('a total stored as 0.00 gives a share of 0, not a division by 0', async () => {
    expect((await month([row('food', 0)])).categories).toMatchObject([{ percentage: 0 }]);
  });

  it('the expenses whose category the person cannot read are one slice without a name', async () => {
    const body = await month([
      row('food', 10),
      row('gone', 5, { categories: null }),
      row('gone-too', 2, { categories: null }),
    ]);
    expect(body).toMatchObject({ total: 17, pendingCount: 0 });
    expect(body.categories).toHaveLength(2);
    expect(body.categories[1]).toMatchObject({
      category_id: 'none',
      category_name: null,
      total: 7,
      transaction_count: 2,
    });
  });

  it.each(['transactions', 'user_profiles'])('a failed read of %s is an error', async (table) => {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: [], error: null },
        [table]: { data: null, error: { message: 'down' } },
      },
      user: { id: USER },
    });
    mockCreateClient.mockResolvedValue(db.client);
    expect((await call('?period=month')).status).toBe(500);
  });
});

describe('the window bounds are published (D2)', () => {
  it('echoes the real start and end, not just the anchor month', async () => {
    // The drill-down navigates with these. It used to use `month`, so a slice
    // worth a year opened a single month's transactions.
    makeDb();

    const body = await (await call(`?period=year&today=${TODAY}`)).json();

    expect(body).toMatchObject({ start: '2026-01-01', end: '2026-12-31', month: '2026-07' });
  });

  it('publishes bounds for a week that straddles a month edge', async () => {
    jest.setSystemTime(new Date('2026-08-01T09:00:00'));
    makeDb();

    const body = await (await call('?period=week&today=2026-08-01')).json();

    // The `month` echo says August while the window starts in July — which is
    // exactly why the drill-down cannot rely on it.
    expect(body).toMatchObject({ start: '2026-07-27', end: '2026-08-02' });
  });
});

describe('scoping', () => {
  it('filters to the signed-in user and to expenses', async () => {
    const db = makeDb();

    await call(`?period=year&today=${TODAY}`);

    const eqCalls = db.allCallsTo('transactions', 'eq');
    expect(eqCalls).toContainEqual(['user_id', USER]);
    expect(eqCalls).toContainEqual(['type', 'expense']);
  });

  it('rejects an unauthenticated request', async () => {
    const db = createSupabaseMock({ user: null });
    mockCreateClient.mockResolvedValue(db.client);

    const response = await call(`?period=month&today=${TODAY}`);

    expect(response.status).toBe(401);
  });
});
