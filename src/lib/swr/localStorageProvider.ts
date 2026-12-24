/**
 * SWR localStorage provider for offline cache persistence
 * Stores SWR cache in browser localStorage to persist data across page refreshes
 * Implements cache size monitoring (max 50MB) and expiration
 */

import { toLocalISODate } from '@/lib/utils/date';
import { readOwnerCookie, SAVED_OWNER_KEY } from '@/lib/auth/cacheOwner';

const CACHE_SIZE_LIMIT = 50 * 1024 * 1024; // 50MB in bytes

const CACHE_KEY_PREFIX = 'smart-budget-swr-cache';
/** Removed when the saved cache is cleared (another tab listens for that, see Providers). */
export const CACHE_METADATA_KEY = 'smart-budget-cache-metadata';
// Increment to invalidate stale cache when data shapes change
const CACHE_VERSION = 5;
const CACHE_VERSION_KEY = 'smart-budget-cache-version';

interface CacheMetadata {
  cacheTimestamp: number;
  totalSize: number;
  keys: string[];
  /**
   * key -> last write time, for LRU eviction.
   *
   * Added in HP-7. Before this the provider had no recency information at all,
   * so on reaching the size limit it printed a warning and silently stopped
   * persisting anything new — the cache froze rather than rotating.
   */
  lastAccess?: Record<string, number>;
}

/**
 * A persisted key that pins a specific calendar day, e.g.
 * `/api/budgets?today=2026-08-11`.
 *
 * Six or so of these are minted every day (budgets, wishlist, what-if,
 * forecast, score, spending-by-category × period), and nothing ever removed
 * them: `metadata.keys` only grew. That made `includes()` an O(n) scan plus a
 * full metadata re-serialise on EVERY cache write, and made
 * `loadPersistedEntries()` read and re-hydrate every dead day at mount.
 */
const DATED_KEY = /[?&]today=(\d{4}-\d{2}-\d{2})/;

/**
 * Calculate approximate size of a value in bytes
 */
function getItemSize(value: string): number {
  // Approximate size: 2 bytes per character (UTF-16)
  return value.length * 2;
}

/**
 * Get current cache metadata from localStorage
 */
function getCacheMetadata(): CacheMetadata {
  // Check if we're in a browser environment
  if (typeof window === 'undefined') {
    return {
      cacheTimestamp: Date.now(),
      totalSize: 0,
      keys: [],
    };
  }

  try {
    const metadata = localStorage.getItem(CACHE_METADATA_KEY);
    if (metadata) {
      return JSON.parse(metadata);
    }
  } catch (error) {
    console.warn('Failed to parse cache metadata:', error);
  }

  return {
    cacheTimestamp: Date.now(),
    totalSize: 0,
    keys: [],
  };
}

/**
 * Update cache metadata in localStorage
 */
function updateCacheMetadata(metadata: CacheMetadata): void {
  // Check if we're in a browser environment
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(CACHE_METADATA_KEY, JSON.stringify(metadata));
  } catch (error) {
    console.error('Failed to update cache metadata:', error);
  }
}

/**
 * Check if cache size exceeds limit
 */
export function isCacheOverLimit(): boolean {
  const metadata = getCacheMetadata();
  return metadata.totalSize > CACHE_SIZE_LIMIT;
}

/**
 * Get current cache size in MB
 */
export function getCacheSizeMB(): number {
  const metadata = getCacheMetadata();
  return metadata.totalSize / (1024 * 1024);
}

/**
 * The service worker caches that can hold a person's answers: only "api-cache", from installs
 * before 2026-12-24 (no rule writes it now; src/lib/pwa/runtimeCaching.ts). Cleared with the saved
 * cache: on sign-out, on /login, and when the saved cache belongs to someone else. The page caches
 * ("others", "start-url") hold shells only (no server component reads a person's data; a test
 * guards it), so they stay, and offline use survives a sign-in (review A4).
 */
export const PERSONAL_SW_CACHES = ['api-cache'];

export async function clearServiceWorkerCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await Promise.all(PERSONAL_SW_CACHES.map((name) => caches.delete(name)));
  } catch (error) {
    // The Cache API refused (private mode, a storage error): nothing more can be done here.
    console.error('Failed to clear service worker caches:', error);
  }
}

/**
 * Clear all SWR cache from localStorage
 * Called on logout to prevent data leakage
 */
export function clearSWRCache(): void {
  // Check if we're in a browser environment
  if (typeof window === 'undefined') {
    return;
  }
  void clearServiceWorkerCaches();

  try {
    // Scan ALL localStorage keys and remove any with our prefix.
    // This catches orphaned entries even if metadata was lost/corrupted.
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));

    // Remove metadata, and whose cache it was
    localStorage.removeItem(CACHE_METADATA_KEY);
    localStorage.removeItem(SAVED_OWNER_KEY);
  } catch (error) {
    console.error('Failed to clear SWR cache:', error);
  }
}

