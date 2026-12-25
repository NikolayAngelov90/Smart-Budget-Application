/**
 * Story 8.3: Settings Page and Account Management
 * Story 10-3: Multi-Currency User Settings & Configuration
 * Custom Hook: useUserPreferences
 *
 * Fetches and provides user preferences (date format, currency format, etc.)
 */

import useSWR from 'swr';
import { PROFILE_KEY, fetchProfile } from '@/hooks/useUserProfile';
import type { UserProfile, UserPreferences } from '@/types/user.types';

interface UseUserPreferencesResult {
  preferences: UserPreferences | null;
  isLoading: boolean;
  error: Error | undefined;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  currency_format: 'EUR',
  date_format: 'MM/DD/YYYY',
  onboarding_completed: false,
  language: 'en',
  weekly_digest_enabled: true,
  push_nudges_enabled: false,
  quiet_hours_start: 22,
  quiet_hours_end: 8,
};

/**
 * Hook to fetch and access user preferences
 * Uses SWR for caching and automatic updates
 *
 * The cache entry is SHARED: useUserProfile (the header) and useSettingsProfile
 * write the profile itself into it. So this stores the profile itself too. It used
 * to store the whole `{ data: profile }` answer; whenever the header wrote last, no
 * preferences were found here and everybody got the defaults: every amount of a
 * person on USD was shown with a euro sign (found 2026-12-19, currencies step 5).
 */
export function useUserPreferences(): UseUserPreferencesResult {
  // The one fetcher of the key (17-6), so the header, the hero and this share one request.
  const { data, error, isLoading } = useSWR<UserProfile | null>(PROFILE_KEY, fetchProfile);

  return {
    preferences: data?.preferences || DEFAULT_PREFERENCES,
    isLoading,
    error,
  };
}
