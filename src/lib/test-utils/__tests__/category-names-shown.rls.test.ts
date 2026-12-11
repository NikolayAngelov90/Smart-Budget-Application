/**
 * @jest-environment node
 *
 * What the server must send so that a screen can show a category's name in the
 * reader's language (Phase D, part 2), through the app's own routes: the marker, whose
 * category it is, and the name the category has NOW. And the search, which must find
 * both the stored name and the one the person sees.
 */
import { NextRequest } from 'next/server';
import { format, subMonths } from 'date-fns';
import type { SupabaseClient } from '@supabase/supabase-js';
import { categoryName, type NamedCategory } from '@/lib/categories/categoryName';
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
import { GET as categories } from '@/app/api/categories/route';
import { GET as projections } from '@/app/api/dashboard/annualized-projections/route';
import { GET as forecast } from '@/app/api/dashboard/budget-forecast/route';
import { GET as changes } from '@/app/api/dashboard/month-over-month/route';
import { GET as spending } from '@/app/api/dashboard/spending-by-category/route';
import { GET as householdTotals } from '@/app/api/households/category-totals/route';
import { GET as householdInsights } from '@/app/api/households/insights/route';
import { GET as insights } from '@/app/api/insights/route';
import { GET as notices } from '@/app/api/notices/route';
import { GET as transactions } from '@/app/api/transactions/route';
import { householdInsightText } from '@/lib/utils/householdInsightText';
import type { HouseholdInsight } from '@/types/database.types';
import { noticeMessage, type AccountNotice } from '@/lib/accountNotices/noticeMessage';
import { getLatestDigest } from '@/lib/services/digestService';
import { removeMember } from '@/lib/services/householdMemberService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const today = format(new Date(), 'yyyy-MM-dd');
type Id = { id: string };
type Named = NamedCategory & { category_id?: string; id?: string };

