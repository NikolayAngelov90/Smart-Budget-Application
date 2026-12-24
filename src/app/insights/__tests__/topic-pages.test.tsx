/**
 * Every Анализи page (17-4) holds the component it was given, moved as it is, under its topic's
 * title with the way back to Анализи; and /insights/all holds the feed, embedded (no second H1).
 * The components are stubs here: this pins which page holds which, not how each draws.
 */
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
// The categories page reads the period's data for its subtitle (the chart and list are stubs).
jest.mock('@/lib/hooks/useSpendingByCategory', () => ({
  useSpendingByCategory: () => ({ data: undefined, error: undefined, isLoading: true }),
}));

const stub = (name: string) => {
  const Stub = () => <div data-testid="moved">{name}</div>;
  Stub.displayName = name;
  return Stub;
};
jest.mock('@/components/dashboard/CategorySpendingChart', () => ({
  CategorySpendingChart: stub('CategorySpendingChart'),
}));
jest.mock('@/components/dashboard/PeriodSelector', () => ({
  PeriodSelector: stub('PeriodSelector'),
}));
jest.mock('@/components/insights/CategoryBreakdownList', () => ({
  CategoryBreakdownList: stub('CategoryBreakdownList'),
}));
jest.mock('@/components/ai/BudgetForecast', () => ({ BudgetForecast: stub('BudgetForecast') }));
jest.mock('@/components/dashboard/MonthOverMonth', () => ({
  MonthOverMonth: stub('MonthOverMonth'),
}));
jest.mock('@/components/ai/SpendingHeatmap', () => ({ SpendingHeatmap: stub('SpendingHeatmap') }));
jest.mock('@/components/dashboard/SpendingTrendsChart', () => ({
  SpendingTrendsChart: stub('SpendingTrendsChart'),
}));
jest.mock('@/components/ai/AnnualizedProjections', () => ({
  AnnualizedProjections: stub('AnnualizedProjections'),
}));
jest.mock('@/components/ai/SeasonalAwareness', () => ({
  SeasonalAwareness: stub('SeasonalAwareness'),
}));
jest.mock('@/components/values/ValuesSpendingCard', () => ({
  ValuesSpendingCard: stub('ValuesSpendingCard'),
}));
jest.mock('@/components/values/ValuesPlanSection', () => ({
  ValuesPlanSection: stub('ValuesPlanSection'),
}));
jest.mock('@/components/ai/RecoveryPlan', () => ({ RecoveryPlan: stub('RecoveryPlan') }));
jest.mock('@/components/subscriptions/SubscriptionGraveyard', () => ({
  SubscriptionGraveyard: stub('SubscriptionGraveyard'),
}));
jest.mock('@/components/ai/WeeklyDigestCard', () => ({
  WeeklyDigestCard: stub('WeeklyDigestCard'),
}));
jest.mock('@/components/insights/InsightsPageContent', () => ({
  InsightsPageContent: ({ embedded }: { embedded?: boolean }) => (
    <div data-testid="moved">{`InsightsPageContent embedded=${String(embedded)}`}</div>
  ),
}));

jest.mock('@/lib/insightsHub/useInsightsTopics', () => {
  const topic = (id: string) => () => ({
    id,
    section: 'thisMonth',
    href: `/insights/${id}`,
    title: `title-${id}`,
    isLoading: false,
  });
  return {
    useCategoriesTopic: topic('categories'),
    useForecastTopic: topic('forecast'),
    useMonthOverMonthTopic: topic('month-over-month'),
    useHeatmapTopic: topic('heatmap'),
    useTrendsTopic: topic('trends'),
    useProjectionsTopic: topic('projections'),
    useSeasonalTopic: topic('seasonal'),
    useValuesTopic: topic('values'),
    useRecoveryTopic: topic('recovery'),
    useSubscriptionsTopic: topic('subscriptions'),
    useDigestTopic: topic('digest'),
  };
});

const PAGES: [string, string[]][] = [
  ['categories', ['PeriodSelector', 'CategorySpendingChart', 'CategoryBreakdownList']],
  ['forecast', ['BudgetForecast']],
  ['month-over-month', ['MonthOverMonth']],
  ['heatmap', ['SpendingHeatmap']],
  ['trends', ['SpendingTrendsChart']],
  ['projections', ['AnnualizedProjections']],
  ['seasonal', ['SeasonalAwareness']],
  ['values', ['ValuesSpendingCard', 'ValuesPlanSection']],
  ['recovery', ['RecoveryPlan']],
  ['subscriptions', ['SubscriptionGraveyard']],
  ['digest', ['WeeklyDigestCard']],
];

it.each(PAGES)(
  '/insights/%s holds %j under its title, with the way back',
  async (route, components) => {
    const { default: Page } = await import(`../${route}/page`);
    render(
      <ChakraProvider>
        <Page />
      </ChakraProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: `title-${route}` })).toBeInTheDocument();
    expect(screen.getAllByTestId('moved').map((el) => el.textContent)).toEqual(components);
    expect(screen.getByRole('link', { name: 'navigation.insights' })).toHaveAttribute(
      'href',
      '/insights'
    );
  }
);

it('/insights/all holds the feed, embedded, under „Всички анализи“', async () => {
  const { default: Page } = await import('../all/page');
  render(
    <ChakraProvider>
      <Page />
    </ChakraProvider>
  );
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 1, name: 'insightsHub.all' })).toBeInTheDocument();
  expect(screen.getByTestId('moved')).toHaveTextContent('InsightsPageContent embedded=true');
});
