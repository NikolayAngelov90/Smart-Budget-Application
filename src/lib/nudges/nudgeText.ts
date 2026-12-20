/**
 * The text of a spending nudge: ONE mapping, used by the banner in the app
 * (useTranslations) and by the push (src/lib/push/pushText.ts, in the recipient's
 * stored language), so the two can never say different things. Client-safe.
 *
 * The text is honest about what it compares with: the person's own budget, or
 * what they usually spend. Coaching tone, never shaming.
 */

import type { SupportedLocale } from '@/i18n/config';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { NudgePayload } from '@/types/database.types';
import { categoryName } from '@/lib/categories/categoryName';

/** A translator for the `smartNudge` messages. */
export type NudgeTranslator = (key: string, values?: Record<string, string | number>) => string;

const TITLES = {
  approaching: { explicit: 'nearTitle', historical_average: 'nearTitle' },
  exceeded: { explicit: 'overBudgetTitle', historical_average: 'overUsualTitle' },
} as const;

const BODIES = {
  approaching: { explicit: 'nearBudgetBody', historical_average: 'nearUsualBody' },
  exceeded: { explicit: 'overBudgetBody', historical_average: 'overUsualBody' },
} as const;

export function nudgeText(
  nudge: NudgePayload,
  t: NudgeTranslator,
  locale: SupportedLocale
): { title: string; body: string } {
  const values = {
    category: categoryName(nudge, locale),
    percent: nudge.pctOfAvg,
    spent: formatAmount(nudge.currentMonthTotal, nudge.currency, locale),
    baseline: formatAmount(nudge.historicalAvg, nudge.currency, locale),
  };
  const sentences = [t(BODIES[nudge.severity][nudge.budgetSource], values)];
  // T10: the total misses these, and a push has no screen around it to say so.
  if (nudge.pendingCount > 0) sentences.push(t('notYetConverted', { count: nudge.pendingCount }));
  if (nudge.affectedGoalName) sentences.push(t('goalHint', { goal: nudge.affectedGoalName }));
  return {
    title: t(TITLES[nudge.severity][nudge.budgetSource], values),
    body: sentences.join(' '),
  };
}
