/**
 * @jest-environment node
 *
 * "Export all transactions" EXPORTS ALL OF THEM. The database API answers with at
 * most 1000 rows (max_rows) and says nothing about the rest, so the file had the
 * newest 1000 and the app reported success. Found 2026-12-11; the largest account
 * in production had 323.
 */
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  rlsDescribe,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => caller }));

/* eslint-disable import/first */
import { GET } from '@/app/api/transactions/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-all-${Date.now()}@example.test`;
const COUNT = 2103;

rlsDescribe('GET /api/transactions?all=true', () => {
  let svc: SupabaseClient;
  let userId = '';

  beforeAll(async () => {
    svc = createServiceClient();
    userId = await createTestUser(email, PWD);
    const { id: category_id } = await seedSingle<{ id: string }>(
      svc
        .from('categories')
        .insert({ user_id: userId, name: 'All', color: '#48bb78', type: 'expense' })
        .select('id')
        .single(),
      'category'
    );
    // One insert, so every row has the same date and created_at: nothing but the
    // id tells them apart, the hardest case for reading in pages.
    const { error } = await svc.from('transactions').insert(
      Array.from({ length: COUNT }, (_, i) => ({
        user_id: userId,
        category_id,
        amount: i + 1,
        type: 'expense',
        date: i < 3 ? '2026-05-01' : '2026-06-01',
        currency: 'EUR',
      }))
    );
    if (error) throw new Error(error.message);
    caller = await signInAsTestUser(email, PWD);
  });
  afterAll(async () => {
    if (userId) await deleteTestUser(userId);
  });

  const get = async (query: string) => {
    const res = await GET(new NextRequest(`http://localhost/api/transactions?${query}`));
    expect(res.status).toBe(200);
    return (await res.json()) as { data: Array<{ id: string; amount: number }>; count: number };
  };

  test('returns every transaction, each one once', async () => {
    const { data, count } = await get('all=true');
    expect(new Set(data.map((t) => t.amount)).size).toBe(COUNT);
    expect(data).toHaveLength(COUNT);
    expect(count).toBe(COUNT);
  });

  test('the filters still apply', async () => {
    const { data } = await get('all=true&startDate=2026-05-01&endDate=2026-05-31');
    expect(data.map((t) => t.amount).sort()).toEqual([1, 2, 3]);
  });

  test('CONTROL: without all, one page', async () => {
    expect((await get('limit=50&offset=10')).data).toHaveLength(50);
  });
});
