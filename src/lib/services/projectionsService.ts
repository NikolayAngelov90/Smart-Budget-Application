/**
 * Projections Service
 * Story 11.4: Annualized Spending Projections
 *
 * Computes annualized spending projections per category based on the last
 * 1–3 complete calendar months of expense data.
 *
 * Architecture compliance:
 * - All functions accept supabase client as parameter (NEVER create their own) — M1 from 11.2
 * - DB errors throw (never silently return empty) — M4 from 11.2
 * - Amounts are the stored base amounts; the answer names their currency
 * - No ! non-null assertions — optional chaining used throughout
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CategoryProjection, ProjectionsResponse } from '@/types/database.types';
import { storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { toLocalISODate } from '@/lib/utils/date';
import { NO_CATEGORY_COLOR, NO_CATEGORY_ID } from '@/lib/categories/noCategory';
import type { Category } from '@/types/database.types';

type ProjectedCategory = Pick<Category, 'id' | 'name' | 'color' | 'system_key' | 'user_id'>;

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Returns true if the user has at least 1 expense transaction before the current
 * calendar month (i.e., at least 1 complete past month of data exists).
 *
 * @throws on DB error — never silently returns false
 */
export async function hasEnoughDataForProjections(
  supabase: SupabaseClient,
  userId: string
): Promise<boolean> {
  const now = new Date();
  const currentMonthStart = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));

  const { data, error } = await supabase
    .from('transactions')
    .select('date')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .lt('date', currentMonthStart)
    .limit(1);

  if (error) throw error;

  return (data?.length ?? 0) > 0;
}

/**
 * Computes annualized spending projections per category.
 *
 * Algorithm:
 * 1. Fetch transactions from last 3 complete calendar months (current period)
 * 2. Fetch transactions from prior 3 complete calendar months (previous period for trend)
 * 3. Aggregate by category; compute monthly avg, annual projection, trend
 * 4. Sort by annual_projection descending
 */
export async function getAnnualizedProjections(
  supabase: SupabaseClient,
  userId: string,
  baseCurrency: string
): Promise<ProjectionsResponse> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-indexed

  // Current period: up to 3 complete calendar months before current month
  const currentPeriodEnd = new Date(currentYear, currentMonth, 0); // last day of previous month
  const currentPeriodStart = new Date(currentYear, currentMonth - 3, 1); // 3 months back

  // Previous period: 3 months before the current period (for trend)
  const prevPeriodEnd = new Date(currentYear, currentMonth - 3, 0); // last day of month before current period
  const prevPeriodStart = new Date(currentYear, currentMonth - 6, 1); // 6 months back

  // Run both period queries in parallel
  const [currentResult, prevResult] = await Promise.all([
    supabase
      .from('transactions')
      .select(
        `category_id, date, ${STORED_AMOUNT_COLUMNS}, categories(id, name, color, system_key, user_id)`
      )
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('date', toLocalISODate(currentPeriodStart))
      .lte('date', toLocalISODate(currentPeriodEnd))
      .order('date', { ascending: true }),

    supabase
      .from('transactions')
      .select(
        `category_id, date, ${STORED_AMOUNT_COLUMNS}, categories(id, name, color, system_key, user_id)`
      )
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('date', toLocalISODate(prevPeriodStart))
      .lte('date', toLocalISODate(prevPeriodEnd))
      .order('date', { ascending: true }),
  ]);

  if (currentResult.error) throw currentResult.error;
  if (prevResult.error) throw prevResult.error;

  // Only what is converted: a month that is only waiting must not be divided by.
  const converted = <T extends { base_currency: string | null }>(rows: T[]) =>
    rows.filter((tx) => tx.base_currency === baseCurrency);
  const currentTxns = converted(currentResult.data);
  const prevTxns = converted(prevResult.data);
  const pendingCount =
    currentResult.data.length + prevResult.data.length - currentTxns.length - prevTxns.length;

  // Count distinct calendar months in current period data
  const distinctMonths = new Set(currentTxns.map((tx) => tx.date.substring(0, 7)));
  const months_analyzed = Math.max(1, distinctMonths.size);

  // The stored base amounts per category, in both periods
  // (the expenses whose category the person cannot read are one row, "No category")
  const categoryOfRow = (tx: { categories: unknown }) => tx.categories as ProjectedCategory | null;
  const rowOf = (tx: { category_id: string; categories: unknown }) =>
    categoryOfRow(tx) ? tx.category_id : NO_CATEGORY_ID;
  const currTotals = storedTotalsBy(currentTxns, baseCurrency, rowOf);
  const prevTotals = storedTotalsBy(prevTxns, baseCurrency, rowOf);
  const categoryOf = new Map(currentTxns.map((tx) => [rowOf(tx), categoryOfRow(tx)]));

  // Count distinct months in previous period for its monthly avg
  const prevDistinctMonths = new Set(prevTxns.map((tx) => tx.date.substring(0, 7)));
  const prevMonthsAnalyzed = Math.max(1, prevDistinctMonths.size);

  // Build projections array
  const projections: CategoryProjection[] = [];
  for (const [catId, { total, count }] of currTotals) {
    const category = categoryOf.get(catId);
    const monthly_avg = Math.round((total / months_analyzed) * 100) / 100;
    const annual_projection = Math.round(monthly_avg * 12 * 100) / 100;

    // Compute trend
    let trend: CategoryProjection['trend'] = 'new';
    let trend_percentage: number | null = null;
    const prevEntry = prevTotals.get(catId);
    if (prevEntry && prevEntry.total > 0) {
      const prevMonthlyAvg = prevEntry.total / prevMonthsAnalyzed;
      const pct = Math.round(((monthly_avg - prevMonthlyAvg) / prevMonthlyAvg) * 100);
      trend_percentage = pct;
      if (Math.abs(pct) < 5) {
        trend = 'stable';
      } else if (pct > 0) {
        trend = 'up';
      } else {
        trend = 'down';
      }
    }

    projections.push({
      category_id: catId,
      category_name: category?.name ?? null,
      category_key: category?.system_key ?? null,
      ...(category && { isOwn: category.user_id === userId }),
      category_color: category?.color ?? NO_CATEGORY_COLOR,
      monthly_avg,
      annual_projection,
      transaction_count: count,
      is_recurring: false,
      trend,
      trend_percentage,
    });
  }

  // Sort by annual_projection descending
  projections.sort((a, b) => b.annual_projection - a.annual_projection);

  return { projections, hasEnoughData: true, months_analyzed, baseCurrency, pendingCount };
}
