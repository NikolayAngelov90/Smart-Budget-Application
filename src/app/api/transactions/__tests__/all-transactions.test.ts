/**
 * @jest-environment node
 *
 * GET /api/transactions?all=true reads every page. The real cut-off at 1000 rows is
 * reproduced against the database in transactions-all.rls.test.ts.
 */
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock, type QueryResult } from '@/test-utils/supabaseChain';
import { GET } from '../route';

const rows = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => ({ id: `t${from + i}` }));

/** One query whose pages are the given results, in order. */
function pages(...results: QueryResult[]) {
  const db = createSupabaseMock({ user: { id: 'u' }, tables: { transactions: results[0]! } });
  const builder = db.client.from('transactions') as unknown as { range: jest.Mock };
  const next = [...results];
  builder.range = jest.fn(async () => next.shift());
  (db.client.from as jest.Mock).mockReturnValue(builder);
  (createClient as jest.Mock).mockResolvedValue(db.client);
  return builder.range;
}
const get = (query: string) => GET(new NextRequest(`http://localhost/api/transactions?${query}`));

it('all=true reads on until the count is reached', async () => {
  const range = pages(
    { data: rows(0, 1000), count: 1300, error: null },
    { data: rows(1000, 1300), count: 1300, error: null }
  );
  const body = await (await get('all=true')).json();
  expect(body.data).toEqual(rows(0, 1300));
  expect(range.mock.calls).toEqual([
    [0, 999],
    [1000, 1999],
  ]);
});

it('a database limit below the page size skips nothing', async () => {
  const range = pages(
    { data: rows(0, 500), count: 700, error: null },
    { data: rows(500, 700), count: 700, error: null }
  );
  expect((await (await get('all=true')).json()).data).toEqual(rows(0, 700));
  expect(range.mock.calls[1]).toEqual([500, 1499]);
});

it('a page that fails is an error, never a shorter file', async () => {
  pages(
    { data: rows(0, 1000), count: 1300, error: null },
    { data: null, count: null, error: { message: 'down' } }
  );
  expect((await get('all=true')).status).toBe(500);
});

it('a page that comes back empty ends the reading', async () => {
  pages({ data: rows(0, 1000), count: 1001, error: null }, { data: [], count: 1000, error: null });
  expect((await (await get('all=true')).json()).data).toHaveLength(1000);
});

it('without all, one page of the size that was asked for', async () => {
  const range = pages({ data: rows(0, 50), count: 1300, error: null });
  const body = await (await get('limit=50&offset=100')).json();
  expect(body).toMatchObject({ count: 1300, limit: 50, offset: 100 });
  expect(range.mock.calls).toEqual([[100, 149]]);
});
