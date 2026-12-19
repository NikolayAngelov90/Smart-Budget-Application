/**
 * Spending by Category API Route
 * Story 5.3: Monthly Spending by Category (Pie/Donut Chart)
 * HP-1: `?period=` support, so the donut follows the dashboard period selector.
 *
 * GET /api/dashboard/spending-by-category?period=week|month|quarter|year
 * GET /api/dashboard/spending-by-category?month=YYYY-MM   (explicit drill-down)
 * Returns expense breakdown by category for pie/donut chart visualization
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/utils/logger';
import { toLocalISODate, resolveClientToday } from '@/lib/utils/date';
import {
  isDashboardPeriod,
  resolvePeriodRanges,
  type DashboardPeriod,
} from '@/lib/utils/dashboardPeriod';
import { periodTotals, storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

// Force dynamic rendering and disable caching for real-time data
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface SpendingByCategoryResponse {
  /** YYYY-MM of the window's anchor month. Kept for back-compat: the
   *  categories screen and the drill-down links read it. */
  month: string;
  /** The window actually aggregated. The client labels from THIS, never from
   *  its own pending selection — `keepPreviousData` holds the outgoing
   *  figures on screen while the next window loads, so labelling by selection
   *  prints "This year" over last month's money (the Story 16-6 lesson). */
  period: DashboardPeriod;
  /** The window's real bounds as `yyyy-MM-dd`.
   *
   *  D2: the drill-down needs these. It used to navigate with `month`, which is
   *  only the ANCHOR month — so clicking a slice worth a year of spend opened a
   *  single month's transactions and the totals disagreed with no explanation. */
  start: string;
  end: string;
  total: number; // Total expenses for the window
  categories: Array<{
    category_id: string;
    category_name: StoredCategoryName;
    category_key?: SystemCategoryKey | null;
    /** False when another member shares it. */
    isOwn?: boolean;
    category_color: string;
    amount: number;
    percentage: number; // 0-100
    transaction_count: number;
  }>;
  /** Currencies step 6: the currency every amount above is in. */
  baseCurrency: string;
  /** Expenses of the window with no stored amount in it yet, in none of them (T10). */
  pendingCount: number;
}

/**
 * GET handler for spending by category
 * Aggregates expense transactions grouped by category with percentages
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Verify authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const periodParam = searchParams.get('period');

    // `?month=` is validated for the same reason `?period=` has a fallback: a
    // chart that renders the default window beats one that renders an error.
    // Unvalidated, `?month=banana` became an Invalid Date, `getFullYear()` was
    // NaN, and `NaN-NaN-NaN` reached the DATE filter — Postgres rejected it and
    // the whole donut 500'd. `?period=` got that reasoning and the parameter
    // that WINS over it did not.
    const rawMonth = searchParams.get('month');
    const monthParam = rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : null;

    // The server runs UTC; `transactions.date` holds the client's LOCAL day, so
    // a window derived from the server clock is wrong for anyone east or west of
    // UTC for part of every day. Clamped to +/-1 day server-side.
    const currentDate = monthParam
      ? new Date(`${monthParam}-01T00:00:00`)
      : resolveClientToday(searchParams.get('today'), searchParams.get('tz'));

    // An explicit ?month= is a drill-down at a named month and always wins; it
    // has no meaningful "week" or "year" reading. Otherwise the dashboard
    // period selects the window. An UNRECOGNISED period falls back to `month`
    // rather than 400-ing: this feeds a chart, and a chart that renders the
    // default window beats one that renders an error because a stale client
    // sent a period this build no longer knows.
    const period: DashboardPeriod =
      !monthParam && isDashboardPeriod(periodParam) ? periodParam : 'month';

    const { current } = resolvePeriodRanges(period, currentDate);
    const windowStart = monthParam
      ? new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)
      : current.start;
    const windowEnd = monthParam
      ? new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0, 23, 59, 59)
      : current.end;

    // Expenses with their category, and the amount the database stored in the person's
    // base currency: the same amounts, and the same computation, as the main card.
    const baseCurrency = await readBaseCurrency(supabase, user.id);
    const { data: transactions, error: transactionsError } = await supabase
      .from('transactions')
      .select(
        `
        category_id,
        ${STORED_AMOUNT_COLUMNS},
        categories (
          id,
          name,
          color,
          system_key,
          user_id
        )
      `
      )
      .eq('user_id', user.id)
      .eq('type', 'expense')
      // `yyyy-MM-dd` strings, never toISOString(): `transactions.date` is a DATE
      // column, and local midnight through toISOString() lands on the PREVIOUS
      // UTC day for anyone east of UTC, bleeding a day of spend across the edge.
      .gte('date', toLocalISODate(windowStart))
      .lte('date', toLocalISODate(windowEnd));

    if (transactionsError) {
      logger.error('Dashboard', 'Error fetching transactions:', transactionsError);
      return NextResponse.json({ error: 'Failed to fetch spending data' }, { status: 500 });
    }

    // A category the person can no longer see has no slice
    const rows = transactions.flatMap((row) =>
      row.categories ? [{ ...row, category: row.categories }] : []
    );
    const { expenses: totalExpenses, pendingCount } = periodTotals(rows, baseCurrency);
    const totals = storedTotalsBy(rows, baseCurrency, (row) => row.category_id);
    const categoryOf = new Map(rows.map((row) => [row.category_id, row.category]));

    const categories = [...categoryOf].flatMap(([categoryId, category]) => {
      const { amount, count } = totals.get(categoryId)!;
      // Only amounts that are not converted yet: counted above, no slice of 0.
      if (count === 0) return [];
      return [
        {
          category_id: categoryId,
          category_name: category.name,
          category_key: category.system_key,
          isOwn: category.user_id === user.id,
          category_color: category.color,
          amount,
          transaction_count: count,
          percentage: totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0,
        },
      ];
    });

    // Sort by amount descending (highest spending first)
    categories.sort((a, b) => b.amount - a.amount);

    // Format response
    const response: SpendingByCategoryResponse = {
      month: `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`,
      period,
      start: toLocalISODate(windowStart),
      end: toLocalISODate(windowEnd),
      total: totalExpenses,
      categories,
      baseCurrency,
      pendingCount,
    };

    return NextResponse.json(response);
  } catch (error) {
    logger.error('Dashboard', 'Unexpected error in spending-by-category API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
