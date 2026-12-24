# One request per route on a repeat visit, saved figures at once (2026-12-24)

Niki's decision (2026-12-24): fix the double fetch in its own PR before 17-6, because it doubles what the home page loads on every repeat visit. **Not by trading saved figures for a loading state: the goal is both, saved figures at once AND one request per route.** Verify against:

- the server render (no React #418), including parts that hydrate late;
- the hung-page bug from PR #10, with a regression test;
- offline: saved figures still show;
- signing out and in as another person: never the previous person's data;
- a key whose saved data is stale: it is replaced when the request returns.

Measure first and repeat visits, 5 loads each, before and after. If no version gives both, stop and show the options.

## The cause

`CacheHydrator` wrapped the page and, after mount, seeded each saved key with `mutate(key, data, { revalidate: true })`. A mounted hook had already started its request in a layout effect. `mutate` marks the key as mutated, so SWR discards that request on return (race protection), and `revalidate: true` sends a second one. Every route was fetched twice on every visit that had a saved cache.

## The fix

`CacheSeeder` in `src/app/providers.tsx`, rendered as the **first sibling** inside `SWRConfig`, seeds in a **passive** effect. Against SWR 2.3:

- A hook starts its request in a layout effect, writing the key through SWR's setter. That records the key's server snapshot (`INITIAL_CACHE`) as empty. A passive effect runs after every layout effect of the commit, so by then each mounted hook's request is in flight and its server snapshot is recorded.
- As the first sibling, its passive effect runs before those of the page below it, where React's `useSyncExternalStore` checks whether the store changed since render. That check sees the seeded data and re-renders with it.

What it does with each saved key:

- **Live data already present:** left alone.
- **Live entry without data** (a mounted hook, request in flight): `cache.set`, with no mutation mark, so the request stands.
- **No live entry** (no hook yet: another page, or a part that hydrates later): `mutate` without revalidating. That costs no request, and it goes through SWR's setter, so a later-hydrating part's server snapshot stays empty and matches the server's HTML.

Lead credit: Niki's lead was a seeder as an earlier sibling, writing to the cache directly. Testing it against SWR's source changed one detail. A layout effect before the hooks' layout effects would write before their first SWR write, so the recorded server snapshot would be the saved data, and a part that hydrates later would mismatch the server (#418). A passive effect keeps the first-sibling ordering without that risk.

## Found on the way: the previous person's figures (pre-existing, fixed here)

The header's sign-out called `supabase.auth.signOut()` directly. The app's `signOut()`, which clears the saved cache, was used by no screen. It then moved to /login without a reload, and sign-in moves on without a reload too. So both the saved cache and SWR's live cache carried the previous person's data into the next session.

Fix: `useForgetCachedData()` (`src/lib/swr/useForgetCachedData.ts`) on /login and /signup clears SWR's live cache and the saved copy. Both sign-out paths end on /login, and the middleware sends any signed-out visit there, so this one place covers sign-out, an expired session, and an OAuth sign-in (which starts on /login).

## Evidence

**Local production build** (`node scripts/local-only/app.mjs --production`, local database), one throwaway person with a month of spending, removed afterwards. Main is at 7ca0154; the fix is this branch. Script: a Playwright look, 5 first visits (saved cache emptied before each) and 5 repeat visits per route.

| Check                                                                                                                                            | Main (before)                            | This branch (after)    |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- | ---------------------- |
| /dashboard API calls, first visit                                                                                                                | 18, 18, 18, 18, 18                       | 18, 18, 18, 18, 18     |
| /dashboard API calls, repeat visit                                                                                                               | 30, 30, 30, 30, 30                       | **18, 18, 18, 18, 18** |
| /insights API calls, first visit                                                                                                                 | 16, 16, 16, 16, 16                       | 16, 16, 16, 16, 16     |
| /insights API calls, repeat visit                                                                                                                | 31, 31, 31, 31, 31                       | **16, 16, 16, 16, 16** |
| Hydration errors (#418/#423/#425) on 9 routes, warm cache                                                                                        | none                                     | none                   |
| Stale saved data replaced when the request returns                                                                                               | yes                                      | yes                    |
| Offline (page open, connection gone, refocus): saved figures stay                                                                                | yes                                      | yes                    |
| Next person on the same tab (sign out from the menu, sign in, dashboard by the nav, their requests held 10 s): previous person's figures visible | **yes, at every sample from 0 to 8.5 s** | **never**              |
| Previous person's data in the saved cache after the next sign-in                                                                                 | **yes**                                  | **no**                 |
| Next person's own figures appear once their requests return                                                                                      | yes                                      | yes                    |

- The repeats left on a repeat visit (`/api/user/profile` ×3, `/api/dashboard/trends` ×2 on the dashboard) are the same on a first visit. They come from different hooks and keys, not from seeding.
- **"Offline" here means the browser is offline while the page is open.** The local build registers no service worker, so a reload while offline fails before any app code runs, on main and here alike. A request that fails while online, as when the server is down, shows the error state, which is correct under the degradation policy, on main and here alike.

**Unit tests** (`src/app/__tests__/providers.test.tsx`, `src/lib/swr/__tests__/useForgetCachedData.test.tsx`):

- the first-render request is not orphaned (PR #10, kept);
- saved data shows, then fresh data replaces it;
- **one request** on a repeat visit;
- a key no hook uses yet is seeded, shown when its hook mounts, and requested once;
- offline: a failed request leaves the saved figure;
- the forget hook clears the live cache and the saved copy;
- /login and /signup both call it.

**Mutants** (restored from copies), each red on the test named for it; unmutated control `Tests: 5 passed, 5 total`:

- S1, the old seeding (`mutate` + revalidate for a mounted key): red on "one request";
- S2, `mutate` without revalidating for a mounted key;
- S3, the seeder after the page;
- S4, no seeding;
- S5, a not-yet-mounted key skipped.

Forget hook (control `Tests: 3 passed, 3 total`): G1, the live cache kept; G2, /login without the hook; G3, /signup without it.
