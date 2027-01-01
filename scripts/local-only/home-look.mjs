/**
 * The home page (/dashboard), before and after the slim home (17-6), on the LOCAL stack:
 * screenshots and load numbers.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production        (one terminal; a build)
 *   LOOK_PREFIX=after LOOK_OUT=<folder> npm run look -- scripts/local-only/home-look.mjs
 *
 * (Bash. In PowerShell set $env:LOOK_PREFIX / $env:LOOK_OUT first.) "before" is the same with
 * LOOK_PREFIX=before and the app built from a checkout of main, with this file and
 * ui-audit-look.mjs's exported seed copied in. A production build, as CI's accessibility gate
 * runs it: the dev server compiles on the first visit and runs React's Strict Mode, which
 * doubles requests; neither is what a person gets.
 *
 * Two people:
 *   - light: shaped like the production baseline's QA account (56 transactions over the last
 *     three months, the 9 system categories, no budgets, goals or household);
 *   - heavy: the UI audit's person (a year of history, budgets, goals, a wishlist, values, a
 *     digest, a household with a second member; ui-audit-look.mjs's seed).
 *
 * For each person and each profile (phone 430 x 932, touch, 3x; desktop 1440 x 900):
 *   - a full-page screenshot of /dashboard, Bulgarian;
 *   - LOOK_RUNS (default 5) FIRST visits: a fresh browser context with the signed-in cookies
 *     copied (empty cache, empty localStorage, no service worker), as the baseline was measured;
 *   - after each first visit, a REPEAT visit in the same context (the saved figures in place).
 * Each visit counts every request, the API calls (/api/...), the distinct API routes, and times
 * "ready": the H1 is there, no skeleton is left, the document is complete (the baseline's
 * definition). Writes LOOK_OUT/<prefix>-home-load.json. Everyone created is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal, newLocalContext, proveBlocked } from './guard.mjs';
import { seed, SYSTEM_NAMES } from './ui-audit-look.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const isoDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const stats = (xs) => ({
  median: median(xs),
  min: Math.min(...xs),
  max: Math.max(...xs),
  runs: xs,
});

const PHONE360 = {
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

/**
 * A whole-page capture at the page's OWN height. The app scrolls inside its own container, so a
 * "full page" screenshot stops at the viewport; the viewport is made as tall as that container's
 * content (its top, plus what it scrolls, plus the bottom navigation on a phone), then captured.
 */
async function shoot({ base, context, cookies, out, file, options, lang }) {
  const local = await newLocalContext(context.browser(), {
    ...options,
    locale: lang === 'en' ? 'en-GB' : 'bg-BG',
  });
  try {
    await local.context.addCookies([
      ...cookies.filter((c) => c.name !== 'NEXT_LOCALE'),
      { name: 'NEXT_LOCALE', value: lang, url: base },
    ]);
    const page = await local.context.newPage();
    await page.goto(new URL('/dashboard', base).href);
    await page.waitForFunction(
      () =>
        !!document.querySelector('h1') &&
        document.querySelectorAll('.chakra-skeleton').length === 0,
      null,
      { timeout: 60_000 }
    );
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const height = await page.evaluate(() => {
      const scrollers = [...document.querySelectorAll('*')].filter((el) => {
        const y = getComputedStyle(el).overflowY;
        return (y === 'auto' || y === 'scroll') && el.scrollHeight > el.clientHeight;
      });
      const main = scrollers.sort((a, b) => b.clientHeight - a.clientHeight)[0];
      const below = window.innerWidth < 768 ? 96 : 24;
      return main
        ? Math.ceil(main.getBoundingClientRect().top + main.scrollHeight + below)
        : document.documentElement.scrollHeight;
    });
    await page.setViewportSize({
      width: options.viewport.width,
      height: Math.max(options.viewport.height, Math.min(height, 8000)),
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(out, file) });
  } finally {
    await local.context.close();
  }
}

