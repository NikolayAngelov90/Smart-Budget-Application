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

- **Public pages:** `PUBLIC_PATHS` (/, /login, /signup, /forgot-password, /reset-password, /verify-email, /auth/callback), the /manifest/\* routes, and files from public/ and the build, recognised by a known list of extensions (sw.js, workbox chunks, offline.html, icons, fonts). Files skip the session check entirely. Every other page needs a session.
- **The route walk** (`src/lib/auth/__tests__/routeAccess.test.ts`) walks every `page.tsx` and `route.ts` under src/app except /api, and fails on a route in neither the PUBLIC nor the PROTECTED list. It also fails on a stale list entry, and checks that the middleware's rule agrees with each list. /join (invite links) is now protected server-side, with its query preserved.
- **Without a session:** `/login?redirect=<path + query>`. After sign-in the person returns there: by password through `currentReturnPath()`; through Google and the confirm-email link via a 15-minute `app-return-path` cookie read by /auth/callback. The login page's "Sign up" and "Forgot password" links carry the checked `?redirect=`, forgot-password remembers it in the cookie, and the end of the reset returns to `/login?redirect=…`. A cookie, not a `?next=` on the callback URL, because Supabase sends people only to allow-listed redirect URLs and a query could fail that match (production's list is in Niki's dashboard; nothing there changes).
- **Same-site only:** `safeRedirectTarget()` accepts a path that resolves to this origin and is not a sign-in page. It rejects `https://…`, `//evil`, `/\evil` (which the old `startsWith('/')` check let through, an open redirect), `javascript:`, control characters, and a return to /login.
- **"No valid session" against "no answer":** an `AuthRetryableFetchError`, an `AuthUnknownError`, a 5xx, or **no answer within 3 s** (`AUTH_TIMEOUT_MS`) counts as "the auth service did not answer". Before this, a stopped auth service held the page past 60 s, on main as well. Then the page loads as it is, nothing is redirected or forgotten, and the owner cookie is left alone. **What the page does then:** the figures saved in this browser show at once (measured, below). The live parts wait for their own requests, which need the auth service too, and show their "could not load" states when those fail.
- **No Supabase session cookie at all:** no auth request; straight to /login (or through, on a public page).

**D2: whose saved figures** (`src/lib/auth/cacheOwner.ts`, `src/app/providers.tsx`, `src/lib/swr/localStorageProvider.ts`)

