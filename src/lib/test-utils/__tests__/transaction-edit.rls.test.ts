/**
 * @jest-environment node
 *
 * Editing a transaction in a household, through the REAL route and the REAL
 * database policies (Niki, 2026-12-10).
 *
 * The edit route looked up the category among the caller's OWN categories, so a
 * member could not edit their own transaction in a shared category somebody else
 * created. It also never moved the transaction's household_id when the category
 * changed, and that column is what shows a transaction to the household.
 *
 * Only createClient is replaced, by the signed-in member's client: every read and
 * write below goes through that member's policies.
 */
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  rlsDescribe,
  createServiceClient,
  createTestUser,
  deleteTestUser,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => caller }));
// The ECB conversion after a write is its own seam, tested on the real stack in
// currency-save-path.rls.test.ts; this suite is about the category check.
jest.mock('@/lib/services/transactionConversion', () => ({
  convertAfterWrite: jest.fn().mockResolvedValue('converted'),
}));

/* eslint-disable import/first */
import { PUT } from '@/app/api/transactions/[id]/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-te-${who}-${stamp}@example.test`;

rlsDescribe('editing a transaction in a household, through the real route', () => {
  // Created in beforeAll: a skipped describe still runs its body, without credentials.
  let svc: SupabaseClient;
  const ids: Record<'owner' | 'member' | 'outsider', string> = {
    owner: '',
    member: '',
    outsider: '',
  };
  let member: SupabaseClient;
  let owner: SupabaseClient;
  let householdId: string;
  let allowanceId: string;
  const cat: Record<string, string> = {};

  const addCategory = async (key: string, userId: string, extra: object = {}) => {
    const row = await seedSingle<{ id: string }>(
      svc
        .from('categories')
        .insert({ user_id: userId, name: key, color: '#48bb78', type: 'expense', ...extra })
        .select('id')
        .single(),
      `category ${key}`
    );
    cat[key] = row.id;
  };

  /** A transaction of the member's. `household` is set the way the create route sets it. */
  const addTx = async (category: string, extra: object = {}): Promise<string> =>
    (
      await seedSingle<{ id: string }>(
        svc
          .from('transactions')
          .insert({
            user_id: ids.member,
            category_id: cat[category],
            amount: 10,
            type: 'expense',
            date: '2026-06-04',
            currency: 'EUR',
            ...extra,
          })
          .select('id')
          .single(),
        `transaction in ${category}`
      )
    ).id;

  /** What the edit form sends: every field, changed or not. */
  async function edit(id: string, category: string, extra: object = {}) {
    const res = await PUT(
      new NextRequest(`http://localhost/api/transactions/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          amount: 25,
          type: 'expense',
          category_id: cat[category],
          date: '2026-06-05',
          notes: 'edited',
          currency: 'EUR',
          ...extra,
        }),
      }),
      { params: Promise.resolve({ id }) }
    );
    const { code } = await res.json();
    return code === undefined ? res.status : `${res.status} ${code}`;
  }
  const stored = async (id: string) =>
    (
      await svc
        .from('transactions')
        .select('amount, category_id, household_id')
        .eq('id', id)
        .single()
    ).data;
  const ownerSees = async (id: string) =>
    ((await owner.from('transactions').select('id').eq('id', id)).data ?? []).length === 1;

  beforeAll(async () => {
    svc = createServiceClient();
    ids.owner = await createTestUser(email('owner'), PWD);
    ids.member = await createTestUser(email('member'), PWD);
    ids.outsider = await createTestUser(email('outsider'), PWD);
    const household = await seedSingle<{ id: string }>(
      svc.from('households').insert({ name: 'TE', created_by: ids.owner }).select('id').single(),
      'household'
    );
    householdId = household.id;
    await svc.from('household_members').insert([
      { household_id: householdId, user_id: ids.owner, role: 'admin' },
      { household_id: householdId, user_id: ids.member, role: 'member' },
    ]);
    await addCategory('Shared by owner', ids.owner, { household_id: householdId });
    await addCategory('Also shared', ids.owner, { household_id: householdId });
    await addCategory('Owner personal', ids.owner);
    await addCategory('Member personal', ids.member);
    await addCategory('Outsider personal', ids.outsider);
    const allowance = await seedSingle<{ id: string }>(
      svc
        .from('personal_allowances')
        .insert({
          user_id: ids.member,
          household_id: householdId,
          monthly_amount: 100,
          currency: 'EUR',
        })
        .select('id')
        .single(),
      'allowance'
    );
    allowanceId = allowance.id;
    member = await signInAsTestUser(email('member'), PWD);
    owner = await signInAsTestUser(email('owner'), PWD);
    caller = member;
  });

  afterAll(async () => {
    // The member first: their transactions hold the owner's shared categories.
    for (const id of [ids.member, ids.owner, ids.outsider]) if (id) await deleteTestUser(id);
  });

  test('CONTROL: a member edits their transaction in their own category', async () => {
    const id = await addTx('Member personal');
    expect(await edit(id, 'Member personal')).toBe(200);
    expect(await stored(id)).toMatchObject({ amount: 25, household_id: null });
  });

  test('THE BUG: a member edits their own transaction in a category somebody else shared', async () => {
    const id = await addTx('Shared by owner', { household_id: householdId });
    expect(await edit(id, 'Shared by owner')).toBe(200);
    expect(await stored(id)).toMatchObject({ amount: 25, household_id: householdId });
  });

  test('moving it to another shared category works, and the household still sees it', async () => {
    const id = await addTx('Shared by owner', { household_id: householdId });
    expect(await edit(id, 'Also shared')).toBe(200);
    expect(await stored(id)).toMatchObject({ category_id: cat['Also shared'] });
    expect(await ownerSees(id)).toBe(true);
  });

  test('PRIVACY: moved from a shared category to a personal one, the household no longer sees it', async () => {
    const id = await addTx('Shared by owner', { household_id: householdId });
    expect(await ownerSees(id)).toBe(true); // CONTROL: it was visible before
    expect(await edit(id, 'Member personal')).toBe(200);
    expect(await ownerSees(id)).toBe(false);
    expect(await stored(id)).toMatchObject({ household_id: null });
  });

  test('moved from a personal category to a shared one, the household sees it', async () => {
    const id = await addTx('Member personal');
    expect(await ownerSees(id)).toBe(false);
    expect(await edit(id, 'Shared by owner')).toBe(200);
    expect(await ownerSees(id)).toBe(true);
  });

  test('a transaction older than the sharing stays private when its category does not change', async () => {
    const id = await addTx('Shared by owner'); // household_id null: written before it was shared
    expect(await edit(id, 'Shared by owner')).toBe(200);
    expect(await ownerSees(id)).toBe(false);
  });

  test('allowance spending cannot be moved into a shared category (the create route refuses it too)', async () => {
    const id = await addTx('Member personal', { allowance_id: allowanceId });
    expect(await edit(id, 'Shared by owner')).toBe('400 ALLOWANCE_NOT_ALLOWED');
    expect(await stored(id)).toMatchObject({ amount: 10, category_id: cat['Member personal'] });
    expect(await ownerSees(id)).toBe(false);
  });

  test.each(['Owner personal', 'Outsider personal'])(
    'still refused: a category the member cannot see (%s)',
    async (category) => {
      const id = await addTx('Member personal');
      expect(await edit(id, category)).toBe('400 CATEGORY_NOT_FOUND');
      expect(await stored(id)).toMatchObject({ amount: 10, category_id: cat['Member personal'] });
    }
  );

  test("still refused: somebody else's transaction in a shared category", async () => {
    const id = await addTx('Shared by owner', { user_id: ids.owner, household_id: householdId });
    expect(await edit(id, 'Shared by owner')).toBe('404 TRANSACTION_NOT_FOUND');
    expect(await stored(id)).toMatchObject({ amount: 10 });
  });
});
