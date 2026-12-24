// Used by _bmad-output/implementation-artifacts/session-protection-2026-12-24.md (run with
// `npm run look -- scripts/local-only/deep-link-look.mjs --base http://localhost:3013`, local stack only).
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js');
import { assertLocal } from './guard.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async ({ page, base }) => {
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
  const email = `deep-${Date.now()}@example.test`;
  const { data } = await admin.auth.admin.createUser({
    email,
    password: 'Deep-check-1!',
    email_confirm: true,
    user_metadata: { onboarding_completed: true },
  });
  const out = {};
  try {
    for (const target of ['/insights/forecast?view=a&x=1', '/join?token=abc123']) {
      await page.context().clearCookies();
      await page.goto(new URL(target, base).href, { waitUntil: 'load' });
      const atLogin = new URL(page.url());
      const submit = page.locator('form button[type=submit]').first();
      for (let i = 0; i < 20; i++) {
        await page.locator('#email').fill(email);
        await page.locator('#password').fill('Deep-check-1!');
        if (await submit.isEnabled()) break;
        await sleep(400);
      }
      await submit.click();
      await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
      await sleep(1500);
      const landed = new URL(page.url());
      out[target] = {
        sentTo: `${atLogin.pathname}${atLogin.search}`,
        cameBackTo: `${landed.pathname}${landed.search}`,
      };
    }
    // an outside address in ?redirect= stays on this site
    await page.context().clearCookies();
    await page.goto(
      new URL(`/login?redirect=${encodeURIComponent('/\\evil.example')}`, base).href,
      { waitUntil: 'load' }
    );
    const submit = page.locator('form button[type=submit]').first();
    for (let i = 0; i < 20; i++) {
      await page.locator('#email').fill(email);
      await page.locator('#password').fill('Deep-check-1!');
      if (await submit.isEnabled()) break;
      await sleep(400);
    }
    await submit.click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
    await sleep(1500);
    out.outsideRedirect = page.url();
    return out;
  } finally {
    await admin.auth.admin.deleteUser(data.user.id);
  }
};
