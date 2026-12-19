/**
 * Story 12.5 / FR6: Seasonal & Cyclical Spending Awareness
 * Custom Hook: useSeasonalAwareness
 *
 * Fetches the 6-month seasonal outlook via SWR.
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { SeasonalAwarenessResponse, SeasonalMonth } from '@/types/database.types';

export interface UseSeasonalAwarenessResult {
  timeline: SeasonalMonth[];
  baselineMonthly: number;
  monthsAnalyzed: number;
  hasEnoughData: boolean;
  /** The currency the amounts are in ('' until there is an answer). */
  baseCurrency: string;
  /** Amounts that are not converted yet, in none of the figures (T10). */
  pendingCount: number;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<SeasonalAwarenessResponse>;
}

export function useSeasonalAwareness(): UseSeasonalAwarenessResult {
  const { data, error, isLoading, mutate } = useSWR<SeasonalAwarenessResponse>(
    '/api/dashboard/seasonal',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch seasonal awareness');
      }
      return response.json();
    }
  );

  return {
    timeline: data?.timeline ?? [],
    baselineMonthly: data?.baseline_monthly ?? 0,
    monthsAnalyzed: data?.months_analyzed ?? 0,
    hasEnoughData: data?.hasEnoughData ?? false,
    baseCurrency: data?.baseCurrency ?? '',
    pendingCount: data?.pendingCount ?? 0,
    isLoading,
    error,
    mutate,
  };
}
