/**
 * A read that failed is said, never "nothing yet" (Niki, 2027-01-01): the household's spending and
 * insights. A failed refresh keeps what is shown; the allowance of a former household is not shown.
 */
import { screen } from '@testing-library/react';
import { render } from '@/lib/test-utils';
import { asStoredName } from '@/lib/categories/categoryName';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { useHouseholdInsights } from '@/lib/hooks/useHouseholdInsights';
import { AllowanceCard } from '../AllowanceCard';
import { CombinedSpendingCard } from '../CombinedSpendingCard';
import { HouseholdInsightsCard } from '../HouseholdInsightsCard';

jest.mock('@/lib/hooks/useAllowance');
jest.mock('@/lib/hooks/useHousehold');
jest.mock('@/lib/hooks/useHouseholdCategoryTotals');
jest.mock('@/lib/hooks/useHouseholdInsights');

const EMPTY = /No shared categories yet|No household insights yet/;
const error = new Error('500');
const spending = (value: object) =>
  jest
    .mocked(useHouseholdCategoryTotals)
    .mockReturnValue({ totals: [], baseCurrency: '', pendingCount: 0, ...value } as never);
const insights = (value: object) =>
  jest.mocked(useHouseholdInsights).mockReturnValue({ insights: [], ...value } as never);

describe.each([
  ['the spending', CombinedSpendingCard, 'Unable to fetch financial data.'],
  ['the insights', HouseholdInsightsCard, 'Failed to load insights.'],
])('%s', (_, TheCard, text) => {
  // SWR says "loading" again on every retry, and keeps the error.
  it.each([false, true])('could not be read (being tried again: %s): says so', (isLoading) => {
    spending({ error, isLoading });
    insights({ error, isLoading });
    const { container } = render(<TheCard />);
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(container.querySelector('.chakra-skeleton')).toBeNull();
  });

  it('read, and empty: "nothing yet", no alert', () => {
    spending({ isLoading: false });
    insights({ isLoading: false });
    render(<TheCard />);
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('a failed refresh keeps the spending already shown', () => {
  spending({
    error,
    isLoading: false,
    baseCurrency: 'EUR',
    totals: [
      {
        category_id: 'c1',
        category_name: asStoredName('Groceries'),
        visibility_level: 'shared',
        total: 100,
        currency: 'EUR',
        pending_count: 0,
      },
    ],
  });
  render(<CombinedSpendingCard />);
  expect(screen.getByText('Groceries')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  ['h', true],
  ['old', false],
])('an allowance saved for household %s, read in household h: shown %s', (household_id, shown) => {
  jest.mocked(useHousehold).mockReturnValue({ household: { id: 'h' } } as never);
  jest.mocked(useAllowance).mockReturnValue({
    isLoading: false,
    mutate: jest.fn(),
    status: {
      allowance: { household_id, monthly_amount: 90, currency: 'EUR' },
      spent: 10,
      remaining: 80,
      pendingCount: 0,
    },
  } as never);
  const { container } = render(<AllowanceCard />);
  expect(/90/.test(container.textContent!)).toBe(shown);
});
