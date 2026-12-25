/**
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 * Custom Hook: useSubscriptions
 *
 * Fetches detected subscriptions for the authenticated user.
 * Uses SWR for caching and automatic revalidation.
 */

import useSWR from 'swr';
import type { DetectedSubscription } from '@/types/database.types';

interface SubscriptionsResponse {
  data: DetectedSubscription[];
  /**
   * Removed by the person ('dismissed'). Missing in a response cached by an older build;
   * null when only that list could not be read. Both hide the "Removed" list.
   */
  removed?: DetectedSubscription[] | null;
  hasHistory: boolean;
  /** The day of the latest expense, or null for none; missing in an older cached response. */
  lastExpenseOn?: string | null;
  count: number;
}

interface UseSubscriptionsResult {
  subscriptions: DetectedSubscription[];
  removed: DetectedSubscription[];
  /** False when the removed list could not be read: then nobody knows whether it is empty. */
  removedKnown: boolean;
  /** The server said the removed list could not be read (null), not an older cached answer. */
  removedFailed: boolean;
  hasHistory: boolean;
  /**
   * The day of the person's latest expense (yyyy-MM-dd), for `countsInTotals`. Null when there
   * is none, and when an older cached answer lacks it (then nothing is called overdue).
   */
  lastExpenseOn: string | null;
  isLoading: boolean;
  error: Error | undefined;
  /** Resolves once the list has been fetched again. */
  mutate: () => Promise<unknown>;
}

/**
 * Hook to fetch and manage detected subscriptions.
 * Returns subscriptions sorted by status then amount (desc).
 */
export function useSubscriptions(): UseSubscriptionsResult {
  const { data, error, isLoading, mutate } = useSWR<SubscriptionsResponse>(
    '/api/subscriptions',
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch subscriptions');
      }
      return response.json();
    }
  );

  return {
    subscriptions: data?.data || [],
    removed: data?.removed ?? [],
    removedKnown: Array.isArray(data?.removed),
    removedFailed: data?.removed === null,
    hasHistory: data?.hasHistory ?? false,
    lastExpenseOn: data?.lastExpenseOn ?? null,
    isLoading,
    error,
    mutate,
  };
}
