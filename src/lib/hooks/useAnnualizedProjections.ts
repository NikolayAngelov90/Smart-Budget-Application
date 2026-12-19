/**
 * Story 11.4: Annualized Spending Projections
 * Custom Hook: useAnnualizedProjections
 *
 * Fetches annualized spending projections for the authenticated user.
 * Uses SWR for caching and automatic revalidation.
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { CategoryProjection, ProjectionsResponse } from '@/types/database.types';

interface UseAnnualizedProjectionsResult {
  projections: CategoryProjection[];
  hasEnoughData: boolean;
  months_analyzed: number;
  /** The currency the amounts are in ('' until there is an answer). */
  baseCurrency: string;
  /** Amounts that are not converted yet, in none of the figures (T10). */
  pendingCount: number;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<ProjectionsResponse>;
}

/**
 * Hook to fetch annualized spending projections.
 * Static SWR key — no parameters needed.
 */
export function useAnnualizedProjections(): UseAnnualizedProjectionsResult {
  const { data, error, isLoading, mutate } = useSWR<ProjectionsResponse>(
    '/api/dashboard/annualized-projections',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch projections');
      }
      return response.json();
    }
  );

  return {
    projections: data?.projections ?? [],
    hasEnoughData: data?.hasEnoughData ?? false,
    baseCurrency: data?.baseCurrency ?? '',
    pendingCount: data?.pendingCount ?? 0,
    months_analyzed: data?.months_analyzed ?? 0,
    isLoading,
    error,
    mutate,
  };
}
