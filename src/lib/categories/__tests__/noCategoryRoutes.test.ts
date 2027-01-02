/**
 * @jest-environment node
 *
 * The expenses whose category the person cannot read (noCategory.ts) in the routes that add up
 * by category and in the transactions list, without a database. The same against the real
 * policies: expense-without-category.rls.test.ts.
 */
import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { GET as forecast } from '@/app/api/dashboard/budget-forecast/route';
import { GET as monthOverMonth } from '@/app/api/dashboard/month-over-month/route';
import { GET as list } from '@/app/api/transactions/route';
import type { Database } from '@/types/database.types';
import type { QueryData, SupabaseClient } from '@supabase/supabase-js';

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const OWN = { id: 'own', name: 'Coffee', color: '#48BB78', system_key: null, user_id: 'me' };
const spent = (category_id: string, base_amount: number | null, date = '2026-06-05') => ({
  category_id,
  type: 'expense',
  amount: 1,
  currency: 'EUR',
  base_amount,
  base_currency: base_amount === null ? null : 'EUR',
  date,
});

function database(transactions: object[][], count = 0) {
  const db = createSupabaseMock({
    user: { id: 'me' },
    tables: {
      transactions: transactions.map((data) => ({ data, error: null, count })),
      categories: { data: [OWN], error: null },
      category_budgets: { data: [], error: null },
      user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  return db;
}
const ask = (path: string, cookie = 'NEXT_LOCALE=bg') =>
  new NextRequest(`http://localhost${path}`, { headers: { cookie } });

describe('the forecast', () => {
  beforeAll(() => void jest.useFakeTimers({ now: new Date(2026, 5, 20, 12), advanceTimers: true }));
  afterAll(() => void jest.useRealTimers());

  const rowOf = async (now: object[], before: object[] = []) => {
    database([now, before]);
    const body = await (await forecast(ask('/api/x?today=2026-06-20'))).json();
    return {
      row: body.forecasts.find((f: { category_id: string }) => f.category_id === 'none'),
      pending: body.pendingCount,
    };
  };

  test('two hidden categories are one row, counted', async () => {
    const { row } = await rowOf([spent('a', 100), spent('b', 50), spent('own', 5)]);
    expect(row).toMatchObject({ category_name: null, spent_so_far: 150 });
    expect(row).not.toHaveProperty('isOwn');
  });

  test('one amount waits for its rate, this month or before: no forecast for the row', async () => {
    const whole = await rowOf([spent('a', 100)], [spent('a', 90, '2026-05-05')]);
    expect(whole.row.projected_eom).toEqual(expect.any(Number));
    const now = await rowOf([spent('a', 100), spent('b', null)], [spent('a', 90, '2026-05-05')]);
    expect(now).toMatchObject({ pending: 1, row: { no_forecast_reason: 'pending_conversion' } });
    const before = await rowOf([spent('a', 100)], [spent('b', null, '2026-05-05')]);
    expect(before).toMatchObject({ pending: 1, row: { no_forecast_reason: 'pending_conversion' } });
  });
});

describe('month over month', () => {
  const answer = async (now: object[], before: object[]) => {
    database([now, before]);
    return (await monthOverMonth(ask('/api/x?month=2026-06'))).json();
  };

  test('two hidden categories are one row', async () => {
    const { changes } = await answer([spent('a', 100), spent('b', 50)], [spent('a', 50)]);
    expect(changes).toEqual([
      expect.objectContaining({
        categoryId: 'none',
        categoryName: null,
        currentAmount: 150,
        previousAmount: 50,
      }),
    ]);
  });

  test('one amount waits for its rate: counted, not compared', async () => {
    const body = await answer([spent('a', 100), spent('b', null)], [spent('a', 50)]);
    expect(body).toMatchObject({ changes: [], pendingCount: 1 });
  });
});

describe('the transactions list', () => {
  const calls = async (query: string, cookie?: string) => {
    const db = database([[]]);
    expect((await list(ask(`/api/transactions?${query}`, cookie))).status).toBe(200);
    return db;
  };

  test('answers the category id, which the edit form sends back', async () => {
    const [[columns]] = (await calls('')).callsTo('transactions', 'select') as [[string]];
    expect(columns).toMatch(/\bcategory_id,/);
  });

  test.each([
    ['без кат', 'bg', true],
    ['Без категория', 'bg', true],
    ['no cat', 'en', true],
    ['без кат', 'en', false],
    ['пазар', 'bg', false],
  ])('a search for "%s" in %s finds them: %s', async (words, locale, finds) => {
    const db = await calls(`search=${encodeURIComponent(words)}`, `NEXT_LOCALE=${locale}`);
    const [[filter]] = db.callsTo('transactions', 'or') as [[string]];
    expect(filter.includes('category.is.null')).toBe(finds);
  });
});

/**
 * The type says that a joined category can be missing. It comes from database.types.ts, whose
 * description of this key names a second column that the real key does not have: taken back to
 * the real one, every join would promise a category again. This line then no longer compiles.
 */
test('the joined category can be null, for the compiler too', () => {
  const { client } = createSupabaseMock({ tables: {} });
  const joined = (client as unknown as SupabaseClient<Database>)
    .from('transactions')
    .select('id, category:categories(id)');
  const missing: QueryData<typeof joined>[number]['category'] = null;
  expect([joined, missing]).toEqual([expect.anything(), null]);
});
