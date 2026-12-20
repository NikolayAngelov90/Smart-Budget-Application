/**
 * The sentences of the household insights, in the reader's language. The engine
 * (householdInsightEngine.ts) gives the facts, and the currency its amounts are in.
 *
 * The two months are compared over the SAME DAYS, and the text says so: "than last
 * month" alone would promise a whole month.
 */
import type { SupportedLocale } from '@/i18n/config';
import { categoryName } from '@/lib/categories/categoryName';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { HouseholdInsight } from '@/types/database.types';

const named = ({ category_name, category_key, isOwn }: HouseholdInsight['metadata']) =>
  category_name ? { category_name, category_key, isOwn } : null;

export function householdInsightText(
  { type, metadata: m }: HouseholdInsight,
  /** useTranslations('householdInsights') */
  t: (key: string, values?: Record<string, string | number>) => string,
  currency: string,
  locale: SupportedLocale,
  /** The insights it is shown next to: two members can each share a category called Dining. */
  among: readonly HouseholdInsight[] = []
): { title: string; description: string } {
  const change = m.percent_change ?? 0;
  const values = {
    percent: Math.abs(change),
    current: formatAmount(m.current_amount ?? 0, currency, locale),
    previous: formatAmount(m.previous_amount ?? 0, currency, locale),
  };
  const own = named(m);
  if (type === 'household_spend_change' || !own) {
    return {
      title: t(change > 0 ? 'spendHigherTitle' : 'spendLowerTitle', values),
      description: t('spendDesc', values),
    };
  }
  const category = categoryName(
    own,
    locale,
    among.flatMap((i) => named(i.metadata) ?? [])
  );
  return {
    title: t(change > 0 ? 'categoryMoreTitle' : 'categoryLessTitle', { ...values, category }),
    description: t(change > 0 ? 'categoryMoreDesc' : 'categoryLessDesc', values),
  };
}
