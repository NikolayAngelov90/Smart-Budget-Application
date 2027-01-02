/**
 * /household/spending (17-7): the two cards that were on the household page, with what they
 * showed there: every shared category, "total only", the household's currency, the amounts still
 * waiting, and the insights.
 */
import { render } from '@/lib/test-utils';
import { screen } from '@testing-library/react';
import { asStoredName } from '@/lib/categories/categoryName';
import { useHousehold } from '@/lib/hooks/useHousehold';
import SpendingPage from '../spending/page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('@/lib/hooks/useHousehold');
jest.mock('@/lib/hooks/useHouseholdCategoryTotals', () => ({
  useHouseholdCategoryTotals: () => ({
    totals: [
      {
        category_id: 'c1',
        category_name: asStoredName('Groceries'),
        visibility_level: 'shared',
        total: 100,
        currency: 'CHF',
        pending_count: 2,
      },
      {
        category_id: 'c2',
        category_name: asStoredName('Hidden'),
        visibility_level: 'category_only',
        total: 50,
        currency: 'CHF',
        pending_count: 0,
      },
    ],
    baseCurrency: 'CHF',
    pendingCount: 2,
    isLoading: false,
  }),
}));
jest.mock('@/lib/hooks/useHouseholdInsights', () => ({
  useHouseholdInsights: () => ({ insights: [], isLoading: false }),
}));

it.each(['admin', 'member'])('the spending and the insights, for an %s', (role) => {
  jest.mocked(useHousehold).mockReturnValue({
    household: { id: 'h', name: 'Home', role } as never,
    isKnown: true,
    isLoading: false,
    isValidating: false,
    error: undefined,
    mutate: jest.fn(),
  });
  render(<SpendingPage />);

  expect(screen.getByRole('heading', { level: 1, name: 'Spending and insights' })).toBeVisible();
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Combined spending',
    'Household insights',
  ]);
  expect(screen.getByText('Groceries')).toBeInTheDocument();
  expect(screen.getByText('Hidden')).toBeInTheDocument();
  expect(screen.getByText('total only')).toBeInTheDocument();
  // In the household's currency, which the server names. The reader's own is EUR.
  expect(screen.getByText(/^CHF.100\.00$/)).toBeInTheDocument();
  expect(screen.getByTestId('not-yet-converted')).toHaveTextContent(/^2 /);
});
