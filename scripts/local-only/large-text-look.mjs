/**
 * The home page and the header with enlarged text (WCAG 1.4.4: usable up to 200 %), on the LOCAL
 * stack, in both languages, with everyday amounts and with seven-digit ones.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production
 *   LOOK_OUT=<folder> npm run look -- scripts/local-only/large-text-look.mjs
 *
 * It FAILS on a word broken over two lines, text over other text, text cut off or closer than 4 px
 * to the edge of its card, anything past the edge of the screen, and sideways scrolling. The text
 * size is the page's root font, which every size in the app follows.
 *
 * LOOK_MAIN=http://localhost:<port> (the app from main, on the same stack): also fails when a
 * pixel visibly differs from it at 100 %. Same person and same data, so nothing else can differ.
 * LOOK_PAGES=1: also lists, without failing, the other pages that break at 200 %.
 * Everyone created is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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
/** Tall, so the whole page is in the picture; only the width matters to the layout. */
const SCREENS = {
  320: { width: 320, height: 3300 },
  360: { width: 360, height: 3300 },
  430: { width: 430, height: 3300 },
  992: { width: 992, height: 1100 },
  1280: { width: 1280, height: 1100 },
};
const TEXT = [100, 125, 150, 200];
const OTHER_PAGES = [
  'transactions',
  'goals',
  'household',
  'insights',
  'budgets',
  'categories',
  'settings',
];

/** The other cards the home page may show (the person's own is a budget over its limit). */
const CARDS = {
  notices: {
    item: {
      kind: 'notices',
      notices: [
        {
          id: 'n-1',
          kind: 'household_now_yours',
          cause: 'household_transfer',
          params: { household: 'Семейство Петрови' },
        },
      ],
    },
  },
  firstTransaction: { item: { kind: 'firstTransaction' } },
  welcomeBack: {
    item: {
      kind: 'welcomeBack',
      reengagement: {
        summary: {
          lapsed_days: 21,
          last_active_date: '2026-12-10',
          typical_monthly_spend: 1234567.89,
          active_subscription_count: 3,
          active_subscription_monthly_total: 45.5,
          goals: [{ id: 'g-1', name: 'Почивка в Гърция', pct: 45 }],
          recommended_action: 'Добави последните си разходи, за да е точен бюджетът.',
          baseCurrency: 'EUR',
          pendingCount: 0,
        },
      },
    },
  },
  comeback: {
    item: {
      kind: 'comeback',
      comeback: {
        challenge: {
          id: 'c-1',
          started_at: '2027-01-01T08:00:00Z',
          expires_at: '2099-01-01T08:00:00Z',
          target_count: 5,
          previous_streak: 24,
          status: 'active',
          completed_at: null,
        },
        loggedCount: 2,
      },
    },
  },
  feature: {
    disclosure: {
      transactionsCount: 20,
      daysActive: 9,
      unlocked: ['heatmap'],
      pending: ['heatmap'],
    },
  },
};

const settle = async (page) => {
  await page.waitForFunction(
    () =>
      !!document.querySelector('h1') && document.querySelectorAll('.chakra-skeleton').length === 0,
    null,
    { timeout: 60_000 }
  );
  await page.waitForLoadState('networkidle', { timeout: 30_000 });
  // The balance counts up and the bar grows on the first load (under 1 s).
  await page.waitForTimeout(1_200);
};

