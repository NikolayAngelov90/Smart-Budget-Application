/**
 * The UI audit (epic: one topic per page), on the LOCAL app only:
 *
 *   npm run dev:local                                   (one terminal)
 *   npm run look -- scripts/local-only/ui-audit-look.mjs (another)
 *
 * It seeds one person with data on every screen (Bulgarian, a household with a second
 * member, a year of history, budgets, goals, a wishlist, values, a digest), then visits
 * every route at 430x932 (touch, 3x) and 1440x900 and, without submitting anything:
 *   - takes a full-page screenshot,
 *   - measures how many screens tall the page is, its headings, the interactive elements
 *     smaller than 44x44, and whether the Tab order follows the reading order,
 *   - runs axe-core (WCAG 2.1 A and AA),
 *   - counts the requests the dashboard makes on load (the baseline for the redesign).
 *
 * AUDIT_ONLY=goals: one signed-in route (without its slash), a quick re-shoot.
 * AUDIT_CONCURRENCY (default 1): how many pages are measured at once.
 * AUDIT_WARMUP (default 1): visit every page once first, so the dev server has compiled it
 * before it is measured; 0 against a production build (`app.mjs --production`, as CI runs it),
 * which has nothing to compile. CI took 18 minutes on the dev server (#190).
 * Output: AUDIT_OUT (a folder; default ./ui-audit-out) with the screenshots and audit.json.
 *
 * AUDIT_GATE=1 makes it the accessibility gate (17-2, run in CI by a11y.yml). It fails when:
 *   - a page has an axe finding of impact critical or serious;
 *   - a page has not exactly one H1;
 *   - the phone run finds a touch target under 44 x 44, or was not measured with a touch
 *     pointer (its sizes would prove nothing);
 *   - what was measured is not what was asked for: the page landed elsewhere or answered
 *     with an error, blocks were still loading after 45 s, an opened state did not open, or
 *     a route or a size is missing from the run.
 * A visually hidden input (1 x 1: a switch, a segmented control) is measured by the label
 * that is its visible target.
 * The seeded people are deleted at the end, also when the run fails half-way.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertLocal, newLocalContext, proveBlocked } from './guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.resolve(process.env.AUDIT_OUT || 'ui-audit-out');
const AXE = readFileSync(path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

export const SIGNED_IN = [
  '/dashboard',
  '/transactions',
  '/categories',
  '/budgets',
  '/goals',
  '/goals/wishlist',
  '/goals/what-if',
  '/insights',
  '/insights/all',
  '/insights/categories',
  '/insights/forecast',
  '/insights/month-over-month',
  '/insights/heatmap',
  '/insights/trends',
  '/insights/projections',
  '/insights/seasonal',
  '/insights/values',
  '/insights/recovery',
  '/insights/subscriptions',
  '/insights/digest',
  '/household',
  '/household/spending',
  '/household/members',
  '/household/sharing',
  '/household/money',
  '/household/goals',
  '/settings',
  '/settings/account',
  '/settings/appearance',
  '/settings/preferences',
  '/settings/notifications',
  '/settings/personalization',
  '/settings/data',
  '/settings/security',
  '/settings/about',
  '/analytics',
  // The invite link's target: it needs a signed-in person and sends anyone else to /login.
  '/join',
];
export const SIGNED_OUT = [
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
];
/** The opened states the run shoots besides each route as it loads. */
export const OPENED = [
  // 17-6: "Покажи още" left with the slim home; the installed app's shortcut opens the form.
  ['/dashboard', 'add'], // /dashboard?action=add-transaction: the transaction form
  ['/categories', 'new'], // /categories?new=1: the category modal, its colour picker
];
/** The page's own deep link to each opened state. */
const OPEN_WITH = { add: '?action=add-transaction', new: '?new=1' };
/** Every measurement a full run must hold: `route (extra)` -> sizes. */
export function expectedRuns() {
  const runs = {};
  for (const route of [...SIGNED_IN, ...SIGNED_OUT]) runs[route] = ['mobile', 'desktop'];
  for (const [route, extra] of OPENED) runs[`${route} (${extra})`] = ['mobile', 'desktop'];
  return runs;
}

