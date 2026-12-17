# Spec: silent catches

Status: complete when #165 (the lint rule) and the agent must-find PR merge. Started 2026-12-16; Niki accepted the census the same day. Merged: #156–#164.

## Census (2026-12-16)

The census ran a TypeScript AST over `src`, excluding tests. It found 306 handlers: 252 `catch` clauses and 54 promise `.catch(cb)` calls.

| Class | Meaning | Count |
|---|---|---|
| a | rethrows, returns an error, or tells the person | 179 |
| b | logs, then degrades | 63 |
| c | silent | 64 |

The 64 silent ones, grouped:

| Group | Count |
|---|---|
| API body parses (`request.json().catch(() => null)`), already rejected by validation | 19 |
| Browser response-body fallbacks | 5 |
| Data writes (tier 1) | 8 |
| Money, dates, numbers (tier 2) | 8 |
| Notifications (tier 3) | 5 |
| Cosmetic, analytics, cache, feature detection | 19 |

The 3 catches in `app/layout.tsx` sit inside an inline `<script>` string, so no AST can see them. They are handled by hand, and the lint rule's docs must say that string-embedded scripts are outside its reach.

## Niki's design points

- **One helper, not 19 annotations.** `readJsonBody(request)` returns `ok | INVALID_JSON`, and the route answers 400 with that code. The response-body fallbacks that share a shape get the same treatment.
- **Tier 1 first, the language switcher above all.** A failed save must be told to the person, and the page must not pretend it worked. Test it through the real component with the save failing.
- **Every `swallow-ok` carries a reason a reviewer can check**, never just "intentional".
- Then tiers 2 and 3, a blocking lint rule that lands at 0, and a logger mock that records calls for the masked-failure detector.

## PR 1: readJsonBody (#157, merged)

- 19 handlers now call `readJsonBody`. A malformed body gets 400 `INVALID_JSON`; any other error is rethrown. `{ optional: true }` covers the categories DELETE.
- 4 browser sites now call `readResponseJson`.
- The join page's catch has a different shape: it wraps the whole fetch and already tells the person. It is left for the tier pass.
- A parse error is recognised by its name. Under Jest, undici throws a SyntaxError from another realm, so the `instanceof` check answered 500 on every route.
- A sweep test derives every handler that reads a body from the route sources, so new routes are covered automatically.

## PR 2: tier 1, data writes (#158, merged)

Triage, decided before fixing:

| Site | Before | Decision |
|---|---|---|
| `LanguageSwitcher` + `useSettingsProfile.updateLanguage` | Two layers swallowed the failure. The hook ignored both `!ok` and network errors, the switcher swallowed what was left, and the cookie was set first. The page reloaded in the new language while the **stored** language, which push and account-notice texts follow, stayed the old one. | The save comes first and throws on failure. The person sees the same error toast the currency and date selects already show (`settings.preferencesUpdateFailed`, no new text). No cookie is set, the page does not reload, and the select stays on the current language, enabled for another try. No automatic retry: retrying a 4xx is pointless, and the select is the retry. Logged as `LANGUAGE_SAVE_FAILED`. |
| `app/page.tsx` onboarding skip | Empty catch on the profile PUT, `!ok` ignored, and the auth-metadata result never read. | Navigation stays unblocked. Auth metadata is the only copy that is read: a failure there means onboarding shows again on the next visit, and the profile copy is never read for routing. Both failures are now logged: `ONBOARDING_FLAG_SAVE_FAILED` and `ONBOARDING_PREF_SAVE_FAILED`. |
| `ComebackChallengeCard` dismiss | The card came back on failure, but nothing was logged. | Keep the rollback, which is honest. Log `COMEBACK_DISMISS_FAILED` on both `!ok` and network failure. |
| `GoalCard` milestone celebrate | `.catch(() => onMutate())`, and `!ok` ignored. | Keep the revalidation. Log `GOAL_MILESTONE_SAVE_FAILED` with the goal and the threshold. |
| `useAccountNotices` dismiss | The notice came back, but nothing was logged. | Keep the rollback. Log `NOTICE_DISMISS_FAILED` with the notice id. |
| `useFeatureDisclosure` acknowledge | Comment-only catch, and `!ok` returned silently. | The intro shows again on the next load, which is honest. Log `DISCLOSURE_ACK_FAILED` on both paths. |
| `accountNoticeService` claim | The failure was counted in `notDelivered`, but the cause was lost. | Log `NOTICE_CLAIM_FAILED` with the notice id. |
| `analyticsService` flush | Failed events were put back in the buffer. | `swallow-ok`, with a reason a reviewer can check: the event goes back into the buffer with `retry_count + 1` and is dropped with a `logger.warn` after `MAX_RETRY_COUNT` tries. |

