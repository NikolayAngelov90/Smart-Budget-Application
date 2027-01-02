/**
 * @jest-environment node
 *
 * NOTHING LOST (Epic 17, spec section 7). Every feature block of the inventory
 * (`_bmad-output/implementation-artifacts/ui-audit-2026-12-inventory.md`, the contract of the
 * "one topic per page" epic) is listed below with the route that shows it. A story that moves
 * a block moves its line here; a block that disappears fails this test, and so does a block
 * that turns up on a second route. Every component the inventory names must be in this list
 * (checked below, from the inventory itself).
 *
 * HOW A ROUTE "SHOWS" A BLOCK. Rendering every page in jsdom would mean mocking every data
 * hook of the app, and the accessibility gate (a11y.yml) renders every route in a real browser.
 * So this reads the component tree instead: from each route's page and the layouts above it, it
 * follows the app's own imports (type-only imports not), and a route shows a block when one of
 * those files renders it (`<BlockName`, or for a block with no component of its own, the text
 * key only it uses). Comments are removed first: a block commented out is a block lost.
 *
 * It also checks that every page can be reached: a settings or household sub-page from its
 * hub's rows, a top-level page from the navigation, and the rest say how they are reached.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const APP = path.join(SRC, 'app');
const INVENTORY = path.join(
  ROOT,
  '_bmad-output',
  'implementation-artifacts',
  'ui-audit-2026-12-inventory.md'
);

// ---------------------------------------------------------------------------------------------
// The contract. `routes`: where the block is shown (exactly one route, or the shell).
// 'shell': in the app shell (AppLayout), so on every signed-in page.
// ---------------------------------------------------------------------------------------------
type Block = { block: string; marker?: RegExp; routes: string[] | 'shell' };
const jsx = (name: string) => new RegExp(`<${name}[\\s/>]`);
const key = (k: string) => new RegExp(`\\bt\\('${k}'`);
const SETTINGS_SUB = [
  'account',
  'appearance',
  'preferences',
  'notifications',
  'personalization',
  'data',
  'security',
  'about',
];
const HOUSEHOLD_SUB = ['spending', 'members', 'sharing', 'money', 'goals'];
const INSIGHTS_SUB = [
  'all',
  'categories',
  'forecast',
  'month-over-month',
  'heatmap',
  'trends',
  'projections',
  'seasonal',
  'values',
  'recovery',
  'subscriptions',
  'digest',
];
/** Each Анализи topic on its page (17-4); the slim home (17-6) shows a tile instead. */
const topic = (id: string) => [`/insights/${id}`];

