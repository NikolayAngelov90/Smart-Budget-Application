'use client';

import { useEffect, useRef } from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig, useSWRConfig } from 'swr';
import theme from '@/theme';
import {
  CACHE_METADATA_KEY,
  localStorageProvider,
  loadPersistedEntries,
  clearSWRCache,
} from '@/lib/swr/localStorageProvider';
import { readOwnerCookie, SAVED_OWNER_KEY } from '@/lib/auth/cacheOwner';
import { createClient } from '@/lib/supabase/client';
import { clearOfflineCache } from '@/lib/services/offlineService';
import { usePWAAnalytics } from '@/hooks/usePWAAnalytics';
import { detectAndSetLocale } from '@/i18n/detectLocale';
import { TOAST_OPTIONS, ToastRegionLabels } from '@/components/common/LocalizedToast';
import { AppearanceSync, appearanceColorModeManager } from '@/lib/hooks/useAppearance';

/**
 * PWA Analytics wrapper component
 * Story 9-5: Initializes PWA event tracking at app root
 */
function PWAAnalyticsProvider({ children }: { children: React.ReactNode }) {
  usePWAAnalytics();
  return <>{children}</>;
}

/**
 * SWR configuration.
 *
 * The localStorage provider is attached from the FIRST render and never swapped.
 * Its map starts empty (matching the server, so no React #418 hydration
 * mismatch); persisted data is re-seeded after mount by `CacheSeeder`.
 *
 * This replaces the previous "attach the provider only after mount" approach,
 * which swapped the SWR cache mid-lifecycle and orphaned any request already
 * in flight from the first render — a full-page load / refresh of a data page
 * (most visibly /categories) then hung on its loading state forever even though
 * the API had returned 200 (PR #10).
 */
const SWR_OPTIONS = {
  revalidateOnFocus: true,
  revalidateOnReconnect: true,
  dedupingInterval: 2000,
  provider: localStorageProvider,
};

/**
 * Whether the saved figures belong to the person signed in now: the saved owner tag equals the
 * middleware's owner cookie (src/lib/auth/cacheOwner.ts). Missing or different: the saved cache,
 * its owner tag and the service worker's personal caches are forgotten, and the new owner is
 * recorded. Nothing is seeded then.
 */
function savedCacheBelongsToThisPerson(): boolean {
  const owner = readOwnerCookie(document.cookie);
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(SAVED_OWNER_KEY);
  } catch {
    // swallow-ok: storage is blocked, so nothing was saved here to show either way.
    return false;
  }
  if (owner && owner === saved) return true;
  clearSWRCache(); // the saved figures, their owner, and the service worker's answer caches
  try {
    if (owner) localStorage.setItem(SAVED_OWNER_KEY, owner);
  } catch {
    // swallow-ok: as above; the next save records the owner instead.
  }
  return false;
}

/**
 * Seeds the live SWR cache with the localStorage-persisted entries once, after mount, so saved
 * figures show at once AND each route is requested once (2026-12-24: the old seeder used
 * `mutate` for every key, which discards the request a mounted hook already has in flight, so
 * every route was fetched twice on every repeat visit).
 *
 * Why it works, against SWR 2.3 (`swr/dist/index`):
 *  - A hook starts its request in a LAYOUT effect and, in doing so, writes the key through SWR's
 *    setter, which records the key's server snapshot (INITIAL_CACHE) as it was: empty.
 *  - This seeder runs in a PASSIVE effect, so after every layout effect of the commit: each
 *    mounted hook's request is in flight and its server snapshot is already recorded.
 *  - It is rendered as the FIRST sibling, so its passive effect runs before those of the page
 *    below it, where React's useSyncExternalStore checks whether the store changed since render.
 *    That check sees the seeded data and re-renders with it: saved figures at once.
 *
 * Per key:
 *  - live data already there: left alone (a fresh answer is never replaced by saved data);
 *  - a live entry without data (a mounted hook, its request in flight): written with
 *    `cache.set`. Not `mutate`, which marks the key mutated and so discards that request.
 *    With `isLoading: false`: the request set it to true (no data then), and a component that
 *    waits on isLoading would show its skeleton instead of the saved figures (review P1);
 *  - no live entry (no hook yet: another page, or a part that hydrates later): `mutate` without
 *    revalidating. It costs no request (nothing is mounted to fetch), and it goes through SWR's
 *    setter, which records the server snapshot as empty, so a part that hydrates later still
 *    matches the server's HTML. When a hook for it mounts, it shows the data (not loading) and
 *    revalidates.
 */
function CacheSeeder() {
  const { cache, mutate } = useSWRConfig();
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;

    // Whose figures are saved here? Only the signed-in person's may show (the middleware's
    // owner cookie; src/lib/auth/cacheOwner.ts). Missing or different: forget them, seed nothing.
    if (!savedCacheBelongsToThisPerson()) return;

    for (const [key, state] of loadPersistedEntries()) {
      if (!state || state.data === undefined) continue;
      const current = cache.get(key);
      if (current && current.data !== undefined) continue;
      if (current) {
        cache.set(key, { ...current, data: state.data, isLoading: false });
      } else {
        mutate(key, state.data, { revalidate: false });
        const written = cache.get(key);
        if (written) cache.set(key, { ...written, isLoading: false, isValidating: false });
      }
    }
  }, [cache, mutate]);

  return null;
}

/**
 * Forgets the live cache in every open tab when the person signs out (review P3). The tab that
 * signs out reloads onto /login, which forgets both caches; another open tab would still hold
 * the previous person's figures in memory, and its next write (an error merged with the old
 * data) would save them again. So each tab clears its own live cache:
 *  - on the auth state SIGNED_OUT (the session ended, in this tab or detected here);
 *  - when another tab clears the saved cache (the `storage` event: its metadata key removed).
 */
function ForgetOnSignOut() {
  const { cache } = useSWRConfig();

  useEffect(() => {
    // The provider is a Map (localStorageProvider); SWR's Cache type has no clear().
    const live = cache as unknown as Partial<Map<string, unknown>>;
    const forget = () => live.clear?.();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || (event.key === CACHE_METADATA_KEY && event.newValue === null)) {
        forget();
      }
    };
    window.addEventListener('storage', onStorage);
    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        forget();
        clearOfflineCache();
      }
    });
    return () => {
      window.removeEventListener('storage', onStorage);
      subscription.unsubscribe();
    };
  }, [cache]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  // AC-10.1.6: Detect browser language on first visit
  useEffect(() => {
    detectAndSetLocale();
  }, []);

  return (
    <ChakraProvider
      theme={theme}
      colorModeManager={appearanceColorModeManager}
      toastOptions={TOAST_OPTIONS}
    >
      <ToastRegionLabels />
      <SWRConfig value={SWR_OPTIONS}>
        {/* First: its passive effect must run before any SWR hook's (see CacheSeeder). */}
        <CacheSeeder />
        <ForgetOnSignOut />
        {/* Applies the stored appearance app-wide. Mounted at the ROOT because
            the System option must keep following the OS on every screen, not
            only wherever the Settings control happens to be rendered. */}
        <AppearanceSync />
        <PWAAnalyticsProvider>{children}</PWAAnalyticsProvider>
      </SWRConfig>
    </ChakraProvider>
  );
}
