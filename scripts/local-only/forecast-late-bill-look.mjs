/**
 * The forecast card with a late bill, before and after „Обикновено вече е платено по това време“
 * (Niki, 2026-12-25), on the LOCAL stack:
 *
 *   node scripts/local-only/app.mjs --port 3013                       (one terminal)
 *   LOOK_PREFIX=after LOOK_OUT=<folder> npm run look -- scripts/local-only/forecast-late-bill-look.mjs
 *
 * (Bash. In PowerShell set $env:LOOK_PREFIX / $env:LOOK_OUT first.) "before" is the same with
 * LOOK_PREFIX=before and the app started from a checkout of main before this change (2f9a848),
 * with this file copied in. An "after" run fails unless exactly one row says the new line.
 *
 * A person whose rent (650 €) was paid on the same day in each of the last three months, three
 * days before today, and not yet this month; plus groceries, so the month has an expense and the
 * card shows. The person is deleted at the end.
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

export default async function forecastLateBillLook({ page, base, signIn }) {
  const prefix = process.env.LOOK_PREFIX ?? 'look';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'forecast-late-bill-look');
  mkdirSync(out, { recursive: true });
  const shot = async (name) => {
    const file = path.join(out, `${prefix}-${name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    return file;
  };

  const today = new Date();
  const usualDay = today.getDate() - 3;
  if (usualDay < 1) throw new Error('run this after the 3rd of the month (the bill must be late)');
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  // On the month's last day rule 1 runs first and an unpaid bill leaves the card.
  if (today.getDate() >= lastDay) throw new Error('not on the last day of the month');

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

  const email = `forecast-late-${Date.now()}@example.test`;
  const password = 'Forecast-look-1!';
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
    const rent = await category('Наем', '#3182ce');
    const food = await category('Храна', '#48bb78');
    const spend = (category_id, amount, date, notes) => ({
      user_id: user.id,
      category_id,
      type: 'expense',
      amount,
      currency: 'EUR',
      date: isoDate(date),
      notes,
    });
    const rows = [];
    for (const back of [1, 2, 3]) {
      const month = new Date(today.getFullYear(), today.getMonth() - back, usualDay);
      rows.push(spend(rent, 650, month, 'Наем'));
      rows.push(spend(food, 120, new Date(month.getFullYear(), month.getMonth(), 2), 'Магазин'));
      rows.push(spend(food, 90, new Date(month.getFullYear(), month.getMonth(), 16), 'Магазин'));
    }
    rows.push(spend(food, 60, new Date(today.getFullYear(), today.getMonth(), 2), 'Магазин'));
    must(await admin.from('transactions').insert(rows).select('id'));

    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await page.setViewportSize({ width: 430, height: 932 });
    await signIn(email, password);
    await page.goto(new URL('/insights/forecast', base).href);
    await page
      .getByText('Наем', { exact: true })
      .first()
      .waitFor({ timeout: 90_000 })
      .catch(async (error) => {
        await shot('failed');
        throw new Error(`${error.message.split('\n')[0]} at ${page.url()}`);
      });
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const shots = [await shot('1-mobile-forecast')];
    const rentRow = page
      .getByText('Наем', { exact: true })
      .first()
      .locator('xpath=ancestor::div[3]');
    const checks = {
      usualDay,
      rentRow: (await rentRow.innerText()).replace(/\s+/g, ' ').trim(),
      paidByNow: await page.getByTestId('forecast-usually-paid-by-now').allInnerTexts(),
    };
    if (prefix === 'after' && checks.paidByNow.length !== 1) {
      throw new Error(`expected the line on exactly one row: ${JSON.stringify(checks)}`);
    }
    return { shots, checks };
  } finally {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) console.error(`not deleted: ${user.id}: ${error.message}`);
  }
}
