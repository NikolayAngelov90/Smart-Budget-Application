/**
 * @jest-environment node
 *
 * 17-7: WHAT ONE MEMBER SEES OF ANOTHER'S DATA on the household pages. Story 17-7 only moved
 * blocks between pages (the hub, /household/spending), so this must stay what it was. Every read
 * those pages make goes through the real routes here, as each person, against the real policies;
 * the payloads are written out in full, so a field that starts to leak fails the test.
 * The same file passes on the commit before the story (287f909); the record has both runs.
 *
 * The owner's secrets: a private category, a transaction note, single amounts of a totals-only
 * category, the allowance, and the chosen transparency preset.
 */
import { startOfMonth } from 'date-fns';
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
import { GET as allowance } from '@/app/api/allowance/route';
import { GET as household } from '@/app/api/households/route';
import { GET as totals } from '@/app/api/households/category-totals/route';
import { GET as contributions } from '@/app/api/households/contributions/route';
import { GET as goals } from '@/app/api/households/goals/route';
import { GET as insights } from '@/app/api/households/insights/route';
import { GET as members } from '@/app/api/households/members/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-hub-${who}-${stamp}@example.test`;
const READS = { household, members, totals, insights, contributions, goals, allowance };
type Who = 'owner' | 'member' | 'stranger';
type Id = { id: string };

rlsDescribe('17-7: what each person gets on the household pages', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  let home = '';
  const ids: Record<Who, string> = { owner: '', member: '', stranger: '' };
  const clients = {} as Record<Who, SupabaseClient>;
  const categories = { shared: '', totalsOnly: '', secret: '' };
  let goal = '';

  const row = async (table: string, values: object) =>
    (
      await seedSingle<Id>(
        svc.from(table).insert(values).select('id').single() as never,
        `a row of ${table}`
      )
    ).id;
  /** Every read of the household pages, as `who`: { household: {...}, members: [...], … }. */
  const everything = async (who: Who) => {
    caller = clients[who];
    const out: Record<string, { status: number; body: Record<string, unknown> }> = {};
    for (const [name, read] of Object.entries(READS)) {
      const response = await read();
      out[name] = { status: response.status, body: await response.json() };
    }
    return out;
  };

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    for (const who of ['owner', 'member', 'stranger'] as const) {
      ids[who] = await createTestUser(email(who), PWD);
      clients[who] = await signInAsTestUser(email(who), PWD);
    }
    home = await row('households', { name: 'Hub', created_by: ids.owner });
    await row('household_members', {
      household_id: home,
      user_id: ids.owner,
      role: 'admin',
      preset: 'roommates',
      contribution_percentage: 60,
    });
    await row('household_members', {
      household_id: home,
      user_id: ids.member,
      role: 'member',
      contribution_percentage: 40,
    });
    const category = (name: string, extra: object) =>
      row('categories', { user_id: ids.owner, name, type: 'expense', color: '#dd6b20', ...extra });
    categories.shared = await category('Groceries', {
      household_id: home,
      visibility_level: 'shared',
    });
    categories.totalsOnly = await category('Gifts', {
      household_id: home,
      visibility_level: 'category_only',
    });
    categories.secret = await category('SecretCategory', {});
    const today = toLocalISODate(startOfMonth(new Date()));
    const spend = (category_id: string, amount: number, notes: string, household_id?: string) =>
      row('transactions', {
        user_id: ids.owner,
        category_id,
        household_id: household_id ?? null,
        type: 'expense',
        date: today,
        amount,
        currency: 'EUR',
        notes,
      });
    await spend(categories.shared, 40, 'SecretNote', home);
    await spend(categories.totalsOnly, 31.17, 'SecretNote', home);
    await spend(categories.totalsOnly, 22.83, 'SecretNote', home);
    await spend(categories.secret, 777.77, 'SecretNote');
    await row('personal_allowances', {
      user_id: ids.owner,
      household_id: home,
      monthly_amount: 151.51,
    });
    goal = await row('goals', {
      user_id: ids.owner,
      name: 'Fridge',
      target_amount: 900,
      current_amount: 0,
      household_id: home,
    });
  }, 60_000);

  afterAll(async () => {
    // The household goes first: a member's rows in the owner's category would block the owner.
    if (home) await svc.from('households').delete().eq('id', home);
    for (const id of Object.values(ids)) if (id) await deleteTestUser(id);
    restoreEnv?.();
  }, 60_000);

  it('the member: the shared facts in full, and nothing else of the owner', async () => {
    const seen = await everything('member');
    for (const { status } of Object.values(seen)) expect(status).toBe(200);

    expect(seen.household!.body.data).toMatchObject({ id: home, name: 'Hub', role: 'member' });
    // The member's OWN preset (none), not the owner's.
    expect((seen.household!.body.data as { preset: unknown }).preset).toBeNull();
    expect(seen.members!.body.data).toHaveLength(2);
    expect(
      (seen.members!.body.data as Record<string, unknown>[]).map((m) => Object.keys(m).sort())
    ).toEqual(Array(2).fill(['email', 'isSelf', 'joined_at', 'role', 'user_id']));

    const rows = seen.totals!.body.data as Record<string, unknown>[];
    expect(
      rows
        .map(
          (r): Record<string, unknown> => ({
            ...r,
            category_id: undefined,
            category_key: undefined,
          })
        )
        .sort((a, b) => String(a.category_name).localeCompare(String(b.category_name)))
    ).toEqual([
      {
        category_name: 'Gifts',
        visibility_level: 'category_only',
        total: 54,
        currency: 'EUR',
        pending_count: 0,
        isOwn: false,
      },
      {
        category_name: 'Groceries',
        visibility_level: 'shared',
        total: 40,
        currency: 'EUR',
        pending_count: 0,
        isOwn: false,
      },
    ]);

    // Goals: the shared one. Allowance: the member has none, and is not told of the owner's.
    expect((seen.goals!.body.data as { goal: { id: string } }[]).map((g) => g.goal.id)).toEqual([
      goal,
    ]);
    expect((seen.allowance!.body.data as { allowance: unknown }).allowance).toBeNull();

    const text = JSON.stringify(seen);
    for (const secret of [
      'SecretCategory',
      'SecretNote',
      categories.secret,
      '777.77',
      '31.17',
      '22.83',
      '151.51',
      'roommates',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('MUST-FIND: the owner does get the allowance and the preset, so the search above can fail', async () => {
    const text = JSON.stringify(await everything('owner'));
    expect(text).toContain('151.51');
    expect(text).toContain('roommates');
  });

  it('someone in no household: nothing of it at all', async () => {
    const seen = await everything('stranger');
    expect(seen.household!.body.data).toBeNull();
    const text = JSON.stringify(seen);
    for (const secret of [home, 'Hub', 'Groceries', 'Gifts', 'Fridge', ids.owner, email('owner')]) {
      expect(text).not.toContain(secret);
    }
  });
});
