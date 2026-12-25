/**
 * BudgetForecast Component Tests
 * Story 12.2: End-of-Month Budget Projections
 *
 * Tests: progressive disclosure, loading skeleton, at-risk/on-track badges,
 * new-category (no historical baseline), ARIA labels on projected amounts; and the
 * forecast C2 states (Niki 2026-12-24): an explicit budget already exceeded (F1, F2), a row
 * with nothing spent yet (F5), no forecast before the 5th (F3), whole units with "~" (Q1).
 */

import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { BudgetForecast } from '@/components/ai/BudgetForecast';
import theme from '@/theme';
import type { CategoryForecast } from '@/types/database.types';

// ============================================================================
// MOCKS
// ============================================================================

jest.mock('@/lib/hooks/useBudgetForecast', () => ({
  useBudgetForecast: jest.fn(),
}));

jest.mock('next-intl', () => ({
  // The app language, as the formatters require it (Phase B).
  useLocale: () => 'en',
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    const map: Record<string, string> = {
      title: 'End-of-Month Forecast',
      subtitle: `Day ${params?.day ?? 0} of ${params?.daysInMonth ?? 0} — ${params?.daysRemaining ?? 0} days remaining`,
      spentSoFar: 'Spent so far',
      projectedEOM: 'Projected EOM',
      atRisk: 'At risk',
      onTrack: 'On track',
      noData: 'No spending data for this month yet',
    };
    if (key === 'vsYourBudget') return `vs your budget of ${params?.amount ?? ''}`;
    if (key === 'estimate') return `~${params?.amount ?? ''}`;
    if (key === 'overBy') return `Over budget by ${params?.amount ?? ''}`;
    return map[key] ?? key;
  },
}));

import { useBudgetForecast } from '@/lib/hooks/useBudgetForecast';
import { asStoredName } from '@/lib/categories/categoryName';

const mockUseBudgetForecast = useBudgetForecast as jest.MockedFunction<typeof useBudgetForecast>;

// ============================================================================
// HELPERS
// ============================================================================

// The app's theme: its semantic colours (danger.fg, accent) are what the card is checked against.
const renderWithChakra = (ui: React.ReactElement) =>
  render(<ChakraProvider theme={theme}>{ui}</ChakraProvider>);

function makeForecast(overrides: Partial<CategoryForecast> = {}): CategoryForecast {
  return {
    category_id: 'cat-1',
    category_name: asStoredName('Dining'),
    category_color: '#aabbcc',
    spent_so_far: 100,
    projected_eom: 300,
    historical_avg: 200,
    is_at_risk: true,
    days_elapsed: 10,
    days_in_month: 30,
    budget_amount: 200,
    budget_source: 'historical_average',
    ...overrides,
  };
}

function hookResult(overrides: Partial<ReturnType<typeof useBudgetForecast>>) {
  return {
    forecasts: [],
    hasCurrentMonthData: false,
    baseCurrency: 'CHF',
    pendingCount: 0,
    generated_at: null,
    isLoading: false,
    error: undefined,
    mutate: jest.fn() as unknown as ReturnType<typeof useBudgetForecast>['mutate'],
    ...overrides,
  };
}

// ============================================================================
// TESTS
// ============================================================================

