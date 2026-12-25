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

import { useEffect } from 'react';
import useSWR from 'swr';
import type { UserProfile } from '@/types/user.types';

const PROFILE_KEY = '/api/user/profile';

/**
 * The profile itself, or null when the answer is not JSON (a sign-in redirect's HTML page).
 * The ONLY fetcher for PROFILE_KEY: a second one storing another shape breaks every reader.
 */
export async function fetchProfile(url: string): Promise<UserProfile | null> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Profile fetch failed (${res.status})`);
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  const json = await res.json();
  return (json.data ?? null) as UserProfile | null;
}

/** Revalidators of the mounted readers; one call refetches the key once (SWR dedupes). */
const profileListeners = new Set<() => void>();

/** Refetch the profile for everyone who shows it. */
export function refreshProfile() {
  profileListeners.forEach((listener) => listener());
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

  return {
    data: data ?? null,
    error: error as Error | undefined,
    isLoading,
    mutate: () => mutate(),
  };
}

export { PROFILE_KEY };
