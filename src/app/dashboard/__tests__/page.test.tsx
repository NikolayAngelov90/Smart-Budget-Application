/**
 * The home page (17-6, the slim home) — the real page with its blocks as stubs (each has its own
 * suite), except the streak, which renders through the REAL gamification gate (15.6):
 *  - the five blocks: one H1, the hero with the streak in its top row, the attention slot, the
 *    four tiles, the last transactions; and nothing of what left (charts, coach, budgets card);
 *  - gamification off: no streak, the same core surface;
 *  - the installed app's "add a transaction" shortcut opens the form and drops its parameter;
 *  - a missing performance mark is logged, and the page still renders (silent-catch story).
 */

import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import DashboardPage from '@/app/dashboard/page';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { logger } from '@/lib/utils/logger';

jest.mock('@/components/dashboard/BalanceFlowHero', () => ({
  // The stub renders what the page puts in the hero's top row: the real StreakBadge.
  BalanceFlowHero: ({ topRight }: { topRight?: ReactNode }) => (
    <div data-testid="balance-hero">
      <div data-testid="hero-top-right">{topRight}</div>
    </div>
  ),
}));
jest.mock('@/components/dashboard/AttentionSlot', () => ({
  AttentionSlot: () => <div data-testid="attention-slot" />,
}));
jest.mock('@/components/dashboard/HomeTiles', () => ({
  HomeTiles: () => <div data-testid="home-tiles" />,
}));
jest.mock('@/components/dashboard/RecentTransactions', () => ({
  RecentTransactions: () => <div data-testid="recent-transactions" />,
  RECENT_TRANSACTIONS_KEY: '/api/transactions?limit=3&offset=0',
}));
jest.mock('@/components/transactions/TransactionEntryModal', () => ({
  __esModule: true,
  default: ({ isOpen, onSuccess }: { isOpen: boolean; onSuccess: () => Promise<void> }) => (
    <>
      {isOpen ? <div data-testid="transaction-form-open" /> : null}
      <button data-testid="saved-a-transaction" onClick={() => void onSuccess()} />
    </>
  ),
}));
const mockMutate = jest.fn((...args: unknown[]) => Promise.resolve(args.length));
jest.mock('swr', () => ({
  ...jest.requireActual('swr'),
  useSWRConfig: () => ({ mutate: mockMutate }),
}));
jest.mock('@/hooks/usePullToRefresh', () => ({
  usePullToRefresh: () => ({ containerRef: { current: null }, isRefreshing: false }),
}));
// The streak renders for real through the gate; its data says a 5-day streak logged today.
jest.mock('@/lib/hooks/useStreak', () => ({
  useStreak: () => ({
    data: {
      streak: {
        current_streak: 5,
        longest_streak: 5,
        // Above 1, so the full badge would show the weeks: home must not (17-6).
        weekly_streak: 3,
        last_log_date: new Date().toLocaleDateString('en-CA'),
      },
    },
    error: undefined,
    isLoading: false,
    mutate: jest.fn(),
  }),
  STREAK_KEY: '/api/streaks',
}));
jest.mock('@/lib/hooks/useUserPreferences', () => ({ useUserPreferences: jest.fn() }));

const mockUsePrefs = useUserPreferences as jest.MockedFunction<typeof useUserPreferences>;
const prefs = (gamification: boolean | undefined) =>
  ({
    preferences: {
      currency_format: 'EUR' as const,
      date_format: 'MM/DD/YYYY' as const,
      onboarding_completed: true,
      language: 'en' as const,
      ...(gamification === undefined ? {} : { gamification_enabled: gamification }),
    },
    isLoading: false,
    error: undefined,
  }) as ReturnType<typeof useUserPreferences>;

const renderPage = () =>
  render(
    <ChakraProvider>
      <DashboardPage />
    </ChakraProvider>
  );

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(window.performance, {
    mark: jest.fn(),
    measure: jest.fn(),
    getEntriesByName: jest.fn(() => []),
  });
  window.history.replaceState(null, '', '/dashboard');
});

