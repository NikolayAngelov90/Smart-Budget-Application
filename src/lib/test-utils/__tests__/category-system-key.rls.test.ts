/**
 * @jest-environment node
 *
 * categories.system_key: which categories OUR CODE made (Phase D, part 1; spec
 * spec-default-category-names.md).
 *
 * The contributions, the seeding, the member removal and the account deletion below
 * run the app's own code.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { SYSTEM_CATEGORY_NAMES } from '@/lib/categories/systemCategories';
import { DEFAULT_CATEGORIES } from '@/lib/utils/constants';
import {
  assertAppPinnedToLocalStack,
  createServiceClient,
  createTestUser,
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
import { addContribution } from '@/lib/services/goalService';
import { removeMember } from '@/lib/services/householdMemberService';
import { seedDefaultCategories } from '@/lib/services/seedCategoriesService';
import { deleteUserAccount } from '@/lib/services/settingsService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const GREEN = '#38a169';
type Id = { id: string };
type Category = {
  id: string;
  name: string;
  color: string;
  type: string;
  is_predefined: boolean;
  system_key: string | null;
};

rlsDescribe('categories.system_key', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  const users: string[] = [];
  let n = 0;

  beforeAll(() => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
  });
  afterAll(async () => {
    for (const id of users) await svc.auth.admin.deleteUser(id);
    const { data } = await svc.from('user_profiles').select('id').in('id', users);
    expect(data).toEqual([]);
    restoreEnv?.();
  });

  const person = async () => {
    const email = `rls-key-${++n}-${stamp}@example.test`;
    const id = await createTestUser(email, PWD);
    users.push(id);
    return { id, client: await signInAsTestUser(email, PWD) };
  };
  type Person = Awaited<ReturnType<typeof person>>;

  const categoriesOf = async (userId: string) => {
    const { data, error } = await svc
      .from('categories')
      .select('id, name, color, type, is_predefined, system_key')
      .eq('user_id', userId)
      .order('created_at');
    if (error) throw new Error(error.message);
    return data as Category[];
  };
  const addCategory = async (userId: string, name: string, extra: object = {}) =>
    (
      await seedSingle<Id>(
        svc
          .from('categories')
          .insert({ user_id: userId, name, color: GREEN, type: 'expense', ...extra })
          .select('id')
          .single(),
        'category'
      )
    ).id;
  const household = async (owner: Person, member: Person) => {
    const { id } = await seedSingle<Id>(
      svc.from('households').insert({ name: 'K', created_by: owner.id }).select('id').single(),
      'household'
    );
    await svc.from('household_members').insert([
      { household_id: id, user_id: owner.id, role: 'admin' },
      { household_id: id, user_id: member.id, role: 'member' },
    ]);
    return id;
  };
  /** The app's contribution to a savings goal; returns the category its expense went to. */
  const contribute = async (who: Person) => {
    const { id: goal } = await seedSingle<Id>(
      svc
        .from('goals')
        .insert({ user_id: who.id, name: 'Море', target_amount: 1000 })
        .select('id')
        .single(),
      'goal'
    );
    await addContribution(who.client, who.id, goal, { amount: 10 });
    const { data, error } = await svc
      .from('transactions')
      .select('category_id, goal_contributions!inner(goal_id)')
      .eq('user_id', who.id)
      .eq('goal_contributions.goal_id', goal);
    if (error) throw new Error(error.message);
    expect(data).toHaveLength(1); // the expense was logged, so its category means something
    return data[0]!.category_id as string;
  };

  describe('goal contributions', () => {
    test('a "Savings" the person made before keeps its contributions, and nothing new appears', async () => {
      // Production's only "Savings": our name, our colour, made by a person.
      const who = await person();
      const theirs = await addCategory(who.id, 'Savings');
      expect([await contribute(who), await contribute(who)]).toEqual([theirs, theirs]);
      expect(await categoriesOf(who.id)).toMatchObject([
        { id: theirs, name: 'Savings', system_key: null }, // reused, not claimed as ours
      ]);
    });

    test('with none, one is made and marked, and the next contribution uses it', async () => {
      const who = await person();
      const first = await contribute(who);
      expect(await contribute(who)).toBe(first);
      expect(await categoriesOf(who.id)).toMatchObject([
        { id: first, name: 'Savings', color: GREEN, is_predefined: false, system_key: 'savings' },
      ]);
    });

    test('ours, renamed by the person, keeps receiving them; no second one is made', async () => {
      const who = await person();
      const ours = await contribute(who);
      const { error } = await who.client
        .from('categories')
        .update({ name: 'Пенсия' })
        .eq('id', ours);
      expect(error).toBeNull();
      expect(await contribute(who)).toBe(ours);
      expect(await categoriesOf(who.id)).toHaveLength(1);
    });

    test('ours wins over a "Savings" the person added later', async () => {
      const who = await person();
      const ours = await contribute(who);
      await who.client.from('categories').update({ name: 'Пенсия' }).eq('id', ours);
      await addCategory(who.id, 'Savings');
      expect(await contribute(who)).toBe(ours);
    });

    test('an INCOME category called "Savings" is not it', async () => {
      const who = await person();
      const income = await addCategory(who.id, 'Savings', { type: 'income' });
      expect(await contribute(who)).not.toBe(income);
    });
  });

  describe('the seeding writes the keys', () => {
    const expected = DEFAULT_CATEGORIES.map(({ key, ...c }) => ({
      ...c,
      is_predefined: true,
      system_key: key,
    })).sort((a, b) => a.name.localeCompare(b.name));
    const seeded = async (id: string) =>
      (await categoriesOf(id))
        .map(({ name, color, type, is_predefined, system_key }) => ({
          name,
          color,
          type,
          is_predefined,
          system_key,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

    test('the database function (the first sign-in)', async () => {
      const who = await person();
      const { error } = await who.client.rpc('seed_user_categories', { target_user_id: who.id });
      expect(error).toBeNull();
      expect(await seeded(who.id)).toEqual(expected);
    });

    test("the app's service (onboarding)", async () => {
      const who = await person();
      caller = who.client;
      await seedDefaultCategories(who.id);
      expect(await seeded(who.id)).toEqual(expected);
    });

    test('the names in the code are the names that are written', () => {
      const names = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.key, c.name]));
      expect({ ...names, savings: 'Savings' }).toEqual(SYSTEM_CATEGORY_NAMES);
    });

    test('the database accepts exactly the keys the code knows', async () => {
      const who = await person();
      for (const key of Object.keys(SYSTEM_CATEGORY_NAMES)) {
        await addCategory(who.id, `K ${key}`, { system_key: key });
      }
      const { error } = await svc
        .from('categories')
        .insert({ user_id: who.id, name: 'X', color: GREEN, type: 'expense', system_key: 'x' });
      expect(error?.message).toContain('categories_system_key_known');
    });
  });

  describe("a removed member's shared categories go to the owner", () => {
    const moveToOwner = async (prepare: (owner: Person, member: Person, h: string) => unknown) => {
      const owner = await person();
      const member = await person();
      const h = await household(owner, member);
      await prepare(owner, member, h);
      assertAppPinnedToLocalStack();
      caller = owner.client;
      await removeMember(owner.id, member.id);
      return owner;
    };

    test('a default keeps its key, also when it becomes "Dining 2"', async () => {
      const dining = { system_key: 'dining', is_predefined: true };
      const owner = await moveToOwner(async (o, m, h) => {
        await addCategory(o.id, 'Dining', dining);
        await addCategory(m.id, 'Dining', { ...dining, household_id: h });
      });
      expect(await categoriesOf(owner.id)).toMatchObject([
        { name: 'Dining', system_key: 'dining' },
        { name: 'Dining 2', system_key: 'dining' },
      ]);
    });

    test('a marked Savings never takes over the contributions of an owner who has their own', async () => {
      let theirs = '';
      const owner = await moveToOwner(async (o, m, h) => {
        theirs = await addCategory(o.id, 'Savings');
        await addCategory(m.id, 'Savings', { system_key: 'savings', household_id: h });
      });
      expect(await categoriesOf(owner.id)).toMatchObject([
        { name: 'Savings', system_key: null },
        { name: 'Savings 2', system_key: null },
      ]);
      expect(await contribute(owner)).toBe(theirs);
    });

    test('nor of an owner whose marked one has another name', async () => {
      let theirs = '';
      const owner = await moveToOwner(async (o, m, h) => {
        theirs = await addCategory(o.id, 'Пенсия', { system_key: 'savings' });
        await addCategory(m.id, 'Savings', { system_key: 'savings', household_id: h });
      });
      expect(await contribute(owner)).toBe(theirs);
      expect((await categoriesOf(owner.id)).filter((c) => c.system_key)).toHaveLength(1);
    });

    test("a member's renamed one does not become the owner's savings", async () => {
      const owner = await moveToOwner((_o, m, h) =>
        addCategory(m.id, 'Пенсия', { system_key: 'savings', household_id: h })
      );
      expect(await categoriesOf(owner.id)).toMatchObject([{ name: 'Пенсия', system_key: null }]);
    });

    test('an owner without any gets it as theirs, as before', async () => {
      const owner = await moveToOwner((_o, m, h) =>
        addCategory(m.id, 'Savings', { system_key: 'savings', household_id: h })
      );
      const [moved] = await categoriesOf(owner.id);
      expect(moved).toMatchObject({ name: 'Savings', system_key: 'savings' });
      expect(await contribute(owner)).toBe(moved!.id);
    });
  });

  describe('account deletion gives people copies of the categories they used', () => {
    /** `user` has spent in a category of somebody who now deletes their account. */
    const copyFor = async (name: string, extra: object, own?: [string, object]) => {
      const leaving = await person();
      const user = await person();
      if (own) await addCategory(user.id, ...own);
      const category_id = await addCategory(leaving.id, name, extra);
      await seedSingle(
        svc
          .from('transactions')
          .insert({ user_id: user.id, category_id, amount: 5, type: 'expense', date: '2026-06-04' })
          .select('id')
          .single(),
        'transaction'
      );
      assertAppPinnedToLocalStack();
      await deleteUserAccount(leaving.id);
      return (await categoriesOf(user.id)).at(-1);
    };

    test('the copy of a default keeps its key, and can be renamed', async () => {
      expect(await copyFor('Dining', { system_key: 'dining', is_predefined: true })).toMatchObject({
        name: 'Dining',
        system_key: 'dining',
        is_predefined: false,
      });
    });

    test.each([
      ['nobody has one yet', 'Savings', undefined, 'savings'],
      ['the person has a marked one', 'Savings', ['Пенсия', { system_key: 'savings' }], null],
      ['it was renamed', 'Пенсия', undefined, null],
    ] as Array<[string, string, [string, object] | undefined, string | null]>)(
      'a Savings, %s',
      async (_what, name, own, key) => {
        expect(await copyFor(name, { system_key: 'savings' }, own)).toMatchObject({
          name,
          system_key: key,
        });
      }
    );
  });

  test('the backfill marks only what our code provably made', async () => {
    const sql = readFileSync(
      path.resolve('supabase/migrations/20261211170000_category_system_key.sql'),
      'utf8'
    );
    const backfill = sql.split(/^-- backfill:begin.*$/m)[1]!.split('-- backfill:end')[0]!;
    const [seeded, partly, ours, theirs, recoloured] = await Promise.all(
      Array.from({ length: 5 }, async () => (await person()).id)
    );
    const pg = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await pg.connect();
    const add = async (user: string | undefined, name: string, extra: Record<string, unknown>) => {
      const row: Record<string, unknown> = { user_id: user, name, color: GREEN, ...extra };
      const columns = Object.keys(row);
      const { rows } = await pg.query<Id>(
        `INSERT INTO public.categories (${columns}) VALUES (${columns.map((_, i) => `$${i + 1}`)}) RETURNING id`,
        Object.values(row)
      );
      return rows[0]!.id;
    };
    const contribution = (user: string | undefined, category: string, notes: string, at: string) =>
      pg.query(
        `INSERT INTO public.transactions (user_id, category_id, amount, type, date, notes, created_at)
         VALUES ($1, $2, 10, 'expense', '2026-07-01', $3, $4)`,
        [user, category, notes, at]
      );
    try {
      await pg.query('BEGIN'); // rolled back below: the backfill reads the whole table
      for (const c of DEFAULT_CATEGORIES) {
        const made = { color: c.color, type: c.type, is_predefined: true };
        await add(seeded, c.name, { ...made, created_at: '2026-01-01T10:00:00Z' });
        // Not one seeding: ten of them together, and Gift later.
        const at = c.name === 'Gift' ? '2026-02-01T10:00:00Z' : '2026-01-01T10:00:00Z';
        await add(partly, c.name, { ...made, created_at: at });
      }
      await add(seeded, 'Dining', { type: 'income' }); // a person's own, same name
      const savings = { type: 'expense', created_at: '2026-07-01T10:00:00Z' };
      const a = await add(ours, 'Savings', savings);
      await contribution(ours, a, 'Savings: Море', '2026-07-01T10:00:01Z');
      // Production's: older than its first contribution, though it has one.
      const b = await add(theirs, 'Savings', { ...savings, created_at: '2026-03-01T10:00:00Z' });
      await contribution(theirs, b, 'Savings: Море', '2026-07-01T10:00:01Z');
      const c = await add(recoloured, 'Savings', { ...savings, color: '#000000' });
      await contribution(recoloured, c, 'Savings: Море', '2026-07-01T10:00:01Z');

      await pg.query(backfill);
      const { rows } = await pg.query<{ user_id: string; name: string; system_key: string }>(
        `SELECT user_id, name, system_key FROM public.categories
          WHERE system_key IS NOT NULL AND user_id = ANY($1)`,
        [[seeded, partly, ours, theirs, recoloured]]
      );
      const marked = (id: string | undefined) =>
        rows.filter((r) => r.user_id === id).map((r) => `${r.name}:${r.system_key}`);
      expect(marked(seeded).sort()).toEqual(
        DEFAULT_CATEGORIES.map((d) => `${d.name}:${d.key}`).sort()
      );
      expect(marked(partly)).toEqual([]);
      expect(marked(ours)).toEqual(['Savings:savings']);
      expect(marked(theirs)).toEqual([]);
      expect(marked(recoloured)).toEqual([]);
    } finally {
      await pg.query('ROLLBACK');
      await pg.end();
    }
  });
});
