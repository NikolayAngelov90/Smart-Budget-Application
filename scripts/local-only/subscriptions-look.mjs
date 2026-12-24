/**
 * The subscriptions page before and after "Remove" (Niki, 2026-12-24), on the LOCAL stack:
 *
 *   node scripts/local-only/app.mjs --port 3013                       (one terminal)
 *   LOOK_PREFIX=after LOOK_OUT=<folder> npm run look -- scripts/local-only/subscriptions-look.mjs
 *
 * Makes a person with four subscriptions (active, kept, unused, removed), opens the kept one —
 * before this change a dead end, with no button at all — and, with LOOK_PREFIX=after, removes
 * it, shows the toast with Undo, and opens the collapsed "Removed" list. Screenshots go to
 * LOOK_OUT. The person is deleted at the end.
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
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000);
/** A DATE column takes the LOCAL yyyy-MM-dd (toISOString shifts it a day east of UTC). */
const isoDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default async function subscriptionsLook({ page, base, signIn }) {
  const prefix = process.env.LOOK_PREFIX ?? 'look';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'subscriptions-look');
  mkdirSync(out, { recursive: true });
  const shot = async (name) => {
    const file = path.join(out, `${prefix}-${name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    return file;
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

  const email = `subs-look-${Date.now()}@example.test`;
  const password = 'Subs-look-1!';
  const { user } = must(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { onboarding_completed: true },
    })
  );
  const shots = [];
  const checks = {};
  try {
    const [category] = must(
      await admin
        .from('categories')
        .insert({ user_id: user.id, name: 'Абонаменти', color: '#48bb78', type: 'expense' })
        .select('id')
    );
    // History older than three months: the page shows its list only then.
    must(
      await admin.from('transactions').insert({
        user_id: user.id,
        category_id: category.id,
        type: 'expense',
        amount: 12.99,
        currency: 'EUR',
        date: isoDate(daysAgo(150)),
        notes: 'Netflix',
      })
    );
    const sub = { user_id: user.id, currency: 'EUR', frequency: 'monthly' };
    must(
      await admin.from('detected_subscriptions').insert([
        {
          ...sub,
          merchant_pattern: 'netflix',
          estimated_amount: 12.99,
          status: 'active',
          last_seen_at: daysAgo(10).toISOString(),
        },
        {
          ...sub,
          merchant_pattern: 'spotify',
          estimated_amount: 9.99,
          status: 'kept',
          last_seen_at: daysAgo(12).toISOString(),
        },
        {
          ...sub,
          merchant_pattern: 'gym',
          estimated_amount: 35,
          status: 'unused',
          last_seen_at: daysAgo(80).toISOString(),
        },
        {
          ...sub,
          merchant_pattern: 'magazine',
          estimated_amount: 4.99,
          status: 'dismissed',
          last_seen_at: daysAgo(40).toISOString(),
        },
      ])
    );

    // Past progressive disclosure ("Appears after 50 transactions"), and in Bulgarian.
    must(
      await admin
        .from('user_feature_state')
        .upsert({ user_id: user.id, transactions_count: 120, days_active: 60 })
    );
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(email, password);
    await page.goto(new URL('/insights/subscriptions', base).href);
    await page
      .getByText('spotify', { exact: true })
      .waitFor({ timeout: 90_000 })
      .catch(async (error) => {
        await shot('failed');
        throw new Error(`${error.message.split('\n')[0]} at ${page.url()}`);
      });
    await page.waitForTimeout(800);
    shots.push(await shot('1-desktop'));

    await page.setViewportSize({ width: 430, height: 932 });
    await page.waitForTimeout(500);
    shots.push(await shot('2-mobile'));

    const kept = page.locator('.chakra-accordion__item').filter({ hasText: 'spotify' });
    await kept.locator('.chakra-accordion__button').click();
    await page.waitForTimeout(600);
    shots.push(await shot('3-mobile-kept-open'));

    if (prefix === 'after') {
      await kept.getByRole('button', { name: 'Премахни' }).click();
      await page.getByText('Абонаментът е премахнат').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(400);
      shots.push(await shot('4-mobile-removed-toast'));
      // Focus goes to the card heading, not <body>, once the row has left.
      checks.focusAfterRemove = await page.evaluate(() => document.activeElement?.textContent);
      // The closed removed list: hidden, and none of its buttons reachable with Tab.
      checks.closedListHidden = !(await page.locator('#subscriptions-removed').isVisible());
      const reached = [];
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        reached.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
      }
      checks.restoreReachedWhileClosed = reached.includes('Върни');
      await page.getByRole('button', { name: 'Премахнати (2)' }).click();
      await page.waitForTimeout(600);
      shots.push(await shot('5-mobile-removed-list'));
      // Restore from the list: the server answers, the row is back, the list has one.
      await page
        .locator('#subscriptions-removed')
        .getByRole('button', { name: 'Върни' })
        .first()
        .click();
      await page.getByText('Абонаментът е върнат').waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Премахнати (1)' }).waitFor({ timeout: 15_000 });
      checks.afterRestore = 'Премахнати (1)';
    }
    return { shots, checks };
  } finally {
    must(await admin.auth.admin.deleteUser(user.id));
  }
}
