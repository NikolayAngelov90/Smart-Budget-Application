/**
 * The household pages before and after the hub (17-7), on the LOCAL stack: screenshots, page
 * height, API calls, and what each person is sent.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production   (this branch; a build)
 *   node scripts/local-only/app.mjs --port 3014 --production   (a checkout of main)
 *   LOOK_BEFORE=http://localhost:3014 LOOK_OUT=<folder> npm run look -- scripts/local-only/household-look.mjs
 *
 * (Bash. In PowerShell set the variables with $env: first.) Without LOOK_BEFORE only this branch.
 *
 * The same three people open both apps: the OWNER (ui-audit-look.mjs's person, with a preset), an
 * ordinary MEMBER of that household (with an allowance of their own) and NOBODY (in no household).
 * For each: /household at phone 430, phone 360, desktop (Bulgarian) and 360 in English, and
 * /household/spending, and /household at 1024 (a small desktop). NOBODY has an
 * invitation waiting. "sent" compares, for the household pages together, which of the routes that can
 * hold another person's data (households, allowance, invitations) answered each person, and with
 * what. FAILS when the two apps sent different things, a text is cut off, a page is wider than the
 * screen, on a desktop a row's value is not at the right of its title, or at 360 px one is not
 * under it. Everyone created is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal, assertLocalApp, newLocalContext } from './guard.mjs';
import { seed } from './ui-audit-look.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const phone = (width, height) => ({
  viewport: { width, height },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
const SHOTS = [
  ['phone', phone(430, 932), 'bg'],
  ['phone360-bg', phone(360, 780), 'bg'],
  ['desktop', { viewport: { width: 1440, height: 900 } }, 'bg'],
  ['desktop1024', { viewport: { width: 1024, height: 768 } }, 'bg'],
  ['phone360-en', phone(360, 780), 'en'],
];
const SUB = ['members', 'sharing', 'money', 'goals'];
/** The reads that can hold another person's data. */
const PERSONAL = /^\/api\/(households|allowance|invitations)/;

/** Opens a page and waits until it has all it asked for. Returns the page and its API calls. */
async function open(context, url) {
  const page = await context.newPage();
  const calls = [];
  const bodies = {};
  page.on('response', async (response) => {
    const { pathname, search } = new URL(response.url());
    if (!pathname.startsWith('/api/')) return;
    calls.push(pathname + search);
    if (PERSONAL.test(pathname)) {
      // An invitation's link names the app that answered: the two differ by their port only.
      bodies[pathname] = await response
        .text()
        .then((text) => text.replaceAll(new URL(response.url()).origin, ''))
        .catch(() => `status ${response.status()}`);
    }
  });
  await page.goto(url);
  await page.waitForFunction(
    () =>
      !!document.querySelector('h1') && document.querySelectorAll('.chakra-skeleton').length === 0,
    null,
    { timeout: 60_000 }
  );
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
  return { page, calls, bodies };
}

/** In the page: how tall its content is, and every text that is cut off or off the screen. */
const inspect = () => {
  const scroller = [...document.querySelectorAll('*')]
    .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 300)
    .sort((a, b) => b.clientHeight - a.clientHeight)[0];
  const content = document.querySelector('h1').closest('.chakra-container');
  const cut = [...content.querySelectorAll('p, dt, dd, h1, h2, [data-hub-row] *')]
    .filter((el) => el.textContent.trim() && getComputedStyle(el).display !== 'none')
    .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)
    .filter((el) => getComputedStyle(el).overflow !== 'visible')
    .map((el) => el.textContent.trim());
  // On a desktop each row's value stands beside its title, not under it.
  const low = [...content.querySelectorAll('[data-hub-row]')]
    .filter((row) => {
      const title = row.querySelector('p').getBoundingClientRect();
      const value = row.querySelector('p').parentElement.nextElementSibling;
      return value && value.getBoundingClientRect().left < title.right;
    })
    .map((row) => row.textContent.trim());
  // At 360 px each row's value stands under its title (Niki, 2027-01-01), starting where it does.
  const beside = [...content.querySelectorAll('[data-hub-row]')]
    .filter((row) => {
      const title = row.querySelector('p').getBoundingClientRect();
      const value = row.querySelector('p').parentElement.nextElementSibling;
      const at = value?.getBoundingClientRect();
      return at && (at.top < title.bottom - 1 || Math.abs(at.left - title.left) > 1);
    })
    .map((row) => row.textContent.trim());
  return {
    low,
    beside,
    content: Math.round(content.getBoundingClientRect().height),
    top: scroller ? Math.ceil(scroller.getBoundingClientRect().top + scroller.scrollHeight) : 0,
    wider: document.documentElement.scrollWidth > window.innerWidth,
    cut,
  };
};