/** Runs the tasks (functions returning promises), at most `limit` at a time, in order. */
export async function pool(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

export const SYSTEM_NAMES = {
  salary: 'Salary',
  freelance: 'Freelance',
  rent: 'Rent',
  dining: 'Dining',
  transport: 'Transport',
  utilities: 'Utilities',
  shopping: 'Shopping',
  entertainment: 'Entertainment',
  healthcare: 'Healthcare',
};

const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const day = (d) => d.toISOString().slice(0, 10);

export async function seed(admin, password, created) {
  const make = async (email, name) =>
    must(
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { onboarding_completed: true, display_name: name, language: 'bg' },
      })
    ).user;
  // Recorded as each is made, so a seed that fails half-way still cleans up after itself.
  const remember = (user) => (created.push(user), user);
  const stamp = Date.now();
  const me = remember(await make(`ui-audit-${stamp}@example.test`, 'Мария'));
  const partner = remember(await make(`ui-audit-partner-${stamp}@example.test`, 'Иван'));

  const { preferences } = must(
    await admin.from('user_profiles').select('preferences').eq('id', me.id).single()
  );
  must(
    await admin
      .from('user_profiles')
      .update({ preferences: { ...preferences, language: 'bg', disclosure_show_all: true } })
      .eq('id', me.id)
      .select('id')
  );

  const categories = {};
  const cat = async (user, key, type, color, extra = {}) => {
    const row = must(
      await admin
        .from('categories')
        .insert({
          user_id: user,
          // The name our code writes for a system category (systemCategories.ts).
          name: SYSTEM_NAMES[key],
          system_key: key,
          is_predefined: true,
          type,
          color,
          ...extra,
        })
        .select('id')
        .single()
    );
    return row.id;
  };
  for (const [key, type, color] of [
    ['salary', 'income', '#2f855a'],
    ['freelance', 'income', '#38a169'],
    // The system default red and the old grey preset: neither reaches 4.5:1 with ink or
    // white, so their badges go through the shading path (contrast.ts) in the browser too.
    ['rent', 'expense', '#e53e3e'],
    ['dining', 'expense', '#c05621'],
    ['transport', 'expense', '#2b6cb0'],
    ['utilities', 'expense', '#718096'],
    ['shopping', 'expense', '#b83280'],
    ['entertainment', 'expense', '#d69e2e'],
    ['healthcare', 'expense', '#319795'],
  ]) {
    categories[key] = await cat(me.id, key, type, color);
  }

  const { id: household } = must(
    await admin
      .from('households')
      .insert({ name: 'Нашият дом', created_by: me.id })
      .select('id')
      .single()
  );
  must(
    await admin
      .from('household_members')
      .insert([
        { household_id: household, user_id: me.id, role: 'admin', contribution_percentage: 60 },
        {
          household_id: household,
          user_id: partner.id,
          role: 'member',
          contribution_percentage: 40,
        },
      ])
      .select('id')
  );
  const shared = must(
    await admin
      .from('categories')
      .insert({
        user_id: me.id,
        name: 'Храна за вкъщи',
        type: 'expense',
        color: '#dd6b20',
        household_id: household,
        visibility_level: 'shared',
      })
      .select('id')
      .single()
  ).id;

  // Twelve months back and this month, several amounts a month, all in euro.
  const now = new Date();
  const rows = [];
  const at = (back, dayOfMonth) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, dayOfMonth));
    return d > now ? day(now) : day(d);
  };
  const tx = (user, category, type, amount, date, notes = null, extra = {}) =>
    rows.push({
      user_id: user,
      category_id: category,
      type,
      amount,
      currency: 'EUR',
      date,
      notes,
      ...extra,
    });
  for (let back = 12; back >= 0; back--) {
    const k = 1 + (back % 3) * 0.15;
    tx(me.id, categories.salary, 'income', 2400, at(back, 1), 'Заплата');
    if (back % 2 === 0) tx(me.id, categories.freelance, 'income', 380, at(back, 18));
    tx(me.id, categories.rent, 'expense', 650, at(back, 2), 'Наем');
    tx(me.id, categories.utilities, 'expense', Math.round(95 * k), at(back, 6));
    tx(me.id, categories.dining, 'expense', Math.round(62 * k), at(back, 4), 'Обяд');
    tx(me.id, categories.dining, 'expense', Math.round(48 * k), at(back, 12));
    tx(me.id, categories.dining, 'expense', Math.round(35 * k), at(back, 21));
    tx(me.id, categories.transport, 'expense', 45, at(back, 3), 'Карта за градски транспорт');
    tx(me.id, categories.shopping, 'expense', Math.round(120 * k), at(back, 14));
    tx(me.id, categories.entertainment, 'expense', 15, at(back, 9), 'Стрийминг');
    if (back % 4 === 1) tx(me.id, categories.healthcare, 'expense', 70, at(back, 16));
    tx(me.id, shared, 'expense', Math.round(140 * k), at(back, 7), null, {
      household_id: household,
    });
    tx(partner.id, shared, 'expense', Math.round(110 * k), at(back, 15), null, {
      household_id: household,
    });
  }
  // This month is running high in dining, so the forecast and the budget have something to say.
  tx(me.id, categories.dining, 'expense', 95, at(0, Math.max(1, now.getUTCDate() - 1)), 'Вечеря');
  must(await admin.from('transactions').insert(rows).select('id'));

  const one = async (table, values) =>
    must(await admin.from(table).insert(values).select('id').single()).id;
  await one('category_budgets', {
    user_id: me.id,
    category_id: categories.dining,
    limit_amount: 200,
  });
  await one('category_budgets', {
    user_id: me.id,
    category_id: categories.shopping,
    limit_amount: 250,
  });
  await one('personal_allowances', {
    user_id: me.id,
    household_id: household,
    monthly_amount: 150,
  });
  const goal = await one('goals', {
    user_id: me.id,
    name: 'Почивка на море',
    target_amount: 1500,
    current_amount: 0,
    deadline: day(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 6, 1))),
  });
  await one('goal_contributions', { goal_id: goal, user_id: me.id, amount: 420 });
  await one('goals', {
    user_id: me.id,
    name: 'Резервен фонд',
    target_amount: 3000,
    current_amount: 0,
  });
  await one('goals', {
    user_id: me.id,
    name: 'Нов хладилник',
    target_amount: 900,
    current_amount: 0,
    household_id: household,
  });
  await one('wishlist_items', {
    user_id: me.id,
    name: 'Слушалки',
    price: 180,
    category_id: categories.shopping,
  });
  await one('wishlist_items', { user_id: me.id, name: 'Велосипед', price: 650 });
  const health = await one('user_values', { user_id: me.id, name: 'Здраве', priority: 0 });
  const joy = await one('user_values', { user_id: me.id, name: 'Удоволствия', priority: 1 });
  for (const [value, category] of [
    [health, categories.healthcare],
    [joy, categories.dining],
    [joy, categories.entertainment],
  ]) {
    await one('value_categories', { user_id: me.id, value_id: value, category_id: category });
  }
  await one('streaks', {
    user_id: me.id,
    current_streak: 6,
    longest_streak: 14,
    weekly_streak: 3,
    last_log_date: day(now),
  });
  const weekStart = new Date(now);
  weekStart.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7) - 7);
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  await one('weekly_digests', {
    user_id: me.id,
    week_start: day(weekStart),
    week_end: day(weekEnd),
    total_spending: 312.4,
    previous_week_spending: 268.1,
    spending_change_pct: 16.5,
    top_categories: [
      { category_id: categories.dining, name: 'Dining', color: '#c05621', total: 145 },
    ],
    actionable_highlight: '',
    currency: 'EUR',
  });
  await one('detected_subscriptions', {
    user_id: me.id,
    merchant_pattern: 'Стрийминг',
    estimated_amount: 15,
    currency: 'EUR',
    frequency: 'monthly',
    last_seen_at: new Date().toISOString(),
    status: 'active',
  });
  return { me, partner, email: me.email };
}

