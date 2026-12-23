/**
 * 17-3: while their data loads, the household hub's two cards show skeleton lines (busy), never
 * the empty state: that read as "no data" for a moment, and the accessibility gate, which waits
 * for skeletons, measured it as loaded.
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

it('HouseholdInsightsCard: busy skeleton lines while loading, not the empty state', () => {
  const { container } = render(<HouseholdInsightsCard />);
  expect(screen.getByTestId('household-insights-loading')).toHaveAttribute('aria-busy', 'true');
  expect(container.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
  expect(screen.queryByText(/No household insights yet|^none$/)).not.toBeInTheDocument();
});

it('CombinedSpendingCard: busy skeleton lines while loading, not the empty state', () => {
  const { container } = render(<CombinedSpendingCard />);
  expect(screen.getByTestId('combined-spending-loading')).toHaveAttribute('aria-busy', 'true');
  expect(container.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
  expect(screen.queryByText(/No shared categories yet|noSharedCategories/)).not.toBeInTheDocument();
});