Log form: `logger.warn(tag, '[CODE] context', error)`. The error goes in as an object, never as `error.message`. The repo's raw-error-text lint rule asks for this, and it keeps the stack trace.

## PR 3: tier 2, money / dates / numbers (#159, merged)

| Site | Before | Decision |
|---|---|---|
| `exchangeRateService.isRateLimited` | A Redis error returned `false` ("not limited"). **A Redis outage lifted the hourly limit on the external rates API.** | Fall back to the in-memory marker, which `setRateLimit` writes on every fetch. That is what an unconfigured Redis uses. Log `[REDIS_UNAVAILABLE] rate-limit read`. |
| `setRateLimit`, `getCachedRates`, `setCachedRates` | `markRedisConnectionFailed()` only: a one-time warning with no cause. | Log `[REDIS_UNAVAILABLE] <operation>` with the error, then mark Redis failed. Redis is skipped afterwards, so there is no spam. |
| `date.ts` `todayInTimeZone` | An unknown zone silently got the clamped day. | Keep the bounded fallback and log `[TIMEZONE_UNRECOGNISED] <zone>`. |
| `clientTimeZoneParam`, `detectBrowserTimezone`, `formatAmount` | Fallback value on error | `swallow-ok`: each returns the function's documented "unknown" value. `formatAmount` still shows the true amount. |

## PR 4: tier 3, notifications (#160, merged)

| Site | Before | Decision |
|---|---|---|
| `usePushNotifications` mount check | An unreadable state became "off", silently. | Log `[PUSH_STATE_UNKNOWN]` and keep "off". The guess is safe: turning push on re-sends the subscription, and the server upserts on `(user_id, endpoint)`. |
| `usePushNotifications` SW `register()` | The cause was dropped. The person got `notReady` after 10 s with no reason recorded. | Log `[SW_REGISTER_FAILED]` and go on: an earlier worker can still become ready. |
| `pushService.localHourIn` | Unknown zone → UTC hour, silently | Keep the documented UTC fallback and log `[TIMEZONE_UNRECOGNISED]`, because it can push inside the person's quiet hours. |
| `appBadge` set/clear | `false` | `swallow-ok`: `false` is the documented "badge not set" result, and the badge is cosmetic. |

## PR 5: the cosmetic group (#161, merged)

18 sites. Two now log, each an unexpected state: `[ANALYTICS_BUFFER_UNREADABLE]`, and `[PERF_MARK_FAILED]` (debug). Codecov flagged the perf line; it is reachable, and a test through the real dashboard page now covers it. Sixteen carry `swallow-ok`:
- storage blocked: `useAppearance` ×3, the SWR provider;
- analytics best-effort: `usePWAAnalytics` ×5, `exportService` ×2;
- a date that can't be formatted: `InsightMetadata`, `AccountSection`;
- cache reconciliation: the streak revalidation, the `BudgetScoreRing` scrub;
- the Supabase SSR cookie write during render, which `src/middleware.ts` refreshes.

**Rejected option (Niki, 2026-12-17):** telling the person that their appearance choice won't persist in private mode. It applies for the session, nothing they rely on is lost, and it doesn't justify a new text. It stays `swallow-ok`.

## PR 6: the join page (#162, merged)

**Before:** any failed check (network, 5xx, 200 without data) showed **"This invitation link is invalid."**, which the code didn't know.

