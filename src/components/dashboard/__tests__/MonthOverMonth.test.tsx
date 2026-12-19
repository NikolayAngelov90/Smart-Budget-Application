/**
 * MonthOverMonth: the currency the server names, and how many amounts are waiting
 * (currencies step 6). It had no render test.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { MonthOverMonth } from '../MonthOverMonth';

const mockUse = jest.fn();
jest.mock('@/lib/hooks/useMonthOverMonth', () => ({ useMonthOverMonth: () => mockUse() }));
jest.mock('@/lib/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: jest.fn() }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}));

const change = {
  categoryId: 'c1',
  categoryName: 'Food',
  categoryColor: '#000',
  currentAmount: 127.04,
  previousAmount: 53.52,
  percentChange: 137.4,
  absoluteChange: 73.52,
  direction: 'increase',
};
const show = (data: object) => {
  mockUse.mockReturnValue({
    data: { changes: [change], currentMonth: '2026-12', baseCurrency: 'USD', ...data },
    error: undefined,
    isLoading: false,
    mutate: jest.fn(),
  });
  return render(<MonthOverMonth />, { wrapper: ChakraProvider });
};

test('the amounts carry the currency the SERVER says they are in', () => {
  const { container } = show({ pendingCount: 0 });
  expect(container.textContent).toContain('$127.04');
  expect(container.textContent).toContain('$53.52');
  expect(screen.queryByTestId('mom-pending-note')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Food'));
  expect(mockPush).toHaveBeenCalledWith('/transactions?category=c1&month=2026-12');
});

test.each([
  ['next to the changes', {}],
  ['where there is nothing to compare', { changes: [] }],
])('MUST-FIND: says how many amounts are not converted yet (T10), %s', (_name, data) => {
  show({ ...data, pendingCount: 2 });
  expect(screen.getByTestId('mom-pending-note')).toHaveTextContent('notYetConverted:{"count":2}');
});
