'use client';

/**
 * Анализи → Категории (wireframe 3): the period switch, the total, the donut, and the list of
 * categories with their amounts, each opening its transactions for the period.
 *
 * Not held back by the topic's "no spending this month yet": the page has a period switch, and
 * a week or a year can have spending when the month has none. Each period's empty state is the
 * donut's own.
 */

import { useState } from 'react';
import { Link as ChakraLink, SimpleGrid, Text, VStack } from '@chakra-ui/react';
import { ChevronRightIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { CategorySpendingChart } from '@/components/dashboard/CategorySpendingChart';
import { PeriodSelector } from '@/components/dashboard/PeriodSelector';
import { CategoryBreakdownList } from '@/components/insights/CategoryBreakdownList';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useCategoriesTopic } from '@/lib/insightsHub/useInsightsTopics';
import { useSpendingByCategory } from '@/lib/hooks/useSpendingByCategory';
import { useAppLocale } from '@/i18n/useAppLocale';
import { formatCurrency } from '@/lib/utils/currency';
import { isDashboardPeriod, type DashboardPeriod } from '@/lib/utils/dashboardPeriod';

/** A lookup, because Bulgarian inflects these (the dashboard's eyebrows). */
const PERIOD_LABEL: Record<DashboardPeriod, string> = {
  week: 'dashboard.thisWeek',
  month: 'dashboard.thisMonth',
  quarter: 'dashboard.thisQuarter',
  year: 'dashboard.thisYear',
};

export default function CategoriesTopicPage() {
  const t = useTranslations();
  const locale = useAppLocale();
  const topic = useCategoriesTopic();
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const { data } = useSpendingByCategory(undefined, period);
  // The window the server aggregated, not the pending selection (Story 16-6).
  const shown: DashboardPeriod = isDashboardPeriod(data?.period) ? data.period : period;
  // A total with amounts still waiting for conversion would be too low: then the period alone,
  // and the donut's note says what waits.
  const total =
    data && !(data.pendingCount ?? 0)
      ? formatCurrency(data.total, locale, data.baseCurrency)
      : null;

  return (
    <InsightsSubPage topic={{ ...topic, notYet: undefined }}>
      <VStack align="stretch" spacing={4}>
        <Text color="fg.muted" data-testid="categories-subtitle">
          {total
            ? t('insightsHub.categoriesSubtitle', { period: t(PERIOD_LABEL[shown]), amount: total })
            : t(PERIOD_LABEL[shown])}
        </Text>
        {/* On a phone the way to the categories themselves (17-12); Настройки has it too. */}
        <ChakraLink
          as={NextLink}
          href="/categories"
          color="accent"
          fontWeight="medium"
          display="inline-flex"
          alignItems="center"
          alignSelf="flex-start"
          minH="44px"
        >
          {t('insightsHub.manageCategories')}
          <ChevronRightIcon />
        </ChakraLink>
        <PeriodSelector value={period} onChange={setPeriod} />
        <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={4} alignItems="start">
          <CategorySpendingChart chartType="donut" height={200} period={period} detailsOnPage />
          <CategoryBreakdownList period={period} />
        </SimpleGrid>
      </VStack>
    </InsightsSubPage>
  );
}
