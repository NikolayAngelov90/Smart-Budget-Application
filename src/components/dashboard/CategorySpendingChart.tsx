'use client';

/**
 * CategorySpendingChart Component
 * Story 5.3: Monthly Spending by Category (Pie/Donut Chart)
 * Story 5.6: Added onClick handler for drill-down navigation
 * Story 7.3: Refactored to use centralized Realtime subscription manager
 * HP-1: follows the dashboard period selector; localized.
 *
 * Displays expense breakdown by category using Recharts PieChart
 */

import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { useTranslations } from 'next-intl';
import {
  Box,
  Text,
  VStack,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Skeleton,
} from '@chakra-ui/react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { useSpendingByCategory } from '@/lib/hooks/useSpendingByCategory';
import { useRealtimeSubscription } from '@/lib/hooks/useRealtimeSubscription';
import { formatCurrency } from '@/lib/utils/currency';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { isDashboardPeriod, type DashboardPeriod } from '@/lib/utils/dashboardPeriod';
import { useAppLocale } from '@/i18n/useAppLocale';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { NO_CATEGORY_ID } from '@/lib/categories/noCategory';
import { formatNumber, formatPercent } from '@/lib/utils/formatAmount';

export interface CategorySpendingChartProps {
  month?: string; // YYYY-MM format, defaults to current month
  /** Dashboard period. Ignored when an explicit `month` is given. */
  period?: DashboardPeriod;
  chartType?: 'pie' | 'donut'; // Default: 'donut'
  height?: number; // Default: 300
  /** The page lists the categories and the total itself (Анализи → Категории): no total line,
   *  no legend, no hidden table, which would only repeat them. */
  detailsOnPage?: boolean;
}

/**
 * The drill-down query for a slice.
 *
 * Exported and pure because it cannot be reached through the rendered chart:
 * Recharts draws into a `ResponsiveContainer`, which has zero width in jsdom,
 * so the clickable `<Pie>` never exists in a test. Testing the navigation
 * through the UI is therefore impossible; testing the URL is not.
 *
 * D2: prefer the window's real bounds. `month` is only the ANCHOR month, so a
 * slice representing a year of spend used to open a single month's
 * transactions. The fallback exists because the persisted SWR cache can replay
 * a response written before the route sent bounds.
 */
export function buildDrillDownQuery(
  categoryId: string,
  data: { start?: string; end?: string; month?: string } | undefined,
  monthProp?: string
): string {
  const params = new URLSearchParams({ category: categoryId });
  // A category has one type; "No category" holds both, and the chart counts expenses.
  if (categoryId === NO_CATEGORY_ID) params.set('type', 'expense');
  if (data?.start && data?.end) {
    params.set('startDate', data.start);
    params.set('endDate', data.end);
  } else {
    params.set('month', monthProp || data?.month || format(new Date(), 'yyyy-MM'));
  }
  return params.toString();
}

/** Empty-state copy per period. A lookup, not a built string: Bulgarian
 *  inflects these differently and interpolation produces broken grammar. */
const EMPTY_COPY: Record<DashboardPeriod, string> = {
  week: 'noExpensesWeek',
  month: 'noExpensesMonth',
  quarter: 'noExpensesQuarter',
  year: 'noExpensesYear',
};

interface ChartDataPoint {
  /** The name as it is shown. */
  name: string;
  value: number;
  color: string;
  percentage: number;
  category_id: string;
  [key: string]: string | number; // Index signature for Recharts compatibility
}

