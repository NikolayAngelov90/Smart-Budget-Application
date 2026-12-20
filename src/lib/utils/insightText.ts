/**
 * Localised insight copy — DW-3.
 *
 * This used to be a closure inside `AIInsightCard`, which is why
 * `InsightDetailModal` could not reuse it and fell back to rendering the RAW
 * stored `insight.title` / `insight.description`. Those columns hold ENGLISH
 * written at generation time, so the Bulgarian UI switched languages the moment
 * you opened an insight.
 *
 * One implementation, both surfaces. The stored columns remain the fallback for
 * an insight whose metadata is missing — they are a backstop, not the source of
 * truth for display.
 */

import type { Insight, InsightMetadata } from '@/types/database.types';
import { formatCurrency } from '@/lib/utils/currency';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import type { SupportedLocale } from '@/i18n/config';
import { categoryName as shownName } from '@/lib/categories/categoryName';

/** The `next-intl` translator for the `insights` namespace. */
type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface LocalizedInsightText {
  title: string;
  description: string;
}

/**
 * The currency an insight's amounts are in: the one it was made in, not the person's
 * setting, which may have changed since. One without it was made before they carried
 * it, when every person's base currency was EUR (production, read 2026-12-20: 0
 * currency changes ever), so EUR is a fact about it and not a guess.
 */
export function insightCurrency(insight: Pick<Insight, 'metadata'>): string {
  return (insight.metadata as InsightMetadata | null)?.currency ?? DEFAULT_CURRENCY;
}

export function getLocalizedInsightText(
  insight: Insight,
  t: Translate,
  locale: SupportedLocale
): LocalizedInsightText {
  const meta = insight.metadata as InsightMetadata | null;
  const categoryName = meta?.category_name
    ? shownName({ category_name: meta.category_name, category_key: meta.category_key }, locale)
    : '';
  const fmt = (amount?: number) => formatCurrency(amount ?? 0, locale, insightCurrency(insight));

  switch (insight.type) {
    case 'spending_increase': {
      if (
        meta?.percent_change != null &&
        meta?.current_amount != null &&
        meta?.previous_amount != null
      ) {
        return {
          title: t('spending_increase_title', {
            categoryName,
            percent: Math.round(meta.percent_change),
          }),
          description: t('spending_increase_desc', {
            categoryName,
            percent: Math.round(meta.percent_change),
            currentAmount: fmt(meta.current_amount),
            previousAmount: fmt(meta.previous_amount),
          }),
        };
      }
      break;
    }
    case 'budget_recommendation': {
      if (meta?.recommended_budget != null && meta?.three_month_average != null) {
        return {
          title: t('budget_recommendation_title', {
            budget: fmt(meta.recommended_budget),
            categoryName,
          }),
          description: t('budget_recommendation_desc', {
            average: fmt(meta.three_month_average),
            budget: fmt(meta.recommended_budget),
            categoryName,
          }),
        };
      }
      break;
    }
    case 'unusual_expense': {
      if (meta?.transaction_amount != null && meta?.category_average != null) {
        return {
          title: t('unusual_expense_title', {
            categoryName,
            amount: fmt(meta.transaction_amount),
          }),
          description: t('unusual_expense_desc', {
            categoryName,
            amount: fmt(meta.transaction_amount),
            typical: fmt(meta.category_average),
          }),
        };
      }
      break;
    }
    case 'positive_reinforcement': {
      if (meta?.percent_under_budget != null && meta?.savings_amount != null) {
        return {
          title: t('positive_reinforcement_title', { categoryName }),
          description: t('positive_reinforcement_desc', {
            categoryName,
            percent: Math.round(meta.percent_under_budget),
            savings: fmt(meta.savings_amount),
          }),
        };
      }
      break;
    }
    case 'spending_anomaly': {
      if (
        meta?.percent_above_baseline != null &&
        meta?.current_amount != null &&
        meta?.two_month_average != null
      ) {
        return {
          title: t('spending_anomaly_title', {
            categoryName,
            percent: Math.round(meta.percent_above_baseline),
          }),
          description: t('spending_anomaly_desc', {
            amount: fmt(meta.current_amount),
            average: fmt(meta.two_month_average),
          }),
        };
      }
      break;
    }
    case 'new_high_spend_category': {
      if (meta?.current_amount != null) {
        return {
          title: t('new_high_spend_category_title', { categoryName }),
          description: t('new_high_spend_category_desc', { amount: fmt(meta.current_amount) }),
        };
      }
      break;
    }
    default:
      // A new type of insight without a sentence here does not compile: it would be
      // shown in the stored English.
      insight.type satisfies never;
  }
  // Fallback to stored values if metadata is missing
  return { title: insight.title ?? '', description: insight.description ?? '' };
}
