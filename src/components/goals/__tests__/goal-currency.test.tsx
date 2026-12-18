/**
 * Goals in their own currency (currencies step 3; Niki 2026-12-17), through the
 * real components and the real English messages (the global next-intl mock).
 *   - the goal form shows the goal's currency, fixed (T8, T9);
 *   - a goal is shown in ITS currency, not the viewer's;
 *   - a contribution refused for want of a rate says so, with both currencies (T6),
 *     in the personal form and on the shared-goals card.
 * Only useToast is replaced, by a recorder (toasts do not render under jsdom).
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { GoalForm } from '@/components/goals/GoalForm';
import { GoalCard } from '@/components/goals/GoalCard';
import { ContributionModal } from '@/components/goals/ContributionModal';
import { SharedGoalsCard } from '@/components/household/SharedGoalsCard';
import type { Goal } from '@/types/database.types';

const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));
const mockGoals = jest.fn();
jest.mock('@/lib/hooks/useHouseholdGoals', () => ({ useHouseholdGoals: () => mockGoals() }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'USD' } }),
}));
jest.mock('@/components/goals/MilestoneOverlay', () => ({ MilestoneOverlay: () => null }));

const T6 =
  "Today's exchange rate from USD to EUR is not available, so the contribution was not saved. Please try again later.";

const GOAL: Goal = {
  id: 'g-1',
  user_id: 'u-1',
  name: 'Trip',
  target_amount: 1000,
  current_amount: 250,
  deadline: null,
  milestones_celebrated: [],
  household_id: null,
  currency: 'EUR',
  created_at: '2026-12-17T10:00:00Z',
  updated_at: '2026-12-17T10:00:00Z',
} as Goal;

const wrap = (ui: React.ReactElement) => render(<ChakraProvider>{ui}</ChakraProvider>);

/** The contribute endpoint refuses: no ECB rate today. */
const refuse = () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 503,
    headers: { get: () => 'application/json' },
    json: async () => ({ error: { message: 'no rate', code: 'CONTRIBUTION_RATE_UNAVAILABLE' } }),
  }) as unknown as typeof fetch;
};

beforeEach(() => jest.clearAllMocks());

describe('the goal form shows the goal’s fixed currency (T8, T9)', () => {
  it('a new goal: the person’s base currency', () => {
    wrap(<GoalForm isOpen onClose={jest.fn()} onSuccess={jest.fn()} currency="USD" />);
    expect(screen.getByText('Goal currency')).toBeInTheDocument();
    expect(screen.getByTestId('goal-currency')).toHaveTextContent('USD');
    expect(
      screen.getByText('Set when the goal is created and does not change.')
    ).toBeInTheDocument();
  });

  it('editing: the goal’s own currency, whatever the person’s is now', () => {
    wrap(
      <GoalForm
        isOpen
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        existingGoal={GOAL}
        currency="USD"
      />
    );
    expect(screen.getByTestId('goal-currency')).toHaveTextContent('EUR');
  });
});

describe('a goal is shown in its own currency', () => {
  it('a EUR goal viewed by a USD person shows euros', () => {
    wrap(<GoalCard goal={GOAL} currency="USD" onMutate={jest.fn()} />);
    expect(document.body.textContent).toContain('€');
    expect(document.body.textContent).not.toContain('$');
  });
});

describe('the shared-goals card shows the goal’s currency', () => {
  it('total and each member’s part are in the goal’s EUR for a USD viewer', () => {
    mockGoals.mockReturnValue({
      goals: [
        {
          goal: { ...GOAL, household_id: 'h-1', current_amount: 146.21 },
          breakdown: [{ user_id: 'u-2', email: 'member@example.test', contributed: 46.21 }],
        },
      ],
      isLoading: false,
      error: undefined,
      mutate: jest.fn(),
    });
    wrap(<SharedGoalsCard />);
    expect(document.body.textContent).toContain('€146.21');
    expect(document.body.textContent).toContain('€46.21');
    expect(document.body.textContent).not.toContain('$');
  });
});

describe('a contribution refused for want of a rate (T6)', () => {
  it('the personal contribution form names both currencies', async () => {
    refuse();
    wrap(
      <ContributionModal
        isOpen
        onClose={jest.fn()}
        goalId="g-1"
        goalName="Trip"
        goalCurrency="EUR"
        contributorCurrency="USD"
        onSuccess={jest.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: T6, status: 'error' })
      )
    );
  });

  it('the shared-goals card names both currencies', async () => {
    refuse();
    mockGoals.mockReturnValue({
      goals: [{ goal: { ...GOAL, household_id: 'h-1' }, breakdown: [] }],
      isLoading: false,
      error: undefined,
      mutate: jest.fn(),
    });
    wrap(<SharedGoalsCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Contribute' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: T6, status: 'error' })
      )
    );
  });

  it('CONTROL: on the shared card, any other failure keeps its usual message', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: { get: () => 'application/json' },
      json: async () => ({ error: { message: 'x', code: 'INTERNAL_ERROR' } }),
    }) as unknown as typeof fetch;
    mockGoals.mockReturnValue({
      goals: [{ goal: { ...GOAL, household_id: 'h-1' }, breakdown: [] }],
      isLoading: false,
      error: undefined,
      mutate: jest.fn(),
    });
    wrap(<SharedGoalsCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Contribute' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Couldn't add your contribution. Please try again.",
          status: 'error',
        })
      )
    );
  });

  it('CONTROL: any other failure keeps the usual message', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: { get: () => 'application/json' },
      json: async () => ({ error: { message: 'x', code: 'INTERNAL_ERROR' } }),
    }) as unknown as typeof fetch;
    wrap(
      <ContributionModal
        isOpen
        onClose={jest.fn()}
        goalId="g-1"
        goalName="Trip"
        goalCurrency="EUR"
        contributorCurrency="USD"
        onSuccess={jest.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(mockToast).toHaveBeenCalled());
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: T6 }));
  });
});
