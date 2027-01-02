/**
 * The phone's bottom bar before and after 17-12, on the LOCAL stack: screenshots, API calls, the
 * bar's labels and touch targets, and every destination reached by real taps from home.
 *
 *   node scripts/local-only/app.mjs --port 3014 --production
 *   LOOK_APP=before LOOK_OUT=<folder> npm run look -- scripts/local-only/bottom-bar-look.mjs --base http://localhost:3014
 *
 * LOOK_APP=before (main): pictures and API calls only. LOOK_APP=after: also the walks, the labels at
 * a larger text size (the page's root font at 125, 150 and 200 %), and it FAILS on a label that is cut
 * off or outside its tab, a target under 48 px, a page wider than the screen, a wrong highlight, or a
 * destination that takes more than 3 taps or does not open. With a `before` in the same folder it also
 * fails when a page makes more API calls than it did. Everyone created is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal, newLocalContext } from './guard.mjs';
import { seed } from './ui-audit-look.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const phone = (width, height) => ({
  viewport: { width, height },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const SIZES = { 430: phone(430, 932), 360: phone(360, 780) };
/** Narrower than any phone we aim at: the labels must still not touch. */
const NARROW = { 320: phone(320, 640) };
const PAGES = ['dashboard', 'insights', 'budgets', 'goals', 'household', 'categories', 'settings'];
/** Which tab is lit on a page, and whether it is the exact page (aria-current). */
const LIT = {
  '/dashboard': ['/dashboard', true],
  '/transactions': ['/transactions', true],
  '/goals': ['/goals', true],
  '/goals/wishlist': ['/goals', false],
  '/goals/what-if': ['/goals', false],
  '/household': ['/household', true],
  '/household/members': ['/household', false],
  '/insights': ['/dashboard', false],
  '/insights/forecast': ['/dashboard', false],
  '/budgets': ['/dashboard', false],
  '/categories': [null, false],
  '/settings': [null, false],
  '/settings/account': [null, false],
};
/** Every place the sheet led to, by taps from home. A step: a link's address, or a button's name. */
const FROM_SETTINGS = '/categories?from=settings';
const AVATAR = { button: /Потребителско меню/ };
const WALKS = {
  Бюджети: [['/budgets'], '/budgets'],
  Анализи: [['/insights'], '/insights'],
  Цели: [['/goals'], '/goals'],
  Домакинство: [['/household'], '/household'],
  'Категории (от Анализи)': [['/insights/categories', '/categories'], '/categories'],
  'Категории (от Настройки)': [[AVATAR, '/settings', FROM_SETTINGS], '/categories'],
  Настройки: [[AVATAR, '/settings'], '/settings'],
  'Нова категория': [
    ['/insights/categories', '/categories', { button: /Добави категория/, opens: true }],
    '/categories',
  ],
  'Нова цел': [['/goals', { button: /Създай цел|Нова цел|Добави цел/, opens: true }], '/goals'],
  'Назад от Анализи': [['/insights', '/dashboard'], '/dashboard'],
  'Назад от Бюджети': [['/budgets', '/dashboard'], '/dashboard'],
  'Назад от Категории': [
    ['/insights/categories', '/categories', '/insights/categories'],
    '/insights/categories',
  ],
  'Назад от Категории (от Настройки)': [
    [AVATAR, '/settings', FROM_SETTINGS, '/settings'],
    '/settings',
  ],
};

/** In the page: text a row cuts off (its clamp), by what it says. */
const cutOff = () =>
  // Not the latest insights: a feed's preview, one line each by design (17-4).
  [...document.querySelectorAll('[data-hub-row]:not([data-hub-row="/insights/all"]) p')]
    .filter(
      (p) =>
        p.offsetParent && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)
    )
    .map((p) => `„${p.textContent}“ cut off`);

const settle = async (page) => {
  await page.waitForFunction(
    () =>
      !!document.querySelector('h1') && document.querySelectorAll('.chakra-skeleton').length === 0,
    null,
    { timeout: 60_000 }
  );
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
};

