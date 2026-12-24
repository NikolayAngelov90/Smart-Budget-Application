// Used by _bmad-output/implementation-artifacts/session-protection-2026-12-24.md (run with
// `npm run look -- scripts/local-only/auth-outage-look.mjs --base http://localhost:3013`, local stack only).
// The auth service does not answer (its container stopped): does the page stay, or go to /login?
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js');
import { assertLocal } from './guard.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AUTH = 'supabase_auth_smart-budget-application';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (r) => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

export default async ({ page, base, signIn }) => {
  const st = execFileSync(
    'npx',
    ['--yes', 'supabase@2.105.0', 'status', '--workdir', ROOT, '-o', 'env'],
    { cwd: tmpdir(), encoding: 'utf8', shell: true, stdio: 'pipe' }
  );
  const v = (n) => new RegExp(`^${n}="?([^"\\r\\n]*)`, 'm').exec(st)?.[1];
  assertLocal(v('API_URL'), 'stack');
  const admin = createClient(v('API_URL'), v('SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });
  const email = `outage-${Date.now()}@example.test`;
  const { data } = await admin.auth.admin.createUser({
    email,
    password: 'Outage-check-1!',
    email_confirm: true,
    user_metadata: { onboarding_completed: true },
  });
  const uid = data.user.id;
  const [cat] = must(
    await admin
      .from('categories')
      .insert({ user_id: uid, name: 'Маркер-О', color: '#2b6cb0', type: 'expense' })
      .select('id')
  );
  must(
    await admin
      .from('transactions')
      .insert({
        user_id: uid,
        category_id: cat.id,
        type: 'expense',
        amount: 42,
        currency: 'EUR',
        date: new Date().toISOString().slice(0, 10),
      })
      .select('id')
  );
  try {
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await signIn(email, 'Outage-check-1!');
    await page.goto(new URL('/dashboard', base).href, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    const before = (await page.locator('body').innerText()).includes('Маркер-О');
    const window_logs = [];
    const probe = () =>
      page.evaluate(() => ({
        cookie: (document.cookie.match(/app-cache-owner=([0-9a-f]{8})/) || [])[1] ?? null,
        saved: (localStorage.getItem('smart-budget-cache-owner') ?? '').slice(0, 8) || null,
        entries: Object.keys(localStorage).filter((k) => k.startsWith('smart-budget-swr-cache'))
          .length,
      }));
    const beforeState = await probe();
    await page.addInitScript(() => {
      const orig = Storage.prototype.removeItem;
      window.__removals = [];
      Storage.prototype.removeItem = function (key) {
        if (key === 'smart-budget-cache-owner')
          window.__removals.push(
            `cookie=${(document.cookie.match(/app-cache-owner=([0-9a-f]{8})/) || [])[1] ?? 'NONE'} saved=${(localStorage.getItem('smart-budget-cache-owner') ?? 'NONE').slice(0, 8)} allCookies=${document.cookie
              .split(';')
              .map((c) => c.trim().split('=')[0])
              .join(',')}`
          );
        return orig.call(this, key);
      };
    });
    page.on('console', (m) => {
      if (/auth|SIGNED|Error/i.test(m.text())) window_logs.push(m.text().slice(0, 200));
    });
    execFileSync('docker', ['stop', AUTH], { stdio: 'ignore' });
    let after;
    try {
      await page.goto(new URL('/dashboard', base).href, { waitUntil: 'load', timeout: 60000 });
      await sleep(4000);
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      after = {
        url: new URL(page.url()).pathname,
        savedFiguresShown: text.includes('Маркер-О'),
        savedInStorage: await page.evaluate(
          () =>
            Object.keys(localStorage).filter((k) => k.startsWith('smart-budget-swr-cache')).length
        ),
        sample: text.slice(0, 160),
        state: await probe(),
        removals: await page.evaluate(() => window.__removals || []),
        logs: window_logs.slice(0, 8),
        beforeState,
      };
    } finally {
      execFileSync('docker', ['start', AUTH], { stdio: 'ignore' });
      for (let i = 0; i < 30; i++) {
        try {
          const r = await fetch(`${v('API_URL')}/auth/v1/health`);
          if (r.ok) break;
        } catch {
          /* starting */
        }
        await sleep(1000);
      }
    }
    return { markerBeforeOutage: before, duringOutage: after };
  } finally {
    await admin.from('transactions').delete().eq('user_id', uid);
    await admin.from('categories').delete().eq('user_id', uid);
    await admin.auth.admin.deleteUser(uid);
  }
};
