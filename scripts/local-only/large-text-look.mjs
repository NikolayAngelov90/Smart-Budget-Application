/**
 * The home page and the header with enlarged text (WCAG 1.4.4: usable up to 200 %), on the LOCAL
 * stack, in both languages, with everyday amounts and with seven-digit ones.
 *
 *   node scripts/local-only/app.mjs --port 3013 --production
 *   LOOK_OUT=<folder> npm run look -- scripts/local-only/large-text-look.mjs
 *
 * It FAILS on a word broken over two lines, text over other text, text cut off or closer than 4 px
 * to the edge of its card, anything past the edge of the screen, and sideways scrolling; also when
 * a part it should look at is missing, a request failed, or the text did not grow. The bottom bar
 * and the sidebar are not looked at. The text size is the page's root font, which every size in
 * the app follows; a phone's own ways to enlarge text are not tried.
 *
 * At 100 % it looks inside the attention card the same way (the freeze greeting, which breaks there
 * at normal text, is known and waits for a decision), and fails when the normal arrangement is gone. With LOOK_MAIN=http://localhost:<port>
 * (the app from main, on the same stack) also when a pixel visibly differs from it: same person,
 * same data, so nothing else can differ.
 * LOOK_CHANGED=<regex>: the screens a change means to change. They are printed, and one that does
 * not differ from main is a fault.
 * LOOK_ONLY=<regex>: only these screens, for a quick run.
 * LOOK_PAGES=1: also lists, without failing, the other pages that break at 200 %.
 * Everyone created is deleted at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
/** Tall, so a phone's page is in one picture; only the width matters to the layout. */
const SCREENS = {
  320: { width: 320, height: 3300 },
  360: { width: 360, height: 3300 },
  393: { width: 393, height: 3300 },
  430: { width: 430, height: 3300 },
  500: { width: 500, height: 3300 },
  600: { width: 600, height: 3300 },
  768: { width: 768, height: 2200 },
  992: { width: 992, height: 1600 },
  1280: { width: 1280, height: 1600 },
};
const PHONE = 768;
/** width, language, text sizes; each with everyday and with seven-digit amounts. */
const HOME = [
  [360, 'bg', [100, 110, 125, 150, 175, 200]],
  [360, 'en', [100, 110, 125, 150, 200]],
  [320, 'bg', [100, 125, 150, 200]],
  [393, 'bg', [100, 125, 150, 200]],
  [430, 'bg', [100, 125, 150, 200]],
  [430, 'en', [100, 200]],
  [500, 'bg', [150, 200]],
  [600, 'bg', [100, 150, 200]],
  [768, 'bg', [100, 150, 200]],
  [992, 'bg', [100, 150, 200]],
  [1280, 'bg', [100, 125, 150, 200]],
  [1280, 'en', [100, 200]],
];
/** Pages that share parts with the home page: at 100 % they must not change either. */
const SHARE_PARTS = ['insights', 'insights/categories', 'budgets'];
const OTHER_PAGES = [
  'transactions',
  'goals',
  'household',
  'insights',
  'budgets',
  'categories',
  'settings',
];

const LONG_NAME = 'Александра-Мария Константинова';
/** The other cards the home page may show (the person's own is a budget over its limit). `says`:
 *  how the card is told from any other, a text in it or a key of the messages. */
const CARDS = {
  notices: {
    says: 'Семейство Петрови',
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
  firstTransaction: {
    says: ['dashboard', 'firstTransactionTitle'],
    item: { kind: 'firstTransaction' },
  },
  welcomeBack: {
    says: 'Почивка в Гърция',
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
    says: ['comeback', 'heading'],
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
    says: ['disclosure', 'cardHeading'],
    disclosure: {
      transactionsCount: 20,
      daysActive: 9,
      unlocked: ['heatmap'],
      pending: ['heatmap'],
    },
  },
};

/** Changes to what the server answers, for states the seeded person is not in. */
const change = (glob, edit) => (tab) =>
  tab.route(glob, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: edit(await response.json()) });
  });
