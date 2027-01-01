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
 * - a feature still locked by progressive disclosure (15-7) is "not yet", with its unlock
 *   condition: its component renders nothing while locked, so its page would be blank.
 * A topic with no data and no "not yet" condition has a state message instead (`emptyText`),
 * shown on the hub and on its page, so no page is ever blank.
 */

import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { formatCurrency, intlLocale } from '@/lib/utils/currency';
import { formatEstimate, formatPercent } from '@/lib/utils/formatAmount';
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
import { useFeatureDisclosure } from '@/lib/hooks/useFeatureDisclosure';
import { FEATURE_DISCLOSURE, type FeatureKey } from '@/lib/ai/disclosureCatalog';
import type { SubscriptionFrequency } from '@/types/database.types';
import { countsInTotals, needsChecking } from '@/lib/subscriptions/counting';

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
  /** No data and nothing to wait for: what the page says instead of its component. */
  emptyText?: string;
  /** The forecast topic's figure alone ("1358 €", no "~"): the whole month's expected expenses, what is
   *  already spent included. For the home tile, which says so in its own words. */
  estimate?: string;
  /** The categories topic's value in its parts, for a layout that puts them on two lines. */
  parts?: { category: string; amount: string };
  /**
   * The VALUE needs more history than the page does (trends: the chart works with a month or
   * two, its 3-month change needs 6 complete months): the hub says when the value appears, the
   * page still shows its component.
   */
  valueNotYet?: string;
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

/**
 * The 3-month change of expenses, in %: the last 3 COMPLETE months against the 3 before (the
 * current, unfinished month left out: it would read as falling spending for most of a month).
 * Null if unknowable: fewer than 6 complete months, or an earlier month with no expenses.
 */
export function threeMonthChange(
  months: { month: string; expenses: number }[],
  currentMonth: string
): number | null {
  const complete = months.filter((m) => m.month < currentMonth);
  if (complete.length < 6) return null;
  const before = complete.slice(-6, -3);
  if (before.some((m) => m.expenses <= 0)) return null;
  const sum = (xs: { expenses: number }[]) => xs.reduce((s, m) => s + m.expenses, 0);
  return ((sum(complete.slice(-3)) - sum(before)) / sum(before)) * 100;
}

/** yyyy-MM of a local date. */
export const monthKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * The costliest weekday of a month of daily totals: the weekday whose days add up to the most
 * ("Най-скъп ден: сряда" means Wednesdays, not one Wednesday). A date of that weekday, or null
 * with no spending.
 */
export function costliestWeekday(days: { date: string; total: number }[]): Date | null {
  const byWeekday = new Map<number, { total: number; date: Date }>();
  for (const day of days) {
    if (day.total <= 0) continue;
    const [y, m, d] = day.date.split('-').map(Number);
    const date = new Date(y!, m! - 1, d!);
    const entry = byWeekday.get(date.getDay()) ?? { total: 0, date };
    entry.total += day.total;
    byWeekday.set(date.getDay(), entry);
  }
  let best: { total: number; date: Date } | null = null;
  for (const entry of byWeekday.values()) if (!best || entry.total > best.total) best = entry;
  return best?.date ?? null;
}

/**
 * The monthly cost of the subscriptions that count (`countsInTotals`: active or kept, not
 * overdue), only when they share one currency; null otherwise.
 */
export function monthlySubscriptions(
  subscriptions: {
    status: string;
    currency: string;
    estimated_amount: number;
    frequency: SubscriptionFrequency;
    last_seen_at: string;
  }[],
  lastExpenseOn: string | null,
  now: Date = new Date()
): { count: number; amount: number; currency: string } | null {
  const active = subscriptions.filter((s) => countsInTotals(s, now, lastExpenseOn));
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
  /** A figure in an unknown currency is no figure (never the default currency). */
  const money = (amount: number, currency?: string): string | undefined =>
    currency ? formatCurrency(amount, locale, currency) : undefined;
  /**
   * An estimate ("~"), in whole units: "~1759 €", not "~1758,92 €", which would claim a
   * precision an estimate lacks (Niki, 2026-12-24; the approved wireframe).
   */
  const estimate = (amount: number, currency?: string): string | undefined =>
    formatEstimate(amount, currency, locale);
  const make = (
    id: InsightsTopicId,
    title: string,
    isLoading: boolean,
    value?: string,
    notYet?: string,
    emptyText?: string
  ): InsightsTopic => ({
    id,
    section: sectionOf(id),
    href: `/insights/${id}`,
    title,
    isLoading: notYet || emptyText ? false : isLoading,
    value,
    notYet,
    emptyText,
  });
  /** A feature still locked (15-7): its unlock condition, translated; undefined when unlocked. */
  const lockedUntil = (
    key: FeatureKey,
    isUnlocked: (k: FeatureKey) => boolean
  ): string | undefined => {
    if (isUnlocked(key)) return undefined;
    const { metric, value } = FEATURE_DISCLOSURE[key].requirement;
    return metric === 'days_active'
      ? t('hub.condition.days', { count: value })
      : t('hub.condition.transactions', { count: value });
  };
  return { t, locale, money, estimate, make, lockedUntil };
}

