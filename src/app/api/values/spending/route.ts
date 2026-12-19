/**
 * API Route: Values-context spending view
 * Story 14.2: Values-Context Spending View
 *
 * GET /api/values/spending — the caller's current-month expense grouped by their values
 * (Story 14.1 plan), with per-value share + trend vs last month + misalignment flags.
 * Owner-scoped (auth client, user_id = caller); no household data.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getValuesPlan } from '@/lib/services/valuesService';
import { computeValuesSpending } from '@/lib/ai/valuesSpendingEngine';
import { logger } from '@/lib/utils/logger';
import { periodTotals, storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import type { ValuesSpendingResponse, ValuesSpendingView } from '@/types/database.types';
import { toLocalISODate } from '@/lib/utils/date';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const EMPTY_VIEW: ValuesSpendingView = {
  hasPlan: false,
  totalSpend: 0,
  values: [],
  unassigned: { amount: 0, percentage: 0 },
};

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    const baseCurrency = await readBaseCurrency(supabase, user.id);
    const answer = (data: ValuesSpendingView, pendingCount: number) =>
      NextResponse.json({ data, baseCurrency, pendingCount } satisfies ValuesSpendingResponse);

    const values = await getValuesPlan(user.id);
    if (values.length === 0) {
      return answer(EMPTY_VIEW, 0);
    }

    // Current + previous month windows. `transactions.date` is a DATE column ('YYYY-MM-DD'),
    // so we bucket by the YYYY-MM month KEY (timezone-independent) rather than parsing the
    // string into a Date — Date('YYYY-MM-DD') is UTC midnight and would misbucket rows on the
    // 1st of the month in non-UTC timezones. The DB query bounds just keep the result small.
    const now = new Date();
    const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const currentKey = monthKey(now);
    const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const prevKey = monthKey(prevMonthStart);

    const { data: transactions, error: txError } = await supabase
      .from('transactions')
      .select(`category_id, date, ${STORED_AMOUNT_COLUMNS}`)
      .eq('user_id', user.id)
      .eq('type', 'expense')
      .gte('date', toLocalISODate(prevMonthStart))
      .lt('date', toLocalISODate(nextMonthStart));

    if (txError) {
      logger.error('ValuesSpending', 'Error fetching transactions:', txError);
      return NextResponse.json({ error: { message: 'Failed to load spending' } }, { status: 500 });
    }

    // The stored base amounts of one month, per category
    const byCategory = (month: string): Record<string, number> => {
      const rows = transactions.filter((tx) => tx.date.slice(0, 7) === month);
      const totals = storedTotalsBy(rows, baseCurrency, (tx) => tx.category_id);
      return Object.fromEntries([...totals].map(([id, { amount }]) => [id, amount]));
    };
    const currentByCategory = byCategory(currentKey);
    const previousByCategory = byCategory(prevKey);

    const view = computeValuesSpending({ values, currentByCategory, previousByCategory });
    return answer(view, periodTotals(transactions, baseCurrency).pendingCount);
  } catch (error) {
    logger.error('ValuesSpending', 'Unexpected error in GET /api/values/spending:', error);
    return NextResponse.json({ error: { message: 'Internal server error' } }, { status: 500 });
  }
}
