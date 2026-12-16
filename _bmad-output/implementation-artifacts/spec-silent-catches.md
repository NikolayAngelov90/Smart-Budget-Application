# Spec: silent catches

Status: in progress. Started 2026-12-16. Niki accepted the census the same day.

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

## PR 1: readJsonBody (#157)

- 19 handlers now call `readJsonBody`. A malformed body gets 400 `INVALID_JSON`; any other error is rethrown. `{ optional: true }` covers the categories DELETE.
- 4 browser sites now call `readResponseJson`.
- The join page's catch has a different shape: it wraps the whole fetch and already tells the person. It is left for the tier pass.
- A parse error is recognised by its name. Under Jest, undici throws a SyntaxError from another realm, so the `instanceof` check answered 500 on every route.
- A sweep test derives every handler that reads a body from the route sources, so new routes are covered automatically.

## PR 2: tier 1, data writes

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

## Still to do

- Tier 2: money, dates, numbers.
- Tier 3: notifications.
- The cosmetic group.
- The `layout.tsx` inline script, by hand.
- The blocking lint rule, landing at 0.
- The recording logger mock.