/**
 * Drop persisted entries pinned to a day that is not today.
 *
 * The size-based LRU alone would not fix this: these entries are small, so the
 * cache could hold thousands of dead days without ever reaching 50MB, while
 * every write paid an O(n) `includes()` scan and every mount re-hydrated the
 * lot. A yesterday-key is also worthless by definition — nothing will ever
 * request it again, because the key embeds the day.
 *
 * Runs once per mount, before hydration, so the dead days never reach SWR.
 */
function pruneStaleDatedKeys(metadata: CacheMetadata): CacheMetadata {
  const today = toLocalISODate(new Date());
  const stale = metadata.keys.filter((key) => {
    const match = DATED_KEY.exec(key);
    return match !== null && match[1] !== today;
  });

  if (stale.length === 0) return metadata;

  const access = { ...(metadata.lastAccess ?? {}) };
  let freed = 0;
  for (const key of stale) {
    const stored = localStorage.getItem(`${CACHE_KEY_PREFIX}-${key}`);
    if (stored) freed += getItemSize(stored);
    localStorage.removeItem(`${CACHE_KEY_PREFIX}-${key}`);
    delete access[key];
  }

  const staleSet = new Set(stale);
  const pruned: CacheMetadata = {
    ...metadata,
    keys: metadata.keys.filter((k) => !staleSet.has(k)),
    lastAccess: access,
    totalSize: Math.max(metadata.totalSize - freed, 0),
  };
  updateCacheMetadata(pruned);
  return pruned;
}

