# Sign-in and saved-data protection (2026-12-24)

Niki's decision, after #201 found that the next person on a browser could see the previous person's figures. One PR, before 17-5, with the four-layer review.

**D1, protect every signed-in page.**

- Invert the rule: list the PUBLIC pages, and everything else needs a session, so a new page is protected by default. A test walks all routes from the file system and fails on one that is in neither group.
- Redirect to /login with the full original path AND query, and return there after sign-in. Same-site paths only, never an outside address.
- Separate "no valid session" from "the auth service didn't answer". An outage must not send people to /login, which forgets the saved data. Say what the page does in that case.
- Offline use of the installed app must keep working.

**D2, tag the saved cache with its owner.**

- The middleware already calls `auth.getUser()` on every page request, so the user id is already there. It sets a small readable cookie with a hash of the id, and the seeder uses the saved data only if its owner matches. Missing or different: forget it. Check that this adds no request, and measure it.
- Cover the sign-ins that never pass /login: the confirm-email link, the password-reset link and Google.
- The hash must not be reversible to the id or the email, and nothing may trust it for access. It only decides whether saved data is shown.

**The service worker:** does it cache any /api answers or signed-in HTML pages? If so, sign-out must clear those too. If not, show where you looked and add a test so it can't start to.

**The test:** person A's session expires without a sign-out, then person B enters through each of the four ways in, on the same browser. A's figures never appear.

## What was built

**D1: who may open which page** (`src/lib/auth/routeAccess.ts`, `src/middleware.ts`)

- **Public pages:** `PUBLIC_PATHS` (/, /login, /signup, /forgot-password, /reset-password, /verify-email, /auth/callback), the /manifest/\* routes, and files from public/ (a path whose last segment has an extension: sw.js, offline.html, icons). Every other page needs a session.
- **The route walk** (`src/lib/auth/__tests__/routeAccess.test.ts`) walks every `page.tsx` and `route.ts` under src/app except /api, and fails on a route in neither the PUBLIC nor the PROTECTED list. It also fails on a stale list entry, and checks that the middleware's rule agrees with each list. /join (invite links) is now protected server-side, with its query preserved.
- **Without a session:** `/login?redirect=<path + query>`. After sign-in the person returns there: by password through `currentReturnPath()`; through Google and the confirm-email link via a short-lived `sb-return-path` cookie read by /auth/callback. A cookie, not a `?next=` on the callback URL, because Supabase sends people only to allow-listed redirect URLs and a query could fail that match (production's list is in Niki's dashboard; nothing there changes).
- **Same-site only:** `safeRedirectTarget()` accepts a path that resolves to this origin and is not a sign-in page. It rejects `https://…`, `//evil`, `/\evil` (which the old `startsWith('/')` check let through, an open redirect), `javascript:`, control characters, and a return to /login.
- **"No valid session" against "no answer":** an `AuthRetryableFetchError`, an `AuthUnknownError`, a 5xx, or **no answer within 3 s** (`AUTH_TIMEOUT_MS`) counts as "the auth service did not answer". Before this, a stopped auth service held the page past 60 s, on main as well. Then the page loads as it is, nothing is redirected or forgotten, and the owner cookie is left alone. **What the page does then:** the figures saved in this browser show at once (measured, below). The live parts wait for their own requests, which need the auth service too, and show their "could not load" states when those fail.
- **No Supabase session cookie at all:** no auth request; straight to /login (or through, on a public page).

**D2: whose saved figures** (`src/lib/auth/cacheOwner.ts`, `src/app/providers.tsx`, `src/lib/swr/localStorageProvider.ts`)