rlsDescribe('what the screens need to show a category name', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  const ids = { me: '', partner: '' };
  const clients = {} as Record<keyof typeof ids, SupabaseClient>;
  let mine: string; // my default Dining
  let own: string; // my own "Храна"
  let shared: string; // the partner's Dining, shared
  let household: string;

  const insert = async (table: string, row: object) =>
    (await seedSingle<Id>(svc.from(table).insert(row).select('id').single(), table)).id;
  const category = (user_id: string, name: string, extra: object = {}) =>
    insert('categories', { user_id, name, color: '#48bb78', type: 'expense', ...extra });
  const spend = (category_id: string, amount: number, extra: object = {}) =>
    insert('transactions', {
      user_id: ids.me,
      category_id,
      amount,
      type: 'expense',
      date: today,
      currency: 'EUR',
      ...extra,
    });
  const ask = (path: string, language = 'bg') =>
    new NextRequest(`http://localhost${path}`, { headers: { cookie: `NEXT_LOCALE=${language}` } });

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    for (const who of ['me', 'partner'] as const) {
      const email = `rls-cn-${who}-${stamp}@example.test`;
      ids[who] = await createTestUser(email, PWD);
      clients[who] = await signInAsTestUser(email, PWD);
    }
    household = await insert('households', { name: 'Вкъщи', created_by: ids.me });
    await svc.from('household_members').insert([
      { household_id: household, user_id: ids.me, role: 'admin' },
      { household_id: household, user_id: ids.partner, role: 'member' },
    ]);
    const dining = { system_key: 'dining', is_predefined: true };
    mine = await category(ids.me, 'Dining', dining);
    own = await category(ids.me, 'Храна');
    shared = await category(ids.partner, 'Dining', { ...dining, household_id: household });
    await spend(mine, 10);
    await spend(own, 20);
    await spend(shared, 30, { household_id: household });
    await spend(own, 40, { notes: 'храна за котката' });
    caller = clients.me;
  });
  afterAll(async () => {
    for (const id of [ids.partner, ids.me]) if (id) await deleteTestUser(id);
    restoreEnv?.();
  });

  describe('search', () => {
    const found = async (search: string, language: string) => {
      const query = `/api/transactions?search=${encodeURIComponent(search)}`;
      const res = await transactions(ask(query, language));
      expect(res.status).toBe(200);
      const { data, count } = await res.json();
      expect(count).toBe(data.length);
      return (data as Array<{ amount: number }>).map((t) => t.amount).sort();
    };
    test.each([
      ['the name a Bulgarian reader sees', 'храна', 'bg', [10, 20, 30, 40]],
      ['the stored name, for them too', 'dining', 'bg', [10, 30]],
      ['an English reader does not see „Храна“ for Dining', 'Храна', 'en', [20, 40]],
      ['the stored name in English', 'Din', 'en', [10, 30]],
      ['notes, as before', 'котката', 'bg', [40]],
      ['an amount, as before', '20', 'bg', [20]],
      ['nothing', 'zzz', 'bg', []],
    ])('%s', async (_what, search, language, expected) => {
      expect(await found(search, language)).toEqual(expected);
    });
  });

  const shownIn = (list: Named[]) =>
    Object.fromEntries(
      list.map((c) => [c.category_id ?? c.id, categoryName(c as NamedCategory, 'bg', list)])
    );

  test('the chart: ours, their own, and the one the partner shares', async () => {
    const { categories: list } = await (await spending(ask('/api/x'))).json();
    expect(shownIn(list)).toEqual({
      [mine]: 'Храна (стандартна)',
      [own]: 'Храна',
      [shared]: 'Храна (обща)',
    });
  });

  test.each([
    ['the forecast', async () => (await (await forecast(ask('/x'))).json()).forecasts],
    [
      'the change against last month',
      async () => (await (await changes(ask('/x'))).json()).changes,
    ],
    ['the yearly projections', async () => (await (await projections()).json()).projections],
  ] as Array<[string, () => Promise<Array<{ category_id?: string; categoryId?: string }>>]>)(
    '%s tells the three apart',
    async (_what, answer) => {
      // Projections look at whole months, so each category also has a past.
      const past = format(subMonths(new Date(), 1), 'yyyy-MM-15');
      const older = await Promise.all(
        [mine, own, shared].map((id) => spend(id, 1, { date: past }))
      );
      const list = (await answer()).map((c) => ({
        ...c,
        category_id: c.category_id ?? c.categoryId,
      }));
      expect(shownIn(list as unknown as Named[])).toEqual({
        [mine]: 'Храна (стандартна)',
        [own]: 'Храна',
        [shared]: 'Храна (обща)',
      });
      await svc.from('transactions').delete().in('id', older);
    }
  );

  test('my categories carry their marker', async () => {
    const { data } = await (await categories(ask('/api/categories'))).json();
    expect(shownIn(data)).toEqual({ [mine]: 'Храна (стандартна)', [own]: 'Храна' });
  });

  test('a transaction in somebody else’s category says so', async () => {
    const { data } = await (await transactions(ask('/api/transactions'))).json();
    const row = data.find((t: { amount: number }) => t.amount === 30).category;
    expect(row).toMatchObject({ system_key: 'dining', isOwn: false });
    expect(row).not.toHaveProperty('user_id');
  });

  test('the household total, read by each member', async () => {
    const seen = async (client: SupabaseClient) => {
      caller = client;
      return (await (await householdTotals()).json()).data as Named[];
    };
    expect(await seen(clients.me)).toMatchObject([{ category_key: 'dining', isOwn: false }]);
    expect(await seen(clients.partner)).toMatchObject([{ category_key: 'dining', isOwn: true }]);
    caller = clients.me;
  });

  test("the household's insights name categories in the reader's language", async () => {
    // Enough of a past to compare with: before last month, and the same days of it.
    const now = new Date();
    const past = [subMonths(now, 1), subMonths(now, 2)].map((day) => format(day, 'yyyy-MM-01'));
    const twin = await category(ids.me, 'Dining 2', {
      system_key: 'dining',
      household_id: household,
    });
    const added = await Promise.all(
      [shared, twin].flatMap((id) => [
        ...past.map((date) => spend(id, 100, { date, household_id: household })),
        spend(id, 400, { household_id: household }),
      ])
    );
    const read = async (client: SupabaseClient, language: 'bg' | 'en') => {
      caller = client;
      const list = (await (await householdInsights()).json()).data as HouseholdInsight[];
      const byCategory = list.filter((i) => i.type === 'household_category_change');
      return Object.fromEntries(
        byCategory.map((i) => [
          i.metadata.category_id,
          [householdInsightText(i, sayCategory, 'EUR', language, list).title, i.metadata.isOwn],
        ])
      );
    };
    // `t` gives back the category: the sentences have their own test (writtenInsights).
    const sayCategory = (_key: string, values?: Record<string, string | number>) =>
      String(values?.category);
    try {
      expect(await read(clients.me, 'bg')).toEqual({
        [shared]: ['Храна', false],
        [twin]: ['Храна 2', true],
      });
      expect(await read(clients.partner, 'en')).toEqual({
        [shared]: ['Dining', true],
        [twin]: ['Dining 2', false],
      });
    } finally {
      caller = clients.me;
      await svc.from('transactions').delete().in('id', added);
      await svc.from('categories').delete().eq('id', twin);
    }
  });

  test('insights and digests show the name the category has now', async () => {
    const savings = await category(ids.me, 'Savings', { system_key: 'savings' });
    const metadata = { category_id: savings, category_name: 'Savings', percent_change: 30 };
    await insert('insights', {
      user_id: ids.me,
      type: 'spending_increase',
      title: 't',
      description: 'd',
      fingerprint: 'cn',
      metadata,
    });
    await insert('weekly_digests', {
      user_id: ids.me,
      week_start: '2026-11-30',
      week_end: '2026-12-06',
      total_spending: 5,
      previous_week_spending: 0,
      spending_change_pct: 100,
      top_categories: [{ category_id: savings, name: 'Savings', color: '#48bb78', total: 5 }],
      actionable_highlight: 'x',
      currency: 'EUR',
    });
    const now = async () => [
      categoryName(
        (await (await insights(ask('/api/insights'))).json()).insights[0].metadata,
        'bg'
      ),
      categoryName((await getLatestDigest(clients.me, ids.me))!.top_categories[0]!, 'bg'),
    ];
    expect(await now()).toEqual(['Спестявания', 'Спестявания']);
    await clients.me.from('categories').update({ name: 'Пенсия' }).eq('id', savings);
    expect(await now()).toEqual(['Пенсия', 'Пенсия']);
  });

  // Last: it removes the partner.
  test('the notice about a moved category uses the names on the screens', async () => {
    assertAppPinnedToLocalStack();
    await removeMember(ids.me, ids.partner);
    const { data } = (await (await notices()).json()) as { data: AccountNotice[] };
    const renamed = data.find((n) => n.kind === 'category_renamed')!;
    expect(renamed.params).toMatchObject({ from: 'Dining', to: 'Dining 2' });
    expect(noticeMessage(renamed, 'bg')!.values).toEqual({ from: 'Храна', to: 'Храна 2' });
    expect(noticeMessage(renamed, 'en')!.values).toEqual({ from: 'Dining', to: 'Dining 2' });
  });
});
