/**
 * Insight Rules Engine
 *
 * Implements 4 rule types for generating personalized budget insights:
 * 1. Spending Increase Detection (Priority 4 - High)
 * 2. Budget Limit Recommendations (Priority 3 - Medium)
 * 3. Unusual Expense Flagging (Priority 5 - Critical)
 * 4. Positive Reinforcement (Priority 2 - Low)
 *
 * All insights use a friendly, coaching tone.
 */

import { startOfMonth, endOfMonth, subMonths, format, parseISO } from 'date-fns';
import {
  AVERAGE_WINDOW_MONTHS,
  calculateMean,
  calculateStdDev,
  calculateMonthOverMonth,
  fixedWindowMonthlyAverage,
  isOutlier,
} from './spendingAnalysis';
import { formatAmount } from '@/lib/utils/formatAmount';
import type { Transaction, InsightInsert, InsightMetadata, Json } from '@/types/database.types';
import type { Converted } from '@/lib/money/periodTotals';
import { ENGLISH_SERVER_COPY } from '@/i18n/config';
import { categoryName as shownName, type StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

// ============================================================================
// TYPES
// ============================================================================

export interface RuleInput {
  userId: string;
  categoryId: string;
  categoryName: StoredCategoryName;
  categoryKey?: SystemCategoryKey | null;
  transactions: Converted<Transaction>[];
  currentMonth?: Date;
  /** ISO 4217 currency code from the user's preferences (used to format amounts). */
  currency: string;
}

export interface BudgetRuleInput extends RuleInput {
  currentBudget?: number; // Optional current budget for the category
}

// ============================================================================
// RULE 1: SPENDING INCREASE DETECTION (Priority 4 - High)
// ============================================================================

/**
 * Detects significant spending increases (>20%) month-over-month
 *
 * Triggers when category spending is more than 20% higher than previous month.
 * Uses encouraging, non-judgmental language.
 *
 * @example
 * "Your Dining spending increased by 40% this month ($480 vs $340 last month).
 *  Consider reviewing recent expenses to see if this aligns with your goals."
 */
export function detectSpendingIncrease(input: RuleInput): InsightInsert | null {
  const {
    userId,
    categoryId,
    categoryName,
    categoryKey,
    transactions,
    currentMonth = new Date(),
    currency,
  } = input;

  // Filter transactions for current month
  const currentMonthStart = startOfMonth(currentMonth);
  const currentMonthEnd = endOfMonth(currentMonth);

  const currentMonthTransactions = transactions.filter((t) => {
    const txDate = parseISO(t.date);
    return txDate >= currentMonthStart && txDate <= currentMonthEnd;
  });

  // Filter transactions for previous month
  const previousMonthStart = startOfMonth(subMonths(currentMonth, 1));
  const previousMonthEnd = endOfMonth(subMonths(currentMonth, 1));

  const previousMonthTransactions = transactions.filter((t) => {
    const txDate = parseISO(t.date);
    return txDate >= previousMonthStart && txDate <= previousMonthEnd;
  });

  // Need data from both months
  if (currentMonthTransactions.length === 0 || previousMonthTransactions.length === 0) {
    return null;
  }

  // Calculate totals
  const currentAmount = currentMonthTransactions.reduce((sum, t) => sum + t.base_amount, 0);
  const previousAmount = previousMonthTransactions.reduce((sum, t) => sum + t.base_amount, 0);

  // Calculate percentage change
  const percentChange = calculateMonthOverMonth(currentAmount, previousAmount);

  // Trigger threshold: >20% increase
  if (percentChange <= 20) {
    return null;
  }

  // Generate insight with coaching tone
  const metadata: InsightMetadata = {
    category_id: categoryId,
    category_name: categoryName,
    category_key: categoryKey,
    current_amount: currentAmount,
    previous_amount: previousAmount,
    percent_change: Math.round(percentChange * 10) / 10,
    transaction_count_current: currentMonthTransactions.length,
    transaction_count_previous: previousMonthTransactions.length,
    current_month: format(currentMonth, 'yyyy-MM'),
    previous_month: format(subMonths(currentMonth, 1), 'yyyy-MM'),
  };

  // Stored in English, as a fallback; people read insightText.ts in their language.
  const name = shownName({ categoryName, categoryKey }, ENGLISH_SERVER_COPY);

  return {
    user_id: userId,
    type: 'spending_increase',
    priority: 4, // High priority
    title: `${name} spending increased ${Math.round(percentChange)}%`,
    description: `Your ${name} spending increased by ${Math.round(percentChange)}% this month (${formatAmount(currentAmount, currency, ENGLISH_SERVER_COPY)} vs ${formatAmount(previousAmount, currency, ENGLISH_SERVER_COPY)} last month). Consider reviewing recent expenses to see if this aligns with your goals.`,
    metadata: metadata as Json,
    is_dismissed: false,
  };
}

// ============================================================================
// RULE 2: BUDGET LIMIT RECOMMENDATIONS (Priority 3 - Medium)
// ============================================================================

/**
 * Recommends budget limits based on 3-month average + 10% buffer
 *
 * Analyzes last 3 months of spending and suggests a realistic budget.
 * Uses supportive, guidance-oriented language.
 *
 * @example
 * "Based on your 3-month average of $340, consider setting a $375 budget for Dining.
 *  This gives you a comfortable 10% buffer while keeping spending mindful."
 */
export function recommendBudgetLimit(input: BudgetRuleInput): InsightInsert | null {
  const {
    userId,
    categoryId,
    categoryName,
    categoryKey,
    transactions,
    currentMonth = new Date(),
    currentBudget,
    currency,
  } = input;

  // The window is the AVERAGE_WINDOW_MONTHS **complete** months before this one.
  // The current month is deliberately excluded — see the guard below.
  //
  // `startOfMonth` matters: `subMonths(2026-07-15, 3)` is 2026-04-15, which let
  // transactions from 15-30 April satisfy the "at least 5" floor while falling
  // into no bucket at all. The prefilter now covers exactly the months the
  // buckets cover.
  const windowStart = startOfMonth(subMonths(currentMonth, AVERAGE_WINDOW_MONTHS));
  const windowEnd = endOfMonth(subMonths(currentMonth, 1));

  const recentTransactions = transactions.filter((t) => {
    const txDate = parseISO(t.date);
    return txDate >= windowStart && txDate <= windowEnd;
  });

  // Need sufficient data (at least 5 transactions across 3 months)
  if (recentTransactions.length < 5) {
    return null;
  }

  // Calculate monthly spending for last 3 months
  const monthlyTotals: number[] = [];
  const monthsAnalyzed: string[] = [];

  // Start at 1: bucket 0 would be the CURRENT, still-incomplete month.
  for (let i = 1; i <= AVERAGE_WINDOW_MONTHS; i++) {
    const month = subMonths(currentMonth, i);
    const monthStart = startOfMonth(month);
    const monthEnd = endOfMonth(month);

    const monthTransactions = recentTransactions.filter((t) => {
      const txDate = parseISO(t.date);
      return txDate >= monthStart && txDate <= monthEnd;
    });

    if (monthTransactions.length > 0) {
      const total = monthTransactions.reduce((sum, t) => sum + t.base_amount, 0);
      monthlyTotals.push(total);
      monthsAnalyzed.push(format(month, 'yyyy-MM'));
    }
  }

  // AVERAGE_WINDOW_MONTHS **complete** months, none of them the current one.
  //
  // History, because this took two attempts:
  //
  // Originally the guard accepted TWO months while the copy said "3-month
  // average" — it divided by 2 and called the result a 3-month figure. It was
  // also the last holdout from the epic-14 ÷3 decision, so a 2-month category
  // showed "typical 300" here and "usual 200" on the forecast card.
  //
  // HP-2 raised the guard to 3 and claimed that settled it: "at exactly three
  // buckets the two formulas are identical, so no disagreement is possible".
  // The post-merge review (all three layers, independently) showed that claim
  // was FALSE. The formulas are identical; the INPUTS were not. This loop
  // started at i = 0 — the current, partial month — while forecastEngine builds
  // its baseline from completed months only. A steady 300/month spender on the
  // 10th produced [100, 300, 300] -> 233 here against 300 there: still
  // disagreeing, and now UNDER-recommending, the very failure HP-2 said it
  // prevented. Worse, on the 1st the empty current bucket left only two entries
  // and the guard returned null, so the recommendation vanished at the start of
  // every month — a regression HP-2 introduced.
  //
  // Excluding the current month is what actually makes the two agree, on every
  // day of the month, because it is the same set of months forecastEngine uses.
  // Accepted cost (D1, settled with Nikit): a new user waits until three
  // complete months exist. A budget inferred from a part-month is a guess.
  if (monthlyTotals.length < AVERAGE_WINDOW_MONTHS) {
    return null;
  }

  // Equivalent to calculateMean given the guard above, and stated this way so
  // the shared window convention is what the number visibly comes from.
  const averageMonthly = fixedWindowMonthlyAverage(monthlyTotals);

  // Add 10% buffer for recommended budget
  const recommendedBudget = Math.round(averageMonthly * 1.1);

  // Don't generate if recommended budget is very small (< $20) or if they already have a similar budget
  if (recommendedBudget < 20) {
    return null;
  }

  if (currentBudget && Math.abs(recommendedBudget - currentBudget) < currentBudget * 0.15) {
    return null; // Budget is already close to recommendation (within 15%)
  }

  const metadata: InsightMetadata = {
    category_id: categoryId,
    category_name: categoryName,
    category_key: categoryKey,
    three_month_average: Math.round(averageMonthly),
    recommended_budget: recommendedBudget,
    calculation_explanation: `Based on 3-month average of ${formatAmount(averageMonthly, currency, ENGLISH_SERVER_COPY)} + 10% buffer`,
    months_analyzed: monthsAnalyzed,
  };

  // Stored in English, as a fallback; people read insightText.ts in their language.
  const name = shownName({ categoryName, categoryKey }, ENGLISH_SERVER_COPY);

  return {
    user_id: userId,
    type: 'budget_recommendation',
    priority: 3, // Medium priority
    title: `Consider a ${formatAmount(recommendedBudget, currency, ENGLISH_SERVER_COPY)} budget for ${name}`,
    description: `Based on your 3-month average of ${formatAmount(averageMonthly, currency, ENGLISH_SERVER_COPY)}, consider setting a ${formatAmount(recommendedBudget, currency, ENGLISH_SERVER_COPY)} budget for ${name}. This gives you a comfortable 10% buffer while keeping spending mindful.`,
    metadata: metadata as Json,
    is_dismissed: false,
  };
}

// ============================================================================
// RULE 3: UNUSUAL EXPENSE FLAGGING (Priority 5 - Critical)
// ============================================================================

/**
 * Flags transactions that are >2 standard deviations from category mean
 *
 * Detects outlier expenses that might need attention.
 * Uses concerned but supportive language.
 *
 * @example
 * "We noticed an unusual Shopping expense of $500 - much higher than your typical $50.
 *  You might want to review this transaction to make sure everything looks right."
 */
export function flagUnusualExpense(input: RuleInput): InsightInsert[] {
  // hp-10: the presentation fields moved to buildUnusualExpenseInsight, which
  // takes `input` whole, so this only needs the transactions to do statistics.
  const { transactions } = input;

  // Need at least 10 transactions for meaningful statistics
  if (transactions.length < 10) {
    return [];
  }

  // Calculate mean and standard deviation for all transactions
  const amounts = transactions.map((t) => t.base_amount);
  const mean = calculateMean(amounts);
  const stdDev = calculateStdDev(amounts, mean);

  // Find outlier transactions (>2 standard deviations ABOVE the mean).
  //
  // `isOutlier` is deliberately two-sided — it measures |value - mean| — so it
  // answers "is this unusual", not "is this large". Without the `> mean` filter
  // this rule fired on transactions 2σ BELOW the mean and then described them
  // with hardcoded "much higher than your typical" copy, at priority 5. A real
  // card read "Unusual Dining expense: €13.72 — much higher than your typical
  // €34.00" while its own metadata said -2.1σ. Backwards advice in a budgeting
  // app is worse than no advice.
  //
  // An unusually LOW spend is not an unusual EXPENSE. If it is ever worth
  // surfacing it belongs in positive_reinforcement with its own copy, not here
  // — this rule's voice is the most urgent one the product has.
  const outliers = transactions.filter(
    (t) => t.base_amount > mean && isOutlier(t.base_amount, mean, stdDev, 2)
  );

  if (outliers.length === 0) {
    return [];
  }

  // ONE INSIGHT PER OUTLIER — hp-10.
  //
  // This used to reduce to the single largest. That was harmless while every
  // regeneration deleted and recreated the row: dismiss the biggest and it came
  // back. Once hp-10 makes the dismissal STICK, the rule would keep selecting
  // the same largest transaction, upsert onto a dismissed row, render nothing —
  // and any SECOND genuine outlier in the category would be permanently
  // invisible. Dismissing one purchase would silently mute the category.
  //
  // Emitting one per outlier keys each on its own transaction_id, which is what
  // the fingerprint already assumed, and keeps the engine pure — it never needs
  // to know what has been dismissed.
  //
  // UNCAPPED, on measured data: across both real accounts the maximum in any one
  // category was 2 and the per-account total 6, against 5 under the old rule.
  // The bound is also structural — sigma is computed over a set INCLUDING the
  // outliers, so each large value raises its own threshold and a category cannot
  // accumulate many.
  //
  // Ordered by DEVIATION, not amount: "most unusual" is the claim being made.
  // The old code ordered by amount because it only ever emitted one.
  const ordered = [...outliers].sort(
    (a, b) => Math.abs(b.base_amount - mean) - Math.abs(a.base_amount - mean)
  );

  return ordered.map((outlier) => buildUnusualExpenseInsight(outlier, input, mean, stdDev));
}

/** One `unusual_expense` insight for one outlying transaction. */
function buildUnusualExpenseInsight(
  mostSignificantOutlier: Converted<Transaction>,
  input: RuleInput,
  mean: number,
  stdDev: number
): InsightInsert {
  const { userId, categoryId, categoryName, categoryKey, currency } = input;

  const metadata: InsightMetadata = {
    category_id: categoryId,
    category_name: categoryName,
    category_key: categoryKey,
    transaction_amount: mostSignificantOutlier.base_amount,
    category_average: Math.round(mean),
    standard_deviation: Math.round(stdDev),
    std_devs_from_mean:
      Math.round(((mostSignificantOutlier.base_amount - mean) / stdDev) * 10) / 10,
    transaction_id: mostSignificantOutlier.id,
    transaction_date: mostSignificantOutlier.date,
  };

  const typicalAmount = Math.round(mean);

  // Stored in English, as a fallback; people read insightText.ts in their language.
  const name = shownName({ categoryName, categoryKey }, ENGLISH_SERVER_COPY);

  return {
    user_id: userId,
    type: 'unusual_expense',
    priority: 5, // Critical priority
    title: `Unusual ${name} expense: ${formatAmount(mostSignificantOutlier.base_amount, currency, ENGLISH_SERVER_COPY)}`,
    description: `We noticed an unusual ${name} expense of ${formatAmount(mostSignificantOutlier.base_amount, currency, ENGLISH_SERVER_COPY)} - much higher than your typical ${formatAmount(typicalAmount, currency, ENGLISH_SERVER_COPY)}. You might want to review this transaction to make sure everything looks right.`,
    metadata: metadata as Json,
    is_dismissed: false,
  };
}

// ============================================================================
// RULE 4: POSITIVE REINFORCEMENT (Priority 2 - Low)
// ============================================================================

/**
 * Celebrates categories where spending is <90% of recommended budget
 *
 * Provides positive feedback for good budget management.
 * Uses enthusiastic, encouraging language.
 *
 * @example
 * "Great job on Transport! You're 30% under budget this month, saving $120.
 *  Keep up the excellent work!"
 */
export function generatePositiveReinforcement(input: BudgetRuleInput): InsightInsert | null {
  const {
    userId,
    categoryId,
    categoryName,
    categoryKey,
    transactions,
    currentMonth = new Date(),
    currentBudget,
    currency,
  } = input;

  // Must have a budget set to compare against
  if (!currentBudget || currentBudget <= 0) {
    return null;
  }

  // Filter transactions for current month
  const currentMonthStart = startOfMonth(currentMonth);
  const currentMonthEnd = endOfMonth(currentMonth);

  const currentMonthTransactions = transactions.filter((t) => {
    const txDate = parseISO(t.date);
    return txDate >= currentMonthStart && txDate <= currentMonthEnd;
  });

  // Need at least one transaction
  if (currentMonthTransactions.length === 0) {
    return null;
  }

  // Calculate current spending
  const currentSpending = currentMonthTransactions.reduce((sum, t) => sum + t.base_amount, 0);

  // Calculate percentage of budget used
  const percentUsed = (currentSpending / currentBudget) * 100;

  // Trigger threshold: <90% of budget (doing well!)
  if (percentUsed >= 90) {
    return null;
  }

  const savings = currentBudget - currentSpending;
  const percentUnder = 100 - percentUsed;

  const metadata: InsightMetadata = {
    category_id: categoryId,
    category_name: categoryName,
    category_key: categoryKey,
    budget_amount: currentBudget,
    actual_spending: Math.round(currentSpending),
    savings_amount: Math.round(savings),
    percent_under_budget: Math.round(percentUnder),
    current_month: format(currentMonth, 'yyyy-MM'),
  };

  // Stored in English, as a fallback; people read insightText.ts in their language.
  const name = shownName({ categoryName, categoryKey }, ENGLISH_SERVER_COPY);

  return {
    user_id: userId,
    type: 'positive_reinforcement',
    priority: 2, // Low priority (positive message)
    title: `Great job on ${name}!`,
    description: `Great job on ${name}! You're ${Math.round(percentUnder)}% under budget this month, saving ${formatAmount(savings, currency, ENGLISH_SERVER_COPY)}. Keep up the excellent work!`,
    metadata: metadata as Json,
    is_dismissed: false,
  };
}

// ============================================================================
// RULE EXECUTION HELPERS
// ============================================================================

/**
 * Execute all applicable rules for a given category
 *
 * Returns an array of generated insights (may be empty if no rules trigger)
 */
export function executeRulesForCategory(input: BudgetRuleInput): InsightInsert[] {
  const insights: InsightInsert[] = [];

  // Try each rule
  const spendingIncrease = detectSpendingIncrease(input);
  if (spendingIncrease) {
    insights.push(spendingIncrease);
  }

  const budgetRecommendation = recommendBudgetLimit(input);
  if (budgetRecommendation) {
    insights.push(budgetRecommendation);
  }

  // hp-10: one insight PER outlier, so this spreads rather than pushes.
  insights.push(...flagUnusualExpense(input));

  const positiveReinforcement = generatePositiveReinforcement(input);
  if (positiveReinforcement) {
    insights.push(positiveReinforcement);
  }

  return insights;
}
