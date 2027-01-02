/**
 * Story 13.1: Household Creation & Database Foundation
 * Custom Hook: useHousehold
 *
 * Fetches the authenticated user's household (with their role), or null.
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { HouseholdWithRole } from '@/types/database.types';

interface HouseholdResponse {
  data: HouseholdWithRole | null;
}

export interface UseHouseholdResult {
  household: HouseholdWithRole | null;
  /**
   * An answer was read, now or before. With `household: null` it means "in no household", even
   * when a later refresh failed; without it, null means only that nobody has answered yet.
   */
  isKnown: boolean;
  isLoading: boolean;
  /** A read is under way, also one that refreshes an answer already shown. */
  isValidating: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<HouseholdResponse>;
}

export function useHousehold(): UseHouseholdResult {
  const { data, error, isLoading, isValidating, mutate } = useSWR<HouseholdResponse>(
    '/api/households',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch household');
      }
      return response.json();
    }
  );

  return {
    household: data?.data ?? null,
    isKnown: data !== undefined,
    isLoading,
    isValidating,
    error,
    mutate,
  };
}
