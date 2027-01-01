/**
 * Nudge Engine
 *
 * Pure computation module that evaluates whether a spending nudge should fire
 * after a transaction is saved. Operates per-transaction at save time (not batch).
 *
 * The baseline is the RESOLVED budget (ADR-025): the user's explicit limit when
 * one is set, otherwise the 3-month historical average. The payload says which
 * one it is; src/lib/nudges/nudgeText.ts writes the text, in the reader's language.
 *
 * Thresholds:
 *   ≥ 80% of baseline → 'approaching' nudge (blue, informational), except for a regular bill
 *     (regularBill.ts): paying it up to its baseline went as planned, so nothing is said, as
 *     /budgets and the home page say nothing (Niki, 2027-01-01)
 *   over the baseline → 'exceeded' nudge (orange, coaching). Exactly on it is not over it.
 *   baseline === 0 → no nudge (no baseline to compare)
 *
 * No Supabase, no side effects — pure input → output.
 */

import { BUDGET_WARNING_THRESHOLD, type BudgetSource } from '@/lib/ai/budgetResolver';
import type { NudgePayload } from '@/types/database.types';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

export interface NudgeEngineInput {
  userId: string;
  categoryId: string;
  categoryName: StoredCategoryName;
  categoryKey?: SystemCategoryKey | null;
  /** Current month total AFTER the new transaction amount is included */
  currentMonthTotal: number;
  /** Resolved budget baseline: explicit limit if set, else 3-month average (0 = no baseline) */
  historicalAvg: number;
  /** Where the baseline came from; controls the text. Defaults to 'historical_average'. */
  budgetSource?: BudgetSource;
  /** Name of the user's soonest active goal with a deadline, or null */
  affectedGoalName: string | null;
  /** ISO 4217 currency code from the user's preferences (the amounts are formatted in it). */
  currency: string;
  /** The category is a regular bill (regularBill.ts, the forecast's rule 2). */
  isRegularBill: boolean;
  /** This month's amounts in the category that are not in the total yet (T10). */
  pendingCount: number;
}

/**
 * Evaluates whether a spending nudge should fire based on how the new
 * transaction affects the category's monthly pace vs its historical average.
 *
 * Returns null when no nudge is warranted.
 */
export function evaluateNudge(input: NudgeEngineInput): NudgePayload | null {
  const {
    categoryId,
    categoryName,
    categoryKey,
    currentMonthTotal,
    historicalAvg,
    budgetSource = 'historical_average',
    affectedGoalName,
    currency,
    isRegularBill,
    pendingCount,
  } = input;

  // No baseline = no nudge (avoid false positives for new categories)
  if (Math.round(historicalAvg * 100) <= 0) return null;

  // In whole cents, so 99.6% is neither "100%" nor "over".
  const spentCents = Math.round(currentMonthTotal * 100);
  const baselineCents = Math.round(historicalAvg * 100);
  const pctOfAvg = Math.floor((spentCents * 100) / baselineCents);
  if (spentCents <= baselineCents && isRegularBill) return null;
  if (pctOfAvg < BUDGET_WARNING_THRESHOLD * 100) return null;

  return {
    categoryId,
    categoryName,
    categoryKey,
    severity: spentCents > baselineCents ? 'exceeded' : 'approaching',
    currentMonthTotal: spentCents / 100,
    historicalAvg: baselineCents / 100,
    pctOfAvg,
    budgetSource,
    affectedGoalName,
    currency,
    pendingCount,
  };
}