/** In the page: the bar's tabs, and what is wrong with them. */
const inspectBar = (enlarged = false) => {
  const bar = [...document.querySelectorAll('nav')].find(
    (n) => getComputedStyle(n).position === 'fixed'
  );
  const tabs = [...bar.querySelectorAll('a, button')].filter(
    (el) => el.getBoundingClientRect().width > 0
  );
  const faults = [];
  const shown = tabs.map((tab) => {
    const box = tab.getBoundingClientRect();
    if (box.width < 48 || box.height < 48) {
      faults.push(`target ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
    return tab.getAttribute('aria-label');
  });
  const texts = [...bar.querySelectorAll('p')].map((p) => {
    const range = document.createRange();
    range.selectNodeContents(p);
    const text = range.getBoundingClientRect();
    return { name: p.textContent, text, lines: range.getClientRects().length };
  });
  for (const [i, { name, text, lines }] of texts.entries()) {
    if (text.left < 0 || text.right > innerWidth) faults.push(`„${name}“ off the screen`);
    if (lines > 1) faults.push(`„${name}“ on ${lines} lines`);
    if (text.bottom > innerHeight) faults.push(`„${name}“ below the screen`);
    const next = texts[i + 1]?.text;
    if (next && text.right + 2 > next.left) faults.push(`„${name}“ touches the next label`);
  }
  if (document.documentElement.scrollWidth > innerWidth) faults.push('page wider than the screen');
  const add = [...bar.querySelectorAll('button')].find((b) => b.offsetWidth >= 50);
  if (!add) faults.push('no +');
  const middle = add?.getBoundingClientRect();
  if (!enlarged && middle && Math.abs(middle.left + middle.width / 2 - innerWidth / 2) > 1) {
    faults.push('the + is not in the middle');
  }
  // Five places of equal width (Niki, 2027-01-02): the same distance between their middles.
  const middles = tabs.map((tab) => {
    const box = tab.getBoundingClientRect();
    return box.left + box.width / 2;
  });
  const steps = middles.slice(1).map((m, i) => m - middles[i]);
  // Enlarged text may widen a place: then only the gaps above count.
  if (!enlarged && Math.max(...steps) - Math.min(...steps) > 1) {
    faults.push(`places ${steps.map(Math.round).join(', ')} px apart`);
  }
  // Each label inside its own place, not only off the next one.
  for (const [i, { name, text }] of texts.entries()) {
    const place = tabs[i].closest('a') ?? tabs[i].parentElement;
    const box = place.getBoundingClientRect();
    if (text.left < box.left - 0.5 || text.right > box.right + 0.5) {
      faults.push(`„${name}“ (${Math.round(text.width)} px) wider than its place`);
    }
  }
  return {
    labelWidths: texts.map(({ text }) => Math.round(text.width * 10) / 10),
    tabs: shown,
    labelPx: getComputedStyle(bar.querySelector('p')).fontSize,
    height: Math.round(bar.getBoundingClientRect().height),
    faults,
  };
};

export default async function bottomBarLook({ page, context, base, signIn }) {
  const app = process.env.LOOK_APP ?? 'after';
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'bottom-bar-look');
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

  const password = 'Bottom-bar-look-1!';
  const created = [];
  const result = { api: {}, bar: {} };
  const faults = [];
  const fault = (where, list) => faults.push(...list.map((f) => `${where}: ${f}`));
  try {
    const { me } = await seed(admin, password, created);
    const nobody = must(
      await admin.auth.admin.createUser({
        email: `bar-nobody-${Date.now()}@example.test`,
        password,
        email_confirm: true,
        user_metadata: { onboarding_completed: true, display_name: 'Ани', language: 'bg' },
      })
    ).user;
    created.push(nobody);

    const signedIn = async (user) => {
      await context.clearCookies();
      await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
      await signIn(user.email, password);
      return context.cookies();
    };
    const open = async (cookies, size, lang) => {
      const local = await newLocalContext(context.browser(), {
        ...{ ...SIZES, ...NARROW }[size],
        locale: lang === 'en' ? 'en-GB' : 'bg-BG',
      });
      await local.context.addCookies([
        ...cookies.filter((c) => c.name !== 'NEXT_LOCALE'),
        { name: 'NEXT_LOCALE', value: lang, url: base },
      ]);
      return local.context;
    };
    const shoot = async (ctx, route, name) => {
      const tab = await ctx.newPage();
      let calls = 0;
      tab.on('request', (r) => {
        if (new URL(r.url()).pathname.startsWith('/api/')) calls += 1;
      });
      await tab.goto(base + route);
      await settle(tab);
      const bar = await tab.evaluate(inspectBar);
      await tab.screenshot({ path: path.join(out, `${app}-${name}.png`) });
      result.api[name] = calls;
      result.bar[name] = bar;
      if (app === 'after') {
        fault(name, bar.faults);
        fault(name, await tab.evaluate(cutOff));
      }
      return tab;
    };

    const mine = await signedIn(me);
    for (const size of Object.keys(SIZES)) {
      const ctx = await open(mine, size, 'bg');
      for (const p of PAGES) await (await shoot(ctx, `/${p}`, `${p}-${size}`)).close();
      await ctx.close();
    }
    const english = await open(mine, 360, 'en');
    for (const p of ['dashboard', 'insights', 'settings']) {
      await (await shoot(english, `/${p}`, `${p}-360-en`)).close();
    }
    const fromSettings = await open(mine, 360, 'bg');
    await (await shoot(fromSettings, FROM_SETTINGS, 'categories-from-settings-360')).close();
    await (await shoot(fromSettings, '/insights/categories', 'insights-categories-360')).close();
    await fromSettings.close();

    if (app === 'after') {
      for (const lang of ['bg', 'en']) {
        const ctx = await open(mine, 320, lang);
        const tab = await ctx.newPage();
        await tab.goto(`${base}/dashboard`);
        await settle(tab);
        const name = `bar-320-${lang}`;
        result.bar[name] = await tab.evaluate(inspectBar, true);
        fault(name, result.bar[name].faults);
        await ctx.close();
      }
      // A larger text size, both languages: the root font, which every size in the app follows.
      const bulgarian = await open(mine, 360, 'bg');
      for (const [lang, ctx] of [
        ['bg', bulgarian],
        ['en', english],
      ]) {
        const tab = await ctx.newPage();
        await tab.goto(`${base}/dashboard`);
        await settle(tab);
        for (const percent of [125, 150, 200]) {
          await tab.evaluate((p) => (document.documentElement.style.fontSize = `${p}%`), percent);
          await tab.waitForTimeout(300);
          const name = `text-${percent}-360-${lang}`;
          result.bar[name] = await tab.evaluate(inspectBar, true);
          fault(name, result.bar[name].faults);
          await tab.screenshot({ path: path.join(out, `after-${name}.png`) });
        }
        await tab.close();
      }

      const tab = await bulgarian.newPage();
      result.lit = {};
      for (const [route, [tabHref, exact]] of Object.entries(LIT)) {
        await tab.goto(base + route);
        await settle(tab);
        const seen = await tab.evaluate(() => {
          const bar = [...document.querySelectorAll('nav')].find(
            (n) => getComputedStyle(n).position === 'fixed'
          );
          const lit = [...bar.querySelectorAll('[data-active]')].map((a) => a.getAttribute('href'));
          const current = [...bar.querySelectorAll('[aria-current]')].map((a) =>
            a.getAttribute('href')
          );
          return { lit, current };
        });
        result.lit[route] = seen;
        const right =
          String(seen.lit) === String(tabHref ? [tabHref] : []) &&
          String(seen.current) === String(exact ? [tabHref] : []);
        if (!right) fault(route, [`highlight ${JSON.stringify(seen)}`]);
      }

      result.taps = {};
      for (const [name, [steps, end]] of Object.entries(WALKS)) {
        await tab.goto(`${base}/dashboard`);
        await settle(tab);
        try {
          for (const step of steps) {
            if (typeof step === 'string') {
              // The first VISIBLE link to it, as a finger finds it. A way back is the page's own:
              // not the bar's tab to the same place.
              const own = name.startsWith('Назад') && step === steps.at(-1) ? ':not(nav *)' : '';
              await tab.locator(`a[href="${step}"]:visible${own}`).first().tap({ timeout: 10_000 });
              await tab.waitForURL((u) => u.pathname + u.search === step, { timeout: 30_000 });
              await settle(tab);
            } else {
              await tab.getByRole('button', { name: step.button }).first().tap({ timeout: 10_000 });
              if (step.opens) await tab.getByRole('dialog').waitFor({ timeout: 10_000 });
              else await tab.waitForTimeout(400);
            }
          }
          const at = new URL(tab.url()).pathname;
          result.taps[name] = steps.length;
          if (at !== end) fault(name, [`ended on ${at}`]);
          if (steps.length > 3 && !name.startsWith('Назад')) fault(name, [`${steps.length} taps`]);
        } catch (error) {
          fault(name, [error.message.split('\n')[0]]);
        }
      }
      await tab.close();
    }

    const theirs = await signedIn(nobody);
    for (const size of Object.keys(SIZES)) {
      const ctx = await open(theirs, size, 'bg');
      const tab = await shoot(ctx, '/household', `household-none-${size}`);
      const titles = await tab.locator('h1, h2, h3').allTextContents();
      if (app === 'after' && titles.filter((x) => x.trim() === 'Домакинство').length !== 1) {
        fault(`household-none-${size}`, [`headings ${titles.join(' | ')}`]);
      }
      await tab.close();
      await ctx.close();
    }

    writeFileSync(path.join(out, `${app}.json`), JSON.stringify(result, null, 1));
    const earlier = path.join(out, 'before.json');
    if (app === 'after' && existsSync(earlier)) {
      const before = JSON.parse(readFileSync(earlier, 'utf8')).api;
      for (const [name, calls] of Object.entries(result.api)) {
        if (!(name in before)) fault(name, ['not in before.json: run LOOK_APP=before again']);
        else if (calls > before[name]) fault(name, [`${calls} API calls, ${before[name]} before`]);
      }
    }
    if (faults.length) throw new Error(`bottom-bar-look:\n  ${faults.join('\n  ')}`);
    return result;
  } finally {
    await page.close().catch(() => {});
    await admin
      .from('transactions')
      .delete()
      .in(
        'user_id',
        created.map((u) => u.id)
      );
    for (const user of created) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) {
        console.error(`not deleted: ${user.id}: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
}
