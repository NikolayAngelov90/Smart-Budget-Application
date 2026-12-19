/**
 * Heatmap Service
 * Story 11.3: Spending Heatmap
 *
 * Aggregates daily expense spending for heatmap visualization.
 * All functions accept a Supabase client to enforce RLS (per code review M1 pattern from Story 11.2).
 */

import { storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailySpendingEntry, IntensityLevel } from '@/types/database.types';

/**
 * Fetches and aggregates daily expense spending for a given month.
 *
 * @param supabase - User-scoped Supabase client (required for RLS enforcement)
 * @param userId - The user's ID
 * @param year - The year (e.g., 2026)
 * @param month - The month (1-12)
 * @param baseCurrency - The person's base currency
 * @returns Daily spending sorted by date ascending, and how many amounts are waiting
 */
export async function getDailySpending(
  supabase: SupabaseClient,
  userId: string,
  year: number,
  month: number,
  baseCurrency: string
): Promise<{ data: DailySpendingEntry[]; pendingCount: number }> {
  const paddedMonth = String(month).padStart(2, '0');
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDay = `${year}-${paddedMonth}-01`;
  const lastDay = `${year}-${paddedMonth}-${String(daysInMonth).padStart(2, '0')}`;

  const { data, error } = await supabase
    .from('transactions')
    .select(`date, ${STORED_AMOUNT_COLUMNS}`)
    .eq('user_id', userId)
    .eq('type', 'expense')
    .gte('date', firstDay)
    .lte('date', lastDay)
    .order('date', { ascending: true });

  if (error) throw error;

  // The stored base amounts per day. A day with only amounts that are not converted
  // yet has no total to colour; they are counted instead (T10).
  const perDay = storedTotalsBy(data, baseCurrency, (tx) => tx.date as string);
  return {
    pendingCount: [...perDay.values()].reduce((sum, { pending }) => sum + pending, 0),
    data: [...perDay]
      .filter(([, { count }]) => count > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, { amount, count }]) => ({ date, total: amount, count })),
  };
}

/**
 * Checks if a user has enough transaction data to show the heatmap.
 * Returns true if the user has at least 7 distinct dates with expense transactions.
 *
 * @param supabase - User-scoped Supabase client (required for RLS enforcement)
 * @param userId - The user's ID
 */
export async function hasEnoughDataForHeatmap(
  supabase: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('transactions')
    .select('date')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .limit(200);

  if (error) throw error;
  if (!data) return false;

  const distinctDates = new Set(data.map((tx) => tx.date as string));
  return distinctDates.size >= 7;
}

/**
 * Determines the color intensity level (0-4) for a given spending amount
 * relative to the month's maximum daily spend.
 *
 * @param amount - The amount to evaluate
 * @param maxAmount - The maximum daily spend in the period
 * @returns IntensityLevel: 0 = no spending, 4 = highest spending
 */
export function getIntensityLevel(amount: number, maxAmount: number): IntensityLevel {
  if (amount === 0 || maxAmount === 0) return 0;
  const ratio = amount / maxAmount;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}
