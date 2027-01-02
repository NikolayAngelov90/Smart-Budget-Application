/**
 * @jest-environment node
 *
 * A PERSON'S OWN EXPENSE WHOSE CATEGORY THEY CAN NO LONGER READ (lib/categories/noCategory.ts).
 *
 * It happens in four ways, each through the real service: the person is removed from the
 * household, the owner stops sharing the category, the owner makes it private, the owner's
 * sharing preset does. In each one the expense stays the person's: it is answered with its amount and
 * date, as "No category", and it counts in every total. (When the owner deletes their
 * account the person gets a copy of the category: nothing goes missing. Tested too.)
 *
 * Real routes, services and policies. Only createClient is replaced, by the signed-in
 * person's client.
 */
import { NextRequest } from 'next/server';
import { startOfWeek } from 'date-fns';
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
import { toLocalISODate } from '@/lib/utils/date';
import { buildTransactionsCsv, type TransactionWithCategory } from '@/lib/services/exportService';
import { categoryName } from '@/lib/categories/categoryName';
import { serverTranslator } from '@/i18n/serverTranslator';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as list } from '@/app/api/transactions/route';
import { DELETE as remove, PUT as edit } from '@/app/api/transactions/[id]/route';
import { PUT as editCategory } from '@/app/api/categories/[id]/route';
import { GET as byCategory } from '@/app/api/dashboard/spending-by-category/route';
import { GET as monthOverMonth } from '@/app/api/dashboard/month-over-month/route';
import { GET as forecast } from '@/app/api/dashboard/budget-forecast/route';
import { getAnnualizedProjections } from '@/lib/services/projectionsService';
import { generateDigestForUser } from '@/lib/services/digestService';
import { removeMember } from '@/lib/services/householdMemberService';
import { setCategoryShared } from '@/lib/services/categoryShareService';
import { applyPreset } from '@/lib/services/householdService';
import { deleteUserAccount } from '@/lib/services/settingsService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
type Id = { id: string };
type Row = Record<string, unknown>;

const today = new Date();
/** The 1st of the month `back` months ago: never in the future. */
const monthStart = (back: number) =>
  toLocalISODate(new Date(today.getFullYear(), today.getMonth() - back, 1));

interface World {
  owner: string;
  ownerEmail: string;
  member: string;
  household: string;
  shared: string;
  own: string;
  /** This month's expense in the shared category, with the note "market". */
  expense: string;
}

/** The category form's „private“, through its route, as the owner. */
async function makePrivate(w: World) {
  const member = caller;
  caller = await signInAsTestUser(w.ownerEmail, PWD);
  const res = await editCategory(
    new NextRequest('http://localhost/api/x', {
      method: 'PUT',
      body: JSON.stringify({ visibility_level: 'private' }),
    }),
    { params: Promise.resolve({ id: w.shared }) }
  );
  caller = member;
  expect(res.status).toBe(200);
}

/** What makes the shared category unreadable for the member. */
const WAYS: [name: string, act: (world: World) => Promise<unknown>][] = [
  ['the person is removed', (w) => removeMember(w.owner, w.member)],
  ['the owner stops sharing it', (w) => setCategoryShared(w.owner, w.shared, false)],
  ['the owner makes it private', makePrivate],
  ["the owner's preset makes it private", (w) => applyPreset(w.owner, 'roommates')],
];

