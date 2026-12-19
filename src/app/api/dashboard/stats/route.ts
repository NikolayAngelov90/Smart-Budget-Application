/**
 * Dashboard Stats API Route
 * Story 5.2: Financial Summary Cards
 * Story 16.6: period selector (week / month / quarter / year)
 *
 * GET /api/dashboard/stats?period=week|month|quarter|year
 * GET /api/dashboard/stats?month=YYYY-MM   (still supported)
 * Returns aggregated financial stats for dashboard (balance, income, expenses, trends)
 */

import { NextRequest, NextResponse } from 'next/server';
import { format } from 'date-fns';
import { createClient } from '@/lib/supabase/server';
import { calculateTrend } from '@/lib/utils/currency';
import { logger } from '@/lib/utils/logger';
import { periodTotals, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import { resolveClientToday } from '@/lib/utils/date';
import {
  isDashboardPeriod,
  resolvePeriodRanges,
  type DashboardPeriod,
} from '@/lib/utils/dashboardPeriod';

// Force dynamic rendering and disable caching for real-time data
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface DashboardStatsResponse {
  balance: number;
  income: {
    current: number;
    previous: number;
    trend: number;
  };
  expenses: {
    current: number;
    previous: number;
    trend: number;
  };
  month: string; // YYYY-MM format
  /** Story 16.6: which window `current` covers. */
  period: DashboardPeriod;
  /** Inclusive yyyy-MM-dd bounds of `current`, for display and debugging. */
  periodStart: string;
  periodEnd: string;
  /** Currencies step 4: the currency every figure above is in. */
  baseCurrency: string;
  /**
   * Rows in the CURRENT window with no stored amount in `baseCurrency` yet. They
   * are not in the figures above, and the screen says so (T10) when this is > 0.
   */
  pendingCount: number;
}

/**
 * GET handler for dashboard stats
 * Aggregates income/expense data for the selected period and the preceding one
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

    // Get query parameters
    const { searchParams } = new URL(request.url);
    const monthParam = searchParams.get('month');
    const periodParam = searchParams.get('period');
    // Unknown values fall back to 'month' rather than 400ing: the period is a
    // display preference, and a stale bookmark should still render a dashboard.
    const period: DashboardPeriod = isDashboardPeriod(periodParam) ? periodParam : 'month';
    // The base currency the amounts are stored in, from the profile and not from the
    // request: the page asks before it knows the person's currency, and can be one
    // change behind. `currency` in the URL only keeps the pages' cache keys apart.
    const baseCurrency = await readBaseCurrency(supabase, user.id);

    // Calculate the date ranges.
    // transactions.date is a DATE column, so compare against plain YYYY-MM-DD strings —
    // toISOString() shifts local midnight into the previous UTC day on non-UTC servers.
    //
    // `month=YYYY-MM` pins the window to that calendar month and always uses
    // month-over-month, exactly as before this story; `period` is ignored then.
    //
    // `comparePartial` truncates the previous window to the same elapsed days,
    // so a part-finished current window is not compared against a complete one.
    // Only period-driven requests opt in: the no-param and `month=` paths are
    // pre-16.6 callers and keep their original whole-window comparison.
    const currentDate = monthParam
      ? new Date(`${monthParam}-01T00:00:00`)
      : resolveClientToday(searchParams.get('today'), searchParams.get('tz'));
    const ranges = resolvePeriodRanges(monthParam ? 'month' : period, currentDate, {
      comparePartial: !monthParam && periodParam !== null,
    });
    const { start: currentMonthStart, end: currentMonthEnd } = ranges.current;
    const { start: previousMonthStart, end: previousMonthEnd } = ranges.previous;

    // Query current month aggregation
    const { data: currentData, error: currentError } = await supabase
      .from('transactions')
      .select(STORED_AMOUNT_COLUMNS)
      .eq('user_id', user.id)
      .gte('date', format(currentMonthStart, 'yyyy-MM-dd'))
      .lte('date', format(currentMonthEnd, 'yyyy-MM-dd'));

    if (currentError) {
      logger.error('Dashboard', 'Error fetching current month stats:', currentError);
      return NextResponse.json({ error: 'Failed to fetch current month stats' }, { status: 500 });
    }

    // Query previous month aggregation
    const { data: previousData, error: previousError } = await supabase
      .from('transactions')
      .select(STORED_AMOUNT_COLUMNS)
      .eq('user_id', user.id)
      .gte('date', format(previousMonthStart, 'yyyy-MM-dd'))
      .lte('date', format(previousMonthEnd, 'yyyy-MM-dd'));

    if (previousError) {
      logger.error('Dashboard', 'Error fetching previous month stats:', previousError);
      return NextResponse.json({ error: 'Failed to fetch previous month stats' }, { status: 500 });
    }

    // Currencies step 4: the stored base amounts, summed by the one shared
    // computation the CSV and the PDF use too. Nothing is converted here.
    const currentAggregates = periodTotals(currentData || [], baseCurrency);
    const previousAggregates = periodTotals(previousData || [], baseCurrency);

    // Calculate trends
    const incomeTrend = calculateTrend(currentAggregates.income, previousAggregates.income);
    const expensesTrend = calculateTrend(currentAggregates.expenses, previousAggregates.expenses);

    // Calculate balance (income - expenses)
    // In cents, like the totals: two-decimal floats subtracted can leave a 0.0000001.
    const balance = Math.round((currentAggregates.income - currentAggregates.expenses) * 100) / 100;

    // Format response
    const response: DashboardStatsResponse = {
      balance,
      income: {
        current: currentAggregates.income,
        previous: previousAggregates.income,
        trend: incomeTrend,
      },
      expenses: {
        current: currentAggregates.expenses,
        previous: previousAggregates.expenses,
        trend: expensesTrend,
      },
      // The month the window STARTS in — with a period, `currentDate` (today)
      // no longer describes the data. Unchanged for the month/no-param paths.
      month: format(currentMonthStart, 'yyyy-MM'),
      period: monthParam ? 'month' : period,
      periodStart: format(currentMonthStart, 'yyyy-MM-dd'),
      periodEnd: format(currentMonthEnd, 'yyyy-MM-dd'),
      baseCurrency,
      pendingCount: currentAggregates.pendingCount,
    };

    return NextResponse.json(response);
  } catch (error) {
    logger.error('Dashboard', 'Unexpected error in dashboard stats API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
