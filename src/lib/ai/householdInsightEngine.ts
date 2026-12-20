/**
 * Household Insight Engine
 * Story 13.10: Household-Level AI Insights
 *
 * Pure, deterministic functions (no DB, no external AI) that turn aggregate household
 * spending totals into household-framed insights. They are FACTS: the sentences are in
 * householdInsightText.ts, in the reader's language.
 *
 * The inputs are membership-gated aggregates that already exclude private categories
 * (household_category_period_totals), so the engine structurally cannot leak any
 * member's private data.
 *
 * Coaching tone is mandatory in the texts: encouraging, never shaming.
 */

import type { HouseholdPeriodTotal, HouseholdInsight } from '@/types/database.types';

export interface HouseholdInsightInput {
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
  // One still waiting for its rate proves it as well as a counted one.
  const spentIn = (e: HouseholdPeriodTotal) => Number(e.total) > 0 || Number(e.pending_count) > 0;
  return new Set(earlier.filter(spentIn).map((e) => e.category_id));
}

/** The categories where a month is not known yet: an amount in it waits for its rate. */
function waitingIds({ current, previous }: HouseholdInsightInput): Set<string> {
  return new Set(
    [...current, ...previous].filter((t) => Number(t.pending_count) > 0).map((t) => t.category_id)
  );
}

/**
 * Per-category insights: shared categories whose household spend changed ≥ THRESHOLD_PCT
 * vs last month (with a baseline floor to avoid noise). Largest swing first, capped.
 */
export function detectHouseholdCategoryChanges(input: HouseholdInsightInput): HouseholdInsight[] {
  const { current, previous, earlier } = input;
  const prevById = new Map(previous.map((p) => [p.category_id, Number(p.total)]));
  const comparable = comparableIds(earlier);
  const waiting = waitingIds(input);

  const changes = current
    .filter((c) => comparable.has(c.category_id) && !waiting.has(c.category_id))
    .map((c) => {
      const cur = Number(c.total);
      const prev = prevById.get(c.category_id) ?? 0;
      const pct = prev >= BASELINE_FLOOR ? ((cur - prev) / prev) * 100 : 0;
      return { id: c.category_id, category: c, cur, prev, pct };
    })
    .filter((c) => c.prev >= BASELINE_FLOOR && Math.abs(c.pct) >= THRESHOLD_PCT)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, MAX_CATEGORY_INSIGHTS);

  return changes.map(({ id, category, cur, prev, pct }) => ({
    type: 'household_category_change',
    metadata: {
      category_id: id,
      category_name: category.category_name,
      current_amount: Math.round(cur),
      previous_amount: Math.round(prev),
      currency: category.currency,
      percent_change: Math.round(pct),
    },
  }));
}

/**
 * Overall household shared-spend change vs last month (single insight when meaningful).
 * It names the household's whole shared spending, so one category that cannot be
 * compared, or one amount still waiting for its rate, is enough to leave it out.
 */
export function detectHouseholdSpendChange(input: HouseholdInsightInput): HouseholdInsight[] {
  const { current, previous, earlier } = input;
  if (waitingIds(input).size > 0) return [];
  const comparable = comparableIds(earlier);
  const spentIn = [...current, ...previous].filter((t) => Number(t.total) > 0);
  if (spentIn.some((t) => !comparable.has(t.category_id))) return [];

  const cur = sum(current);
  const prev = sum(previous);
  if (prev < BASELINE_FLOOR) return [];

  const pct = ((cur - prev) / prev) * 100;
  if (Math.abs(pct) < THRESHOLD_PCT) return [];

  return [
    {
      type: 'household_spend_change',
      metadata: {
        current_amount: Math.round(cur),
        previous_amount: Math.round(prev),
        currency: current[0]?.currency,
        percent_change: Math.round(pct),
      },
    },
  ];
}

/**
 * Composes all household insight detectors. Overall spend change first, then the biggest
 * per-category swings. Deterministic and side-effect free.
 */
export function generateHouseholdInsights(input: HouseholdInsightInput): HouseholdInsight[] {
  return [...detectHouseholdSpendChange(input), ...detectHouseholdCategoryChanges(input)];
}