const dayBefore = (day) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
const usedFreeze = change('**/api/streaks', ({ streak }) => ({
  streak: { ...streak, freeze_used_on: dayBefore(streak.last_log_date) },
}));
const longWords = (spent, limit) => ({
  says: ['categoryNames', 'entertainment'],
  name: LONG_NAME,
  set: [
    change('**/api/user/profile', (json) => {
      const at = json.data ?? json.profile ?? json;
      at.display_name = LONG_NAME;
      return json;
    }),
    usedFreeze,
    (tab) =>
      tab.route('**/api/budgets?*', (route) =>
        route.fulfill({
          json: {
            budgets: [
              {
                id: 'b-1',
                category_id: 'c-1',
                category_name: 'Entertainment',
                category_key: 'entertainment',
                category_color: '#d69e2e',
                limit_amount: limit,
                spent,
                remaining: limit - spent,
                pct_used: (spent / limit) * 100,
                status: 'over',
              },
            ],
            baseCurrency: 'EUR',
            pendingCount: 0,
          },
        })
      ),
  ],
});
/**
 * Here the card that needs attention must fit at 100 % too, with nothing shortened in it. Elsewhere
 * a long name is shortened beside the amounts, as Niki set. The screens with a used freeze are not
 * looked at as a whole at 100 %: the greeting breaks there, on main too (deferred-work.md).
 */
const wholeCard = (what, width) =>
  ['welcomeBack', 'longGoal', 'seven-digits', 'sixDigits'].includes(what) ||
  (what === 'longWords' && width === 992) ||
  (what === 'longMillions' && width < 1280);
