/**
 * SpendingTrendsChart — window label and states.
 *
 * The component had no render coverage at all, which is how the window label
 * shipped twice with the wrong source: first hardcoded "(Last 6 Months)" over a
 * chart drawing 3 points on mobile, then derived from the REQUEST, so a user
 * with two months of history saw a 2-point line captioned "Last 6 months".
 *
 * Recharts draws inside a ResponsiveContainer that is zero-width in jsdom, so
 * the plotted series is not assertable here. The caption, the empty states and
 * the error state are — and the caption is the thing that kept being wrong.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SpendingTrendsChart } from '../SpendingTrendsChart';

const mockUseTrends = jest.fn();
jest.mock('@/lib/hooks/useTrends', () => ({
  useTrends: (...args: unknown[]) => mockUseTrends(...args),
}));
jest.mock('@/lib/hooks/useRealtimeSubscription', () => ({
  useRealtimeSubscription: jest.fn(),
}));
jest.mock('@/lib/hooks/useChartColors', () => ({
  useChartColors: () => ({
    accent: '#000',
    tick: '#000',
    grid: '#000',
    axis: '#000',
    income: '#0B5E4A',
    expense: '#C4593A',
    cursor: '#000',
  }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
// Interpolating so the count is visible in the assertion.
// `useLocale` is mocked too — the component reads it to localize month names,
// and omitting it is the partial-mock trap this repo has hit repeatedly: the
// component throws, and the failure reads as a rendering bug rather than a
// missing mock export.
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'bg',
}));

const monthsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    month: `2026-0${i + 1}`,
    monthLabel: `M${i + 1}`,
    income: 1000,
    expenses: 500,
    net: 500,
  }));

const trends = (n: number) => ({
  data: { months: monthsOf(n), baseCurrency: 'EUR', pendingCount: 0 },
  error: undefined,
  isLoading: false,
  mutate: jest.fn(),
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUseTrends.mockReturnValue(trends(6));
});

const renderChart = (props = {}) =>
  render(<SpendingTrendsChart {...props} />, { wrapper: ChakraProvider });

describe('the window label counts what was drawn', () => {
  it('reports the number of points the API returned', () => {
    mockUseTrends.mockReturnValue(trends(6));

    renderChart();

    expect(screen.getByText('spendingTrendsWindow:{"count":6}')).toBeInTheDocument();
  });

  it('does not claim six months for a user who only has two', () => {
    // The defect: the caption came from the REQUEST, so a short history was
    // labelled with the window that had been asked for.
    mockUseTrends.mockReturnValue(trends(2));

    renderChart();

    expect(screen.getByText('spendingTrendsWindow:{"count":2}')).toBeInTheDocument();
    expect(screen.queryByText('spendingTrendsWindow:{"count":6}')).not.toBeInTheDocument();
  });

  it('passes a singular count through, for the plural rule to handle', () => {
    mockUseTrends.mockReturnValue(trends(1));

    renderChart();

    // "Last 1 months" was the bug; the ICU plural in the message file resolves
    // this, and the component's job is only to hand over the real number.
    expect(screen.getByText('spendingTrendsWindow:{"count":1}')).toBeInTheDocument();
  });
});

describe('month names follow the locale (HP-7)', () => {
  it('does not render the server-generated English label', () => {
    // The route emits `monthLabel: format(date, 'MMM')` with no locale, so a
    // Bulgarian user read "Jan / Feb / Mar" on the axis, in the tooltip and in
    // the hidden data table. The label is now derived client-side from the
    // `YYYY-MM` key. The locale mock above is 'bg'.
    mockUseTrends.mockReturnValue({
      data: {
        months: [{ month: '2026-01', monthLabel: 'Jan', income: 100, expenses: 50, net: 50 }],
      },
      error: undefined,
      isLoading: false,
      mutate: jest.fn(),
    });

    const { container } = renderChart();

    // The hidden a11y table renders regardless of Recharts' zero width.
    expect(container.textContent).toContain('яну');
    expect(container.textContent).not.toContain('Jan');
  });

  it('falls back to the server label when the key is malformed', () => {
    // A wrong-language month beats a blank axis.
    mockUseTrends.mockReturnValue({
      data: {
        months: [{ month: 'not-a-month', monthLabel: 'Feb', income: 100, expenses: 50, net: 50 }],
      },
      error: undefined,
      isLoading: false,
      mutate: jest.fn(),
    });

    const { container } = renderChart();

    expect(container.textContent).toContain('Feb');
  });
});

describe('states', () => {
  it('localizes the error state', () => {
    mockUseTrends.mockReturnValue({
      data: undefined,
      error: new Error('boom'),
      isLoading: false,
      mutate: jest.fn(),
    });

    renderChart();

    expect(screen.getByText('trendsError')).toBeInTheDocument();
    expect(screen.queryByText(/Failed to load spending trends/i)).not.toBeInTheDocument();
  });

  it('localizes the empty state', () => {
    mockUseTrends.mockReturnValue({
      data: { months: [] },
      error: undefined,
      isLoading: false,
      mutate: jest.fn(),
    });

    renderChart();

    expect(screen.getByText('trendsEmpty')).toBeInTheDocument();
    expect(screen.queryByText(/Add transactions to see trends/i)).not.toBeInTheDocument();
  });

  it('treats an all-zero series as empty', () => {
    mockUseTrends.mockReturnValue({
      data: {
        months: monthsOf(3).map((m) => ({ ...m, income: 0, expenses: 0, net: 0 })),
      },
      error: undefined,
      isLoading: false,
      mutate: jest.fn(),
    });

    renderChart();

    expect(screen.getByText('trendsEmpty')).toBeInTheDocument();
  });
});

describe('currencies step 6', () => {
  it('shows the amounts in the currency the SERVER says they are in', () => {
    mockUseTrends.mockReturnValue({
      ...trends(1),
      data: { months: monthsOf(1), baseCurrency: 'USD', pendingCount: 0 },
    });
    const { container } = renderChart();
    expect(container.querySelector('tbody')!.textContent).toMatch(/1000,00\s*щ\.д\./);
    expect(container.textContent).not.toContain('€');
    expect(screen.queryByTestId('trends-pending-note')).not.toBeInTheDocument();
  });

  it.each([
    ['with lines drawn', monthsOf(2)],
    ['with nothing else to show', monthsOf(2).map((m) => ({ ...m, income: 0, expenses: 0 }))],
  ])('MUST-FIND: says how many amounts are not converted yet (T10), %s', (_name, months) => {
    mockUseTrends.mockReturnValue({
      ...trends(2),
      data: { months, baseCurrency: 'EUR', pendingCount: 2 },
    });
    renderChart();
    expect(screen.getByTestId('trends-pending-note')).toHaveTextContent(
      'notYetConverted:{"count":2}'
    );
  });
});
