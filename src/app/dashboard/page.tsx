'use client';

/**
 * Табло, the slim home (17-6; spec-epic-17-one-topic-per-page.md section 3): at most five blocks.
 *
 *   1. the hero: what is left this period, the period switch, the streak in its top row
 *   2. ONE attention slot (section 4: notice > first transaction > welcome back > comeback >
 *      budget > feature introduction), or nothing
 *   3. four tiles: Категории, Бюджети, Прогноза, Анализи, each with one live value
 *   4. the last 3 transactions, then „Всички“
 *
 * Everything that left is one tap away on its own page: the charts and the "Поглед напред"
 * blocks on the Анализи pages (17-4), the score, the budgets and the comeback challenge on
 * /budgets (17-5), the latest insights on the Анализи hub.
 *
 * `/dashboard?action=add-transaction` (the installed app's shortcut) opens the transaction form.
 */

import { useCallback, useEffect, useState } from 'react';
import { Box, Flex, Grid, GridItem, Heading, VisuallyHidden } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
// useSWRConfig().mutate is scoped to the app's localStorage cache provider —
// the module-level `mutate` export binds to SWR's DEFAULT cache and never
// reaches the hooks (proven in the 15-1 review).
import { useSWRConfig } from 'swr';
import { BalanceFlowHero } from '@/components/dashboard/BalanceFlowHero';
import { StreakBadge } from '@/components/dashboard/StreakBadge';
import { AttentionSlot } from '@/components/dashboard/AttentionSlot';
import { HomeTiles } from '@/components/dashboard/HomeTiles';
import {
  RecentTransactions,
  RECENT_TRANSACTIONS_KEY,
} from '@/components/dashboard/RecentTransactions';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { DASHBOARD_STATS_KEY } from '@/lib/hooks/useDashboardStats';
import { BUDGETS_KEY } from '@/lib/hooks/useBudgets';
import { STREAK_KEY } from '@/lib/hooks/useStreak';
import { SCORE_KEY } from '@/lib/hooks/useBudgetScore';
import { COMEBACK_KEY } from '@/lib/hooks/useComeback';
import { ATTENTION_KEY } from '@/lib/attention/types';
import { advanceStreak, localDayKey } from '@/lib/ai/streakEngine';
import type { StreakResponse } from '@/types/database.types';
import type { DashboardPeriod } from '@/lib/utils/dashboardPeriod';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import TransactionEntryModal from '@/components/transactions/TransactionEntryModal';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { logger } from '@/lib/utils/logger';
import { ONE_COLUMN_PAGE, PAGE_CONTAINER } from '@/lib/utils/largeText';

/** What the home page shows, by key prefix (each key carries the client's `?today=` or more). */
const HOME_KEYS = [
  DASHBOARD_STATS_KEY,
  ATTENTION_KEY,
  BUDGETS_KEY,
  '/api/dashboard/spending-by-category',
  '/api/dashboard/budget-forecast',
  '/api/insights?',
  RECENT_TRANSACTIONS_KEY,
];