- **The owner cookie:** with a valid session, the middleware sets `app-cache-owner` = hex SHA-256 of a fixed app label and the user id (readable by the page, SameSite=Lax, Secure on https, written only when it changes). Without a session it deletes the cookie. The id is a random 122-bit UUID, so the hash cannot be reversed to it, the email is not in it, and the label stops it from matching a bare hash of the id. It decides only whether saved figures show; every API route checks the session itself.
- **The seeder** shows saved figures only when the saved owner (`smart-budget-cache-owner` in localStorage) equals the cookie. Missing or different: it forgets them (the saved cache, the owner tag, and the service worker's personal caches) and records the new owner.
- **The provider** records the owner and the cache version when it saves.

**Where the service worker looked, and what it cached** (`src/lib/pwa/runtimeCaching.ts`, `next.config.ts`, `worker/index.ts`). **It did cache personal answers:**

- `/api/*` GET answers went into `api-cache` (NetworkFirst, 5 minutes). They were served whenever the network was slower than 10 s or gone, which means to whoever used the browser next.
- The catch-all `/.*/` cached every other request for a day, including the auth service's cross-site answers (`…supabase.co/auth/v1/user`, the signed-in person and their email).

Now:

- **/api is network-only:** no answer is cached. Offline, the app shows the owner-checked SWR cache.
- **The catch-all takes same-site pages and assets only,** outside /api and /auth.
- **Old caches go:** the worker deletes `api-cache` on activation, and `clearServiceWorkerCaches()` deletes it with the saved cache (on sign-out, on /login, and on an owner mismatch). The page caches (`others`, `start-url`) stay, so offline use survives a sign-in.
- **Signed-in pages hold no figures:** they are client-rendered shells (no server component reads a person's data), so caching them for offline use is safe.
- **Guard:** `src/lib/pwa/__tests__/runtimeCaching.test.ts` fails if a rule caches /api, the auth service, or /auth/callback, if the old cache name returns, or if a rule lacks the `options` object next-pwa writes into. The build failed without it; the local production build caught that.

## Found and fixed on the way

- **An open redirect:** `startsWith('/') && !startsWith('//')` accepted `/\evil.example`, which browsers read as `//evil.example`.
- **An outage hung the page** past 60 s, on main as well. Now there is a 3 s limit.
- **A regression of my own, caught by the browser check:** the seeder returned early when the owner did not match, so it never wrote the cache version. The first reload after every sign-in that began on /login then wiped the cache. Fixed (the version is tagged on save), with a test.
- **CI's `Check formatting` failed on the pushed branch** (`src/app/__tests__/providers.test.tsx`, two `jest.fn().mockResolvedValue` calls left unformatted by a scripted edit in the review fixes). My local runs were jest and lint, not `npm run verify`, which also runs the format check. Fixed in 93522dd (formatting only; `Tests: 19 passed, 19 total` for that file).
- **CI's `Run tests` then failed on one test:** `runtimeCaching.test.ts` › "the match functions work as workbox ships them" (`ReferenceError: cov_1gtwfn0zr9 is not defined`). CI runs `test:coverage`, and istanbul adds counters to the match function's source, which the test serialises and evaluates on its own. A build has no counters, so the service worker was never affected. Fix: those `cov_*` names, and only those, get a stand-in. Mutant S1 (the match function reads a module constant) still fails that test with coverage on: `Tests: 1 failed, 16 passed, 17 total`; the control gives `Tests: 17 passed, 17 total`. CI's own commands, run locally: `All matched files use Prettier code style!` and `npm run test:coverage` → `Tests: 261 skipped, 4526 passed, 4787 total`.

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

## Code review (2026-12-24): triage, written before the fixes

The layers ran on the code diff of 8b357b4.

- **The blind hunter finished.**
- **The edge case hunter, the verification gap reviewer and the acceptance auditor stopped early on a usage limit,** which resets at 15:20 Sofia time. They are resumed after it, and their findings are triaged here as an addendum before the PR is ready. This triage covers the blind hunter only.

### Patch

| #   | Severity | Finding                                                                                                                                                                                                                                                                                          | Fix                                                                                                                                                                                                                                                |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | medium   | **The worker's activate handler deleted `others` on every update**, the cache the new rules still use for offline pages. Each deploy left the installed app with no offline pages until each was visited online again.                                                                           | Delete only `api-cache` on activation. No rule uses it any more, so its entries could never be served, and the cleanup is hygiene. `others` stays: its old cross-site entries match no route under the new rules, so they are never served either. |
| P2  | medium   | **Another tab could save the previous person's figures under the next person's name.** The save path recorded the owner only when none was recorded, and never checked the cookie against it.                                                                                                    | A save is refused when the cookie and the recorded owner differ.                                                                                                                                                                                   |
| P3  | medium   | **A 429 (rate limit) counted as "no session"**, sending the person to /login, which forgets. A `getUser()` that rejects (throws) made the middleware answer 500.                                                                                                                                 | 429 counts as "not answering"; a rejection too. Tests for both.                                                                                                                                                                                    |
| P4  | medium   | **Dotted URLs skipped protection:** any path whose last part had an extension was public, so a future dynamic page such as `/goals/a.b` would be too.                                                                                                                                            | Public files are recognised by a known list of extensions (js, html, json, webmanifest, txt, xml, ico, images, fonts, map), so a dotted page path stays protected. A test covers it.                                                               |
| P5  | low      | **Public files still triggered a session check** (sw.js, workbox chunks, offline.html, manifests) whenever a session cookie came with them.                                                                                                                                                      | Files skip the session check entirely.                                                                                                                                                                                                             |
| P6  | low      | **The service worker test counted a rule as caching only if it named a cache.** A nameless NetworkFirst/CacheFirst rule caches into workbox's default runtime cache.                                                                                                                             | "Caches" means any handler but NetworkOnly. Mutant: a nameless /api rule.                                                                                                                                                                          |
| P7  | low      | **The claim "signed-in pages hold no figures" had no guard.**                                                                                                                                                                                                                                    | A test fails if a page or layout under src/app is a server component that reads Supabase (imports `@/lib/supabase/server`).                                                                                                                        |
| P8  | low      | **The route walk ignored parallel (`@slot`), intercepting (`(.)x`) and metadata routes, and nothing checked the matcher.**                                                                                                                                                                       | The walk fails on an `@`/`(.)` folder (to be classified explicitly), includes metadata route files, and checks that `config.matcher` reaches every protected route.                                                                                |
| P9  | low      | **The return-path cookie could outlive its sign-in:** 1 hour; password sign-in never cleared it; no `Secure`.                                                                                                                                                                                    | Lifetime 15 minutes. Cleared after a password sign-in. `Secure` on https. A confirm-email link opened later lands on the start page, the existing fallback.                                                                                        |
| P10 | low      | **The owner cookie was set on every response, even unchanged.**                                                                                                                                                                                                                                  | Set only when the incoming value differs; deleted only when present.                                                                                                                                                                               |
| P11 | low      | **Sign-out reloaded without waiting for the service worker caches to be cleared.**                                                                                                                                                                                                               | The header awaits the clear before the reload.                                                                                                                                                                                                     |
| P12 | low      | **The publishable-key test got weaker** (a generic expected message, an invalid-looking old value).                                                                                                                                                                                              | Restored to the original strings.                                                                                                                                                                                                                  |
| P13 | low      | **The return-path doc claimed "encoded spellings" are rejected.** An encoded `/%2F%2Fevil` is a path on this site, so it is accepted, and that is safe.                                                                                                                                          | Claim narrowed; tests show encoded forms stay on the site.                                                                                                                                                                                         |
| P14 | low      | **Hygiene:** a stale docblock on the login page, a docblock now attached to the wrong function in providers.tsx, an import placed after a const in localStorageProvider.ts, the `sb-` prefix on the app's own cookies (Supabase's name space), and the two lists of caches to clear disagreeing. | Fixed. The cookies are now `app-cache-owner` and `app-return-path`. There is one list (`PERSONAL_SW_CACHES`), and the worker's activate deletes only the dead `api-cache`.                                                                         |
| P15 | low      | **The four-ways test and the measurement scripts were not in the PR.**                                                                                                                                                                                                                           | Committed under `scripts/local-only/` (session-entry-look.mjs, auth-count-look.mjs, auth-outage-look.mjs, deep-link-look.mjs).                                                                                                                     |

### Decision needed (for Niki)

- **D1, an outage while a session has expired.** During an outage the middleware cannot tell a live session from one that expired days ago. It leaves the owner cookie (400 days, so the installed app can show saved figures offline), and the saved figures of whoever was signed in show. If A's session expired without a sign-out and someone opens that browser during an outage, A's figures show until the service answers. The options:
  - **(a)** Keep it: offline and outage use keep the saved figures; the exposure needs an outage and a stale session on a shared browser.
  - **(b)** During an outage, check the access token's expiry locally (no request). If it is expired, show no saved figures, without forgetting them or redirecting.
  - **(c)** A shorter owner cookie, which would also end offline use after that time.

  My proposal: **(b)**.

- **D2, the owner tag is linkable.** It is SHA-256 of a public label plus the user id: not reversible, but anyone who knows a person's user id (a household member sees ids) can compute it and recognise the cookie. An HMAC with a server-only secret would make it unlinkable, at no extra request. That needs a new secret (`OWNER_TAG_SECRET`) entered by Niki in Vercel. Until then the plain hash meets the stated rule (not reversible, and the email is not in it).

### Defer (written down)

- **A token refresh abandoned at the 3 s limit:** if `getUser()` was refreshing the token when the limit hit, rotated cookies written after the response are lost, and the next request may need a sign-in. It only happens when the auth service takes over 3 s.
- **The service worker test checks the rules, not the built `public/sw.js`.** The built worker was inspected by hand (the /api rule is NetworkOnly, the catch-all is same-origin, no api-cache rule, the activate cleanup is present). A build-output assertion needs a build in the test run.
- **Existing installs lose their saved figures once,** on the first load after this deploy: a cache saved before has no recorded owner, so it is forgotten rather than guessed at. An installed app opened offline right after updating shows none until one online visit.

### Dismissed

- **"The four-ways test is missing" and "no extra request was not measured":** both were run and recorded above. They were outside the review diff; P15 adds the scripts.
- **API routes answer 401 during an outage:** no client code redirects on a 401 (searched), so the page shows its "could not load" states, never /login.
- **The callback parses the Cookie header by hand:** on purpose, so it works on a plain `Request`, as the tests pass it.

### After the fixes: the mutants for the review patches

- CONTROL (unmutated): `Tests:       243 passed, 243 total`
- R1 files go through the session check: `Tests:       1 failed, 242 passed, 243 total`; red on: a file never triggers a session check, even with a session cookie
- R2 any dotted path counts as a file: `Tests:       14 failed, 229 passed, 243 total`; red on: /goals/a.b: a dotted segment of a page stays protected (only known file types are files); /insights/x.y: a dotted segment of a page stays protected (only known file types are files) …
- R3 a 429 counts as signed out: `Tests:       1 failed, 242 passed, 243 total`; red on: a 429 (rate-limited) is not "signed out": the page loads
- R4 a throwing call is a 500: `Tests:       1 failed, 242 passed, 243 total`; red on: a call that throws is "not answering", not a 500
- R5 the owner cookie written every time: `Tests:       2 failed, 241 passed, 243 total`; red on: is not written again when the browser already has it (no Set-Cookie); without a session and without the cookie, nothing to delete (no Set-Cookie)
- R6 another tab saves under someone else's name: `Tests:       1 failed, 242 passed, 243 total`; red on: another tab holding someone else's figures cannot save them unde
- R7 saved with nobody signed in: `Tests:       1 failed, 242 passed, 243 total`; red on: saves nothing when nobody is signed in (no owner cookie); memory still holds it
- R8 a password sign-in keeps an old return path: `Tests:       1 failed, 242 passed, 243 total`; red on: forgetReturnPath clears it, and a password sign-in calls it
- R9 the return path lives an hour: `Tests:       1 failed, 242 passed, 243 total`; red on: lives 15 minutes
- R10 sign-out reloads before the caches are cleared: `Tests:       1 failed, 242 passed, 243 total`; red on: the header signs out with the app sign-out (which clears the saved cache) and reloads onto /login
- R11 a nameless caching rule for /api: `Tests:       3 failed, 240 passed, 243 total`; red on: https://app.example/api/dashboard/stats?today=2026-12-24: never cached (network only); https://app.example/api/transactions?limit=5: never cached (network only) …
- R12 a server layout reads Supabase: `Tests:       1 failed, 242 passed, 243 total`; red on: no page or layout under src/app is a server component that reads
- R13 the matcher skips /insights: `Tests:       1 failed, 242 passed, 243 total`; red on: the middleware's matcher reaches every protected route (a matcher exclusion would undo the default)
- U1, the parallel/intercepting-route guard (it guards future folders, so it was checked by effect): with a `src/app/@probe` folder, `Tests: 1 failed, 7 skipped, 147 passed, 155 total` (red on "no parallel or intercepting route exists without a rule for it"); folder removed, `Tests: 7 skipped, 148 passed, 155 total`.
- The worker's activate cleanup (P1) has no unit test: worker/index.ts runs only inside the built service worker. The built worker was inspected for it.

After the fixes: full unit suite `Tests: 261 skipped, 4508 passed, 4769 total`; `npm run lint`: `files linted: 853   errors: 0   warnings: 0 (max 0)`.

### Addendum: the other three layers (resumed after the limit, on 61a6583), written before the fixes

| #   | Severity | Source                        | Finding                                                                                                                                                                                                                                            | Fix                                                                                                                                                      |
| --- | -------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | **high** | edge                          | **An /api URL ending in an asset extension was cached:** the asset rules came before the /api rule, so `/api/x?f=a.png` matched `static-image-assets` (CacheFirst, a day).                                                                         | The /api network-only rule goes first. A test covers it.                                                                                                 |
| A2  | high     | verification                  | **Chunked session cookies (`sb-…-auth-token.0`, `.1`) were not tested.** The regex handles them, but dropping `(\.\d+)?` passed every test, and large sessions are chunked, so they would loop on /login.                                          | A two-chunk test.                                                                                                                                        |
| A3  | medium   | verification                  | **The Supabase cookies copied onto a redirect were never observed** (the mock ignored `setAll`).                                                                                                                                                   | A mock whose `getUser` calls `setAll`; the 307 must carry that `Set-Cookie` (Rule 1 and Rule 2).                                                         |
| A4  | medium   | auditor + edge + verification | **Every /login visit and every owner mismatch emptied the offline page caches** (`others`, `start-url`), which hold shells only (guarded by P7). So offline right after a sign-in showed offline.html. And no test ran `clearServiceWorkerCaches`. | `PERSONAL_SW_CACHES` = `api-cache` only, the one cache that could hold answers (from old installs). A test runs `clearSWRCache` with a mocked Cache API. |
| A5  | medium   | verification                  | **The return-path calls on the sign-in pages were checked only by source text.**                                                                                                                                                                   | Render tests: Google on /login and sign-up on /signup write `app-return-path` before the auth call.                                                      |
| A6  | medium   | auditor + verification        | **The return path was lost for anyone who has to sign up or reset the password:** the login page's "Sign up" and "Forgot password" links dropped `?redirect=`, and the reset ended on a bare /login.                                               | The links carry the checked return path. Forgot-password remembers it in the cookie. After the reset, /login gets `?redirect=` from that cookie.         |
| A7  | medium   | auditor                       | **The four-ways test and the request count were not re-run on the final code.**                                                                                                                                                                    | Re-run on a production build of the final commit; results added below.                                                                                   |
| A8  | low      | auditor                       | **"What was built" no longer matched the code** (cookie names, the file rule, the activate cleanup, lifetimes).                                                                                                                                    | Updated.                                                                                                                                                 |
| A9  | low      | verification                  | **The match functions were tested in module scope,** not as workbox serialises them into sw.js.                                                                                                                                                    | Each function rule is also run after `new Function('return ' + rule.toString())()`, so a reference to anything outside its parameters fails.             |
| A10 | medium   | edge                          | **The owner cookie's `Secure` came from NODE_ENV,** so a production build over plain http (a LAN preview) would never keep it.                                                                                                                     | `Secure` when the request is https.                                                                                                                      |
| A11 | low      | edge                          | **One-time codes and invite tokens became cache keys** (`/reset-password?code=…`, `/join?token=…` in `others` for a day).                                                                                                                          | The catch-all skips URLs with `code` or `token` in the query.                                                                                            |
| A12 | low      | edge                          | **The server-component guard looked only at page/layout/template and `@/lib/supabase/server`.**                                                                                                                                                    | It scans every server component under src/app (not just pages) for `@/lib/supabase/server`, `@supabase/ssr` and `next/headers` cookies.                  |
| A13 | low      | edge                          | **A future dynamic page whose id ends in a listed extension** (`/x/[id]` opened as `/x/report.json`) would skip the session check.                                                                                                                 | The route walk fails on a protected dynamic segment unless it is listed with that risk checked (none exists today).                                      |
| A14 | low      | auditor                       | **The worker's activate cleanup had no test.**                                                                                                                                                                                                     | A test loads worker/index.ts with a stand-in `self` and runs the activate handler.                                                                       |

**Decision needed (unchanged): D1 and D2 above.** *(Decided by Niki 2026-12-25: see "Decisions after the merge" at the end.)* The edge case hunter and the auditor both point at D1, the outage with a stale session; the edge case hunter adds a time-box on the access token's expiry as an option. The open token-refresh case (deferred above) belongs with D1 (b).

**Defer:**

- **The route walk skips /api.** API routes check the session themselves (the 2026-07-13 audit of all routes, noted in middleware.ts); a test that every API route calls `getUser()` is a separate piece of work.
- **Cross-site images (a Google avatar) are no longer cached for offline use.** That is cosmetic, and an image host would need its own vetted rule.

### After the addendum fixes: the mutants

- CONTROL (unmutated): `Tests:       265 passed, 265 total`
- B1 the /api rule after the asset rules: `Tests:       2 failed, 263 passed, 265 total`; red on: https://app.example/api/x?f=a.png: never cached (network only); https://app.example/api/export.js: never cached (network only)
- B3 Supabase's cookies dropped on a redirect: `Tests:       2 failed, 263 passed, 265 total`; red on: on the redirect to /login (rule 1); on the redirect away from /login (rule 2)
- B4 sign-in empties the offline page caches: `Tests:       1 failed, 264 passed, 265 total`; red on: deletes the answer cache from old installs, and leaves the page caches for offline use
- B5 Google forgets the way back: `Tests:       1 failed, 264 passed, 265 total`; red on: Google on /login?redirect=… remembers the way back before leaving
- B6 sign-up forgets the way back (form): `Tests:       1 failed, 264 passed, 265 total`; red on: sign-up on /signup?redirect=… remembers it before the confirm-email trip
- B7 the Sign up link drops ?redirect=: `Tests:       1 failed, 264 passed, 265 total`; red on: "Sign up" and "Forgot password" on /login keep the way back
- B8 the forgot-password link drops ?redirect=: `Tests:       1 failed, 264 passed, 265 total`; red on: "Sign up" and "Forgot password" on /login keep the way back
- B9 forgot-password forgets the way back: `Tests:       1 failed, 264 passed, 265 total`; red on: "Forgot password" remembers the way back for the end of the reset
- B10 Secure from NODE_ENV again: `Tests:       1 failed, 264 passed, 265 total`; red on: https://app.example → Secure true
- B11 code/token URLs cached again: `Tests:       2 failed, 263 passed, 265 total`; red on: https://app.example/reset-password?code=abc: never cached; https://app.example/join?token=t1: never cached
- B12 activation also deletes the page cache: `Tests:       1 failed, 264 passed, 265 total`; red on: on activation, only "api-cache" is deleted
- B13 a match function uses module scope: `Tests:       1 failed, 264 passed, 265 total`; red on: the match functions work as workbox ships them (serialised, nothing from module scope)
- B14 a server layout reads the cookies: `Tests:       1 failed, 264 passed, 265 total`; red on: no server component under src/app reads Supabase or the request c
- B2, chunked session cookies not recognised (after `mockReset` isolated the middleware tests; before, its queued answer leaked into later tests): `Tests:       1 failed, 264 passed, 265 total`; red on: a session split into chunks (sb-…-auth-token.0, .1) is a session.

### The evidence on the final code (review A7)

A production build of 2027b1e, the same local setup as above (the temporary config for the confirm-email link restored from a copy afterwards):

- **The test Niki asked for** (scripts/local-only/session-entry-look.mjs): password, confirm-email link, password-reset link and Google's landing. In every run A's figures were on screen before the session ended. In every way, they **never** appeared on B's dashboard (A's cache and owner tag put back just before B landed, B's answers held 3 s, sampled every 250 ms). The owner cookie was B's each time.
- **Auth service calls per dashboard load** (auth-count-look.mjs, 5 loads each, the two builds alternated in the same session):

  |                | Server         | Browser | First byte (medians of three runs) |
  | -------------- | -------------- | ------- | ---------------------------------- |
  | Main (e78cfb6) | 30, 30, 30     | 1, 1, 1 | 119, 110, 93 ms                    |
  | This branch    | **28, 28, 28** | 1, 1, 1 | 94, 96, 90 ms                      |

  The owner cookie adds no request. Files no longer trigger a session check, which removes two. First byte shows no cost.

- **The outage** (auth-outage-look.mjs): the page stayed on /dashboard, the saved figures showed, and all 16 saved entries were kept.
- **Deep links** (deep-link-look.mjs): `/insights/forecast?view=a&x=1` and `/join?token=abc123` came back exactly after sign-in. `?redirect=/\\evil.example` stayed on the site.
- **#201's checks:**
  - repeat visits: home 18 calls, Анализи 16 (the same as first visits);
  - saved figures at once: yes;
  - stale data replaced: yes;
  - offline (refocus) keeps the figures: yes;
  - next person after a sign-out: never the previous person's figures;
  - hydration errors on 9 routes: none.
- **Full unit suite:** `Tests: 261 skipped, 4526 passed, 4787 total`. `npm run lint`: `files linted: 855   errors: 0   warnings: 0 (max 0)`.

## Decisions after the merge (Niki, 2026-12-25, #202 merged as 5eac0de)

- **D1: accepted limit, no extra expiry check.** The device only knows when the short-lived access
  token runs out (about an hour), not whether the session is still valid. A check on that would
  hide a legitimate person's own figures during an outage or offline, which the installed app
  exists for. The owner tag already keeps OTHER people's figures out of a signed-in session.
  **Who the limit affects:** someone who opens a shared browser during an auth outage, after the
  previous person's session ended WITHOUT a sign-out (a sign-out clears and reloads, so it is not
  affected). They can see the previous person's saved figures until the auth service answers;
  then the middleware sends them to sign in and the figures go. Option (b) above is not built.
  The deferred "token refresh abandoned at the 3 s limit" item stays deferred on its own (it was
  noted as belonging with (b)): it only costs a sign-in when the auth service takes over 3 s.
- **D2: no new secret.** The tag is SHA-256 of a fixed label and the user id. It cannot be turned
  back into the id. It CAN be computed by anyone who already knows the id (a household member sees
  ids), so they could recognise the cookie as that person's: accepted, because the tag grants
  nothing. It only decides whether figures already saved on that device are shown there, and every
  request for data still goes through the session and RLS. `OWNER_TAG_SECRET` is not introduced.
