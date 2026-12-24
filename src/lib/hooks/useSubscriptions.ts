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
  count: number;
}

interface UseSubscriptionsResult {
  subscriptions: DetectedSubscription[];
  removed: DetectedSubscription[];
  /** False when the removed list could not be read: then nobody knows whether it is empty. */
  removedKnown: boolean;
  hasHistory: boolean;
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
    hasHistory: data?.hasHistory ?? false,
    isLoading,
    error,
    mutate,
  };
}