export default function DashboardPage() {
  const t = useTranslations('dashboard');
  const { mutate } = useSWRConfig();
  const { preferences } = useUserPreferences();
  const gamification = preferences?.gamification_enabled ?? true;
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);

  // The installed app's "add a transaction" shortcut (manifest): open the form on arrival, then
  // drop the parameter (that one only) so a refresh does not open it again. Read from window
  // (not useSearchParams) to avoid a Suspense boundary, as /categories does.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('action') === 'add-transaction') {
      setIsTransactionModalOpen(true);
      url.searchParams.delete('action');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // Story 7.2: performance marks around the first render.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.performance) {
      performance.mark('dashboard-render-start');
    }
  }, []);

  // Performance monitoring: Mark dashboard render end and measure
  useEffect(() => {
    if (typeof window !== 'undefined' && window.performance) {
      // Wait for next tick to ensure DOM is rendered
      const timeoutId = setTimeout(() => {
        performance.mark('dashboard-render-end');

        // Measure the time between start and end
        try {
          performance.measure('dashboard-render', 'dashboard-render-start', 'dashboard-render-end');

          // Get the measurement
          const measurements = performance.getEntriesByName('dashboard-render');
          const lastMeasurement = measurements[measurements.length - 1];
          if (lastMeasurement) {
            const renderTime = lastMeasurement.duration;
            console.log(`📊 Dashboard render time: ${Math.round(renderTime)}ms`);

            // Vercel Analytics automatically captures these performance marks
            // Check if it exceeds 2s threshold
            if (renderTime > 2000) {
              console.warn(
                `⚠️ Dashboard render time exceeds 2s threshold: ${Math.round(renderTime)}ms`
              );
            }
          }
        } catch (error) {
          // The marks may not exist (e.g. a remount). Dev-only diagnostics.
          logger.debug('Dashboard', '[PERF_MARK_FAILED]', error);
        }
      }, 0);

      return () => clearTimeout(timeoutId);
    }
  });

  const revalidate = useCallback(
    (prefixes: string[]) =>
      Promise.all(
        prefixes.map((prefix) =>
          mutate((key) => typeof key === 'string' && key.startsWith(prefix), undefined, {
            revalidate: true,
          })
        )
      ),
    [mutate]
  );

  // AC-10.8.4: pull to refresh revalidates what the home page shows. The gamification keys
  // only when it is on: a null-keyed hook does not subscribe, and these GETs evaluate
  // achievements and create comeback challenges on the server (15.6).
  const { containerRef, isRefreshing } = usePullToRefresh(
    useCallback(async () => {
      await revalidate(gamification ? [...HOME_KEYS, STREAK_KEY, SCORE_KEY] : HOME_KEYS);
    }, [revalidate, gamification])
  );

  return (
    <Box
      ref={containerRef}
      maxW="1120px"
      // On a phone the page's side margin does not grow with enlarged text (0 at normal text).
      mx={{ base: 'calc(min(1rem, 5vw) - 1rem)', md: 'auto' }}
      w={{ base: 'auto', md: 'full' }}
      sx={PAGE_CONTAINER}
    >
      {/* Single semantic page title for screen readers — the visible page
          identity is carried by the personalized greeting inside the hero. */}
      <VisuallyHidden>
        <Heading as="h1">{t('title')}</Heading>
      </VisuallyHidden>

      {isRefreshing && (
        <Flex justify="center" py={3}>
          <LocalizedSpinner size="sm" color="accent" />
        </Flex>
      )}

      {/* The approved wireframe: on a phone one column in reading order (hero, attention,
          tiles, transactions); from lg up two columns, the hero on the left and the attention
          item and the last transactions on the right, the four tiles below both. */}
      <Grid
        templateAreas={{
          base: '"hero" "attention" "tiles" "recent"',
          lg: '"hero attention" "hero recent" "tiles tiles"',
        }}
        templateColumns={{ base: 'minmax(0, 1fr)', lg: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}
        templateRows={{ lg: 'auto 1fr auto' }}
        columnGap={{ lg: 6 }}
        sx={{
          [ONE_COLUMN_PAGE]: {
            gridTemplateAreas: '"hero" "attention" "tiles" "recent"',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gridTemplateRows: 'none',
          },
        }}
      >
        {/* 1. The hero, the day streak beside the greeting (spec section 2). */}
        <GridItem area="hero" mb={{ base: 4, md: 5, lg: 6 }}>
          <BalanceFlowHero
            period={period}
            onPeriodChange={setPeriod}
            topRight={<StreakBadge variant="days" />}
          />
        </GridItem>

        {/* 2. One item that needs attention, or nothing. */}
        <GridItem area="attention">
          <AttentionSlot onAddTransaction={() => setIsTransactionModalOpen(true)} />
        </GridItem>

        {/* 3. Four tiles, each one tap from its page. */}
        <GridItem area="tiles">
          <HomeTiles />
        </GridItem>

        {/* 4. The last 3 transactions → „Всички“. */}
        <GridItem area="recent" mb={{ base: 6, md: 8 }}>
          <RecentTransactions />
        </GridItem>
      </Grid>

      {/* The first-transaction prompt and the installed app's shortcut open this form. */}
      <TransactionEntryModal
        isOpen={isTransactionModalOpen}
        onClose={() => setIsTransactionModalOpen(false)}
        onSuccess={async () => {
          setIsTransactionModalOpen(false);
          // Story 15.1 AC #3: optimistic streak bump via the CLIENT-side engine, then background
          // revalidation reconciles with server truth (the POST already recorded it). Only an
          // EXISTING cached streak advances: fabricating from an empty cache would flash
          // "1-day streak" at a 30-day user (15-1 review).
          mutate<StreakResponse>(
            STREAK_KEY,
            (current) =>
              current?.streak
                ? { streak: advanceStreak(current.streak, localDayKey(new Date())).state }
                : current,
            { revalidate: true }
          ).catch(() => {
            // swallow-ok: this only revalidates the optimistic streak; the POST already
            // recorded the transaction server-side, and the next focus/refresh refetches.
          });
          // The first transaction leaves the attention slot; the score and the comeback
          // challenge move with each log (15.2 AC #4, 15.4), only with gamification on (15.6:
          // their GETs evaluate achievements and create challenges on the server).
          await revalidate(gamification ? [...HOME_KEYS, SCORE_KEY, COMEBACK_KEY] : HOME_KEYS);
        }}
      />
    </Box>
  );
}