**Now:** "invalid" appears only for an invalid answer. A failed check shows `join.errorUnverified` (Niki approved the text: "We couldn't check this invitation. Please try again." / „Поканата не можа да бъде проверена. Опитайте отново.“) with a Retry button (`common.retry`). It logs `[INVITATION_CHECK_FAILED]`.

## PR 7: the blocking lint rule (#165)

`scripts/ci/eslint-rules/no-silent-catch.js` is loaded by `scripts/ci/lint.mjs` through `rulePaths`, for product code only.
- **What counts as handled:** the census definitions (rethrow / return the error / tell the person / log), or `// swallow-ok: <reason>`. A reason shorter than 15 characters, or a token word such as "intentional", fails.
- **Self-test:** 8 must-find shapes and a must-not-find fixture, in all 151 product directories, as `.ts` and `.tsx`. Mutants R1–R5 each turn the gate NOT MEASURED.
- **On main the census and the rule find the same catches.** The one tier 1 missed, the comeback card's revalidation `.catch`, now has its reason. My listing had filtered by file name, which hid a second catch in a file I'd already touched.
- **`app/layout.tsx`:** its inline script is a string, so the rule can't see it. Its 3 catches carry their reasons by hand, and `layout-inline-script-catches.test.ts` guards them. The rule file and `docs/api-conventions.md` both say string-embedded scripts are outside the rule's reach.

## PR 8: the recording logger mock (#163, merged)

- **What was blind:** `jest.logger-bridge.js` makes the detector see logger calls that a mock (96 files) or the test log level hides. The real logger prints only `error` under test, and 12 of 17 `(non-fatal)` sites use `warn`.
- **The control:** it now requires 8 behaviours. Mutants B1–B5 each turn it red.
- **What it exposed:**
  - 2 real masked failures. In both score-route suites, the unlock push died on a mock gap and was absorbed. It is now asserted.
  - 9 deliberate swallows, now marked and asserted.
- **Also found:** Jest 30 uses a summary reporter for AI agents. The scanner then read no PASS lines, so the control failed for any agent-run scan. The script now passes `--reporters=default`.

## Evidence: why the logger bridge exists

On its **first run** over the suite, the bridge found **two real masked failures**. Before it, both were invisible.

- **Where:** both budget-score test suites (`score/__tests__/route.test.ts` and `shared-goal-achievements.test.ts`).
- **What broke:** unlocking an achievement sends one push (Story 15.5). In both suites that push died on `createServiceRoleClient is not a function`, because the test's server mock lacked the function.
- **Why it stayed hidden:** the dispatcher's non-fatal catch logged the failure through a **mocked** logger, so nothing printed. Every test still passed, and the push path had never actually been exercised.
- **Fix (#163):** the dispatcher is now mocked at its seam, and one push per batch is asserted (`count: 4` and `count: 2`).

That is the whole case for the bridge: a swallow behind a mocked logger is exactly what the detector existed to find, and it could not see it. The same run exposed 9 deliberate swallows. Each is now marked `detector: expected-swallow` and asserts on its log line.

## Lesson: who runs the tool is part of the proof

Jest 30 shortens its output when it detects an AI agent (`AI_AGENT`, `CLAUDECODE` and 9 other variables). With no `PASS <file>` lines, the scanner read no markers, so its control failed NOT MEASURED **when an agent ran it**. CI and Niki saw it working.

It is the "proof environment is not the production validator" lesson once more. This time it isn't about the database or the browser: it's about **who runs the tool**.

**The fix is in `detect-masked-failures.sh`, plus a must-find:**
- `--reporters=default` is pinned on every Jest run.
- The control runs **twice**: as a person or CI would (all 11 variables unset), and as an agent would (`AI_AGENT=1`). Every planted swallow must be found both times.
- A probe line reports whether this Jest still shortens agent output, so the agent run is known not to be vacuous.
- The scanner now says NOT MEASURED for a run with tests but no PASS lines, rather than reporting it clean.

**Mutants:**
- A1, the pin removed from the control: the person run passes, and the agent run fails all eight behaviours, which is exactly the blind spot.
- A2, the pin removed from the scan: NOT MEASURED.

## Still to do

- Merge #165 (the lint rule) and the agent must-find PR. Then the story is complete.
