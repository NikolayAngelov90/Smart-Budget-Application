/**
 * A read that failed is said, never "nothing yet" (Niki, 2027-01-01): the household's spending and
 * insights, and since the review its goals, members, contributions and the allowance. A failed
 * refresh keeps what is shown; the allowance of a former household is not shown.
 */
import { screen } from '@testing-library/react';
import { render } from '@/lib/test-utils';
import { asStoredName } from '@/lib/categories/categoryName';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { useHouseholdInsights } from '@/lib/hooks/useHouseholdInsights';
import { useContributions } from '@/lib/hooks/useContributions';
import { useHouseholdGoals } from '@/lib/hooks/useHouseholdGoals';
import { useHouseholdMembers } from '@/lib/hooks/useHouseholdMembers';
import { AllowanceCard } from '../AllowanceCard';
import { CombinedSpendingCard } from '../CombinedSpendingCard';
import { ContributionSplitCard } from '../ContributionSplitCard';
import { HouseholdInsightsCard } from '../HouseholdInsightsCard';
import { HouseholdMembers } from '../HouseholdMembers';
import { SharedGoalsCard } from '../SharedGoalsCard';

jest.mock('@/lib/hooks/useAllowance');
jest.mock('@/lib/hooks/useHousehold');
jest.mock('@/lib/hooks/useHouseholdCategoryTotals');
jest.mock('@/lib/hooks/useHouseholdInsights');
jest.mock('@/lib/hooks/useContributions');
jest.mock('@/lib/hooks/useHouseholdGoals');
jest.mock('@/lib/hooks/useHouseholdMembers');
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));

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

it('a failed refresh keeps the insights already shown', () => {
  const metadata = {
    category_id: 'c1',
    category_name: asStoredName('Groceries'),
    current_amount: 118,
    previous_amount: 50,
    currency: 'EUR',
    percent_change: 136,
  };
  insights({
    error,
    isLoading: false,
    insights: [{ type: 'household_category_change', title: 'x', description: 'x', metadata }],
  });
  const { container } = render(<HouseholdInsightsCard />);
  expect(container.textContent).toMatch(/Groceries/);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

describe.each([
  ['the goals', () => <SharedGoalsCard />, 'Unable to fetch financial data.'],
  ['the members', () => <HouseholdMembers isAdmin={false} />, "Couldn't load your household"],
  ['the contributions', () => <ContributionSplitCard />, 'Unable to fetch financial data.'],
])('%s', (_, card, text) => {
  it.each([false, true])('could not be read (being tried again: %s): says so', (isLoading) => {
    const failed = { error, isLoading, mutate: jest.fn() };
    jest.mocked(useHouseholdGoals).mockReturnValue({ ...failed, goals: [] });
    jest.mocked(useHouseholdMembers).mockReturnValue({ ...failed, members: [] });
    jest.mocked(useContributions).mockReturnValue({ ...failed, summary: null });
    render(card());
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText(/No shared goals/)).not.toBeInTheDocument();
  });
});

describe('the allowance, read in household h', () => {
  const card = (allowanceOf: string | null, read: object = {}) => {
    jest.mocked(useHousehold).mockReturnValue({ household: { id: 'h' } } as never);
    jest.mocked(useAllowance).mockReturnValue({
      isLoading: false,
      error: undefined,
      mutate: jest.fn(),
      status: {
        allowance: allowanceOf && {
          household_id: allowanceOf,
          monthly_amount: 90,
          currency: 'EUR',
        },
        spent: 10,
        remaining: 80,
        pendingCount: 0,
      },
      ...read,
    } as never);
    const { container } = render(<AllowanceCard />);
    return {
      amount: /90/.test(container.textContent!),
      none: /No allowance set/.test(container.textContent!),
      couldNot: screen.queryByRole('alert')?.textContent?.startsWith('Unable') ?? false,
      buttons: screen.queryAllByRole('button').map((b) => b.textContent),
    };
  };
  const nothing = { amount: false, none: false, couldNot: false, buttons: [] };

  it('its own amount', () =>
    expect(card('h')).toEqual({ ...nothing, amount: true, buttons: ['Edit'] }));
  it('its own amount, when a refresh fails', () =>
    expect(card('h', { error })).toEqual({ ...nothing, amount: true, buttons: ['Edit'] }));
  it('none set: says so', () =>
    expect(card(null)).toEqual({ ...nothing, none: true, buttons: ['Set up'] }));
  it('a former household’s saved copy: neither its amount nor "none"; waits', () =>
    expect(card('old')).toEqual(nothing));
  it.each([
    ['a former household’s saved copy', 'old', {}],
    ['nothing saved', null, { status: null }],
    ['nothing saved, being tried again', null, { status: null, isLoading: true }],
  ])('%s, and the read fails: says so, and offers no Set up', (_, saved, read) =>
    expect(card(saved, { ...read, error })).toEqual({ ...nothing, couldNot: true })
  );
});
