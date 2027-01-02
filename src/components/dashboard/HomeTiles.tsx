'use client';

/**
 * The four tiles of the home page (17-6; spec section 3, Табло): Категории, Бюджети, Прогноза,
 * Анализи. Each shows one live value (principle 4) and opens its page; while a value loads it is
 * a skeleton line, and a tile with nothing to show yet says when it will (D4).
 *
 * Категории and Прогноза are the Анализи hub's own topics (same hooks, same values). Бюджети:
 * how many budgets are over, or all within, plus the score when gamification is on; with no
 * budget yet, „Задай бюджет“. Анализи: the insights of the last 7 days that are not dismissed.
 */

import useSWR from 'swr';
import { SimpleGrid, Text } from '@chakra-ui/react';
import { subDays } from 'date-fns';
import { useTranslations } from 'next-intl';
import { HubTile } from '@/components/layout/HubTile';
import type { HubTopic } from '@/components/layout/hubTopic';
import { useCategoriesTopic, useForecastTopic } from '@/lib/insightsHub/useInsightsTopics';
import { useBudgets } from '@/lib/hooks/useBudgets';
import { useBudgetScore } from '@/lib/hooks/useBudgetScore';
import { useGamification } from '@/lib/hooks/useGamification';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { NARROW_PAGE, ONE_COLUMN_PAGE } from '@/lib/utils/largeText';

/** "New" for the Анализи tile: created in the last 7 days, not dismissed. */
export const NEW_INSIGHTS_DAYS = 7;

/**
 * The request the Анализи tile makes: only the count (`total`) is read. The window is 7 calendar
 * days including today, from the person's OWN midnight six days ago, sent as an instant (the
 * stored time is a timestamp; a bare date would be the server's midnight).
 */
export function newInsightsKey(today: string): string {
  const since = subDays(new Date(`${today}T00:00:00`), NEW_INSIGHTS_DAYS - 1).toISOString();
  return `/api/insights?limit=1&dismissed=false&since=${encodeURIComponent(since)}`;
}

async function fetchTotal(url: string): Promise<{ total: number }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch insights');
  return res.json();
}

type Tile = HubTopic & { key: string };

function useBudgetsTile(): Tile {
  const t = useTranslations();
  const { data, isLoading, error } = useBudgets();
  const { enabled } = useGamification();
  const { data: score } = useBudgetScore();
  const base = { key: 'budgets', href: '/budgets', title: t('hub.tile.budgets') };
  // A failed read is said, never an empty tile (principle 4).
  if (!data) return error ? { ...base, value: t('budgets.loadFailed') } : { ...base, isLoading };
  if (data.budgets.length === 0) return { ...base, value: t('budgets.setBudget') };
  // Statuses computed without amounts still waiting for conversion are not known (degradation
  // policy: a partial figure is suppressed): the tile says how many wait instead.
  if ((data.pendingCount ?? 0) > 0) {
    return { ...base, value: t('common.notYetConverted', { count: data.pendingCount }) };
  }
  const over = data.budgets.filter((b) => b.status === 'over').length;
  const s = enabled ? score?.budgetScore : undefined;
  return {
    ...base,
    value: over > 0 ? t('hub.tile.budgetsOver', { count: over }) : t('hub.tile.budgetsOk'),
    // „Резултат: 55“ (Niki, 2026-12-25): the full sentence was cut off on a tile.
    description: s ? t('hub.tile.score', { score: s.score }) : undefined,
  };
}

function useInsightsTile(): Tile {
  const t = useTranslations();
  const today = useClientToday();
  const { data, isLoading, error } = useSWR(newInsightsKey(today), fetchTotal, {
    dedupingInterval: 5000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
  return {
    key: 'insights',
    href: '/insights',
    title: t('hub.tile.insights'),
    isLoading: isLoading && !data,
    value: data
      ? data.total > 0
        ? t('hub.tile.insightsNew', { count: data.total })
        : t('hub.tile.insightsNone')
      : error
        ? t('insights.failedToLoad')
        : undefined,
  };
}

export function HomeTiles() {
  const t = useTranslations();
  const categories = useCategoriesTopic();
  const forecast = useForecastTopic();
  const budgets = useBudgetsTile();
  const insights = useInsightsTile();
  const tiles: Tile[] = [
    {
      key: 'categories',
      ...categories,
      // The amount on its own line (17-6): „Транспорт ·“ broke after the dot at 360 px.
      value: categories.parts ? (
        <>
          <Text as="span" display="block">
            {categories.parts.category}
          </Text>
          <Text as="span" display="block">
            {categories.parts.amount}
          </Text>
        </>
      ) : (
        (categories.value ?? categories.emptyText)
      ),
    },
    budgets,
    {
      key: 'forecast',
      ...forecast,
      // Said as expenses of the whole month (Niki, 2027-01-01): „~1358 € до края на месеца“ next
      // to „Остават“ could be read as the money left.
      ...(forecast.estimate
        ? {
            value: t('hub.tile.forecastMonth', { amount: forecast.estimate }),
            description: t('hub.tile.forecastMonthHint'),
          }
        : { value: forecast.value ?? forecast.emptyText }),
    },
    insights,
  ];
  return (
    <SimpleGrid
      as="section"
      columns={{ base: 2, lg: 4 }}
      spacing={{ base: 3, md: 4 }}
      mb={{ base: 6, md: 8 }}
      sx={{
        [ONE_COLUMN_PAGE]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
        [NARROW_PAGE]: { gridTemplateColumns: 'minmax(0, 1fr)' },
      }}
    >
      {tiles.map(({ key, ...tile }) => (
        <HubTile
          key={key}
          href={tile.href}
          title={tile.title}
          value={tile.value}
          description={tile.description}
          isLoading={tile.isLoading}
          notYet={tile.notYet}
        />
      ))}
    </SimpleGrid>
  );
}
