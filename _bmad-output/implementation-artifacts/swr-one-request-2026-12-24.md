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

Fix:

- **`useForgetCachedData()`** (`src/lib/swr/useForgetCachedData.ts`) on /login and /signup clears SWR's live cache and the saved copy. The middleware redirects a signed-in person away from those pages, so the hook runs only when nobody is signed in.
- **The sign-out reloads** (review P2). The header uses the app's `signOut()`, then `window.location.assign('/login')`; the password reset reloads too. A reload ends every request still in flight, so no late answer from the previous person can reach the next person's cache.
- **Other tabs** (review P3): `ForgetOnSignOut` in Providers clears each tab's live cache on `SIGNED_OUT`, and when another tab clears the saved cache.

**Correction (review P4):** an earlier version of this record said the middleware sends every signed-out visit to /login. It protects only `/dashboard*` and `/api*`; see D1.

## Evidence

**Local production build** (`node scripts/local-only/app.mjs --production`, local database), one throwaway person with a month of spending, removed afterwards. Main is at 7ca0154; the fix is this branch. Script: a Playwright look, 5 first visits (saved cache emptied before each) and 5 repeat visits per route.

| Check                                                                                                                                                                                                           | Main (before)                            | This branch (after)                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------- |
| /dashboard API calls, first visit                                                                                                                                                                               | 18, 18, 18, 18, 18                       | 18, 18, 18, 18, 18                       |
| /dashboard API calls, repeat visit                                                                                                                                                                              | 30, 30, 30, 30, 30                       | **18, 18, 18, 18, 18**                   |
| /insights API calls, first visit                                                                                                                                                                                | 16, 16, 16, 16, 16                       | 16, 16, 16, 16, 16                       |
| /insights API calls, repeat visit                                                                                                                                                                               | 31, 31, 31, 31, 31                       | **16, 16, 16, 16, 16**                   |
| Hydration errors (#418/#423/#425) on 9 routes, warm cache: /dashboard, /insights, /transactions (has a Suspense boundary), /categories, /insights/forecast, /insights/categories, /goals, /household, /settings | none                                     | none                                     |
| Saved figures on screen within 1.5 s on a repeat visit, every API request held 4 s (after the review fixes)                                                                                                     | not measured                             | /dashboard yes, /insights/categories yes |
| Stale saved data replaced when the request returns                                                                                                                                                              | yes                                      | yes                                      |
| Offline (page open, connection gone, refocus): saved figures stay                                                                                                                                               | yes                                      | yes                                      |
| Next person on the same tab (sign out from the menu, sign in, dashboard by the nav, their requests held 10 s): previous person's figures visible                                                                | **yes, at every sample from 0 to 8.5 s** | **never**                                |
| Previous person's data in the saved cache after the next sign-in                                                                                                                                                | **yes**                                  | **no**                                   |
| Next person's own figures appear once their requests return                                                                                                                                                     | yes                                      | yes                                      |

- The repeats left on a repeat visit (`/api/user/profile` ×3, `/api/dashboard/trends` ×2 on the dashboard) are the same on a first visit. They come from different hooks and keys, not from seeding.
- **"Offline" here means the browser is offline while the page is open.** Correction (review P5): the production build does have a service worker (next-pwa), but the look harness blocks service workers by design (`guard.mjs`: `serviceWorkers: 'block'`). So a reload while offline fails before any app code runs, and reopening the app offline through the service worker stays unverified locally. A request that fails while online, as when the server is down, shows the error state, which is correct under the degradation policy, on main and here alike.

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

## Code review (2026-12-24): triage, written before the fixes

Four layers ran on the code diff of be5d9cc: blind hunter, edge case hunter, verification gap, acceptance auditor.

### Patch

| #   | Severity | Source                 | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Fix                                                                                                                                                                                                                                                                               |
| --- | -------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **high** | edge + auditor         | **The saved figures were not shown "at once" by components that wait on `isLoading`.** A mounted hook's request writes `isLoading: true` (no data yet). The seeder's `cache.set` kept it, so the hero, stats, donut, month-over-month, recent transactions, trends and the coach would show skeletons until the request returned, although the data was in the cache. The tests read only `data`, and the browser check had no "figures before the request returns" row. Main does show them: its `mutate(…, { revalidate: true })` starts a second request, which sets `isLoading` from the data then present, i.e. false. | Seed with `isLoading: false` (SWR's own rule: loading means in flight with no data). For a key with no hook yet, the same after `mutate`. A test with an `isLoading`-gated consumer and a warm cache, and the browser check measures figures visible while the requests are held. |
| P2  | **high** | edge + auditor + blind | **A request still in flight at sign-out could hand the previous person's answer to the next person.** `Map.clear()` cannot reach SWR's request state (FETCH, MUTATION). SWR writes a late answer into the cleared cache, and from there into localStorage. Within the dedupe interval (2 to 5 s), the next person's hook can skip its own request and take the previous person's response.                                                                                                                                                                                                                                  | Sign-out reloads the page: the header uses the app's `signOut()` (which clears the saved cache), then `window.location.assign('/login')`; so does the password reset. A reload ends every request and every piece of SWR state.                                                   |
| P3  | medium   | blind + edge           | **Another tab** still holds the previous person's live cache after this tab signs out. Its next write (an error merged with the old data) saves their figures again.                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Providers listens to the auth state (`SIGNED_OUT`) and to the `storage` event (another tab cleared the saved cache), and clears its own live cache.                                                                                                                               |
| P4  | medium   | auditor                | **The record claimed the middleware sends every signed-out visit to /login. It protects only `/dashboard` and `/api`.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Corrected below. The gap itself is D1.                                                                                                                                                                                                                                            |
| P5  | medium   | auditor                | **The record claimed the local build registers no service worker.** The look harness blocks service workers by design (`guard.mjs`: `serviceWorkers: 'block'`).                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Corrected below. The offline reopen through the service worker stays unverified locally.                                                                                                                                                                                          |
| P6  | low      | blind + verification   | **The "live data already there" branch had no test**, so a fresh answer replaced by saved data would not be caught.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | A test where the request returns before the seeder runs.                                                                                                                                                                                                                          |
| P7  | low      | blind + auditor        | The PR #10 regression test was not named, and it ran with an empty cache only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Named. P1's test adds the warm-cache variant.                                                                                                                                                                                                                                     |
| P8  | low      | blind                  | A JSX comment now described `CacheSeeder` instead of `AppearanceSync`; the Map cast would throw if the provider ever changed; a test clicked outside `act`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Moved the comment, guarded `clear`, used `fireEvent`.                                                                                                                                                                                                                             |
| P9  | low      | auditor + blind        | The mutant evidence named the red test only for S1, with no tally lines.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Every mutant's red test and tally recorded.                                                                                                                                                                                                                                       |
| P10 | low      | blind                  | The memory note describing the SWR rule ("post-mount mutate-hydration") now states the old rule.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Updated after merge.                                                                                                                                                                                                                                                              |

### Decision needed (for Niki)

- **D1, signed-out visits outside `/dashboard`.** The middleware protects only `/dashboard*` and `/api*`. So a session that ends without passing /login (it expires, cookies are cleared) and is followed by a full load of /insights, /categories, /goals, /transactions or /settings seeds the saved figures. They show until the 401 comes back. This was the same before (worse: the old seeder kept them). P3 clears on `SIGNED_OUT` in an open tab, but not on a fresh load with no session. **My proposal: the middleware protects every signed-in page** (everything but /login, /signup, /join, the auth callback and public pages), so any signed-out visit lands on /login, which forgets the cache. It changes routing for every page, so it is Niki's call, in its own PR.
- **D2, sign-in that never passes /login in this browser** (an email-confirmation link opened while another person's saved cache is still here, with no sign-out). Tagging the saved cache with its owner would close it. It needs the user id before the first render, i.e. from the server, which costs a read per page. Proposed only if Niki wants it.

### Patch, moved from Defer (verification gap reviewer)

- **P11, a test for late hydration.** I had deferred it as not controllable in jsdom. The verification-gap reviewer showed it is: render to a string, then `hydrateRoot` with the part still loading (`React.lazy`). Writing the saved data with `cache.set` for a key with no hook gave 2 recoverable errors (React #418), and the committed code gave none. Added to the provider tests (mutant S6).

### Defer

- **Version coupling:** the design relies on SWR 2.3's order (request in a layout effect, server snapshot recorded on first write) and React's passive-effect order. The "one request" and "at once" tests fail if either changes, which is the warning wanted on an upgrade.

### Dismissed

- Clearing on /login while signed in (the middleware redirects a signed-in person from /login to /dashboard, so the hook never runs for them).
- `clearOfflineCache` deleting unsynced entries (it removes the SWR cache and `smart-budget-offline-state`, the offline banner's timestamp; there is no write queue).
- Hooks with `revalidateOnMount: false` or `immutable` (none in the app; four set `revalidateOnMount: true`).
- `useSWRInfinite` keys (not used).
- Hardcoded cache constants in tests (the existing provider test already does the same; a version bump fails loudly there too).

### After the fixes: the mutants (review P9), red tally lines as printed

Run with `$TEMP/mutmulti.py`, restoring from copies, on `src/app/__tests__/providers.test.tsx` and `src/lib/swr/__tests__/`.

- CONTROL (unmutated): `Tests:       25 passed, 25 total`
- S1 the old seeding (mutate + revalidate for a mounted key): `Tests:       2 failed, 23 passed, 25 total`; red on: a repeat visit: the saved figure at once, and ONE request for the route; a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1)
- S2 a mounted key through mutate without revalidating: `Tests:       4 failed, 21 passed, 25 total`; red on: hydrates localStorage-persisted data after mount, then revalidates; a repeat visit: the saved figure at once, and ONE request for the route; a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1); a fresh answer that arrives before the seeder is not replaced by saved data (review P6)
- S3 the seeder after the page: `Tests:       7 failed, 18 passed, 25 total`; red on: hydrates localStorage-persisted data after mount, then revalidates; a repeat visit: the saved figure at once, and ONE request for the route; a key no hook uses yet: seeded, shown when its hook mounts, and requested once then; offline: the request fails and the saved figure stays; a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1); a part that hydrates late still matches the server HTML: no hydration error (#418); a later-mounting component that waits on isLoading shows the saved figure on its first render
- S4 no seeding: `Tests:       7 failed, 18 passed, 25 total`; red on: hydrates localStorage-persisted data after mount, then revalidates; a repeat visit: the saved figure at once, and ONE request for the route; a key no hook uses yet: seeded, shown when its hook mounts, and requested once then; offline: the request fails and the saved figure stays; a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1); a part that hydrates late still matches the server HTML: no hydration error (#418); a later-mounting component that waits on isLoading shows the saved figure on its first render
- S5 a not-yet-mounted key skipped: `Tests:       3 failed, 22 passed, 25 total`; red on: a key no hook uses yet: seeded, shown when its hook mounts, and requested once then; a part that hydrates late still matches the server HTML: no hydration error (#418); a later-mounting component that waits on isLoading shows the saved figure on its first render
- S6 a not-yet-mounted key written with cache.set (the #418 risk): `Tests:       1 failed, 24 passed, 25 total`; red on: a part that hydrates late still matches the server HTML: no hydration error (#418)
- S7 seeded with isLoading still true (review P1): `Tests:       1 failed, 24 passed, 25 total`; red on: a component that waits on isLoading shows the saved figure at once, not its skeleton (review P1)
- S8 a later key seeded without isLoading false: `Tests:       1 failed, 24 passed, 25 total`; red on: a later-mounting component that waits on isLoading shows the saved figure on its first render
- S10 no storage listener (review P3): `Tests:       1 failed, 24 passed, 25 total`; red on: another tab clears the saved cache: this tab forgets its live cache too (review P3)
- S11 any storage change forgets: `Tests:       1 failed, 24 passed, 25 total`; red on: control: another storage change leaves the live cache alone
- S12 SIGNED_OUT ignored (review P3): `Tests:       1 failed, 24 passed, 25 total`; red on: the session ends (SIGNED_OUT): the live cache and the saved copy are forgotten (review P3)
- G1 the live cache kept: `Tests:       1 failed, 24 passed, 25 total`; red on: forgets the live cache and the saved copy
- G2 login does not forget: `Tests:       1 failed, 24 passed, 25 total`; red on: src/app/(auth)/login/page.tsx forgets the cached figures
- G3 signup does not forget: `Tests:       1 failed, 24 passed, 25 total`; red on: src/app/(auth)/signup/page.tsx forgets the cached figures
- G4 the header without a reload (review P2): `Tests:       1 failed, 24 passed, 25 total`; red on: the header signs out with the app sign-out (which clears the saved cache) and reloads onto /login
- G5 the header with the bare Supabase sign-out: `Tests:       1 failed, 24 passed, 25 total`; red on: the header signs out with the app sign-out (which clears the saved cache) and reloads onto /login
- G6 the password reset without a reload: `Tests:       1 failed, 24 passed, 25 total`; red on: the password reset reloads onto /login after signing out
- S9 a fresh answer replaced by saved data (review P6), after the test was corrected to make the save fail: `Tests:       1 failed, 24 passed, 25 total`; red on: a fresh answer that arrives before the seeder is not replaced by saved data (review P6). It survived twice first. The test never put live data in the cache before the seeder ran; then the provider saves every live answer, so the seeder read the fresh value back. The guard matters only when that save failed, and the test now makes it fail.
