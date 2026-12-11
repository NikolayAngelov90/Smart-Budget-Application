/**
 * @jest-environment node
 *
 * A member's OWN spending in a category somebody else shared counts in their
 * numbers: the forecast, the budget score, the recovery plan and the insights
 * (Niki, 2026-12-10). All four read the member's transactions and then looked the
 * categories up among the member's own, so that spending silently vanished.
 *
 * Real routes, services, engines and policies. Only createClient is replaced, by
 * the signed-in member's client.
 */
import { NextRequest } from 'next/server';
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
import { getActivePlanWithProgress, generatePlan } from '@/lib/services/recoveryPlanService';
import { toLocalISODate } from '@/lib/utils/date';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as getForecast } from '@/app/api/dashboard/budget-forecast/route';
import { GET as getScore } from '@/app/api/gamification/score/route';
import { generateInsights } from '@/lib/services/insightService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-cc-${who}-${stamp}@example.test`;
type Id = { id: string };

rlsDescribe('own spending in a category somebody else shared counts', () => {
  let svc: SupabaseClient;
  let member: SupabaseClient;
  let restoreEnv: () => void;
  const ids = { owner: '', member: '' };
  let shared: string;
  let own: string;
  const today = new Date();
  /** The 1st of the month `back` months ago: a date that is never in the future. */
  const monthStart = (back: number) =>
    toLocalISODate(new Date(today.getFullYear(), today.getMonth() - back, 1));

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    ids.owner = await createTestUser(email('owner'), PWD);
    ids.member = await createTestUser(email('member'), PWD);
    const { id: household } = await seedSingle<Id>(
      svc.from('households').insert({ name: 'CC', created_by: ids.owner }).select('id').single(),
      'household'
    );
    await svc.from('household_members').insert([
      { household_id: household, user_id: ids.owner, role: 'admin' },
      { household_id: household, user_id: ids.member, role: 'member' },
    ]);
    const addCategory = async (userId: string, name: string, extra: object = {}) =>
      (
        await seedSingle<Id>(
          svc
            .from('categories')
            .insert({ user_id: userId, name, color: '#48bb78', type: 'expense', ...extra })
            .select('id')
            .single(),
          name
        )
      ).id;
    shared = await addCategory(ids.owner, 'Shared food', { household_id: household });
    own = await addCategory(ids.member, 'Own coffee');
    await addCategory(ids.owner, 'Owner secret'); // never visible to the member

    const spend = (userId: string, category: string, back: number, amount: number) => ({
      user_id: userId,
      category_id: category,
      amount,
      type: 'expense',
      date: monthStart(back),
      currency: 'EUR',
      household_id: category === shared ? household : null,
    });
    // Both categories: 100 a month for three months, then 300 this month.
    const rows = [own, shared].flatMap((category) => [
      // Two a month: the budget suggestion needs at least five transactions.
      ...[3, 3, 2, 2, 1, 1].map((back) => spend(ids.member, category, back, 50)),
      spend(ids.member, category, 0, 300),
    ]);
    // The owner's spending in the same shared category: visible, and not the member's.
    rows.push(spend(ids.owner, shared, 0, 5000));
    const { error } = await svc.from('transactions').insert(rows);
    if (error) throw new Error(error.message);
    member = await signInAsTestUser(email('member'), PWD);
    caller = member;
  });
  afterAll(async () => {
    for (const id of [ids.member, ids.owner]) if (id) await deleteTestUser(id);
    restoreEnv?.();
  });

  const url = () =>
    new NextRequest(`http://localhost/api/x?today=${toLocalISODate(today)}`, { method: 'GET' });

  test('the forecast: both categories, with the member’s own amounts only', async () => {
    const res = await getForecast(url());
    expect(res.status).toBe(200);
    const { forecasts } = await res.json();
    const spent = Object.fromEntries(
      forecasts.map((f: { category_name: string; spent_so_far: number }) => [
        f.category_name,
        f.spent_so_far,
      ])
    );
    expect(spent).toEqual({ 'Own coffee': 300, 'Shared food': 300 });
  });

  test('the recovery plan: the shared category is a target too', async () => {
    expect((await getActivePlanWithProgress(member, ids.member, today)).canGenerate).toBe(true);
    const plan = await generatePlan(member, ids.member, today);
    expect(plan.targets.map((t) => [t.category_name, t.current_spend]).sort()).toEqual([
      ['Own coffee', 300],
      ['Shared food', 300],
    ]);
  });

  test('the budget score: overspending ONLY in the shared category is seen', async () => {
    // The member's own category is on budget here, so its sub-score is perfect.
    await svc
      .from('transactions')
      .update({ amount: 100 })
      .eq('category_id', own)
      .eq('date', monthStart(0));
    try {
      const res = await getScore(url());
      expect(res.status).toBe(200);
      const { budgetScore } = await res.json();
      // Perfect (own) and 0 (shared, three times its average): half of the 50 points.
      expect(budgetScore.factors).toContainEqual(
        expect.objectContaining({ key: 'adherence', earned: 25 })
      );
    } finally {
      await svc
        .from('transactions')
        .update({ amount: 300 })
        .eq('category_id', own)
        .eq('date', monthStart(0));
    }
  });

  test('the insights: the shared category has them, but not "set a budget" for it', async () => {
    assertAppPinnedToLocalStack();
    const insights = await generateInsights(ids.member, true);
    const about = (categoryId: string) =>
      insights
        .filter((i) => (i.metadata as { category_id?: string } | null)?.category_id === categoryId)
        .map((i) => i.type)
        .sort();
    expect(about(shared)).toContain('spending_increase');
    // CONTROL: the member's own category does get the budget suggestion.
    expect(about(own)).toContain('budget_recommendation');
    // The app refuses a budget on somebody else's category, so it must not suggest one.
    expect(about(shared)).not.toContain('budget_recommendation');
    // Nothing from the owner's own rows or private category.
    expect(JSON.stringify(insights)).not.toMatch(/5,?000|Owner secret/);
  });
});
