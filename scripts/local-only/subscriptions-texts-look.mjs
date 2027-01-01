/**
 * The three subscription texts of 2026-12-25, in a real browser on the LOCAL stack:
 *
 *   node scripts/local-only/app.mjs --port 3013                       (one terminal)
 *   LOOK_OUT=<folder> npm run look -- scripts/local-only/subscriptions-texts-look.mjs
 *
 * The browser answers /api/subscriptions itself: 500; the removed list as null; only ones to
 * check (the real rule decides, from the rows and the day of the latest expense). Fails unless
 * each text is on the screen and Retry asks again. The person is deleted at the end.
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

export default async function subscriptionsTextsLook({ page, base, signIn }) {
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'subscriptions-texts-look');
  mkdirSync(out, { recursive: true });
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
  const email = `subs-texts-${Date.now()}@example.test`;
  const password = 'Subs-look-1!';
  const { user } = must(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { onboarding_completed: true, language: 'bg' },
    })
  );
  try {
    const { preferences } = must(
      await admin.from('user_profiles').select('preferences').eq('id', user.id).single()
    );
    must(
      await admin
        .from('user_profiles')
        .update({ preferences: { ...preferences, language: 'bg', disclosure_show_all: true } })
        .eq('id', user.id)
        .select('id')
    );
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await page.setViewportSize({ width: 430, height: 932 });
    await signIn(email, password);

    const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
    const row = (merchant, state) => ({
      id: merchant,
      user_id: user.id,
      merchant_pattern: merchant,
      estimated_amount: 9.99,
      currency: 'EUR',
      frequency: 'monthly',
      last_seen_at: daysAgo(70),
      status: state,
      created_at: daysAgo(200),
      updated_at: daysAgo(70),
    });
    const body = (over) => ({
      data: [],
      removed: [],
      hasHistory: true,
      lastExpenseOn: daysAgo(1).slice(0, 10),
      count: 0,
      ...over,
    });
    let answer;
    let asked = 0;
    await page.route('**/api/subscriptions', (route) => {
      asked++;
      return route.fulfill(
        answer
          ? { status: 200, contentType: 'application/json', body: JSON.stringify(answer) }
          : { status: 500, contentType: 'application/json', body: '{"error":{"message":"x"}}' }
      );
    });
    const see = async (route, text, shot, scroll = false) => {
      // The saved copy of an earlier answer would hide a failed first load.
      await page.evaluate(() => localStorage.clear());
      await page.goto(new URL(route, base).href);
      const found = page.getByText(text, { exact: true }).locator('visible=true').first();
      await found.waitFor({ timeout: 60_000 });
      if (scroll) await found.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, shot) });
    };
    const PAGE = '/insights/subscriptions';
    await see(PAGE, 'Абонаментите не можаха да се заредят. Опитайте отново.', '1-list-failed.png');
    const before = asked;
    await page.getByRole('button', { name: 'Опитай отново' }).click();
    await page.waitForTimeout(1000);
    if (asked <= before) throw new Error('Retry asked for nothing');

    answer = body({
      data: [{ ...row('netflix', 'active'), last_seen_at: daysAgo(5) }],
      removed: null,
    });
    await see(
      PAGE,
      'Премахнатите абонаменти не можаха да се заредят. Опитайте отново.',
      '2-removed-list-failed.png'
    );
    answer = body({ data: [row('gym', 'unused'), row('radio', 'kept')] });
    await see('/insights', '2 за проверка', '3-to-check.png', true);
    return { asked, retried: true, texts: 3, out };
  } finally {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) console.error(`not deleted: ${user.id}: ${error.message}`);
  }
}
