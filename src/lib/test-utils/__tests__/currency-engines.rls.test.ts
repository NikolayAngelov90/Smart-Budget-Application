/**
 * @jest-environment node
 *
 * Currencies, step 6: heatmap, projections, seasonal and values add the STORED amounts,
 * on the real database: its trigger, the ECB conversion and the four real routes, as the
 * signed-in person. Every expense but one is in dollars and the person's base is euro,
 * so adding the entered amounts gives another answer in every area.
 *
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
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
import { GET as heatmapRoute } from '@/app/api/heatmap/route';
import { GET as projectionsRoute } from '@/app/api/dashboard/annualized-projections/route';
import { GET as seasonalRoute } from '@/app/api/dashboard/seasonal/route';
import { GET as valuesRoute } from '@/app/api/values/spending/route';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-engines-${Date.now()}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);
const realFetch = global.fetch;
const now = new Date();
const TODAY = now.toISOString().slice(0, 10);
/** The 10th of the month `back` months ago. */
const past = (back: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 10)).toISOString().slice(0, 10);

rlsDescribe('Currencies: heatmap, projections, seasonal and values', () => {
  let svc: SupabaseClient;
  let userId = '';
  let category = '';
  let restoreEnv: () => void;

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
    const one = async (table: string, row: object) =>
      (await seedSingle<{ id: string }>(svc.from(table).insert(row).select('id').single(), table))
        .id;
    category = await one('categories', {
      user_id: userId,
      name: 'engines',
      color: '#48bb78',
      type: 'expense',
    });
    const value = await one('user_values', { user_id: userId, name: 'Home', priority: 0 });
    await one('value_categories', { user_id: userId, value_id: value, category_id: category });

    // As the person, so the trigger treats them as the app's own writes.
    const save = async (rows: Array<[amount: number, currency: string, date: string]>) => {
      const { error } = await caller.from('transactions').insert(
        rows.map(([amount, currency, date]) => ({
          user_id: userId,
          category_id: category,
          type: 'expense',
          amount,
          currency,
          date,
        }))
      );
      if (error) throw new Error(error.message);
    };
    await save([
      [12.34, 'EUR', TODAY],
      [20, 'USD', TODAY],
      ...Array.from({ length: 12 }, (_, i): [number, string, string] => [20, 'USD', past(i + 1)]),
    ]);
    const { converted } = await convertPendingTransactions(svc, { userId });
    if (converted !== 13) throw new Error(`expected 13 converted rows, got ${converted}`);
    // Saved after the conversion: still waiting, this month and the last one.
    await save([
      [15, 'USD', TODAY],
      [15, 'USD', past(1)],
    ]);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  // 20 USD x 0.92421 = 18.48; today 12.34 + 18.48 = 30.82.
  it('all four add the stored amounts, and count what is waiting', async () => {
    const [heatmap, projections, seasonal, values] = await Promise.all(
      [
        heatmapRoute(new NextRequest('http://localhost/api/heatmap')),
        projectionsRoute(),
        seasonalRoute(),
        valuesRoute(),
      ].map(async (response) => (await response).json())
    );
    expect({
      currencies: [heatmap, projections, seasonal, values].map((a) => a.baseCurrency),
      heatmap: { days: heatmap.data, pending: heatmap.pendingCount },
      projections: {
        monthly: projections.projections.map((p: { monthly_avg: number }) => p.monthly_avg),
        trend: projections.projections[0].trend,
        pending: projections.pendingCount,
      },
      seasonal: {
        predicted: seasonal.timeline.map((m: { predicted_amount: number }) => m.predicted_amount),
        pending: seasonal.pendingCount,
      },
      values: {
        amount: values.data.values[0].amount,
        total: values.data.totalSpend,
        pending: values.pendingCount,
      },
    }).toEqual({
      currencies: ['EUR', 'EUR', 'EUR', 'EUR'],
      heatmap: { days: [{ date: TODAY, total: 30.82, count: 2 }], pending: 1 },
      projections: { monthly: [18.48], trend: 'stable', pending: 1 },
      seasonal: { predicted: Array(6).fill(18.48), pending: 1 },
      values: { amount: 31, total: 31, pending: 2 },
    });
  });
});
