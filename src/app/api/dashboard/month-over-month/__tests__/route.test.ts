/**
 * @jest-environment node
 *
 * GET /api/dashboard/month-over-month: stored base amounts per category (currencies
 * step 6). It had no test of its own.
 */
import { NextRequest } from 'next/server';
import { createSupabaseMock, type QueryResult } from '@/test-utils/supabaseChain';
import { createClient } from '@/lib/supabase/server';
import { GET } from '../route';

jest.mock('@/lib/supabase/server');

const row = (category_id: string, base_amount: number | null, extra = {}) => ({
  category_id,
  type: 'expense',
  currency: 'EUR',
  base_amount,
  base_currency: base_amount === null ? null : 'USD',
  ...extra,
});
const ok = (data: unknown): QueryResult => ({ data, error: null });
const DOWN: QueryResult = { data: null, error: { message: 'down' } };
const category = (id: string, user_id = 'u1') => ({
  id,
  name: id,
  color: '#000',
  system_key: null,
  user_id,
});

async function get({
  current = [] as unknown,
  previous = [] as unknown,
  tables = {} as Record<string, QueryResult | QueryResult[]>,
  query = '?month=2026-12',
} = {}) {
  const ids = ['food', 'travel', 'gifts', 'waiting', 'steady', 'zero'];
  const db = createSupabaseMock({
    user: { id: 'u1' },
    tables: {
      transactions: [ok(current), ok(previous)],
      categories: ok(ids.map((id) => category(id, id === 'travel' ? 'other' : 'u1'))),
      user_profiles: ok({ preferences: { currency_format: 'USD' } }),
      ...tables,
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  const res = await GET(new NextRequest(`http://localhost/api/dashboard/month-over-month${query}`));
  return { res, body: await res.json(), db };
}

test('compares the STORED amounts per category, biggest change first', async () => {
  const { res, body, db } = await get({
    current: [
      row('food', 0.1),
      row('food', 0.2, { amount: 99 }), // the entered amount is not it
      row('gifts', 5),
      row('steady', 110),
    ],
    previous: [row('food', 0.1), row('travel', 10), row('steady', 100)],
  });
  expect(res.status).toBe(200);
  expect(body).toMatchObject({ baseCurrency: 'USD', pendingCount: 0, currentMonth: '2026-12' });
  expect(
    body.changes.map((c: Record<string, unknown>) => [
      c.categoryId,
      c.currentAmount,
      c.previousAmount,
      Math.round(c.percentChange as number),
      c.absoluteChange,
      c.direction,
      c.isOwn,
    ])
  ).toEqual([
    ['food', 0.3, 0.1, 200, 0.2, 'increase', true],
    ['travel', 0, 10, -100, -10, 'decrease', false],
    ['gifts', 5, 0, 100, 5, 'increase', true], // nothing last month: shown as +100%
    // steady: +10% is not a significant change
  ]);
  expect(db.allCallsTo('transactions', 'select')).toEqual(
    Array(2).fill(['category_id, type, currency, base_amount, base_currency'])
  );
});

test.each([
  ['this month', [row('waiting', null)], [row('waiting', 50)]],
  ['last month', [row('waiting', 50)], [row('waiting', null), row('waiting', 1)]],
])(
  'MUST-FIND: an amount not converted yet (%s) is counted, and its category not compared',
  async (_name, current, previous) => {
    const { body } = await get({ current, previous });
    expect(body.changes).toEqual([]);
    expect(body.pendingCount).toBe(1);
  }
);

test('amounts stored as 0.00 in both months are no change', async () => {
  const { body } = await get({ current: [row('zero', 0)], previous: [row('zero', 0)] });
  expect(body.changes).toEqual([]);
});

test.each([
  ['this month', { transactions: [DOWN, ok([])] }],
  ['last month', { transactions: [ok([]), DOWN] }],
  ['the categories', { categories: DOWN }],
  ['the currency', { user_profiles: DOWN }],
])('a failed read of %s is an error, never "no changes"', async (_name, tables) => {
  expect((await get({ tables })).res.status).toBe(500);
});

test('a malformed month is refused; signed out is 401', async () => {
  expect((await get({ query: '?month=december' })).res.status).toBe(400);
  (createClient as jest.Mock).mockResolvedValue(createSupabaseMock({ user: null }).client);
  const res = await GET(new NextRequest('http://localhost/api/dashboard/month-over-month'));
  expect(res.status).toBe(401);
});
