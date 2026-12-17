/**
 * @jest-environment node
 *
 * Currencies, step 1 (migration 20261217100000; spec-currencies-goals-pdf.md).
 * The database owns the conversion columns:
 *   - a signed-in user can never store a rate (the browser is never trusted);
 *   - a row in the base currency converts at exactly 1, any other row is pending;
 *   - only the server (service_role) stores a foreign rate, and the arithmetic
 *     base_amount = round(amount * base_rate, 2) always holds;
 *   - a goal keeps its currency; a contribution in another currency without a
 *     rate is refused; the #103 invariant holds in the goal's currency.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import {
  rlsDescribe,
  createServiceClient,
  createTestUser,
  deleteTestUser,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const eurEmail = `rls-cur-eur-${stamp}@example.test`;
const usdEmail = `rls-cur-usd-${stamp}@example.test`;

type Tx = {
  id: string;
  amount: number;
  currency: string;
  conversion_status: string;
  entry_base_currency: string;
  entry_rate: number | null;
  base_currency: string | null;
  base_rate: number | null;
  base_amount: number | null;
  household_currency: string | null;
  household_rate: number | null;
  household_amount: number | null;
};
const COLS =
  'id, amount, currency, conversion_status, entry_base_currency, entry_rate, base_currency, base_rate, base_amount, household_currency, household_rate, household_amount';

rlsDescribe('Currency conversion columns (database-owned)', () => {
  let svc: SupabaseClient;
  let eur: SupabaseClient;
  let usd: SupabaseClient;
  let eurId: string;
  let usdId: string;
  let householdId: string;
  let eurCat: string;
  let usdCat: string;
  let sharedCat: string;

  beforeAll(async () => {
    svc = createServiceClient();
    eurId = await createTestUser(eurEmail, PWD);
    usdId = await createTestUser(usdEmail, PWD);
    // The USD person's base currency is USD; the EUR person keeps the default.
    const { data: prof } = await svc
      .from('user_profiles')
      .select('preferences')
      .eq('id', usdId)
      .single();
    await svc
      .from('user_profiles')
      .update({ preferences: { ...(prof?.preferences ?? {}), currency_format: 'USD' } })
      .eq('id', usdId);

    const { data: h } = await svc
      .from('households')
      .insert({ name: 'Currency HH', created_by: eurId })
      .select('id')
      .single();
    householdId = h!.id;
    await svc.from('household_members').insert([
      { household_id: householdId, user_id: eurId, role: 'admin' },
      { household_id: householdId, user_id: usdId, role: 'member' },
    ]);

    const cat = async (user: string, extra: object = {}) =>
      (
        await svc
          .from('categories')
          .insert({
            user_id: user,
            name: `c-${user.slice(0, 4)}-${Math.random()}`,
            color: '#38a169',
            type: 'expense',
            ...extra,
          })
          .select('id')
          .single()
      ).data!.id as string;
    eurCat = await cat(eurId);
    usdCat = await cat(usdId);
    sharedCat = await cat(eurId, { household_id: householdId, visibility_level: 'shared' });

    eur = await signInAsTestUser(eurEmail, PWD);
    usd = await signInAsTestUser(usdEmail, PWD);
  });

  afterAll(async () => {
    if (eurId) await deleteTestUser(eurId);
    if (usdId) await deleteTestUser(usdId);
  });

  const insertAs = async (client: SupabaseClient, row: Record<string, unknown>): Promise<Tx> => {
    const { data, error } = await client
      .from('transactions')
      .insert({ type: 'expense', date: '2026-12-17', ...row })
      .select(COLS)
      .single();
    if (error) throw new Error(error.message);
    return data as Tx;
  };

  it('a row in the base currency converts at exactly 1', async () => {
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 10,
      currency: 'EUR',
    });
    expect(t).toMatchObject({
      conversion_status: 'converted',
      entry_base_currency: 'EUR',
      base_currency: 'EUR',
    });
    expect(Number(t.base_rate)).toBe(1);
    expect(Number(t.entry_rate)).toBe(1);
    expect(Number(t.base_amount)).toBe(10);
  });

  it('must-find: a signed-in user cannot store a rate, even a forged one', async () => {
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 20,
      currency: 'USD',
      exchange_rate: 99, // the old column: still stored for the deployed app, never trusted
      entry_rate: 99,
      base_rate: 99,
      base_currency: 'EUR',
      base_amount: 1980,
      conversion_status: 'converted',
    });
    expect(t).toMatchObject({
      conversion_status: 'pending',
      entry_rate: null,
      base_currency: null,
      base_rate: null,
      base_amount: null,
    });
  });

  it('editing the notes or the amount keeps the stored rate; editing the currency makes it pending', async () => {
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 10,
      currency: 'EUR',
    });
    const notes = await eur
      .from('transactions')
      .update({ notes: 'n' })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect(Number((notes.data as Tx).base_amount)).toBe(10);
    const amt = await eur
      .from('transactions')
      .update({ amount: 12.5 })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect(amt.error).toBeNull();
    expect(Number((amt.data as Tx).base_amount)).toBe(12.5);
    const cur = await eur
      .from('transactions')
      .update({ currency: 'USD' })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect(cur.data as Tx).toMatchObject({ conversion_status: 'pending', base_amount: null });
  });

  it('a signed-in user cannot change the entry base currency', async () => {
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 3,
      currency: 'EUR',
    });
    const r = await eur
      .from('transactions')
      .update({ entry_base_currency: 'USD' })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect((r.data as Tx).entry_base_currency).toBe('EUR');
  });

  it('the server converts a pending row, and base_amount = round(amount * rate, 2)', async () => {
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 6,
      currency: 'USD',
    });
    expect(t.conversion_status).toBe('pending');
    const { data, error } = await svc
      .from('transactions')
      .update({
        entry_rate: 0.876,
        entry_rate_date: '2026-12-17',
        base_currency: 'EUR',
        base_rate: 0.876,
        base_rate_date: '2026-12-17',
        base_amount: 999, // wrong on purpose: the trigger computes it
      })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect(error).toBeNull();
    expect(data as Tx).toMatchObject({ conversion_status: 'converted', base_currency: 'EUR' });
    expect(Number((data as Tx).base_amount)).toBe(5.26); // 6 x 0.876 = 5.256
  });

  it('household amounts: in the owner currency when derivable, pending when not', async () => {
    const owner = await insertAs(eur, {
      user_id: eurId,
      category_id: sharedCat,
      household_id: householdId,
      amount: 8,
      currency: 'EUR',
    });
    expect(owner).toMatchObject({ household_currency: 'EUR' });
    expect(Number(owner.household_amount)).toBe(8);

    // The USD member: converted for themselves, but not into the owner's EUR here.
    const member = await insertAs(svc, {
      user_id: usdId,
      category_id: usdCat,
      household_id: householdId,
      amount: 5,
      currency: 'USD',
    });
    expect(member).toMatchObject({
      conversion_status: 'converted',
      base_currency: 'USD',
      household_currency: null,
      household_amount: null,
    });
  });

  it('a household row in another currency gets its household amount from the server’s rate', async () => {
    // The owner (EUR) logs 12 USD into the household: pending, no household amount yet.
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: sharedCat,
      household_id: householdId,
      amount: 12,
      currency: 'USD',
    });
    expect(t).toMatchObject({ conversion_status: 'pending', household_amount: null });
    // The server converts it into EUR, which is also the household's currency.
    const { data, error } = await svc
      .from('transactions')
      .update({
        entry_rate: 0.858,
        entry_rate_date: '2026-12-17',
        base_currency: 'EUR',
        base_rate: 0.858,
        base_rate_date: '2026-12-17',
      })
      .eq('id', t.id)
      .select(COLS)
      .single();
    expect(error).toBeNull();
    expect(data as Tx).toMatchObject({ household_currency: 'EUR' });
    expect(Number((data as Tx).household_amount)).toBe(10.3); // 12 x 0.858 = 10.296
  });

  it('must-find: with the triggers off, the CHECKs still refuse untrue arithmetic', async () => {
    // The trigger is the normal path; the CHECK is what holds if anything ever
    // writes around it. session_replication_role = replica switches triggers off.
    const t = await insertAs(eur, {
      user_id: eurId,
      category_id: eurCat,
      amount: 4,
      currency: 'EUR',
    });
    const db = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await db.connect();
    const attempt = async (sql: string) => {
      await db.query('begin');
      await db.query('set local session_replication_role = replica');
      try {
        await db.query(sql, [t.id]);
        return 'accepted';
      } catch (e) {
        return (e as { constraint?: string }).constraint ?? String(e);
      } finally {
        await db.query('rollback');
      }
    };
    try {
      expect(await attempt('update public.transactions set base_amount = 5 where id = $1')).toBe(
        'transactions_base_amount_check'
      );
      expect(
        await attempt("update public.transactions set conversion_status = 'pending' where id = $1")
      ).toBe('transactions_base_amount_check');
      expect(
        await attempt('update public.transactions set household_amount = 4 where id = $1')
      ).toBe('transactions_household_amount_check');
      // CONTROL: a true update is accepted.
      expect(await attempt("update public.transactions set notes = 'ok' where id = $1")).toBe(
        'accepted'
      );
    } finally {
      await db.end();
    }
  });

  describe('goals', () => {
    let goalId: string;

    it('a goal takes its creator’s base currency, whatever the client sends', async () => {
      const { data, error } = await usd
        .from('goals')
        .insert({ user_id: usdId, name: 'Bike', target_amount: 500, currency: 'EUR' })
        .select('id, currency')
        .single();
      expect(error).toBeNull();
      expect(data!.currency).toBe('USD');
      goalId = data!.id;
    });

    it('must-find: a goal keeps its currency', async () => {
      const { error } = await svc.from('goals').update({ currency: 'EUR' }).eq('id', goalId);
      expect(error?.message).toContain('GOAL_CURRENCY_FIXED');
    });

    it('a contribution in the goal’s currency converts at 1', async () => {
      const { data, error } = await usd
        .from('goal_contributions')
        .insert({ goal_id: goalId, user_id: usdId, amount: 40 })
        .select('currency, rate, goal_amount')
        .single();
      expect(error).toBeNull();
      expect(data!.currency).toBe('USD');
      expect(Number(data!.rate)).toBe(1);
      expect(Number(data!.goal_amount)).toBe(40);
    });
  });

  describe('a shared goal with a contribution in a second currency (#103)', () => {
    let sharedGoal: string;

    beforeAll(async () => {
      const { data } = await svc
        .from('goals')
        .insert({ user_id: eurId, household_id: householdId, name: 'Trip', target_amount: 1000 })
        .select('id, currency')
        .single();
      sharedGoal = data!.id;
      expect(data!.currency).toBe('EUR');
    });

    it('must-find: a contribution in another currency without a rate is refused', async () => {
      const { error } = await svc
        .from('goal_contributions')
        .insert({ goal_id: sharedGoal, user_id: usdId, amount: 50 });
      expect(error?.message).toContain('CONTRIBUTION_RATE_REQUIRED');
    });

    it('with the server’s rate it is stored in the goal currency, and the totals use goal_amount', async () => {
      await svc
        .from('goal_contributions')
        .insert({ goal_id: sharedGoal, user_id: eurId, amount: 100 });
      const { data: usdC, error } = await svc
        .from('goal_contributions')
        .insert({
          goal_id: sharedGoal,
          user_id: usdId,
          amount: 50,
          currency: 'USD',
          rate: 0.86,
          rate_date: '2026-12-17',
        })
        .select('goal_amount')
        .single();
      expect(error).toBeNull();
      expect(Number(usdC!.goal_amount)).toBe(43); // 50 USD x 0.86

      // The per-member breakdown, read as a member, is in the goal's currency.
      const { data: breakdown } = await usd.rpc('household_goal_breakdown', {
        p_goal_id: sharedGoal,
      });
      const mine = (breakdown as { user_id: string; contributed: number }[]).find(
        (r) => r.user_id === usdId
      );
      expect(Number(mine!.contributed)).toBe(43);

      // The #103 trigger after a delete: the remaining contribution in goal units.
      await svc.from('goals').update({ current_amount: 143 }).eq('id', sharedGoal);
      await svc.from('goal_contributions').delete().eq('goal_id', sharedGoal).eq('user_id', eurId);
      const { data: g } = await svc
        .from('goals')
        .select('current_amount')
        .eq('id', sharedGoal)
        .single();
      expect(Number(g!.current_amount)).toBe(43); // SUM(goal_amount), never the raw 50
    });
  });
});
