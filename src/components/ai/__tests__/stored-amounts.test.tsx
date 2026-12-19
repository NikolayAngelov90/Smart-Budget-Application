/**
 * Currencies step 6: heatmap, projections, seasonal and values show their amounts in
 * the currency the SERVER names, and say how many amounts are not converted yet (T10).
 * Real components; only their data and the disclosure gate are replaced.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { AnnualizedProjections } from '../AnnualizedProjections';
import { SeasonalAwareness } from '../SeasonalAwareness';
import { SpendingHeatmap } from '../SpendingHeatmap';
import { ValuesSpendingCard } from '@/components/values/ValuesSpendingCard';

const mockShared = {
  hasEnoughData: true,
  baseCurrency: 'USD',
  pendingCount: 0,
  isLoading: false,
  error: undefined,
};
const mockToday = new Date();
const mockMonth = `${mockToday.getFullYear()}-${String(mockToday.getMonth() + 1).padStart(2, '0')}`;
jest.mock('@/lib/hooks/useSpendingHeatmap', () => ({
  useSpendingHeatmap: () => ({
    ...mockShared,
    data: [{ date: `${mockMonth}-01`, total: 127, count: 1 }],
  }),
}));
jest.mock('@/lib/hooks/useAnnualizedProjections', () => ({
  useAnnualizedProjections: () => ({
    ...mockShared,
    months_analyzed: 1,
    projections: [
      {
        category_id: 'c',
        category_name: 'Food',
        category_color: '#000',
        monthly_avg: 127,
        annual_projection: 1524,
        transaction_count: 1,
        is_recurring: false,
        trend: 'new',
        trend_percentage: null,
      },
    ],
  }),
}));
jest.mock('@/lib/hooks/useSeasonalAwareness', () => ({
  useSeasonalAwareness: () => ({
    ...mockShared,
    monthsAnalyzed: 7,
    timeline: [
      {
        month: '2027-01',
        month_label: '2027-01',
        month_index: 1,
        predicted_amount: 127,
        is_seasonal_high: false,
        historical_basis: '2026-01',
      },
    ],
  }),
}));
jest.mock('@/lib/hooks/useValuesSpending', () => ({
  useValuesSpending: () => ({
    ...mockShared,
    view: {
      hasPlan: true,
      totalSpend: 127,
      values: [
        {
          id: 'v',
          name: 'Home',
          rank: 1,
          amount: 127,
          percentage: 100,
          misaligned: false,
          trendDirection: 'flat',
          trendPct: 0,
        },
      ],
      unassigned: { amount: 0, percentage: 0 },
    },
  }),
}));
jest.mock('@/lib/hooks/useFeatureDisclosure', () => ({
  useFeatureDisclosure: () => ({ isUnlocked: () => true }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations:
    (namespace: string) =>
    (key: string, values: Record<string, unknown> = {}) =>
      `${namespace}.${key}:${JSON.stringify(values)}`,
}));

const AREAS: Array<[string, React.ComponentType]> = [
  ['heatmap', SpendingHeatmap],
  ['projections', AnnualizedProjections],
  ['seasonal', SeasonalAwareness],
  ['values', ValuesSpendingCard],
];

test.each(AREAS)('%s: the amount carries the currency the server named', (_name, Area) => {
  mockShared.pendingCount = 0;
  const { container } = render(<Area />, { wrapper: ChakraProvider });
  expect(container.innerHTML).toMatch(/\$127/);
  expect(container.innerHTML).not.toContain('€');
  expect(screen.queryByTestId('not-yet-converted')).not.toBeInTheDocument();
});

test.each(AREAS)('MUST-FIND: %s says how many amounts are waiting (T10)', (_name, Area) => {
  mockShared.pendingCount = 2;
  render(<Area />, { wrapper: ChakraProvider });
  expect(screen.getByTestId('not-yet-converted')).toHaveTextContent(
    'common.notYetConverted:{"count":2}'
  );
});
