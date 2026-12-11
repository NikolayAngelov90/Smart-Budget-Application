/**
 * @jest-environment node
 *
 * THE HOUSEHOLD TOTAL COUNTS ONLY WHAT MEMBERS CAN SEE (Niki, 2026-12-11).
 *
 * Spending saved before its category was shared stays hidden from the other
 * members, and it is left out of the total too, so the total is the sum of the
 * list. Both total functions used to add up every row of a shared category.
 *
 * A category set to "total only" still shows a total without rows: that is what
 * the setting is for. Its total leaves out earlier spending in the same way.
 *
 * The sharing, the household screen's total and the insights below run the app's
 * own code.
 */
import { addDays, format, startOfMonth } from 'date-fns';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assertAppPinnedToLocalStack,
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
import { GET as householdScreenTotals } from '@/app/api/households/category-totals/route';
import { setCategoryShared } from '@/lib/services/categoryShareService';
import { getHouseholdInsights } from '@/lib/services/householdInsightService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-ht-${who}-${stamp}@example.test`;
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const today = iso(new Date());
type Id = { id: string };
type Total = { category_id: string; total: number };

rlsDescribe('the household total counts only what members can see', () => {
  let svc: SupabaseClient;
  let member: SupabaseClient;
  let restoreEnv: () => void;
  const ids = { owner: '', member: '' };
  let household: string;
  let n = 0;

  const addCategory = async (extra: object = {}) =>
    (
      await seedSingle<Id>(
        svc
          .from('categories')
          .insert({
            user_id: ids.owner,
            name: `Category ${++n}`,
            color: '#48bb78',
            type: 'expense',
            ...extra,
          })
          .select('id')
          .single(),
        'category'
      )
    ).id;
  /** What POST /api/transactions saves: the household its category is shared with right now. */
  const spend = async (category: string, amount: number, date = today, userId = ids.owner) => {
    const now = await seedSingle<{ household_id: string | null }>(
      svc.from('categories').select('household_id').eq('id', category).single(),
      'category'
    );
    await seedSingle<Id>(
      svc
        .from('transactions')
        .insert({
          user_id: userId,
          category_id: category,
          amount,
          type: 'expense',
          date,
          currency: 'EUR',
          household_id: now.household_id,
        })
        .select('id')
        .single(),
      'transaction'
    );
  };
  const share = (category: string) => {
    assertAppPinnedToLocalStack();
    return setCategoryShared(ids.owner, category, true);
  };

  /** The sum of the rows the member's own list returns. */
  const memberSeesRowsWorth = async (category: string) => {
    const { data, error } = await member
      .from('transactions')
      .select('amount')
      .eq('category_id', category);
    if (error) throw new Error(error.message);
    return data.reduce((sum, t) => sum + Number(t.amount), 0);
  };
  const totalIn = (rows: unknown, category: string) => {
    const row = (rows as Total[]).find((r) => r.category_id === category);
    return row ? Number(row.total) : undefined;
  };
  const screenTotal = async (category: string) => {
    const res = await householdScreenTotals();
    expect(res.status).toBe(200);
    return totalIn((await res.json()).data, category);
  };
  const allTimeTotal = async (category: string) => {
    const { data, error } = await member.rpc('household_category_totals', {
      p_household_id: household,
    });
    if (error) throw new Error(error.message);
    return totalIn(data, category);
  };

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    ids.owner = await createTestUser(email('owner'), PWD);
    ids.member = await createTestUser(email('member'), PWD);
    household = (
      await seedSingle<Id>(
        svc.from('households').insert({ name: 'HT', created_by: ids.owner }).select('id').single(),
        'household'
      )
    ).id;
    await svc.from('household_members').insert([
      { household_id: household, user_id: ids.owner, role: 'admin' },
      { household_id: household, user_id: ids.member, role: 'member' },
    ]);
    member = await signInAsTestUser(email('member'), PWD);
    caller = member;
  });
  afterEach(async () => {
    await svc.from('transactions').delete().in('user_id', [ids.owner, ids.member]);
    await svc.from('categories').delete().eq('user_id', ids.owner);
  });
  afterAll(async () => {
    for (const id of [ids.member, ids.owner]) if (id) await deleteTestUser(id);
    restoreEnv?.();
  });

  test('spending from before the category was shared is left out of the total', async () => {
    const category = await addCategory();
    await spend(category, 100); // personal at this moment
    await share(category);
    await spend(category, 40);
    await spend(category, 5, today, ids.member);

    expect(await memberSeesRowsWorth(category)).toBe(45);
    expect(await screenTotal(category)).toBe(45);
    expect(await allTimeTotal(category)).toBe(45);
  });

  test('only earlier spending: the category is listed, with a total of 0', async () => {
    const category = await addCategory();
    await spend(category, 100);
    await share(category);

    expect(await memberSeesRowsWorth(category)).toBe(0);
    expect(await screenTotal(category)).toBe(0);
    expect(await allTimeTotal(category)).toBe(0);
  });

  test('a total-only category still shows a total, without its earlier spending', async () => {
    const category = await addCategory({ visibility_level: 'category_only' });
    await spend(category, 100);
    await share(category);
    await spend(category, 40);

    expect(await memberSeesRowsWorth(category)).toBe(0); // by design: the total, not the rows
    expect(await screenTotal(category)).toBe(40);
    expect(await allTimeTotal(category)).toBe(40);
  });

  test('spending saved for another household is left out', async () => {
    const other = await seedSingle<Id>(
      svc.from('households').insert({ name: 'Old', created_by: ids.owner }).select('id').single(),
      'other household'
    );
    const category = await addCategory({ household_id: other.id });
    await spend(category, 100);
    await share(category); // the owner has moved to this household
    await spend(category, 40);

    expect(await memberSeesRowsWorth(category)).toBe(40);
    expect(await screenTotal(category)).toBe(40);
    expect(await allTimeTotal(category)).toBe(40);
  });

  test('CONTROL: everything spent while the category was shared is counted', async () => {
    const category = await addCategory({ household_id: household });
    await spend(category, 100);
    await spend(category, 40, today, ids.member);

    expect(await memberSeesRowsWorth(category)).toBe(140);
    expect(await screenTotal(category)).toBe(140);
    expect(await allTimeTotal(category)).toBe(140);
  });

  describe('the insights, which compare two of these totals', () => {
    const now = new Date('2026-06-15T12:00:00');
    const monthStart = startOfMonth(now);
    const lastMonth = startOfMonth(addDays(monthStart, -1));

    test('a category shared halfway through last month is not reported as a rise', async () => {
      // The same 240 both months. Last month, only 40 of it was spent after sharing.
      const category = await addCategory();
      await spend(category, 200, iso(lastMonth));
      await share(category);
      await spend(category, 40, iso(addDays(lastMonth, 9)));
      await spend(category, 240, iso(monthStart));

      expect(await getHouseholdInsights(ids.member, now)).toEqual([]);
    });

    test('CONTROL: a real rise in a category shared since before last month is reported', async () => {
      const category = await addCategory({ household_id: household });
      await spend(category, 60, iso(addDays(lastMonth, -5)));
      await spend(category, 100, iso(lastMonth));
      await spend(category, 240, iso(monthStart));

      expect((await getHouseholdInsights(ids.member, now)).map((i) => i.type)).toEqual([
        'household_spend_change',
        'household_category_change',
      ]);
    });
  });
});