export function useCategoriesTopic(): InsightsTopic {
  const { t, money, make } = useTopicTools();
  const nameOf = useCategoryName();
  const { data, isLoading } = useSpendingByCategory();
  const title = t('hub.tile.categories');
  // No expenses, and none waiting for conversion either (waiting is not "none").
  if (data && data.total <= 0 && !(data.pendingCount ?? 0)) {
    return make('categories', title, false, undefined, t('hub.condition.firstSpending'));
  }
  const top = data?.categories?.length
    ? [...data.categories].sort((a, b) => b.total - a.total)[0]
    : undefined;
  const amount = top ? money(top.total, data?.baseCurrency) : undefined;
  const parts =
    top && amount && !(data?.pendingCount ?? 0)
      ? { category: nameOf(top, data!.categories), amount }
      : undefined;
  const value = parts ? t('hub.tile.categoriesValue', parts) : undefined;
  return { ...make('categories', title, isLoading, value), parts };
}

export function useForecastTopic(): InsightsTopic {
  const { t, estimate, make } = useTopicTools();
  const f = useBudgetForecast();
  const title = t('hub.tile.forecast');
  if (!f.isLoading && !f.error && !f.hasCurrentMonthData) {
    return make('forecast', title, false, undefined, t('hub.condition.firstSpending'));
  }
  // Before the 5th with nothing forecast yet (every category has little history): when it
  // will appear (F4). A category with no forecast yet counts at what was spent (Q2).
  const tooEarly =
    f.forecasts.length > 0 && f.forecasts.every((c) => c.no_forecast_reason === 'too_early');
  const amount =
    f.pendingCount > 0 || f.forecasts.length === 0 || tooEarly
      ? undefined
      : estimate(
          f.forecasts.reduce((s, c) => s + (c.projected_eom ?? c.spent_so_far), 0),
          f.baseCurrency
        );
  const value = amount
    ? t('hub.tile.forecastValue', { amount })
    : tooEarly && !f.pendingCount
      ? t('insightsHub.tile.forecastFromFifth')
      : undefined;
  return { ...make('forecast', title, f.isLoading, value), estimate: amount };
}

export function useMonthOverMonthTopic(): InsightsTopic {
  const { t, make } = useTopicTools();
  const { data, isLoading } = useMonthOverMonth();
  const value =
    data?.changes && !data.pendingCount
      ? t('insightsHub.tile.monthOverMonthValue', { count: data.changes.length })
      : undefined;
  return make('month-over-month', t('insightsHub.tile.monthOverMonth'), isLoading, value);
}

export function useHeatmapTopic(): InsightsTopic {
  const { t, locale, make, lockedUntil } = useTopicTools();
  const today = new Date();
  const h = useSpendingHeatmap(today.getFullYear(), today.getMonth() + 1);
  const { isUnlocked } = useFeatureDisclosure();
  const title = t('insightsHub.tile.heatmap');
  const locked = lockedUntil('heatmap', isUnlocked);
  if (locked) return make('heatmap', title, false, undefined, locked);
  if (!h.isLoading && !h.error && !h.hasEnoughData) {
    return make('heatmap', title, false, undefined, t('hub.condition.days', { count: 7 }));
  }
  const day = h.pendingCount > 0 ? null : costliestWeekday(h.data);
  const value = day
    ? t('insightsHub.tile.heatmapValue', {
        weekday: new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long' }).format(day),
      })
    : undefined;
  return make('heatmap', title, h.isLoading, value);
}

export function useTrendsTopic(): InsightsTopic {
  const { t, locale, make } = useTopicTools();
  // 7 months: the current, unfinished one is left out of the change, which needs 6 complete
  // months (6 had made the value impossible: it was always blank).
  const { data, isLoading } = useTrends(7);
  const change =
    data && !data.pendingCount ? threeMonthChange(data.months, monthKey(new Date())) : null;
  const value =
    change === null
      ? undefined
      : t('insightsHub.tile.trendsValue', {
          change: formatPercent(change, locale, { digits: 0, sign: true }),
        });
  // Not enough history for the change (not a pending conversion): the hub says when it appears.
  const valueNotYet =
    data && !data.pendingCount && change === null
      ? t('hub.condition.months', { count: 6 })
      : undefined;
  return { ...make('trends', t('insightsHub.tile.trends'), isLoading, value), valueNotYet };
}

