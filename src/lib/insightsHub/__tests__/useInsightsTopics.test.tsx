/**
 * The Анализи hub's topics (17-4): each topic's live value and its not-yet state, with the
 * degradation policy's rules (a figure with amounts still waiting shows no value; unknowable is
 * not zero; subscriptions summed only in one currency).
 */
import { renderHook } from '@testing-library/react';
import {
  costliestDay,
  monthlySubscriptions,
  threeMonthChange,
  useForecastTopic,
  useHeatmapTopic,
  useInsightsTopics,
  useRecoveryTopic,
  useSubscriptionsTopic,
  useValuesTopic,
} from '../useInsightsTopics';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${JSON.stringify(params)})` : key,
}));
jest.mock('@/i18n/useAppLocale', () => ({ useAppLocale: () => 'en' }));

const state: Record<string, unknown> = {};
jest.mock('@/lib/hooks/useSpendingByCategory', () => ({
  useSpendingByCategory: () => state.categories ?? { data: undefined, isLoading: true },
}));
jest.mock('@/lib/hooks/useBudgetForecast', () => ({
  useBudgetForecast: () =>
    state.forecast ?? {
      forecasts: [],
      hasCurrentMonthData: false,
      pendingCount: 0,
      isLoading: true,
    },
}));
jest.mock('@/lib/hooks/useMonthOverMonth', () => ({
  useMonthOverMonth: () => state.mom ?? { data: undefined, isLoading: true },
}));
jest.mock('@/lib/hooks/useSpendingHeatmap', () => ({
  useSpendingHeatmap: () =>
    state.heatmap ?? { data: [], hasEnoughData: false, pendingCount: 0, isLoading: true },
}));
jest.mock('@/lib/hooks/useTrends', () => ({
  useTrends: () => state.trends ?? { data: undefined, isLoading: true },
}));
jest.mock('@/lib/hooks/useAnnualizedProjections', () => ({
  useAnnualizedProjections: () =>
    state.projections ?? {
      projections: [],
      hasEnoughData: false,
      pendingCount: 0,
      isLoading: true,
    },
}));
jest.mock('@/lib/hooks/useSeasonalAwareness', () => ({
  useSeasonalAwareness: () =>
    state.seasonal ?? { timeline: [], hasEnoughData: false, pendingCount: 0, isLoading: true },
}));
jest.mock('@/lib/hooks/useValuesSpending', () => ({
  useValuesSpending: () => state.values ?? { view: undefined, isLoading: true },
}));
jest.mock('@/lib/hooks/useRecoveryPlan', () => ({
  useRecoveryPlan: () => state.recovery ?? { plan: null, canGenerate: false, isLoading: true },
}));
jest.mock('@/lib/hooks/useSubscriptions', () => ({
  useSubscriptions: () => state.subscriptions ?? { subscriptions: [], isLoading: true },
}));
jest.mock('@/lib/hooks/useWeeklyDigest', () => ({
  useWeeklyDigest: () => state.digest ?? { digest: null, isLoading: true },
}));

beforeEach(() => {
  for (const key of Object.keys(state)) delete state[key];
});

describe('the helpers', () => {
  it('threeMonthChange: the last 3 months against the 3 before; null when unknowable', () => {
    const months = [100, 100, 100, 90, 90, 90].map((expenses) => ({ expenses }));
    expect(threeMonthChange(months)).toBeCloseTo(-10);
    expect(threeMonthChange(months.slice(1))).toBeNull(); // fewer than 6 months
    expect(threeMonthChange([0, 0, 0, 5, 5, 5].map((expenses) => ({ expenses })))).toBeNull();
  });

  it('costliestDay: the date of the highest total; null with no spending', () => {
    expect(
      costliestDay([
        { date: '2026-12-02', total: 40 },
        { date: '2026-12-09', total: 95 },
        { date: '2026-12-10', total: 0 },
      ])?.getDate()
    ).toBe(9);
    expect(costliestDay([{ date: '2026-12-02', total: 0 }])).toBeNull();
  });

  it('monthlySubscriptions: weekly, quarterly and annual as monthly; nothing across currencies', () => {
    const sub = (
      estimated_amount: number,
      frequency: 'weekly' | 'monthly' | 'quarterly' | 'annual',
      currency = 'EUR',
      status = 'active'
    ) => ({
      estimated_amount,
      frequency,
      currency,
      status,
    });
    const one = monthlySubscriptions([
      sub(12, 'monthly'),
      sub(120, 'annual'),
      sub(30, 'quarterly'),
    ]);
    expect(one).toEqual({ count: 3, amount: 12 + 10 + 10, currency: 'EUR' });
    expect(monthlySubscriptions([sub(12, 'monthly'), sub(5, 'monthly', 'USD')])).toBeNull();
    expect(monthlySubscriptions([sub(12, 'monthly', 'EUR', 'dismissed')])).toBeNull();
  });
});

describe('the topics', () => {
  it('forecast: no data this month is "not yet, after the first expenses"', () => {
    state.forecast = {
      forecasts: [],
      hasCurrentMonthData: false,
      pendingCount: 0,
      isLoading: false,
    };
    const { result } = renderHook(() => useForecastTopic());
    expect(result.current.notYet).toBe('hub.condition.firstSpending');
    expect(result.current.value).toBeUndefined();
    expect(result.current.href).toBe('/insights/forecast');
  });

  it('forecast: amounts still waiting for conversion mean no value, not a partial sum', () => {
    state.forecast = {
      forecasts: [{ projected_eom: 100 }, { projected_eom: 50 }],
      hasCurrentMonthData: true,
      pendingCount: 2,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(renderHook(() => useForecastTopic()).result.current.value).toBeUndefined();
    state.forecast = { ...(state.forecast as object), pendingCount: 0 };
    expect(renderHook(() => useForecastTopic()).result.current.value).toMatch(
      /^hub\.tile\.forecastValue\(.*150\.00/
    );
  });

  it('heatmap: under 7 days of data says when it will appear', () => {
    state.heatmap = { data: [], hasEnoughData: false, pendingCount: 0, isLoading: false };
    const { result } = renderHook(() => useHeatmapTopic());
    expect(result.current.notYet).toBe('hub.condition.days({"count":7})');
    expect(result.current.isLoading).toBe(false);
  });

  it('values: no plan yet shows "put your values in order"; a plan has no approved value text yet', () => {
    state.values = { view: { hasPlan: false }, isLoading: false };
    expect(renderHook(() => useValuesTopic()).result.current.value).toBe(
      'insightsHub.tile.valuesEmpty'
    );
    state.values = { view: { hasPlan: true }, isLoading: false };
    expect(renderHook(() => useValuesTopic()).result.current.value).toBeUndefined();
  });

  it('recovery: an active plan shows its day; overspending offers a plan; neither, no value', () => {
    state.recovery = { plan: { days_elapsed: 3 }, canGenerate: false, isLoading: false };
    expect(renderHook(() => useRecoveryTopic()).result.current.value).toBe(
      'insightsHub.tile.recoveryDay({"day":4})'
    );
    state.recovery = { plan: null, canGenerate: true, isLoading: false };
    expect(renderHook(() => useRecoveryTopic()).result.current.value).toBe(
      'insightsHub.tile.recoveryAvailable'
    );
    state.recovery = { plan: null, canGenerate: false, isLoading: false };
    expect(renderHook(() => useRecoveryTopic()).result.current.value).toBeUndefined();
  });

  it('subscriptions in two currencies: no total', () => {
    state.subscriptions = {
      subscriptions: [
        { estimated_amount: 10, frequency: 'monthly', currency: 'EUR', status: 'active' },
        { estimated_amount: 10, frequency: 'monthly', currency: 'USD', status: 'active' },
      ],
      isLoading: false,
    };
    expect(renderHook(() => useSubscriptionsTopic()).result.current.value).toBeUndefined();
  });

  it('the hub: eleven topics in four sections, in order, each to its own page', () => {
    const { result } = renderHook(() => useInsightsTopics());
    expect(result.current.map((t) => [t.section, t.href])).toEqual([
      ['thisMonth', '/insights/categories'],
      ['thisMonth', '/insights/forecast'],
      ['thisMonth', '/insights/month-over-month'],
      ['thisMonth', '/insights/heatmap'],
      ['overTime', '/insights/trends'],
      ['overTime', '/insights/projections'],
      ['overTime', '/insights/seasonal'],
      ['plans', '/insights/values'],
      ['plans', '/insights/recovery'],
      ['plans', '/insights/subscriptions'],
      ['digest', '/insights/digest'],
    ]);
  });
});
