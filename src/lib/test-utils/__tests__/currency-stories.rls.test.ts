/**
 * @jest-environment node
 *
 * Currencies, step 6: insights, the weekly digest and the welcome-back summary use the
 * STORED amounts, on the real database: its trigger, the ECB conversion, and the app's
 * real services. Every expense is in dollars and the person's base is euro, so adding
 * the entered amounts gives another answer everywhere.
 *
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { Client } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  pinAppServiceRoleToLocalStack,
  rlsDescribe,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { startOfWeek, subWeeks } from 'date-fns';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
import { generateDigestForUser } from '@/lib/services/digestService';
import { generateInsights } from '@/lib/services/insightService';
import { getReengagementSummary } from '@/lib/services/reengagementService';
import { toLocalISODate } from '@/lib/utils/date';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-stories-${Date.now()}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);
const realFetch = global.fetch;
const now = new Date();
/** A Monday well before the months the insights compare. */
const WEEK = startOfWeek(subWeeks(now, 16), { weekStartsOn: 1 });
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 10);

rlsDescribe('Currencies: insights, the digest and the welcome-back summary', () => {
  let svc: SupabaseClient;
  let db: Client;
  let userId = '';
  let restoreEnv: () => void;
  const categories: Record<string, string> = {};

  const save = async (category: string, amount: number, date: Date) => {
    const { error } = await caller.from('transactions').insert({
      user_id: userId,
      category_id: categories[category],
      type: 'expense',
      amount,
      currency: 'USD',
      date: toLocalISODate(date),
    });
    if (error) throw new Error(error.message);
  };

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes('api.frankfurter.dev')
        ? Promise.resolve(new Response(USD_EUR, { status: 200 }))
        : realFetch(input, init);
    }) as typeof fetch;
    svc = createServiceClient();
    db = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await db.connect();
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    for (const name of ['rising', 'waiting', 'weekly']) {
      const { id } = await seedSingle<{ id: string }>(
        svc
          .from('categories')
          .insert({ user_id: userId, name, color: '#48bb78', type: 'expense' })
          .select('id')
          .single(),
        name
      );
      categories[name] = id;
    }
    for (const category of ['rising', 'waiting']) {
      await save(category, 50, lastMonth);
      await save(category, 100, now);
    }
    await save('weekly', 20, WEEK);
    await save('weekly', 10, subWeeks(WEEK, 1));
    const { converted } = await convertPendingTransactions(svc, { userId });
    if (converted !== 6) throw new Error(`expected 6 converted rows, got ${converted}`);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
    await db?.end();
  });

  it('the digest adds the stored amounts: 20 USD is 18.48 EUR', async () => {
    expect(await generateDigestForUser(userId, WEEK, 'EUR')).toBe('written');
    const { rows } = await db.query(
      'select total_spending, previous_week_spending, currency, top_categories from public.weekly_digests where user_id=$1',
      [userId]
    );
    expect(rows).toMatchObject([
      {
        total_spending: '18.48',
        previous_week_spending: '9.24',
        currency: 'EUR',
        top_categories: [{ name: 'weekly', total: 18.48 }],
      },
    ]);
  });

  it('insights compare the stored amounts, say their currency, and skip what is waiting', async () => {
    await save('waiting', 5, now); // after the conversion: no rate yet
    const insights = await generateInsights(userId, true);
    const rising = insights.filter((i) => i.type === 'spending_increase');
    expect(rising.map((i) => i.metadata)).toMatchObject([
      { category_name: 'rising', current_amount: 92.42, previous_amount: 46.21, currency: 'EUR' },
    ]);
    expect(
      insights.filter(
        (i) => (i.metadata as { category_id?: string }).category_id === categories.waiting
      )
    ).toEqual([]);
  });

  it('a digest with an amount still waiting is not written', async () => {
    const week = subWeeks(WEEK, 4);
    await save('weekly', 3, week);
    expect(await generateDigestForUser(userId, week, 'EUR')).toBe('waiting');
    const { rows } = await db.query(
      'select week_start from public.weekly_digests where user_id=$1 and week_start=$2',
      [userId, toLocalISODate(week)]
    );
    expect(rows).toEqual([]);
  });

  it('the welcome-back summary: stored amounts, and subscriptions at the stored rate', async () => {
    const sub = { user_id: userId, frequency: 'monthly', last_seen_at: now.toISOString() };
    const { error } = await svc.from('detected_subscriptions').insert([
      { ...sub, merchant_pattern: 'a', estimated_amount: 10, currency: 'USD', status: 'active' },
      { ...sub, merchant_pattern: 'b', estimated_amount: 3, currency: 'EUR', status: 'kept' },
    ]);
    if (error) throw new Error(error.message);
    await db.query(
      "update public.transactions set created_at = now() - interval '20 days' where user_id=$1",
      [userId]
    );
    // The same question, asked of the database itself.
    const { rows } = await db.query(
      `select round(avg(total), 2)::float typical, (select count(*)::int from public.transactions
          where user_id=$1 and base_amount is null and date >= $2) waiting
         from (select sum(base_amount) total from public.transactions
                where user_id=$1 and date >= $2 and base_amount is not null
                group by date_trunc('month', date)) months`,
      [userId, toLocalISODate(new Date(now.getFullYear(), now.getMonth() - 6, 1))]
    );
    expect(await getReengagementSummary(caller, userId, null)).toMatchObject({
      baseCurrency: 'EUR',
      typical_monthly_spend: rows[0].typical,
      active_subscription_monthly_total: 12.24, // 9.24 + 3
      active_subscription_count: 2,
      pendingCount: rows[0].waiting,
    });
    expect(rows[0].waiting).toBeGreaterThan(0); // CONTROL: some are
  });
});
