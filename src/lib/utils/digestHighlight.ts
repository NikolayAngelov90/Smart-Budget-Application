/**
 * The one sentence a weekly digest highlights, from the digest's own numbers, in the
 * reader's language. (The stored English sentence stays in the database, unused: the
 * column is required.)
 *
 * It says only what the digest knows: no percentage against a week without any
 * spending, and no number of categories, because a digest keeps the top three.
 */
import type { SupportedLocale } from '@/i18n/config';
import { categoryName } from '@/lib/categories/categoryName';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { WeeklyDigest } from '@/types/database.types';

/** A change worth mentioning, in percent. */
const NOTABLE = 15;

export function digestHighlight(
  digest: Pick<
    WeeklyDigest,
    | 'total_spending'
    | 'previous_week_spending'
    | 'spending_change_pct'
    | 'top_categories'
    | 'currency'
  >,
  /** useTranslations('digest') */
  t: (key: string, values?: Record<string, string | number>) => string,
  locale: SupportedLocale
): string {
  // "No category" is nothing to look at: then the sentence names none.
  const first = digest.top_categories[0];
  const top = first?.name === null ? undefined : first;
  const category = top ? categoryName(top, locale) : '';
  const change = digest.previous_week_spending > 0 ? digest.spending_change_pct : 0;
  const percent = Math.round(Math.abs(change));

  if (change > NOTABLE && top) return t('highlightUp', { percent, category });
  if (change < -NOTABLE) return t('highlightDown', { percent });
  if (top && top.total > digest.total_spending / 2) return t('highlightOne', { category });
  return t('highlightTotal', {
    amount: formatAmount(digest.total_spending, digest.currency, locale),
  });
}
