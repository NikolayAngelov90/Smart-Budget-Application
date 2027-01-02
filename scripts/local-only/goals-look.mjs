/**
 * Цели in three tabs (17-8) on the LOCAL stack: pictures, page heights, API calls, and the faults
 * that fail it.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production
 *   LOOK_OUT=<folder> npm run look -- scripts/local-only/goals-look.mjs
 *
 * LOOK_OLD=1: the app from before 17-8 (one page): only its picture, height and calls.
 *
 * Two people: one with goals, wishes and a year of history, and one with nothing. It fails when a
 * tab asks for another tab's data, when a text does not fit (also at 125, 150 and 200 % text, in
 * both languages), when Цели is not lit in the bar, when an old link, the back button or the
 * keyboard does not work, and when the form of a new wish is open before its button.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal, newLocalContext } from './guard.mjs';
import { inspect, notGrown, settle, textSizes } from './large-text-look.mjs';
import { seed } from './ui-audit-look.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const phone = (width, height) => ({
  viewport: { width, height },
  isMobile: true,
  hasTouch: true,
});
const SCREENS = {
  320: phone(320, 900),
  360: phone(360, 780),
  430: phone(430, 932),
  768: { viewport: { width: 768, height: 1024 } },
  1440: { viewport: { width: 1440, height: 900 } },
};
/** Each tab: its address, the one endpoint that is its own, and a text only it shows. */
const TABS = {
  goals: { href: '/goals', own: '/api/goals', full: 'Почивка на море' },
  wishlist: { href: '/goals/wishlist', own: '/api/wishlist', full: 'Велосипед' },
  'what-if': { href: '/goals/what-if', own: '/api/what-if', full: '€/мес.' },
};
const OWN = Object.values(TABS).map((tab) => tab.own);

