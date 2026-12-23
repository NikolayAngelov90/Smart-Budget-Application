/**
 * @jest-environment node
 *
 * NOTHING LOST (Epic 17, spec section 7). Every feature block of the inventory
 * (`_bmad-output/implementation-artifacts/ui-audit-2026-12-inventory.md`, the contract of the
 * "one topic per page" epic) is listed below with the routes that show it. A story that moves
 * a block moves its line here; a block that disappears fails this test, and so does a block
 * that turns up on a second route without the list saying so.
 *
 * HOW A ROUTE "SHOWS" A BLOCK. Rendering every page in jsdom would mean mocking every data
 * hook of the app, and the accessibility gate (a11y.yml) already renders every route in a real
 * browser. So this reads the component tree instead: from each route's page.tsx and the
 * layouts above it, it follows the imports through the app's own files, and a route shows a
 * block when one of those files renders it (`<BlockName`, or for a block with no component of
 * its own, the text key only it uses).
 *
 * It also checks that every page can be reached: a settings or household sub-page from its
 * hub's rows, a top-level page from the navigation.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const APP = path.join(SRC, 'app');

// ---------------------------------------------------------------------------------------------
// The contract. `routes`: where the block is shown. 'shell': in the app shell (AppLayout),
// so on every signed-in page that uses it.
// ---------------------------------------------------------------------------------------------
type Block = { block: string; marker?: RegExp; routes: string[] | 'shell' };
const jsx = (name: string) => new RegExp(`<${name}[\\s/>]`);

const CONTRACT: Block[] = [
  // Navigation, on every signed-in page
  { block: 'BottomNav', routes: 'shell' },
  { block: 'MoreSheet', routes: 'shell' },
  { block: 'Sidebar', routes: 'shell' },
  { block: 'Header', routes: 'shell' },
  { block: 'AccountSheet', routes: 'shell' },
  { block: 'PWAInstallPrompt', routes: 'shell' },
  { block: 'TransactionEntryModal', routes: 'shell' }, // the + button, everywhere
  { block: 'SmartNudge', routes: 'shell' }, // inside the transaction form
  // /dashboard, in render order
  { block: 'BalanceFlowHero', routes: ['/dashboard'] },
  { block: 'StreakBadge', routes: ['/dashboard'] },
  { block: 'ReengagementSummary', routes: ['/dashboard'] },
  { block: 'FeatureIntroCard', routes: ['/dashboard'] },
  { block: 'AccountNoticesCard', routes: ['/dashboard'] },
  { block: 'FirstTransactionPrompt', routes: ['/dashboard'] },
  { block: 'ComebackChallengeCard', routes: ['/dashboard'] },
  { block: 'BudgetScoreRing', routes: ['/dashboard'] },
  { block: 'BudgetHealthCard', routes: ['/dashboard'] },
  { block: 'AIBudgetCoach', routes: ['/dashboard'] },
  { block: 'CategorySpendingChart', routes: ['/dashboard'] },
  { block: 'SpendingTrendsChart', routes: ['/dashboard'] },
  { block: 'RecentTransactions', routes: ['/dashboard'] },
  { block: 'MonthOverMonth', routes: ['/dashboard'] },
  { block: 'ValuesSpendingCard', routes: ['/dashboard'] },
  { block: 'SpendingHeatmap', routes: ['/dashboard'] },
  { block: 'AnnualizedProjections', routes: ['/dashboard'] },
  { block: 'BudgetForecast', routes: ['/dashboard'] },
  { block: 'RecoveryPlan', routes: ['/dashboard'] },
  { block: 'SeasonalAwareness', routes: ['/dashboard'] },
  { block: 'WeeklyDigestCard', routes: ['/dashboard'] },
  // /transactions
  { block: 'FilterBreadcrumbs', routes: ['/transactions'] },
  { block: 'PaginationControls', routes: ['/transactions'] },
  {
    block: 'Transactions: CSV export of the (filtered) list',
    marker: /t\('exportTransactionsCSV'\)/,
    routes: ['/transactions'],
  },
  // /categories
  { block: 'CategoryModal', routes: ['/categories'] },
  { block: 'BudgetEditor', routes: ['/categories'] },
  // /goals
  { block: 'GoalCard', routes: ['/goals'] },
  { block: 'GoalForm', routes: ['/goals'] },
  { block: 'WishlistSection', routes: ['/goals'] },
  { block: 'WhatIfSimulator', routes: ['/goals'] },
  // /insights
  { block: 'InsightsPageContent', routes: ['/insights'] },
  { block: 'AIInsightCard', routes: ['/insights', '/dashboard'] },
  { block: 'SubscriptionGraveyard', routes: ['/insights'] },
  // /household and its four sub-pages
  { block: 'HouseholdSummaryCard', routes: ['/household'] },
  { block: 'HouseholdInsightsCard', routes: ['/household'] },
  { block: 'CombinedSpendingCard', routes: ['/household'] },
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
  { block: 'ProfilePictureUpload', routes: ['/settings/account'] },
  {
    block: 'DataSection (CSV and PDF export)',
    marker: /<DataSection[\s/>]/,
    routes: ['/settings/data'],
  },
  { block: 'ValuesPlanSection', routes: ['/settings/personalization'] },
  { block: 'AchievementsSection', routes: ['/settings/personalization'] },
  // Signed out and others
  { block: 'OnboardingModal', routes: ['/'] },
];

/** Pages reached by a link from outside the app, never from inside it. */
const REACHED_FROM_OUTSIDE: Record<string, string> = {
  '/': 'the start: sign-in redirects and the PWA',
  '/join': 'the invitation link in an email',
  '/analytics': 'typed by hand: not linked from anywhere in the app (found by 17-3)',
  '/login': 'the auth flow',
  '/signup': 'the auth flow',
  '/forgot-password': 'the auth flow',
  '/reset-password': 'the auth flow (the email link)',
  '/verify-email': 'the auth flow',
};

