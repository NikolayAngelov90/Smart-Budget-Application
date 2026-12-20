/**
 * Currencies step 4: ONE computation for a period's totals.
 *
 * The dashboard, the CSV and the PDF all used to sum on their own: the dashboard
 * converted `amount` at a rate it looked up, the CSV multiplied by the browser's
 * `exchange_rate`, and the PDF added raw `amount`s of mixed currencies and printed
 * them as the person's currency (12 USD became "12,00 €"). Three answers for one
 * month.
 *
 * Now every total comes from the amount the database STORED in the base currency
 * (`base_amount`, filled by the conversion trigger or the server's ECB rate), and
 * nothing is converted here.
 *
 * - A row counts only when it is converted AND was converted into `baseCurrency`.
 *   A pending row has no base amount yet, and a row converted into an earlier
 *   base currency (before a currency change re-converts it) is not an amount in
 *   this one. Both are left out and COUNTED, so the screen can say so (T10)
 *   instead of showing a smaller total as if it were complete.
 * - Sums are in whole cents: `base_amount` is numeric(14,2), and adding floats
 *   (0.1 + 0.2) would let the three surfaces disagree in the last digit.
 */

/**
 * What the database stores for a row. Its CHECK (transactions_base_amount_check)
 * allows only two states: pending, where every base_* column is null, and converted,
 * where none is. So `base_currency` alone says whether there is an amount, and in
 * which currency; nothing else needs checking here.
 */
export interface StoredAmountRow {
  type: 'income' | 'expense';
  /** The currency the amount was entered in. */
  currency: string;
  base_amount: number | null;
  base_currency: string | null;
}

export interface PeriodTotals {
  income: number;
  expenses: number;
  /** Rows in the period with no stored amount in `baseCurrency` yet (T10). */
  pendingCount: number;
  /** The entry currencies of every row in the period, sorted (T7). */
  currencies: string[];
}

/** The row's stored amount in `baseCurrency`, or null when it has none yet. */
export function storedBaseAmount(
  row: Pick<StoredAmountRow, 'base_amount' | 'base_currency'>,
  baseCurrency: string
): number | null {
  return row.base_currency === baseCurrency ? row.base_amount : null;
}

const toCents = (amount: number) => Math.round(amount * 100);

export function periodTotals(rows: readonly StoredAmountRow[], baseCurrency: string): PeriodTotals {
  let incomeCents = 0;
  let expenseCents = 0;
  let pendingCount = 0;
  const currencies = new Set<string>();

  for (const row of rows) {
    currencies.add(row.currency);
    const amount = storedBaseAmount(row, baseCurrency);
    if (amount === null) {
      pendingCount += 1;
      continue;
    }
    if (row.type === 'income') incomeCents += toCents(amount);
    else expenseCents += toCents(amount);
  }

  return {
    income: incomeCents / 100,
    expenses: expenseCents / 100,
    pendingCount,
    currencies: [...currencies].sort(),
  };
}

export interface StoredTotal {
  /** The stored amounts of the rows, added up. */
  total: number;
  /** Rows in `total`. */
  count: number;
  /** Rows with no stored amount in `baseCurrency` yet, not in `total`. */
  pending: number;
}

/** The stored amounts added up per key (a category, a value), in whole cents. */
export function storedTotalsBy<T extends Pick<StoredAmountRow, 'base_amount' | 'base_currency'>, K>(
  rows: readonly T[],
  baseCurrency: string,
  keyOf: (row: T) => K
): Map<K, StoredTotal> {
  const totals = new Map<K, StoredTotal>();
  for (const row of rows) {
    const entry = totals.get(keyOf(row)) ?? { total: 0, count: 0, pending: 0 };
    const stored = storedBaseAmount(row, baseCurrency);
    if (stored === null) entry.pending += 1;
    else {
      entry.total = (toCents(entry.total) + toCents(stored)) / 100;
      entry.count += 1;
    }
    totals.set(keyOf(row), entry);
  }
  return totals;
}

/** Columns every caller of `periodTotals` must select. */
export const STORED_AMOUNT_COLUMNS = 'type, currency, base_amount, base_currency';

/** A row that has its stored amount: the only kind a calculation accepts. */
export type Converted<T> = T & { base_amount: number };

/**
 * The rows that have a stored amount, for the calculations that add or compare
 * `base_amount` themselves (a budget limit is in the base currency, so what it is
 * compared with must be too). A row not converted yet is left out, and the type says
 * so: a calculation that takes `Converted` rows does not compile with any others.
 */
export function convertedRows<T extends { base_amount: number | null }>(
  rows: readonly T[]
): Array<Converted<T>> {
  return rows.filter((row): row is Converted<T> => row.base_amount !== null);
}

type CategoryRow = { category_id: string; base_amount: number | null };

/**
 * The rows "what you usually spend" may be worked out from, in the base currency:
 * without any category that has an amount still waiting. With a month only half
 * counted its usual spending would come out too low, and "over your usual" would be a
 * claim nobody checked. Such a category has no baseline until its amounts convert.
 */
export function knownHistory<T extends CategoryRow>(rows: readonly T[]): Array<Converted<T>> {
  const unknown = new Set(rows.filter((r) => r.base_amount === null).map((r) => r.category_id));
  return convertedRows(rows).filter((r) => !unknown.has(r.category_id));
}

/**
 * T10 where this month is compared with a budget or with the usual spending: the
 * amounts missing from the figures. All that wait this month, and, for a category with
 * spending and no budget of its own, those its usual spending waits for.
 */
export function waitingInComparison(
  currentMonth: readonly CategoryRow[],
  history: readonly CategoryRow[],
  budgets: { has(categoryId: string): boolean }
): number {
  const spentIn = new Set(convertedRows(currentMonth).map((r) => r.category_id));
  const waits = (r: CategoryRow) => r.base_amount === null;
  return (
    currentMonth.filter(waits).length +
    history.filter((r) => waits(r) && spentIn.has(r.category_id) && !budgets.has(r.category_id))
      .length
  );
}
