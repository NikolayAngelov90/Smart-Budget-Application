/**
 * @jest-environment node
 *
 * Only change_base_currency() may change the currency setting (migration
 * 20261219170000). The setting says which currency every stored amount is in, so
 * changing it alone leaves the amounts behind. On the real local stack, through the
 * real API, as a signed-in person and as the server.
 */
import { Client } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  rlsDescribe,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

const PWD = 'rls-test-passw0rd!';
const email = `rls-guard-${Date.now()}@example.test`;
const REFUSED = /^BASE_CURRENCY_GUARD: EUR to USD/;

rlsDescribe('The currency setting changes only through change_base_currency()', () => {
  let svc: SupabaseClient;
  let me: SupabaseClient;
  let db: Client;
  let userId = '';

  const preferences = async () =>
    (await db.query('select preferences p from public.user_profiles where id=$1', [userId])).rows[0]
      ?.p as Record<string, unknown> | undefined;
  const change = (to: string) =>
    svc.rpc('change_base_currency', {
      p_user: userId,
      p_to: to,
      p_rates: {
        EUR: { rate: 1.0704, date: '2026-12-18' },
        USD: { rate: 0.9342, date: '2026-12-18' },
      },
    });

  beforeAll(async () => {
    svc = createServiceClient();
    db = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await db.connect();
    userId = await createTestUser(email, PWD);
    me = await signInAsTestUser(email, PWD);
  });
  afterAll(async () => {
    if (userId) await deleteTestUser(userId);
    await db?.end();
  });

  it('MUST-FIND: a signed-in person writing the setting directly is refused', async () => {
    const before = await preferences();
    const { error } = await me
      .from('user_profiles')
      .update({ preferences: { ...before, currency_format: 'USD' } })
      .eq('id', userId);
    expect(error?.message).toMatch(REFUSED);
    expect(await preferences()).toEqual(before);
  });

  it('MUST-FIND: and so is the preferences function the app uses for everything else', async () => {
    const before = await preferences();
    const { error } = await me.rpc('patch_user_preferences', {
      p_patch: { currency_format: 'USD' },
    });
    expect(error?.message).toMatch(REFUSED);
    expect(await preferences()).toEqual(before);
  });

  it('MUST-FIND: the server’s own key and a direct connection are refused too', async () => {
    const before = await preferences();
    const { error } = await svc
      .from('user_profiles')
      .update({ preferences: { ...before, currency_format: 'USD' } })
      .eq('id', userId);
    expect(error?.message).toMatch(REFUSED);
    await expect(
      db.query(
        `update public.user_profiles set preferences = preferences || '{"currency_format":"USD"}' where id=$1`,
        [userId]
      )
    ).rejects.toThrow(REFUSED);
    expect(await preferences()).toEqual(before);
  });

  it('CONTROL: every other preference still saves, the currency sent along unchanged', async () => {
    const { error } = await me.rpc('patch_user_preferences', {
      p_patch: { date_format: 'DD/MM/YYYY', currency_format: 'EUR' },
    });
    expect(error).toBeNull();
    expect(await preferences()).toMatchObject({
      date_format: 'DD/MM/YYYY',
      currency_format: 'EUR',
    });
  });

  it('CONTROL: the function still changes it, there and back', async () => {
    expect((await change('USD')).data).toMatchObject({ changed: true });
    expect(await preferences()).toMatchObject({ currency_format: 'USD' });
    expect((await change('EUR')).data).toMatchObject({ changed: true });
    expect(await preferences()).toMatchObject({ currency_format: 'EUR' });
  });

  it('the permission ends with the function’s own write, even in the same transaction', async () => {
    await db.query('begin');
    try {
      await db.query('select public.change_base_currency($1, $2, $3)', [userId, 'USD', '{}']);
      await expect(
        db.query(
          `update public.user_profiles set preferences = preferences || '{"currency_format":"EUR"}' where id=$1`,
          [userId]
        )
      ).rejects.toThrow(/BASE_CURRENCY_GUARD: USD to EUR/);
    } finally {
      await db.query('rollback');
    }
  });

  it('MUST-FIND: removing the setting is a change back to EUR, and refused', async () => {
    await change('USD');
    const { error } = await me
      .from('user_profiles')
      .update({ preferences: { date_format: 'DD/MM/YYYY' } })
      .eq('id', userId);
    expect(error?.message).toMatch(/BASE_CURRENCY_GUARD: USD to EUR/);
    await change('EUR');
  });

  it('MUST-FIND: a person cannot delete their profile to get the default back', async () => {
    const { error } = await me.from('user_profiles').delete().eq('id', userId);
    expect(error?.code).toBe('42501');
    expect(await preferences()).toBeDefined();
  });

  it('a missing profile can be created again, with the default currency only', async () => {
    await db.query('delete from public.user_profiles where id=$1', [userId]);
    const usd = await me
      .from('user_profiles')
      .insert({ id: userId, preferences: { currency_format: 'USD' } });
    expect(usd.error?.message).toMatch(REFUSED);
    // What getUserProfile writes when the profile is missing.
    const eur = await me.from('user_profiles').insert({
      id: userId,
      preferences: {
        currency_format: 'EUR',
        date_format: 'MM/DD/YYYY',
        onboarding_completed: false,
      },
    });
    expect(eur.error).toBeNull();
  });

  it('CONTROL: deleting the whole account still removes the profile', async () => {
    const other = `rls-guard-del-${Date.now()}@example.test`;
    const id = await createTestUser(other, PWD);
    await svc.rpc('change_base_currency', { p_user: id, p_to: 'USD', p_rates: {} });
    await deleteTestUser(id);
    const { rows } = await db.query('select 1 from public.user_profiles where id=$1', [id]);
    expect(rows).toHaveLength(0);
  });
});
