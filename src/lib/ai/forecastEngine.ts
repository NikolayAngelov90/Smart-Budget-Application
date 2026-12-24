/**
 * Forecast Engine: the end-of-month forecast per category (method C2, Niki 2026-12-24).
 *
 * The old method projected every category as spent / day × days in the month: rent paid once
 * read 876.09 on day 23 (and 10,075 on day 2), and a bill not paid yet was left out. The
 * proposal, its backtest and Niki's decisions: _bmad-output/implementation-artifacts/
 * forecast-proposal-2026-12-24.md. The rules, from the 3 calendar months before this one:
 *
 *   1. The last day of the month: the forecast is what was spent.
 *   2. A BILL (in each of the 3 months 1 or 2 payments, and every monthly total within ±20% of
 *      their average): max(spent, that average). So a bill paid early is never counted twice.
 *      An unpaid bill is expected only until GRACE_DAYS after the latest day of the month it
 *      was paid on; after that it is taken as skipped or ended, and rule 3 applies.
 *   3. Spending in at least 2 of the 3 months: spent + the average of what was spent in it
 *      AFTER today's day of the month in those months (a month with none counts as 0).
 *   4. Otherwise (new, or seen in 1 month of 3): no forecast before day MIN_DAY; from then on
 *      spent / day × days with expenses on FREQUENT_DAYS or more days this month, else spent.
 *
 * A category with an amount this month still waiting for conversion has no forecast: the
 * converted part alone would be too low (partial means suppress, never zero-fill).
 *
 * The state of a row: an explicit budget already exceeded reads as exceeded; otherwise at risk
 * when the forecast passes the resolved budget (ADR-025: the explicit limit, else the 3-month
 * average); otherwise on track when there is a budget.
 *
 * No Supabase, no side effects — pure input → output.
 */

import { fixedWindowMonthlyAverage } from './spendingAnalysis';
import { resolveBudget } from './budgetResolver';
import type { Category, CategoryForecast, Transaction } from '@/types/database.types';
import type { Converted } from '@/lib/money/periodTotals';

/** Before this day of the month, a category with little history has no forecast. */
export const MIN_DAY = 5;
/** Days with expenses this month for little-history spending to count as frequent. */
export const FREQUENT_DAYS = 3;
/** A bill: at most this many payments in each of the 3 months. */
export const BILL_MAX_PAYMENTS = 2;
/** A bill: every monthly total within this share of their average. */
export const BILL_SPREAD = 0.2;
/** An unpaid bill stays expected until this many days after its latest usual day. */
export const GRACE_DAYS = 7;
const HISTORY_MONTHS = 3;

export interface ForecastEngineInput {
  /** Expense transactions of the current calendar month, converted */
  currentMonthTransactions: Converted<Transaction>[];
  /** Expense transactions of the 3 calendar months before, converted (known history) */
  historicalTransactions: Converted<Transaction>[];
  categories: Category[];
  today: Date;
  /** Explicit monthly limits by category id (ADR-025); absent = average fallback */
  budgets?: Map<string, number>;
  /** Categories with an amount this month still waiting for conversion */
  pendingCategoryIds?: ReadonlySet<string>;
}

type Payment = { day: number; amount: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
const daysIn = (year: number, month: number) => new Date(year, month, 0).getDate(); // month 1-12
const monthKey = (year: number, month0: number) => {
  const d = new Date(year, month0, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** The forecast of one category, or null for "none yet" (rule 4 before day MIN_DAY). */
export function forecastCategory(input: {
  /** This month's payments in the category */
  current: Payment[];
  /** The 3 months before, oldest first, each with its payments. (A shorter month needs no
   *  care: none of its payments falls after a day it does not have.) */
  history: { payments: Payment[] }[];
  day: number;
  daysInMonth: number;
}): number | null {
  const { current, history, day, daysInMonth } = input;
  const spent = current.reduce((s, p) => s + p.amount, 0);
  if (day >= daysInMonth) return spent; // rule 1

  const totals = history.map((h) => h.payments.reduce((s, p) => s + p.amount, 0));
  const usual = totals.reduce((s, t) => s + t, 0) / HISTORY_MONTHS;
  // In cents, so a total exactly on the ±20% line counts (as in the backtest's SQL).
  const isBill =
    history.length === HISTORY_MONTHS &&
    history.every((h) => h.payments.length >= 1 && h.payments.length <= BILL_MAX_PAYMENTS) &&
    totals.every(
      (t) => Math.round(Math.abs(t - usual) * 100) <= Math.round(BILL_SPREAD * usual * 100)
    );
  if (isBill) {
    const lastDay = Math.max(...history.flatMap((h) => h.payments.map((p) => p.day)));
    if (spent > 0 || day <= lastDay + GRACE_DAYS) return Math.max(spent, usual); // rule 2
  }

  const seen = history.filter((h) => h.payments.length > 0).length;
  if (seen >= 2) {
    const after =
      history.reduce(
        (s, h) => s + h.payments.filter((p) => p.day > day).reduce((a, p) => a + p.amount, 0),
        0
      ) / HISTORY_MONTHS;
    return spent + after; // rule 3
  }

  if (day < MIN_DAY) return null; // rule 4
  const spendingDays = new Set(current.map((p) => p.day)).size;
  return spendingDays >= FREQUENT_DAYS ? (spent / day) * daysInMonth : spent;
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

  const day = today.getDate();
  const year = today.getFullYear();
  const month0 = today.getMonth();
  const daysInMonth = daysIn(year, month0 + 1);

  if (currentMonthTransactions.length === 0) return [];

  const byCategory = (rows: Converted<Transaction>[]) => {
    const map = new Map<string, Map<string, Payment[]>>();
    for (const tx of rows) {
      if (tx.type !== 'expense') continue;
      const months = map.get(tx.category_id) ?? new Map<string, Payment[]>();
      const key = tx.date.substring(0, 7);
      const list = months.get(key) ?? [];
      list.push({ day: Number(tx.date.substring(8, 10)), amount: tx.base_amount });
      months.set(key, list);
      map.set(tx.category_id, months);
    }
    return map;
  };
  const current = byCategory(currentMonthTransactions);
  const historical = byCategory(historicalTransactions);
  const thisMonth = monthKey(year, month0);
  const historyKeys = [3, 2, 1].map((back) => monthKey(year, month0 - back));

  const forecasts: CategoryForecast[] = [];
  for (const category of categories) {
    // Every expense dated this month, as before (one entered ahead for a later day included).
    const payments = current.get(category.id)?.get(thisMonth) ?? [];
    const spentSoFar = payments.reduce((s, p) => s + p.amount, 0);
    const months = historical.get(category.id);
    const history = historyKeys.map((key) => ({ payments: months?.get(key) ?? [] }));

    const waiting = pending.has(category.id);
    const projected = waiting
      ? null
      : forecastCategory({ current: payments, history, day, daysInMonth });
    if (spentSoFar === 0 && !waiting && !(projected && projected > 0)) continue;

    // Historical monthly totals — fixed window, see fixedWindowMonthlyAverage
    const monthlyTotals = history
      .map((h) => h.payments.reduce((s, p) => s + p.amount, 0))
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
      spent_so_far: round2(spentSoFar),
      projected_eom: projected === null ? null : round2(projected),
      no_forecast_reason: projected !== null ? null : waiting ? 'pending_conversion' : 'too_early',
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
