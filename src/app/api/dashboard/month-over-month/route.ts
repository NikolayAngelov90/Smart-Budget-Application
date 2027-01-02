/**
 * Month-over-Month Comparison API Route
 * Story 5.5: Month-over-Month Comparison Highlights
 *
 * GET /api/dashboard/month-over-month?month=YYYY-MM
 * Returns categories with significant spending changes (>20%) between current and previous month
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { logger } from '@/lib/utils/logger';
import { toLocalISODate } from '@/lib/utils/date';
import { storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import { NO_CATEGORY, readableOrNone } from '@/lib/categories/noCategory';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

// Force dynamic rendering and disable caching for real-time data
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface CategoryChangeData {
  categoryId: string;
  /** Null: the expenses whose category the person cannot read (noCategory.ts). */
  categoryName: StoredCategoryName | null;
  categoryKey?: SystemCategoryKey | null;
  /** False when another member shares it. */
  isOwn?: boolean;
  categoryColor: string;
  currentAmount: number; // Spending this month
  previousAmount: number; // Spending last month
  percentChange: number; // ((current - previous) / previous) * 100
  absoluteChange: number; // current - previous
  direction: 'increase' | 'decrease'; // For rendering up/down arrows
}

export interface MonthOverMonthResponse {
  changes: CategoryChangeData[]; // Filtered to significant changes (>20%)
  currentMonth: string; // YYYY-MM
  previousMonth: string; // YYYY-MM
  /** Currencies step 6: the currency every amount above is in. */
  baseCurrency: string;
  /**
   * Expenses of the two months with no stored amount in it yet (T10). Their
   * categories are not compared: a month that is only waiting would read as 0, and
   * the other as a 100% change.
   */
  pendingCount: number;
}

/**
 * GET handler for month-over-month comparison
 * Aggregates spending by category for current and previous month, calculates changes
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

    // Get month parameter (default to current month)
    const { searchParams } = new URL(request.url);
    const monthParam = searchParams.get('month');

    // Validate month parameter format (YYYY-MM)
    if (monthParam && !/^\d{4}-\d{2}$/.test(monthParam)) {
      return NextResponse.json(
        { error: 'Invalid month format. Expected YYYY-MM (e.g., 2025-11)' },
        { status: 400 }
      );
    }

    // Parse month or default to current
    const currentMonthDate = monthParam ? new Date(`${monthParam}-01`) : new Date();
    const previousMonthDate = subMonths(currentMonthDate, 1);

    // Calculate date ranges
    const currentStart = startOfMonth(currentMonthDate);
    const currentEnd = endOfMonth(currentMonthDate);
    const previousStart = startOfMonth(previousMonthDate);
    const previousEnd = endOfMonth(previousMonthDate);

    // Format for response
    const currentMonth = format(currentMonthDate, 'yyyy-MM');
    const previousMonth = format(previousMonthDate, 'yyyy-MM');

    const baseCurrency = await readBaseCurrency(supabase, user.id);

    // Query current month transactions
    const { data: currentTransactions, error: currentError } = await supabase
      .from('transactions')
      .select(`category_id, ${STORED_AMOUNT_COLUMNS}`)
      .eq('user_id', user.id)
      .eq('type', 'expense')
      .gte('date', toLocalISODate(currentStart))
      .lte('date', toLocalISODate(currentEnd));

    if (currentError) {
      logger.error('Dashboard', 'Error fetching current month transactions:', currentError);
      return NextResponse.json({ error: 'Failed to fetch current month data' }, { status: 500 });
    }

    // Query previous month transactions
    const { data: previousTransactions, error: previousError } = await supabase
      .from('transactions')
      .select(`category_id, ${STORED_AMOUNT_COLUMNS}`)
      .eq('user_id', user.id)
      .eq('type', 'expense')
      .gte('date', toLocalISODate(previousStart))
      .lte('date', toLocalISODate(previousEnd));

    if (previousError) {
      logger.error('Dashboard', 'Error fetching previous month transactions:', previousError);
      return NextResponse.json({ error: 'Failed to fetch previous month data' }, { status: 500 });
    }

    // Get all unique category IDs
    const categoryIds = new Set(
      [...currentTransactions, ...previousTransactions].map((row) => row.category_id)
    );

    // Fetch category details
    const { data: categories, error: categoriesError } = await supabase
      .from('categories')
      .select('id, name, color, system_key, user_id')
      .in('id', Array.from(categoryIds));

    if (categoriesError) {
      logger.error('Dashboard', 'Error fetching categories:', categoriesError);
      return NextResponse.json({ error: 'Failed to fetch categories' }, { status: 500 });
    }

    // The stored base amounts per category, through the one shared computation
    const readable = readableOrNone(categories);
    const byCategory = (rows: typeof currentTransactions) =>
      storedTotalsBy(readable(rows), baseCurrency, (row) => row.category_id);
    const currentMap = byCategory(currentTransactions);
    const previousMap = byCategory(previousTransactions);
    const pendingCount = [...currentMap.values(), ...previousMap.values()].reduce(
      (count, { pending }) => count + pending,
      0
    );

    // Calculate changes and filter to significant ones (>20%)
    const changes: CategoryChangeData[] = [];

    for (const category of [...categories, NO_CATEGORY]) {
      const current = currentMap.get(category.id);
      const previous = previousMap.get(category.id);
      if (current?.pending || previous?.pending) continue; // counted, not compared
      const currentAmount = current?.total ?? 0;
      const previousAmount = previous?.total ?? 0;

      // Skip if both months have zero spending (an amount can be stored as 0.00)
      if (currentAmount === 0 && previousAmount === 0) {
        continue;
      }

      // From nothing to something is shown as a 100% increase
      const percentChange =
        previousAmount === 0 ? 100 : ((currentAmount - previousAmount) / previousAmount) * 100;

      const absoluteChange = Math.round((currentAmount - previousAmount) * 100) / 100;

      // Filter to significant changes only (>20% absolute)
      if (Math.abs(percentChange) > 20) {
        changes.push({
          categoryId: category.id,
          categoryName: category.name,
          categoryKey: category.system_key,
          ...('user_id' in category && { isOwn: category.user_id === user.id }),
          categoryColor: category.color,
          currentAmount,
          previousAmount,
          percentChange,
          absoluteChange,
          direction: currentAmount > previousAmount ? 'increase' : 'decrease',
        });
      }
    }

    // Sort by absolute percent change (most significant first)
    changes.sort((a, b) => Math.abs(b.percentChange) - Math.abs(a.percentChange));

    // Limit to top 5
    const topChanges = changes.slice(0, 5);

    // Format response
    const response: MonthOverMonthResponse = {
      changes: topChanges,
      currentMonth,
      previousMonth,
      baseCurrency,
      pendingCount,
    };

    return NextResponse.json(response);
  } catch (error) {
    logger.error('Dashboard', 'Unexpected error in month-over-month API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
