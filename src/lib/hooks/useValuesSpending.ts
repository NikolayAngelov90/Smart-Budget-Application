/**
 * Story 14.2: Values-Context Spending View
 * Custom Hook: useValuesSpending
 *
 * The caller's current-month spend grouped by their values (Story 14.1 plan).
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { ValuesSpendingResponse, ValuesSpendingView } from '@/types/database.types';

export interface UseValuesSpendingResult {
  view: ValuesSpendingView | undefined;
  /** The currency the amounts are in ('' until there is an answer). */
  baseCurrency: string;
  /** Amounts that are not converted yet, in none of the figures (T10). */
  pendingCount: number;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<ValuesSpendingResponse>;
}

export function useValuesSpending(): UseValuesSpendingResult {
  const { data, error, isLoading, mutate } = useSWR<ValuesSpendingResponse>(
    '/api/values/spending',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch values spending');
      }
      return response.json();
    }
  );

  return {
    view: data?.data,
    baseCurrency: data?.baseCurrency ?? '',
    pendingCount: data?.pendingCount ?? 0,
    isLoading,
    error,
    mutate,
  };
}