/** Everything measured on one page, in the page. */
async function measure(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const interactive = [
      ...document.querySelectorAll(
        'a[href], button, input, select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=menuitem], [role=option], [tabindex]:not([tabindex="-1"])'
      ),
    ].filter(visible);
    // A visually hidden input (1 x 1) is tapped through its label: measure that instead.
    const target = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 1 || r.height > 1) return r;
      const label =
        el.closest('label') || (el.id && document.querySelector(`label[for="${el.id}"]`));
      return label ? label.getBoundingClientRect() : r;
    };
    const small = interactive
      .map((el) => {
        const r = target(el);
        const name = (
          el.getAttribute('aria-label') ||
          el.textContent ||
          el.getAttribute('placeholder') ||
          el.tagName
        )
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40);
        return { name, w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter((t) => t.w < 44 || t.h < 44);
    const headings = [...document.querySelectorAll('h1,h2,h3,h4')]
      .filter(visible)
      .map((h) => `${h.tagName} ${h.textContent.trim().replace(/\s+/g, ' ').slice(0, 50)}`);
    // Reading order versus Tab order: how often Tab jumps clearly upwards.
    const tabbable = interactive.filter((el) => el.tabIndex >= 0 && !el.disabled);
    // As browsers do: positive tabindex first, ascending; then tabindex 0 in document order.
    const rank = (el) => (el.tabIndex > 0 ? el.tabIndex : Infinity);
    const ordered = [...tabbable].sort((a, b) => rank(a) - rank(b));
    let upward = 0;
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1].getBoundingClientRect();
      const cur = ordered[i].getBoundingClientRect();
      if (cur.top + window.scrollY < prev.top + window.scrollY - 80) upward++;
    }
    const cards = [
      ...document.querySelectorAll('main section, main .chakra-card, main [class*="card"]'),
    ].filter(visible).length;
    const axeResult = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      resultTypes: ['violations'],
    });
    // The app scrolls inside its <main>, not the document: measure the tallest scroller.
    const scrollers = [document.documentElement, ...document.querySelectorAll('*')].filter((el) => {
      const s = getComputedStyle(el);
      return (
        el === document.documentElement ||
        (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4)
      );
    });
    const height = Math.max(...scrollers.map((el) => el.scrollHeight));
    return {
      // The touch sizes apply under (pointer: coarse): a phone run without it measures nothing.
      coarse: matchMedia('(pointer: coarse)').matches,
      screens: +(height / window.innerHeight).toFixed(1),
      height,
      headings,
      cards,
      interactive: interactive.length,
      smallTargets: small.length,
      smallExamples: small.slice(0, 8),
      smallAll: small,
      tabJumpsUp: upward,
      axe: axeResult.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.length,
        help: v.help,
        sample: v.nodes.slice(0, 2).map((n) => n.target.join(' ')),
      })),
    };
  });
}

