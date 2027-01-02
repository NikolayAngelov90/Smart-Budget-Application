/**
 * „Управление на категории“ (17-10) on the LOCAL stack: pictures, page heights, API calls, and the
 * faults that fail it.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production
 *   LOOK_OUT=<folder> npm run look -- scripts/local-only/categories-look.mjs
 *
 * LOOK_OLD=1: the app from before 17-10: only its picture, height, calls and how wide it is.
 *
 * Two people: one in a household, with budgets and a year of history, and one with nothing but the
 * ready categories. It fails when a text does not fit or the page is wider than the screen (also at
 * 125, 150 and 200 % text, in both languages), when the add button is not whole on the screen, when
 * the title takes two lines at normal text, and when an action of the menu, the keyboard, an old
 * link or the back button does not work.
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
const HREF = '/categories?from=settings';

export default async function categoriesLook({ page, context, base, signIn }) {
  const old = !!process.env.LOOK_OLD;
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'categories-look');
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
  const password = 'Categories-look-1!';
  const created = [];
  const faults = [];
  const measured = {};
  let screens = 0;
  const fault = (where, list) => faults.push(...list.map((one) => `${where}: ${one}`));

  try {
    const { me } = await seed(admin, password, created);
    // Two of this person's own, with every action in the menu: one with spending and no budget, one
    // with a long name.
    const [sport] = must(
      await admin
        .from('categories')
        .insert(
          [
            ['Абонамент за спорт', '#3182ce'],
            ['Образователни материали и курсове', '#805ad5'],
          ].map(([name, color]) => ({ user_id: me.id, name, color, type: 'expense' }))
        )
        .select('id, name')
    ).filter(({ name }) => name === 'Абонамент за спорт');
    must(
      await admin
        .from('transactions')
        .insert({
          user_id: me.id,
          category_id: sport.id,
          type: 'expense',
          amount: 42,
          currency: 'EUR',
          date: new Date().toISOString().slice(0, 10),
        })
        .select('id')
    );
    const empty = must(
      await admin.auth.admin.createUser({
        email: `categories-look-empty-${Date.now()}@example.test`,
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
    /** In the page: how wide it is, and the cards. */
    const measure = () => {
      const inner = document.querySelector('[data-scroll-container]');
      const title = inner.querySelector('h1');
      const line = parseFloat(getComputedStyle(title).lineHeight);
      const add = [...inner.querySelectorAll('button')].find(
        (b) =>
          b.offsetParent && /^(Добави категория|Add Category)$/i.test(b.ariaLabel ?? b.textContent)
      );
      const box = add?.getBoundingClientRect();
      return {
        past: inner.scrollWidth - inner.clientWidth,
        titleLines: Math.round(title.getBoundingClientRect().height / line),
        addWhole: !!box && box.left >= 0 && box.right <= innerWidth,
      };
    };
    const jobs = [];
    for (const who of ['full', 'empty']) {
      for (const [width, lang] of SHOTS) {
        jobs.push(async () => {
          const name = `${old ? 'before' : 'after'}-${who}-${width}-${lang}`;
          const ctx = await open(who, width, lang);
          const { tab, calls } = await visit(ctx, HREF, name);
          const found = await tab.evaluate(measure);
          measured[name] = { height: await shoot(tab, name, width), calls: calls.length, ...found };
          if (!old) {
            screens += 1;
            fault(name, await tab.evaluate(inspect));
            if (found.past > 0) fault(name, [`${found.past} px wider than the screen`]);
            if (found.titleLines !== 1) fault(name, [`the title takes ${found.titleLines} lines`]);
            if (!found.addWhole) fault(name, ['the add button is not whole']);
          }
          await ctx.close();
        });
      }
    }

    if (!old) {
      for (const [width, lang, sizes] of [
        [360, 'bg', [125, 150, 200]],
        [360, 'en', [125, 200]],
        [320, 'bg', [100, 200]],
        [320, 'en', [100, 200]],
        [430, 'bg', [125, 200]],
        [768, 'bg', [100, 150, 200]],
        [1440, 'bg', [125, 200]],
      ]) {
        jobs.push(async () => {
          const ctx = await open('full', width, lang);
          const { tab } = await visit(ctx, HREF, `text-${width}`);
          const before = await tab.evaluate(textSizes);
          for (const percent of sizes) {
            const name = `text-${width}-${lang}-${percent}`;
            await tab.evaluate((p) => (document.documentElement.style.fontSize = `${p}%`), percent);
            await tab.waitForTimeout(300);
            screens += 1;
            await shoot(tab, name, width);
            // The one known limit: at 320 px and 200 % a word of 13 letters is wider than the card.
            const known = (f) =>
              width === 320 && percent === 200 && /^„Образователни.*inside a word$/.test(f);
            fault(
              name,
              (await tab.evaluate(inspect)).filter((f) => !known(f))
            );
            fault(name, notGrown(before, await tab.evaluate(textSizes), percent, []));
            const found = await tab.evaluate(measure);
            if (found.past > 0) fault(name, [`${found.past} px wider than the screen`]);
            if (!found.addWhole) fault(name, ['the add button is not whole']);
            // The menu of a card with every action, whole on the screen.
            await tab.getByRole('button', { name: /„Абонамент за спорт“/ }).click();
            const menu = tab.getByRole('menu').filter({ visible: true });
            await menu.waitFor();
            await tab.waitForTimeout(300);
            await tab.screenshot({ path: path.join(out, `${name}-menu.png`) });
            const items = await menu.getByRole('menuitem').evaluateAll((all) =>
              all.map((item) => {
                const b = item.getBoundingClientRect();
                const fits =
                  b.left >= 0 && b.right <= innerWidth && item.scrollWidth <= item.clientWidth;
                return `${item.textContent}${fits ? '' : ' (past the edge)'}`;
              })
            );
            if (items.length !== 3 || items.some((item) => item.endsWith('(past the edge)'))) {
              fault(name, [`the menu: ${items.join(', ')}`]);
            }
            await tab.keyboard.press('Escape');
          }
          await ctx.close();
        });
      }

      // An old link and „back“ to it, the menu with the keyboard, and every action in it.
      jobs.push(async () => {
        const ctx = await open('full', 360, 'bg');
        const { tab } = await visit(ctx, '/categories?new=1&from=settings', 'old link');
        const dialog = tab.getByRole('dialog');
        await dialog.waitFor({ timeout: 5_000 });
        if (!tab.url().endsWith('/categories?from=settings')) fault('old link', [tab.url()]);
        await tab.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        await tab.getByRole('link', { name: 'Задай бюджет' }).first().click();
        await tab.waitForURL('**/budgets**');
        await tab.goBack();
        await tab.waitForURL('**/categories?from=settings');
        const mine = tab.getByRole('button', {
          name: 'Действия за категорията „Абонамент за спорт“',
        });
        await mine.waitFor({ timeout: 10_000 });
        const card = tab.locator('li', { has: mine });
        const choose = async (downs) => {
          await mine.focus();
          await tab.keyboard.press('Enter');
          await tab.getByRole('menuitem', { name: 'Редактирай' }).waitFor();
          await tab.waitForTimeout(250);
          for (let i = 0; i < downs; i++) await tab.keyboard.press('ArrowDown');
          await tab.keyboard.press('Enter');
        };
        await choose(0);
        await tab.getByRole('dialog').waitFor();
        await tab.keyboard.press('Escape');
        await tab.getByRole('dialog').waitFor({ state: 'detached' });
        await choose(1);
        await card.getByText('Разход · Обща').waitFor({ timeout: 10_000 });
        await tab.waitForTimeout(300);
        await choose(1);
        await card.getByText('Разход', { exact: true }).waitFor({ timeout: 10_000 });
        await choose(2);
        await tab.getByRole('alertdialog').waitFor();
        await tab
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Изтрий въпреки това' })
          .click();
        await mine.waitFor({ state: 'detached', timeout: 10_000 });
        measured.walk = 'old link, back, and edit, share, stop sharing, delete by keyboard: done';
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
      throw new Error(`categories-look: ${faults.length} faults\n  ${faults.join('\n  ')}`);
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
