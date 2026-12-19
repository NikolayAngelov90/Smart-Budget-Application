/**
 * Spending Trends API Route
 * Story 5.4: Spending Trends Over Time (Line Chart)
 *
 * GET /api/dashboard/trends?months=6
 * Returns monthly income/expense aggregation for line chart visualization
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { format } from 'date-fns';
import { logger } from '@/lib/utils/logger';
import { toLocalISODate } from '@/lib/utils/date';
import {
  periodTotals,
  STORED_AMOUNT_COLUMNS,
  type StoredAmountRow,
} from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import { getDateLocale } from '@/lib/utils/dateFormatter';
import { ENGLISH_SERVER_COPY } from '@/i18n/config';

// Force dynamic rendering and disable caching for real-time data
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface MonthlyTrendData {
  month: string; // YYYY-MM format
  monthLabel: string; // "Jan", "Feb", "Mar" for chart display
  income: number; // Total income for this month
  expenses: number; // Total expenses for this month
  net: number; // income - expenses
}

export interface SpendingTrendsResponse {
  months: MonthlyTrendData[]; // Last N months (default 6)
  startDate: string; // ISO date of first month
  endDate: string; // ISO date of last month
  /** Currencies step 6: the currency every figure above is in. */
  baseCurrency: string;
  /** Rows in the window with no stored amount in it yet, in no figure above (T10). */
  pendingCount: number;
}

/**
 * GET handler for spending trends
 * Aggregates income and expenses by month using SQL DATE_TRUNC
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

    // Get months parameter (default to 6)
    const { searchParams } = new URL(request.url);
    const monthsParam = searchParams.get('months');
    const monthsCount = monthsParam ? parseInt(monthsParam, 10) : 6;

    // Validate months parameter
    if (isNaN(monthsCount) || monthsCount < 1 || monthsCount > 24) {
      return NextResponse.json(
        { error: 'Invalid months parameter. Must be between 1 and 24.' },
        { status: 400 }
      );
    }

    // Calculate date range (last N months)
    const endDate = new Date();
    endDate.setHours(23, 59, 59, 999);

    const startDate = new Date(endDate);
    startDate.setMonth(startDate.getMonth() - monthsCount + 1);
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);

    // The amounts the database stored in the person's base currency, summed by the
    // one computation the main card, the CSV and the PDF use.
    const baseCurrency = await readBaseCurrency(supabase, user.id);

    const { data: transactions, error: transactionsError } = await supabase
      .from('transactions')
      .select(`date, ${STORED_AMOUNT_COLUMNS}`)
      .eq('user_id', user.id)
      .gte('date', toLocalISODate(startDate))
      .lte('date', toLocalISODate(endDate))
      .order('date', { ascending: true });

    if (transactionsError) {
      logger.error('Dashboard', 'Error fetching transactions:', transactionsError);
      return NextResponse.json({ error: 'Failed to fetch trends data' }, { status: 500 });
    }

    // Every month of the window, also those with nothing in them
    const monthMap = new Map<string, StoredAmountRow[]>();
    const currentMonth = new Date(startDate);
    while (currentMonth <= endDate) {
      monthMap.set(format(currentMonth, 'yyyy-MM'), []);
      currentMonth.setMonth(currentMonth.getMonth() + 1);
    }

    // `date` is a yyyy-MM-dd calendar day: its month is its first seven characters,
    // never `new Date(date)`, which is UTC midnight.
    for (const transaction of transactions) {
      monthMap.get(transaction.date.slice(0, 7))?.push(transaction);
    }
    const { pendingCount } = periodTotals(transactions, baseCurrency);

    // Convert to array and format
    const months: MonthlyTrendData[] = Array.from(monthMap.entries())
      .map(([monthKey, rows]) => {
        const { income, expenses } = periodTotals(rows, baseCurrency);
        const monthDate = new Date(`${monthKey}-01`);
        return {
          month: monthKey,
          // English, explicitly: SpendingTrendsChart re-localizes the month on the client (localMonthLabel).
          monthLabel: format(monthDate, 'MMM', { locale: getDateLocale(ENGLISH_SERVER_COPY) }),
          income,
          expenses,
          // In cents, like the totals.
          net: Math.round((income - expenses) * 100) / 100,
        };
      })
      .sort((a, b) => a.month.localeCompare(b.month));

    // Format response
    const response: SpendingTrendsResponse = {
      months,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      baseCurrency,
      pendingCount,
    };

    return NextResponse.json(response);
  } catch (error) {
    logger.error('Dashboard', 'Unexpected error in trends API:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
