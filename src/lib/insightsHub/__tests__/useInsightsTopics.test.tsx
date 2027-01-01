/**
 * The Анализи hub's topics (17-4): each topic's live value, its not-yet state and its state
 * message, with the degradation policy's rules (a figure with amounts still waiting shows no
 * value; unknowable is not zero; a figure in an unknown currency is no figure; subscriptions
 * summed only in one currency) and the feature gate (15-7: a locked feature is "not yet").
 */
import { renderHook } from '@testing-library/react';
import {
  costliestWeekday,
  monthlySubscriptions,
  threeMonthChange,
  useCategoriesTopic,
  useDigestTopic,
  useForecastTopic,
  useHeatmapTopic,
  useInsightsTopics,
  useMonthOverMonthTopic,
  useProjectionsTopic,
  useRecoveryTopic,
  useSeasonalTopic,
  useSubscriptionsTopic,
  useTrendsTopic,
  useValuesTopic,
} from '../useInsightsTopics';
import { calendarDaysAgo, localDayAgo } from '@/test-utils/calendarDays';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${JSON.stringify(params)})` : key,
}));
jest.mock('@/i18n/useAppLocale', () => ({ useAppLocale: () => 'en' }));
jest.mock('@/lib/hooks/useCategoryName', () => ({
  useCategoryName: () => (c: { category_name: string }) => c.category_name,
}));

const state: Record<string, unknown> = {};
jest.mock('@/lib/hooks/useFeatureDisclosure', () => ({
  useFeatureDisclosure: () => ({
    isUnlocked: (key: string) => !((state.locked as string[] | undefined) ?? []).includes(key),
  }),
}));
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
  useSubscriptions: () =>
    state.subscriptions ?? {
      subscriptions: [],
      removed: [],
      removedKnown: true,
      hasHistory: true,
      isLoading: true,
    },
}));
jest.mock('@/lib/hooks/useWeeklyDigest', () => ({
  useWeeklyDigest: () => state.digest ?? { digest: null, isLoading: true },
}));

beforeEach(() => {
  for (const key of Object.keys(state)) delete state[key];
});

const value = <T extends { value?: string }>(hook: () => T) =>
  renderHook(hook).result.current.value;

describe('the helpers', () => {
  const m = (month: string, expenses: number) => ({ month, expenses });

  it('threeMonthChange: the last 3 COMPLETE months against the 3 before', () => {
    const months = [
      m('2026-06', 100),
      m('2026-07', 100),
      m('2026-08', 100),
      m('2026-09', 90),
      m('2026-10', 90),
      m('2026-11', 90),
      m('2026-12', 5), // the current month, unfinished: left out
    ];
    expect(threeMonthChange(months, '2026-12')).toBeCloseTo(-10);
  });

  it('threeMonthChange: unknowable with fewer than 6 complete months, or an empty earlier month', () => {
    expect(threeMonthChange([m('2026-11', 1)], '2026-12')).toBeNull();
    const withEmpty = ['06', '07', '08', '09', '10', '11'].map((mm, i) =>
      m(`2026-${mm}`, i === 0 ? 0 : 50)
    );
    expect(threeMonthChange(withEmpty, '2026-12')).toBeNull(); // not an invented +X%
  });

  it('costliestWeekday: the weekday whose days add up to the most, not one big day', () => {
    // 2026-12-02 and -09 are Wednesdays (40 + 40 = 80); 2026-12-03 is a Thursday (70).
    const day = costliestWeekday([
      { date: '2026-12-02', total: 40 },
      { date: '2026-12-09', total: 40 },
      { date: '2026-12-03', total: 70 },
    ]);
    expect(day?.getDay()).toBe(3); // Wednesday
    expect(costliestWeekday([{ date: '2026-12-02', total: 0 }])).toBeNull();
  });

  it('monthlySubscriptions: weekly, monthly, quarterly and annual as monthly; kept counts', () => {
    const YESTERDAY = localDayAgo(1);
    const sub = (
      estimated_amount: number,
      frequency: 'weekly' | 'monthly' | 'quarterly' | 'annual',
      currency = 'EUR',
      status = 'active',
      last_seen_at = new Date().toISOString()
    ) => ({ estimated_amount, frequency, currency, status, last_seen_at });
    expect(
      monthlySubscriptions(
        [
          sub(12, 'monthly'),
          sub(120, 'annual'),
          sub(30, 'quarterly'),
          sub(3, 'weekly', 'EUR', 'kept'),
        ],
        YESTERDAY
      )
    ).toEqual({ count: 4, amount: 12 + 10 + 10 + 3 * (52 / 12), currency: 'EUR' });
    expect(
      monthlySubscriptions([sub(12, 'monthly'), sub(5, 'monthly', 'USD')], YESTERDAY)
    ).toBeNull();
    expect(monthlySubscriptions([sub(12, 'monthly', 'EUR', 'dismissed')], YESTERDAY)).toBeNull();
    expect(monthlySubscriptions([sub(12, 'monthly', 'EUR', 'unused')], YESTERDAY)).toBeNull();
    // Overdue (a monthly one with no charge for 60 days > 45, and expenses recorded since): out.
    const sixtyDaysAgo = calendarDaysAgo(60);
    expect(
      monthlySubscriptions(
        [sub(12, 'monthly'), sub(99, 'monthly', 'EUR', 'kept', sixtyDaysAgo)],
        YESTERDAY
      )
    ).toEqual({ count: 1, amount: 12, currency: 'EUR' });
    // An overdue one in another currency does not block the total either.
    expect(
      monthlySubscriptions(
        [sub(12, 'monthly'), sub(5, 'monthly', 'USD', 'kept', sixtyDaysAgo)],
        YESTERDAY
      )
    ).toEqual({ count: 1, amount: 12, currency: 'EUR' });
    // Nothing recorded since its due day: it has not shown it stopped, so it still counts.
    expect(
      monthlySubscriptions(
        [sub(12, 'monthly'), sub(99, 'monthly', 'EUR', 'kept', sixtyDaysAgo)],
        null
      )
    ).toEqual({ count: 2, amount: 111, currency: 'EUR' });
  });
});

describe('amounts still waiting for conversion: no value, never a partial figure', () => {
  it('categories', () => {
    state.categories = {
      data: {
        total: 50,
        baseCurrency: 'EUR',
        pendingCount: 1,
        categories: [{ category_name: 'Food', total: 50 }],
      },
      isLoading: false,
    };
    expect(value(useCategoriesTopic)).toBeUndefined();
    // The home tile's two lines too (17-6): no partial figure there either.
    expect(renderHook(useCategoriesTopic).result.current.parts).toBeUndefined();
  });

  it('categories: with nothing waiting, the parts the home tile shows on two lines (17-6)', () => {
    state.categories = {
      data: {
        total: 290,
        baseCurrency: 'EUR',
        pendingCount: 0,
        categories: [
          { category_name: 'Food', total: 50 },
          { category_name: 'Rent', total: 240 },
        ],
      },
      isLoading: false,
    };
    const { parts, value: shown } = renderHook(useCategoriesTopic).result.current;
    expect(parts?.category).toBe('Rent');
    expect(parts?.amount).toMatch(/240/);
    // The one-line value is the same two parts.
    expect(shown).toContain(parts!.category);
  });

  it('categories: all expenses waiting is not "no expenses" (no "not yet")', () => {
    state.categories = {
      data: { total: 0, baseCurrency: 'EUR', pendingCount: 2, categories: [] },
      isLoading: false,
    };
    expect(renderHook(useCategoriesTopic).result.current.notYet).toBeUndefined();
  });

  it('forecast', () => {
    state.forecast = {
      forecasts: [{ projected_eom: 100 }, { projected_eom: 50 }],
      hasCurrentMonthData: true,
      pendingCount: 2,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(value(useForecastTopic)).toBeUndefined();
    expect(renderHook(() => useForecastTopic()).result.current.estimate).toBeUndefined();
    state.forecast = { ...(state.forecast as object), pendingCount: 0 };
    // An estimate in whole units: "~150 €", never "~150.00 €".
    expect(value(useForecastTopic)).toMatch(/^hub\.tile\.forecastValue\(.*"amount":"€150"/);
  });

  it('forecast: a category with no forecast yet counts at what was spent (Q2)', () => {
    state.forecast = {
      forecasts: [
        { projected_eom: 100, spent_so_far: 40, no_forecast_reason: null },
        { projected_eom: null, spent_so_far: 25, no_forecast_reason: 'too_early' },
      ],
      hasCurrentMonthData: true,
      pendingCount: 0,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(value(useForecastTopic)).toMatch(/"amount":"€125"/);
    // The home tile says the same figure as the whole month's expenses (Niki, 2027-01-01).
    expect(renderHook(() => useForecastTopic()).result.current.estimate).toBe('€125');
  });

  it('forecast: before the 5th with nothing forecast yet, from when (F4)', () => {
    state.forecast = {
      forecasts: [{ projected_eom: null, spent_so_far: 25, no_forecast_reason: 'too_early' }],
      hasCurrentMonthData: true,
      pendingCount: 0,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(value(useForecastTopic)).toBe('insightsHub.tile.forecastFromFifth');
    expect(renderHook(() => useForecastTopic()).result.current.estimate).toBeUndefined();
    // ...but amounts waiting for conversion are "no value", as for every figure
    state.forecast = { ...(state.forecast as object), pendingCount: 1 };
    expect(value(useForecastTopic)).toBeUndefined();
  });

  it('month over month', () => {
    state.mom = { data: { changes: [{}, {}], pendingCount: 3 }, isLoading: false };
    expect(value(useMonthOverMonthTopic)).toBeUndefined();
  });

  it('heatmap', () => {
    state.heatmap = {
      data: [{ date: '2026-12-02', total: 40 }],
      hasEnoughData: true,
      pendingCount: 1,
      isLoading: false,
    };
    expect(value(useHeatmapTopic)).toBeUndefined();
  });

  it('trends', () => {
    state.trends = {
      data: {
        months: ['06', '07', '08', '09', '10', '11'].map((mm) => ({
          month: `2025-${mm}`,
          expenses: 9,
        })),
        pendingCount: 1,
      },
      isLoading: false,
    };
    expect(value(useTrendsTopic)).toBeUndefined();
  });

  it('yearly forecast', () => {
    state.projections = {
      projections: [{ annual_projection: 1000 }],
      hasEnoughData: true,
      pendingCount: 1,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(value(useProjectionsTopic)).toBeUndefined();
  });

  it('seasons', () => {
    state.seasonal = {
      timeline: [{ month_index: 1, predicted_amount: 900 }],
      hasEnoughData: true,
      pendingCount: 1,
      isLoading: false,
    };
    expect(value(useSeasonalTopic)).toBeUndefined();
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
    expect(result.current.href).toBe('/insights/forecast');
  });

  it('the yearly forecast is an estimate in whole units', () => {
    state.projections = {
      projections: [{ annual_projection: 15699.96 }],
      hasEnoughData: true,
      pendingCount: 0,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    expect(value(useProjectionsTopic)).toMatch(/"amount":"€15,700"/);
  });

  it('trends: a value from 6 complete months; too little history says when it appears', () => {
    const now = new Date();
    const key = (back: number) => {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    const months = [6, 5, 4, 3, 2, 1, 0].map((back) => ({
      month: key(back),
      expenses: back > 3 ? 100 : 110,
    }));
    state.trends = { data: { months, pendingCount: 0 }, isLoading: false };
    const full = renderHook(useTrendsTopic).result.current;
    expect(full.value).toBe('insightsHub.tile.trendsValue({"change":"+10%"})');
    expect(full.valueNotYet).toBeUndefined();
    state.trends = { data: { months: months.slice(-3), pendingCount: 0 }, isLoading: false };
    const short = renderHook(useTrendsTopic).result.current;
    expect(short.value).toBeUndefined();
    expect(short.valueNotYet).toBe('hub.condition.months({"count":6})');
    expect(short.notYet).toBeUndefined(); // the page still shows its chart
  });

  it('a figure in an unknown currency is no figure (never the default currency)', () => {
    state.forecast = {
      forecasts: [{ projected_eom: 100 }],
      hasCurrentMonthData: true,
      pendingCount: 0,
      baseCurrency: '',
      isLoading: false,
    };
    expect(value(useForecastTopic)).toBeUndefined();
  });

  it('heatmap: under 7 days of data says when it will appear', () => {
    state.heatmap = { data: [], hasEnoughData: false, pendingCount: 0, isLoading: false };
    expect(renderHook(useHeatmapTopic).result.current.notYet).toBe(
      'hub.condition.days({"count":7})'
    );
  });

  it('locked features (15-7) are "not yet", with their unlock condition, whatever their data', () => {
    state.locked = ['heatmap', 'projections', 'subscriptions'];
    state.heatmap = {
      data: [{ date: '2026-12-02', total: 40 }],
      hasEnoughData: true,
      pendingCount: 0,
      isLoading: false,
    };
    state.projections = {
      projections: [{ annual_projection: 10 }],
      hasEnoughData: true,
      pendingCount: 0,
      baseCurrency: 'EUR',
      isLoading: false,
    };
    state.subscriptions = {
      subscriptions: [
        { estimated_amount: 10, frequency: 'monthly', currency: 'EUR', status: 'active' },
      ],
      removed: [],
      removedKnown: true,
      hasHistory: true,
      isLoading: false,
    };
    expect(renderHook(useHeatmapTopic).result.current.notYet).toBe(
      'hub.condition.transactions({"count":30})'
    );
    expect(renderHook(useProjectionsTopic).result.current.notYet).toBe(
      'hub.condition.days({"count":14})'
    );
    expect(renderHook(useSubscriptionsTopic).result.current.notYet).toBe(
      'hub.condition.transactions({"count":50})'
    );
    expect(value(useHeatmapTopic)).toBeUndefined();
  });

  it('seasons: never names a month with nothing predicted', () => {
    state.seasonal = {
      timeline: [
        { month_index: 1, predicted_amount: 0 },
        { month_index: 2, predicted_amount: 0 },
      ],
      hasEnoughData: true,
      pendingCount: 0,
      isLoading: false,
    };
    expect(value(useSeasonalTopic)).toBeUndefined();
  });

  it('values: no plan yet asks for one; a plan shows its top value and share', () => {
    state.values = { view: { hasPlan: false, values: [] }, isLoading: false };
    expect(value(useValuesTopic)).toBe('insightsHub.tile.valuesEmpty');
    state.values = {
      view: {
        hasPlan: true,
        values: [
          { name: 'Health', percentage: 12 },
          { name: 'Joy', percentage: 30 },
        ],
      },
      isLoading: false,
    };
    expect(value(useValuesTopic)).toBe(
      'insightsHub.tile.valuesValue({"value":"Joy","percent":"30%"})'
    );
  });

  it('recovery: a plan shows its day; overspending offers one; neither says it is not needed', () => {
    state.recovery = { plan: { days_elapsed: 3 }, canGenerate: false, isLoading: false };
    expect(value(useRecoveryTopic)).toBe('insightsHub.tile.recoveryDay({"day":4})');
    state.recovery = { plan: null, canGenerate: true, isLoading: false };
    expect(value(useRecoveryTopic)).toBe('insightsHub.tile.recoveryAvailable');
    state.recovery = { plan: null, canGenerate: false, isLoading: false };
    const none = renderHook(useRecoveryTopic).result.current;
    expect(none.value).toBeUndefined();
    expect(none.emptyText).toBe('insightsHub.tile.recoveryNone');
  });

  it('subscriptions: two currencies give no total; none found says so', () => {
    const recent = new Date().toISOString();
    const loaded = { removed: [], removedKnown: true, hasHistory: true, isLoading: false };
    state.subscriptions = {
      ...loaded,
      subscriptions: [
        {
          estimated_amount: 10,
          frequency: 'monthly',
          currency: 'EUR',
          status: 'active',
          last_seen_at: recent,
        },
        {
          estimated_amount: 10,
          frequency: 'monthly',
          currency: 'USD',
          status: 'active',
          last_seen_at: recent,
        },
      ],
    };
    expect(value(useSubscriptionsTopic)).toBeUndefined();
    state.subscriptions = { ...loaded, subscriptions: [] };
    expect(renderHook(useSubscriptionsTopic).result.current.emptyText).toBe(
      'insightsHub.tile.subscriptionsNone'
    );
  });

  it('subscriptions: every one removed says so, and the page keeps the list (no emptyText)', () => {
    state.subscriptions = {
      subscriptions: [],
      removed: [{ id: 'r1', status: 'dismissed' }],
      removedKnown: true,
      hasHistory: true,
      isLoading: false,
    };
    const topic = renderHook(useSubscriptionsTopic).result.current;
    expect(topic.value).toBe('insightsHub.tile.subscriptionsAllRemoved');
    // An emptyText would replace the list (and its Restore) on the page.
    expect(topic.emptyText).toBeUndefined();
  });

  it('subscriptions: "none found" is never said while some are listed or unknown', () => {
    const sixtyDaysAgo = calendarDaysAgo(60);
    const loaded = { removed: [], removedKnown: true, hasHistory: true, isLoading: false };
    // Only possibly unused ones, or a kept one that is overdue: listed, nothing to add up.
    for (const listed of [
      {
        estimated_amount: 10,
        frequency: 'monthly',
        currency: 'EUR',
        status: 'unused',
        last_seen_at: sixtyDaysAgo,
      },
      {
        estimated_amount: 10,
        frequency: 'monthly',
        currency: 'EUR',
        status: 'kept',
        last_seen_at: sixtyDaysAgo,
      },
    ]) {
      state.subscriptions = {
        ...loaded,
        subscriptions: [listed],
        // Expenses recorded yesterday: the kept one has shown it stopped (it is overdue).
        lastExpenseOn: localDayAgo(1),
      };
      const topic = renderHook(useSubscriptionsTopic).result.current;
      expect(topic.emptyText).toBeUndefined();
      // None counts, so the tile says how many there are to check (Niki, 2026-12-25).
      expect(topic.value).toBe('insightsHub.tile.subscriptionsToCheck({"count":1})');
    }
    // The removed list could not be read: whether any were removed is unknown.
    state.subscriptions = { ...loaded, subscriptions: [], removedKnown: false };
    expect(renderHook(useSubscriptionsTopic).result.current.emptyText).toBeUndefined();
    // The server could not read it, and there is too little history now: still not "none".
    state.subscriptions = {
      ...loaded,
      subscriptions: [],
      removedKnown: false,
      removedFailed: true,
      hasHistory: false,
    };
    expect(renderHook(useSubscriptionsTopic).result.current.emptyText).toBeUndefined();
    // Not enough history any more (old transactions deleted), but rows were found before: they
    // and their Restore stay on the page.
    for (const rows of [
      { subscriptions: [], removed: [{ id: 'r1', status: 'dismissed' }] },
      {
        subscriptions: [
          {
            estimated_amount: 10,
            frequency: 'monthly',
            currency: 'EUR',
            status: 'unused',
            last_seen_at: sixtyDaysAgo,
          },
        ],
        removed: [],
      },
    ]) {
      state.subscriptions = { ...loaded, ...rows, hasHistory: false };
      expect(renderHook(useSubscriptionsTopic).result.current.emptyText).toBeUndefined();
    }
    // The list could not be read at all.
    state.subscriptions = {
      ...loaded,
      subscriptions: [],
      hasHistory: false,
      error: new Error('x'),
    };
    expect(renderHook(useSubscriptionsTopic).result.current.emptyText).toBeUndefined();
  });

  it('digest: none yet says when it appears; a change that is not a number gives no value', () => {
    state.digest = { digest: null, isLoading: false };
    expect(renderHook(useDigestTopic).result.current.emptyText).toBe('insightsHub.tile.digestNone');
    state.digest = {
      digest: { total_spending: 300, currency: 'EUR', spending_change_pct: Number.NaN },
      isLoading: false,
    };
    expect(value(useDigestTopic)).toBeUndefined();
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