/** The recommended step with the name of a goal that is one word wider than the card. */
CARDS.longGoal = {
  ...CARDS.welcomeBack,
  item: {
    ...CARDS.welcomeBack.item,
    reengagement: {
      summary: {
        ...CARDS.welcomeBack.item.reengagement.summary,
        recommended_action:
          'Add your recent expenses to update progress on Ремонтнакухнятаибанятавъвстариякъщанабабаидядо.',
      },
    },
  },
};
const STATES = {
  // The longest system category, a long name, and the streak's second text.
  longWords: longWords(1475.5, 1000),
  // At normal text too: the category beside two seven-digit amounts.
  longMillions: longWords(1234567.89, 1000000),
  sixDigits: longWords(123475, 100000),
  // The streak's second text beside an everyday name.
  freeze: { set: [usedFreeze] },
  negative: {
    set: [
      change('**/api/dashboard/stats*', (json) => ({
        ...json,
        balance: -1234567.89,
        expenses: { ...json.expenses, current: json.income.current + 1234567.89 },
      })),
    ],
  },
  failed: {
    fails: true,
    set: [
      (tab) =>
        tab.route('**/api/dashboard/stats*', (route) =>
          route.fulfill({ status: 500, json: { error: { message: 'x' } } })
        ),
    ],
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

/** In the page: the parts of the home page that are not there, and whether they stand as at normal
 *  text (`normal`, for a phone at 100 %). */
const checkParts = ({ name, says, fails, normal }) => {
  const faults = [];
  const need = (ok, what) => ok || faults.push(`missing: ${what}`);
  const header = document.querySelector('header');
  const page = document.querySelector('[data-scroll-container]');
  need(header && page, 'the header or the page');
  if (!header || !page) return faults;
  const top = (el) => el.getBoundingClientRect().top;
  const seen = (el) => !!el && el.getBoundingClientRect().width > 1;
  need(seen(header.querySelector('.chakra-avatar')), 'the profile picture');
  const periods = [...page.querySelectorAll('input[type="radio"]')].map(
    (input) => input.nextElementSibling
  );
  need(periods.length === 4 && periods.every(seen), 'four periods');
  const tiles = ['/insights/categories', '/budgets', '/insights/forecast', '/insights'].map(
    (href) => [...page.querySelectorAll(`a[href="${href}"]`)].find((a) => a.querySelector('svg'))
  );
  need(tiles.every(seen), 'four tiles');
  const amounts = [...page.querySelectorAll('p')].filter((p) => /^[+\-−].*\d/.test(p.textContent));
  need(amounts.filter(seen).length >= 3, `three last transactions (${amounts.length} there)`);
  need(page.innerText.includes(says), `the card that says „${says}“`);
  const streak = [...page.querySelectorAll('section[tabindex="0"]')].find((el) =>
    el.textContent.includes('🔥')
  );
  const greeting = [...page.querySelectorAll('span')].find((el) => el.textContent.includes(name));
  const figures = [...page.querySelectorAll('.tnum')].filter((el) => /\d/.test(el.textContent));
  if (!fails) {
    need(seen(greeting), 'the name in the greeting');
    need(seen(streak), 'the streak');
    need(figures.length >= 4, `amounts (${figures.length} there)`);
  }
  if (!normal || faults.length) return faults;
  const row = (els) => els.every((el) => Math.abs(top(el) - top(els[0])) < 2);
  if (!row(periods)) faults.push('the periods are not in one row');
  if (!row(tiles.slice(0, 2)) || !row(tiles.slice(2))) faults.push('the tiles are not in twos');
  if (!fails) {
    const [a, b] = [greeting, streak].map((el) => el.getBoundingClientRect());
    if (b.top > a.bottom || b.left < a.left + 1)
      faults.push('the streak is not beside the greeting');
  }
  return faults;
};

/** In the page: the size of every text. */
const textSizes = () => {
  const sizes = {};
  const page = document.querySelector('[data-scroll-container]');
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.data.trim();
    const el = walker.currentNode.parentElement;
    if (!text || el.closest('svg, style, script')) continue;
    sizes[text] = Math.max(sizes[text] ?? 0, parseFloat(getComputedStyle(el).fontSize));
  }
  return sizes;
};

/** An amount may grow less, to stay whole; a period's name too. Everything else grows in full. */
const notGrown = (before, after, percent, periods) =>
  Object.entries(before).flatMap(([text, size]) => {
    if (!(text in after)) return [];
    const may = /\d/.test(text) || periods.includes(text);
    const least = may ? size * 0.99 : (size * percent * 0.99) / 100;
    return after[text] < least ? [`„${text}“ is ${after[text]} px, at 100 % ${size}`] : [];
  });

/** In the page: what does not fit, in the header and the page, or only in the card that needs
 *  attention. */
const inspect = (cardOnly) => {
  const faults = new Set();
  const page = document.querySelector('[data-scroll-container]');
  if (!page) return ['the page is missing'];
  const card = [...page.querySelectorAll('*')].find((el) =>
    getComputedStyle(el).gridArea.startsWith('attention')
  );
  if (cardOnly && !card?.innerText.trim()) return ['the card that needs attention is missing'];
  const areas = cardOnly ? [card] : [document.querySelector('header'), page].filter(Boolean);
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
      // A double name may break after its hyphen and „€/мес“ after its slash; „12/2026“ may
      // not, nor an amount after its minus or at its no-break spaces.
      const words = /(?:[^\s/-]|[\u00a0\u202f]|\/(?=\d))+[/-]?|[/-]\S*/g;
      for (const word of node.data.matchAll(words)) {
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

/** In the page: each amount is on one line, no smaller than the name, and an everyday one beside
 *  it. */
const besideAmounts = (usual) => {
  const amounts = [...document.querySelectorAll('[data-scroll-container] .tnum')].find((el) =>
    /\s(от|of)\s/.test(el.textContent)
  );
  if (!amounts) return usual ? ['the budget of the card is missing'] : [];
  const name = amounts.previousElementSibling;
  const faults = [];
  const node = amounts.firstChild;
  for (const one of node.data.matchAll(/\d[\d\s.,]*\d(?:\s€)?/g)) {
    const range = document.createRange();
    range.setStart(node, one.index);
    range.setEnd(node, one.index + one[0].length);
    const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
    if (Math.max(...tops) - Math.min(...tops) > 2) faults.push(`„${one[0]}“ on two lines`);
  }
  if (getComputedStyle(amounts).fontSize !== getComputedStyle(name).fontSize) {
    faults.push('the amounts are smaller than the name');
  }
  const [a, b] = [amounts.getBoundingClientRect(), name.getBoundingClientRect()];
  if (usual && Math.abs(a.top - b.top) > 2) faults.push('the amounts are not beside the name');
  return faults;
};

/**
 * In the page: how many pixels differ between two pictures of one size (-1: not one size), and
 * how many of them visibly. The browser draws a few pixels of rounded corners and shadows a shade
 * apart from one time to the next (66 pixels by up to 26 of 255 were seen), so more than that
 * fails.
 */
const SHADE = 32;
const PIXELS = 500;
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
  const only = new RegExp(process.env.LOOK_ONLY ?? '');
  const changed = process.env.LOOK_CHANGED && new RegExp(process.env.LOOK_CHANGED);
  if (main) await assertLocalApp(main);
  const messages = Object.fromEntries(
    ['bg', 'en'].map((lang) => [
      lang,
      JSON.parse(readFileSync(path.join(ROOT, 'messages', `${lang}.json`), 'utf8')),
    ])
  );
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
  const planned = [];
  const looked = [];
  const fault = (name, faults) => {
    if (faults.length) found[name] = [...(found[name] ?? []), ...faults];
  };
  let others;
  try {
    const { me } = await seed(admin, password, created);
    must(
      await admin
        .from('user_profiles')
        .update({ display_name: 'Мария' })
        .eq('id', me.id)
        .select('id')
        .single()
    );
    // Whichever transactions come last, each has a note too long for its line.
    must(
      await admin
        .from('transactions')
        .update({ notes: 'Карта за градски транспорт' })
        .eq('user_id', me.id)
        .select('id')
    );
    await signIn(me.email, password);
    const cookies = await context.cookies();
    const open = async (width, lang) => {
      const local = await newLocalContext(context.browser(), {
        viewport: SCREENS[width],
        ...(width < PHONE ? { isMobile: true, hasTouch: true } : {}),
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
    const openPage = async (ctx, name, url, { set = [], fails, card } = {}) => {
      const tab = await ctx.newPage();
      tab.on('response', (response) => {
        if (response.status() < 400 || !response.url().includes('/api/')) return;
        if (fails && response.url().includes('/api/dashboard/stats')) return;
        fault(name, [`request failed: ${response.status()} ${new URL(response.url()).pathname}`]);
      });
      if (card) {
        const { says, ...answer } = CARDS[card];
        await tab.route('**/api/attention', (route) =>
          route.fulfill({ json: { item: null, ...answer } })
        );
        // A budget over its limit goes before a feature introduction.
        await tab.route('**/api/budgets?*', (route) =>
          route.fulfill({ json: { budgets: [], baseCurrency: 'EUR', pendingCount: 0 } })
        );
      }
      for (const one of set) await one(tab);
      await tab.goto(url);
      await settle(tab);
      return tab;
    };
    const compare = async (name, tab, there) => {
      const picture = await tab.screenshot({ path: path.join(out, `${name}.png`) });
      const before = await there.screenshot({ path: path.join(out, `${name}-main.png`) });
      differs[name] = await tab.evaluate(differingPixels, [
        before.toString('base64'),
        picture.toString('base64'),
        SHADE,
      ]);
    };
    /** One screen at every text size: a picture and the faults of each. */
    const look = (width, lang, what, sizes) => {
      const names = sizes.map((percent) => `home-${width}-${lang}-${what}-${percent}`);
      if (!only.test(names[0])) return async () => {};
      planned.push(...names);
      return async () => {
        const state = CARDS[what] ? { card: what } : (STATES[what] ?? {});
        const key = CARDS[what]?.says ?? state.says ?? ['categoryNames', 'dining'];
        const says = Array.isArray(key) ? messages[lang][key[0]][key[1]] : key;
        // That one word has to be broken; nothing else may be.
        const forced = (list) =>
          what === 'longGoal' ? list.filter((f) => !/^„Add your.*inside a word$/.test(f)) : list;
        const parts = { name: state.name ?? 'Мария', says, fails: !!state.fails };
        const ctx = await open(width, lang);
        try {
          const tabs = [await openPage(ctx, names[0], `${base}/dashboard`, state)];
          if (main) tabs.push(await openPage(ctx, names[0], `${main}/dashboard`, state));
          const [tab, there] = tabs;
          // The card that needs attention comes after the rest (there always is one here).
          for (const one of tabs) {
            await one
              .waitForFunction(
                (text) =>
                  document.querySelector('[data-scroll-container]')?.innerText.includes(text),
                says,
                { timeout: 30_000 }
              )
              .catch(() => {}); // checkParts names it.
          }
          const periods = ['periodWeek', 'periodMonth', 'periodQuarter', 'periodYear'].map(
            (one) => messages[lang].dashboard[one]
          );
          await resize(tab, 100);
          const before = await tab.evaluate(textSizes);
          for (const [i, percent] of sizes.entries()) {
            await resize(tab, percent);
            if (there) await resize(there, percent);
            const normal = percent === 100 && width < PHONE;
            fault(names[i], await tab.evaluate(checkParts, { ...parts, normal }));
            if (there && percent === 100) await compare(names[i], tab, there);
            else {
              await tab.screenshot({ path: path.join(out, `${names[i]}.png`) });
              if (there) {
                await there.screenshot({ path: path.join(out, `${names[i]}-main.png`) });
              }
            }
            // At 100 % what is shortened is so by design: that one is compared with main instead.
            if (percent > 100) {
              fault(names[i], forced(await tab.evaluate(inspect)));
              fault(names[i], notGrown(before, await tab.evaluate(textSizes), percent, periods));
            } else if (wholeCard(what, width)) {
              fault(names[i], forced(await tab.evaluate(inspect, true)));
            }
            if (percent === 100)
              fault(names[i], await tab.evaluate(besideAmounts, what === 'usual'));
            looked.push(names[i]);
          }
        } finally {
          await ctx.close();
        }
      };
    };
    /** Three at a time; one that breaks is a fault, and the rest still run. */
    const run = async (jobs) => {
      const left = [...jobs];
      const worker = async () => {
        while (left.length) {
          await left
            .shift()()
            .catch((error) => fault('look', [error.message.split('\n')[0]]));
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    };
    const homes = (amounts) =>
      HOME.map(([width, lang, sizes]) => look(width, lang, amounts, sizes));

    await run([
      ...homes('usual'),
      ...['bg', 'en'].flatMap((lang) =>
        [...Object.keys(CARDS), 'longWords'].map((what) => look(360, lang, what, [100, 125, 200]))
      ),
      look(320, 'bg', 'longWords', [100, 150, 200]),
      look(992, 'bg', 'longWords', [100, 200]),
      look(360, 'bg', 'sixDigits', [100, 200]),
      look(430, 'bg', 'longWords', [100, 200]),
      look(1280, 'bg', 'longWords', [100, 125, 150, 200]),
      ...[320, 430, 992].map((width) => look(width, 'bg', 'welcomeBack', [100, 200])),
      ...[320, 992, 1280].map((width) => look(width, 'bg', 'longMillions', [100, 200])),
      look(360, 'bg', 'longMillions', [100, 125, 200]),
      look(360, 'en', 'longMillions', [100, 200]),
      look(360, 'bg', 'freeze', [100, 125, 200]),
      ...[360, 1280].flatMap((width) => [
        look(width, 'bg', 'negative', [100, 125, 200]),
        look(width, 'bg', 'failed', [100, 200]),
      ]),
    ]);

    if (main) {
      await run(
        [360, 1280].flatMap((width) =>
          SHARE_PARTS.map((route) => async () => {
            const name = `${route.replace('/', '-')}-${width}-bg-100`;
            const ctx = await open(width, 'bg');
            try {
              const tab = await openPage(ctx, name, `${base}/${route}`);
              await compare(name, tab, await openPage(ctx, name, `${main}/${route}`));
            } finally {
              await ctx.close();
            }
          })
        )
      );
    }

    if (process.env.LOOK_PAGES) {
      others = {};
      await run(
        ['bg', 'en'].flatMap((lang) =>
          OTHER_PAGES.map((route) => async () => {
            const ctx = await open(360, lang);
            try {
              const tab = await openPage(ctx, `/${route}`, `${base}/${route}`);
              await resize(tab, 200);
              others[`/${route} ${lang}`] = await tab.evaluate(inspect);
              await tab.screenshot({ path: path.join(out, `other-${route}-${lang}-200.png`) });
            } finally {
              await ctx.close();
            }
          })
        )
      );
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
    await run(homes('seven-digits'));

    const missed = planned.filter((name) => !looked.includes(name));
    if (missed.length) fault('not looked at', missed);
    if (!looked.length) fault('not looked at', ['anything']);
    for (const [name, { all, visible }] of Object.entries(differs)) {
      if (changed?.test(name)) {
        console.log(`excused from the comparison with main: ${name}, ${visible} pixels`);
        if (visible === 0) fault(name, ['excused, but it does not differ from main']);
        continue;
      }
      if (visible === -1) fault(name, ['not the size it has on main']);
      else if (visible > 0) fault(name, [`${visible} pixels visibly differ from main`]);
      else if (all > PIXELS) fault(name, [`${all} pixels differ from main`]);
    }
    const wrong = Object.entries(found).flatMap(([name, faults]) =>
      faults.map((one) => `${name}: ${one}`)
    );
    if (wrong.length) {
      throw new Error(`large-text-look: ${wrong.length} faults\n  ${wrong.join('\n  ')}`);
    }
    return { looked: looked.length, compared: Object.keys(differs).length, differs, others };
  } finally {
    writeFileSync(
      path.join(out, 'result.json'),
      JSON.stringify({ looked, found, differs, others }, null, 1)
    );
    await page.close().catch(() => {});
    const { error: kept } = await admin
      .from('transactions')
      .delete()
      .in(
        'user_id',
        created.map((u) => u.id)
      );
    if (kept) {
      console.error(`transactions not deleted: ${kept.message}`);
      process.exitCode = 1;
    }
    for (const user of created) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) {
        console.error(`not deleted: ${user.id}: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
}
