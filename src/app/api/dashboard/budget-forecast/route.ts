/**
 * End-of-Month Budget Forecast API Route
 * Story 12.2: End-of-Month Budget Projections
 *
 * GET /api/dashboard/budget-forecast
 * Returns per-category end-of-month spending forecasts (method C4, forecastEngine.ts),
 * each against its resolved budget (ADR-025).
 *
 * Security:
 * - Authentication required (Supabase session)
 * - Row Level Security enforced via user-scoped client
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { computeEndOfMonthForecasts } from '@/lib/ai/forecastEngine';
import { AVERAGE_WINDOW_MONTHS } from '@/lib/ai/spendingAnalysis';
import { toLocalISODate, resolveClientToday } from '@/lib/utils/date';
import { convertedRows, knownHistory } from '@/lib/money/periodTotals';
import { NO_CATEGORY, NO_CATEGORY_ID, readableOrNone } from '@/lib/categories/noCategory';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import { logger } from '@/lib/utils/logger';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/dashboard/budget-forecast
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    // The server runs UTC; `transactions.date` holds the client's LOCAL day, so
    // a window derived from the server clock is wrong for anyone east or west of
    // UTC for part of every day. The ZONE is authoritative when sent;  is
    // the clamped fallback for clients that do not send one (HP-7).
    const today = resolveClientToday(
      new URL(request.url).searchParams.get('today'),
      new URL(request.url).searchParams.get('tz')
    );
    const currentMonthStart = toLocalISODate(new Date(today.getFullYear(), today.getMonth(), 1));
    const currentMonthEnd = toLocalISODate(new Date(today.getFullYear(), today.getMonth() + 1, 0));
    const threeMonthsAgo = toLocalISODate(
      new Date(today.getFullYear(), today.getMonth() - AVERAGE_WINDOW_MONTHS, 1)
    );

    // Fetch current-month, prior-3-months, categories, and explicit budgets in parallel
    const [currentResult, historicalResult, categoriesResult, budgetsResult, baseCurrency] =
      await Promise.all([
        supabase
          .from('transactions')
          .select('*')
          .eq('user_id', user.id)
          .eq('type', 'expense')
          .gte('date', currentMonthStart)
          .lte('date', currentMonthEnd),

        supabase
          .from('transactions')
          .select('*')
          .eq('user_id', user.id)
          .eq('type', 'expense')
          .gte('date', threeMonthsAgo)
          .lt('date', currentMonthStart),

        // Every category the caller can SEE, not only their own: they may spend in one
        // somebody else shared, and that spending is theirs (the transactions above are
        // own-only, and a category without any is skipped).
        supabase.from('categories').select('*'),

        // ADR-025: explicit personal budget limits (fallback to averages when absent)
        supabase
          .from('category_budgets')
          .select('category_id, limit_amount')
          .eq('user_id', user.id)
          .eq('period', 'monthly')
          .is('household_id', null),

        readBaseCurrency(supabase, user.id),
      ]);

    if (currentResult.error) throw currentResult.error;
    if (historicalResult.error) throw historicalResult.error;
    if (categoriesResult.error) throw categoriesResult.error;
    // Budgets are an optional enhancement (ADR-025): if the query fails (e.g. the
    // 032 migration isn't applied yet), degrade to the historical-average fallback
    // instead of taking the whole forecast down — same policy as the nudge path.
    if (budgetsResult.error) {
      logger.warn(
        'BudgetForecastAPI',
        'category_budgets unavailable, using averages:',
        budgetsResult.error
      );
    }

    // Limits are in the base currency, so the spending compared with them is too.
    // The expenses whose category the person cannot read are one row, "No category".
    const categories = categoriesResult.data ?? [];
    const readable = readableOrNone(categories);
    const currentRows = readable(currentResult.data ?? []);
    const historicalRows = readable(historicalResult.data ?? []);
    const currentMonthTransactions = convertedRows(currentRows);
    const historicalTransactions = knownHistory(historicalRows);
    const budgets = new Map<string, number>(
      (budgetsResult.error ? [] : (budgetsResult.data ?? [])).map((b) => [
        b.category_id,
        b.limit_amount,
      ])
    );

    // Every amount waiting for conversion, this month and in the 3 months before: with C4 a
    // category's history shapes its forecast whatever its spending or budget this month (an
    // unpaid bill has none), so a waiting history row anywhere means a partial forecast.
    const waits = (r: { base_amount: number | null }) => r.base_amount === null;
    const pendingCount = currentRows.filter(waits).length + historicalRows.filter(waits).length;

    if (currentMonthTransactions.length === 0) {
      return NextResponse.json({
        forecasts: [],
        hasCurrentMonthData: false,
        baseCurrency,
        pendingCount,
        generated_at: today.toISOString(),
      });
    }

    // A category with an amount waiting, this month or before, gets no forecast (partial:
    // suppress, never zero-fill).
    const pendingCategoryIds = new Set(currentRows.filter(waits).map((r) => r.category_id));
    const pendingHistoryCategoryIds = new Set(
      historicalRows.filter(waits).map((r) => r.category_id)
    );
    const forecasts = computeEndOfMonthForecasts({
      currentMonthTransactions,
      historicalTransactions,
      categories: [...categories, NO_CATEGORY],
      today,
      budgets,
      pendingCategoryIds,
      pendingHistoryCategoryIds,
    });

    const ownCategories = new Set(categories.filter((c) => c.user_id === user.id).map((c) => c.id));
    return NextResponse.json({
      forecasts: forecasts.map((f) =>
        f.category_id === NO_CATEGORY_ID ? f : { ...f, isOwn: ownCategories.has(f.category_id) }
      ),
      hasCurrentMonthData: true,
      baseCurrency,
      pendingCount,
      generated_at: today.toISOString(),
    });
  } catch (error) {
    logger.error('BudgetForecastAPI', 'Error computing forecast:', error);
    return NextResponse.json(
      { error: { message: 'Failed to compute budget forecast' } },
      { status: 500 }
    );
  }
}
