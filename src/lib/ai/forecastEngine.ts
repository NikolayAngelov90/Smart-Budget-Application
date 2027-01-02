/**
 * Forecast Engine: the end-of-month forecast per category (method C4, Niki 2026-12-24 and
 * 2027-01-01).
 *
 * The old method projected every category as spent / day × days in the month: in a 31-day month
 * rent paid once read 876.09 on day 23 (and 10,075 on day 2), and a bill not paid yet was left
 * out. The proposal, its backtest, Niki's decisions and the review: _bmad-output/
 * implementation-artifacts/forecast-proposal-2026-12-24.md. The rules, from the 3 calendar
 * months before this one:
 *
 *   1. The last day of the month: the forecast is what was spent.
 *   2. A BILL (in each of the 3 months 1 or 2 payments, and every monthly total within ±20% of
 *      their average): COMPLETE, with as many payments this month as in the fullest of the 3
 *      months and at least 80% of that average spent, it is what was spent: nothing more is
 *      expected (Niki, 2027-01-01 and 02). Until then
 *      max(spent, that average). So a bill paid early is never counted twice.
 *      An unpaid bill is expected only until GRACE_DAYS after the latest day of the month it
 *      was paid on; after that it is taken as skipped or ended, and rule 3 applies.
 *   3. Spending in at least 2 of the 3 months: spent up to today + the larger of what is
 *      already entered for later days and the average spent AFTER today's day of the month in
 *      those months (a month with none counts as 0).
 *   4. Otherwise (new, or seen in 1 month of 3): no forecast before day MIN_DAY. From then on,
 *      with expenses on FREQUENT_DAYS or more days up to today: spent up to today / day × days
 *      in the month (never below everything entered this month); otherwise what was spent.
 *
 * A category with an amount waiting for conversion, this month or in the 3 months before, has
 * no forecast: a partial sum or a partial history would give a figure that looks complete
 * (degradation policy: partial means suppress, never zero-fill).
 *
 * The state of a row: an explicit budget already exceeded reads as exceeded (only a budget the
 * person set: an average is not a limit); otherwise at risk when the forecast passes the
 * resolved budget (ADR-025: the explicit limit, else the 3-month average); otherwise on track
 * when there is a budget and a forecast.
 *
 * No Supabase, no side effects — pure input → output.
 */

import { fixedWindowMonthlyAverage } from './spendingAnalysis';
import { resolveBudget } from './budgetResolver';
// Rule 2's "a bill" is the one definition the budgets and the after-save message use too.
import {
  HISTORY_MONTHS,
  historyMonthKeys,
  isCompleteBill,
  isRegularBill,
} from '@/lib/budgets/regularBill';
import type { Category, CategoryForecast, Transaction } from '@/types/database.types';
import type { Converted } from '@/lib/money/periodTotals';

/** Before this day of the month, a category with little history has no forecast. */
export const MIN_DAY = 5;
/** Days with expenses this month for little-history spending to count as frequent. */
export const FREQUENT_DAYS = 3;
/** An unpaid bill stays expected until this many days after its latest usual day. */
export const GRACE_DAYS = 7;

/** A category to forecast; a null name is the row of noCategory.ts. */
export type ForecastCategory = Pick<Category, 'id' | 'color' | 'system_key'> & {
  name: Category['name'] | null;
};

export interface ForecastEngineInput {
  /** Expense transactions of the current calendar month, converted */
  currentMonthTransactions: Converted<Transaction>[];
  /** Expense transactions of the 3 calendar months before, converted (known history) */
  historicalTransactions: Converted<Transaction>[];
  categories: ForecastCategory[];
  today: Date;
  /** Explicit monthly limits by category id (ADR-025); absent = average fallback */
  budgets?: Map<string, number>;
  /** Categories with an amount this month still waiting for conversion */
  pendingCategoryIds?: ReadonlySet<string>;
  /** Categories with an amount in the 3 months before still waiting for conversion (their
   *  history is left out of `historicalTransactions`, so it is not known) */
  pendingHistoryCategoryIds?: ReadonlySet<string>;
}

