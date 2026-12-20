/**
 * @jest-environment node
 *
 * Currencies, step 5: changing the base currency (spec-currencies-goals-pdf.md 7.1
 * and 15; migration 20261219150000), through the app's real route and services on
 * the real local stack. Only Frankfurter is replaced.
 *   - EUR -> USD -> EUR at two DIFFERENT days' rates restores every stored value;
 *   - with no rate the change is refused (503, T4) and nothing moves;
 *   - everything moves in one transaction, or nothing does;
 *   - goals keep their currency; the log holds both changes with their rates;
 *   - a transaction saved during a change is never left in the old currency;
 *   - no signed-in user can call the functions or read the log.
 */
import { NextRequest } from 'next/server';
import { Client } from 'pg';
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
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { PUT as profileRoute } from '@/app/api/user/profile/route';
import { GET as dashboardRoute } from '@/app/api/dashboard/stats/route';
import { POST as transactionsRoute } from '@/app/api/transactions/route';
import { getAllowanceStatus } from '@/lib/services/allowanceService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const ownerEmail = `rls-change-owner-${stamp}@example.test`;
const memberEmail = `rls-change-member-${stamp}@example.test`;
const realFetch = global.fetch;
const TODAY = new Date().toISOString().slice(0, 10);

/** What 1 unit of the base is worth, by `base|quote`; null: the source is down. */
let rates: Record<string, number> | null;
let published = '2026-12-17';
// The two changes happen on days with different rates, and neither is the entry
// rate (0.9) or the inverse of the other: only "the original is kept" restores.
const DAY_1 = { 'EUR|USD': 1.0704, 'USD|EUR': 0.9342 };
const DAY_2 = { 'EUR|USD': 1.2, 'USD|EUR': 0.81 };

const TX =
  'id, amount, currency, type, date, exchange_rate, conversion_status, entry_base_currency, entry_rate, entry_rate_date, base_currency, base_rate, base_rate_date, base_amount, household_currency, household_rate, household_rate_date, household_amount';