describe('the slim home (17-6)', () => {
  it('holds the five blocks, the streak in the hero top row, and nothing that left', () => {
    mockUsePrefs.mockReturnValue(prefs(true));
    const { container } = renderPage();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByTestId('balance-hero')).toBeInTheDocument();
    expect(screen.getByTestId('hero-top-right')).toHaveTextContent(/5/);
    // The day streak alone on home: the weeks are on /budgets.
    expect(screen.getByTestId('hero-top-right')).not.toHaveTextContent(/weekStreak|3 weeks/);
    // The order of the blocks on the page.
    const order = ['balance-hero', 'attention-slot', 'home-tiles', 'recent-transactions'].map(
      (id) =>
        [...container.querySelectorAll('[data-testid]')].findIndex(
          (el) => el.getAttribute('data-testid') === id
        )
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(screen.queryByTestId('transaction-form-open')).not.toBeInTheDocument();
  });

  it('gamification off: no streak, the same core surface', () => {
    mockUsePrefs.mockReturnValue(prefs(false));
    renderPage();
    expect(screen.getByTestId('hero-top-right')).toBeEmptyDOMElement();
    for (const id of ['attention-slot', 'home-tiles', 'recent-transactions']) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
  });

  it('the installed app\'s "add a transaction" shortcut opens the form and drops its parameter', async () => {
    mockUsePrefs.mockReturnValue(prefs(true));
    window.history.replaceState(null, '', '/dashboard?action=add-transaction&utm=x#top');
    renderPage();
    expect(await screen.findByTestId('transaction-form-open')).toBeInTheDocument();
    expect(window.location.search).toBe('?utm=x');
    expect(window.location.hash).toBe('#top');
  });
});

describe('after a transaction (17-6)', () => {
  const matched = (key: string) =>
    mockMutate.mock.calls.some(
      ([matcher]) => typeof matcher === 'function' && (matcher as (k: string) => boolean)(key)
    );

  it.each([
    [true, true],
    [false, false],
  ])(
    'gamification %s: the slot and the tiles refresh; the score and comeback only when on',
    async (on, gamified) => {
      mockUsePrefs.mockReturnValue(prefs(on));
      renderPage();
      screen.getByTestId('saved-a-transaction').click();
      await waitFor(() => expect(matched('/api/attention')).toBe(true));
      // The first transaction leaves the slot; the tiles' data moves with it.
      expect(matched('/api/budgets?today=2026-12-25')).toBe(true);
      expect(matched('/api/transactions?limit=3&offset=0')).toBe(true);
      expect(matched('/api/gamification/score?today=2026-12-25')).toBe(gamified);
      expect(matched('/api/comeback')).toBe(gamified);
    }
  );
});

describe('Dashboard performance marks (silent-catch story)', () => {
  it('a missing start mark is logged with PERF_MARK_FAILED, and the page still renders', async () => {
    // performance.measure throws (a DOMException named SyntaxError in browsers)
    // when a named mark does not exist, e.g. after a remount.
    const missing = Object.assign(new Error("The mark 'dashboard-render-start' does not exist."), {
      name: 'SyntaxError',
    });
    Object.assign(window.performance, {
      mark: jest.fn(),
      measure: jest.fn(() => {
        throw missing;
      }),
      getEntriesByName: jest.fn(() => []),
    });
    const debug = jest.spyOn(logger, 'debug').mockImplementation(() => {});
    mockUsePrefs.mockReturnValue(prefs(false));

    renderPage();

    await waitFor(() =>
      expect(debug).toHaveBeenCalledWith('Dashboard', '[PERF_MARK_FAILED]', missing)
    );
    expect(screen.getByTestId('balance-hero')).toBeInTheDocument();
    debug.mockRestore();
  });
});
