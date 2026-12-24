/**
 * Анализи → Категории, the list (wireframe 3): the period's categories, largest first, each with
 * its count and amount, each opening its transactions for the window the page shows. Nothing
 * while the donut above shows loading, an error or "no expenses".
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { CategoryBreakdownList } from '../CategoryBreakdownList';

const mockUseSpendingByCategory = jest.fn();
jest.mock('@/lib/hooks/useSpendingByCategory', () => ({
  useSpendingByCategory: (...args: unknown[]) => mockUseSpendingByCategory(...args),
}));
jest.mock('@/lib/hooks/useCategoryName', () => ({
  useCategoryName: () => (cat: { category_name: string }) => cat.category_name,
}));
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}));

const cat = (id: string, total: number, count: number) => ({
  category_id: id,
  category_name: `name-${id}`,
  category_color: '#123456',
  total,
  percentage: 0,
  transaction_count: count,
});
const result = (over: Record<string, unknown> = {}) => ({
  data: {
    month: '2026-12',
    period: 'quarter',
    start: '2026-10-01',
    end: '2026-12-24',
    total: 1040,
    baseCurrency: 'EUR',
    categories: [cat('food', 240, 4), cat('rent', 650, 1), cat('bus', 150, 9)],
    ...over,
  },
  error: undefined,
  isLoading: false,
  mutate: jest.fn(),
});

beforeEach(() => mockUseSpendingByCategory.mockReturnValue(result()));

const renderList = () =>
  render(<CategoryBreakdownList period="quarter" />, { wrapper: ChakraProvider });

it('asks for the period the page shows', () => {
  renderList();
  expect(mockUseSpendingByCategory).toHaveBeenCalledWith(undefined, 'quarter');
});

it('lists the categories largest first, each with its count and amount', () => {
  renderList();
  const list = screen.getByRole('list', { name: 'dashboard.categoryTableLabel' });
  // rent 650 > food 240 > bus 150, whatever order the server sent
  expect(
    within(list)
      .getAllByRole('link')
      .map((l) => l.textContent)
  ).toEqual([
    'name-rentinsightsHub.categoryTransactions:{"count":1}€650.00›',
    'name-foodinsightsHub.categoryTransactions:{"count":4}€240.00›',
    'name-businsightsHub.categoryTransactions:{"count":9}€150.00›',
  ]);
});

it("each row opens the category's transactions for the window the server aggregated", () => {
  renderList();
  const rent = screen.getByRole('link', { name: /name-rent/ });
  expect(rent).toHaveAttribute(
    'href',
    '/transactions?category=rent&startDate=2026-10-01&endDate=2026-12-24'
  );
});

it.each([
  ['loading', { data: undefined, error: undefined, isLoading: true }],
  ['an error', { data: undefined, error: new Error('x'), isLoading: false }],
  ['no categories', result({ categories: [], total: 0 })],
])('renders nothing on %s (the donut shows that state)', (_label, value) => {
  mockUseSpendingByCategory.mockReturnValue(value);
  renderList();
  expect(screen.queryByTestId('category-breakdown')).not.toBeInTheDocument();
});
