/**
 * Currencies step 4: the PDF report's figures, built from the STORED base amounts.
 *
 * This used to live inside the settings screen and add raw `amount`s of mixed
 * currencies, then print them as the person's currency. Now the totals come from
 * `periodTotals`, the computation the dashboard uses, and the categories and the
 * top 5 use the same stored amount per row. A row not converted yet is in none
 * of them; it is counted (`pendingCount`) so the report says so (T10).
 */

import { NO_CATEGORY_COLOR } from '@/lib/categories/noCategory';
import type { PDFReportData } from '@/types/export.types';
import { periodTotals, storedBaseAmount, type StoredAmountRow } from '@/lib/money/periodTotals';

export interface ReportCategory {
  id: string;
  color: string;
}

export interface ReportTransaction<C extends ReportCategory> extends StoredAmountRow {
  date: string;
  notes: string | null;
  category: C | null;
}

export interface MonthlyReportInput<C extends ReportCategory> {
  month: string;
  baseCurrency: string;
  transactions: readonly ReportTransaction<C>[];
  /** The name a category is shown under (null: the person cannot read it, noCategory.ts). */
  nameOf: (category: C | null) => string;
}

const cents = (amount: number) => Math.round(amount * 100);

export function buildMonthlyReport<C extends ReportCategory>({
  month,
  baseCurrency,
  transactions,
  nameOf,
}: MonthlyReportInput<C>): PDFReportData {
  const totals = periodTotals(transactions, baseCurrency);

  // The expenses that have a stored amount, each with it.
  const expenses = transactions.flatMap((tx) => {
    if (tx.type !== 'expense') return [];
    const base_amount = storedBaseAmount(tx, baseCurrency);
    return base_amount === null ? [] : [{ tx, base_amount }];
  });

  // By category, not by name: two categories can have one name.
  const byCategory = new Map<string | undefined, { category: C | null; cents: number }>();
  for (const { tx, base_amount } of expenses) {
    const entry = byCategory.get(tx.category?.id) ?? { category: tx.category, cents: 0 };
    entry.cents += cents(base_amount);
    byCategory.set(tx.category?.id, entry);
  }

  const categories = Array.from(byCategory.values())
    .map(({ category, cents: total }) => ({
      name: nameOf(category),
      total: total / 100,
      percentage: totals.expenses > 0 ? (total / 100 / totals.expenses) * 100 : 0,
      color: category?.color ?? NO_CATEGORY_COLOR,
    }))
    .sort((a, b) => b.total - a.total);

  const topTransactions = [...expenses]
    .sort((a, b) => b.base_amount - a.base_amount)
    .slice(0, 5)
    .map(({ tx, base_amount }) => ({
      date: tx.date,
      category: nameOf(tx.category),
      base_amount,
      notes: tx.notes || '',
    }));

  return {
    month,
    baseCurrency,
    currencies: totals.currencies,
    pendingCount: totals.pendingCount,
    summary: {
      totalIncome: totals.income,
      totalExpenses: totals.expenses,
      netBalance: (cents(totals.income) - cents(totals.expenses)) / 100,
    },
    categories,
    topTransactions,
  };
}