export default async function householdLook({ page, context, base, signIn }) {
  const before = process.env.LOOK_BEFORE;
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'household-look');
  mkdirSync(out, { recursive: true });
  if (before) await assertLocalApp(before);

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

  const password = 'Household-look-1!';
  const created = [];
  try {
    const { me, partner } = await seed(admin, password, created);
    const nobody = must(
      await admin.auth.admin.createUser({
        email: `household-nobody-${Date.now()}@example.test`,
        password,
        email_confirm: true,
        user_metadata: { onboarding_completed: true, display_name: 'Ани', language: 'bg' },
      })
    ).user;
    created.push(nobody);
    // The longest short name of a preset, so 360 px is tested with it.
    const mine = must(
      await admin
        .from('household_members')
        .update({ preset: 'roommates' })
        .eq('user_id', me.id)
        .select('household_id')
        .single()
    );
    must(
      await admin
        .from('personal_allowances')
        .insert({ user_id: partner.id, household_id: mine.household_id, monthly_amount: 80.5 })
        .select('id')
    );

    must(
      await admin
        .from('household_invitations')
        .insert({
          household_id: mine.household_id,
          email: nobody.email,
          invited_by: me.id,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        })
        .select('id')
    );

    const apps = [...(before ? [['before', before]] : []), ['after', base]];
    const result = {};
    for (const [who, user] of Object.entries({ owner: me, member: partner, nobody })) {
      await context.clearCookies();
      await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
      await signIn(user.email, password);
      const cookies = await context.cookies();
      result[who] = {};
      const sent = {};
      for (const [app, url] of apps) {
        const pages = ['/household', ...(who !== 'nobody' ? ['/household/spending'] : [])];
        sent[app] = {};
        const into = (result[who][app] = {});
        for (const [label, options, lang] of SHOTS) {
          const local = await newLocalContext(context.browser(), {
            ...options,
            locale: lang === 'en' ? 'en-GB' : 'bg-BG',
          });
          await local.context.addCookies([
            ...cookies.filter((c) => c.name !== 'NEXT_LOCALE'),
            { name: 'NEXT_LOCALE', value: lang, url },
          ]);
          for (const route of pages) {
            const opened = await open(local.context, url + route);
            const seen = await opened.page.evaluate(inspect);
            Object.assign(sent[app], opened.bodies);
            into[`${route} ${label}`] = {
              height: seen.content,
              api: opened.calls.length,
              householdApi: opened.calls.filter((c) => PERSONAL.test(c)),
              ...(seen.wider ? { WIDER: true } : {}),
              ...(seen.cut.length ? { CUT: seen.cut } : {}),
              ...(!options.isMobile && seen.low.length ? { VALUE_BELOW: seen.low } : {}),
              ...(options.viewport.width < 430 && seen.beside.length
                ? { VALUE_BESIDE: seen.beside }
                : {}),
            };
            // The app scrolls inside its own container: as tall as its content, then captured.
            await opened.page.setViewportSize({
              width: options.viewport.width,
              height: Math.max(options.viewport.height, seen.top + (options.isMobile ? 96 : 24)),
            });
            await opened.page.waitForTimeout(400);
            const name = route === '/household' ? '' : '-spending';
            await opened.page.screenshot({
              path: path.join(out, `${app}${name}-${who}-${label}.png`),
            });
            await opened.page.close();
          }
          if (label === 'phone' && who !== 'nobody') {
            for (const sub of SUB) {
              const opened = await open(local.context, `${url}/household/${sub}`);
              Object.assign(sent[app], opened.bodies);
              await opened.page.close();
            }
          }
          await local.context.close();
        }
      }
      // Sorted, so only the content counts.
      const canon = (v) => JSON.stringify(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
      const differs = Object.keys(sent.after).filter(
        (route) => before && sent.before[route] !== sent.after[route]
      );
      result[who].sent = {
        ...(differs.length ? { differs } : {}),
        routes: Object.keys(sent.after).sort(),
        ...(before ? { sameAsBefore: canon(sent.before) === canon(sent.after) } : {}),
      };
    }
    writeFileSync(path.join(out, 'household-look.json'), JSON.stringify(result, null, 1));
    // Only this branch has to be right; main cut a title off at 360 px.
    const now = JSON.stringify(Object.values(result).map((r) => [r.after, r.sent]));
    const faults = now.match(/WIDER|CUT|VALUE_BELOW|VALUE_BESIDE|"sameAsBefore":false/g);
    if (faults) throw new Error(`household-look: ${faults.join(', ')} (see ${out})`);
    return result;
  } finally {
    await page.close().catch(() => {});
    // Every transaction first: a member's in the owner's category blocks deleting the owner.
    await admin
      .from('transactions')
      .delete()
      .in(
        'user_id',
        created.map((u) => u.id)
      );
    for (const user of created) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) console.error(`not deleted: ${user.id}: ${error.message}`);
    }
  }
}