const CONTRACT: Block[] = [
  // Navigation, on every signed-in page
  { block: 'BottomNav', routes: 'shell' },
  { block: 'Sidebar', routes: 'shell' },
  { block: 'Header', routes: 'shell' },
  { block: 'AccountSheet', routes: 'shell' },
  { block: 'PWAInstallPrompt', routes: 'shell' },
  { block: 'TransactionEntryModal', routes: 'shell' }, // the + button, everywhere
  { block: 'SmartNudge', routes: 'shell' }, // inside the transaction form
  // SubPageShell: the title and back link of every settings and household sub-page.
  {
    block: 'SubPageShell',
    routes: [
      ...SETTINGS_SUB.map((s) => `/settings/${s}`),
      ...HOUSEHOLD_SUB.map((s) => `/household/${s}`),
      ...INSIGHTS_SUB.map((s) => `/insights/${s}`),
    ],
  },
  // /dashboard, the slim home (17-6), in render order: the hero with the streak, ONE attention
  // slot, four tiles, the last 3 transactions.
  { block: 'BalanceFlowHero', routes: ['/dashboard'] },
  // The day streak in the hero; the full badge (with its weeks) next to the achievements.
  { block: 'StreakBadge', routes: ['/budgets', '/dashboard'] },
  { block: 'AttentionSlot', routes: ['/dashboard'] },
  // The slot's items (spec section 4). Each also has a permanent home where it has one:
  // notices in Settings → Акаунт, the comeback challenge on /budgets. Welcome back is
  // transient by nature, and a feature introduction points to the feature's own page.
  { block: 'AccountNoticesCard', routes: ['/dashboard', '/settings/account'] },
  { block: 'FirstTransactionPrompt', routes: ['/dashboard'] },
  { block: 'ReengagementSummary', routes: ['/dashboard'] },
  { block: 'ComebackChallengeCard', routes: ['/budgets', '/dashboard'] },
  { block: 'BudgetAttentionCard', routes: ['/dashboard'] },
  { block: 'FeatureIntroCard', routes: ['/dashboard'] },
  { block: 'HomeTiles', routes: ['/dashboard'] },
  { block: 'RecentTransactions', routes: ['/dashboard'] },
  // /budgets (17-5): the score and every budget.
  { block: 'BudgetScoreRing', routes: ['/budgets'] },
  { block: 'BudgetHealthCard', routes: ['/budgets'] },
  // The Анализи pages (17-4).
  { block: 'CategorySpendingChart', routes: topic('categories') },
  { block: 'SpendingTrendsChart', routes: topic('trends') },
  { block: 'MonthOverMonth', routes: topic('month-over-month') },
  { block: 'ValuesSpendingCard', routes: topic('values') },
  { block: 'SpendingHeatmap', routes: topic('heatmap') },
  { block: 'AnnualizedProjections', routes: topic('projections') },
  { block: 'BudgetForecast', routes: topic('forecast') },
  { block: 'RecoveryPlan', routes: topic('recovery') },
  { block: 'SeasonalAwareness', routes: topic('seasonal') },
  { block: 'WeeklyDigestCard', routes: topic('digest') },
  // /transactions
  {
    block: 'Transactions: CSV export of the (filtered) list',
    marker: key('exportTransactionsCSV'),
    routes: ['/transactions'],
  },
  {
    block: 'Transactions: offline banner',
    marker: key('offlineBanner'),
    routes: ['/transactions'],
  },
  { block: 'Transactions: filters panel', marker: key('filters'), routes: ['/transactions'] },
  { block: 'Transactions: search', marker: /\bdebouncedSearch\b/, routes: ['/transactions'] },
  {
    block: 'Transactions: the list, grouped by day',
    marker: /groupTransactionsByDate\(/,
    routes: ['/transactions'],
  },
  {
    block: 'Transactions: delete confirmation',
    marker: /isOpen=\{isDeleteAlertOpen\}/,
    routes: ['/transactions'],
  },
  { block: 'FilterBreadcrumbs', routes: ['/transactions'] },
  { block: 'PaginationControls', routes: ['/transactions'] },
  // /categories
  {
    block: 'Categories: tabs (all, expenses, income)',
    marker: jsx('TabList'),
    routes: ['/categories'],
  },
  { block: 'CategoryCard', routes: ['/categories'] },
  {
    block: 'Categories: share with the household',
    marker: key('shareWithHousehold'),
    routes: ['/categories'],
  },
  { block: 'CategoryModal', routes: ['/categories'] },
  // /budgets (17-5): D1, budgets are set here; each category card keeps a line linking here.
  { block: 'BudgetEditor', routes: ['/budgets'] },
  { block: 'SetBudgetButton', routes: ['/budgets'] },
  { block: 'CategoryBudgetLine', routes: ['/categories'] },
  // /goals, three tabs, each its own page (17-8)
  { block: 'GoalsFrame', routes: ['/goals', '/goals/wishlist', '/goals/what-if'] },
  { block: 'GoalCard', routes: ['/goals'] },
  { block: 'GoalForm', routes: ['/goals'] },
  { block: 'WishlistSection', routes: ['/goals/wishlist'] },
  { block: 'WishForm', routes: ['/goals/wishlist'] },
  { block: 'WhatIfSimulator', routes: ['/goals/what-if'] },
  // /insights: the Анализи hub (17-4); the feed is /insights/all. (AIInsightCard is the card
  // inside AIBudgetCoach and InsightsPageContent, not a block.)
  { block: 'Insights hub: the topics', marker: /=\s*useInsightsTopics\(\)/, routes: ['/insights'] },
  {
    block: 'Insights hub: the latest insights',
    marker: key('insightsHub.recent'),
    routes: ['/insights'],
  },
  { block: 'InsightsPageContent', routes: ['/insights/all'] },
  { block: 'RefreshInsightsButton', routes: ['/insights/all'] },
  { block: 'SubscriptionGraveyard', routes: ['/insights/subscriptions'] },
  // /household, the hub, and its five pages (17-7)
  { block: 'HouseholdSummaryCard', routes: ['/household'] },
  { block: 'HouseholdInsightsCard', routes: ['/household/spending'] },
  { block: 'CombinedSpendingCard', routes: ['/household/spending'] },
  { block: 'HouseholdCreateCard', routes: ['/household'] },
  { block: 'PendingInviteBanner', routes: ['/household'] },
  { block: 'HouseholdInvites', routes: ['/household/members'] },
  { block: 'HouseholdMembers', routes: ['/household/members'] },
  { block: 'TransparencyPresetCard', routes: ['/household/sharing'] },
  { block: 'AllowanceCard', routes: ['/household/money'] },
  { block: 'ContributionSplitCard', routes: ['/household/money'] },
  { block: 'SharedGoalsCard', routes: ['/household/goals'] },
  // /settings and its eight sub-pages
  { block: 'DangerZoneSection', routes: ['/settings'] },
  { block: 'ConfirmDeleteModal', routes: ['/settings'] },
  { block: 'AccountSection', routes: ['/settings/account'] },
  { block: 'ProfilePictureUpload', routes: ['/settings/account'] },
  { block: 'AppearanceSection', routes: ['/settings/appearance'] },
  { block: 'PreferencesSection', routes: ['/settings/preferences'] },
  { block: 'NotificationsSection', routes: ['/settings/notifications'] },
  {
    block: 'Personalization: the gamification switch',
    marker: key('gamificationToggle'),
    routes: ['/settings/personalization'],
  },
  {
    block: 'Personalization: show every feature',
    marker: key('showAllFeatures'),
    routes: ['/settings/personalization'],
  },
  // The values plan editor moved next to what it shapes (17-4; spec principle 7).
  { block: 'ValuesPlanSection', routes: ['/insights/values'] },
  // D2 (17-5): the achievements next to the score; the switch stays in Personalization.
  { block: 'AchievementsSection', routes: ['/budgets'] },
  { block: 'DataSection', routes: ['/settings/data'] },
  { block: 'SecuritySection', routes: ['/settings/security'] },
  { block: 'PrivacyCard', routes: ['/settings/security'] },
  { block: 'AboutSection', routes: ['/settings/about'] },
  // Signed out and others
  { block: 'OnboardingModal', routes: ['/'] },
];

/**
 * Components the inventory names that are not blocks of their own, and why. Everything else
 * it names must be in CONTRACT.
 */
const NOT_A_BLOCK: Record<string, string> = {
  AIInsightCard: 'the card inside InsightsPageContent',
  AppLayout: 'the shell itself',
};

/** Pages reached by a link from outside the app, never from inside it. */
const REACHED_FROM_OUTSIDE: Record<string, string> = {
  '/': 'the start: sign-in redirects and the PWA',
  '/join': 'the invitation link in an email',
  '/analytics': 'typed by hand: linked from nowhere in the app; its data is role-checked (17-3)',
  '/login': 'the auth flow',
  '/signup': 'the auth flow',
  '/forgot-password': 'the auth flow',
  '/reset-password': 'the auth flow (the email link)',
  '/verify-email': 'the auth flow',
};

// ---------------------------------------------------------------------------------------------
// Reading the source
// ---------------------------------------------------------------------------------------------

/** The source without comments (block, JSX and line comments; not `//` inside a URL). */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** The modules a source imports at run time: not `import type`, not `export type`. */
function importsOf(source: string): string[] {
  const code = stripComments(source);
  const out: string[] = [];
  const patterns = [
    /^\s*(?:import|export)\s+(?!type\s)[^;]*?\sfrom\s*['"]([^'"]+)['"]/gm,
    /^\s*import\s*['"]([^'"]+)['"]/gm,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) for (const m of code.matchAll(pattern)) out.push(m[1]!);
  return out;
}

const PAGE_FILE = /^page\.(tsx|ts|jsx|js)$/;
const WRAPPERS = ['layout', 'template'].flatMap((n) =>
  ['tsx', 'ts', 'jsx', 'js'].map((e) => `${n}.${e}`)
);

/** Every page route: a folder with a page file, route groups dropped. Route -> its page file. */
function pages(dir = APP, at = '', out: Record<string, string> = {}): Record<string, string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && PAGE_FILE.test(entry.name)) {
      const route = at || '/';
      if (out[route]) throw new Error(`two pages for ${route}: ${out[route]} and ${full}`);
      out[route] = full;
    }
    if (!entry.isDirectory() || entry.name === '__tests__' || entry.name === 'api') continue;
    pages(full, at + (/^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`), out);
  }
  return out;
}

/** The layouts and templates above a page, from the root down. */
function wrappersOf(pageFile: string): string[] {
  const out: string[] = [];
  for (let dir = path.dirname(pageFile); dir.startsWith(APP); dir = path.dirname(dir)) {
    for (const name of WRAPPERS) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) out.unshift(file);
    }
  }
  return out;
}

const EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js'].concat(
  ['tsx', 'ts', 'jsx', 'js'].map((e) => `/index.${e}`)
);
function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? path.join(SRC, spec.slice(2))
    : spec.startsWith('.')
      ? path.resolve(path.dirname(from), spec)
      : null;
  if (!base) return null; // a package
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

const code = new Map<string, string>();
/** A file's source, comments removed. */
const read = (file: string) => {
  if (!code.has(file)) code.set(file, stripComments(fs.readFileSync(file, 'utf8')));
  return code.get(file)!;
};
const NOT_PRODUCT = /__tests__|\.(test|spec|stories)\.[jt]sx?$/;

/** Every app file reachable from `entries` by run-time imports. */
function reachable(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...entries];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file) || NOT_PRODUCT.test(file)) continue;
    seen.add(file);
    for (const spec of importsOf(fs.readFileSync(file, 'utf8'))) {
      const target = resolve(file, spec);
      if (target && /\.[jt]sx?$/.test(target)) todo.push(target);
    }
  }
  return seen;
}

const PAGES = pages();
const TREES = Object.fromEntries(
  Object.entries(PAGES).map(([route, file]) => [route, reachable([...wrappersOf(file), file])])
);
const SHELL = reachable([path.join(SRC, 'components', 'layout', 'AppLayout.tsx')]);
const markerOf = (b: Block) => b.marker ?? jsx(b.block);
const showsIn = (files: Iterable<string>, marker: RegExp) =>
  [...files].some((file) => marker.test(read(file)));
const pageOnly = (route: string) => [...TREES[route]!].filter((f) => !SHELL.has(f));
/** The routes whose own tree (the shell left out) renders the block. */
const routesShowing = (b: Block) =>
  Object.keys(TREES)
    .filter((route) => showsIn(pageOnly(route), markerOf(b)))
    .sort();

describe('the detector itself', () => {
  it('MUST-FIND: a render inside a comment is not a render', () => {
    const source = `
      /* <Gone /> */
      export function A() {
        // <AlsoGone />
        return <div>{/* <StillGone /> */}<Here /> https://example.test/x </div>;
      }`;
    const stripped = stripComments(source);
    for (const name of ['Gone', 'AlsoGone', 'StillGone']) {
      expect(jsx(name).test(stripped)).toBe(false);
    }
    expect(jsx('Here').test(stripped)).toBe(true);
    expect(stripped).toContain('https://example.test/x');
  });

  it('MUST-FIND: type imports are not followed; others are, on one line or several', () => {
    const source = `
      import type { A } from './typesOnly';
      export type { B } from './moreTypes';
      import { C,
        D } from '@/components/c';
      import './sideEffect';
      export * from './reExported';
      // import { E } from './commentedOut';
      const F = dynamic(() => import('./lazy'));`;
    expect(importsOf(source).sort()).toEqual(
      ['./lazy', './reExported', './sideEffect', '@/components/c'].sort()
    );
  });

  it('MUST-FIND: the tree reaches a component through layouts, @/ imports and index files', () => {
    // /dashboard's layout renders AppLayout, AppLayout renders Header, Header AccountSheet.
    expect(
      [...TREES['/dashboard']!].some((f) => f.endsWith(path.join('layout', 'AccountSheet.tsx')))
    ).toBe(true);
    expect(Object.keys(PAGES).length).toBeGreaterThanOrEqual(27);
  });

  it('MUST-FIND: a block that nothing renders is found missing', () => {
    expect(routesShowing({ block: 'ThisBlockDoesNotExist', routes: ['/dashboard'] })).toEqual([]);
  });
});

describe('nothing lost: every block of the inventory, where it is shown', () => {
  it.each(CONTRACT.filter((b) => b.routes !== 'shell').map((b) => [b.block, b]))(
    '%s is shown exactly where the contract says',
    (_name, b) => {
      expect(routesShowing(b as Block)).toEqual([...((b as Block).routes as string[])].sort());
    }
  );

  it.each(CONTRACT.filter((b) => b.routes === 'shell').map((b) => [b.block, b]))(
    '%s is in the app shell',
    (_name, b) => {
      expect(showsIn(SHELL, markerOf(b as Block))).toBe(true);
    }
  );

  it('every signed-in page renders the shell (and so the navigation and the + button)', () => {
    const signedIn = Object.keys(PAGES).filter(
      (r) => !(r in REACHED_FROM_OUTSIDE) || r === '/analytics'
    );
    const without = signedIn.filter((r) => !showsIn(pageOnly(r), jsx('AppLayout')));
    expect(without).toEqual([]);
  });

  it('every component the inventory names is in the contract, or says why it is not a block', () => {
    const inventory = fs.readFileSync(INVENTORY, 'utf8');
    // The first two cells of each table row: the block, or a route or number and then the block.
    const named = new Set<string>();
    for (const line of inventory.split('\n')) {
      if (!line.startsWith('|')) continue;
      const cells = line.split('|').slice(1, 3).join(' ');
      for (const m of cells.matchAll(/\b([A-Z][a-z]+(?:[A-Z][a-z0-9]+)+)\b/g)) named.add(m[1]!);
    }
    const everyFile = new Set([...Object.values(TREES).flatMap((t) => [...t]), ...SHELL]);
    const components = [...named].filter((name) =>
      [...everyFile].some((f) => new RegExp(`(function|const|class) ${name}\\b`).test(read(f)))
    );
    const listed = new Set(CONTRACT.map((b) => b.block));
    const missing = components.filter((n) => !listed.has(n) && !(n in NOT_A_BLOCK));
    // 49 when this was written (2026-12-23): fewer than 45 means the parse broke, not the list.
    expect(components.length).toBeGreaterThanOrEqual(45);
    expect(missing).toEqual([]);
  });
});

describe('every page can be reached from its hub or the navigation', () => {
  const linked = (file: string, route: string) =>
    new RegExp(`['"\`]${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(read(file));
  const SIDEBAR = path.join(SRC, 'components', 'layout', 'Sidebar.tsx');
  /**
   * On a phone there is no sidebar, and since 17-12 no "Още" sheet: every top-level page, and the
   * files that link to it there. Each must; a page missing here fails below.
   */
  const ON_A_PHONE: Record<string, string[]> = {
    '/dashboard': ['components/layout/BottomNav.tsx'],
    '/transactions': ['components/layout/BottomNav.tsx'],
    '/goals': ['components/layout/BottomNav.tsx'],
    '/household': ['components/layout/BottomNav.tsx'],
    '/insights': ['components/dashboard/HomeTiles.tsx'],
    '/budgets': ['components/dashboard/HomeTiles.tsx'],
    '/categories': ['app/insights/categories/page.tsx', 'app/(dashboard)/settings/page.tsx'],
    '/settings': ['components/layout/AccountSheet.tsx'],
  };
  /** A link's address in the code (`href="/x"`, `href: '/x?from=y'`), not any mention of the page. */
  const linkTo = (file: string, route: string) =>
    new RegExp(`href(=|: )['"]${route}(\\?[^'"]*)?['"]`).test(read(file));
  const HUBS: Record<string, string[]> = {
    '/settings/': [path.join(APP, '(dashboard)', 'settings', 'page.tsx')],
    '/household/': [path.join(APP, 'household', 'page.tsx')],
    '/goals/': [path.join(SRC, 'components', 'goals', 'GoalsFrame.tsx')],
    // The Анализи hub links each topic through its id in SECTIONS (`/insights/${id}`).
    '/insights/': [
      path.join(APP, 'insights', 'page.tsx'),
      path.join(SRC, 'lib', 'insightsHub', 'useInsightsTopics.ts'),
    ],
  };
  const TOPICS = path.join(SRC, 'lib', 'insightsHub', 'useInsightsTopics.ts');
  /** The SECTIONS literal alone: the ids the hub lists, not every id the file mentions. */
  const sectionsLiteral = () => {
    const code = read(TOPICS);
    const start = code.indexOf('export const SECTIONS');
    return code.slice(start, code.indexOf('];', start));
  };
  const topicLinked = (route: string) =>
    route.startsWith('/insights/') &&
    read(TOPICS).includes('`/insights/${id}`') &&
    new RegExp(`'${route.slice('/insights/'.length)}'`).test(sectionsLiteral());

  it.each(Object.keys(PAGES).filter((r) => !(r in REACHED_FROM_OUTSIDE)))('%s', (route) => {
    const hub = Object.entries(HUBS).find(([prefix]) => route.startsWith(prefix))?.[1];
    if (hub) {
      expect(hub.some((file) => linked(file, route)) || topicLinked(route)).toBe(true);
      return;
    }
    expect([route, linked(SIDEBAR, route)]).toEqual([route, true]);
    const ways = ON_A_PHONE[route] ?? [];
    expect(ways.length).toBeGreaterThan(0);
    for (const file of ways)
      expect([file, linkTo(path.join(SRC, file), route)]).toEqual([file, true]);
  });

  it('MUST-FIND: a sub-page missing from its hub is caught, and a link in a comment is no link', () => {
    expect(linked(HUBS['/settings/']![0]!, '/settings/no-such-page')).toBe(false);
    expect(topicLinked('/insights/no-such-topic')).toBe(false);
    expect(stripComments("// href: '/settings/commented'\nconst a = 1;")).not.toContain(
      '/settings/'
    );
  });

  it('every page reached only from outside exists, and says how', () => {
    for (const route of Object.keys(REACHED_FROM_OUTSIDE)) expect(PAGES[route]).toBeDefined();
  });
});
