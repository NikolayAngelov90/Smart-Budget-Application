/**
 * @jest-environment node
 *
 * WHO SEES A TRANSACTION IN A HOUSEHOLD: the members, for exactly as long as its
 * category is shared with that household (Niki, 2026-12-10).
 *
 * transactions.household_id is written once, when the transaction is saved. The
 * read policy and household_contributions() trusted it alone, so it outlived the
 * sharing: after the owner stopped sharing a category, or deleted it and moved its
 * transactions to a personal one, the household could still read the rows, and
 * their amounts still counted in what each member "contributed".
 *
 * The un-sharing and the deletion below run the app's own code.
 */
import { NextRequest } from 'next/server';
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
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
import { DELETE } from '@/app/api/categories/[id]/route';
import { setCategoryShared } from '@/lib/services/categoryShareService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-hv-${who}-${stamp}@example.test`;
type Id = { id: string };

rlsDescribe('a transaction is visible to the household only while its category is shared', () => {
  let svc: SupabaseClient;
  let owner: SupabaseClient;
  let member: SupabaseClient;
  let restoreEnv: () => void;
  const ids = { owner: '', member: '', stranger: '' };
  let household: string;
  let otherHousehold: string;
  let n = 0;

  const addCategory = async (userId: string, extra: object = {}) =>
    (
      await seedSingle<Id>(
        svc
          .from('categories')
          .insert({
            user_id: userId,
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
  /** A transaction of the owner's, saved while `category` was shared with the household. */
  const addTx = async (category: string, extra: object = {}) =>
    (
      await seedSingle<Id>(
        svc
          .from('transactions')
          .insert({
            user_id: ids.owner,
            category_id: category,
            amount: 40,
            type: 'expense',
            date: '2026-06-04',
            currency: 'EUR',
            household_id: household,
            ...extra,
          })
          .select('id')
          .single(),
        'transaction'
      )
    ).id;
  const sees = async (client: SupabaseClient, id: string) => {
    const { data, error } = await client.from('transactions').select('id').eq('id', id);
    if (error) throw new Error(error.message);
    return data.length === 1;
  };
  /** What the household screen shows the member as the owner's contribution. */
  const ownerContributed = async () => {
    const { data, error } = await member.rpc('household_contributions', {
      p_household_id: household,
    });
    if (error) throw new Error(error.message);
    const rows = data as Array<{ user_id: string; contributed: number }>;
    return Number(rows.find((r) => r.user_id === ids.owner)!.contributed);
  };

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    for (const who of ['owner', 'member', 'stranger'] as const) {
      ids[who] = await createTestUser(email(who), PWD);
    }
    const addHousehold = async (userId: string) =>
      (
        await seedSingle<Id>(
          svc.from('households').insert({ name: 'HV', created_by: userId }).select('id').single(),
          'household'
        )
      ).id;
    household = await addHousehold(ids.owner);
    otherHousehold = await addHousehold(ids.stranger);
    await svc.from('household_members').insert([
      { household_id: household, user_id: ids.owner, role: 'admin' },
      { household_id: household, user_id: ids.member, role: 'member' },
      { household_id: otherHousehold, user_id: ids.stranger, role: 'admin' },
    ]);
    owner = await signInAsTestUser(email('owner'), PWD);
    member = await signInAsTestUser(email('member'), PWD);
    caller = owner;
  });
  afterEach(async () => {
    await svc.from('transactions').delete().in('user_id', [ids.owner, ids.member]);
  });
  afterAll(async () => {
    for (const id of [ids.member, ids.owner, ids.stranger]) if (id) await deleteTestUser(id);
    restoreEnv?.();
  });

  test('CONTROL: while the category is shared, the member sees the row and its amount counts', async () => {
    const id = await addTx(await addCategory(ids.owner, { household_id: household }));
    expect(await sees(member, id)).toBe(true);
    expect(await ownerContributed()).toBe(40);
  });

  test('the owner stops sharing the category: the row and its amount are private again', async () => {
    const category = await addCategory(ids.owner, { household_id: household });
    const id = await addTx(category);
    assertAppPinnedToLocalStack();
    await setCategoryShared(ids.owner, category, false);
    expect(await sees(member, id)).toBe(false);
    expect(await ownerContributed()).toBe(0);
    expect(await sees(owner, id)).toBe(true);

    await setCategoryShared(ids.owner, category, true); // shared again: visible again
    expect(await sees(member, id)).toBe(true);
    expect(await ownerContributed()).toBe(40);
  });

  test('the owner deletes the category and moves its transactions to a personal one', async () => {
    const category = await addCategory(ids.owner, { household_id: household });
    const personal = await addCategory(ids.owner);
    const id = await addTx(category);
    assertAppPinnedToLocalStack();
    const res = await DELETE(
      new NextRequest(`http://localhost/api/categories/${category}`, {
        method: 'DELETE',
        body: JSON.stringify({ reassignTo: personal }),
      }),
      { params: Promise.resolve({ id: category }) }
    );
    expect(res.status).toBe(200);
    expect(await sees(owner, id)).toBe(true); // it moved, it was not lost
    expect(await sees(member, id)).toBe(false);
    expect(await ownerContributed()).toBe(0);
  });

  test('a row cannot be pushed into the household with a personal category', async () => {
    // Straight to the API, with the member's own rights: the write policy allows it.
    const { data, error } = await member
      .from('transactions')
      .insert({
        user_id: ids.member,
        category_id: await addCategory(ids.member),
        amount: 1,
        type: 'expense',
        date: '2026-06-04',
        currency: 'EUR',
        household_id: household,
      })
      .select('id')
      .single();
    expect(error).toBeNull();
    expect(await sees(owner, data!.id)).toBe(false);
  });

  test('the category is now shared with ANOTHER household: neither one sees the old row', async () => {
    const category = await addCategory(ids.owner, { household_id: household });
    const id = await addTx(category);
    await svc.from('categories').update({ household_id: otherHousehold }).eq('id', category);
    const stranger = await signInAsTestUser(email('stranger'), PWD);
    expect(await sees(member, id)).toBe(false);
    expect(await sees(stranger, id)).toBe(false);
    expect(await ownerContributed()).toBe(0);
  });

  test.each([
    ['category_only', 40], // the total is shown, the rows are not (Story 13.4)
    ['private', 0],
  ])('unchanged: a shared category set to %s hides its rows', async (level, contributed) => {
    const category = await addCategory(ids.owner, {
      household_id: household,
      visibility_level: level,
    });
    const id = await addTx(category);
    expect(await sees(member, id)).toBe(false);
    expect(await ownerContributed()).toBe(contributed);
  });

  test('an anonymous read is an empty list, not an error', async () => {
    // A policy's functions are checked for whoever asks: without EXECUTE for anon on
    // private.category_shared_with, this fails with "permission denied for function".
    await addTx(await addCategory(ids.owner, { household_id: household }));
    const anon = createSupabaseClient(
      process.env.RLS_TEST_SUPABASE_URL!,
      process.env.RLS_TEST_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
    const { data, error } = await anon.from('transactions').select('id');
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  test('unchanged: somebody outside the household sees nothing', async () => {
    const id = await addTx(await addCategory(ids.owner, { household_id: household }));
    const stranger = await signInAsTestUser(email('stranger'), PWD);
    expect(await sees(stranger, id)).toBe(false);
  });
});
