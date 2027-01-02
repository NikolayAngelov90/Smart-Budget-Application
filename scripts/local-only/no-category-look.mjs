/**
 * Every signed-in page for a person with expenses whose category they can no longer read
 * (src/lib/categories/noCategory.ts), on the LOCAL app only:
 *
 *   npm run look -- scripts/local-only/no-category-look.mjs --base http://localhost:3013
 *
 * The audit's person, in Bulgarian, who also spent for three months in a category that the
 * other member shared; then that member stops sharing it. It fails when a page shows the
 * error screen or throws, when a page that lists the person's spending by category does not
 * say „Без категория“, when any page or answer still carries the category's name, or when
 * Undo is offered after the delete was sent.
 * Screenshots: LOOK_OUT (default ./no-category-out).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal } from './guard.mjs';
import { SIGNED_IN, seed } from './ui-audit-look.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.resolve(process.env.LOOK_OUT || 'no-category-out');
const HIDDEN = 'Тайната на Иван';
const SHOWN = 'Без категория';
const MUST_SAY = [
  '/dashboard',
  '/transactions',
  '/transactions?category=none',
  '/insights/categories',
  '/insights/forecast',
  '/insights/month-over-month',
  '/insights/projections',
];
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export default async ({ page, context, base, signIn }) => {
  mkdirSync(OUT, { recursive: true });
  const status = execFileSync(
    'npx',
    ['--yes', 'supabase@2.105.0', 'status', '--workdir', ROOT, '-o', 'env'],
    { cwd: tmpdir(), encoding: 'utf8', shell: true, stdio: 'pipe' }
  );
  const value = (name) => new RegExp(`^${name}="?([^"\\r\\n]*)`, 'm').exec(status)?.[1];
  assertLocal(value('API_URL'), 'stack');
  const admin = createClient(value('API_URL'), value('SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });
  const password = `Look-${Date.now()}!`;
  const created = [];
  const faults = [];
  try {
    await seed(admin, password, created);
    const [me, partner] = created;
    const { household_id } = must(
      await admin.from('household_members').select('household_id').eq('user_id', me.id).single()
    );
    const { id: category_id } = must(
      await admin
        .from('categories')
        .insert({
          user_id: partner.id,
          name: HIDDEN,
          type: 'expense',
          color: '#6b46c1',
          household_id,
        })
        .select('id')
        .single()
    );
    const now = new Date();
    const first = (back) =>
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
        .toISOString()
        .slice(0, 10);
    must(
      await admin
        .from('transactions')
        .insert(
          [0, 1, 2, 3].map((back) => ({
            user_id: me.id,
            category_id,
            household_id,
            type: 'expense',
            amount: back === 0 ? 910 : 300,
            currency: 'EUR',
            date: back === 0 ? now.toISOString().slice(0, 10) : first(back),
            notes: back === 0 ? 'Пазар' : null,
          }))
        )
        .select('id')
    );
    must(
      await admin
        .from('categories')
        .update({ household_id: null })
        .eq('id', category_id)
        .select('id')
    );

    await page.setViewportSize({ width: 430, height: 932 });
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await signIn(me.email, password);
    page.on('response', async (response) => {
      if (!response.url().includes('/api/')) return;
      const body = await response.text().catch(() => '');
      if (body.includes(HIDDEN)) faults.push(`${response.url()} answers the hidden name`);
    });
    let route = '';
    page.on('pageerror', (error) => faults.push(`${route}: ${error.message}`));
    for (route of [...new Set([...SIGNED_IN, ...MUST_SAY])]) {
      if (route === '/join') continue;
      await page.goto(new URL(route, base).href, { waitUntil: 'networkidle' });
      if (MUST_SAY.includes(route)) {
        await page
          .locator('p, span, a', { hasText: SHOWN })
          .first()
          .waitFor({ timeout: 15_000 })
          .catch(() => faults.push(`${route} does not say ${SHOWN}`));
        await page.screenshot({
          path: path.join(OUT, `${route.replace(/\W+/g, '-').slice(1)}.png`),
          fullPage: true,
        });
      }
      const text = await page.locator('body').innerText();
      if (/не можа да се покаже/.test(text)) faults.push(`${route} shows the error screen`);
      if (text.includes(HIDDEN)) faults.push(`${route} shows the hidden name`);
    }

    // The edit form, and Undo after a delete
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(new URL('/transactions?category=none', base).href, {
      waitUntil: 'networkidle',
    });
    // Each row has two of each: the swipe action behind it, then the one a mouse reaches.
    const rows = page.getByRole('button', { name: 'Редактирай транзакция' });
    await rows.nth(1).click();
    await page.getByRole('dialog').getByText(SHOWN).waitFor({ timeout: 15_000 });
    await page.screenshot({ path: path.join(OUT, 'edit-form.png') });
    await page.keyboard.press('Escape');
    const before = await rows.count();
    await page.getByRole('button', { name: 'Изтрий транзакция' }).nth(1).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Изтрий' }).click();
    await page.getByRole('button', { name: 'Отмени' }).last().click();
    await page.waitForTimeout(6000);
    const after = await rows.count();
    if (after !== before) faults.push(`Undo: ${before} rows before, ${after} after`);

    // The pointer stays on the toast, which holds it open: it goes when the delete is sent.
    await page.getByRole('button', { name: 'Изтрий транзакция' }).nth(1).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Изтрий' }).click();
    const undo = page.getByRole('button', { name: 'Отмени' }).last();
    await undo.hover();
    await page.waitForTimeout(4000);
    if (!(await undo.isVisible())) faults.push('the toast went before the delete');
    await page.waitForTimeout(2500);
    if (await undo.isVisible()) faults.push('Undo is still offered after the delete was sent');
    await page.reload({ waitUntil: 'networkidle' });
    if ((await rows.count()) !== before - 2) faults.push('the delete did not go through');
    await context.clearCookies();
    return { faults: [...new Set(faults)] };
  } finally {
    for (const user of created) await admin.auth.admin.deleteUser(user.id);
    if (faults.length) process.exitCode = 1;
  }
};
