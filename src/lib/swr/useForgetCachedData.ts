'use client';

/**
 * Forget every cached figure: SWR's live cache in memory and the copy saved in localStorage.
 *
 * Used by the pages a person reaches when nobody is signed in in this tab (/login, /signup;
 * the middleware sends a signed-in person from them to /dashboard). Both sign-out paths reload
 * onto /login, which also ends any request still in flight (review P2). So
 * the next person to sign in in this browser never sees the previous person's figures, not even
 * for the moment before their own requests return (2026-12-24: the header's sign-out called
 * supabase.auth.signOut() directly and moved on without a reload, so the saved cache and the
 * live one both carried the previous person's data into the next session).
 */

import { useEffect } from 'react';
import { useSWRConfig } from 'swr';
import { clearOfflineCache } from '@/lib/services/offlineService';

export function useForgetCachedData(): void {
  const { cache } = useSWRConfig();
  useEffect(() => {
    // The provider is a Map (localStorageProvider); SWR's Cache type has no clear().
    (cache as unknown as Partial<Map<string, unknown>>).clear?.();
    clearOfflineCache();
  }, [cache]);
}