/**
 * What the gate fails on, one line each. Exported for its own test. `expected` (route ->
 * sizes) is the run that must be there; the full run passes expectedRuns().
 */
export function gate(results, expected = {}) {
  const failures = [];
  for (const [route, sizes] of Object.entries(expected)) {
    for (const size of sizes) {
      if (!results.routes[route]?.[size]) failures.push(`${route} [${size}] was not measured`);
    }
  }
  for (const [route, sizes] of Object.entries(results.routes)) {
    const path = route.split(' ')[0];
    for (const [size, m] of Object.entries(sizes)) {
      // What was measured must be what was asked for.
      if (!(m.status >= 200 && m.status < 400) || m.finalUrl !== path) {
        failures.push(
          `${route} [${size}] landed on ${m.finalUrl} (${m.status}): not the page asked for`
        );
      }
      if (m.loaded === false) failures.push(`${route} [${size}] was still loading after 45 s`);
      if (m.opened === false) failures.push(`${route} [${size}] did not open`);
      for (const a of m.axe) {
        if (a.impact === 'critical' || a.impact === 'serious') {
          failures.push(
            `${route} [${size}] axe ${a.id} (${a.impact}) on ${a.nodes}: ${a.sample.join(' | ')}`
          );
        }
      }
      const h1 = m.headings.filter((h) => h.startsWith('H1 ')).length;
      if (h1 !== 1) failures.push(`${route} [${size}] has ${h1} H1 headings, not 1`);
      if (size === 'mobile' && m.coarse !== true) {
        failures.push(
          `${route} [mobile] was measured without a touch pointer: its sizes prove nothing`
        );
      }
      if (size === 'mobile') {
        for (const t of m.smallAll ?? []) {
          failures.push(`${route} [mobile] touch target ${t.w}x${t.h}: ${t.name}`);
        }
      }
    }
  }
  return failures;
}