describe('BudgetForecast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('progressive disclosure (AC #4)', () => {
    it('renders nothing when no current-month data and not loading', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({ hasCurrentMonthData: false, isLoading: false })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.queryByRole('heading', { name: /forecast/i })).not.toBeInTheDocument();
      expect(screen.queryByTestId('budget-forecast-skeleton')).not.toBeInTheDocument();
    });

    it('renders skeleton while loading', () => {
      mockUseBudgetForecast.mockReturnValue(hookResult({ isLoading: true }));
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByTestId('budget-forecast-skeleton')).toBeInTheDocument();
    });

    it('renders content when hasCurrentMonthData is true', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast()],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByText('End-of-Month Forecast')).toBeInTheDocument();
    });
  });

  describe('at-risk badge (AC #2)', () => {
    it('shows "At risk" badge for at-risk categories', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast({ is_at_risk: true, historical_avg: 200 })],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByText('At risk')).toBeInTheDocument();
    });

    it('shows "On track" badge when projected ≤ historical avg and history exists', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast({ is_at_risk: false, historical_avg: 400, projected_eom: 300 })],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByText('On track')).toBeInTheDocument();
    });

    // ADR-025: the "vs your budget" sub-line renders ONLY for explicit budgets so
    // zero-config rows keep today's exact copy (frozen AC1).
    it('shows the budget sub-line for explicit budgets only', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [
            makeForecast({ budget_source: 'explicit', budget_amount: 250 }),
            makeForecast({
              category_id: 'cat-2',
              category_name: asStoredName('Transport'),
              budget_source: 'historical_average',
              budget_amount: 200,
            }),
          ],
        })
      );
      renderWithChakra(<BudgetForecast />);
      // Exactly one sub-line: the explicit row; the average row keeps legacy copy
      expect(screen.getAllByText(/vs your budget of/)).toHaveLength(1);
    });

    it('shows NO badge for new categories with zero historical average (M2 fix)', () => {
      // No history + no explicit budget → resolver yields budget_amount 0 (no baseline)
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast({ is_at_risk: false, historical_avg: 0, budget_amount: 0 })],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.queryByText('At risk')).not.toBeInTheDocument();
      expect(screen.queryByText('On track')).not.toBeInTheDocument();
    });
  });

  describe('stored amounts', () => {
    it.each([0, 2])('in the currency the server names; %i waiting (T10)', (pendingCount) => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({ hasCurrentMonthData: true, forecasts: [makeForecast()], pendingCount })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByText(/^CHF.100\.00$/)).toBeInTheDocument();
      expect(screen.queryAllByTestId('not-yet-converted')).toHaveLength(pendingCount ? 1 : 0);
    });
  });

  describe('ARIA labels (AC #5)', () => {
    it('projected EOM amount has an aria-label', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast({ projected_eom: 300 })],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByLabelText(/Projected EOM/i)).toBeInTheDocument();
    });
  });

  describe('subtitle day info', () => {
    it('shows correct day/remaining from forecast data', () => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({
          hasCurrentMonthData: true,
          forecasts: [makeForecast({ days_elapsed: 10, days_in_month: 30 })],
        })
      );
      renderWithChakra(<BudgetForecast />);
      expect(screen.getByText(/Day 10 of 30/i)).toBeInTheDocument();
    });
  });

  describe('forecast C2 states', () => {
    const show = (forecasts: CategoryForecast[], pendingCount = 0) => {
      mockUseBudgetForecast.mockReturnValue(
        hookResult({ hasCurrentMonthData: true, forecasts, pendingCount })
      );
      renderWithChakra(<BudgetForecast />);
    };

    it('the forecast in whole units with "~" (Q1), the amount spent in cents', () => {
      show([makeForecast({ spent_so_far: 100.4, projected_eom: 876.09 })]);
      expect(screen.getByText(/^~CHF.876$/)).toBeInTheDocument();
      expect(screen.getByText(/^CHF.100\.40$/)).toBeInTheDocument();
    });

    it('an explicit budget already exceeded: „Над бюджета“ and by how much, not the green line', () => {
      show([
        makeForecast({
          spent_so_far: 700,
          projected_eom: 700,
          is_exceeded: true,
          is_at_risk: false,
          budget_amount: 650,
          budget_source: 'explicit',
        }),
      ]);
      expect(screen.getByText('overBudget')).toBeInTheDocument();
      expect(screen.queryByText('At risk')).toBeNull();
      expect(screen.queryByText('On track')).toBeNull();
      expect(screen.getByTestId('forecast-over-by')).toHaveTextContent(
        /^Over budget by CHF.50\.00$/
      );
      // in the badge's red, not the green accent of the budget line
      expect(screen.getByTestId('forecast-over-by')).toHaveStyle({
        color: 'var(--chakra-colors-danger-fg)',
      });
      expect(screen.queryByText(/vs your budget/)).toBeNull();
    });

    it('control: an explicit budget not exceeded keeps its budget line', () => {
      show([makeForecast({ is_at_risk: false, budget_amount: 650, budget_source: 'explicit' })]);
      expect(screen.getByText(/vs your budget of CHF.650\.00/)).toBeInTheDocument();
      expect(screen.queryByTestId('forecast-over-by')).toBeNull();
    });

    it('nothing spent yet and a forecast: the row says it is usually spent later (F5)', () => {
      show([
        makeForecast({
          spent_so_far: 0,
          projected_eom: 650,
          is_at_risk: false,
          usually_later: true,
        }),
      ]);
      expect(screen.getByTestId('forecast-usually-later')).toHaveTextContent('usuallyLater');
    });

    it('a late bill (nothing spent, a forecast, not usually later): no F5 line, which would be false', () => {
      show([
        makeForecast({
          spent_so_far: 0,
          projected_eom: 650,
          is_at_risk: false,
          usually_later: false,
        }),
      ]);
      expect(screen.queryByTestId('forecast-usually-later')).toBeNull();
    });

    it('a late bill within its week of grace shows the usuallyPaidByNow line, and only that one (Niki, 2026-12-25)', () => {
      show([
        makeForecast({
          spent_so_far: 0,
          projected_eom: 650,
          is_at_risk: false,
          // Both set (a malformed payload): "paid by now" wins, the two never show together.
          usually_later: true,
          usually_paid_by_now: true,
        }),
      ]);
      expect(screen.getByTestId('forecast-usually-paid-by-now')).toHaveTextContent(
        'usuallyPaidByNow'
      );
      expect(screen.queryByTestId('forecast-usually-later')).toBeNull();
    });

    it.each([
      ['something is spent', { spent_so_far: 100, projected_eom: 650 }],
      ['there is no forecast', { spent_so_far: 0, projected_eom: null }],
      [
        'a response cached by an older build (no field)',
        { spent_so_far: 0, projected_eom: 650, usually_paid_by_now: undefined },
      ],
    ])('no "usually paid by now" line when %s', (_what, fields) => {
      show([makeForecast({ is_at_risk: false, usually_paid_by_now: true, ...fields })]);
      expect(screen.queryByTestId('forecast-usually-paid-by-now')).toBeNull();
    });

    it('no forecast and a budget: no „В рамките“ and no budget line (nothing is known to be on track)', () => {
      show([
        makeForecast({
          projected_eom: null,
          no_forecast_reason: 'too_early',
          is_at_risk: false,
          budget_amount: 650,
          budget_source: 'explicit',
        }),
      ]);
      expect(screen.queryByText('On track')).toBeNull();
      expect(screen.queryByText(/vs your budget/)).toBeNull();
    });

    it('waiting this month: no spent figure, no over-by amount; „Над бюджета“ stays when already past it', () => {
      show(
        [
          makeForecast({
            spent_so_far: 700,
            projected_eom: null,
            no_forecast_reason: 'pending_conversion',
            spent_waiting: true,
            is_exceeded: true,
            is_at_risk: false,
            budget_amount: 650,
            budget_source: 'explicit',
          }),
        ],
        1
      );
      expect(screen.queryByText('Spent so far')).toBeNull();
      expect(screen.queryByTestId('forecast-over-by')).toBeNull();
      expect(screen.getByText('overBudget')).toBeInTheDocument();
      expect(screen.queryByText('On track')).toBeNull();
    });

    it('the spoken forecast has no „~“', () => {
      show([makeForecast({ projected_eom: 876.09 })]);
      expect(screen.getByLabelText(/^Projected EOM: CHF.876$/)).toBeInTheDocument();
    });

    it('control: a row with spending has no such line', () => {
      show([makeForecast()]);
      expect(screen.queryByTestId('forecast-usually-later')).toBeNull();
    });

    it('no forecast before the 5th: the amount spent, no forecast, and from when (F3)', () => {
      show([
        makeForecast({
          projected_eom: null,
          no_forecast_reason: 'too_early',
          is_at_risk: false,
          budget_amount: 0,
        }),
      ]);
      expect(screen.queryByText('Projected EOM')).toBeNull();
      expect(screen.getByTestId('forecast-from-fifth')).toHaveTextContent('fromTheFifth');
    });

    it('waiting for conversion: no forecast and no "from the 5th" (the waiting note says why)', () => {
      show([makeForecast({ projected_eom: null, no_forecast_reason: 'pending_conversion' })], 1);
      expect(screen.queryByText('Projected EOM')).toBeNull();
      expect(screen.queryByTestId('forecast-from-fifth')).toBeNull();
      expect(screen.getByTestId('not-yet-converted')).toBeInTheDocument();
    });

    it('a response cached by an older build (no is_exceeded) still renders as before', () => {
      const old = makeForecast();
      delete (old as Partial<CategoryForecast>).is_exceeded;
      show([old]);
      expect(screen.getByText('At risk')).toBeInTheDocument();
    });
  });
});
