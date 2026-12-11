/**
 * Household Insight Engine
 * Story 13.10: Household-Level AI Insights
 *
 * Pure, deterministic functions (no DB, no external AI) that turn aggregate household
 * spending totals into household-framed insights ("Your household spent 20% more on
 * Groceries this month"). The inputs are membership-gated aggregates that already exclude
 * private categories (household_category_period_totals), so the engine structurally cannot
 * leak any member's private data.
 *
 * Coaching tone is mandatory: encouraging, never shaming.
 */

import { formatAmount } from '@/lib/utils/formatAmount';
import type { HouseholdPeriodTotal, HouseholdInsight } from '@/types/database.types';
import { ENGLISH_SERVER_COPY } from '@/i18n/config';
import { categoryName } from '@/lib/categories/categoryName';

export interface HouseholdInsightInput {
  /** ISO 4217 currency code used to format amounts (the viewer's preference). */
  currency: string;
  /** Per-category totals for the current month window. */
  current: HouseholdPeriodTotal[];
  /** Per-category totals for the previous month window. */
  previous: HouseholdPeriodTotal[];
  /** Per-category totals for everything BEFORE the previous window (see comparableIds). */
  earlier: HouseholdPeriodTotal[];
}

/** Previous-period total must be at least this to compute a meaningful % change. */
const BASELINE_FLOOR = 20;
/** Minimum absolute % change before an insight is worth surfacing. */
const THRESHOLD_PCT = 15;
/** Max per-category insights. */
const MAX_CATEGORY_INSIGHTS = 3;

function sum(totals: HouseholdPeriodTotal[]): number {
  return totals.reduce((acc, t) => acc + Number(t.total), 0);
}

/**
 * The categories whose two months can be compared fairly.
 *
 * The totals count only spending saved while a category was shared. For one shared
 * halfway through last month, last month's total is a part of what was spent, and
 * the comparison would report a rise that never happened. The household cannot see
 * when the sharing began, but shared spending from before last month proves that it
 * began earlier. Without that proof, nothing is claimed.
 */
function comparableIds(earlier: HouseholdPeriodTotal[]): Set<string> {
  return new Set(earlier.filter((e) => Number(e.total) > 0).map((e) => e.category_id));
}

/**
 * Per-category insights: shared categories whose household spend changed ≥ THRESHOLD_PCT
 * vs last month (with a baseline floor to avoid noise). Largest swing first, capped.
 */
export function detectHouseholdCategoryChanges(input: HouseholdInsightInput): HouseholdInsight[] {
  const { currency, current, previous, earlier } = input;
  const prevById = new Map(previous.map((p) => [p.category_id, Number(p.total)]));
  const comparable = comparableIds(earlier);

  const changes = current
    .filter((c) => comparable.has(c.category_id))
    .map((c) => {
      const cur = Number(c.total);
      const prev = prevById.get(c.category_id) ?? 0;
      const pct = prev >= BASELINE_FLOOR ? ((cur - prev) / prev) * 100 : 0;
      return { id: c.category_id, category: c, cur, prev, pct };
    })
    .filter((c) => c.prev >= BASELINE_FLOOR && Math.abs(c.pct) >= THRESHOLD_PCT)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, MAX_CATEGORY_INSIGHTS);

  return changes.map(({ id, category, cur, prev, pct }) => {
    const name = categoryName(category, ENGLISH_SERVER_COPY);
    const rounded = Math.round(Math.abs(pct));
    const direction = pct > 0 ? 'more' : 'less';
    const tail =
      pct > 0
        ? 'Worth a quick chat as a household about whether that fits the plan — no judgement!'
        : "Nice — that's less than last month. Keep it up!";
    return {
      type: 'household_category_change' as const,
      title: `Your household spent ${rounded}% ${direction} on ${name} this month`,
      description: `Your household spent ${formatAmount(Math.round(cur), currency, ENGLISH_SERVER_COPY)} on ${name} this month — about ${rounded}% ${direction} than last month (${formatAmount(Math.round(prev), currency, ENGLISH_SERVER_COPY)}). ${tail}`,
      metadata: {
        category_id: id,
        category_name: category.category_name,
        category_key: category.category_key,
        current_amount: Math.round(cur),
        previous_amount: Math.round(prev),
        percent_change: Math.round(pct),
      },
    } satisfies HouseholdInsight;
  });
}

/**
 * Overall household shared-spend change vs last month (single insight when meaningful).
 * It names the household's whole shared spending, so one category that cannot be
 * compared is enough to leave it out.
 */
export function detectHouseholdSpendChange(input: HouseholdInsightInput): HouseholdInsight[] {
  const { currency, current, previous, earlier } = input;
  const comparable = comparableIds(earlier);
  const spentIn = [...current, ...previous].filter((t) => Number(t.total) > 0);
  if (spentIn.some((t) => !comparable.has(t.category_id))) return [];

  const cur = sum(current);
  const prev = sum(previous);
  if (prev < BASELINE_FLOOR) return [];

  const pct = ((cur - prev) / prev) * 100;
  if (Math.abs(pct) < THRESHOLD_PCT) return [];

  const rounded = Math.round(Math.abs(pct));
  const direction = pct > 0 ? 'higher' : 'lower';
  return [
    {
      type: 'household_spend_change' as const,
      title: `Your household's shared spending is ${rounded}% ${direction} than last month`,
      description: `Your household's shared spending so far this month is ${formatAmount(Math.round(cur), currency, ENGLISH_SERVER_COPY)} — about ${rounded}% ${direction} than last month (${formatAmount(Math.round(prev), currency, ENGLISH_SERVER_COPY)}).`,
      metadata: {
        current_amount: Math.round(cur),
        previous_amount: Math.round(prev),
        percent_change: Math.round(pct),
      },
    } satisfies HouseholdInsight,
  ];
}

/**
 * Composes all household insight detectors. Overall spend change first, then the biggest
 * per-category swings. Deterministic and side-effect free.
 */
export function generateHouseholdInsights(input: HouseholdInsightInput): HouseholdInsight[] {
  return [...detectHouseholdSpendChange(input), ...detectHouseholdCategoryChanges(input)];
}
