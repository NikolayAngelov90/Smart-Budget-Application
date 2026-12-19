/**
 * @jest-environment node
 *
 * Currencies, step 3: goals (spec-currencies-goals-pdf.md Q3/Q4; Niki 2026-12-17),
 * through the app's real services and route on the real local stack.
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11. Every other request goes through.
 *   - a goal has one currency, fixed at creation;
 *   - a contribution in another currency is converted at that day's ECB rate and
 *     stored; the total adds the amount in the goal's currency;
 *   - with no rate it is refused (503, CONTRIBUTION_RATE_UNAVAILABLE) and nothing
 *     is written;
 *   - a shared goal's total stays SUM(goal_amount) after a contribution is
 *     deleted (the #103 trigger), tested with a contribution in a second currency.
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
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { addContribution, createGoal } from '@/lib/services/goalService';
import {
  contributeToHouseholdGoal,
  createHouseholdGoal,
} from '@/lib/services/householdGoalService';
import { ContributionRateUnavailableError } from '@/lib/services/contributionRate';
import { POST as contributeRoute } from '@/app/api/goals/[id]/contribute/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const ownerEmail = `rls-cg-owner-${stamp}@example.test`;
const memberEmail = `rls-cg-member-${stamp}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);

let frankfurter: () => Promise<Response>;
const up = async () => new Response(USD_EUR, { status: 200 });
const down = async () => new Response('{}', { status: 503 });
const realFetch = global.fetch;

rlsDescribe('Currencies: goals in their own currency', () => {
  let svc: SupabaseClient;
  let ownerId: string;
  let memberId: string;
  let householdId: string;
  let restoreEnv: () => void;

  const setCurrency = async (userId: string, cur: string) => {
    // The only way to change it; the rates only matter if there is something stored.
    const { error } = await svc.rpc('change_base_currency', {
      p_user: userId,
      p_to: cur,
      p_rates: {
        EUR: { rate: 1.08201, date: '2026-12-11' },
        USD: { rate: 0.92421, date: '2026-12-11' },
      },
    });
    if (error) throw new Error(error.message);
  };
  const contributions = async (goalId: string) =>
    (
      await svc
        .from('goal_contributions')
        .select('user_id, amount, currency, rate, rate_date, goal_amount')
        .eq('goal_id', goalId)
    ).data ?? [];
  const goalRow = async (goalId: string) =>
    (await svc.from('goals').select('currency, current_amount').eq('id', goalId).single()).data!;

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes('api.frankfurter.dev') ? frankfurter() : realFetch(input, init);
    }) as typeof fetch;
    svc = createServiceClient();
    ownerId = await createTestUser(ownerEmail, PWD);
    memberId = await createTestUser(memberEmail, PWD);
    await setCurrency(memberId, 'USD');
    const { data: h } = await svc
      .from('households')
      .insert({ name: 'Currency goals', created_by: ownerId })
      .select('id')
      .single();
    householdId = h!.id;
    await svc.from('household_members').insert([
      { household_id: householdId, user_id: ownerId, role: 'admin' },
      { household_id: householdId, user_id: memberId, role: 'member' },
    ]);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (ownerId) await deleteTestUser(ownerId);
    if (memberId) await deleteTestUser(memberId);
  });

  beforeEach(() => {
    frankfurter = up;
  });

  describe('a personal goal, after its owner changed currency', () => {
    let goalId: string;

    beforeAll(async () => {
      await setCurrency(ownerId, 'EUR');
      caller = await signInAsTestUser(ownerEmail, PWD);
      goalId = (await createGoal(caller, ownerId, { name: 'Bike', target_amount: 500 })).id;
      // The owner now pays in USD (the currency change of step 5, set directly here).
      await setCurrency(ownerId, 'USD');
    });

    it('the goal keeps the currency it was created in', async () => {
      expect((await goalRow(goalId)).currency).toBe('EUR');
    });

    it('a USD contribution is converted at the ECB rate and the total adds the EUR amount', async () => {
      const updated = await addContribution(caller, ownerId, goalId, { amount: 20 } as never);
      expect(Number(updated.current_amount)).toBe(18.48); // 20 x 0.92421 = 18.4842
      expect(await contributions(goalId)).toEqual([
        expect.objectContaining({
          amount: 20,
          currency: 'USD',
          rate: 0.92421,
          rate_date: '2026-12-11',
          goal_amount: 18.48,
        }),
      ]);
    });

    it('must-find: with no rate it is refused, and nothing is written', async () => {
      frankfurter = down;
      const before = await goalRow(goalId);
      await expect(
        addContribution(caller, ownerId, goalId, { amount: 5 } as never)
      ).rejects.toBeInstanceOf(ContributionRateUnavailableError);
      expect(await contributions(goalId)).toHaveLength(1);
      expect(Number((await goalRow(goalId)).current_amount)).toBe(Number(before.current_amount));
    });

    it('the route answers 503 with CONTRIBUTION_RATE_UNAVAILABLE', async () => {
      frankfurter = down;
      const res = await contributeRoute(
        new NextRequest(`http://localhost/api/goals/${goalId}/contribute`, {
          method: 'POST',
          body: JSON.stringify({ amount: 5 }),
        }),
        { params: Promise.resolve({ id: goalId }) }
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: { code: 'CONTRIBUTION_RATE_UNAVAILABLE' } });
    });
  });

  describe('a shared goal with a contribution in a second currency (#103)', () => {
    let goalId: string;

    beforeAll(async () => {
      await setCurrency(ownerId, 'EUR');
      caller = await signInAsTestUser(ownerEmail, PWD);
      goalId = (await createHouseholdGoal(ownerId, { name: 'Holiday', target_amount: 1000 })).id;
    });

    it('takes its creator’s currency', async () => {
      expect((await goalRow(goalId)).currency).toBe('EUR');
    });

    it('a member on USD contributes; the owner on EUR too; the total is in EUR', async () => {
      caller = await signInAsTestUser(memberEmail, PWD);
      await contributeToHouseholdGoal(memberId, goalId, { amount: 50 } as never);
      caller = await signInAsTestUser(ownerEmail, PWD);
      const updated = await contributeToHouseholdGoal(ownerId, goalId, { amount: 100 } as never);

      expect(Number((updated as { current_amount: number }).current_amount)).toBe(146.21); // 100 + 46.21
      const rows = await contributions(goalId);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user_id: memberId,
            amount: 50,
            currency: 'USD',
            goal_amount: 46.21,
          }),
          expect.objectContaining({
            user_id: ownerId,
            amount: 100,
            currency: 'EUR',
            goal_amount: 100,
          }),
        ])
      );

      // The per-member breakdown, read as the member, is in the goal's currency.
      const member = await signInAsTestUser(memberEmail, PWD);
      const { data: breakdown } = await member.rpc('household_goal_breakdown', {
        p_goal_id: goalId,
      });
      const mine = (breakdown as { user_id: string; contributed: number }[]).find(
        (r) => r.user_id === memberId
      );
      expect(Number(mine!.contributed)).toBe(46.21);
    });

    it('after a contribution is deleted, the total is SUM(goal_amount) of what remains', async () => {
      await svc.from('goal_contributions').delete().eq('goal_id', goalId).eq('user_id', ownerId);
      expect(Number((await goalRow(goalId)).current_amount)).toBe(46.21); // never the raw 50
    });
  });
});
