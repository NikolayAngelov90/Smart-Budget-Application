/**
 * Wishlist Impact Engine — Story 14.3 (FR15)
 *
 * Pure computation of a wishlist item's projected impact on the current month's
 * remaining budget and the nearest savings goal. Epic-12 style: typed input →
 * typed output, no Supabase, no currency formatting, no user-facing text
 * (the card renders copy; names/numbers/flags only).
 *
 * Budget note (ADR-025): only an EXPLICIT category budget is meaningful here —
 * a wishlist purchase isn't spend yet, so comparing it to the historical-average
 * fallback would tell the user nothing intentional. The route passes the explicit
 * `category_budgets` row only; there is deliberately no resolveBudget fallback.
 */

import type { WishlistItemImpact } from '@/types/database.types';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

export interface WishlistImpactInput {
  price: number;
  /** Current-month income total (preferred currency) */
  monthIncome: number;
  /** Current-month expense total (preferred currency) */
  monthExpenses: number;
  /** Explicit budget of the linked category, if any */
  categoryBudget?: {
    categoryName: StoredCategoryName;
    categoryKey?: SystemCategoryKey | null;
    limitAmount: number;
    /** Current-month spend already recorded against the category */
    spent: number;
  } | null;
  /** The active goal with the soonest future deadline and unmet target, if any */
  nearestGoal?: {
    name: string;
    targetAmount: number;
    currentAmount: number;
    /** DATE string YYYY-MM-DD */
    deadline: string;
  } | null;
  /** Highest-priority value mapped to the linked category, if any */
  alignedValueName?: string | null;
  today: Date;
}

/**
 * Beyond this the figure stops being informative. A goal 1 EUR short of target
 * with a distant deadline has a tiny `dailyRequired`, so `price / dailyRequired`
 * runs to tens of thousands of days — correct, and useless to read. Two years.
 */
export const WISHLIST_MAX_DELAY_DAYS = 730;

const MS_PER_DAY = 86_400_000;

/** Parse a YYYY-MM-DD DATE string as LOCAL midnight — never new Date('YYYY-MM-DD')
 *  (UTC-midnight parse misdates by a day in non-UTC timezones; 14-2 review lesson).
 *  Round-trip-validated so rollover garbage like 2026-13-40 is rejected (14-4 review). */
function parseLocalDate(dateString: string): Date | null {
  const [y, m, d] = dateString.split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

// Normalize -0 so a balance in (−0.005, 0) doesn't render as "-€0.00"
const round2 = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};

export function computeWishlistImpact(input: WishlistImpactInput): WishlistItemImpact {
  const {
    price,
    monthIncome,
    monthExpenses,
    categoryBudget,
    nearestGoal,
    alignedValueName,
    today,
  } = input;

  // Month balance impact — always present
  const monthBalanceAfter = round2(monthIncome - monthExpenses - price);

  // Category budget impact — explicit budgets only (see module docblock)
  let budgetImpact: WishlistItemImpact['category_budget'] = null;
  if (categoryBudget) {
    const remainingAfter = round2(categoryBudget.limitAmount - categoryBudget.spent - price);
    budgetImpact = {
      category_name: categoryBudget.categoryName,
      category_key: categoryBudget.categoryKey,
      limit_amount: categoryBudget.limitAmount,
      remaining_after: remainingAfter,
      exceeds_budget: remainingAfter < 0,
    };
  }

  // Goal delay — delayDays = ceil(price / dailyRequired)
  let goalDelay: WishlistItemImpact['goal_delay'] = null;
  if (nearestGoal) {
    const deadline = parseLocalDate(nearestGoal.deadline);
    const remainingToTarget = nearestGoal.targetAmount - nearestGoal.currentAmount;
    if (deadline && remainingToTarget > 0) {
      const todayLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      // Round (not ceil): midnight-to-midnight spans are whole days ± a DST hour (14-4 review)
      const daysToDeadline = Math.round((deadline.getTime() - todayLocal.getTime()) / MS_PER_DAY);
      if (daysToDeadline > 0) {
        const dailyRequired = remainingToTarget / daysToDeadline;
        const rawDelayDays = Math.ceil(price / dailyRequired);
        goalDelay = {
          goal_name: nearestGoal.name,
          delay_days: Math.min(rawDelayDays, WISHLIST_MAX_DELAY_DAYS),
          exceeds_cap: rawDelayDays > WISHLIST_MAX_DELAY_DAYS,
        };
      }
    }
  }

  return {
    month_balance_after: monthBalanceAfter,
    category_budget: budgetImpact,
    goal_delay: goalDelay,
    aligned_value: alignedValueName ?? null,
  };
}
