/**
 * A REGULAR BILL: the one definition, shared by the forecast (rule 2, method C4), the budget
 * status (/budgets, the home page's attention slot, the category cards) and the message after
 * saving an expense (Niki, 2027-01-01). Rent paid as budgeted is not a warning: the forecast, the
 * budget and the message must call the same categories a bill, or they contradict each other.
 *
 * From the 3 calendar months before this one: in each of them 1 or 2 payments, and every monthly
 * total within ±20% of their average. So a new bill is not one until it has 3 months of history.
 *
 * Plain functions, no server imports.
 */

import { knownHistory } from '@/lib/money/periodTotals';

/** At most this many payments in each of the 3 months. */
export const BILL_MAX_PAYMENTS = 2;
/** Every monthly total within this share of their average. */
export const BILL_SPREAD = 0.2;
/** The calendar months of history it takes. */
export const HISTORY_MONTHS = 3;

/** The 3 calendar months before `today`'s, oldest first ("2026-10"). */
export function historyMonthKeys(today: Date): string[] {
  return Array.from({ length: HISTORY_MONTHS }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - HISTORY_MONTHS + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

/** Whether these 3 months (oldest first, each with its payments) are a regular bill's. */
export function isRegularBill(history: { payments: { base: number }[] }[]): boolean {
  if (history.length !== HISTORY_MONTHS) return false;
  if (!history.every((h) => h.payments.length >= 1 && h.payments.length <= BILL_MAX_PAYMENTS)) {
    return false;
  }
  const totals = history.map((h) => h.payments.reduce((s, p) => s + p.base, 0));
  const usual = totals.reduce((s, t) => s + t, 0) / totals.length;
  // 1e-9: a total exactly on the ±20% line counts, as in the backtest's SQL (exact numerics).
  return totals.every((t) => Math.abs(t - usual) <= BILL_SPREAD * usual + 1e-9);
}

/**
 * Whether a regular bill is COMPLETE this month: already as many payments as the highest count in
 * any of the 3 months before (Niki, 2027-01-01) AND at least 80% of the usual monthly total spent
 * (2027-01-02): a small payment in the same category before the rent, or the first of two parts,
 * does not complete it. Then nothing more of it is expected, so its forecast is what was spent.
 */
export function isCompleteBill(
  history: { payments: { base: number }[] }[],
  current: readonly { base: number }[]
): boolean {
  if (!isRegularBill(history)) return false;
  const sum = (payments: readonly { base: number }[]) => payments.reduce((s, p) => s + p.base, 0);
  const usual = sum(history.flatMap((h) => h.payments)) / history.length;
  return (
    current.length >= Math.max(...history.map((h) => h.payments.length)) &&
    // 1e-9: exactly 80% counts, as exactly 20% off does above.
    sum(current) >= (1 - BILL_SPREAD) * usual - 1e-9
  );
}

/**
 * The categories that are regular bills, from expense rows of the months before `today`'s. A
 * category with an amount still waiting for conversion has no known history, so it is not
 * called a bill (the forecast gives it no forecast for the same reason).
 */
export function regularBillCategories(
  rows: readonly { category_id: string; date: string; base_amount: number | null }[],
  today: Date
): Set<string> {
  const keys = historyMonthKeys(today);
  const byCategory = new Map<string, { payments: { base: number }[] }[]>();
  for (const row of knownHistory(rows)) {
    const month = keys.indexOf(row.date.substring(0, 7));
    if (month < 0) continue;
    const months = byCategory.get(row.category_id) ?? keys.map(() => ({ payments: [] }));
    months[month]!.payments.push({ base: row.base_amount });
    byCategory.set(row.category_id, months);
  }
  return new Set([...byCategory].filter(([, months]) => isRegularBill(months)).map(([id]) => id));
}
