/** The household's insights show the household's currency, which the server names. */
import { screen } from '@testing-library/react';
import { render } from '@/lib/test-utils';
import { asStoredName } from '@/lib/categories/categoryName';
import { HouseholdInsightsCard } from '../HouseholdInsightsCard';

jest.mock('@/lib/hooks/useHouseholdInsights', () => ({
  useHouseholdInsights: () => ({
    insights: [
      {
        type: 'household_category_change',
        metadata: {
          category_id: 'c1',
          category_name: asStoredName('Food'),
          current_amount: 118,
          previous_amount: 50,
          currency: 'CHF',
          percent_change: 136,
        },
      },
    ],
    isLoading: false,
  }),
}));

it('writes both amounts in the currency of the insight', () => {
  render(<HouseholdInsightsCard />);
  expect(screen.getByText(/CHF.118\.00 so far .* CHF.50\.00/)).toBeInTheDocument();
});
