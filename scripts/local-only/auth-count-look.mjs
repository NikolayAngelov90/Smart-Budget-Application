// Used by _bmad-output/implementation-artifacts/session-protection-2026-12-24.md (run with
// `npm run look -- scripts/local-only/auth-count-look.mjs --base http://localhost:3013`, local stack only).
// Does the owner cookie add a request? Count the auth service's /auth/v1/user calls that Kong sees
// per page load (server = the middleware, browser = the page), and time the page's first byte.
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js');
import { assertLocal } from './guard.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kong = (since) =>
  execFileSync('docker', ['logs', '--since', since, 'supabase_kong_smart-budget-application'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\n')
    .filter((l) => l.includes('GET /auth/v1/user'));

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
  const email = `count-${Date.now()}@example.test`;
  const { data } = await admin.auth.admin.createUser({
    email,
    password: 'Count-check-1!',
    email_confirm: true,
    user_metadata: { onboarding_completed: true },
  });
  try {
    await signIn(email, 'Count-check-1!');
    const runs = [];
    for (let i = 0; i < 6; i++) {
      const since = new Date(Date.now() - 500).toISOString();
      await page.goto(new URL('/dashboard', base).href, { waitUntil: 'load' });
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await sleep(2500);
      const ttfb = await page.evaluate(() => {
        const n = performance.getEntriesByType('navigation')[0];
        return Math.round(n.responseStart - n.requestStart);
      });
      const lines = kong(since);
      if (i > 0)
        runs.push({
          server: lines.filter((l) => !/Mozilla/.test(l)).length,
          browser: lines.filter((l) => /Mozilla/.test(l)).length,
          ttfbMs: ttfb,
        });
      await sleep(1200); // Kong's log has second resolution: keep loads apart
    }
    const med = (k) => [...runs.map((r) => r[k])].sort((a, b) => a - b)[2];
    return {
      runs,
      median: { server: med('server'), browser: med('browser'), ttfbMs: med('ttfbMs') },
    };
  } finally {
    await admin.auth.admin.deleteUser(data.user.id);
  }
};
