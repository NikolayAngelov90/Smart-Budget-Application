/**
 * @jest-environment node
 *
 * Currencies, step 6: the forecast, the budget score and the spending nudge, through the
 * real routes on the real database, with amounts that still wait for their rate.
 *
 *   - They say how many amounts their figures miss (T10).
 *   - A category whose usual spending is not fully known has no "usual" yet: 'half' has
 *     10 EUR counted and 500 USD waiting last month, so 90 EUR this month is NOT over it.
 *
 * Frankfurter is down throughout, so the dollars wait.
 */
import { NextRequest } from 'next/server';
import { startOfMonth, subMonths } from 'date-fns';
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
// `after()` (the insight generation) needs a live Next request.
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as forecastRoute } from '@/app/api/dashboard/budget-forecast/route';
import { GET as scoreRoute } from '@/app/api/gamification/score/route';
import { POST as saveRoute } from '@/app/api/transactions/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-notes-${Date.now()}@example.test`;
const realFetch = global.fetch;
const TODAY = toLocalISODate(new Date());
const past = (back: number) => toLocalISODate(startOfMonth(subMonths(new Date(), back)));

rlsDescribe('Currencies: forecast, budget score and nudge', () => {
  let svc: SupabaseClient;
  let userId = '';
  let restoreEnv: () => void;
  const ids: Record<string, string> = {};
  const get = (path: string) => new NextRequest(`http://localhost${path}`);

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes('api.frankfurter.dev')
        ? Promise.resolve(new Response('{}', { status: 503 }))
        : realFetch(input, init);
    }) as typeof fetch;
    svc = createServiceClient();
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    for (const name of ['known', 'half']) {
      const row = { user_id: userId, name, color: '#48bb78', type: 'expense' };
      ids[name] = (
        await seedSingle<{ id: string }>(
          svc.from('categories').insert(row).select('id').single(),
          name
        )
      ).id;
    }
    const spent: Array<[string, number, string, string]> = [
      // 100 a month on average, but not a steady amount: a regular bill says nothing at 80%.
      ['known', 60, 'EUR', past(1)],
      ['known', 100, 'EUR', past(2)],
      ['known', 140, 'EUR', past(3)],
      ['known', 90, 'EUR', TODAY],
      ['known', 15, 'USD', TODAY], // waits: in no figure
      ['half', 10, 'EUR', past(1)],
      ['half', 500, 'USD', past(1)], // waits: so 'half' has no usual spending yet
      ['half', 90, 'EUR', TODAY],
    ];
    const { error } = await caller.from('transactions').insert(
      spent.map(([category, amount, currency, date]) => ({
        user_id: userId,
        category_id: ids[category],
        type: 'expense',
        amount,
        currency,
        date,
      }))
    );
    if (error) throw new Error(error.message);
  });
  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  it('the forecast: no baseline where it is not known, and both waiting amounts counted', async () => {
    const body = await (await forecastRoute(get('/api/dashboard/budget-forecast'))).json();
    expect(body).toMatchObject({ baseCurrency: 'EUR', pendingCount: 2 });
    const of = (id: string | undefined) =>
      body.forecasts.find((f: { category_id: string }) => f.category_id === id);
    expect(of(ids.known)).toMatchObject({ spent_so_far: 90, budget_amount: 100 });
    expect(of(ids.half)).toMatchObject({ spent_so_far: 90, budget_amount: 0, is_at_risk: false });
  });

  it('the budget score: the category without a known usual costs nothing', async () => {
    const body = await (await scoreRoute(get('/api/gamification/score'))).json();
    expect(body.pendingCount).toBe(2);
    expect(body.budgetScore.factors).toContainEqual(
      expect.objectContaining({ key: 'adherence', earned: 50 })
    );
  });

  it('the nudge: counts what waits, and says nothing about an unknown usual', async () => {
    const save = async (category: string) => {
      const response = await saveRoute(
        new NextRequest('http://localhost/api/transactions', {
          method: 'POST',
          body: JSON.stringify({
            category_id: ids[category],
            amount: 5,
            type: 'expense',
            date: TODAY,
            currency: 'EUR',
          }),
        })
      );
      expect(response.status).toBe(201);
      return (await response.json()).nudge;
    };
    expect(await save('known')).toMatchObject({
      severity: 'approaching',
      currentMonthTotal: 95,
      historicalAvg: 100,
      pendingCount: 1,
    });
    expect(await save('half')).toBeNull();
  });
});
