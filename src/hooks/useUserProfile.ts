'use client';

/**
 * Shared hook for user profile data.
 *
 * One SWR key and ONE fetcher for every reader of the profile (the header, the home page's hero,
 * the preferences): 17-6 found the home page asking for it three times on every load, because
 * this hook fetched directly, once per mounted component, and useUserPreferences fetched again.
 * It bypassed SWR to dodge a cache clash: readers stored different shapes under the same key
 * (fixed 2026-12-19: every reader stores the profile itself, `fetchProfile` below).
 *
 * `refreshProfile()` (after a profile edit or a new picture) revalidates that one key.
 */

import { useCallback, useEffect } from 'react';
import useSWR from 'swr';
import type { UserProfile } from '@/types/user.types';

const PROFILE_KEY = '/api/user/profile';

/**
 * The profile itself. The ONLY fetcher for PROFILE_KEY: a second one storing another shape
 * breaks every reader. An answer that is not JSON (a sign-in redirect's HTML page) is an ERROR,
 * never null: a cached null would give everyone the default preferences (euro) with no error,
 * the shape of the bug that showed a person on USD euro signs (2026-12-19).
 */
export async function fetchProfile(url: string): Promise<UserProfile | null> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Profile fetch failed (${res.status})`);
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Profile answer is not JSON (signed out?)');
  }
  const json = await res.json();
  return (json.data ?? null) as UserProfile | null;
}

/**
 * Revalidators of the mounted readers. They all read ONE key, so one of them is asked: every
 * reader then shows the new answer (a mutate-driven refetch is not deduplicated, so asking each
 * would send one request per mounted reader).
 */
const profileListeners = new Set<() => void>();

/** Refetch the profile for everyone who shows it: one request. */
export function refreshProfile() {
  const [first] = profileListeners;
  first?.();
}

export function useUserProfile(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<UserProfile | null>(
    enabled ? PROFILE_KEY : null,
    fetchProfile
  );

  useEffect(() => {
    if (!enabled) return;
    const listener = () => {
      mutate().catch(() => {
        // swallow-ok: a failed refetch keeps the profile shown; the hook's `error` says so.
      });
    };
    profileListeners.add(listener);
    return () => {
      profileListeners.delete(listener);
    };
  }, [enabled, mutate]);

  const refetch = useCallback(() => mutate(), [mutate]);
  return {
    data: data ?? null,
    error: error as Error | undefined,
    isLoading,
    mutate: refetch,
  };
}

export { PROFILE_KEY };
