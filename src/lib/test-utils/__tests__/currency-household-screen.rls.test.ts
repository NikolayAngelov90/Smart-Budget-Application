/**
 * @jest-environment node
 *
 * Currencies, step 6: what the household screen gets, through the real routes, for a
 * member on dollars in the household of an owner on euro.
 *
 * The member's 20 USD are in THEIR base currency from the moment they are saved, so
 * nothing about them was ever "pending", and their household amount was never filled.
 * Now it waits, is counted, and is converted like any other.
 *
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11.
 */
import { readFileSync } from 'fs';
import path from 'path';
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
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as totalsRoute } from '@/app/api/households/category-totals/route';
import { GET as contributionsRoute } from '@/app/api/households/contributions/route';
import { GET as insightsRoute } from '@/app/api/households/insights/route';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-hs-${who}-${stamp}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);
const realFetch = global.fetch;
const monthStart = (back: number) => toLocalISODate(startOfMonth(subMonths(new Date(), back)));
type Id = { id: string };

rlsDescribe('Currencies: the household screen', () => {
  let svc: SupabaseClient;
  let household = '';
  let category = '';
  let restoreEnv: () => void;
  const ids = { owner: '', member: '' };

  const spend = async (
    db: SupabaseClient,
    user: string,
    amount: number,
    currency: string,
    back: number
  ) => {
    const { error } = await db.from('transactions').insert({
      user_id: user,
      category_id: category,
      household_id: household,
      type: 'expense',
      date: monthStart(back),
      amount,
      currency,
    });
    if (error) throw new Error(error.message);
  };
  const screen = async () => {
    const [totals, contributions, insights] = await Promise.all(
      [totalsRoute(), contributionsRoute(), insightsRoute()].map(async (r) => (await r).json())
    );
    return {
      totals: [totals.data[0].total, totals.baseCurrency, totals.pendingCount],
      contributed: [
        contributions.data.total,
        contributions.data.baseCurrency,
        contributions.data.pendingCount,
      ],
      insights: insights.data.map((i: { metadata: Record<string, unknown> }) => [
        i.metadata.current_amount,
        i.metadata.previous_amount,
        i.metadata.currency,
      ]),
    };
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
    ids.owner = await createTestUser(email('owner'), PWD);
    ids.member = await createTestUser(email('member'), PWD);
    const { error } = await svc.rpc('change_base_currency', {
      p_user: ids.member,
      p_to: 'USD',
      p_rates: {},
    });
    if (error) throw new Error(error.message);
    household = (
      await seedSingle<Id>(
        svc.from('households').insert({ name: 'HS', created_by: ids.owner }).select('id').single(),
        'household'
      )
    ).id;
    const joined = await svc.from('household_members').insert([
      { household_id: household, user_id: ids.owner, role: 'admin' },
      { household_id: household, user_id: ids.member, role: 'member' },
    ]);
    if (joined.error) throw new Error(joined.error.message);
    category = (
      await seedSingle<Id>(
        svc
          .from('categories')
          .insert({
            user_id: ids.owner,
            household_id: household,
            name: 'Food',
            color: '#48bb78',
            type: 'expense',
          })
          .select('id')
          .single(),
        'category'
      )
    ).id;
    caller = await signInAsTestUser(email('member'), PWD);
    await spend(svc, ids.owner, 50, 'EUR', 2);
    await spend(svc, ids.owner, 50, 'EUR', 1);
    await spend(svc, ids.owner, 100, 'EUR', 0);
    await spend(caller, ids.member, 20, 'USD', 0); // as the person, like the app
  });
  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    const people = Object.values(ids).filter(Boolean);
    await svc.from('transactions').delete().in('user_id', people);
    for (const id of people) await deleteTestUser(id);
  });

  it('is in the owner’s currency; a missing household amount is counted, then converted', async () => {
    expect(await screen()).toEqual({
      totals: [100, 'EUR', 1],
      contributed: [200, 'EUR', 1],
      insights: [], // this month is not known yet: 100 against 50 would be a claim
    });

    const mine = () =>
      seedSingle<Record<string, unknown>>(
        svc
          .from('transactions')
          .select('base_amount, base_currency, base_rate, household_amount, household_rate_date')
          .eq('user_id', ids.member)
          .single(),
        'the member’s transaction'
      );
    const before = await mine();
    expect(before).toMatchObject({ base_amount: 20, base_currency: 'USD', household_amount: null });
    expect(await convertPendingTransactions(svc, { userId: ids.member })).toEqual({
      considered: 1,
      converted: 1,
      stillPending: 0,
    });
    // 20 x 0.92421 = 18.48, dated by the ECB. The base amount is as it was.
    expect(await mine()).toEqual({
      ...before,
      household_amount: 18.48,
      household_rate_date: '2026-12-11',
    });
    expect(await convertPendingTransactions(svc, { userId: ids.member })).toMatchObject({
      considered: 0,
    });

    expect(await screen()).toEqual({
      totals: [118.48, 'EUR', 0],
      contributed: [218.48, 'EUR', 0],
      insights: [
        [118, 50, 'EUR'],
        [118, 50, 'EUR'],
      ],
    });
  });
});