// ---------------------------------------------------------------------------------------------
// The component tree
// ---------------------------------------------------------------------------------------------

/** Every page route: a folder with page.tsx, route groups dropped. Route -> its page file. */
function pages(dir = APP, at = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === 'page.tsx') out[at || '/'] = full;
    if (!entry.isDirectory() || entry.name === '__tests__' || entry.name === 'api') continue;
    Object.assign(out, pages(full, at + (/^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`)));
  }
  return out;
}

/** The layouts above a page, from the root down. */
function layoutsOf(pageFile: string): string[] {
  const out: string[] = [];
  for (let dir = path.dirname(pageFile); dir.startsWith(APP); dir = path.dirname(dir)) {
    const layout = path.join(dir, 'layout.tsx');
    if (fs.existsSync(layout)) out.unshift(layout);
  }
  return out;
}

const EXTENSIONS = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'];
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

const sources = new Map<string, string>();
const read = (file: string) => {
  if (!sources.has(file)) sources.set(file, fs.readFileSync(file, 'utf8'));
  return sources.get(file)!;
};
const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every app file reachable from `entries` by imports, tests excluded. */
function reachable(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...entries];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file) || /__tests__|\.test\.tsx?$/.test(file)) continue;
    seen.add(file);
    for (const m of read(file).matchAll(IMPORT)) {
      const target = resolve(file, (m[1] ?? m[2])!);
      if (target && /\.(tsx?|jsx?)$/.test(target)) todo.push(target);
    }
  }
  return seen;
}

const PAGES = pages();
const TREES = Object.fromEntries(
  Object.entries(PAGES).map(([route, file]) => [route, reachable([...layoutsOf(file), file])])
);
const SHELL = reachable([path.join(SRC, 'components', 'layout', 'AppLayout.tsx')]);
const markerOf = (b: Block) => b.marker ?? jsx(b.block);
const showsIn = (files: Set<string>, marker: RegExp) =>
  [...files].some((file) => marker.test(read(file)));
/** The routes whose tree renders the block outside the shell. */
const routesShowing = (b: Block) =>
  Object.entries(TREES)
    .filter(([, files]) => showsIn(new Set([...files].filter((f) => !SHELL.has(f))), markerOf(b)))
    .map(([route]) => route)
    .sort();

describe('nothing lost: every block of the inventory, where it is shown', () => {
  it('MUST-FIND: the tree reaches a component through layouts, @/ imports and index files', () => {
    expect(PAGES['/dashboard']).toBeDefined();
    // /dashboard's layout renders AppLayout, AppLayout renders BottomNav, BottomNav MoreSheet.
    expect(
      [...TREES['/dashboard']!].some((f) => f.endsWith(path.join('layout', 'MoreSheet.tsx')))
    ).toBe(true);
    expect(Object.keys(PAGES).length).toBeGreaterThanOrEqual(27);
  });

  it('MUST-FIND: a block that is not rendered anywhere is found missing', () => {
    expect(routesShowing({ block: 'ThisBlockDoesNotExist', routes: ['/dashboard'] })).toEqual([]);
    // InactivityWarningModal exists as a file but nothing renders it (found by 17-3).
    expect(routesShowing({ block: 'InactivityWarningModal', routes: 'shell' })).toEqual([]);
    expect(showsIn(SHELL, jsx('InactivityWarningModal'))).toBe(false);
  });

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

  it('every signed-in page has the shell (and so the navigation and the + button)', () => {
    const shellLayout = path.join(SRC, 'components', 'layout', 'AppLayout.tsx');
    const signedIn = Object.keys(PAGES).filter(
      (r) => !(r in REACHED_FROM_OUTSIDE) || r === '/analytics'
    );
    const without = signedIn.filter((r) => !TREES[r]!.has(shellLayout));
    expect(without).toEqual([]);
  });
});

describe('every page can be reached from its hub or the navigation', () => {
  const linked = (file: string, route: string) => read(file).includes(`'${route}'`);
  const NAV = ['Sidebar.tsx', 'MoreSheet.tsx', 'BottomNav.tsx'].map((f) =>
    path.join(SRC, 'components', 'layout', f)
  );
  const HUBS: Record<string, string> = {
    '/settings/': path.join(APP, '(dashboard)', 'settings', 'page.tsx'),
    '/household/': path.join(APP, 'household', 'page.tsx'),
  };

  it.each(Object.keys(PAGES).filter((r) => !(r in REACHED_FROM_OUTSIDE)))('%s', (route) => {
    const hub = Object.entries(HUBS).find(([prefix]) => route.startsWith(prefix))?.[1];
    const from = hub ? [hub] : NAV;
    expect(
      from.filter((file) => linked(file, route)).map((f) => path.relative(SRC, f))
    ).not.toEqual([]);
  });

  it('MUST-FIND: a sub-page missing from its hub is caught', () => {
    expect(linked(HUBS['/settings/']!, '/settings/no-such-page')).toBe(false);
  });

  it('every page reached only from outside says how', () => {
    for (const route of Object.keys(REACHED_FROM_OUTSIDE)) expect(PAGES[route]).toBeDefined();
  });
});
