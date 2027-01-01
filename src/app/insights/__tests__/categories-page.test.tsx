/**
 * Анализи → Категории (wireframe 3): the period switch drives the donut and the list, the
 * subtitle names the window the server aggregated with its total (and leaves the total out while
 * amounts wait for conversion), and the page is not held back by "no spending this month": a
 * week or a year can have spending when the month has none.
 *
 * Also the donut's `detailsOnPage`: on this page the list and subtitle carry the names and the
 * total, so the donut drops its own total line, legend and hidden table.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { CategorySpendingChart } from '@/components/dashboard/CategorySpendingChart';

const mockUseSpendingByCategory = jest.fn();
jest.mock('@/lib/hooks/useSpendingByCategory', () => ({
  useSpendingByCategory: (...args: unknown[]) => mockUseSpendingByCategory(...args),
}));
const mockTopic = jest.fn();
jest.mock('@/lib/insightsHub/useInsightsTopics', () => ({
  useCategoriesTopic: () => mockTopic(),
}));
jest.mock('@/lib/hooks/useCategoryName', () => ({
  useCategoryName: () => (cat: { category_name: string }) => cat.category_name,
}));
jest.mock('@/lib/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: jest.fn() }));
jest.mock('@/lib/hooks/useChartColors', () => ({
  useChartColors: () => ({ accent: '#000', tick: '#000', grid: '#000', axis: '#000' }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}));

const result = (over: Record<string, unknown> = {}) => ({
  data: {
    month: '2026-12',
    period: 'month',
    start: '2026-12-01',
    end: '2026-12-31',
    total: 1305,
    baseCurrency: 'EUR',
    pendingCount: 0,
    categories: [
      {
        category_id: 'rent',
        category_name: 'Rent',
        category_color: '#9b2c2c',
        total: 1305,
        percentage: 100,
        transaction_count: 1,
      },
    ],
    ...over,
  },
  error: undefined,
  isLoading: false,
  mutate: jest.fn(),
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSpendingByCategory.mockImplementation((_month: unknown, period: string) =>
    result({ period })
  );
  mockTopic.mockReturnValue({
    id: 'categories',
    section: 'thisMonth',
    href: '/insights/categories',
    title: 'hub.tile.categories',
    isLoading: false,
  });
});

const renderPage = async () => {
  const { default: Page } = await import('../categories/page');
  return render(<Page />, { wrapper: ChakraProvider });
};

it('names the period and its total under the title', async () => {
  await renderPage();
  expect(screen.getByTestId('categories-subtitle')).toHaveTextContent(
    'insightsHub.categoriesSubtitle:{"period":"dashboard.thisMonth","amount":"€1,305.00"}'
  );
});

it('the switch moves the donut, the list and the subtitle to the chosen period', async () => {
  await renderPage();
  fireEvent.click(screen.getByRole('radio', { name: 'periodYear' }));
  expect(mockUseSpendingByCategory).toHaveBeenLastCalledWith(undefined, 'year');
  expect(mockUseSpendingByCategory.mock.calls.filter(([, p]) => p === 'year').length).toBe(3);
  expect(screen.getByTestId('categories-subtitle')).toHaveTextContent('dashboard.thisYear');
  expect(screen.getByRole('link', { name: /Rent/ })).toBeInTheDocument();
});

it('leaves the total out while amounts wait for conversion (the donut says what waits)', async () => {
  mockUseSpendingByCategory.mockReturnValue(result({ pendingCount: 2 }));
  await renderPage();
  expect(screen.getByTestId('categories-subtitle').textContent).toBe('dashboard.thisMonth');
});

it('is not held back by "no spending this month": the switch is there to reach another period', async () => {
  mockTopic.mockReturnValue({
    id: 'categories',
    section: 'thisMonth',
    href: '/insights/categories',
    title: 'hub.tile.categories',
    isLoading: false,
    notYet: 'hub.condition.firstSpending',
  });
  await renderPage();
  expect(screen.queryByTestId('topic-not-yet')).not.toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: 'periodLabel' })).toBeInTheDocument();
});

it('links to the categories themselves (17-12: the way there on a phone)', async () => {
  await renderPage();
  expect(screen.getByRole('link', { name: 'insightsHub.manageCategories' })).toHaveAttribute(
    'href',
    '/categories'
  );
});

describe('the donut with detailsOnPage', () => {
  const renderChart = (detailsOnPage: boolean) =>
    render(<CategorySpendingChart period="month" detailsOnPage={detailsOnPage} />, {
      wrapper: ChakraProvider,
    });

  it('drops its total line and hidden table, which the page shows itself', () => {
    renderChart(true);
    expect(screen.queryByText(/dashboard\.categoryChartTotal|categoryChartTotal/)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('control: without it, both are there (the dashboard)', () => {
    renderChart(false);
    expect(screen.getByText(/categoryChartTotal/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'categoryTableLabel' })).toBeInTheDocument();
  });
});
