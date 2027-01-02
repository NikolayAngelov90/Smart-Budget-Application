/**
 * Every area shows the SAME amounts, in the person's base currency, in a real browser:
 *
 *   npm run dev:local                                     (one terminal)
 *   npm run look -- scripts/local-only/currency-look.mjs  (another; fails when one differs)
 *
 * WHY A BROWSER (2026-12-19). Changing the currency passed every test, and the first
 * look at a person on USD showed a euro sign on almost every screen: two hooks kept one
 * cache entry in two shapes, and no test had both. Everybody was on EUR, so nobody could
 * have seen it. So every area that moves to stored amounts adds itself to AREAS below,
 * and its PR runs this (spec-currencies-goals-pdf.md 15.1).
 *
 * It makes a person with euro AND dollar transactions, changes their base currency to USD
 * through the settings screen, as a person would, and reads each area. The expected
 * amounts are worked out here, from the ECB rate the database logged for the change.
 * The app asks the real ECB source for it, so this needs the internet.
 */
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal } from './guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** "2676,00 щ.д." -> { amount: 2676, sign: 'щ.д.' }: the number AND the sign are checked. */
const money = (text) => {
  const [, number, sign] =
    /(-?[\d\s\u00a0\u202f]+,\d{2})[\s\u00a0\u202f]*([^\s,]+)/.exec(text) ?? [];
  if (!number) return { amount: null, sign: text };
  return { amount: Number(number.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')), sign };
};

/** T10 inside a card: how many amounts its figures miss. */
const waitingNote = async (card) => {
  const note = card.getByTestId('not-yet-converted');
  return (await note.count()) ? note.innerText() : 'no note';
};

/** Opens the dashboard's "Покажи още" section, where the forecasts are. */
const openAhead = async (page) => {
  const more = page.getByRole('button', { name: 'Покажи още' });
  if (await more.isVisible()) await more.click();
};

/**
 * Each area: the page it is on, and how to read there whichever of `expected` it shows.
 * ADD AN AREA HERE IN THE PR THAT MOVES IT to stored amounts.
 */
const AREAS = [
  {
    area: 'budgets',
    page: '/dashboard',
    // "0,00 щ.д. от 535,20 щ.д.": a limit typed in euro before the change, on the
    // category whose only amount this month is waiting. Not on 'look expense': the
    // categories screen shows no caption for a category with a budget.
    read: async (page) => {
      const text = await page
        .getByRole('region', { name: 'Състояние на бюджета' })
        .getByText(/ от /)
        .innerText();
      const [spent, limit] = text.split(' от ');
      return { waitingSpent: money(spent), limit: money(limit) };
    },
  },
  {
    area: 'the wishlist',
    page: '/goals/wishlist',
    read: async (page) => ({
      balanceAfter: money(
        (await page.getByText(/^Салдо за месеца след покупката: /).innerText()).split(': ')[1]
      ),
    }),
  },
  {
    area: 'what-if',
    page: '/goals/what-if',
    read: async (page) => {
      const simulator = page.getByRole('region', { name: 'Симулатор „Какво ако“' });
      await simulator.getByText(/^~/).first().waitFor({ timeout: 1000 });
      if (await simulator.getByText('look waiting', { exact: true }).count()) {
        return { monthly: money('a category that is only waiting') };
      }
      const average = await simulator
        .getByText('look history', { exact: true })
        .locator('xpath=../..')
        .getByText(/^~/)
        .innerText();
      return { monthly: money(average.split('/мес')[0]) };
    },
  },
  {
    area: 'values',
    page: '/dashboard',
    read: async (page) => {
      await openAhead(page);
      const row = page.getByText('look value', { exact: true });
      return { wholeExpenses: money(await row.locator('xpath=../../..').innerText()) };
    },
  },
  {
    area: 'heatmap',
    page: '/dashboard',
    // The one day of this month with spending: "19 декември: изхарчени 127,04 щ.д., ..."
    read: async (page) => {
      await openAhead(page);
      const day = page.getByRole('gridcell', { name: /изхарчени/ });
      return { expenses: money(await day.getAttribute('aria-label')) };
    },
  },
  {
    area: 'the household total',
    page: '/household',
    // In the household OWNER's currency, euro, not in this person's: "118,68 €".
    read: async (page) => {
      const name = page.getByText('look household food', { exact: true });
      return { household: money(await name.locator('xpath=../..').innerText()) };
    },
  },
  {
    area: 'the household contributions',
    page: '/household/money',
    read: async (page) => {
      const texts = await page.getByText(/^Внесено: /).allInnerTexts();
      return { household: money(texts.sort().at(-1)) };
    },
  },
  {
    area: 'projections',
    page: '/dashboard',
    read: async (page) => {
      await openAhead(page);
      return {
        monthly: money(
          await page
            .getByLabel(/^Средно\/месец: /)
            .first()
            .innerText()
        ),
      };
    },
  },
  {
    area: 'recovery plans',
    page: '/dashboard',
    // "127,04 щ.д. / 53,52 щ.д.": spent since the plan began, and the target, which was
    // made in euro before the change.
    read: async (page) => {
      await openAhead(page);
      const plan = page.getByRole('region', { name: '30-дневен план за възстановяване' });
      const row = plan.getByText(/ \/ /);
      const note = plan.getByTestId('plan-left-out');
      const [spent, target] = (await row.innerText()).split(' / ');
      return {
        expenses: money(spent),
        previousExpenses: money(target),
        leftOut: (await note.count()) ? await note.innerText() : 'no note',
      };
    },
  },
  {
    area: 'seasonal',
    page: '/dashboard',
    read: async (page) => {
      await openAhead(page);
      return {
        monthly: money(
          await page
            .getByLabel(/ Прогноза: /)
            .first()
            .innerText()
        ),
      };
    },
  },
  {
    area: 'the forecast',
    page: '/dashboard',
    read: async (page) => {
      await openAhead(page);
      const card = page.getByRole('region', { name: 'Прогноза за края на месеца' });
      const row = card.getByText('look expense', { exact: true }).locator('xpath=../..');
      const spent = row.getByText('Изразходвано', { exact: true }).locator('..');
      return { expenses: money(await spent.innerText()), waiting: await waitingNote(card) };
    },
  },
  {
    area: 'the budget score',
    page: '/dashboard',
    // The note is inside the breakdown, which the ring opens.
    read: async (page) => {
      const breakdown = page.getByRole('dialog');
      if (!(await breakdown.isVisible())) {
        await page.getByRole('button', { name: /^Бюджетен резултат: / }).click();
        await breakdown.getByText('Какво формира резултата ви').waitFor();
      }
      return { waiting: await waitingNote(breakdown) };
    },
  },
  {
    area: 'the main card',
    page: '/dashboard',
    read: async (page) => {
      const label = await page
        .getByRole('img', { name: /^Приходи .*, Разходи / })
        .getAttribute('aria-label');
      const [income, expenses] = label.split(', Разходи ');
      return { income: money(income), expenses: money(expenses) };
    },
  },
  {
    area: 'spending by category',
    page: '/dashboard',
    // "Общо: 127,04 щ.д.", the donut's total. The waiting amount is what it used to add.
    read: async (page) => ({
      expenses: money(await page.getByText(/^Общо: /).innerText()),
    }),
  },
  {
    area: 'the categories screen',
    page: '/categories',
    // One card has a caption, "Похарчено този месец", with the amount beside it. The
    // category that only holds the waiting amount must have none.
    read: async (page) => {
      const captions = page.getByText('Похарчено този месец');
      await captions.first().waitFor({ timeout: 1000 });
      const shown = await captions.filter({ visible: true }).count();
      if (shown !== 1) return { expenses: money(`${shown} categories with an amount`) };
      return { expenses: money(await captions.first().locator('..').innerText()) };
    },
  },
  {
    area: 'trends',
    page: '/dashboard',
    read: async (page) => {
      const cells = await page
        .getByRole('table', { name: 'Тенденции в разходите във времето' })
        .getByRole('row')
        .last()
        .getByRole('cell')
        .allInnerTexts();
      return { income: money(cells[1]), expenses: money(cells[2]) };
    },
  },
  {
    area: 'insights',
    page: '/insights',
    // "... (127,04 щ.д. срещу 53,52 щ.д. предходния месец) ..."
    read: async (page) => {
      const text = await page
        .getByText(/нараснаха с .* спрямо миналия месец/)
        .filter({ hasText: 'look expense' })
        .first()
        .innerText();
      const [current, previous] = text.split('(')[1].split(' срещу ');
      return { expenses: money(current), previousExpenses: money(previous) };
    },
  },
  {
    area: 'month over month',
    page: '/dashboard',
    // "127,04 щ.д. срещу 53,52 щ.д.": this month against the last one.
    read: async (page) => {
      const [current, previous] = (
        await page
          .getByRole('listitem')
          .filter({ hasText: 'look expense' })
          .getByText(/ срещу /)
          .innerText()
      ).split(' срещу ');
      return { expenses: money(current), previousExpenses: money(previous) };
    },
  },
  {
    // LAST: it makes the person one who has been away, which no other area expects.
    area: 'the welcome-back summary',
    page: '/dashboard',
    before: async (admin, userId) => {
      const away = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();
      must(
        await admin
          .from('transactions')
          .update({ created_at: away })
          .eq('user_id', userId)
          .select('id')
      );
    },
    read: async (page) => {
      const card = page.getByRole('region', { name: 'Добре дошли отново!' });
      const total = await card.getByText(/^~.*\/мес$/).innerText();
      return {
        typical: money(await card.getByLabel(/^Обичайни месечни разходи: /).innerText()),
        subscriptions: money(total.split('/мес')[0]),
      };
    },
  },
];

const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const round = (amount) => Math.round(amount * 100) / 100;

export default async function currencyLook({ page, context, base, signIn }) {
  const status = execFileSync(
    'npx',
    ['--yes', 'supabase@2.105.0', 'status', '--workdir', ROOT, '-o', 'env'],
    { cwd: tmpdir(), encoding: 'utf8', shell: process.platform === 'win32', stdio: 'pipe' }
  );
  const value = (name) => new RegExp(`^${name}="?([^"\\r\\n]*)`, 'm').exec(status)?.[1];
  assertLocal(value('API_URL'), 'the local stack');
  const admin = createClient(value('API_URL'), value('SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });

  const email = `currency-look-${Date.now()}@example.test`;
  const password = 'currency-look-1!';
  const { user } = must(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { onboarding_completed: true },
    })
  );
  const others = [];
  try {
    const categories = must(
      await admin
        .from('categories')
        .insert(
          ['income', 'expense'].map((type) => ({
            user_id: user.id,
            name: `look ${type}`,
            color: '#38a169',
            type,
          }))
        )
        .select('id, type')
    );
    const date = new Date().toISOString().slice(0, 10);
    const lastMonth = new Date();
    lastMonth.setUTCDate(0); // the last day of the month before
    const row = (type, amount, currency, day = date) => ({
      user_id: user.id,
      category_id: categories.find((c) => c.type === type).id,
      type,
      amount,
      currency,
      date: day,
    });
    must(
      await admin
        .from('transactions')
        .insert([
          row('income', 2500, 'EUR'),
          row('expense', 100, 'EUR'),
          row('expense', 20, 'USD'),
          row('expense', 50, 'EUR', lastMonth.toISOString().slice(0, 10)),
        ])
        .select('id')
    );

    // What the forecasts need before they show anything: a year of history, 50 EUR a
    // month in a category of its own, a values plan, and no waiting to unlock them.
    const only = async (table, values) =>
      must(
        await admin
          .from(table)
          .insert({ user_id: user.id, ...values })
          .select('id')
      )[0].id;
    const history = await only('categories', {
      name: 'look history',
      color: '#3182ce',
      type: 'expense',
    });
    const now = new Date();
    must(
      await admin
        .from('transactions')
        .insert(
          Array.from({ length: 12 }, (_, back) => ({
            ...row('expense', 50, 'EUR'),
            category_id: history,
            date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back - 1, 10))
              .toISOString()
              .slice(0, 10),
          }))
        )
        .select('id')
    );
    await only('value_categories', {
      value_id: await only('user_values', { name: 'look value', priority: 0 }),
      category_id: categories.find((c) => c.type === 'expense').id,
    });
    // A household of somebody on euro, with this person as a member. The owner spent
    // 100 EUR, and 20 USD that the server converted to 18,68 EUR: 118,68 € for everybody.
    const inOwnersCurrency = { amount: 118.68, sign: '€' };
    const owner = must(
      await admin.auth.admin.createUser({ email: `owner-${email}`, password, email_confirm: true })
    ).user;
    others.push(owner.id);
    const { id: household } = must(
      await admin
        .from('households')
        .insert({ name: 'look household', created_by: owner.id })
        .select('id')
        .single()
    );
    must(
      await admin
        .from('household_members')
        .insert([
          { household_id: household, user_id: owner.id, role: 'admin' },
          { household_id: household, user_id: user.id, role: 'member' },
        ])
        .select('id')
    );
    const food = {
      ...row('expense', 100, 'EUR'),
      user_id: owner.id,
      household_id: household,
      category_id: must(
        await admin
          .from('categories')
          .insert({
            user_id: owner.id,
            household_id: household,
            name: 'look household food',
            color: '#d69e2e',
            type: 'expense',
          })
          .select('id')
          .single()
      ).id,
    };
    const inEuro = { base_currency: 'EUR', base_rate: 0.934, base_rate_date: date };
    for (const spent of [food, { ...food, amount: 20, currency: 'USD', ...inEuro }]) {
      must(await admin.from('transactions').insert(spent).select('id'));
    }
    const { preferences } = must(
      await admin.from('user_profiles').select('preferences').eq('id', user.id).single()
    );
    must(
      await admin
        .from('user_profiles')
        .update({ preferences: { ...preferences, disclosure_show_all: true } })
        .eq('id', user.id)
        .select('id')
    );

    // A limit and a price typed in euro: the change converts them too.
    await only('category_budgets', { category_id: history, limit_amount: 500 });
    await only('wishlist_items', { name: 'look bike', price: 100 });

    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    const crashes = [];
    page.on('pageerror', (error) => crashes.push(error.message));
    const open = async (where) => {
      await page.goto(new URL(where, base).href);
      await page.waitForLoadState('networkidle');
    };
    await signIn(email, password);

    // A recovery plan, made with its button while the base is still euro. Its target is
    // last month's 50 EUR, the leanest month of 'look expense'.
    await open('/dashboard');
    await openAhead(page);
    const made = page.waitForResponse(
      (r) => r.url().endsWith('/api/recovery-plan') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Създай моя план за възстановяване' }).click();
    if (!(await made).ok()) throw new Error(`no recovery plan: ${(await made).status()}`);
    // From the day the amounts are dated, which is another one around midnight.
    must(
      await admin
        .from('recovery_plans')
        .update({ start_date: date })
        .eq('user_id', user.id)
        .select('id')
    );

    await open('/settings/preferences');
    await page.getByLabel('Основна валута').first().selectOption('USD');
    const answer = page.waitForResponse(
      (r) => r.url().endsWith('/api/user/profile') && r.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Потвърди' }).click();
    if (!(await answer).ok()) throw new Error(`the change was refused: ${(await answer).status()}`);

    // 10 EUR and 7 USD a month: each keeps the currency it is charged in.
    must(
      await admin
        .from('detected_subscriptions')
        .insert(
          [
            ['look music', 10, 'EUR'],
            ['look films', 7, 'USD'],
          ].map(([merchant_pattern, estimated_amount, currency]) => ({
            user_id: user.id,
            merchant_pattern,
            estimated_amount,
            currency,
            frequency: 'monthly',
            last_seen_at: new Date().toISOString(),
            status: 'active',
          }))
        )
        .select('id')
    );

    // An amount entered after the change, whose rate is not here yet: it converts at the
    // person's next save, not before. It is in NO figure below (T10 says it is waiting).
    const [waiting] = must(
      await admin
        .from('categories')
        .insert({ user_id: user.id, name: 'look waiting', color: '#3182ce', type: 'expense' })
        .select('id')
    );
    must(
      await admin
        .from('transactions')
        .insert({ ...row('expense', 30, 'EUR'), category_id: waiting.id })
        .select('id')
    );

    // Two more: last month, for the areas that only read the past, and in the category
    // with a budget.
    const waitingToo = row('expense', 30, 'EUR');
    must(
      await admin
        .from('transactions')
        .insert([
          {
            ...waitingToo,
            category_id: waiting.id,
            date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10))
              .toISOString()
              .slice(0, 10),
          },
          { ...waitingToo, category_id: history },
        ])
        .select('id')
    );
    // The plan left 'look waiting' out: last month is not known there. It stays out for as
    // long as that amount waits.
    must(
      await admin
        .from('recovery_plans')
        .update({ left_out_category_ids: [waiting.id] })
        .eq('user_id', user.id)
        .select('id')
    );
    // From here on only reads: one that is not there yet is tried again, not waited for.
    page.setDefaultNavigationTimeout(120_000);
    page.setDefaultTimeout(1_000);

    const [change] = must(
      await admin.from('currency_changes').select('rates').eq('user_id', user.id)
    );
    const { rate, date: published } = change.rates.EUR;
    const usd = (amount) => ({ amount, sign: 'щ.д.' });
    // 20 USD was paid in dollars: exactly 20, not 20 converted to euro and back.
    const expected = {
      income: usd(round(2500 * rate)),
      expenses: usd(round(100 * rate) + 20),
      previousExpenses: usd(round(50 * rate)),
      household: inOwnersCurrency,
    };

    expected.leftOut = '1 категория остава извън плана, докато сумите в нея не бъдат преизчислени';
    expected.limit = usd(round(500 * rate));
    expected.waitingSpent = usd(0);
    expected.balanceAfter = usd(
      round(expected.income.amount - expected.expenses.amount - round(100 * rate))
    );

    const wrong = [];
    expected.monthly = usd(round(50 * rate));
    expected.wholeExpenses = usd(Math.round(expected.expenses.amount)); // values are whole
    // The last 6 months and this one: 50 EUR in each of the 6, 50 more last month.
    expected.typical = usd(round((7 * round(50 * rate) + expected.expenses.amount) / 7));
    // This month's two: in 'look waiting' and in 'look history'.
    expected.waiting = '2 суми все още не са преизчислени';
    expected.subscriptions = usd(round(round(10 * rate) + 7));
    for (const { area, page: where, read, before } of AREAS) {
      await before?.(admin, user.id);
      await open(where);
      // The figures come after their page: wait for this area to settle on an answer.
      let shown;
      const matches = () =>
        Object.keys(shown).length > 0 &&
        Object.entries(shown).every(
          ([what, value]) => JSON.stringify(value) === JSON.stringify(expected[what])
        );
      for (let i = 0; i < 40; i++) {
        shown = await read(page).catch((error) => ({ error: error.message.split('\n')[0] }));
        if (matches()) break;
        await page.waitForTimeout(250);
      }
      const ok = matches();
      console.log(`${ok ? 'ok   ' : 'WRONG'} ${area}: ${JSON.stringify(shown)}`);
      if (!ok) wrong.push(area);
    }
    console.log(`expected: ${JSON.stringify(expected)} (1 EUR = ${rate} USD, ECB ${published})`);
    if (crashes.length) wrong.push(`page errors: ${crashes.join(' | ')}`);
    if (wrong.length) throw new Error(`NOT THE SAME AMOUNTS: ${wrong.join(', ')}`);
  } finally {
    for (const id of [user.id, ...others]) must(await admin.auth.admin.deleteUser(id));
  }
}
