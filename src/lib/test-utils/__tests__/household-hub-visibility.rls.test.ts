/**
 * @jest-environment node
 *
 * 17-7: WHAT ONE PERSON SEES OF ANOTHER'S DATA on the household pages. Story 17-7 only moved
 * blocks between pages (the hub, /household/spending), so this must stay what it was. Every read
 * those pages make goes through the real routes here, as each person, against the real policies.
 * Each answer is compared WHOLE, with ids, addresses and times written as names, so a new field or
 * a wider read fails the test. The same file passes on the commit before the story (287f909); the
 * record has both runs.
 *
 * Two people share a household. Each has secrets the other must not get: a PRIVATE category that
 * belongs to the household (what the „Съквартиранти“ preset makes of one), its spending, a
 * transaction's note, an allowance, a chosen preset and a personal goal; the owner also has the
 * single amounts of a totals-only category. Three more are outside: in no household, invited, and
 * the admin of ANOTHER household.
 */
import { startOfMonth, subMonths } from 'date-fns';
import { NextRequest } from 'next/server';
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
import { GET as invitations } from '@/app/api/invitations/route';
import { GET as myInvitations } from '@/app/api/invitations/mine/route';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-hub-${who}-${stamp}@example.test`;
const READS: Record<string, (request: NextRequest) => Promise<Response>> = {
  household,
  members,
  totals,
  insights,
  contributions,
  goals,
  allowance,
  invitations,
  myInvitations,
};
const PEOPLE = ['owner', 'member', 'stranger', 'invited', 'neighbour'] as const;
type Who = (typeof PEOPLE)[number];
type Id = { id: string };

/** What only its owner may get. Ids are in the answers by these names. */
const OWNER_SECRETS = [
  'OwnerSecret',
  'OWNER-PRIVATE-CATEGORY',
  'OwnerNote',
  '777.77',
  '31.17',
  '22.83',
  '151.51',
  'roommates',
  'OwnerDream',
];
const MEMBER_SECRETS = [
  'MemberSecret',
  'MEMBER-PRIVATE-CATEGORY',
  'MemberNote',
  '333.33',
  '62.62',
  'partners',
  'MemberDream',
];

/** Lists in a fixed order (the database promises none), numbers to 4 decimals. */
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sorted).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sorted(v)]));
  }
  return typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value;
};

rlsDescribe('17-7: what each person gets on the household pages', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  let home = '';
  let otherHome = '';
  const ids = {} as Record<Who, string>;
  const clients = {} as Record<Who, SupabaseClient>;
  /** id, address or token -> the name it has in the comparisons. */
  const names = new Map<string, string>();

  const row = async (table: string, name: string, values: object) => {
    const { id } = await seedSingle<Id>(
      svc.from(table).insert(values).select('id').single() as never,
      `${name} in ${table}`
    );
    names.set(id, name);
    return id;
  };
  /** JSON with every known id as its name, every time as WHEN (one can hold "31.17"), no origin. */
  const named = (value: unknown) => {
    let text = JSON.stringify(value)
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/g, 'WHEN')
      .replace(/https?:\/\/[^/"]+(?=\/join)/g, '');
    for (const [id, name] of names) text = text.replaceAll(id, name);
    return text;
  };
  /** Every read of the household pages, as `who`: { household: [200, {...}], … }. */
  const everything = async (who: Who) => {
    caller = clients[who];
    const out: Record<string, unknown> = {};
    for (const [name, read] of Object.entries(READS)) {
      const response = await read(new NextRequest(`http://localhost/api/${name}`));
      out[name] = [response.status, await response.json()];
    }
    return sorted(JSON.parse(named(out))) as Record<string, unknown>;
  };
  /** The person's own rows, read straight from the tables through the policies. */
  const ownRows = async (who: Who) => {
    const out = [];
    for (const table of ['transactions', 'categories', 'goals', 'personal_allowances']) {
      const { data, error } = await clients[who].from(table).select('*').eq('user_id', ids[who]);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(data);
    }
    return named(out);
  };

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    for (const who of PEOPLE) {
      ids[who] = await createTestUser(email(who), PWD);
      clients[who] = await signInAsTestUser(email(who), PWD);
      names.set(ids[who], who.toUpperCase());
      names.set(email(who), `${who}@`);
    }
    home = await row('households', 'HOME', { name: 'Hub', created_by: ids.owner });
    otherHome = await row('households', 'OTHER-HOME', { name: 'Next', created_by: ids.neighbour });
    for (const [who, household_id, role, preset, share] of [
      ['owner', home, 'admin', 'roommates', 60],
      ['member', home, 'member', 'partners', 40],
      ['neighbour', otherHome, 'admin', null, null],
    ] as const) {
      await row('household_members', `${who}-membership`, {
        household_id,
        user_id: ids[who],
        role,
        preset,
        contribution_percentage: share,
      });
    }

    const category = (who: Who, name: string, as: string, visibility_level: string) =>
      row('categories', as, {
        user_id: ids[who],
        name,
        type: 'expense',
        color: '#dd6b20',
        household_id: home,
        visibility_level,
      });
    const groceries = await category('owner', 'Groceries', 'GROCERIES', 'shared');
    const gifts = await category('owner', 'Gifts', 'GIFTS', 'category_only');
    const secret = await category('owner', 'OwnerSecret', 'OWNER-PRIVATE-CATEGORY', 'private');
    const hers = await category('member', 'MemberSecret', 'MEMBER-PRIVATE-CATEGORY', 'private');
    const spend = (who: Who, category_id: string, amount: number, monthsAgo = 0) =>
      row('transactions', `a transaction of ${who}`, {
        user_id: ids[who],
        category_id,
        household_id: home,
        type: 'expense',
        // The 1st: inside the insights' "same days of last month" on every day of a month.
        date: toLocalISODate(startOfMonth(subMonths(new Date(), monthsAgo))),
        amount,
        currency: 'EUR',
        notes: who === 'owner' ? 'OwnerNote' : 'MemberNote',
      });
    await spend('owner', groceries, 40);
    await spend('owner', groceries, 100, 1); // with the next one: an insight, 60% less
    await spend('owner', groceries, 100, 2);
    await spend('owner', gifts, 31.17);
    await spend('owner', gifts, 22.83);
    await spend('owner', secret, 777.77);
    await spend('member', hers, 333.33);

    for (const [who, monthly_amount, dream] of [
      ['owner', 151.51, 'OwnerDream'],
      ['member', 62.62, 'MemberDream'],
    ] as const) {
      await row('personal_allowances', `${who}-allowance`, {
        user_id: ids[who],
        household_id: home,
        monthly_amount,
      });
      await row('goals', `${who}-goal`, {
        user_id: ids[who],
        name: dream,
        target_amount: 500,
        current_amount: 0,
      });
    }
    await row('goals', 'SHARED-GOAL', {
      user_id: ids.owner,
      name: 'Fridge',
      target_amount: 900,
      current_amount: 0,
      household_id: home,
    });
    const token = crypto.randomUUID();
    names.set(token, 'TOKEN');
    await row('household_invitations', 'INVITATION', {
      household_id: home,
      email: email('invited'),
      token,
      invited_by: ids.owner,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
  }, 60_000);

  afterAll(async () => {
    // The households go first: a member's rows in the owner's category would block the owner.
    for (const id of [home, otherHome]) {
      if (id) await svc.from('households').delete().eq('id', id);
    }
    for (const id of Object.values(ids)) if (id) await deleteTestUser(id);
    restoreEnv?.();
  }, 60_000);

  const ok = (data: unknown, more: object = {}) => [200, { data, ...more }];
  const REFUSED = [403, { error: { message: 'Only a household admin can manage invitations' } }];
  const noAllowance = { allowance: null, spent: 0, remaining: null, pendingCount: 0 };

  /** All of it, for one of the two people: the same facts, and their own row marked as theirs. */
  const expected = (who: 'owner' | 'member') => {
    const isOwn = who === 'owner';
    const mine = isOwn ? 151.51 : 62.62;
    const total = (category_id: string, category_name: string, level: string, amount: number) => ({
      category_id,
      category_name,
      visibility_level: level,
      total: amount,
      currency: 'EUR',
      pending_count: 0,
      category_key: null,
      isOwn,
    });
    return {
      household: ok({
        id: 'HOME',
        name: 'Hub',
        created_at: 'WHEN',
        created_by: 'OWNER',
        updated_at: 'WHEN',
        role: isOwn ? 'admin' : 'member',
        preset: isOwn ? 'roommates' : 'partners',
      }),
      members: ok([
        { user_id: 'OWNER', email: 'owner@', role: 'admin', joined_at: 'WHEN', isSelf: isOwn },
        { user_id: 'MEMBER', email: 'member@', role: 'member', joined_at: 'WHEN', isSelf: !isOwn },
      ]),
      totals: ok(
        [
          total('GROCERIES', 'Groceries', 'shared', 40),
          total('GIFTS', 'Gifts', 'category_only', 54),
        ],
        { baseCurrency: 'EUR', pendingCount: 0 }
      ),
      insights: ok([
        {
          type: 'household_category_change',
          metadata: {
            category_id: 'GROCERIES',
            category_name: 'Groceries',
            current_amount: 40,
            previous_amount: 100,
            currency: 'EUR',
            percent_change: -60,
            category_key: null,
            isOwn,
          },
        },
      ]),
      // 40 + 100 + 100 + 54: nothing of the private categories.
      contributions: ok({
        total: 294,
        splits: [
          {
            user_id: 'OWNER',
            email: 'owner@',
            percentage: 60,
            contributed: 294,
            fairShare: 176.4,
            progress: 1.6667,
            isSelf: isOwn,
          },
          {
            user_id: 'MEMBER',
            email: 'member@',
            percentage: 40,
            contributed: 0,
            fairShare: 117.6,
            progress: 0,
            isSelf: !isOwn,
          },
        ],
        baseCurrency: 'EUR',
        pendingCount: 0,
      }),
      goals: ok([
        {
          goal: {
            id: 'SHARED-GOAL',
            user_id: 'OWNER',
            name: 'Fridge',
            target_amount: 900,
            current_amount: 0,
            deadline: null,
            created_at: 'WHEN',
            updated_at: 'WHEN',
            milestones_celebrated: [],
            household_id: 'HOME',
            currency: 'EUR',
          },
          breakdown: [
            { user_id: 'MEMBER', email: 'member@', contributed: 0 },
            { user_id: 'OWNER', email: 'owner@', contributed: 0 },
          ],
        },
      ]),
      allowance: ok({
        allowance: {
          id: `${who}-allowance`,
          user_id: who.toUpperCase(),
          household_id: 'HOME',
          monthly_amount: mine,
          currency: 'EUR',
          created_at: 'WHEN',
          updated_at: 'WHEN',
        },
        spent: 0,
        remaining: mine,
        pendingCount: 0,
      }),
      invitations: isOwn
        ? ok([
            {
              id: 'INVITATION',
              household_id: 'HOME',
              email: 'invited@',
              token: 'TOKEN',
              status: 'pending',
              invited_by: 'OWNER',
              expires_at: 'WHEN',
              accepted_by: null,
              accepted_at: null,
              created_at: 'WHEN',
              isExpired: false,
              acceptLink: '/join?token=TOKEN',
            },
          ])
        : REFUSED,
      myInvitations: ok([]),
    };
  };

  it.each([
    ['owner', OWNER_SECRETS],
    ['member', MEMBER_SECRETS],
  ] as const)('MUST-FIND: the %s does read their own secrets, by these words', async (who, all) => {
    const text = (await ownRows(who)) + JSON.stringify(await everything(who));
    for (const secret of all) expect(text).toContain(secret);
  });

  it.each([
    ['member', 'owner', OWNER_SECRETS],
    ['owner', 'member', MEMBER_SECRETS], // an admin sees no more of a member than the reverse
  ] as const)('the %s: these facts, whole, and no secret of the %s', async (who, _, secrets) => {
    const seen = await everything(who);
    expect(seen).toEqual(sorted(expected(who)));
    for (const secret of secrets) expect(JSON.stringify(seen)).not.toContain(secret);
  });

  /** What someone in no household gets: empty answers, and no invitations to manage. */
  const nothing = {
    household: ok(null),
    members: ok([]),
    totals: ok([], { baseCurrency: '', pendingCount: 0 }),
    insights: ok([]),
    contributions: ok({ total: 0, splits: [], baseCurrency: '', pendingCount: 0 }),
    goals: ok([]),
    allowance: ok(noAllowance),
    invitations: REFUSED,
    myInvitations: ok([]),
  };

  it('someone in no household: empty answers, each a real one (not an error)', async () => {
    expect(await everything('stranger')).toEqual(nothing);
  });

  it('someone invited: the same, and the household by its name only', async () => {
    expect(await everything('invited')).toEqual({
      ...nothing,
      myInvitations: ok([{ id: 'INVITATION', token: 'TOKEN', householdName: 'Hub' }]),
    });
  });

  it('the admin of ANOTHER household: their own, and nothing when they ask for this one', async () => {
    const seen = JSON.stringify(await everything('neighbour'));
    expect(seen).toContain('OTHER-HOME');
    for (const word of ['"HOME"', 'Hub', 'OWNER', 'MEMBER', 'Groceries', 'Fridge', 'INVITATION']) {
      expect(seen).not.toContain(word);
    }
    const window = { p_start: '1970-01-01', p_end: toLocalISODate(new Date(Date.now() + 2e8)) };
    const asked = async (who: Who) => {
      const client = clients[who];
      const answers = await Promise.all([
        client.rpc('household_category_totals', { p_household_id: home }),
        client.rpc('household_category_period_totals', { p_household_id: home, ...window }),
        client.rpc('household_contributions', { p_household_id: home }),
        client.from('household_members').select('id').eq('household_id', home),
        client.from('household_invitations').select('id').eq('household_id', home),
      ]);
      return answers.map(({ data, error }) => error?.code ?? (data as unknown[]).length);
    };
    expect(await asked('member')).toEqual([2, 2, 2, 2, 0]); // there is something to ask for
    expect(await asked('neighbour')).toEqual([0, 0, 0, 0, 0]);
  });
});