rlsDescribe('Currencies: changing the base currency', () => {
  let svc: SupabaseClient;
  let db: Client;
  let ownerId = '';
  let memberId = '';
  let householdId = '';
  let category = '';
  let shared = '';
  let memberCategory = '';
  let restoreEnv: () => void;
  const ids: Record<string, string> = {};
  const PLAN = [
    {
      category_id: '00000000-0000-4000-8000-000000000001',
      category_name: 'mine',
      category_color: '#38a169',
      historical_avg: 500,
      historical_min: 300,
      monthly_target: 300,
      weekly_target: 70,
      daily_target: 10,
      current_spend: 600,
    },
    {
      category_id: '00000000-0000-4000-8000-000000000002',
      category_name: 'tiny',
      category_color: '#3182ce',
      historical_avg: 10,
      historical_min: 0.01,
      monthly_target: 0.01,
      weekly_target: 0,
      daily_target: 0,
      current_spend: 20,
    },
  ];

  const must = async <T>(q: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> => {
    const { data, error } = await q;
    if (error || data === null) throw new Error(JSON.stringify(error));
    return data as NonNullable<T>;
  };
  const putCurrency = (currency: string) =>
    profileRoute(
      new NextRequest('http://localhost/api/user/profile', {
        method: 'PUT',
        body: JSON.stringify({ preferences: { currency_format: currency } }),
      })
    );
  /** Everything the change may touch, read by the database itself. */
  const snapshot = async () => ({
    currency: (
      await db.query(
        `select preferences->>'currency_format' c from public.user_profiles where id=$1`,
        [ownerId]
      )
    ).rows[0].c,
    transactions: (
      await db.query(`select ${TX} from public.transactions where user_id = any($1) order by id`, [
        [ownerId, memberId],
      ])
    ).rows,
    budgets: (
      await db.query(
        'select id, limit_amount from public.category_budgets where user_id=$1 order by id',
        [ownerId]
      )
    ).rows,
    wishlist: (
      await db.query('select id, price from public.wishlist_items where user_id=$1 order by id', [
        ownerId,
      ])
    ).rows,
    allowance: (
      await db.query(
        'select id, monthly_amount, currency from public.personal_allowances where user_id=$1',
        [ownerId]
      )
    ).rows,
    plans: (
      await db.query(
        'select status, targets from public.recovery_plans where user_id=$1 order by status',
        [ownerId]
      )
    ).rows,
    goals: (
      await db.query(
        'select id, currency, target_amount, current_amount from public.goals where user_id=$1',
        [ownerId]
      )
    ).rows,
  });
  const log = async () =>
    (
      await db.query('select * from public.currency_changes where user_id=$1 order by changed_at', [
        ownerId,
      ])
    ).rows;
  const txRow = (snap: Awaited<ReturnType<typeof snapshot>>, name: string) =>
    snap.transactions.find((t) => t.id === ids[name]);

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.hostname !== 'api.frankfurter.dev') return realFetch(input, init);
      if (!rates) return Promise.resolve(new Response('{}', { status: 503 }));
      const base = url.searchParams.get('base')!;
      const body = url.searchParams
        .get('quotes')!
        .split(',')
        .map((quote) => ({ date: published, base, quote, rate: rates![`${base}|${quote}`] }));
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }) as typeof fetch;

    svc = createServiceClient();
    db = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await db.connect();
    ownerId = await createTestUser(ownerEmail, PWD);
    memberId = await createTestUser(memberEmail, PWD);
    caller = await signInAsTestUser(ownerEmail, PWD);

    householdId = (
      await must(
        svc
          .from('households')
          .insert({ name: 'Change HH', created_by: ownerId })
          .select('id')
          .single()
      )
    ).id;
    await must(
      svc
        .from('household_members')
        .insert([
          { household_id: householdId, user_id: ownerId, role: 'admin' },
          { household_id: householdId, user_id: memberId, role: 'member' },
        ])
        .select('user_id')
    );
    const cat = async (user: string, name: string, extra: object = {}) =>
      (
        await must(
          svc
            .from('categories')
            .insert({ user_id: user, name, color: '#38a169', type: 'expense', ...extra })
            .select('id')
            .single()
        )
      ).id as string;
    category = await cat(ownerId, 'mine');
    memberCategory = await cat(memberId, 'theirs');
    shared = await cat(ownerId, 'shared', {
      household_id: householdId,
      visibility_level: 'shared',
    });

    const tx = async (name: string, row: object) => {
      ids[name] = (
        await must(
          svc
            .from('transactions')
            .insert({
              user_id: ownerId,
              category_id: category,
              type: 'expense',
              date: TODAY,
              currency: 'EUR',
              ...row,
            })
            .select('id')
            .single()
        )
      ).id;
    };
    const allowanceId = (
      await must(
        svc
          .from('personal_allowances')
          .insert({
            user_id: ownerId,
            household_id: householdId,
            monthly_amount: 100,
            currency: 'EUR',
          })
          .select('id')
          .single()
      )
    ).id;
    const entry = { entry_rate: 0.9, entry_rate_date: '2026-12-11' };
    const usdConverted = {
      currency: 'USD',
      exchange_rate: 0.9,
      ...entry,
      base_currency: 'EUR',
      base_rate: 0.9,
      base_rate_date: '2026-12-11',
    };
    await tx('eur', { amount: 10.01 });
    await tx('usd', { amount: 20, ...usdConverted });
    await tx('shared', { amount: 8, category_id: shared, household_id: householdId });
    await tx('allowance', { amount: 40, allowance_id: allowanceId });
    await tx('member', {
      user_id: memberId,
      category_id: memberCategory,
      amount: 30,
      household_id: householdId,
    });
    await tx('memberPrivate', { user_id: memberId, category_id: memberCategory, amount: 5 });

    await must(
      svc
        .from('category_budgets')
        .insert({ user_id: ownerId, category_id: category, limit_amount: 500 })
        .select('id')
    );
    await must(
      svc
        .from('wishlist_items')
        .insert([
          { user_id: ownerId, name: 'Bike', price: 333.33 },
          { user_id: ownerId, name: 'Sticker', price: 0.01 },
        ])
        .select('id')
    );
    await must(
      svc
        .from('goals')
        .insert({ user_id: ownerId, name: 'Trip', target_amount: 1000, current_amount: 250 })
        .select('id')
    );
    const plan = { user_id: ownerId, start_date: TODAY, end_date: TODAY, targets: PLAN };
    await must(
      svc
        .from('recovery_plans')
        .insert([
          { ...plan, status: 'active' },
          { ...plan, status: 'completed' },
        ])
        .select('id')
    );
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (ownerId) await deleteTestUser(ownerId);
    if (memberId) await deleteTestUser(memberId);
    await db?.end();
  });

  beforeEach(() => {
    rates = DAY_1;
    published = '2026-12-17';
  });

  it('MUST-FIND: with no rates it is refused (503, T4), and nothing at all moves', async () => {
    const before = await snapshot();
    rates = null;
    const res = await putCurrency('USD');
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('CURRENCY_RATES_UNAVAILABLE');
    expect(await snapshot()).toEqual(before);
    expect(await log()).toEqual([]);
  });

  it('all or nothing: a failure in the LAST write undoes every earlier one', async () => {
    const before = await snapshot();
    await db.query(
      'alter table public.currency_changes add constraint test_no_log check (false) not valid'
    );
    try {
      expect((await putCurrency('USD')).status).toBe(500);
    } finally {
      await db.query('alter table public.currency_changes drop constraint test_no_log');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('THE REQUIRED TEST: EUR -> USD -> EUR restores every stored value exactly', async () => {
    const before = await snapshot();

    // ---- EUR -> USD
    expect((await putCurrency('USD')).status).toBe(200);
    const usd = await snapshot();
    expect(usd.currency).toBe('USD');
    // From the original amount: 10.01 x 1.0704 = 10.7147...
    expect(txRow(usd, 'eur')).toMatchObject({
      base_currency: 'USD',
      base_amount: '10.71',
      base_rate: '1.07040000',
      // The old column, for the screens still on it: this row is foreign now.
      exchange_rate: '1.07040000',
    });
    // Paid in USD: exactly what was paid, not 18.00 EUR converted back.
    expect(txRow(usd, 'usd')).toMatchObject({
      base_currency: 'USD',
      base_amount: '20.00',
      exchange_rate: null, // and this one no longer is
    });
    // The household this person owns is now in USD, the member's row included.
    expect(txRow(usd, 'shared')).toMatchObject({
      household_currency: 'USD',
      household_amount: '8.56',
    });
    expect(txRow(usd, 'member')).toMatchObject({
      base_currency: 'EUR',
      base_amount: '30.00', // the member's own currency did not change
      household_currency: 'USD',
      household_amount: '32.11',
    });
    expect(txRow(usd, 'memberPrivate')).toEqual(txRow(before, 'memberPrivate'));
    expect(usd.budgets[0].limit_amount).toBe('535.20');
    expect(usd.wishlist.map((w) => w.price).sort()).toEqual(['0.01', '356.80']);
    expect(usd.allowance[0]).toMatchObject({ monthly_amount: '107.04', currency: 'USD' });
    expect(usd.goals).toEqual(before.goals); // goals do not convert
    // The active recovery plan converts, every amount of every target, in their order.
    const [ended, active] = [usd.plans[1], usd.plans[0]];
    expect(active).toEqual({
      status: 'active',
      targets: [
        {
          ...PLAN[0],
          historical_avg: 535.2,
          historical_min: 321.12,
          monthly_target: 321.12,
          weekly_target: 74.93,
          daily_target: 10.7,
          current_spend: 642.24,
        },
        {
          ...PLAN[1],
          historical_avg: 10.7,
          historical_min: 0.01, // 0.01 x 1.0704 = 0.0107
          monthly_target: 0.01,
          weekly_target: 0,
          daily_target: 0,
          current_spend: 21.41,
        },
      ],
    });
    expect(ended).toEqual(before.plans[1]); // a plan that ended is history

    // What happened, and the rate fixed at entry, never change.
    const facts = (snap: typeof before) =>
      snap.transactions.map(
        ({ id, amount, currency, entry_base_currency, entry_rate, entry_rate_date }) => ({
          id,
          amount,
          currency,
          entry_base_currency,
          entry_rate,
          entry_rate_date,
        })
      );
    expect(facts(usd)).toEqual(facts(before));

    // The screens that compare with a converted setting read converted spending.
    const allowance = await getAllowanceStatus(ownerId);
    expect(allowance).toMatchObject({ spent: 42.82, remaining: 64.22, pendingCount: 0 });
    const stats = await (
      await dashboardRoute(
        // The page still asks in EUR: the answer is in the stored currency anyway.
        new NextRequest(
          `http://localhost/api/dashboard/stats?month=${TODAY.slice(0, 7)}&currency=EUR`
        )
      )
    ).json();
    expect(stats).toMatchObject({
      baseCurrency: 'USD',
      pendingCount: 0,
      expenses: { current: 82.09 }, // 10.71 + 20.00 + 8.56 + 42.82
    });

    // ---- USD -> EUR, on a day with other rates
    rates = DAY_2;
    published = '2026-12-18';
    expect((await putCurrency('EUR')).status).toBe(200);
    expect(await snapshot()).toEqual(before);

    const changes = await log();
    expect(
      changes.map(({ from_currency, to_currency, rates: used }) => ({
        from_currency,
        to_currency,
        used,
      }))
    ).toEqual([
      {
        from_currency: 'EUR',
        to_currency: 'USD',
        used: { EUR: { rate: 1.0704, date: '2026-12-17' } },
      },
      {
        from_currency: 'USD',
        to_currency: 'EUR',
        used: { USD: { rate: 0.81, date: '2026-12-18' } },
      },
    ]);
  });

  it('the spending nudge compares converted spending with the converted limit', async () => {
    expect((await putCurrency('USD')).status).toBe(200);
    const res = await transactionsRoute(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          type: 'expense',
          category_id: category,
          date: TODAY,
          amount: 450,
          currency: 'USD',
        }),
      })
    );
    const { data, nudge } = await res.json();
    // 10.71 + 20.00 + 42.82 + 450 USD of 535.20 USD. The entered amounts add to 520.01.
    expect(nudge).toMatchObject({
      currentMonthTotal: 523.53,
      historicalAvg: 535.2,
      currency: 'USD',
    });
    await db.query('delete from public.transactions where id=$1', [data.id]);
    expect((await putCurrency('EUR')).status).toBe(200);
  });

  it('a limit typed in between is what comes back converted, not the older one', async () => {
    expect((await putCurrency('USD')).status).toBe(200);
    await db.query('update public.category_budgets set limit_amount = 600 where user_id = $1', [
      ownerId,
    ]);
    rates = DAY_2;
    expect((await putCurrency('EUR')).status).toBe(200);
    const after = await snapshot();
    expect(after.budgets[0].limit_amount).toBe('486.00'); // 600 USD x 0.81
    expect(after.wishlist.map((w) => w.price).sort()).toEqual(['0.01', '333.33']); // untouched ones restored
    await db.query('update public.category_budgets set limit_amount = 500 where user_id = $1', [
      ownerId,
    ]);
  });

  it('a plan made in between is what comes back converted, not the older one', async () => {
    expect((await putCurrency('USD')).status).toBe(200);
    const made = [{ ...PLAN[0], monthly_target: 100 }];
    await db.query(
      "update public.recovery_plans set targets = $2 where user_id = $1 and status = 'active'",
      [ownerId, JSON.stringify(made)]
    );
    rates = DAY_2;
    expect((await putCurrency('EUR')).status).toBe(200);
    expect((await snapshot()).plans[0].targets).toMatchObject([{ monthly_target: 81 }]); // 100 x 0.81
    await db.query(
      "update public.recovery_plans set targets = $2 where user_id = $1 and status = 'active'",
      [ownerId, JSON.stringify(PLAN)]
    );
  });

  it('MUST-FIND: a plan alone is something to convert: no rate, no change', async () => {
    const email = `rls-change-plan-${stamp}@example.test`;
    const planId = await createTestUser(email, PWD);
    const previous = caller;
    const plan = { user_id: planId, start_date: TODAY, end_date: TODAY, targets: PLAN };
    try {
      caller = await signInAsTestUser(email, PWD);
      rates = null;
      // CONTROL: one that ended is not.
      await must(
        svc
          .from('recovery_plans')
          .insert({ ...plan, status: 'abandoned' })
          .select('id')
      );
      expect((await putCurrency('USD')).status).toBe(200);
      expect((await putCurrency('EUR')).status).toBe(200);
      await must(
        svc
          .from('recovery_plans')
          .insert({ ...plan, status: 'active' })
          .select('id')
      );
      expect((await putCurrency('USD')).status).toBe(503);
    } finally {
      caller = previous;
      await deleteTestUser(planId);
    }
  });

  it('choosing the currency already set changes nothing, needs no rate and logs nothing', async () => {
    const before = await snapshot();
    const logged = (await log()).length;
    rates = null;
    expect((await putCurrency('EUR')).status).toBe(200);
    expect(await snapshot()).toEqual(before);
    expect((await log()).length).toBe(logged);
  });

  it('MUST-FIND: the database itself refuses without every rate, whoever asks', async () => {
    const before = await snapshot();
    const { error } = await svc.rpc('change_base_currency', {
      p_user: ownerId,
      p_to: 'USD',
      p_rates: { EUR: { rate: 0, date: '2026-12-17' } },
    });
    expect(error?.message).toBe('CURRENCY_RATE_REQUIRED: EUR to USD');
    expect(await snapshot()).toEqual(before);
  });

  it('a second request for the same change (two tabs) does nothing', async () => {
    const before = await snapshot();
    const logged = (await log()).length;
    const { data, error } = await svc.rpc('change_base_currency', {
      p_user: ownerId,
      p_to: 'EUR',
      p_rates: {},
    });
    expect(error).toBeNull();
    expect(data).toEqual({ changed: false });
    expect(await snapshot()).toEqual(before);
    expect((await log()).length).toBe(logged);
  });

  it('a price that would round to nothing becomes 0.01, and still comes back exactly', async () => {
    const before = await snapshot();
    rates = { 'EUR|USD': 0.4, 'USD|EUR': 2.5 }; // 0.01 x 0.4 = 0.004
    expect((await putCurrency('USD')).status).toBe(200);
    const usd = await snapshot();
    expect(usd.wishlist.map((w) => w.price).sort()).toEqual(['0.01', '133.33']);
    expect(usd.plans[0].targets[1]).toMatchObject({ monthly_target: 0.01, daily_target: 0 });
    expect((await putCurrency('EUR')).status).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it('an edit in the middle of a change: both finish, neither is a deadlock victim', async () => {
    const own = (await snapshot()).transactions.filter((t) =>
      [ids.eur, ids.usd, ids.allowance].includes(t.id)
    );
    const [first, last] = [own[0], own[own.length - 1]];
    const connect = async () => {
      const client = new Client({ connectionString: process.env.LOCAL_DB_URL });
      await client.connect();
      return client;
    };
    const [blocker, changer, editor] = await Promise.all([connect(), connect(), connect()]);
    const waiting = async (what: string) => {
      for (let i = 0; i < 400; i++) {
        const { rows } = await db.query(
          `select count(*)::int n from pg_stat_activity
            where wait_event_type = 'Lock' and query like $1 and pid <> pg_backend_pid()`,
          [`${what}%`]
        );
        if (rows[0].n > 0) return;
      }
      throw new Error(`never waited: ${what}`);
    };
    try {
      // Holds the change in its middle: it needs this row.
      await blocker.query('begin');
      await blocker.query('select 1 from public.transactions where id=$1 for update', [first.id]);
      const change = changer.query('select public.change_base_currency($1, $2, $3)', [
        ownerId,
        'USD',
        JSON.stringify({ EUR: { rate: 1.0704, date: '2026-12-17' } }),
      ]);
      await waiting('select public.change_base_currency');
      const edit = editor.query('update public.transactions set notes = $2 where id = $1', [
        last.id,
        'edited meanwhile',
      ]);
      // Give the edit its chance to take its row before the change goes on.
      await Promise.race([edit, waiting('update public.transactions set notes')]);
      await blocker.query('commit');
      await expect(Promise.all([change, edit])).resolves.toHaveLength(2);
    } finally {
      await Promise.all([blocker.end(), changer.end(), editor.end()]);
    }
    const { rows } = await db.query(
      'select notes, base_currency from public.transactions where id=$1',
      [last.id]
    );
    expect(rows[0]).toEqual({ notes: 'edited meanwhile', base_currency: 'USD' });
    await db.query('update public.transactions set notes = null where id=$1', [last.id]);
    expect((await putCurrency('EUR')).status).toBe(200);
  });

  it('a person with nothing to convert can choose a currency while the ECB is down', async () => {
    const email = `rls-change-new-${stamp}@example.test`;
    const newId = await createTestUser(email, PWD);
    const previous = caller;
    try {
      caller = await signInAsTestUser(email, PWD);
      rates = null;
      expect((await putCurrency('USD')).status).toBe(200);
      const { rows } = await db.query(
        `select preferences->>'currency_format' c from public.user_profiles where id=$1`,
        [newId]
      );
      expect(rows[0].c).toBe('USD');
    } finally {
      caller = previous;
      await deleteTestUser(newId);
    }
  });

  it('a pending row stays pending, at its own entry-day rate later, through a change', async () => {
    rates = null;
    const id = (
      await must(
        svc
          .from('transactions')
          .insert({
            user_id: ownerId,
            category_id: category,
            type: 'expense',
            date: '2026-12-12',
            amount: 7,
            currency: 'GBP',
          })
          .select('id')
          .single()
      )
    ).id;
    // EUR -> USD has its rate; GBP still has none.
    rates = DAY_1;
    expect((await putCurrency('USD')).status).toBe(200);
    const { rows } = await db.query(
      'select conversion_status, base_amount from public.transactions where id=$1',
      [id]
    );
    expect(rows[0]).toEqual({ conversion_status: 'pending', base_amount: null });
    await db.query('delete from public.transactions where id=$1', [id]);
    expect((await putCurrency('EUR')).status).toBe(200);
  });

  it('a save that waits for a change is stored in the NEW currency, never the old', async () => {
    // Deterministic: the change holds its locks, the save starts, then both finish.
    const saver = new Client({ connectionString: process.env.LOCAL_DB_URL });
    await saver.connect();
    try {
      await db.query('begin');
      await db.query('select public.change_base_currency($1, $2, $3)', [
        ownerId,
        'USD',
        JSON.stringify({ EUR: { rate: 1.0704, date: '2026-12-17' } }),
      ]);
      const saving = saver.query(
        `insert into public.transactions (user_id, category_id, amount, type, date, currency)
         values ($1, $2, 3, 'expense', '2026-12-12', 'EUR') returning id, base_currency, conversion_status, entry_base_currency`,
        [ownerId, category]
      );
      // It is really waiting, not merely slow.
      let waiting = 0;
      for (let i = 0; i < 100 && waiting === 0; i++) {
        waiting = Number(
          (
            await db.query(
              `select count(*) n from pg_locks l join pg_stat_activity a using (pid)
                where not l.granted and a.query like 'insert into public.transactions%'`
            )
          ).rows[0].n
        );
      }
      expect(waiting).toBeGreaterThan(0);
      await db.query('commit');
      const { rows } = await saving;
      expect(rows[0]).toMatchObject({
        entry_base_currency: 'USD',
        base_currency: null,
        conversion_status: 'pending', // EUR into USD: waits for its rate like any foreign row
      });
      await db.query('delete from public.transactions where id=$1', [rows[0].id]);
    } finally {
      // A failure above leaves the change's transaction open, and its locks would
      // make every later test wait for ever instead of failing. After the commit
      // this does nothing.
      await db.query('rollback');
      await saver.end();
    }
    expect((await putCurrency('EUR')).status).toBe(200);
  });

  it('a conversion that arrives after a change is dropped, not stored as if current', async () => {
    // The rate was fetched while the base was USD; the base is EUR again now.
    const id = (
      await must(
        svc
          .from('transactions')
          .insert({
            user_id: ownerId,
            category_id: category,
            type: 'expense',
            date: '2026-12-12',
            amount: 9,
            currency: 'GBP',
          })
          .select('id')
          .single()
      )
    ).id;
    await svc
      .from('transactions')
      .update({ base_currency: 'USD', base_rate: 1.3, base_rate_date: '2026-12-17' })
      .eq('id', id);
    const { rows } = await db.query(
      'select conversion_status, base_currency from public.transactions where id=$1',
      [id]
    );
    expect(rows[0]).toEqual({ conversion_status: 'pending', base_currency: null });
    await db.query('delete from public.transactions where id=$1', [id]);
  });

  it('MUST-FIND: a signed-in user can neither run the change nor read the log', async () => {
    const run = await caller.rpc('change_base_currency', {
      p_user: ownerId,
      p_to: 'USD',
      p_rates: { EUR: { rate: 99, date: '2026-12-17' } },
    });
    expect(run.error?.code).toBe('42501');
    const needs = await caller.rpc('currency_change_needs', { p_user: ownerId, p_to: 'USD' });
    expect(needs.error?.code).toBe('42501');
    const read = await caller.from('currency_changes').select('*');
    expect(read.error?.code).toBe('42501');
    expect((await log()).length).toBeGreaterThan(0); // CONTROL: there was something to read
  });
});
