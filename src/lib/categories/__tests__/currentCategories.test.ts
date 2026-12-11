/**
 * @jest-environment node
 *
 * The lookups behind the shown names are enrichment: when one fails, the stored names
 * are shown, and the answer still comes. What they return when they work is checked
 * against the database in category-names-shown.rls.test.ts.
 */
jest.mock('@/lib/utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));

import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { GET as householdTotals } from '@/app/api/households/category-totals/route';
import { GET as insights } from '@/app/api/insights/route';
import { GET as transactions } from '@/app/api/transactions/route';
import { withCategoryKeys } from '@/lib/accountNotices/noticeCategories';
import type { AccountNotice } from '@/lib/accountNotices/noticeMessage';
import { currentCategories } from '@/lib/categories/currentCategories';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/utils/logger';
import { createSupabaseMock } from '@/test-utils/supabaseChain';

const row = { id: 'c1', name: 'Пенсия', system_key: 'savings', user_id: 'me' };
const failed = { data: null, error: { message: 'down' } };
const found = { data: [row], error: null };
beforeEach(() => jest.clearAllMocks());

describe('currentCategories', () => {
  test('asks once for each id, and answers by id', async () => {
    const db = createSupabaseMock({ tables: { categories: found } });
    const map = await currentCategories(db.client, ['c1', null, 'c1', undefined, 'c2']);
    expect(map).toEqual(new Map([['c1', row]]));
    expect(db.callsTo('categories', 'in')).toEqual([['id', ['c1', 'c2']]]);
  });
  test('no ids: no query', async () => {
    const db = createSupabaseMock({});
    expect((await currentCategories(db.client, [null])).size).toBe(0);
    expect(db.from).not.toHaveBeenCalled();
  });
  test('a failure is a warning and an empty answer', async () => {
    const db = createSupabaseMock({ tables: { categories: failed } });
    expect((await currentCategories(db.client, ['c1'])).size).toBe(0);
    expect(logger.warn).toHaveBeenCalled();
  });
});

describe('withCategoryKeys', () => {
  const notice = (kind: AccountNotice['kind'], who: string) =>
    ({ id: `${kind}-${who}`, kind, params: {}, who }) as unknown as AccountNotice & { who: string };
  const run = (categories: object, ...notices: Array<ReturnType<typeof notice>>) => {
    const db = createSupabaseMock({ tables: { categories: categories as never } });
    return withCategoryKeys(db.client as unknown as SupabaseClient, notices, (n) => n.who).then(
      (result) => ({ result, db })
    );
  };
  test('each person gets the markers of their own categories', async () => {
    const { result } = await run(
      { data: [row, { ...row, name: 'Dining', system_key: 'dining', user_id: 'b' }], error: null },
      notice('category_renamed', 'me'),
      notice('categories_copied', 'b')
    );
    expect(result.map((n) => n.category_keys)).toEqual([
      { Пенсия: 'savings' },
      { Dining: 'dining' },
    ]);
  });
  test('a notice that names no category needs no query', async () => {
    const { db } = await run(found, notice('household_transferred', 'me'));
    expect(db.from).not.toHaveBeenCalled();
  });
  test('a failure leaves the notices as they were', async () => {
    const one = notice('category_renamed', 'me');
    expect((await run(failed, one)).result).toEqual([one]);
  });
});

describe('the routes', () => {
  const use = (tables: Record<string, object>, rpc?: object) => {
    const db = createSupabaseMock({ user: { id: 'me' }, tables: tables as never });
    if (rpc) (db.client.rpc as jest.Mock).mockResolvedValue(rpc);
    (createClient as jest.Mock).mockResolvedValue(db.client);
    return db;
  };
  const ask = (path: string) => new NextRequest(`http://localhost${path}`);

  const total = { category_id: 'c1', category_name: 'Savings', total: 5 };
  test.each([
    ['with the marker and the owner', found, { ...total, category_key: 'savings', isOwn: true }],
    ['without them when the lookup fails', failed, total],
  ])('household totals %s', async (_what, categories, expected) => {
    use(
      { household_members: { data: { household_id: 'h' }, error: null }, categories },
      { data: [total], error: null }
    );
    expect((await (await householdTotals()).json()).data).toEqual([expected]);
  });

  const stored = { category_id: 'c1', category_name: 'Savings' };
  test.each([
    ['the name now', found, { ...stored, category_name: 'Пенсия', category_key: 'savings' }],
    ['the stored one when the lookup fails', failed, stored],
  ])('insights show %s', async (_what, categories, metadata) => {
    const insight = { id: 'i', metadata: stored };
    use({ insights: { data: [insight], count: 1, error: null }, categories });
    const body = await (await insights(ask('/api/insights'))).json();
    expect(body.insights).toEqual([{ id: 'i', metadata }]);
  });

  test('a search adds the categories whose shown or stored name matches', async () => {
    const db = use({ transactions: { data: [], count: 0, error: null }, categories: found });
    await transactions(ask('/api/transactions?search=%D0%BF%D0%B5%D0%BD%D1%81')); // „пенс“
    expect(db.callsTo('transactions', 'or')).toEqual([['notes.ilike.%пенс%,category_id.in.(c1)']]);
  });

  test('a search that cannot read the categories is an error, not "no matches"', async () => {
    use({ transactions: { data: [], count: 0, error: null }, categories: failed });
    expect((await transactions(ask('/api/transactions?search=abc'))).status).toBe(500);
  });
});