const PROFILES = {
  phone: {
    viewport: { width: 430, height: 932 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
  desktop: { viewport: { width: 1440, height: 900 } },
};

const SHOTS = [
  ['phone', null, 'bg'],
  ['desktop', null, 'bg'],
  ['phone360-bg', PHONE360, 'bg'],
  ['phone360-en', PHONE360, 'en'],
].map(([label, options, lang]) => [label, options ?? PROFILES[label], lang]);

/** The light person: 56 transactions over the last three months, the system categories. */
async function seedLight(admin, password, created) {
  const user = must(
    await admin.auth.admin.createUser({
      email: `home-light-${Date.now()}@example.test`,
      password,
      email_confirm: true,
      user_metadata: { onboarding_completed: true, display_name: 'Лек', language: 'bg' },
    })
  ).user;
  created.push(user);
  const ids = {};
  for (const [key, type, color] of [
    ['salary', 'income', '#2f855a'],
    ['freelance', 'income', '#38a169'],
    ['rent', 'expense', '#e53e3e'],
    ['dining', 'expense', '#c05621'],
    ['transport', 'expense', '#2b6cb0'],
    ['utilities', 'expense', '#718096'],
    ['shopping', 'expense', '#b83280'],
    ['entertainment', 'expense', '#d69e2e'],
    ['healthcare', 'expense', '#319795'],
  ]) {
    ids[key] = must(
      await admin
        .from('categories')
        .insert({
          user_id: user.id,
          name: SYSTEM_NAMES[key],
          system_key: key,
          is_predefined: true,
          type,
          color,
        })
        .select('id')
        .single()
    ).id;
  }
  const now = new Date();
  const rows = [];
  const spend = ['dining', 'transport', 'shopping', 'entertainment', 'utilities', 'healthcare'];
  for (let i = 0; i < 56; i++) {
    const back = Math.floor((i * 85) / 56); // spread over the last ~85 days
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const income = i % 14 === 0;
    rows.push({
      user_id: user.id,
      category_id: income ? ids.salary : ids[spend[i % spend.length]],
      type: income ? 'income' : 'expense',
      amount: income ? 1800 : 12 + ((i * 37) % 90),
      currency: 'EUR',
      date: isoDate(date),
      notes: income ? 'Заплата' : 'Покупка',
    });
  }
  must(await admin.from('transactions').insert(rows).select('id'));
  return { email: user.email };
}

export default async function homeLook({ page, context, base, signIn }) {
  const prefix = process.env.LOOK_PREFIX ?? 'look';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'home-look');
  const runs = Number(process.env.LOOK_RUNS ?? 5);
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

  const password = 'Home-look-1!';
  const created = [];
  const result = { prefix, base, runs, people: {} };
  try {
    const people = {
      light: await seedLight(admin, password, created),
      heavy: await seed(admin, password, created),
    };

    for (const [who, person] of Object.entries(people)) {
      await context.clearCookies();
      await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
      await page.setViewportSize(PROFILES.desktop.viewport);
      await signIn(person.email, password);
      const cookies = await context.cookies();
      result.people[who] = {};

      // Screenshots, Bulgarian at both measured sizes, and 360 px wide in both languages.
      for (const [label, options, lang] of SHOTS) {
        await shoot({
          base,
          context,
          cookies,
          out,
          file: `${prefix}-${who}-${label}.png`,
          options,
          lang,
        });
      }

      for (const [profile, options] of Object.entries(PROFILES)) {
        const first = { requests: [], api: [], routes: [], ready: [] };
        const repeat = { requests: [], api: [], routes: [], ready: [] };
        let routeNames;
        for (let run = 0; run < runs; run++) {
          const local = await newLocalContext(context.browser(), { ...options, locale: 'bg-BG' });
          await proveBlocked(local, base);
          await local.context.addCookies(cookies);
          const visitPage = await local.context.newPage();
          const visit = async (into) => {
            const seen = [];
            const onRequest = (r) => seen.push(r.url());
            visitPage.on('request', onRequest);
            const started = Date.now();
            await visitPage.goto(new URL('/dashboard', base).href, { waitUntil: 'commit' });
            await visitPage.waitForFunction(
              () =>
                document.readyState === 'complete' &&
                !!document.querySelector('h1') &&
                document.querySelectorAll('.chakra-skeleton').length === 0,
              null,
              { timeout: 60_000, polling: 50 }
            );
            const ready = Date.now() - started;
            await visitPage.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
            visitPage.off('request', onRequest);
            const api = seen.filter((u) => new URL(u).pathname.startsWith('/api/'));
            const routes = [...new Set(api.map((u) => new URL(u).pathname))].sort();
            into.calls ??= api.map((u) => new URL(u).pathname + new URL(u).search).sort();
            into.requests.push(seen.length);
            into.api.push(api.length);
            into.routes.push(routes.length);
            into.ready.push(ready);
            return routes;
          };
          routeNames = await visit(first);
          if (run === 0 && who === 'light') result.people.light[`${profile}Routes`] = routeNames;
          if (run === 0 && who === 'heavy') result.people.heavy[`${profile}Routes`] = routeNames;
          await visit(repeat);
          await local.context.close();
        }
        const summarise = (v) => ({
          requests: stats(v.requests),
          api: stats(v.api),
          apiRoutes: stats(v.routes),
          readyMs: stats(v.ready),
        });
        result.people[who][profile] = {
          first: { ...summarise(first), calls: first.calls },
          repeat: { ...summarise(repeat), calls: repeat.calls },
        };
      }
    }
    writeFileSync(path.join(out, `${prefix}-home-load.json`), JSON.stringify(result, null, 1));
    return result;
  } finally {
    for (const user of created) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) console.error(`not deleted: ${user.id}: ${error.message}`);
    }
  }
}