export default async function uiAudit({ page, context, base, signIn }) {
  // The gate judges a whole run; refuse a partial one before seeding anything.
  if (process.env.AUDIT_GATE === '1' && process.env.AUDIT_ONLY)
    throw new Error('the gate needs the full run: unset AUDIT_ONLY');
  const status = execFileSync(
    'npx',
    ['--yes', 'supabase@2.105.0', 'status', '--workdir', ROOT, '-o', 'env'],
    {
      cwd: tmpdir(),
      encoding: 'utf8',
      shell: process.platform === 'win32',
      stdio: 'pipe',
    }
  );
  const value = (name) => new RegExp(`^${name}="?([^"\\r\\n]*)`, 'm').exec(status)?.[1];
  assertLocal(value('API_URL'), 'the local stack');
  const admin = createClient(value('API_URL'), value('SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  });

  mkdirSync(OUT, { recursive: true });
  const password = 'ui-audit-1!';
  const results = { routes: {}, baseline: {} };
  const created = [];
  let failure;
  const cleanup = [];
  try {
    const people = await seed(admin, password, created);
    // Signed out first: the public pages.
    const out = await newLocalContext(context.browser(), {
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'bg-BG',
    });
    await proveBlocked(out, base);
    await out.context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    const outDesktop = await newLocalContext(context.browser(), {
      viewport: { width: 1440, height: 900 },
      locale: 'bg-BG',
    });
    await proveBlocked(outDesktop, base);
    await outDesktop.context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);

    // Signed in, two sizes.
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'bg', url: base }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(people.email, password);
    const mobile = await newLocalContext(context.browser(), {
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'bg-BG',
    });
    await proveBlocked(mobile, base);
    await mobile.context.addCookies(await context.cookies());
    // A FRESH PAGE FOR EVERY ROUTE. A full-page screenshot in Chromium drops the page's touch
    // emulation, so a reused phone page measured every later route with a fine pointer, where
    // the touch sizes do not apply (found by 17-2: the gate measured 38 px buttons that a phone
    // draws at 44). measure() records the pointer, and the gate fails a phone run without it.
    const fresh = { mobile: () => mobile.context.newPage(), desktop: () => context.newPage() };

    const settle = (p) =>
      p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    // Unfolds the app's fixed-height shell so a full-page screenshot holds the whole page.
    const unfold = (p) =>
      p.evaluate(() => {
        // The tallest element that scrolls on its own, and every container above it.
        const scroller = [...document.querySelectorAll('*')]
          .filter(
            (el) =>
              /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
              el.scrollHeight > el.clientHeight + 4
          )
          .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
        for (let el = scroller; el && el !== document.documentElement; el = el.parentElement) {
          el.style.setProperty('height', 'auto', 'important');
          el.style.setProperty('max-height', 'none', 'important');
          el.style.setProperty('overflow', 'visible', 'important');
        }
      });
    const shoot = async (size, route, extra = '', open = fresh[size]) => {
      const p = await open();
      try {
        await shootOn(p, size, route, extra);
      } finally {
        await p.close();
      }
    };
    const shootOn = async (p, size, route, extra) => {
      const href = new URL(`${route}${OPEN_WITH[extra] ?? ''}`, base).href;
      // Compiled already (the warm-up below): one visit is enough.
      const res = await p.goto(href, { waitUntil: 'load', timeout: 120_000 });
      await settle(p);
      await p.waitForTimeout(800);
      let opened;
      if (OPEN_WITH[extra]) {
        opened = await p
          .getByRole('dialog')
          .first()
          .waitFor({ timeout: 15_000 })
          .then(
            () => true,
            () => false
          );
        await p.waitForTimeout(1000);
      }
      const name = `${size}${route.replace(/\//g, '_') || '_root'}${extra ? `-${extra}` : ''}`;
      // Nothing still loading: a skeleton is a block that has not arrived yet, and a tab numbered
      // -1 is the server's markup before the page's code has started (on a slow runner axe then
      // found a tab with no panel; #216, 2027-01-02).
      const loaded = await p
        .waitForFunction(
          () =>
            document.querySelectorAll('.chakra-skeleton, [role="tab"][id$="--tab--1"]').length ===
            0,
          null,
          { timeout: 45_000 }
        )
        .then(
          () => true,
          () => (console.log(`  ${size} ${route}: still loading after 45 s`), false)
        );
      const m = await measure(p);
      await unfold(p);
      await p.waitForTimeout(300);
      await p.screenshot({
        path: path.join(OUT, `${name}.jpg`),
        fullPage: true,
        type: 'jpeg',
        quality: 70,
      });
      results.routes[`${route}${extra ? ` (${extra})` : ''}`] ??= {};
      results.routes[`${route}${extra ? ` (${extra})` : ''}`][size] = {
        status: res?.status(),
        finalUrl: new URL(p.url()).pathname,
        file: `${name}.jpg`,
        loaded,
        ...(opened === undefined ? {} : { opened }),
        ...m,
      };
      console.log(
        `${size} ${route}${extra ? ` (${extra})` : ''}: ${m.screens} screens, ${m.axe.length} axe rules, ${m.smallTargets} small targets`
      );
    };

    // AUDIT_ONLY=goals (any signed-in route, without its slash): that route alone, a quick
    // re-shoot. The dashboard also opened. The gate is not for a partial run.
    const only = process.env.AUDIT_ONLY;
    if (only && !SIGNED_IN.includes(`/${only}`)) throw new Error(`AUDIT_ONLY: no route /${only}`);
    const limit = Math.max(1, Number(process.env.AUDIT_CONCURRENCY) || 1);
    const signedIn = only ? [`/${only}`] : SIGNED_IN;
    const signedOut = only ? [] : SIGNED_OUT;
    const started = Date.now();
    const lap = (what) => console.log(`-- ${what}: ${Math.round((Date.now() - started) / 1000)} s`);

    // 1. On the dev server, compile every page first: a page measured later is then visited
    //    once. A production build has nothing to compile (AUDIT_WARMUP=0).
    if (process.env.AUDIT_WARMUP !== '0')
      await pool(
        [
          ...signedIn.map((route) => [fresh.desktop, route]),
          ...signedOut.map((route) => [() => outDesktop.context.newPage(), route]),
        ].map(([open, route]) => async () => {
          const p = await open();
          try {
            await p.goto(new URL(route, base).href, { waitUntil: 'load', timeout: 180_000 });
            await settle(p);
          } finally {
            await p.close();
          }
        }),
        limit
      );
    lap('compiled');
    // 2. The pages as they load, phone and desktop side by side.
    await pool(
      signedIn.flatMap((route) => [() => shoot('mobile', route), () => shoot('desktop', route)]),
      limit
    );
    lap('signed-in pages');
    // 3. The opened states, after every page as it loads.
    await pool(
      OPENED.filter(([route]) => !only || route === `/${only}`).flatMap(([route, extra]) => [
        () => shoot('mobile', route, extra),
        () => shoot('desktop', route, extra),
      ]),
      limit
    );
    lap('opened states');
    // 4. The public pages, signed out.
    await pool(
      signedOut.flatMap((route) => [
        () => shoot('mobile', route, '', () => out.context.newPage()),
        () => shoot('desktop', route, '', () => outDesktop.context.newPage()),
      ]),
      limit
    );
    lap('public pages');

    // The dashboard's cost on load: every request after one cold navigation.
    for (const [size, p] of [
      ['mobile', await fresh.mobile()],
      ['desktop', await fresh.desktop()],
    ]) {
      const requests = [];
      const listener = (r) => requests.push(r.url());
      p.on('request', listener);
      const started = Date.now();
      await p.goto(new URL('/dashboard', base).href, { waitUntil: 'load', timeout: 120_000 });
      await settle(p);
      const settled = Date.now() - started;
      p.off('request', listener);
      const api = requests
        .filter((u) => new URL(u).pathname.startsWith('/api/'))
        .map(
          (u) => new URL(u).pathname + new URL(u).search.replace(/today=[^&]*&?|tz=[^&]*&?/g, '')
        );
      const stackHost = new URL(value('API_URL')).host;
      const supabase = requests.filter((u) => new URL(u).host === stackHost).length;
      await p.close();
      results.baseline[size] = {
        requests: requests.length,
        apiRequests: api.length,
        uniqueApi: [...new Set(api.map((u) => u.split('?')[0]))].sort(),
        directSupabase: supabase,
        msToNetworkIdleDev: settled,
      };
    }
  } catch (error) {
    failure = error;
  } finally {
    writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(results, null, 1));
    // EVERY person's transactions first, then each person: a transaction of the partner's
    // in the creator's shared household category blocks deleting the creator otherwise
    // (transactions_category_id_fkey; found by 17-2's review). One failure never leaves
    // the others behind, and is reported after, never instead of, the run's own result.
    for (const person of created) {
      try {
        must(await admin.from('transactions').delete().eq('user_id', person.id).select('id'));
      } catch (error) {
        cleanup.push(`${person.email} (transactions): ${error.message}`);
      }
    }
    for (const person of created) {
      try {
        must(await admin.auth.admin.deleteUser(person.id));
      } catch (error) {
        cleanup.push(`${person.email}: ${error.message}`);
      }
    }
    if (cleanup.length) console.error(`cleanup failed, delete by hand: ${cleanup.join('; ')}`);
  }
  if (failure) throw failure;
  // The verdict is printed even when the cleanup failed; then both are reported.
  let failures = [];
  if (process.env.AUDIT_GATE === '1') {
    failures = gate(results, expectedRuns());
    for (const f of failures) console.log(`GATE ${f}`);
    console.log(
      `accessibility gate: ${Object.keys(results.routes).length} routes, ${failures.length} failure(s)`
    );
  }
  if (cleanup.length) throw new Error('the seeded people were not all deleted');
  if (failures.length)
    throw new Error(`the accessibility gate failed: ${failures.length} failure(s)`);
  return { out: OUT, baseline: results.baseline };
}