export function CategorySpendingChart({
  month,
  period,
  detailsOnPage = false,
  chartType = 'donut',
  height = 300,
}: CategorySpendingChartProps) {
  const locale = useAppLocale();
  const t = useTranslations('dashboard');
  const tCommon = useTranslations('common');
  const shownName = useCategoryName();
  const chart = useChartColors();
  const { data, error, isLoading, mutate } = useSpendingByCategory(month, period);
  const router = useRouter();
  // The currency the amounts ARE in, as the server says.
  const currencyCode = data?.baseCurrency;

  // Empty-state copy follows the window the SERVER aggregated, not the pending
  // selection: `keepPreviousData` keeps the outgoing figures on screen while the
  // next window loads, so labelling by selection would caption this year's
  // request with last month's data (the Story 16-6 lesson).
  //
  // Narrowed rather than trusted: `data.period` is untyped JSON off the wire (or
  // out of the persisted cache, written by an older build). An unrecognised
  // value would index EMPTY_COPY to `undefined` and `t(undefined)` throws,
  // taking the card down instead of showing a wrong word.
  const shownPeriod: DashboardPeriod = isDashboardPeriod(data?.period)
    ? data.period
    : (period ?? 'month');

  // D2: drill down into the window the user is actually looking at.
  const drillDownParams = (categoryId: string) => buildDrillDownQuery(categoryId, data, month);

  // Subscribe to real-time transaction changes via centralized manager
  useRealtimeSubscription((event) => {
    console.log('[CategorySpendingChart] Realtime update received:', event.eventType);
    mutate();
  });

  // Error state
  if (error) {
    return (
      <Box
        p={6}
        bg="surface"
        borderRadius="lg"
        boxShadow="sm"
        borderWidth="1px"
        borderColor="border"
      >
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          <AlertTitle>{t('categoryChartError')}</AlertTitle>
          <AlertDescription>{t('categoryChartErrorHint')}</AlertDescription>
        </Alert>
      </Box>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <Box
        p={6}
        bg="surface"
        borderRadius="lg"
        boxShadow="sm"
        borderWidth="1px"
        borderColor="border"
      >
        <Skeleton height="32px" width="250px" mb={4} />
        <Skeleton height={`${height}px`} borderRadius="md" />
      </Box>
    );
  }

  // T10, with the empty state too: "no expenses" alone would be wrong while some wait.
  const pendingNote = !!data?.pendingCount && (
    <Text fontSize="xs" color="fg.muted" data-testid="categories-pending-note">
      {tCommon('notYetConverted', { count: data.pendingCount })}
    </Text>
  );

  // Empty state
  if (!data || data.categories.length === 0) {
    return (
      // The card title lives on the page (one heading per card — the two used
      // to render on top of each other, the page's localized and this one's
      // hardcoded English).
      <Box
        p={6}
        bg="surface"
        borderRadius="lg"
        boxShadow="sm"
        borderWidth="1px"
        borderColor="border"
      >
        <VStack py={8} spacing={3}>
          <Text fontSize="4xl" color="fg.subtle" aria-hidden="true">
            📊
          </Text>
          <Text fontSize="lg" fontWeight="medium" color="fg.muted">
            {t(EMPTY_COPY[shownPeriod])}
          </Text>
          <Text fontSize="sm" color="fg.subtle" textAlign="center">
            {t('noExpensesHint')}
          </Text>
          {pendingNote}
        </VStack>
      </Box>
    );
  }

  // Prepare chart data
  const chartData: ChartDataPoint[] = data.categories.map((cat) => ({
    name: shownName(cat, data.categories),
    value: cat.total,
    color: cat.category_color,
    percentage: cat.percentage,
    category_id: cat.category_id,
  }));

  // Handle pie slice click for drill-down navigation (Story 5.6)
  const handlePieClick = (data: ChartDataPoint) => {
    router.push(`/transactions?${drillDownParams(data.category_id)}`);
  };

  // Custom tooltip
  const CustomTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{ payload: ChartDataPoint }>;
  }) => {
    if (active && payload && payload.length) {
      const firstPayload = payload[0];
      if (!firstPayload) return null;
      const data = firstPayload.payload;
      return (
        <Box
          bg="surface"
          p={3}
          borderRadius="md"
          boxShadow="lg"
          borderWidth="1px"
          borderColor="border"
        >
          <Text fontWeight="bold" fontSize="sm" mb={1}>
            {data.name}
          </Text>
          <Text fontSize="sm" color="fg">
            {formatCurrency(data.value, locale, currencyCode)}
          </Text>
          <Text fontSize="xs" color="fg.subtle">
            {t('ofTotal', { percent: formatNumber(data.percentage, locale, 1) })}
          </Text>
        </Box>
      );
    }
    return null;
  };

  return (
    <Box p={6} bg="surface" borderRadius="lg" boxShadow="sm" borderWidth="1px" borderColor="border">
      <VStack align="stretch" spacing={4}>
        {/* No heading here: the page titles this card. Rendering one in both
            places printed it twice, and only the page's was localized. */}
        {!detailsOnPage && (
          <Text fontSize="sm" color="fg.muted">
            {t('categoryChartTotal', {
              amount: formatCurrency(data.total, locale, currencyCode),
            })}
          </Text>
        )}
        {pendingNote}

        <ResponsiveContainer width="100%" height={height}>
          {/* recharts' own keyboard layer names and focuses the chart (role="application",
              arrow keys move the tooltip). It is not a button: Enter does not drill down, and
              role="button" on every slice made each a nameless-looking button (17-2). */}
          <PieChart aria-label={t('categoryChartAria')}>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              labelLine={false}
              outerRadius={80}
              innerRadius={chartType === 'donut' ? 50 : 0}
              fill={chart.accent}
              dataKey="value"
              onClick={(data) => handlePieClick(data)}
              cursor="pointer"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip />} />
            {/* No fixed height: three lines of names ran into the card's border (17-4).
                recharts measures the legend and gives the donut what is left. */}
            {!detailsOnPage && (
              <Legend
                verticalAlign="bottom"
                formatter={(value: string) => (
                  <span style={{ fontSize: '14px', color: chart.tick }}>{value}</span>
                )}
              />
            )}
          </PieChart>
        </ResponsiveContainer>

        {/* Accessible data table (visually hidden); the page's own list replaces it there */}
        {!detailsOnPage && (
          <table
            aria-label={t('categoryTableLabel')}
            style={{
              position: 'absolute',
              width: '1px',
              height: '1px',
              padding: 0,
              margin: '-1px',
              overflow: 'hidden',
              clip: 'rect(0, 0, 0, 0)',
              whiteSpace: 'nowrap',
              border: 0,
            }}
          >
            <thead>
              <tr>
                <th>{t('tableCategory')}</th>
                <th>{t('tableAmount')}</th>
                <th>{t('tablePercentage')}</th>
              </tr>
            </thead>
            <tbody>
              {data?.categories.map((cat) => (
                <tr key={cat.category_id}>
                  <td>{shownName(cat, data.categories)}</td>
                  <td>{formatCurrency(cat.total, locale, currencyCode)}</td>
                  <td>{formatPercent(cat.percentage, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </VStack>
    </Box>
  );
}
