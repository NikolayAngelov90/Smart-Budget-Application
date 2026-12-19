/**
 * @jest-environment node
 *
 * GET /api/dashboard/trends: stored base amounts per month (currencies step 6). It had
 * no test of its own.
 */
import { NextRequest } from 'next/server';
import { createSupabaseMock, type QueryResult } from '@/test-utils/supabaseChain';
import { createClient } from '@/lib/supabase/server';
import { GET } from '../route';

jest.mock('@/lib/supabase/server');
jest.useFakeTimers({
  now: new Date('2026-12-19T12:00:00'),
  doNotFake: ['nextTick', 'setImmediate'],
});

const usd = (type: 'income' | 'expense', date: string, base_amount: number | null, extra = {}) => ({
  type,
  date,
  currency: 'EUR',
  base_amount,
  base_currency: base_amount === null ? null : 'USD',
  ...extra,
});
const get = async (
  transactions: QueryResult,
  query = '?months=2',
  profile: QueryResult = { data: { preferences: { currency_format: 'USD' } }, error: null }
) => {
  const db = createSupabaseMock({
    user: { id: 'u1' },
    tables: { transactions, user_profiles: profile },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  const res = await GET(new NextRequest(`http://localhost/api/dashboard/trends${query}`));
  return { res, body: await res.json(), db };
};

test('each month adds the STORED amounts, in cents; what is pending is counted, not added', async () => {
  const { res, body, db } = await get({
    data: [
      usd('income', '2026-11-30', 0.1),
      usd('income', '2026-11-01', 0.2),
      usd('expense', '2026-11-15', 0.1), // 0.3 - 0.1 is 0.19999999999999998 in floats
      usd('expense', '2026-12-01', 107.04, { amount: 100 }), // the entered 100 EUR is not it
      usd('expense', '2026-12-19', null, { currency: 'GBP', amount: 7 }),
    ],
    error: null,
  });
  expect(res.status).toBe(200);
  expect(body).toMatchObject({
    baseCurrency: 'USD',
    pendingCount: 1,
    months: [
      { month: '2026-11', monthLabel: 'Nov', income: 0.3, expenses: 0.1, net: 0.2 },
      { month: '2026-12', monthLabel: 'Dec', income: 0, expenses: 107.04, net: -107.04 },
    ],
  });
  expect(db.allCallsTo('transactions', 'select')).toEqual([
    ['date, type, currency, base_amount, base_currency'],
  ]);
  expect(db.allCallsTo('transactions', 'eq')).toEqual([['user_id', 'u1']]);
});

test('a month with nothing in it is there, at 0', async () => {
  const { body } = await get({ data: [], error: null }, '');
  expect(body.months).toHaveLength(6);
  expect(body.months[0]).toMatchObject({ month: '2026-07', income: 0, expenses: 0, net: 0 });
});

test('a failed read is an error, never an empty chart; nor is the currency guessed', async () => {
  const down = { data: null, error: { message: 'down' } };
  expect((await get(down)).res.status).toBe(500);
  expect((await get({ data: [], error: null }, '', down)).res.status).toBe(500);
});

test.each(['0', '25', 'x'])('months=%s is refused', async (months) => {
  expect((await get({ data: [], error: null }, `?months=${months}`)).res.status).toBe(400);
});

test('signed out: 401', async () => {
  (createClient as jest.Mock).mockResolvedValue(createSupabaseMock({ user: null }).client);
  const res = await GET(new NextRequest('http://localhost/api/dashboard/trends'));
  expect(res.status).toBe(401);
});
