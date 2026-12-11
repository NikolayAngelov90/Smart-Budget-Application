/**
 * The sentences of the household insights, in the reader's language and currency. The
 * engine (householdInsightEngine.ts) gives the facts.
 *
 * The two months are compared over the SAME DAYS, and the text says so: "than last
 * month" alone would promise a whole month.
 */
import type { SupportedLocale } from '@/i18n/config';
import { categoryName } from '@/lib/categories/categoryName';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { HouseholdInsight } from '@/types/database.types';

export function householdInsightText(
  { type, metadata: m }: HouseholdInsight,
  /** useTranslations('householdInsights') */
  t: (key: string, values?: Record<string, string | number>) => string,
  currency: string,
  locale: SupportedLocale
): { title: string; description: string } {
  const change = m.percent_change ?? 0;
  const values = {
    percent: Math.abs(change),
    current: formatAmount(m.current_amount ?? 0, currency, locale),
    previous: formatAmount(m.previous_amount ?? 0, currency, locale),
  };
  if (type === 'household_spend_change' || !m.category_name) {
    return {
      title: t(change > 0 ? 'spendHigherTitle' : 'spendLowerTitle', values),
      description: t('spendDesc', values),
    };
  }
  const category = categoryName(
    { category_name: m.category_name, category_key: m.category_key },
    locale
  );
  return {
    title: t(change > 0 ? 'categoryMoreTitle' : 'categoryLessTitle', { ...values, category }),
    description: t(change > 0 ? 'categoryMoreDesc' : 'categoryLessDesc', values),
  };
}
