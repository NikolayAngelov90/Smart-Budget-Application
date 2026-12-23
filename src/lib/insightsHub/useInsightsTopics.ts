'use client';

/**
 * The Анализи hub's topics (17-4): for each, its page, its title, its one live value, and
 * whether it has data yet (D4). The hub and each topic's page read the same hook, so a page
 * whose topic has no data says what the hub says ("Ще се появи след …"). One hook per topic: a
 * topic's page fetches only its own data; the hub calls all eleven.
 *
 * The values come from the hooks the topic components already use, so a page opened from the
 * hub finds its data in the cache. Rules from the degradation policy (docs/api-conventions.md):
 * - a figure with amounts still waiting for conversion shows NO value (a partial sum would
 *   read as the whole), and the topic stays a link;
 * - an unknowable value is not zero: no value, rather than 0;
 * - subscriptions are only summed when they share one currency (no arithmetic on original
 *   amounts across currencies).
 * A state with no approved text yet shows the title alone (listed in the 17-4 story).
 */

import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { formatCurrency, intlLocale } from '@/lib/utils/currency';
import { formatPercent } from '@/lib/utils/formatAmount';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { useSpendingByCategory } from '@/lib/hooks/useSpendingByCategory';
import { useBudgetForecast } from '@/lib/hooks/useBudgetForecast';
import { useMonthOverMonth } from '@/lib/hooks/useMonthOverMonth';
import { useSpendingHeatmap } from '@/lib/hooks/useSpendingHeatmap';
import { useTrends } from '@/lib/hooks/useTrends';
import { useAnnualizedProjections } from '@/lib/hooks/useAnnualizedProjections';
import { useSeasonalAwareness } from '@/lib/hooks/useSeasonalAwareness';
import { useValuesSpending } from '@/lib/hooks/useValuesSpending';
import { useRecoveryPlan } from '@/lib/hooks/useRecoveryPlan';
import { useSubscriptions } from '@/lib/hooks/useSubscriptions';
import { useWeeklyDigest } from '@/lib/hooks/useWeeklyDigest';
import type { SubscriptionFrequency } from '@/types/database.types';

export type InsightsSection = 'thisMonth' | 'overTime' | 'plans' | 'digest';

export type InsightsTopicId =
  | 'categories'
  | 'forecast'
  | 'month-over-month'
  | 'heatmap'
  | 'trends'
  | 'projections'
  | 'seasonal'
  | 'values'
  | 'recovery'
  | 'subscriptions'
  | 'digest';

export interface InsightsTopic {
  id: InsightsTopicId;
  section: InsightsSection;
  href: string;
  title: string;
  value?: string;
  isLoading: boolean;
  /** No data yet (D4): the condition, translated ("7 дни с данни"). */
  notYet?: string;
}

/** The sections of the hub and their topics, in order (spec section 3, the Анализи hub). */
export const SECTIONS: { section: InsightsSection; topics: InsightsTopicId[] }[] = [
  { section: 'thisMonth', topics: ['categories', 'forecast', 'month-over-month', 'heatmap'] },
  { section: 'overTime', topics: ['trends', 'projections', 'seasonal'] },
  { section: 'plans', topics: ['values', 'recovery', 'subscriptions'] },
  { section: 'digest', topics: ['digest'] },
];

const sectionOf = (id: InsightsTopicId): InsightsSection =>
  SECTIONS.find((s) => s.topics.includes(id))!.section;

const MONTHLY: Record<SubscriptionFrequency, number> = {
  weekly: 52 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  annual: 1 / 12,
};

/** The 3-month change of expenses, in %: the last 3 months against the 3 before. Null if unknowable. */
export function threeMonthChange(months: { expenses: number }[]): number | null {
  if (months.length < 6) return null;
  const sum = (xs: { expenses: number }[]) => xs.reduce((s, m) => s + m.expenses, 0);
  const before = sum(months.slice(-6, -3));
  if (before <= 0) return null;
  return ((sum(months.slice(-3)) - before) / before) * 100;
}

