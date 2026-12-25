/**
 * The subscriptions page and its Анализи tile before and after the follow-up of 2026-12-25
 * (Niki: an overdue kept one leaves the totals and says so; every one removed; no card heading;
 * the new note), on the LOCAL stack:
 *
 *   node scripts/local-only/app.mjs --port 3013                       (one terminal)
 *   LOOK_PREFIX=after LOOK_OUT=<folder> npm run look -- scripts/local-only/subscriptions-overdue-look.mjs
 *
 * Person A: active (12.99), kept (9.99), kept but no charge for 80 days (35.00), possibly unused.
 * Person B: two subscriptions, both removed. Both people are deleted at the end.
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

export default async function subscriptionsOverdueLook({ page, base, signIn }) {
  const prefix = process.env.LOOK_PREFIX ?? 'look';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'subscriptions-overdue-look');
  mkdirSync(out, { recursive: true });
  /** fullPage: false keeps a scrolled-to element in the picture. */
  const shot = async (name, fullPage = true) => {
    const file = path.join(out, `${prefix}-${name}.png`);
    await page.screenshot({ path: file, fullPage });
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

  const people = [];
  /** A person past progressive disclosure, with history older than three months. */
  const person = async (label, subscriptions) => {
    const email = `subs-overdue-${label}-${Date.now()}@example.test`;
    const password = 'Subs-look-1!';
    const { user } = must(
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { onboarding_completed: true },
      })
    );
    people.push(user.id);
    const [category] = must(
      await admin
        .from('categories')
        .insert({ user_id: user.id, name: 'Абонаменти', color: '#48bb78', type: 'expense' })
        .select('id')
    );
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
    must(
      await admin.from('detected_subscriptions').insert(
        subscriptions.map(([merchant_pattern, estimated_amount, status, days]) => ({
          user_id: user.id,
          currency: 'EUR',
          frequency: 'monthly',
          merchant_pattern,
          estimated_amount,
          status,
          last_seen_at: daysAgo(days).toISOString(),
        }))
      )
    );
    must(
      await admin
        .from('user_feature_state')
        .upsert({ user_id: user.id, transactions_count: 120, days_active: 60 })
    );
    return { email, password };
  };

  const settle = async () => {
    await page.waitForLoadState('networkidle', { timeout: 90_000 }).catch(() => {});
    await page.waitForTimeout(1200);
  };
  const open = async (route) => {
    await page.goto(new URL(route, base).href);
    await page
      .getByRole('heading', { level: 1 })
      .first()
      .waitFor({ timeout: 90_000 })
      .catch(async (error) => {
        await shot('failed');
        throw new Error(`${error.message.split('\n')[0]} at ${page.url()}`);
      });
    await settle();
  };
  /** The Анализи row/tile of subscriptions, as read on screen, scrolled into the screenshot. */
  const tileText = async () => {
    const tile = page.locator('a[href="/insights/subscriptions"]').first();
    await tile.scrollIntoViewIfNeeded();
    return (await tile.innerText()).replace(/\s+/g, ' ').trim();
  };

  const shots = [];
  const checks = {};
  try {
    const a = await person('a', [
      ['netflix', 12.99, 'active', 10],
      ['spotify', 9.99, 'kept', 12],
      ['gym', 35, 'kept', 80],
      ['magazine', 4.99, 'unused', 80],
    ]);
    const b = await person('b', [
      ['netflix', 12.99, 'dismissed', 10],
      ['spotify', 9.99, 'dismissed', 12],
    ]);
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);

    // Person A: the overdue kept one.
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(a.email, a.password);
    await open('/insights/subscriptions');
    await page.getByText('spotify', { exact: true }).waitFor({ timeout: 90_000 });
    await settle();
    shots.push(await shot('a1-desktop'));
    await page.setViewportSize({ width: 430, height: 932 });
    await page.waitForTimeout(500);
    shots.push(await shot('a2-mobile'));
    checks.aHeadings = await page.getByRole('heading').allInnerTexts();
    checks.aNoChargeSince = await page.getByTestId('no-charge-since').allInnerTexts();
    await open('/insights');
    checks.aTile = await tileText();
    shots.push(await shot('a3-mobile-insights', false));

    // Person B: every one removed. A's session AND A's saved figures go first.
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.context().clearCookies();
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await signIn(b.email, b.password);
    await open('/insights/subscriptions');
    shots.push(await shot('b1-mobile-all-removed'));
    checks.bRemovedButton = await page.getByRole('button', { name: /^Премахнати/ }).allInnerTexts();
    checks.bPageText = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
    await open('/insights');
    checks.bTile = await tileText();
    shots.push(await shot('b2-mobile-insights', false));
    return { shots, checks };
  } finally {
    // Every person is deleted even if one delete fails; a failure here never hides the error
    // that brought us here.
    const failures = [];
    for (const id of people) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) failures.push(`${id}: ${error.message}`);
    }
    if (failures.length > 0) console.error(`not deleted: ${failures.join('; ')}`);
  }
}
