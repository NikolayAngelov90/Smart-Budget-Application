/**
 * /budgets (17-5), before and after, on the LOCAL stack:
 *
 *   node scripts/local-only/app.mjs --port 3013                       (one terminal)
 *   LOOK_PREFIX=after LOOK_OUT=<folder> npm run look -- scripts/local-only/budgets-look.mjs
 *
 * (Bash. In PowerShell set $env:LOOK_PREFIX / $env:LOOK_OUT first.) "before" is the same with
 * LOOK_PREFIX=before and the app started from a checkout of main before this change, with this
 * file copied in; it skips /budgets (no such page then).
 *
 * A person with four expense categories, three budgets (one over, one near, one fine) and three
 * months of spending, so the score has something to show. Phone 430 x 932 and desktop
 * 1440 x 900: /budgets, its „Задай бюджет“ open, /categories, Settings → Персонализация, and on
 * the phone the "Още" sheet. An "after" run fails unless /budgets shows the three budgets each
 * with „Редактирай“, the achievements, and the category cards no longer edit a budget.
 * The person is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal } from './guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
/** A DATE column takes the LOCAL yyyy-MM-dd. */
const isoDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const SIZES = [
  ['mobile', { width: 430, height: 932 }],
  ['desktop', { width: 1440, height: 900 }],
];

export default async function budgetsLook({ page, base, signIn }) {
  const prefix = process.env.LOOK_PREFIX ?? 'look';
  const after = prefix === 'after';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'budgets-look');
  mkdirSync(out, { recursive: true });
  const shots = [];
  const shot = async (name, fullPage = true) => {
    const file = path.join(out, `${prefix}-${name}.png`);
    await page.screenshot({ path: file, fullPage });
    shots.push(file);
  };
  const settle = async () => {
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(800);
  };
  const go = async (route, waitText) => {
    await page.goto(new URL(route, base).href);
    await page
      .getByText(waitText, { exact: true })
      .first()
      .waitFor({ timeout: 90_000 })
      .catch(async (error) => {
        await shot('failed');
        throw new Error(`${error.message.split('\n')[0]} at ${page.url()}`);
      });
    await settle();
  };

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

  const email = `budgets-look-${Date.now()}@example.test`;
  const password = 'Budgets-look-1!';
  const { user } = must(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { onboarding_completed: true },
    })
  );
  try {
    const category = async (name, color) =>
      must(
        await admin
          .from('categories')
          .insert({ user_id: user.id, name, color, type: 'expense' })
          .select('id')
          .single()
      ).id;
    const food = await category('Храна', '#48bb78');
    const fun = await category('Развлечения', '#d53f8c');
    const rent = await category('Наем', '#3182ce');
    const travel = await category('Пътуване', '#dd6b20');
    for (const [category_id, limit_amount] of [
      [food, 300],
      [fun, 100],
      [rent, 650],
    ]) {
      must(
        await admin
          .from('category_budgets')
          .insert({ user_id: user.id, category_id, limit_amount })
          .select('id')
      );
    }
    const today = new Date();
    const spend = (category_id, amount, date, notes) => ({
      user_id: user.id,
      category_id,
      type: 'expense',
      amount,
      currency: 'EUR',
      date: isoDate(date),
      notes,
    });
    const day = (back, d) =>
      new Date(today.getFullYear(), today.getMonth() - back, Math.min(d, today.getDate()));
    const rows = [];
    for (const back of [1, 2, 3]) {
      rows.push(spend(rent, 650, day(back, 1), 'Наем'));
      rows.push(spend(food, 140, day(back, 5), 'Магазин'));
      rows.push(spend(food, 110, day(back, 18), 'Магазин'));
      rows.push(spend(fun, 60, day(back, 12), 'Кино'));
    }
    rows.push(spend(rent, 650, day(0, 1), 'Наем'));
    rows.push(spend(food, 150, day(0, 3), 'Магазин'));
    rows.push(spend(food, 115, day(0, 10), 'Магазин'));
    rows.push(spend(fun, 125, day(0, 8), 'Концерт'));
    rows.push(spend(travel, 80, day(0, 6), 'Влак'));
    must(await admin.from('transactions').insert(rows).select('id'));
    const salary = must(
      await admin
        .from('categories')
        .insert({ user_id: user.id, name: 'Заплата', color: '#38a169', type: 'income' })
        .select('id')
        .single()
    ).id;
    must(
      await admin
        .from('transactions')
        .insert({
          user_id: user.id,
          category_id: salary,
          type: 'income',
          amount: 2400,
          currency: 'EUR',
          date: isoDate(day(0, 1)),
          notes: 'Заплата',
        })
        .select('id')
    );

    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await page.setViewportSize(SIZES[0][1]);
    await signIn(email, password);

    const checks = {};
    for (const [size, viewport] of SIZES) {
      await page.setViewportSize(viewport);
      if (after) {
        await go('/budgets', 'Състояние на бюджета');
        await shot(`${size}-1-budgets`);
        if (size === 'mobile') {
          checks.budgetsText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
          checks.editButtons = await page.getByRole('button', { name: 'Редактирай' }).count();
          checks.achievements = await page.getByRole('heading', { name: 'Постижения' }).count();
          checks.groups = await page.getByRole('group').allInnerTexts();
        }
        await page.getByRole('button', { name: 'Задай бюджет' }).click();
        await page.getByLabel('Категория').selectOption({ label: 'Пътуване' });
        await page.waitForTimeout(400);
        await shot(`${size}-2-set-budget-open`, false);
        await page.keyboard.press('Escape');
      }
      await go('/categories', 'Храна');
      await shot(`${size}-3-categories`);
      if (size === 'mobile') {
        checks.categoriesEditBudget = await page
          .getByRole('button', { name: 'Редактирай', exact: true })
          .count();
        checks.categoriesSetLinks = await page
          .getByRole('link', { name: 'Задай бюджет' })
          .evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')))]);
      }
      await go('/settings/personalization', 'Геймификация');
      await shot(`${size}-4-personalization`);
      if (size === 'mobile') {
        checks.personalizationAchievements = await page
          .getByRole('heading', { name: 'Постижения' })
          .count();
        // 17-6: the home page's attention slot links to /budgets („Към бюджетите“).
        await go('/dashboard', 'Последни транзакции');
        checks.dashboardManageHref = await page
          .getByRole('link', { name: 'Към бюджетите' })
          .getAttribute('href');
        await page.getByRole('button', { name: 'Още', exact: true }).click();
        await page.waitForTimeout(600);
        await shot(`${size}-5-more-sheet`, false);
        checks.moreSheetBudgets = await page
          .getByRole('link', { name: 'Бюджети', exact: true })
          .count();
        await page.keyboard.press('Escape');
      }
    }

    if (after) {
      const problems = [];
      if (checks.editButtons !== 3) problems.push('three „Редактирай“ on /budgets');
      if (checks.achievements !== 1) problems.push('the achievements on /budgets');
      if (checks.categoriesEditBudget !== 0) problems.push('no budget editor on /categories');
      if (checks.personalizationAchievements !== 0) problems.push('no achievements in Settings');
      if (checks.dashboardManageHref !== '/budgets') problems.push('home links to /budgets');
      if (!(checks.moreSheetBudgets >= 1)) problems.push('Бюджети in the "Още" sheet');
      if (problems.length)
        throw new Error(`expected ${problems.join('; ')}: ${JSON.stringify(checks)}`);
    }
    delete checks.budgetsText;
    return { shots, checks };
  } finally {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) console.error(`not deleted: ${user.id}: ${error.message}`);
  }
}
