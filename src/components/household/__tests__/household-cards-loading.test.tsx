/**
 * 17-3: while their data loads, the household hub's two cards show skeleton lines, never an
 * empty body (which read as "no data" for a moment, and which the accessibility gate, waiting
 * for skeletons, measured as loaded).
 */
import { screen } from '@testing-library/react';
import { render } from '@/lib/test-utils';
import { CombinedSpendingCard } from '../CombinedSpendingCard';
import { HouseholdInsightsCard } from '../HouseholdInsightsCard';

jest.mock('@/lib/hooks/useHouseholdInsights', () => ({
  useHouseholdInsights: () => ({ insights: [], isLoading: true }),
}));
jest.mock('@/lib/hooks/useHouseholdCategoryTotals', () => ({
  useHouseholdCategoryTotals: () => ({
    totals: [],
    baseCurrency: 'EUR',
    pendingCount: 0,
    isLoading: true,
  }),
}));

it('HouseholdInsightsCard: skeleton lines while loading, not the empty state', () => {
  const { container } = render(<HouseholdInsightsCard />);
  expect(screen.getByTestId('household-card-loading')).toBeInTheDocument();
  expect(container.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
});

it('CombinedSpendingCard: skeleton lines while loading, not the empty state', () => {
  const { container } = render(<CombinedSpendingCard />);
  expect(screen.getByTestId('household-card-loading')).toBeInTheDocument();
  expect(container.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
});