/** In the page: what does not fit, in the header and the page (the bottom bar has its own look). */
const inspect = () => {
  const faults = new Set();
  const areas = [
    document.querySelector('header'),
    document.querySelector('[data-scroll-container]'),
  ].filter(Boolean);
  const shown = (el) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.visibility !== 'hidden' && box.width > 1 && box.height > 1;
  };
  const texts = [];
  for (const area of areas) {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement;
      if (!node.data.trim() || !el || el.closest('svg, style, script') || !shown(el)) continue;
      // Hidden for the eye, there for a screen reader (1 px).
      let hidden = false;
      for (let a = el; a && a !== area; a = a.parentElement) if (!shown(a)) hidden = true;
      if (hidden) continue;
      const label = `„${node.data.trim().slice(0, 30)}“`;
      const boxes = [];
      for (const word of node.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        boxes.push(...rects);
        if (rects.some((r) => Math.abs(r.top - rects[0].top) > r.height / 2)) {
          faults.add(`${label} broken inside a word`);
        }
      }
      if (!boxes.length) continue;
      texts.push({ node, label, boxes });
      for (let a = el; a && a !== area; a = a.parentElement) {
        const style = getComputedStyle(a);
        const box = a.getBoundingClientRect();
        const card = parseFloat(style.borderLeftWidth) > 0 || parseFloat(style.borderRadius) > 0;
        const clips = style.overflowX !== 'visible';
        if (!card && !clips) continue;
        const room = card ? 4 : -1;
        if (boxes.some((b) => b.left < box.left + room || b.right > box.right - room)) {
          faults.add(`${label} over the edge of its box`);
        }
        if (clips && boxes.some((b) => b.bottom > box.bottom + b.height / 3)) {
          faults.add(`${label} cut off below`);
        }
      }
      if (boxes.some((b) => b.left < 0 || b.right > innerWidth)) {
        faults.add(`${label} past the edge of the screen`);
      }
    }
    for (const el of area.querySelectorAll('a, button, img, [role="img"], svg')) {
      const box = el.getBoundingClientRect();
      if (shown(el) && (box.left < -1 || box.right > innerWidth + 1)) {
        faults.add(`${el.getAttribute('aria-label') ?? el.tagName} past the edge of the screen`);
      }
    }
    if (area.scrollWidth > area.clientWidth + 1) faults.add('scrolls sideways');
  }
  for (const [i, one] of texts.entries()) {
    for (const other of texts.slice(i + 1)) {
      const over = one.boxes.some((a) =>
        other.boxes.some(
          (b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            // Two close lines share a few px of their boxes; letters on letters share more.
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 2
        )
      );
      if (over) faults.add(`${one.label} over ${other.label}`);
    }
  }
  if (document.documentElement.scrollWidth > innerWidth) faults.add('page wider than the screen');
  return [...faults];
};

/**
 * In the page: how many pixels differ between two pictures of one size (-1: not one size), and
 * how many of them visibly. The browser draws a few pixels of rounded corners and shadows a shade
 * apart from one time to the next (up to 26 of 255 was seen), so only more than that fails.
 */
const SHADE = 32;
const differingPixels = async ([one, other, shade]) => {
  const pixels = async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  const [a, b] = [await pixels(one), await pixels(other)];
  if (a.width !== b.width || a.height !== b.height) return { all: -1, visible: -1 };
  const count = { all: 0, visible: 0 };
  for (let i = 0; i < a.data.length; i += 4) {
    const apart = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c])));
    if (apart > 0) count.all += 1;
    if (apart > shade) count.visible += 1;
  }
  return count;
};