export function useProjectionsTopic(): InsightsTopic {
  const { t, estimate, make, lockedUntil } = useTopicTools();
  const p = useAnnualizedProjections();
  const { isUnlocked } = useFeatureDisclosure();
  const title = t('insightsHub.tile.projections');
  const locked = lockedUntil('projections', isUnlocked);
  if (locked) return make('projections', title, false, undefined, locked);
  if (!p.isLoading && !p.error && !p.hasEnoughData) {
    return make('projections', title, false, undefined, t('hub.condition.months', { count: 1 }));
  }
  const amount =
    p.pendingCount > 0 || p.projections.length === 0
      ? undefined
      : estimate(
          p.projections.reduce((s, c) => s + c.annual_projection, 0),
          p.baseCurrency
        );
  const value = amount ? t('insightsHub.tile.projectionsValue', { amount }) : undefined;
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
    (best, m) =>
      m.predicted_amount > 0 && (!best || m.predicted_amount > best.predicted_amount) ? m : best,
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
  const { t, locale, make } = useTopicTools();
  const { view, isLoading } = useValuesSpending();
  const top = view?.hasPlan
    ? [...view.values].sort((a, b) => b.percentage - a.percentage)[0]
    : undefined;
  const value = !view
    ? undefined
    : !view.hasPlan
      ? t('insightsHub.tile.valuesEmpty')
      : top
        ? t('insightsHub.tile.valuesValue', {
            value: top.name,
            percent: formatPercent(top.percentage, locale, { digits: 0 }),
          })
        : undefined;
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
  const none = !isLoading && !plan && !canGenerate ? t('insightsHub.tile.recoveryNone') : undefined;
  return make('recovery', t('insightsHub.tile.recovery'), isLoading, value, undefined, none);
}

export function useSubscriptionsTopic(): InsightsTopic {
  const { t, money, make, lockedUntil } = useTopicTools();
  const {
    subscriptions,
    removed,
    removedKnown,
    removedFailed,
    hasHistory,
    isLoading,
    error,
    lastExpenseOn,
  } = useSubscriptions();
  const { isUnlocked } = useFeatureDisclosure();
  const title = t('insightsHub.tile.subscriptions');
  const locked = lockedUntil('subscriptions', isUnlocked);
  if (locked) return make('subscriptions', title, false, undefined, locked);
  const monthly = monthlySubscriptions(subscriptions, lastExpenseOn);
  const amount = monthly ? money(monthly.amount, monthly.currency) : undefined;
  // Every one removed: the tile says so, and the page still shows the list, whose "Removed"
  // part has Restore (an `emptyText` would replace the list on the page).
  const allRemoved = subscriptions.length === 0 && removed.length > 0;
  // Listed, but none counts: all are possibly unused or overdue, so the tile says how many
  // there are to check (Niki, 2026-12-25) rather than no figure.
  const now = new Date();
  const counting = subscriptions.filter((s) => countsInTotals(s, now, lastExpenseOn)).length;
  const toCheck = subscriptions.filter((s) => needsChecking(s, now, lastExpenseOn)).length;
  const value =
    monthly && amount
      ? t('insightsHub.tile.subscriptionsValue', { count: monthly.count, amount })
      : allRemoved
        ? t('insightsHub.tile.subscriptionsAllRemoved')
        : counting === 0 && toCheck > 0
          ? t('insightsHub.tile.subscriptionsToCheck', { count: toCheck })
          : undefined;
  // "None found yet" only when nothing is listed and nothing removed (an emptyText replaces the
  // list on the page, so it must never hide a row or a Restore), and only when that is known:
  // the removed list was read, or there is not enough history for any to have been found (but
  // not when the server said it could not read that list: then the page says so, with Retry).
  // Listed ones that are possibly unused or overdue are not "none": the tile counts them above.
  const nothing = subscriptions.length === 0 && removed.length === 0;
  const none =
    !isLoading && !error && nothing && !removedFailed && (removedKnown || !hasHistory)
      ? t('insightsHub.tile.subscriptionsNone')
      : undefined;
  return make('subscriptions', title, isLoading, value, undefined, none);
}

export function useDigestTopic(): InsightsTopic {
  const { t, locale, money, make } = useTopicTools();
  const { digest, isLoading } = useWeeklyDigest();
  const amount = digest ? money(digest.total_spending, digest.currency) : undefined;
  const value =
    digest && amount && Number.isFinite(digest.spending_change_pct)
      ? t('insightsHub.tile.digestValue', {
          amount,
          change: formatPercent(digest.spending_change_pct, locale, { digits: 0, sign: true }),
        })
      : undefined;
  const none = !isLoading && !digest ? t('insightsHub.tile.digestNone') : undefined;
  return make('digest', t('insightsHub.tile.digest'), isLoading, value, undefined, none);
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
