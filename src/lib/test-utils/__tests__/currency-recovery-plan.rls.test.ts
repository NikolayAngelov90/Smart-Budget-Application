/**
 * @jest-environment node
 *
 * Currencies, step 6: the recovery plan is made of, and measured against, the STORED
 * amounts, on the real database: its trigger, the ECB conversion and the real route, as
 * the signed-in person. Everything is spent in dollars and the person's base is euro, so
 * adding the entered amounts gives another answer everywhere.
 *
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11.
 */
import { readFileSync } from 'fs';
import path from 'path';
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
import { toLocalISODate } from '@/lib/utils/date';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET, POST } from '@/app/api/recovery-plan/route';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-recovery-${Date.now()}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);
const realFetch = global.fetch;
const now = new Date();
const TODAY = toLocalISODate(now);
/** The 10th of the month `back` months ago. */
const past = (back: number) =>
  toLocalISODate(new Date(now.getFullYear(), now.getMonth() - back, 10));

rlsDescribe('Currencies: the recovery plan', () => {
  let svc: SupabaseClient;
  let userId = '';
  let restoreEnv: () => void;
  const ids: Record<string, string> = {};

  // As the person, so the trigger treats them as the app's own writes.
  const save = async (rows: Array<[category: string, dollars: number, date: string]>) => {
    const { error } = await caller.from('transactions').insert(
      rows.map(([category, amount, date]) => ({
        user_id: userId,
        category_id: ids[category],
        type: 'expense',
        amount,
        currency: 'USD',
        date,
      }))
    );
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
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    for (const name of ['known', 'half known', 'calm', 'idle']) {
      const row = { user_id: userId, name, color: '#48bb78', type: 'expense' };
      ids[name] = (
        await seedSingle<{ id: string }>(
          svc.from('categories').insert(row).select('id').single(),
          name
        )
      ).id;
      if (name === 'idle') continue; // nothing this month: a plan has nothing to leave out
      await save([
        // 'calm' is under its usual spending this month.
        [name, name === 'calm' ? 10 : 300, TODAY],
        [name, 120, past(1)],
        [name, 100, past(2)],
      ]);
    }
    const { converted } = await convertPendingTransactions(svc, { userId });
    if (converted !== 9) throw new Error(`expected 9 converted rows, got ${converted}`);
    // Saved after the conversion: still waiting. In one category it is this month, in the
    // other two a month the target would be made of.
    await save([
      ['known', 15, TODAY],
      ['half known', 15, past(2)],
      ['calm', 15, past(2)],
      ['idle', 15, past(2)],
    ]);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  it('its targets are stored amounts, and a category with an unknown month gets none', async () => {
    expect(await (await GET()).json()).toEqual({ plan: null, canGenerate: true });
    const response = await POST();
    expect(response.status).toBe(201);
    const { plan } = await response.json();
    expect(plan.targets).toEqual([
      expect.objectContaining({
        category_id: ids.known,
        current_spend: 277.26, // 300 x 0.92421 = 277.263
        historical_avg: 67.78, // (110.91 + 92.42) / 3
        historical_min: 92.42, // 100 x 0.92421
        monthly_target: 92.42,
      }),
    ]);
    expect([...plan.left_out_category_ids].sort()).toEqual([ids['half known'], ids.calm].sort());
  });

  it('its progress is stored amounts, in the currency it names, and counts what is waiting', async () => {
    const { plan } = await (await GET()).json();
    expect(plan).toMatchObject({ baseCurrency: 'EUR', pendingCount: 1, leftOutCount: 2 });
    expect(plan.categories).toEqual([
      expect.objectContaining({
        category_id: ids.known,
        current_spend: 277.26,
        monthly_target: 92.42,
        pct_of_target: 300,
      }),
    ]);
  });

  it('once their amounts are converted, a category over its usual gets its target', async () => {
    await convertPendingTransactions(svc, { userId });
    const { plan } = await (await GET()).json();
    // 'calm' is known now too, and is not over its usual: nothing is left out any more.
    expect(plan).toMatchObject({ pendingCount: 0, leftOutCount: 0 });
    expect(plan.categories.map((c: { category_id: string }) => c.category_id)).toEqual([
      ids.known,
      ids['half known'],
    ]);
    expect(plan.categories[1]).toMatchObject({
      current_spend: 277.26,
      // 100 and 15 USD two months ago: 92.42 + 13.86 = 106.28, under last month's 110.91.
      monthly_target: 106.28,
    });
    // Saved in the plan, not worked out again on every read.
    const { data } = await svc
      .from('recovery_plans')
      .select('targets, left_out_category_ids')
      .eq('user_id', userId)
      .single();
    expect(data!.left_out_category_ids).toEqual([]);
    expect(data!.targets).toHaveLength(2);
  });
});
