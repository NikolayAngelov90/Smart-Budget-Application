/**
 * Домакинство, the hub (17-7): the summary, five rows with live values, and the three other
 * states (loading, could not be read, in no household). What the two cards that moved show is
 * tested on their page (spending.test.tsx); realtime in HouseholdRealtimeProvider.test.tsx.
 */

import { render } from '@/lib/test-utils';
import { screen, within } from '@testing-library/react';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { useHouseholdGoals } from '@/lib/hooks/useHouseholdGoals';
import { useHouseholdInsights } from '@/lib/hooks/useHouseholdInsights';
import { useHouseholdMembers } from '@/lib/hooks/useHouseholdMembers';
import HouseholdPage from '../page';

jest.mock('@/lib/hooks/useHousehold');
jest.mock('@/lib/hooks/useHouseholdCategoryTotals');
jest.mock('@/lib/hooks/useHouseholdMembers');
jest.mock('@/lib/hooks/useHouseholdGoals');
jest.mock('@/lib/hooks/useHouseholdInsights');
jest.mock('@/lib/hooks/useAllowance');
jest.mock('@/components/household/HouseholdCreateCard', () => ({
  HouseholdCreateCard: () => <div data-testid="create-card" />,
}));

const idle = { isLoading: false, error: undefined, mutate: jest.fn() };
const busy = { ...idle, isLoading: true };
const failed = { ...idle, error: new Error('500') };
const total = (amount: number) => ({ category_id: `c${amount}`, total: amount }) as never;

const given = {
  household: (value: object) => jest.mocked(useHousehold).mockReturnValue(value as never),
  members: (value: object) => jest.mocked(useHouseholdMembers).mockReturnValue(value as never),
  totals: (value: object) =>
    jest.mocked(useHouseholdCategoryTotals).mockReturnValue(value as never),
  goals: (value: object) => jest.mocked(useHouseholdGoals).mockReturnValue(value as never),
  allowance: (value: object) => jest.mocked(useAllowance).mockReturnValue(value as never),
};
const home = (extra: object = {}) => ({
  ...idle,
  household: { id: 'h', name: 'Our home', role: 'admin', preset: 'roommates', ...extra },
});

beforeEach(() => {
  jest.clearAllMocks();
  given.household(home());
  given.members({ ...idle, members: [{}, {}] });
  // 140.10 + 109.90 in the household's currency.
  given.totals({
    ...idle,
    totals: [total(140.1), total(109.9)],
    baseCurrency: 'CHF',
    pendingCount: 0,
  });
  given.goals({ ...idle, goals: [{}] });
  given.allowance({ ...idle, status: { allowance: { monthly_amount: 150, currency: 'EUR' } } });
});

const row = (href: string) => document.querySelector<HTMLElement>(`[data-hub-row="${href}"]`)!;
const fact = (label: string) => screen.queryByText(label)?.parentElement ?? null;

describe('the hub for a member', () => {
  it('five rows in the agreed order, each to its page', () => {
    render(<HouseholdPage />);
    expect(
      [...document.querySelectorAll('[data-hub-row]')].map((r) => [
        r.getAttribute('href'),
        r.querySelector('p')!.textContent,
      ])
    ).toEqual([
      ['/household/spending', 'Spending and insights'],
      ['/household/members', 'Members & invitations'],
      ['/household/sharing', 'Sharing & transparency'],
      ['/household/money', 'Allowance & contributions'],
      ['/household/goals', 'Shared goals'],
    ]);
  });

  it('live values; none on the spending row (the summary has the total)', () => {
    render(<HouseholdPage />);
    expect(within(row('/household/members')).getByText('2 members')).toBeInTheDocument();
    expect(within(row('/household/sharing')).getByText('Roommates')).toBeInTheDocument();
    expect(within(row('/household/money')).getByText('Allowance: €150')).toBeInTheDocument();
    expect(within(row('/household/goals')).getByText('1 goal')).toBeInTheDocument();
    expect(row('/household/spending').textContent).toBe(
      'Spending and insightsShared spending by category, and the insights'
    );
  });

  it('no description on a phone (Niki, 2026-12-23): jsdom shows the phone value', () => {
    render(<HouseholdPage />);
    for (const text of ['Who is in this household, and who has been invited']) {
      expect(screen.getByText(text)).toHaveStyle({ display: 'none' });
    }
  });

  it('an allowance with cents keeps them', () => {
    given.allowance({ ...idle, status: { allowance: { monthly_amount: 80.5, currency: 'EUR' } } });
    render(<HouseholdPage />);
    expect(within(row('/household/money')).getByText('Allowance: €80.50')).toBeInTheDocument();
  });

  it('nothing to say, nothing said: no preset, no allowance, no goal', () => {
    given.household(home({ preset: null }));
    given.allowance({ ...idle, status: { allowance: null } });
    given.goals({ ...idle, goals: [] });
    render(<HouseholdPage />);
    for (const [href, text] of [
      ['/household/sharing', /^Sharing & transparencyWhat other members/],
      ['/household/money', /^Allowance & contributionsYour private allowance.*split$/],
      ['/household/goals', /^Shared goalsSave toward something together$/],
    ] as const) {
      expect(row(href).textContent).toMatch(text);
      expect(row(href).textContent).not.toMatch(/\d|Roommates|Allowance:/);
    }
  });

  it('the two cards that moved are not here, and their insights are not asked for', () => {
    render(<HouseholdPage />);
    expect(screen.queryByText('Combined spending')).not.toBeInTheDocument();
    expect(useHouseholdInsights).not.toHaveBeenCalled();
  });
});