/** A payment: its day of the month and its stored base amount (`base_amount`). */
type Payment = { day: number; base: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
const daysIn = (year: number, month: number) => new Date(year, month, 0).getDate(); // month 1-12
const monthKey = (year: number, month0: number) => {
  const d = new Date(year, month0, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export interface CategoryEstimate {
  /** The forecast, or null for "none yet" (rule 4 before day MIN_DAY) */
  projected: number | null;
  /** The expected spending usually comes after today: F5 („Обикновено се харчи по-късно…“) is
   *  true for the row. False for a bill past its usual day (late, within its week of grace). */
  usuallyLater: boolean;
  /** A bill not paid yet whose usual day has passed, within its week of grace: „Обикновено вече
   *  е платено по това време“ (Niki, 2026-12-25). On the usual day itself neither line: the day
   *  is not over. */
  usuallyPaidByNow: boolean;
}

/** The middle of three numbers (the median). */
const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/**
 * A bill's usual days, for its text lines: the middle of the months' earliest payment days and
 * the middle of their latest ones. Paid once a month, both are the middle of the three days.
 */
export function usualDays(history: { payments: Payment[] }[]): { first: number; last: number } {
  const days = history.map((h) => h.payments.map((p) => p.day));
  return {
    first: middle(days.map((d) => Math.min(...d))),
    last: middle(days.map((d) => Math.max(...d))),
  };
}

/** The forecast of one category (rules 1 to 4 above). */
export function forecastCategory(input: {
  /** This month's payments in the category (one entered ahead for a later day included) */
  current: Payment[];
  /** The 3 months before, oldest first, each with its payments. (A shorter month needs no
   *  care: none of its payments falls after a day it does not have.) */
  history: { payments: Payment[] }[];
  day: number;
  daysInMonth: number;
}): CategoryEstimate {
  const { current, history, day, daysInMonth } = input;
  const sum = (ps: Payment[]) => ps.reduce((s, p) => s + p.base, 0);
  const spent = sum(current);
  const spentToDate = sum(current.filter((p) => p.day <= day));
  const enteredAhead = spent - spentToDate;
  if (day >= daysInMonth) return { projected: spent, usuallyLater: false, usuallyPaidByNow: false }; // rule 1

  const totals = history.map((h) => sum(h.payments));
  const usual = totals.reduce((s, t) => s + t, 0) / HISTORY_MONTHS;
  if (isRegularBill(history)) {
    // Whether an unpaid bill is still expected: until GRACE_DAYS after its LATEST day (Niki's
    // rule, unchanged).
    const lastDay = Math.max(...history.flatMap((h) => h.payments.map((p) => p.day)));
    if (spent > 0 || day <= lastDay + GRACE_DAYS) {
      // rule 2. The two TEXT lines use the middle of the three months' days (Niki, 2026-12-25):
      // one late month no longer moves the usual day. For a bill paid twice a month, each
      // month's first and last day: "usually later" only before both, "paid by now" only after
      // both, and no line between them.
      const { first, last } = usualDays(history);
      return {
        projected: isCompleteBill(history, current) ? spent : Math.max(spent, usual),
        usuallyLater: spent === 0 && day < first,
        usuallyPaidByNow: spent === 0 && day > last,
      };
    }
  }

  const seen = history.filter((h) => h.payments.length > 0).length;
  if (seen >= 2) {
    const after = history.reduce((s, h) => s + sum(h.payments.filter((p) => p.day > day)), 0);
    const usualAfter = after / HISTORY_MONTHS;
    // rule 3: what is already entered for later days is not counted again on top of the usual
    return {
      projected: spentToDate + Math.max(enteredAhead, usualAfter),
      usuallyLater: after > 0,
      usuallyPaidByNow: false,
    };
  }

  if (day < MIN_DAY) return { projected: null, usuallyLater: false, usuallyPaidByNow: false }; // rule 4
  const spendingDays = new Set(current.filter((p) => p.day <= day).map((p) => p.day)).size;
  return {
    projected:
      spendingDays >= FREQUENT_DAYS ? Math.max((spentToDate / day) * daysInMonth, spent) : spent,
    usuallyLater: false,
    usuallyPaidByNow: false,
  };
}

/**
 * Computes end-of-month spending forecasts per category.
 *
 * A category appears when it has spending this month or a forecast above 0 (an unpaid bill, or
 * the usual spending still to come). Sorted: exceeded, then at risk, then by forecast
 * descending (a row with no forecast counts at what was spent).
 */
export function computeEndOfMonthForecasts(input: ForecastEngineInput): CategoryForecast[] {
  const { currentMonthTransactions, historicalTransactions, categories, today, budgets } = input;
  const pending = input.pendingCategoryIds ?? new Set<string>();
  const pendingHistory = input.pendingHistoryCategoryIds ?? new Set<string>();

  const day = today.getDate();
  const year = today.getFullYear();
  const month0 = today.getMonth();
  const daysInMonth = daysIn(year, month0 + 1);

  if (!currentMonthTransactions.some((t) => t.type === 'expense')) return [];

  const byCategory = (rows: Converted<Transaction>[]) => {
    const map = new Map<string, Map<string, Payment[]>>();
    for (const tx of rows) {
      if (tx.type !== 'expense') continue;
      const months = map.get(tx.category_id) ?? new Map<string, Payment[]>();
      const key = tx.date.substring(0, 7);
      const list = months.get(key) ?? [];
      list.push({ day: Number(tx.date.substring(8, 10)), base: tx.base_amount });
      months.set(key, list);
      map.set(tx.category_id, months);
    }
    return map;
  };
  const current = byCategory(currentMonthTransactions);
  const historical = byCategory(historicalTransactions);
  const thisMonth = monthKey(year, month0);
  const historyKeys = historyMonthKeys(today);

  const forecasts: CategoryForecast[] = [];
  for (const category of categories) {
    // Every expense dated this month, as before (one entered ahead for a later day included).
    const payments = current.get(category.id)?.get(thisMonth) ?? [];
    // In cents, as the budget and the message after saving compare it: 120.15 + 0.15 is 120.30.
    const spentSoFar = round2(payments.reduce((s, p) => s + p.base, 0));
    const months = historical.get(category.id);
    const history = historyKeys.map((key) => ({ payments: months?.get(key) ?? [] }));

    // Waiting this month: the spent figure is partial. Waiting in the history: the history is
    // not known. Either way, no forecast. Listed when there is something this month to show.
    const waitingNow = pending.has(category.id);
    const waiting = waitingNow || pendingHistory.has(category.id);
    const estimate = waiting
      ? { projected: null, usuallyLater: false, usuallyPaidByNow: false }
      : forecastCategory({ current: payments, history, day, daysInMonth });
    const projected = estimate.projected === null ? null : round2(estimate.projected);
    if (spentSoFar === 0 && !waitingNow && !(projected && projected > 0)) continue;

    // Historical monthly totals — fixed window, see fixedWindowMonthlyAverage
    const monthlyTotals = history
      .map((h) => h.payments.reduce((s, p) => s + p.base, 0))
      .filter((t) => t > 0);
    const historicalAvg = round2(fixedWindowMonthlyAverage(monthlyTotals));
    const resolved = resolveBudget({
      explicitLimit: budgets?.get(category.id) ?? null,
      threeMonthAverage: historicalAvg,
    });
    const isExceeded =
      resolved.source === 'explicit' && resolved.amount > 0 && spentSoFar > resolved.amount;
    const isAtRisk =
      !isExceeded && projected !== null && resolved.amount > 0 && projected > resolved.amount;

    forecasts.push({
      category_id: category.id,
      category_name: category.name,
      category_key: category.system_key,
      category_color: category.color,
      spent_so_far: spentSoFar,
      projected_eom: projected,
      no_forecast_reason: projected !== null ? null : waiting ? 'pending_conversion' : 'too_early',
      spent_waiting: waitingNow,
      usually_later: estimate.usuallyLater,
      usually_paid_by_now: estimate.usuallyPaidByNow,
      historical_avg: historicalAvg,
      is_exceeded: isExceeded,
      is_at_risk: isAtRisk,
      days_elapsed: day,
      days_in_month: daysInMonth,
      budget_amount: round2(resolved.amount),
      budget_source: resolved.source,
    });
  }

  const rank = (f: CategoryForecast) => (f.is_exceeded ? 0 : f.is_at_risk ? 1 : 2);
  const value = (f: CategoryForecast) => f.projected_eom ?? f.spent_so_far;
  forecasts.sort((a, b) => rank(a) - rank(b) || value(b) - value(a));
  return forecasts;
}