/**
 * Read the persisted SWR entries from localStorage.
 *
 * Returns the `[key, state]` pairs (state is SWR's stored cache value, i.e.
 * `{ data, ... }`). Runs the cache-version invalidation first so a shape bump
 * wipes stale entries. Call this AFTER mount (see `Providers`) and seed the
 * live cache with `mutate`, rather than preloading the provider map — preloading
 * makes the first client render differ from the server (React #418) and forced
 * the old provider-swap-after-mount that orphaned in-flight requests.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadPersistedEntries(): Array<[string, any]> {
  if (typeof window === 'undefined') {
    return [];
  }

  // Invalidate stale cache when the version changes (e.g., data shape updates).
  try {
    const storedVersion = localStorage.getItem(CACHE_VERSION_KEY);
    if (storedVersion !== String(CACHE_VERSION)) {
      clearSWRCache();
      localStorage.setItem(CACHE_VERSION_KEY, String(CACHE_VERSION));
      return [];
    }
  } catch {
    // swallow-ok: storage is blocked (private mode, disabled cookies), so start with
    // no persisted cache, which is exactly the uncached behaviour: every key is
    // fetched fresh. Persisting a cache whose version cannot be checked would be worse.
    return [];
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const entries: Array<[string, any]> = [];
  try {
    const metadata = pruneStaleDatedKeys(getCacheMetadata());
    metadata.keys.forEach((key) => {
      try {
        const item = localStorage.getItem(`${CACHE_KEY_PREFIX}-${key}`);
        if (item) {
          entries.push([key, JSON.parse(item)]);
        }
      } catch (error) {
        console.warn(`Failed to load cached item ${key}:`, error);
      }
    });
  } catch (error) {
    console.error('Failed to read SWR cache from localStorage:', error);
  }
  return entries;
}

/**
 * SWR localStorage provider — a persistent Map.
 *
 * The map starts EMPTY (no synchronous preload) so the first client render
 * matches the server, letting this provider be attached from the very first
 * render (a stable cache, never swapped). Fresh writes are persisted to
 * localStorage; the persisted data is re-seeded after mount via
 * `loadPersistedEntries` + `mutate` (see `Providers`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function localStorageProvider(): Map<string, any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const map = new Map<string, any>();

  // Check if we're in a browser environment
  if (typeof window === 'undefined') {
    return map;
  }

  // Override Map.set to persist to localStorage
  const originalSet = map.set.bind(map);
  map.set = (key: string, value: unknown) => {
    // If not in browser environment, just use in-memory map
    if (typeof window === 'undefined') {
      return originalSet(key, value);
    }

    // Only PERSIST states that actually carry data. SWR writes transient
    // loading/error states (data === undefined) constantly; persisting those
    // would overwrite good cached data with an empty state — clobbering it before
    // the post-mount hydration can read it — and would also cache error-as-empty
    // (which poisons the cache). Such states still update the in-memory map.
    const hasData =
      typeof value === 'object' &&
      value !== null &&
      'data' in value &&
      (value as { data?: unknown }).data !== undefined;
    if (!hasData) {
      return originalSet(key, value);
    }

    // Saved only for the person signed in now (the owner cookie), and never into a cache recorded
    // as someone else's: another tab still holding the previous person's figures in memory must
    // not write them under the next person's name (review P2). In memory it still updates.
    try {
      const owner = readOwnerCookie(document.cookie);
      const recorded = localStorage.getItem(SAVED_OWNER_KEY);
      if (!owner || (recorded !== null && recorded !== owner)) {
        return originalSet(key, value);
      }
    } catch {
      // swallow-ok: storage is blocked, so nothing is saved anyway; memory still updates.
      return originalSet(key, value);
    }

    try {
      const serialized = JSON.stringify(value);
      const itemSize = getItemSize(serialized);

      // Get current metadata
      const metadata = getCacheMetadata();

      // Check if adding this item would exceed cache size limit
      const existingItem = localStorage.getItem(`${CACHE_KEY_PREFIX}-${key}`);
      const existingSize = existingItem ? getItemSize(existingItem) : 0;
      const newTotalSize = metadata.totalSize - existingSize + itemSize;

      let projectedSize = newTotalSize;

      if (projectedSize > CACHE_SIZE_LIMIT) {
        // Evict least-recently-written entries until this one fits.
        //
        // This used to warn and return, which froze the cache: nothing new was
        // ever persisted again, with only a console message to say so. Evicting
        // is what the original TODO intended and what a size limit implies.
        const access = metadata.lastAccess ?? {};
        const evictable = metadata.keys
          .filter((k) => k !== key)
          .sort((a, b) => (access[a] ?? 0) - (access[b] ?? 0));

        for (const victim of evictable) {
          if (projectedSize <= CACHE_SIZE_LIMIT) break;
          const stored = localStorage.getItem(`${CACHE_KEY_PREFIX}-${victim}`);
          localStorage.removeItem(`${CACHE_KEY_PREFIX}-${victim}`);
          projectedSize -= stored ? getItemSize(stored) : 0;
          metadata.keys = metadata.keys.filter((k) => k !== victim);
          delete access[victim];
        }
        metadata.lastAccess = access;

        if (projectedSize > CACHE_SIZE_LIMIT) {
          // A single entry larger than the whole budget. Keep it in memory and
          // leave the persisted cache as it is.
          console.warn(
            `Cache entry too large to persist: ${(itemSize / (1024 * 1024)).toFixed(2)}MB`
          );
          updateCacheMetadata({ ...metadata, totalSize: Math.max(projectedSize - itemSize, 0) });
          return originalSet(key, value);
        }
      }

      // Save to localStorage, and whose figures these are when that is not recorded yet (a cache
      // started on /login, where nobody was signed in, belongs to whoever signed in since).
      localStorage.setItem(`${CACHE_KEY_PREFIX}-${key}`, serialized);
      if (localStorage.getItem(SAVED_OWNER_KEY) === null) {
        const owner = readOwnerCookie(document.cookie);
        if (owner) localStorage.setItem(SAVED_OWNER_KEY, owner);
      }
      // ...and which shape they have. Without it the next load reads a missing version as an
      // old one and wipes everything: a cache started on /login (cleared there, version never
      // written) was forgotten on the first reload after every sign-in (found by the browser
      // check of 2026-12-24).
      if (localStorage.getItem(CACHE_VERSION_KEY) !== String(CACHE_VERSION)) {
        localStorage.setItem(CACHE_VERSION_KEY, String(CACHE_VERSION));
      }

      // Update metadata
      if (!metadata.keys.includes(key)) {
        metadata.keys.push(key);
      }
      metadata.lastAccess = { ...(metadata.lastAccess ?? {}), [key]: Date.now() };
      metadata.totalSize = projectedSize;
      metadata.cacheTimestamp = Date.now();
      updateCacheMetadata(metadata);
    } catch (error) {
      console.error(`Failed to cache item ${key}:`, error);
      // If localStorage is full or unavailable, still update in-memory cache
    }

    return originalSet(key, value);
  };

  // Override Map.delete to remove from localStorage
  const originalDelete = map.delete.bind(map);
  map.delete = (key: string) => {
    // If not in browser environment, just use in-memory map
    if (typeof window === 'undefined') {
      return originalDelete(key);
    }

    try {
      const item = localStorage.getItem(`${CACHE_KEY_PREFIX}-${key}`);
      if (item) {
        const itemSize = getItemSize(item);
        localStorage.removeItem(`${CACHE_KEY_PREFIX}-${key}`);

        // Update metadata
        const metadata = getCacheMetadata();
        metadata.keys = metadata.keys.filter((k) => k !== key);
        metadata.totalSize -= itemSize;
        updateCacheMetadata(metadata);
      }
    } catch (error) {
      console.error(`Failed to delete cached item ${key}:`, error);
    }

    return originalDelete(key);
  };

  // Override Map.clear to clear localStorage
  const originalClear = map.clear.bind(map);
  map.clear = () => {
    clearSWRCache();
    return originalClear();
  };

  return map;
}

/**
 * Get cache timestamp from metadata
 * Returns null if no cache exists
 */
export function getCacheTimestamp(): number | null {
  const metadata = getCacheMetadata();
  return metadata.keys.length > 0 ? metadata.cacheTimestamp : null;
}