export default async function largeTextLook({ page, context, base, signIn }) {
  const main = process.env.LOOK_MAIN;
  const out = process.env.LOOK_OUT ?? path.join(tmpdir(), 'large-text-look');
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

  const password = 'Large-text-look-1!';
  const created = [];
  const found = {};
  const differs = {};
  let looked = 0;
  try {
    const { me } = await seed(admin, password, created);
    await signIn(me.email, password);
    const cookies = await context.cookies();
    const open = async (width, lang) => {
      const local = await newLocalContext(context.browser(), {
        viewport: SCREENS[width],
        ...(width < 768 ? { isMobile: true, hasTouch: true } : {}),
        locale: lang === 'en' ? 'en-GB' : 'bg-BG',
      });
      await local.context.addCookies([
        ...cookies.filter((c) => c.name !== 'NEXT_LOCALE'),
        { name: 'NEXT_LOCALE', value: lang, url: base },
      ]);
      return local.context;
    };
    const resize = async (tab, percent) => {
      await tab.evaluate((p) => (document.documentElement.style.fontSize = `${p}%`), percent);
      await tab.waitForTimeout(400);
    };
    const openHome = async (ctx, url, card) => {
      const tab = await ctx.newPage();
      if (card) {
        await tab.route('**/api/attention', (route) =>
          route.fulfill({ json: { item: null, ...CARDS[card] } })
        );
        // A budget over its limit goes before a feature introduction.
        await tab.route('**/api/budgets?*', (route) =>
          route.fulfill({ json: { budgets: [], baseCurrency: 'EUR', pendingCount: 0 } })
        );
      }
      await tab.goto(`${url}/dashboard`);
      await settle(tab);
      // The card that needs attention comes after the rest (there always is one here).
      await tab.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-scroll-container] *')].some(
            (el) => getComputedStyle(el).gridArea.startsWith('attention') && el.childElementCount
          ),
        null,
        { timeout: 30_000 }
      );
      return tab;
    };
    /** One screen at every text size: a picture and the faults of each. */
    const look = async (width, lang, what, sizes, card) => {
      const ctx = await open(width, lang);
      const tab = await openHome(ctx, base, card);
      const there = main && (await openHome(ctx, main, card));
      for (const percent of sizes) {
        await resize(tab, percent);
        const name = `home-${width}-${lang}-${what}-${percent}`;
        const picture = await tab.screenshot({ path: path.join(out, `${name}.png`) });
        // At 100 % what is shortened is so by design: that one is compared with main instead.
        if (percent > 100) {
          looked += 1;
          const faults = await tab.evaluate(inspect);
          if (faults.length) found[name] = faults;
        }
        if (!there) continue;
        await resize(there, percent);
        const before = await there.screenshot({ path: path.join(out, `${name}-main.png`) });
        if (percent === 100) {
          differs[name] = await tab.evaluate(differingPixels, [
            before.toString('base64'),
            picture.toString('base64'),
            SHADE,
          ]);
        }
      }
      await ctx.close();
    };
    const lookAll = async (amounts) => {
      await Promise.all([
        look(360, 'bg', amounts, TEXT),
        look(360, 'en', amounts, TEXT),
        look(430, 'bg', amounts, [100, 200]),
      ]);
      await Promise.all([
        look(320, 'bg', amounts, [100]),
        look(1280, 'bg', amounts, [100, 200]),
        look(992, 'bg', amounts, [100]),
      ]);
    };
    for (const lang of ['bg', 'en']) {
      await Promise.all(
        Object.keys(CARDS).map((card) => look(360, lang, card, [100, 125, 200], card))
      );
    }
    await lookAll('usual');

    let others;
    if (process.env.LOOK_PAGES) {
      others = {};
      for (const lang of ['bg', 'en']) {
        const ctx = await open(360, lang);
        for (const route of OTHER_PAGES) {
          const tab = await ctx.newPage();
          await tab.goto(`${base}/${route}`);
          await settle(tab);
          await resize(tab, 200);
          others[`/${route} ${lang}`] = await tab.evaluate(inspect);
          await tab.screenshot({ path: path.join(out, `other-${route}-${lang}-200.png`) });
          await tab.close();
        }
        await ctx.close();
      }
    }

    // Seven digits: in, out, what is left, the last transactions and the budget.
    const category = must(
      await admin.from('categories').select('id, system_key').eq('user_id', me.id)
    );
    const idOf = (key) => category.find((c) => c.system_key === key).id;
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const row = { user_id: me.id, currency: 'EUR', date };
    must(
      await admin
        .from('transactions')
        .insert([
          { ...row, category_id: idOf('salary'), type: 'income', amount: 4234567.89 },
          { ...row, category_id: idOf('dining'), type: 'expense', amount: 1234567.89 },
        ])
        .select('id')
    );
    must(
      await admin
        .from('category_budgets')
        .update({ limit_amount: 1000000 })
        .eq('user_id', me.id)
        .eq('category_id', idOf('dining'))
        .select('id')
    );
    await lookAll('seven-digits');

    const result = { looked, found, differs, others };
    writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
    const wrong = [
      ...Object.entries(found).flatMap(([name, faults]) => faults.map((f) => `${name}: ${f}`)),
      ...Object.entries(differs)
        .filter(([, count]) => count.visible !== 0)
        .map(([name, count]) => `${name}: ${count.visible} pixels differ from main`),
    ];
    if (looked !== 36) wrong.push(`looked at ${looked} of 36 screens`);
    if (wrong.length) {
      throw new Error(`large-text-look: ${wrong.length} faults\n  ${wrong.join('\n  ')}`);
    }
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