export default async function goalsLook({ page, context, base, signIn }) {
  const old = !!process.env.LOOK_OLD;
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'goals-look');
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
  const password = 'Goals-look-1!';
  const created = [];
  const faults = [];
  const measured = {};
  let screens = 0;
  const fault = (where, list) => faults.push(...list.map((one) => `${where}: ${one}`));

  try {
    const { me } = await seed(admin, password, created);
    must(
      await admin
        .from('goals')
        .update({ current_amount: 420, milestones_celebrated: [25] })
        .eq('user_id', me.id)
        .eq('name', 'Почивка на море')
        .select('id')
        .single()
    );
    const empty = must(
      await admin.auth.admin.createUser({
        email: `goals-look-empty-${Date.now()}@example.test`,
        password,
        email_confirm: true,
        user_metadata: { onboarding_completed: true, language: 'bg' },
      })
    ).user;
    created.push(empty);

    const cookiesOf = async (email) => {
      await context.clearCookies();
      await signIn(email, password);
      await page.goto('about:blank');
      return context.cookies();
    };
    const people = { full: await cookiesOf(me.email), empty: await cookiesOf(empty.email) };

    const open = async (who, width, lang) => {
      const local = await newLocalContext(context.browser(), {
        ...SCREENS[width],
        locale: lang === 'en' ? 'en-GB' : 'bg-BG',
      });
      await local.context.addCookies([
        ...people[who].filter((c) => c.name !== 'NEXT_LOCALE'),
        { name: 'NEXT_LOCALE', value: lang, url: base },
      ]);
      return local.context;
    };
    /** Opens an address on a fresh page; returns the page and the API calls it made. */
    const visit = async (ctx, where, name) => {
      const tab = await ctx.newPage();
      const calls = [];
      tab.on('request', (r) => {
        const { pathname } = new URL(r.url());
        if (pathname.startsWith('/api/')) calls.push(pathname);
      });
      tab.on('response', (r) => {
        if (r.status() >= 400 && r.url().includes('/api/')) {
          fault(name, [`request failed: ${r.status()} ${new URL(r.url()).pathname}`]);
        }
      });
      await tab.goto(new URL(where, base).href);
      await settle(tab);
      return { tab, calls };
    };
    /** The whole page in one picture: the page scrolls inside the shell, so the window grows. */
    const shoot = async (tab, name, width) => {
      const height = await tab.evaluate(() => {
        const inner = document.querySelector('[data-scroll-container]');
        return Math.round(innerHeight - inner.clientHeight + inner.scrollHeight);
      });
      const { viewport } = SCREENS[width];
      await tab.setViewportSize({ width, height: Math.max(height, viewport.height) });
      await tab.waitForTimeout(250);
      await tab.screenshot({ path: path.join(out, `${name}.png`) });
      await tab.setViewportSize(viewport);
      return height;
    };
    const SHOTS = [
      [430, 'bg'],
      [360, 'bg'],
      [360, 'en'],
      [1440, 'bg'],
    ];
    const jobs = [];
    const places = old ? { page: TABS.goals } : TABS;
    for (const who of ['full', 'empty']) {
      for (const [width, lang] of SHOTS) {
        for (const [key, tabInfo] of Object.entries(places)) {
          jobs.push(async () => {
            const name = `${old ? 'before' : 'after'}-${key}-${who}-${width}-${lang}`;
            const ctx = await open(who, width, lang);
            const { tab, calls } = await visit(ctx, tabInfo.href, name);
            const own = calls.filter((c) => OWN.includes(c) || c === '/api/categories');
            const height = await shoot(tab, name, width);
            measured[name] = { height, calls: calls.length, own: [...new Set(own)].sort() };
            if (!old) {
              screens += 1;
              fault(name, await tab.evaluate(inspect));
              const other = own.filter((c) => c !== tabInfo.own);
              if (other.length) fault(name, [`asks for another tab's data: ${other.join(', ')}`]);
              if (!own.includes(tabInfo.own)) fault(name, [`did not ask for ${tabInfo.own}`]);
              const text = await tab.evaluate(
                () => document.querySelector('[data-scroll-container]').innerText
              );
              if (who === 'full' && lang === 'bg' && !text.includes(tabInfo.full)) {
                fault(name, [`missing: ${tabInfo.full}`]);
              }
              if (await tab.locator('[role=dialog]').count()) fault(name, ['a form is open']);
              const lit = await tab.evaluate(
                () =>
                  [...document.querySelectorAll('nav a[href="/goals"]')].filter(
                    (a) =>
                      a.offsetParent !== null &&
                      (a.dataset.active || a.getAttribute('aria-current'))
                  ).length
              );
              if (!lit) fault(name, ['Цели is not lit']);
              const current = await tab.evaluate(
                () =>
                  document
                    .querySelector('[data-scroll-container] nav [aria-current="page"]')
                    ?.getAttribute('href') ?? 'none'
              );
              if (current !== tabInfo.href) fault(name, [`the current tab is ${current}`]);
            }
            await ctx.close();
          });
        }
      }
    }

    if (!old) {
      // Enlarged text, and the form of a new wish with it.
      for (const [width, lang, sizes] of [
        [360, 'bg', [125, 150, 200]],
        [360, 'en', [125, 200]],
        [320, 'bg', [100, 200]],
        [430, 'bg', [125, 200]],
        [768, 'bg', [100, 150, 200]],
        [1440, 'bg', [125, 200]],
      ]) {
        for (const [key, tabInfo] of Object.entries(TABS)) {
          jobs.push(async () => {
            const ctx = await open('full', width, lang);
            const { tab } = await visit(ctx, tabInfo.href, `${key}-${width}`);
            const before = await tab.evaluate(textSizes);
            for (const percent of sizes) {
              const name = `text-${key}-${width}-${lang}-${percent}`;
              await tab.evaluate(
                (p) => (document.documentElement.style.fontSize = `${p}%`),
                percent
              );
              await tab.waitForTimeout(300);
              screens += 1;
              await shoot(tab, name, width);
              fault(name, await tab.evaluate(inspect));
              fault(name, notGrown(before, await tab.evaluate(textSizes), percent, []));
              if (key === 'wishlist') {
                await tab
                  .getByRole('button', { name: lang === 'en' ? 'Add a wish' : 'Добави желание' })
                  .click();
                await tab.getByRole('dialog').waitFor();
                await tab.waitForTimeout(400);
                await tab.screenshot({ path: path.join(out, `${name}-form.png`) });
                const wide = await tab.evaluate(() => {
                  const box = document.querySelector('[role=dialog]').getBoundingClientRect();
                  const past = [
                    ...document.querySelectorAll(
                      '[role=dialog] button, [role=dialog] input, [role=dialog] label, [role=dialog] header'
                    ),
                  ].filter((el) => {
                    const b = el.getBoundingClientRect();
                    return b.right > box.right + 1 || b.left < box.left - 1;
                  });
                  return box.right > innerWidth + 1 || past.length > 0;
                });
                if (wide) fault(name, ['the form does not fit']);
                await tab.keyboard.press('Escape');
                await tab.getByRole('dialog').waitFor({ state: 'detached' });
              }
            }
            await ctx.close();
          });
        }
      }

      // Old links, the back button, the keyboard, and adding a wish.
      jobs.push(async () => {
        const ctx = await open('full', 360, 'bg');
        const { tab } = await visit(ctx, '/goals?new=1', 'old link');
        await tab.getByRole('dialog', { name: 'Създай цел' }).waitFor({ timeout: 5_000 });
        if (new URL(tab.url()).search) fault('old link', ['?new=1 stays in the address']);
        await tab.keyboard.press('Escape');
        await tab.getByRole('dialog').waitFor({ state: 'detached' });

        const tabs = tab.locator('[data-scroll-container] nav a');
        await tabs.first().focus();
        await tab.keyboard.press('Tab');
        await tab.keyboard.press('Enter');
        await tab.waitForURL('**/goals/wishlist');
        await settle(tab);
        await tabs.nth(1).focus();
        await tab.keyboard.press('Tab');
        await tab.keyboard.press('Enter');
        await tab.waitForURL('**/goals/what-if');
        await tab.goBack();
        await tab.waitForURL('**/goals/wishlist');
        await settle(tab);

        await tab.getByRole('button', { name: 'Добави желание' }).click();
        const form = tab.getByRole('dialog', { name: 'Добави желание' });
        await form.getByLabel('Желание').fill('Фотоапарат');
        await form.getByLabel('Цена').fill('249,90');
        await tab.keyboard.press('Enter');
        await form.waitFor({ state: 'detached', timeout: 10_000 });
        await tab.locator('section').getByText('Фотоапарат', { exact: true }).waitFor();
        await tab.goBack();
        await tab.waitForURL('**/goals');
        await settle(tab);
        await tab.getByText('Резервен фонд').waitFor({ timeout: 10_000 });
        measured.walk = 'old link, keyboard, back, a new wish with Enter: done';
        await ctx.close();
      });
    }

    if (process.env.LOOK_ONLY === 'walk') jobs.splice(0, jobs.length - 1);
    const worker = async () => {
      while (jobs.length) {
        await jobs
          .shift()()
          .catch((error) => fault('look', [error.message.split('\n').slice(0, 3).join(' ')]));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (!old && !measured.walk) fault('look', ['the walk did not finish']);
    writeFileSync(path.join(out, 'result.json'), JSON.stringify({ measured, faults }, null, 1));
    if (faults.length)
      throw new Error(`goals-look: ${faults.length} faults\n  ${faults.join('\n  ')}`);
    return { screens, measured };
  } finally {
    await page.close().catch(() => {});
    const ids = created.map((u) => u.id);
    const { error: kept } = await admin.from('transactions').delete().in('user_id', ids);
    if (kept) {
      console.error(`transactions not deleted: ${kept.message}`);
      process.exitCode = 1;
    }
    for (const id of ids) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) {
        console.error(`not deleted: ${id}: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
}