- **The owner cookie:** with a valid session, the middleware sets `sb-cache-owner` = hex SHA-256 of a fixed app label and the user id (readable by the page, SameSite=Lax, Secure in production). Without a session it deletes the cookie. The id is a random 122-bit UUID, so the hash cannot be reversed to it, the email is not in it, and the label stops it from matching a bare hash of the id. It decides only whether saved figures show; every API route checks the session itself.
- **The seeder** shows saved figures only when the saved owner (`smart-budget-cache-owner` in localStorage) equals the cookie. Missing or different: it forgets them (the saved cache, the owner tag, and the service worker's personal caches) and records the new owner.
- **The provider** records the owner and the cache version when it saves.

**Where the service worker looked, and what it cached** (`src/lib/pwa/runtimeCaching.ts`, `next.config.ts`, `worker/index.ts`). **It did cache personal answers:**

- `/api/*` GET answers went into `api-cache` (NetworkFirst, 5 minutes). They were served whenever the network was slower than 10 s or gone, which means to whoever used the browser next.
- The catch-all `/.*/` cached every other request for a day, including the auth service's cross-site answers (`…supabase.co/auth/v1/user`, the signed-in person and their email).

Now:

- **/api is network-only:** no answer is cached. Offline, the app shows the owner-checked SWR cache.
- **The catch-all takes same-site pages and assets only,** outside /api and /auth.
- **Old caches go:** the worker deletes `api-cache` and `others` on activation, and `clearServiceWorkerCaches()` deletes the personal caches with the saved cache (on sign-out, on /login, and on an owner mismatch).
- **Signed-in pages hold no figures:** they are client-rendered shells (no server component reads a person's data), so caching them for offline use is safe.
- **Guard:** `src/lib/pwa/__tests__/runtimeCaching.test.ts` fails if a rule caches /api, the auth service, or /auth/callback, if the old cache name returns, or if a rule lacks the `options` object next-pwa writes into. The build failed without it; the local production build caught that.

## Found and fixed on the way

- **An open redirect:** `startsWith('/') && !startsWith('//')` accepted `/\evil.example`, which browsers read as `//evil.example`.
- **An outage hung the page** past 60 s, on main as well. Now there is a 3 s limit.
- **A regression of my own, caught by the browser check:** the seeder returned early when the owner did not match, so it never wrote the cache version. The first reload after every sign-in that began on /login then wiped the cache. Fixed (the version is tagged on save), with a test.

## Evidence

Local production builds (`app.mjs --production`) on the local database, with throwaway people removed afterwards: main at e78cfb6 against this branch.

**The test Niki asked for** (`entry.mjs`):

- A signs in, A's figures are on screen (a control in every run), A's session cookies expire, and A's saved cache stays.
- B enters, and **just before B lands, A's saved cache and A's owner tag are put back** (the worst case, so the owner check is what is tested). Then B's dashboard is loaded fully, with B's answers held 3 s, and sampled every 250 ms.

| Way in                                                                              | Main                                               | This branch |
| ----------------------------------------------------------------------------------- | -------------------------------------------------- | ----------- |
| Password (/login)                                                                   | **A's figures visible at every sample, 0–2750 ms** | never       |
| Confirm-email link (real email from the local mail catcher, through /auth/callback) | **visible, 0–2750 ms**                             | never       |
| Password-reset link (real email, lands on /reset-password with B's session)         | **visible, 0–2750 ms**                             | never       |
| Google (its landing: /auth/callback has set B's session cookies and sent them on)   | **visible, 0–2750 ms**                             | never       |

- **Google:** its provider leg cannot run locally. B's real session cookies stand in for what /auth/callback leaves behind, and the callback's own code (the return path) is unit-tested.
- **Local configuration:** the confirm-email path needed `enable_confirmations = true`, and the local build ports on the redirect allow-list, in the local `supabase/config.toml` for the run only. It was restored from a copy afterwards, and nothing of it is in the PR.

**The owner cookie adds no request.** Kong counted `/auth/v1/user` calls per dashboard load, 5 loads per run, after a warm-up:

|             | Server (middleware + API routes) | Browser | First byte (median) |
| ----------- | -------------------------------- | ------- | ------------------- |
| Main        | 30, 30, 30                       | 1, 1, 1 | 76, 67, 70 ms       |
| This branch | 30, 30, 30                       | 1, 1, 1 | 87, 67, 66 ms       |

The first-byte medians overlap across repeated runs: noise, not cost.

**The outage** (local auth container stopped, a warm dashboard reloaded):

- **Main:** the page did not load within 60 s.
- **This branch:** it stayed on /dashboard, the saved figures showed (−42,00 €), and all 16 saved entries were kept.

**Deep links:**

- `/insights/forecast?view=a&x=1` → `/login?redirect=%2Finsights%2Fforecast%3Fview%3Da%26x%3D1` → after sign-in, exactly `/insights/forecast?view=a&x=1`.
- `/join?token=abc123` likewise.
- `?redirect=/\evil.example` → stays on the site.

**#201's checks still hold** on this build:

- repeat visits: home 18 API calls, Анализи 16 (the same as first visits);
- saved figures at once: yes;
- stale data replaced: yes;
- offline (refocus with the connection gone): the figures stay;
- next person after a sign-out: never the previous person's figures;
- hydration errors on 9 routes: none.

**Offline use of the installed app:**

- The service worker still caches pages and assets.
- The owner cookie lasts 400 days and travels with no request, so an offline reopen shows the saved figures of the person signed in.
- Reopening offline _through the service worker_ stays unverified locally: the look harness blocks service workers by design (guard.mjs).

**Unit tests:**

- middleware: 38 (every page but the public ones, path + query, outage kinds, the time limit, the owner cookie, no auth request without a session cookie, unsafe return paths, public files);
- route walk and return path: 69;
- owner tag: 3;
- service worker rules: 12;
- seeder owner cases: 5, including "a session begun on /login keeps its cache";
- callback return path: 5.
- **Full suite:** `Tests: 261 skipped, 4488 passed, 4749 total`. `npm run lint`: `files linted: 853   errors: 0   warnings: 0 (max 0)`.

**Mutants** (restored from copies), each red on the test named:

- CONTROL (unmutated): `Tests:       223 passed, 223 total`
- M1 every page public: `Tests:       9 failed, 214 passed, 223 total`; red on: /dashboard without a valid session goes to /login, with the way back; /insights without a valid session goes to /login, with the way back …
- M2 /reset-password protected: `Tests:       2 failed, 221 passed, 223 total`; red on: /reset-password: the middleware lets it through without a session; /reset-password is public
- M3 the query dropped from the way back: `Tests:       2 failed, 221 passed, 223 total`; red on: keeps the full original path AND query (an invite link); no Supabase session cookie: no auth request, straight to /login
- M4 an outage counted as no session: `Tests:       5 failed, 218 passed, 223 total`; red on: a network failure: the page loads, no redirect, the owner cookie is left alo; a 503: the page loads, no redirect, the owner cookie is left alone …
- M5 no time limit: `Tests:       1 failed, 222 passed, 223 total`; red on: no answer within the time limit: the page loads, no redirect
- M6 the owner cookie never set: `Tests:       1 failed, 222 passed, 223 total`; red on: is set to the hash of the user id, readable by the page, never the id itself
- M7 the owner cookie kept without a session: `Tests:       1 failed, 222 passed, 223 total`; red on: is deleted without a session (on a public page, and on the redirect to /login)
- M8 an auth request without a session cookie: `Tests:       5 failed, 218 passed, 223 total`; red on: no Supabase session cookie: no auth request, straight to /login; /sw.js (a public file or the manifest) is never redirected …
- M9 /login ignores where they were going: `Tests:       1 failed, 222 passed, 223 total`; red on: goes where they were going (same-site path with its query)
- M10 files from public/ sent to /login: `Tests:       7 failed, 216 passed, 223 total`; red on: /sw.js, a file from public/, is never sent to /login; /offline.html, a file from public/, is never sent to /login …
- M12 the control-character check removed: `Tests:       1 failed, 222 passed, 223 total`; red on: refuses "/\tevil.example" (the fallback instead)
- M14 back to /login allowed (a loop): `Tests:       2 failed, 221 passed, 223 total`; red on: refuses "/login" (the fallback instead); refuses "/signup?x=1" (the fallback instead)
- M15 a bare hash of the id: `Tests:       1 failed, 222 passed, 223 total`; red on: is not the id, holds no part of it, and is not a bare hash of it (a fixed label is mixed in)
- M16 any cookie value accepted: `Tests:       1 failed, 222 passed, 223 total`; red on: reads only a well-formed tag from the cookie string
- M17 saved figures shown whoever owns them: `Tests:       3 failed, 220 passed, 223 total`; red on: another person signed in (the cookie names someone else): forgot; nobody signed in (no cookie): forgotten, never shown …
- M18 the new owner not recorded: `Tests:       1 failed, 222 passed, 223 total`; red on: another person signed in (the cookie names someone else): forgot
- M19 the version not tagged on save: `Tests:       1 failed, 222 passed, 223 total`; red on: a session that began on /login keeps its saved figures on the ne
- M20 the owner not recorded on save: `Tests:       1 failed, 222 passed, 223 total`; red on: a session that began on /login keeps its saved figures on the ne
- M21 /api answers cached again: `Tests:       3 failed, 220 passed, 223 total`; red on: https://app.example/api/dashboard/stats?today=2026-12-24: never cached (network only); https://app.example/api/transactions?limit=5: never cached (network only) …
- M22 the catch-all takes other sites: `Tests:       1 failed, 222 passed, 223 total`; red on: https://abc.supabase.co/rest/v1/user_profiles?select=*: never cached
- M23 the network-only rule without options: `Tests:       1 failed, 222 passed, 223 total`; red on: every rule has an options object (next-pwa writes into it; the build fails without)
- M24 the remembered path not checked: `Tests:       3 failed, 220 passed, 223 total`; red on: an unsafe or malformed remembered path (https%3A%2F%2Fevil.example%2F): the star; an unsafe or malformed remembered path (%2F%2Fevil.example): the start page …
- M25 a malformed remembered path throws: `Tests:       1 failed, 222 passed, 223 total`; red on: an unsafe or malformed remembered path (%E0%A4%A): the start page
- M13, the origin check removed: `Tests:       6 failed, 217 passed, 223 total`; red on: refuses "//evil.example"; refuses "/\\evil.example" … (after M11's pattern was removed).
- **M11 and M13 first survived, each alone:** the second-slash/backslash pattern and the origin comparison each made the other redundant. The pattern was removed. The origin check, which resolves a path the way browsers do, is now the single guard, and its mutant is red.
