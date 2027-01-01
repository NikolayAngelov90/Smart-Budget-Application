/**
 * Домакинство, the hub (17-7): the summary, five rows with live values, and the three other
 * states (loading, could not be read, in no household). What the two cards that moved show is
 * tested on their page (spending.test.tsx); realtime in HouseholdRealtimeProvider.test.tsx.
 */

import { render } from '@/lib/test-utils';
import { screen, within } from '@testing-library/react';
import { ChartIcon } from '@/components/icons/ChartIcon';
import { HouseholdIcon } from '@/components/icons/HouseholdIcon';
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
  isKnown: true,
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
  given.allowance({
    ...idle,
    status: { allowance: { household_id: 'h', monthly_amount: 150, currency: 'EUR' } },
  });
});

const row = (href: string) => document.querySelector<HTMLElement>(`[data-hub-row="${href}"]`)!;
const HREFS = ['spending', 'members', 'sharing', 'money', 'goals'].map((p) => `/household/${p}`);
const SUBTITLE = 'Shared spending, contributions, and goals for your household.';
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
      'Spending and insightsShared spending by category and insights for the household'
    );
  });

  it('no description on a phone, in any row (Niki, 2026-12-23): jsdom shows the phone value', () => {
    render(<HouseholdPage />);
    for (const href of HREFS) {
      const [title, description] = row(href).querySelectorAll('p');
      expect(title).not.toHaveStyle({ display: 'none' });
      expect(description).toHaveStyle({ display: 'none' });
    }
  });

  it('every row may take two lines on a phone, so nothing is cut off at 360 px', () => {
    render(<HouseholdPage />);
    for (const href of HREFS) {
      const title = row(href).querySelector('p')!;
      expect(title).toHaveStyle({ '--chakra-line-clamp': '2' });
      expect(title.parentElement!.parentElement).toHaveStyle({ 'flex-wrap': 'wrap' });
    }
  });

  it('the page title, then the summary, then the rows; no subtitle', () => {
    render(<HouseholdPage />);
    const inOrder = [
      screen.getByRole('heading', { level: 1, name: 'Household' }),
      screen.getByText('Our home'),
      row('/household/spending'),
    ];
    for (const [i, el] of inOrder.slice(1).entries()) {
      expect(inOrder[i]!.compareDocumentPosition(el)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    expect(screen.queryByText(SUBTITLE)).not.toBeInTheDocument();
  });

  it.each([
    ['newlyweds', 'Newlyweds'],
    ['roommates', 'Roommates'],
    ['partners', 'Partners'],
    ['custom', 'Custom'],
  ])('the sharing row says the preset you chose: %s', (preset, name) => {
    given.household(home({ preset }));
    render(<HouseholdPage />);
    expect(row('/household/sharing').lastElementChild!.previousElementSibling).toHaveTextContent(
      new RegExp(`${name}$`)
    );
  });

  it('while the values load: a skeleton in their rows, and none where no read is made', () => {
    given.members({ ...busy, members: [] });
    given.goals({ ...busy, goals: [] });
    given.allowance({ ...busy, status: null });
    render(<HouseholdPage />);
    expect(HREFS.map((href) => !!row(href).querySelector('.chakra-skeleton'))).toEqual([
      false,
      true,
      false,
      true,
      true,
    ]);
  });

  it('an allowance with cents keeps them, in its own currency', () => {
    given.allowance({
      ...idle,
      status: { allowance: { household_id: 'h', monthly_amount: 80.5, currency: 'USD' } },
    });
    render(<HouseholdPage />);
    expect(within(row('/household/money')).getByText('Allowance: $80.50')).toBeInTheDocument();
  });

  it('the saved copy of a former household’s allowance is not shown (2027-01-01)', () => {
    given.allowance({
      ...idle,
      status: { allowance: { household_id: 'old', monthly_amount: 90, currency: 'EUR' } },
    });
    render(<HouseholdPage />);
    expect(row('/household/money').textContent).not.toMatch(/90|Allowance:/);
  });

  it('a chart for the spending and people for the members (2027-01-01)', () => {
    render(<HouseholdPage />);
    const drawn = (root: Element) => root.querySelector('path')!.getAttribute('d');
    const { container: chart } = render(<ChartIcon />);
    const { container: people } = render(<HouseholdIcon />);
    expect(drawn(row('/household/spending'))).toBe(drawn(chart));
    expect(drawn(row('/household/members'))).toBe(drawn(people));
  });

  it('nothing to say, nothing said: no preset, no allowance, no goal', () => {
    given.household(home({ preset: null }));
    given.allowance({ ...idle, status: { allowance: null } });
    given.goals({ ...idle, goals: [] });
    render(<HouseholdPage />);
    for (const [href, text] of [
      ['/household/sharing', /^Sharing & transparencyWhat other members/],
      ['/household/money', /^Allowance & contributionsYour private allowance.*split$/],
      ['/household/goals', /^Shared goalsGoals you save toward together$/],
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
    for (const href of HREFS) expect(row(href).textContent).not.toMatch(/\d/);
    expect(document.querySelector('dl')).toBeNull(); // no empty list with its margin
  });

  // SWR keeps the error and says "loading" again on every retry.
  it('a failed read being retried: still left out, no blinking skeleton', () => {
    const retrying = { ...failed, isLoading: true };
    given.members({ ...retrying, members: [] });
    given.totals({ ...retrying, totals: [], baseCurrency: '', pendingCount: 0 });
    given.goals({ ...retrying, goals: [] });
    given.allowance({ ...retrying, status: null });
    render(<HouseholdPage />);
    expect(document.querySelector('.chakra-skeleton')).toBeNull();
    expect(fact('Members')).toBeNull();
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
    given.household({ ...idle, isKnown: true, household: null });
    render(<HouseholdPage />);
    expect(screen.getByTestId('create-card')).toBeInTheDocument();
    expect(screen.getByText(SUBTITLE)).toBeInTheDocument();
    nothingAsked();
  });

  it('known to be in no household, and a refresh fails: the form stays, with what was typed', () => {
    given.household({ ...failed, isKnown: true, household: null });
    render(<HouseholdPage />);
    expect(screen.getByTestId('create-card')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('still loading: a skeleton, NOT the create card', () => {
    given.household({ ...busy, isKnown: false, household: null });
    render(<HouseholdPage />);
    expect(screen.queryByTestId('create-card')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.chakra-skeleton').length).toBeGreaterThan(0);
    nothingAsked();
  });

  it.each([
    ['could not be read', false],
    ['could not be read, and is being tried again', true],
  ])('%s: says so, and does not offer a member to create a household', (_, isLoading) => {
    given.household({ ...failed, isLoading, isKnown: false, household: null });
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
