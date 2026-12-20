/**
 * @jest-environment node
 *
 * Own spending in a category somebody else shared, without a database: what the
 * services ask for, and what the insights say. The same through the real policies,
 * for all four calculations, is in
 * src/lib/test-utils/__tests__/shared-category-calculations.rls.test.ts.
 */
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { generateInsights } from '@/lib/services/insightService';
import { generatePlan } from '@/lib/services/recoveryPlanService';
import { toLocalISODate } from '@/lib/utils/date';

const ME = 'member';
const category = (id: string, owner: string) => ({
  id,
  user_id: owner,
  name: id,
  color: '#48bb78',
  type: 'expense',
});
const today = new Date();
const monthStart = (back: number) =>
  toLocalISODate(new Date(today.getFullYear(), today.getMonth() - back, 1));
let n = 0;
const tx = (category_id: string, back: number, amount: number) => ({
  id: `t${++n}`,
  user_id: ME,
  category_id,
  amount,
  base_amount: amount,
  base_currency: 'EUR',
  type: 'expense',
  date: monthStart(back),
  currency: 'EUR',
  exchange_rate: null,
});
/** 100 a month in two payments for three months, then 300 this month. */
const history = (id: string) => [3, 3, 2, 2, 1, 1].map((back) => tx(id, back, 50));

beforeEach(() => jest.clearAllMocks());

test('insights: the shared category has its own, but no budget is suggested for it', async () => {
  const db = createSupabaseMock({
    user: { id: ME },
    tables: {
      transactions: {
        data: ['mine', 'shared'].flatMap((id) => [...history(id), tx(id, 0, 300)]),
        error: null,
      },
      categories: { data: [category('mine', ME), category('shared', 'owner')], error: null },
      user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
      insights: { data: [], error: null },
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  (createServiceRoleClient as jest.Mock).mockReturnValue(db.client);

  await generateInsights(ME, true);

  // The policies decide which categories; the spending is the person's own.
  expect(db.allCallsTo('categories', 'eq')).toEqual([]);
  expect(db.allCallsTo('transactions', 'eq')).toContainEqual(['user_id', ME]);

  const rows = db.allCallsTo('insights', 'upsert').flatMap(([r]) => r as object[]) as Array<{
    type: string;
    metadata: { category_id?: string };
  }>;
  const types = (id: string) =>
    rows.filter((r) => r.metadata.category_id === id).map((r) => r.type);
  expect(types('mine')).toEqual(
    expect.arrayContaining(['spending_increase', 'budget_recommendation'])
  );
  expect(types('shared')).toContain('spending_increase');
  expect(types('shared')).not.toContain('budget_recommendation');
});

test('the recovery plan targets the shared category too', async () => {
  const db = createSupabaseMock({
    tables: {
      transactions: [
        { data: [tx('shared', 0, 300)], error: null },
        { data: history('shared'), error: null },
      ],
      categories: { data: [category('shared', 'owner')], error: null },
      recovery_plans: { data: { id: 'p1' }, error: null },
    },
  });
  await generatePlan(db.client, ME, today);

  expect(db.allCallsTo('categories', 'eq')).toEqual([]);
  const [plan] = db.allCallsTo('recovery_plans', 'insert')[0] as [{ targets: unknown[] }];
  expect(plan.targets).toEqual([
    expect.objectContaining({ category_id: 'shared', current_spend: 300, historical_avg: 100 }),
  ]);
});
