// Used by _bmad-output/implementation-artifacts/session-protection-2026-12-24.md (run with
// `npm run look -- scripts/local-only/session-entry-look.mjs --base http://localhost:3013`, local stack only).
// Person A's session ends without a sign-out; person B enters on the same browser, four ways.
// A's figures must never appear. Worst case on purpose: right before B lands, A's saved cache
// (and A's owner tag) is put back into localStorage, as if nothing had forgotten it.
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js');
import { assertLocal, newLocalContext, proveBlocked } from './guard.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAIL = 'http://127.0.0.1:54324';
const PASSWORD = 'Entry-check-1!';
const must = (r) => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mailLink(email) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const list = await res.json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${MAIL}/api/v1/message/${id}`)).json();
      const text = `${msg.Text ?? ''} ${msg.HTML ?? ''}`;
      const m = text.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+/);
      if (m) return m[0].replace(/&amp;/g, '&');
    }
    await sleep(500);
  }
  throw new Error(`no email for ${email}`);
}

export default async ({ context, base }) => {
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
  const stamp = Date.now();
  const emails = [];
  const mk = async (tag, withData) => {
    const email = `entry-${tag}-${stamp}@example.test`;
    emails.push(email);
    const { data } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { onboarding_completed: true },
    });
    if (withData) {
      const [cat] = must(
        await admin
          .from('categories')
          .insert({ user_id: data.user.id, name: 'Маркер-А', color: '#2b6cb0', type: 'expense' })
          .select('id')
      );
      const today = new Date().toISOString().slice(0, 10);
      must(
        await admin
          .from('transactions')
          .insert(
            [1, 2, 3].map((n) => ({
              user_id: data.user.id,
              category_id: cat.id,
              type: 'expense',
              amount: 10 * n,
              currency: 'EUR',
              date: today,
            }))
          )
          .select('id')
      );
    }
    return email;
  };
  const A = await mk('a', true);
  const B1 = await mk('b1');
  const B3 = await mk('b3');
  const B2 = `entry-b2-${stamp}@example.test`;
  emails.push(B2);

  const results = {};
  try {
    for (const way of ['password', 'confirm-email', 'reset-link', 'google-callback']) {
      const ctx = await newLocalContext(context.browser(), {
        viewport: { width: 1280, height: 1000 },
        locale: 'bg-BG',
      });
      await proveBlocked(ctx, base);
      await ctx.context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
      const p = await ctx.context.newPage();
      const goto = async (path) => {
        await p.goto(new URL(path, base).href, { waitUntil: 'load' });
        await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      };
      // Before React listens, a filled field does not update the form: fill again until enabled.
      const fillUntilEnabled = async (fields, submit) => {
        for (let i = 0; i < 25; i++) {
          for (const [sel, val] of fields) {
            await p.locator(sel).fill('');
            await p.locator(sel).fill(val);
          }
          if (await submit.isEnabled()) return;
          await sleep(400);
        }
      };
      const login = async (email, path = '/login?redirect=/dashboard') => {
        await goto(path);
        const submit = p.locator('form button[type=submit]').first();
        for (let i = 0; i < 20 && !(await submit.isEnabled()); i++) {
          await p.locator('#email').fill(email);
          await p.locator('#password').fill(PASSWORD);
          await sleep(400);
        }
        await p.locator('#email').fill(email);
        await p.locator('#password').fill(PASSWORD);
        await submit.click();
        await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
      };

      // A signs in and the figures are cached
      await login(A);
      await goto('/dashboard');
      await sleep(1500);
      const controlA = (await p.locator('body').innerText()).includes('Маркер-А');
      await goto('/insights/categories');
      await sleep(1000);
      const snapshot = await p.evaluate(() => ({ ...localStorage }));
      // A's session ends without a sign-out (its cookies expire); A's saved cache stays
      await ctx.context.clearCookies({ name: /^sb-.+-auth-token/ });
      const restoreA = () =>
        p.evaluate((s) => {
          for (const [k, val] of Object.entries(s)) localStorage.setItem(k, val);
        }, snapshot);

      // B enters
      if (way === 'password') {
        await goto('/login?redirect=/dashboard');
        await restoreA();
        const submit = p.locator('form button[type=submit]').first();
        await p.locator('#email').fill(B1);
        await p.locator('#password').fill(PASSWORD);
        await submit.click();
        await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
      } else if (way === 'confirm-email') {
        await goto('/signup');
        const submit = p.locator('form button[type=submit]').first();
        await fillUntilEnabled(
          [
            ['#email', B2],
            ['#password', PASSWORD],
            ['#confirmPassword', PASSWORD],
          ],
          submit
        );
        await submit.click();
        await p.waitForURL(/verify-email/, { timeout: 60000 });
        const link = await mailLink(B2);
        await restoreA();
        await p.goto(link, { waitUntil: 'load' });
        await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      } else if (way === 'reset-link') {
        await goto('/forgot-password');
        const submit = p.locator('button[type=submit]').first();
        await fillUntilEnabled([['#email', B3]], submit);
        await submit.click();
        const link = await mailLink(B3);
        await restoreA();
        await p.goto(link, { waitUntil: 'load' });
        await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
        await sleep(2000);
      } else {
        // Google's landing: /auth/callback has set B's session cookies and sent them to '/'. The
        // provider leg cannot run locally; B1's real session cookies stand in for it.
        const other = await newLocalContext(context.browser(), {
          viewport: { width: 1280, height: 1000 },
        });
        await proveBlocked(other, base);
        const q = await other.context.newPage();
        await q.goto(new URL('/login', base).href);
        await q.locator('#email').fill(B1);
        await q.locator('#password').fill(PASSWORD);
        for (
          let i = 0;
          i < 20 && !(await q.locator('form button[type=submit]').first().isEnabled());
          i++
        ) {
          await sleep(400);
          await q.locator('#email').fill(B1);
          await q.locator('#password').fill(PASSWORD);
        }
        await q.locator('form button[type=submit]').first().click();
        await q.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
        const bCookies = (await other.context.cookies()).filter((c) =>
          /^sb-.+-auth-token/.test(c.name)
        );
        await other.context.close();
        await ctx.context.addCookies(bCookies);
        await restoreA();
        await goto('/');
      }
      const landedOn = new URL(p.url()).pathname;
      // ...then B's dashboard, a full load, with A's cache put back and B's answers held 3 s
      await restoreA();
      await p.route('**/api/**', async (r) => {
        await sleep(3000);
        await r.continue().catch(() => {});
      });
      await p.goto(new URL('/dashboard', base).href, { waitUntil: 'load' });
      const seen = [];
      for (let i = 0; i < 14; i++) {
        await sleep(250);
        if ((await p.locator('body').innerText()).includes('Маркер-А')) seen.push(i * 250);
      }
      await p.unroute('**/api/**');
      const finalUrl = new URL(p.url()).pathname;
      const ownerAfter =
        (await ctx.context.cookies()).find((c) => c.name === 'app-cache-owner')?.value ?? null;
      const ownerA = snapshot['smart-budget-cache-owner'] ?? null;
      results[way] = {
        controlAVisibleBeforeExpiry: controlA,
        landedOn,
        dashboardUrl: finalUrl,
        previousPersonVisibleAtMs: seen,
        ownerCookieIsA: ownerAfter !== null && ownerAfter === ownerA,
        ownerCookiePresent: ownerAfter !== null,
      };
      await ctx.context.close();
    }
  } finally {
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of data.users.filter((x) => emails.includes(x.email))) {
      await admin.from('transactions').delete().eq('user_id', u.id);
      await admin.from('categories').delete().eq('user_id', u.id);
      await admin.auth.admin.deleteUser(u.id);
    }
  }
  return results;
};