/** The date of the costliest day of a month of daily totals (local); null with no spending. */
export function costliestDay(days: { date: string; total: number }[]): Date | null {
  const top = days.reduce<{ date: string; total: number } | null>(
    (best, d) => (d.total > 0 && (!best || d.total > best.total) ? d : best),
    null
  );
  if (!top) return null;
  const [y, m, d] = top.date.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** The monthly cost of subscriptions, only when they share one currency; null otherwise. */
export function monthlySubscriptions(
  subscriptions: {
    status: string;
    currency: string;
    estimated_amount: number;
    frequency: SubscriptionFrequency;
  }[]
): { count: number; amount: number; currency: string } | null {
  const active = subscriptions.filter((s) => s.status === 'active' || s.status === 'kept');
  const currencies = new Set(active.map((s) => s.currency));
  if (active.length === 0 || currencies.size !== 1) return null;
  return {
    count: active.length,
    amount: active.reduce((sum, s) => sum + s.estimated_amount * MONTHLY[s.frequency], 0),
    currency: [...currencies][0]!,
  };
}

/** The shared parts of every topic hook. */
function useTopicTools() {
  const t = useTranslations();
  const locale = useAppLocale();
  const money = (amount: number, currency?: string) =>
    formatCurrency(amount, locale, currency || undefined);
  const make = (
    id: InsightsTopicId,
    title: string,
    isLoading: boolean,
    value?: string,
    notYet?: string
  ): InsightsTopic => ({
    id,
    section: sectionOf(id),
    href: `/insights/${id}`,
    title,
    isLoading: notYet ? false : isLoading,
    value,
    notYet,
  });
  return { t, locale, money, make };
}

export function useCategoriesTopic(): InsightsTopic {
  const { t, money, make } = useTopicTools();
  const nameOf = useCategoryName();
  const { data, isLoading } = useSpendingByCategory();
  const title = t('hub.tile.categories');
  if (data && data.total <= 0) {
    return make('categories', title, false, undefined, t('hub.condition.firstSpending'));
  }
  const top = data?.categories?.length
    ? [...data.categories].sort((a, b) => b.total - a.total)[0]
    : undefined;
  const value =
    top && !(data?.pendingCount ?? 0)
      ? t('hub.tile.categoriesValue', {
          category: nameOf(top, data!.categories),
          amount: money(top.total, data!.baseCurrency),
        })
      : undefined;
  return make('categories', title, isLoading, value);
}

export function useForecastTopic(): InsightsTopic {
  const { t, money, make } = useTopicTools();
  const f = useBudgetForecast();
  const title = t('hub.tile.forecast');
  if (!f.isLoading && !f.error && !f.hasCurrentMonthData) {
    return make('forecast', title, false, undefined, t('hub.condition.firstSpending'));
  }
  const value =
    f.pendingCount > 0 || f.forecasts.length === 0
      ? undefined
      : t('hub.tile.forecastValue', {
          amount: money(
            f.forecasts.reduce((s, c) => s + c.projected_eom, 0),
            f.baseCurrency
          ),
        });
  return make('forecast', title, f.isLoading, value);
}

export function useMonthOverMonthTopic(): InsightsTopic {
  const { t, make } = useTopicTools();
  const { data, isLoading } = useMonthOverMonth();
  const value = data?.changes
    ? t('insightsHub.tile.monthOverMonthValue', { count: data.changes.length })
    : undefined;
  return make('month-over-month', t('insightsHub.tile.monthOverMonth'), isLoading, value);
}

export function useHeatmapTopic(): InsightsTopic {
  const { t, locale, make } = useTopicTools();
  const today = new Date();
  const h = useSpendingHeatmap(today.getFullYear(), today.getMonth() + 1);
  const title = t('insightsHub.tile.heatmap');
  if (!h.isLoading && !h.error && !h.hasEnoughData) {
    return make('heatmap', title, false, undefined, t('hub.condition.days', { count: 7 }));
  }
  const day = h.pendingCount > 0 ? null : costliestDay(h.data);
  const value = day
    ? t('insightsHub.tile.heatmapValue', {
        weekday: new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long' }).format(day),
      })
    : undefined;
  return make('heatmap', title, h.isLoading, value);
}

export function useTrendsTopic(): InsightsTopic {
  const { t, locale, make } = useTopicTools();
  const { data, isLoading } = useTrends(6);
  const change = data && !data.pendingCount ? threeMonthChange(data.months) : null;
  const value =
    change === null
      ? undefined
      : t('insightsHub.tile.trendsValue', {
          change: formatPercent(change, locale, { digits: 0, sign: true }),
        });
  return make('trends', t('insightsHub.tile.trends'), isLoading, value);
}

export function useProjectionsTopic(): InsightsTopic {
  const { t, money, make } = useTopicTools();
  const p = useAnnualizedProjections();
  const title = t('insightsHub.tile.projections');
  if (!p.isLoading && !p.error && !p.hasEnoughData) {
    return make('projections', title, false, undefined, t('hub.condition.months', { count: 1 }));
  }
  const value =
    p.pendingCount > 0 || p.projections.length === 0
      ? undefined
      : t('insightsHub.tile.projectionsValue', {
          amount: money(
            p.projections.reduce((s, c) => s + c.annual_projection, 0),
            p.baseCurrency
          ),
        });
  return make('projections', title, p.isLoading, value);
}

export function useSeasonalTopic(): InsightsTopic {
  const { t, locale, make } = useTopicTools();
  const s = useSeasonalAwareness();
  const title = t('insightsHub.tile.seasonal');
  if (!s.isLoading && !s.error && !s.hasEnoughData) {
    return make('seasonal', title, false, undefined, t('hub.condition.months', { count: 6 }));
  }
  const top = s.timeline.reduce<(typeof s.timeline)[number] | null>(
    (best, m) => (!best || m.predicted_amount > best.predicted_amount ? m : best),
    null
  );
  const value =
    top && s.pendingCount === 0
      ? t('insightsHub.tile.seasonalValue', {
          month: new Intl.DateTimeFormat(intlLocale(locale), { month: 'long' }).format(
            new Date(2000, top.month_index - 1, 1)
          ),
        })
      : undefined;
  return make('seasonal', title, s.isLoading, value);
}

export function useValuesTopic(): InsightsTopic {
  const { t, make } = useTopicTools();
  const { view, isLoading } = useValuesSpending();
  // A value for a plan that exists has no approved text yet: the title alone.
  const value = view && !view.hasPlan ? t('insightsHub.tile.valuesEmpty') : undefined;
  return make('values', t('insightsHub.tile.values'), isLoading, value);
}

export function useRecoveryTopic(): InsightsTopic {
  const { t, make } = useTopicTools();
  const { plan, canGenerate, isLoading } = useRecoveryPlan();
  const value = plan
    ? t('insightsHub.tile.recoveryDay', { day: Math.min(30, plan.days_elapsed + 1) })
    : canGenerate
      ? t('insightsHub.tile.recoveryAvailable')
      : undefined;
  return make('recovery', t('insightsHub.tile.recovery'), isLoading, value);
}

export function useSubscriptionsTopic(): InsightsTopic {
  const { t, money, make } = useTopicTools();
  const { subscriptions, isLoading } = useSubscriptions();
  const monthly = monthlySubscriptions(subscriptions);
  const value = monthly
    ? t('insightsHub.tile.subscriptionsValue', {
        count: monthly.count,
        amount: money(monthly.amount, monthly.currency),
      })
    : undefined;
  return make('subscriptions', t('insightsHub.tile.subscriptions'), isLoading, value);
}

export function useDigestTopic(): InsightsTopic {
  const { t, locale, money, make } = useTopicTools();
  const { digest, isLoading } = useWeeklyDigest();
  const value = digest
    ? t('insightsHub.tile.digestValue', {
        amount: money(digest.total_spending, digest.currency),
        change: formatPercent(digest.spending_change_pct, locale, { digits: 0, sign: true }),
      })
    : undefined;
  return make('digest', t('insightsHub.tile.digest'), isLoading, value);
}

/** Every topic, in the hub's order. */
export function useInsightsTopics(): InsightsTopic[] {
  const topics: Record<InsightsTopicId, InsightsTopic> = {
    categories: useCategoriesTopic(),
    forecast: useForecastTopic(),
    'month-over-month': useMonthOverMonthTopic(),
    heatmap: useHeatmapTopic(),
    trends: useTrendsTopic(),
    projections: useProjectionsTopic(),
    seasonal: useSeasonalTopic(),
    values: useValuesTopic(),
    recovery: useRecoveryTopic(),
    subscriptions: useSubscriptionsTopic(),
    digest: useDigestTopic(),
  };
  return SECTIONS.flatMap((s) => s.topics.map((id) => topics[id]));
}
