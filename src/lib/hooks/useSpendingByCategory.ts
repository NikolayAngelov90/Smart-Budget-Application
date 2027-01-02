'use client';

/**
 * useSpendingByCategory Hook
 * Story 5.3: Monthly Spending by Category (Pie/Donut Chart)
 *
 * SWR hook for fetching spending breakdown by category
 */

import useSWR from 'swr';
import { clientTimeZoneParam } from '@/lib/utils/date';
import { useClientToday } from '@/lib/hooks/useClientToday';
import type { DashboardPeriod } from '@/lib/utils/dashboardPeriod';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

/** PREFIX, not a whole key — requests carry `?today=` and may carry `?period=`. */
export const SPENDING_BY_CATEGORY_KEY = '/api/dashboard/spending-by-category';

/**
 * API response type for spending by category
 */
export interface SpendingByCategoryResponse {
  month: string; // YYYY-MM format
  /** The window the server actually aggregated — label from this, not from the
   *  pending selection (see the hook's note below). */
  period?: DashboardPeriod;
  /** The window's real bounds, `yyyy-MM-dd`. Used by the drill-down (D2).
   *
   *  Optional on purpose, and NOT because the route may omit them — it always
   *  sends both. The localStorage cache provider can replay a response
   *  persisted by an earlier build that predates these fields, so the client
   *  has to cope with their absence. Callers must guard rather than assume. */
  start?: string;
  end?: string;
  total: number; // Total expenses for the window
  categories: Array<{
    category_id: string;
    /** Null: "No category" (lib/categories/noCategory.ts). */
    category_name: StoredCategoryName | null;
    category_key?: SystemCategoryKey | null;
    /** False when another member shares it. */
    isOwn?: boolean;
    category_color: string;
    total: number;
    percentage: number; // 0-100
    transaction_count: number;
  }>;
  /** The currency the amounts are in. Optional for the same reason as the bounds. */
  baseCurrency?: string;
  /** Expenses with no stored amount in it yet, in none of the figures (T10). */
  pendingCount?: number;
}

/**
 * Fetcher function for SWR
 * @param url - API endpoint URL
 * @returns Spending by category response
 */
async function fetcher(url: string): Promise<SpendingByCategoryResponse> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error('Failed to fetch spending by category');
  }

  return response.json();
}

/**
 * Hook return type
 */
export interface UseSpendingByCategoryResult {
  data: SpendingByCategoryResponse | undefined;
  error: Error | undefined;
  isLoading: boolean;
  mutate: () => void;
}

/**
 * Custom hook for fetching spending by category with SWR
 *
 * HP-1: the key now ALWAYS carries the client's local `?today=`. The route has
 * accepted it since the deferred-work batch — but this hook never sent it, so
 * the fix was live on the categories screen (which fetches the URL directly)
 * and inert on the dashboard. The two screens then disagreed: at 01:30 on the
 * 1st, a UTC+3 user saw an empty categories screen and a donut still showing
 * the whole of last month. Same endpoint, same user, two answers, no error.
 *
 * @param month - Optional month in YYYY-MM format (an explicit drill-down; wins over `period`)
 * @param period - Optional dashboard period (defaults server-side to `month`)
 * @returns Spending data, error, loading state, and mutate function
 */
export function useSpendingByCategory(
  month?: string,
  period?: DashboardPeriod
): UseSpendingByCategoryResult {
  // HP-7: live local day, so the key rolls over at midnight in an idle tab.
  const today = useClientToday();
  const params = new URLSearchParams();
  if (month) {
    params.set('month', month);
  } else if (period) {
    params.set('period', period);
  }
  params.set('today', today);
  // The server trusts the ZONE over the claimed day — see resolveClientToday.
  const tz = clientTimeZoneParam();
  if (tz) params.set('tz', tz);
  const url = `${SPENDING_BY_CATEGORY_KEY}?${params.toString()}`;

  const { data, error, isLoading, mutate } = useSWR<SpendingByCategoryResponse>(url, fetcher, {
    // Deduplicate requests within 5 seconds for reasonable caching
    dedupingInterval: 5000,
    // Revalidate when window regains focus
    revalidateOnFocus: true,
    // Revalidate on network reconnect
    revalidateOnReconnect: true,
    // Revalidate on mount
    revalidateOnMount: true,
    // Keep previous data while revalidating
    keepPreviousData: true,
    // Disable automatic revalidation interval (we'll use Realtime instead)
    refreshInterval: 0,
  });

  return {
    data,
    error,
    isLoading,
    mutate,
  };
}
