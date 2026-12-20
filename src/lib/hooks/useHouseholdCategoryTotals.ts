/**
 * Story 13.8: Shared Household Dashboard
 * Custom Hook: useHouseholdCategoryTotals
 *
 * Combined spending per shared household category (shared + category_only; private
 * excluded). Backed by the membership-gated household_category_period_totals RPC (Story 13.4)
 * via GET /api/households/category-totals — aggregates only, never individual rows.
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { HouseholdCategoryTotal } from '@/types/database.types';

interface CategoryTotalsResponse {
  data: HouseholdCategoryTotal[];
  baseCurrency: string;
  pendingCount: number;
}

export interface UseHouseholdCategoryTotalsResult {
  totals: HouseholdCategoryTotal[];
  /** The currency of every total: the household owner's base currency. */
  baseCurrency: string;
  /** Amounts not converted yet, in no total (T10). */
  pendingCount: number;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<CategoryTotalsResponse>;
}

export function useHouseholdCategoryTotals(): UseHouseholdCategoryTotalsResult {
  const { data, error, isLoading, mutate } = useSWR<CategoryTotalsResponse>(
    '/api/households/category-totals',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch household category totals');
      }
      return response.json();
    }
  );

  return {
    totals: data?.data ?? [],
    baseCurrency: data?.baseCurrency ?? '',
    pendingCount: data?.pendingCount ?? 0,
    isLoading,
    error,
    mutate,
  };
}
