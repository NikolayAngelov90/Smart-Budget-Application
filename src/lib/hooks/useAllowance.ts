/**
 * Story 13.6: Personal Allowance System
 * Custom Hook: useAllowance
 *
 * Fetches the authenticated user's allowance status (allowance + spent + remaining).
 * Owner-only on the server — no other member can ever receive this data.
 */

import useSWR, { type KeyedMutator } from 'swr';
import type { AllowanceStatus } from '@/types/database.types';

interface AllowanceResponse {
  data: AllowanceStatus;
}

export interface UseAllowanceResult {
  status: AllowanceStatus | null;
  isLoading: boolean;
  error: Error | undefined;
  mutate: KeyedMutator<AllowanceResponse>;
}

export const ALLOWANCE_KEY = '/api/allowance';

/**
 * `enabled: false` reads nothing (17-6): the transaction form is mounted closed on every page,
 * and its allowance tag is only needed once it is open (spec section 3, "Data on load").
 */
export function useAllowance({ enabled = true }: { enabled?: boolean } = {}): UseAllowanceResult {
  const { data, error, isLoading, mutate } = useSWR<AllowanceResponse>(
    enabled ? ALLOWANCE_KEY : null,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch allowance');
      }
      return response.json();
    }
  );

  return {
    status: data?.data ?? null,
    isLoading,
    error,
    mutate,
  };
}