describe('the summary', () => {
  it('the name, the role in a sentence, the members and the month’s shared total', () => {
    render(<HouseholdPage />);
    expect(screen.getByText('Our home')).toBeInTheDocument();
    expect(screen.getByText('You are the admin of this household')).toBeInTheDocument();
    expect(fact('Members')).toHaveTextContent(/^Members2$/);
    // In the household's currency, not the reader's.
    expect(fact('Shared spending this month')).toHaveTextContent(/CHF.250\.00$/);
  });

  it('an ordinary member is told they are a member, never the admin (audit A8)', () => {
    given.household(home({ role: 'member' }));
    render(<HouseholdPage />);
    expect(screen.getByText('You are a member of this household')).toBeInTheDocument();
    expect(screen.queryByText(/admin/i)).not.toBeInTheDocument();
  });

  it('amounts waiting for conversion: said under the total (T10)', () => {
    given.totals({ ...idle, totals: [total(40)], baseCurrency: 'CHF', pendingCount: 2 });
    render(<HouseholdPage />);
    expect(screen.getByTestId('not-yet-converted')).toHaveTextContent(/^2 /);
  });

  it('while the figures load: skeletons, never 0', () => {
    given.members({ ...busy, members: [] });
    given.totals({ ...busy, totals: [], baseCurrency: '', pendingCount: 0 });
    render(<HouseholdPage />);
    for (const label of ['Members', 'Shared spending this month']) {
      expect(fact(label)!.querySelector('.chakra-skeleton')).not.toBeNull();
      expect(fact(label)!.textContent).toBe(label);
    }
  });

  it('a figure that could not be read is left out, and the row still opens its page', () => {
    given.members({ ...failed, members: [] });
    given.totals({ ...failed, totals: [], baseCurrency: '', pendingCount: 0 });
    given.goals({ ...failed, goals: [] });
    given.allowance({ ...failed, status: null });
    render(<HouseholdPage />);
    expect(fact('Members')).toBeNull();
    expect(fact('Shared spending this month')).toBeNull();
    expect(screen.getByText('Our home')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-hub-row]')).toHaveLength(5);
    expect(document.body.textContent).not.toMatch(/\b0\b/);
  });

  it('no shared category: no total (there is nothing to add up), not 0', () => {
    given.totals({ ...idle, totals: [], baseCurrency: '', pendingCount: 0 });
    render(<HouseholdPage />);
    expect(fact('Shared spending this month')).toBeNull();
  });

  it('shared categories with nothing spent yet: 0 is true, and shown', () => {
    given.totals({ ...idle, totals: [total(0)], baseCurrency: 'EUR', pendingCount: 0 });
    render(<HouseholdPage />);
    expect(fact('Shared spending this month')).toHaveTextContent('€0.00');
  });
});

describe('everyone else', () => {
  const nothingAsked = () => {
    expect(useHouseholdMembers).not.toHaveBeenCalled();
    expect(useHouseholdCategoryTotals).not.toHaveBeenCalled();
    expect(useHouseholdGoals).not.toHaveBeenCalled();
    expect(useAllowance).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-hub-row]')).toHaveLength(0);
  };

  it('in no household: the create card as before, no rows, and no household figure asked for', () => {
    given.household({ ...idle, household: null });
    render(<HouseholdPage />);
    expect(screen.getByTestId('create-card')).toBeInTheDocument();
    expect(
      screen.getByText('Shared spending, contributions, and goals for your household.')
    ).toBeInTheDocument();
    nothingAsked();
  });

  it('still loading: a skeleton, NOT the create card', () => {
    given.household({ ...busy, household: null });
    render(<HouseholdPage />);
    expect(screen.queryByTestId('create-card')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
    nothingAsked();
  });

  it('could not be read: says so, and does not offer a member to create a household', () => {
    given.household({ ...failed, household: null });
    render(<HouseholdPage />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your household.");
    expect(screen.queryByTestId('create-card')).not.toBeInTheDocument();
    nothingAsked();
  });

  it('a failed refresh keeps the household already shown', () => {
    given.household({ ...home(), error: new Error('500') });
    render(<HouseholdPage />);
    expect(document.querySelectorAll('[data-hub-row]')).toHaveLength(5);
  });
});