rlsDescribe('an expense whose category the person cannot read', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  const people: string[] = [];

  beforeAll(() => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    assertAppPinnedToLocalStack();
    svc = createServiceClient();
  });
  afterAll(async () => {
    for (const id of people) await deleteTestUser(id).catch(() => undefined);
    restoreEnv?.();
  });

  /** A household of two; the member spent in the owner's shared category and in their own. */
  async function seed(tag: string): Promise<World> {
    const email = (who: string) => `rls-nocat-${tag}-${who}-${Date.now()}@example.test`;
    const memberEmail = email('m');
    const ownerEmail = email('o');
    const [owner, member] = await Promise.all([
      createTestUser(ownerEmail, PWD),
      createTestUser(memberEmail, PWD),
    ]);
    people.push(member, owner);
    const add = async (table: string, row: Row) =>
      (await seedSingle<Id>(svc.from(table).insert(row).select('id').single(), table)).id;
    const household = await add('households', { name: 'NC', created_by: owner });
    for (const [user_id, role] of [
      [owner, 'admin'],
      [member, 'member'],
    ])
      await add('household_members', { household_id: household, user_id, role });
    const category = (user_id: string, name: string, extra: Row = {}) =>
      add('categories', { user_id, name, color: '#48bb78', type: 'expense', ...extra });
    const shared = await category(owner, 'Shared food', { household_id: household });
    const own = await category(member, 'Own coffee');
    const spend = (category_id: string, back: number, amount: number, notes: string | null) => ({
      user_id: member,
      category_id,
      amount,
      type: 'expense',
      date: monthStart(back),
      currency: 'EUR',
      notes,
      household_id: category_id === shared ? household : null,
    });
    await add('transactions', spend(own, 0, 40, null));
    await add('transactions', spend(shared, 1, 100, null));
    const expense = await add('transactions', spend(shared, 0, 300, 'market'));
    caller = await signInAsTestUser(memberEmail, PWD);
    return { owner, ownerEmail, member, household, shared, own, expense };
  }

  const get = (path: string) =>
    new NextRequest(`http://localhost${path}`, { headers: { cookie: 'NEXT_LOCALE=en' } });
  const rows = async (query = ''): Promise<(Row & { id: string; amount: number })[]> => {
    const res = await list(get(`/api/transactions?${query}`));
    expect(res.status).toBe(200);
    return (await res.json()).data;
  };
  const day = `today=${toLocalISODate(today)}`;

  describe.each(WAYS)('%s', (way, act) => {
    let world: World;
    beforeAll(async () => {
      world = await seed(String(WAYS.findIndex(([name]) => name === way)));
      // CONTROL: before it, the category is there.
      expect((await rows()).map((r) => (r.category as Row | null)?.name).sort()).toEqual([
        'Own coffee',
        'Shared food',
        'Shared food',
      ]);
      await act(world);
    });

    test('the list has it with its amount and date, and no category', async () => {
      const all = await rows();
      expect(all).toHaveLength(3);
      expect(all.find((r) => r.id === world.expense)).toMatchObject({
        amount: 300,
        date: monthStart(0),
        category: null,
        // The id stays: the form sends it back with an edit that keeps the category.
        category_id: world.shared,
      });
      expect(JSON.stringify(all)).not.toContain('Shared food');
    });

    test('the filter and the search for "No category" find exactly those', async () => {
      expect((await rows('category=none')).map((r) => r.amount).sort()).toEqual([100, 300]);
      expect((await rows('search=No%20category')).map((r) => r.amount).sort()).toEqual([100, 300]);
      expect((await rows('search=coffee')).map((r) => r.amount)).toEqual([40]);
      expect((await rows('search=market')).map((r) => r.amount)).toEqual([300]);
      expect((await rows(`category=${world.own}`)).map((r) => r.amount)).toEqual([40]);
    });

    test('the category chart: one "no category" slice, and the total counts it', async () => {
      const body = await (await byCategory(get(`/api/x?${day}`))).json();
      expect(body.total).toBe(340);
      expect(body.categories.map((c: Row) => [c.category_id, c.category_name, c.total])).toEqual([
        ['none', null, 300],
        [world.own, 'Own coffee', 40],
      ]);
    });

    test('month over month compares it', async () => {
      const { changes } = await (await monthOverMonth(get('/api/x'))).json();
      expect(changes).toContainEqual(
        expect.objectContaining({
          categoryId: 'none',
          categoryName: null,
          currentAmount: 300,
          previousAmount: 100,
        })
      );
    });

    test('the forecast counts it', async () => {
      const { forecasts } = await (await forecast(get(`/api/x?${day}`))).json();
      const spent = forecasts.map((f: Row) => [f.category_id, f.category_name, f.spent_so_far]);
      expect(spent).toContainEqual(['none', null, 300]);
      expect(spent).toContainEqual([world.own, 'Own coffee', 40]);
      expect(spent).toHaveLength(2);
    });

    test('the yearly projection counts it', async () => {
      const { projections } = await getAnnualizedProjections(caller, world.member, 'EUR');
      expect(projections.map((p) => [p.category_id, p.category_name, p.annual_projection])).toEqual(
        [['none', null, 1200]]
      );
    });

    test('the weekly digest counts it and does not name it', async () => {
      // Written by the cron with the service role, which the policies do not stop.
      const week = startOfWeek(today.getDate() === 1 ? today : new Date(`${monthStart(0)}T12:00`), {
        weekStartsOn: 1,
      });
      expect(await generateDigestForUser(world.member, week, 'EUR')).toBe('written');
      const { data } = await svc
        .from('weekly_digests')
        .select('total_spending, top_categories, actionable_highlight')
        .eq('user_id', world.member)
        .single();
      expect(data).toMatchObject({
        total_spending: 340,
        top_categories: [
          { category_id: 'none', name: null, total: 300 },
          { category_id: world.own, name: 'Own coffee', total: 40 },
        ],
      });
      expect(JSON.stringify(data)).not.toContain('Shared food');
    });

    test('the CSV has it as "No category"', async () => {
      const csv = await buildTransactionsCsv(
        (await rows('all=true')) as unknown as TransactionWithCategory[],
        undefined,
        'EUR',
        'en',
        (key) => serverTranslator('en')(`exports.${key}`)
      );
      expect(
        csv.split('\n').filter((line) => line.includes(categoryName(null, 'en')))
      ).toHaveLength(2);
    });

    test('editing it works: the amount alone, then to an own category; then deleting', async () => {
      const params = { params: Promise.resolve({ id: world.expense }) };
      const put = (body: Row) =>
        edit(
          new NextRequest('http://localhost/api/x', { method: 'PUT', body: JSON.stringify(body) }),
          params
        );
      const form = { type: 'expense', date: monthStart(0), notes: 'market', currency: 'EUR' };
      const kept = await put({ ...form, amount: 310, category_id: world.shared });
      expect(kept.status).toBe(200);
      expect((await kept.json()).data).toMatchObject({ amount: 310, category: null });
      // In the household still, or out of it with the edit: what somebody writes after they
      // left is not for the people they left. The base amount follows the edit.
      const left = way === 'the person is removed';
      const { data: stored } = await svc
        .from('transactions')
        .select('household_id, category_id, base_amount, household_amount')
        .eq('id', world.expense)
        .single();
      expect(stored).toEqual({
        household_id: left ? null : world.household,
        category_id: world.shared,
        base_amount: 310,
        household_amount: left ? null : 310,
      });

      const moved = await put({ ...form, amount: 310, category_id: world.own });
      expect(moved.status).toBe(200);
      expect((await moved.json()).data).toMatchObject({ category: { name: 'Own coffee' } });
      expect((await rows('category=none')).map((r) => r.amount)).toEqual([100]);

      // The other direction stays closed: what the person cannot read they cannot use.
      const back = await put({ ...form, amount: 310, category_id: world.shared });
      expect(back.status).toBe(400);

      const other = (await rows('category=none'))[0]!.id;
      const deleted = await remove(new NextRequest('http://localhost/api/x'), {
        params: Promise.resolve({ id: other }),
      });
      expect(deleted.status).toBe(200);
      expect(await rows('category=none')).toEqual([]);
    });
  });

  test('the owner deletes their account: the person keeps a category of their own', async () => {
    const world = await seed('del');
    expect(await deleteUserAccount(world.owner)).toBe(true);
    const all = await rows();
    expect(all).toHaveLength(3);
    expect(all.map((r) => (r.category as Row | null)?.name).sort()).toEqual([
      'Own coffee',
      'Shared food',
      'Shared food',
    ]);
    expect(await rows('category=none')).toEqual([]);
  });

  test('the person is removed: a category of their own that they shared goes, its expenses stay', async () => {
    const world = await seed('ownshared');
    await setCategoryShared(world.member, world.own, true);
    await removeMember(world.owner, world.member);
    const all = await rows('category=none');
    expect(all.map((r) => r.amount).sort()).toEqual([100, 300, 40]);
  });

  test('after a removal the others see the old expense until it is edited, and never the edit', async () => {
    const world = await seed('after');
    await removeMember(world.owner, world.member);
    const member = caller;
    const owner = await signInAsTestUser(world.ownerEmail, PWD);
    const seen = async () =>
      (await owner.from('transactions').select('amount, notes').eq('user_id', world.member)).data;
    expect(await seen()).toEqual(
      expect.arrayContaining([
        { amount: 300, notes: 'market' },
        { amount: 100, notes: null },
      ])
    );
    caller = member;
    const res = await edit(
      new NextRequest('http://localhost/api/x', {
        method: 'PUT',
        body: JSON.stringify({ amount: 310, notes: 'my secret' }),
      }),
      { params: Promise.resolve({ id: world.expense }) }
    );
    expect(res.status).toBe(200);
    expect(await seen()).toEqual([{ amount: 100, notes: null }]);
  });

  test("another person's edit of the row changes nothing", async () => {
    const world = await seed('edit');
    await removeMember(world.owner, world.member);
    caller = await signInAsTestUser(world.ownerEmail, PWD);
    const res = await edit(
      new NextRequest('http://localhost/api/x', {
        method: 'PUT',
        body: JSON.stringify({ amount: 1 }),
      }),
      { params: Promise.resolve({ id: world.expense }) }
    );
    expect(res.status).toBe(500);
    const { data } = await svc
      .from('transactions')
      .select('amount')
      .eq('id', world.expense)
      .single();
    expect(data).toEqual({ amount: 300 });
  });

  test('the digest asks exactly what the policy asks', async () => {
    const world = await seed('policy');
    const week = startOfWeek(new Date(`${monthStart(0)}T12:00`), { weekStartsOn: 1 });
    for (const visibility_level of ['shared', 'category_only', 'private']) {
      await seedSingle(
        svc
          .from('categories')
          .update({ visibility_level })
          .eq('id', world.shared)
          .select('id')
          .single(),
        'categories'
      );
      const { data: read } = await caller.from('categories').select('id').eq('id', world.shared);
      expect(await generateDigestForUser(world.member, week, 'EUR')).toBe('written');
      const { data } = await svc
        .from('weekly_digests')
        .select('top_categories')
        .eq('user_id', world.member)
        .single();
      const named = (data!.top_categories as Row[]).some((c) => c.name === 'Shared food');
      expect([visibility_level, named]).toEqual([visibility_level, read!.length === 1]);
    }
  });
});
