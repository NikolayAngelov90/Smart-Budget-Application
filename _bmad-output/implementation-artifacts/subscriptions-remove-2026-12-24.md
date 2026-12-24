# Subscriptions: "Remove" on every subscription (2026-12-24)

Branch `fix/subscriptions-remove` from main e78cfb6. A small PR, after the session-protection PR (#202) and before 17-5. No migration.

## Niki's request (2026-12-24, relayed)

> In the subscriptions list, once a subscription is kept there is no way to remove it.

Build list:

1. "Remove" on every subscription, whatever its status. It sets 'dismissed'. NOT a row delete. Test exactly that: remove a kept one, run the real detection, and it stays removed.
2. Undo in the toast, and a collapsed "Removed" list at the bottom of the page with "Restore". Restoring returns the status it had before if that is cheap, otherwise 'active'.
3. For 'kept' rows, detection updates the amount, currency, frequency and last charge, but NEVER the status. Keep the guarantee in the service's comment about not widening that predicate, with a test that fails if a run changes a kept or dismissed status.
4. Check every reader of these rows: nothing removed is counted anywhere. Tell me how a kept subscription that is long overdue is counted, and propose what it should do. Don't change that part without an answer.
5. If a removal fails, the person is told and the list doesn't pretend it worked.

Approved texts: title "Subscriptions" / „Абонаменти"; "Remove" / „Премахни"; toast "Subscription removed" / „Абонаментът е премахнат" with "Undo" / „Отмени"; "Removed ({count})" / „Премахнати ({count})"; "Restore" / „Върни"; toast "Subscription restored" / „Абонаментът е върнат"; under the list "Removing hides it here only. It doesn't cancel the subscription itself." / „Премахването го скрива само тук. Не прекратява самия абонамент." Replace „Гробище" wherever it appears.

## What was built

| # | Where | What |
|---|---|---|
| 1 | `SubscriptionItem.tsx` | "Remove" on every row. "Keep" only on active and unused rows (a kept one is already kept). |
| 1 | `SubscriptionGraveyard.tsx` | Remove sends `PATCH {status:'dismissed'}`. Nothing is deleted. |
| 2 | `SubscriptionGraveyard.tsx` | The toast "Subscription removed" has an Undo button. Undo returns **the status the row had before**: kept stays kept, unused stays unused. This was cheap: the row is already in hand when Remove is pressed. The removed list is collapsed (a button with `aria-expanded`/`aria-controls`, showing the count). "Restore" there returns 'active': the earlier status is not stored. For a removed **active or unused** one, the next run sets the right status again. For a removed **kept** one it does not: the Keep is lost (the person can press Keep again). That is Q5. |
| 2 | `api/subscriptions/route.ts` | GET returns `removed` (the dismissed rows) beside `data`. `data` and `count` never contain a removed one. |
| 2 | `api/subscriptions/[id]/route.ts` | Accepts `dismissed`, `kept`, `active`, `unused`. Undo and Restore need the last two; anything else is still a 400. |
| 3 | `subscriptionService.ts` | `detectSubscriptions`: active and unused rows are updated as before. **Kept** rows get amount, currency, frequency and last charge, and **no `status`** in the update. **Dismissed** rows are not touched. The "do not widen the predicate" comment stays where it was; a second comment on the kept branch says the status is not in that update. |
| 5 | `SubscriptionGraveyard.tsx` | No optimistic change. A failed PATCH (network or non-2xx) logs `[SUBS_STATUS]`, shows "actionError", and returns false. The removal toast and Undo appear **only** after a successful save. |
| texts | `messages/en.json`, `messages/bg.json` | The approved texts. `dismiss` and `actionDismissed` were removed (no reader left). „Гробище" appeared in only one place, the bg `subscriptions.title`, now replaced (grep over `messages/`, `src/`, `public/`, `docs/`). The en "Subscription Graveyard" is now "Subscriptions". |

The Undo button is built outside the `toast({...})` call. The toast lint rule read its prop values (`"xs"`, `"outline"`) as on-screen text. Its words come from `t('undo')`.

## Item 4: every reader of `detected_subscriptions`

Found with `grep -rn "detected_subscriptions" src` (non-test files). There are 4 readers besides the service's own writes:

| Reader | Statuses it counts | Removed counted? | Test that pins it (new in this PR unless noted) |
|---|---|---|---|
| Subscriptions list (`getSubscriptionsForUser`, also behind the hub tile and its count) | active, unused, kept; the hub tile's `monthlySubscriptions` then keeps active and kept | no | `getSubscriptionsForUser › asks for this person's rows and never a removed one`; hub tile `monthlySubscriptions … dismissed → null` (existing); RLS `the list keeps it out of data` |
| Removed list (`getRemovedSubscriptionsForUser`) | dismissed only | shown, not counted | `getRemovedSubscriptionsForUser › … removed rows only` |
| Welcome-back summary (`reengagementService`) | active, kept | no | `MUST-FIND: adds stored amounts only…` now asserts `.in('status', ['active','kept'])` |
| What-if (`/api/what-if`) | **active only** | no | `MUST-FIND: stored amounts only…` now asserts `.eq('status','active')` |
| Unused check (`flagUnusedSubscriptions`, a writer) | reads active only, writes 'unused' | never flags kept or removed | unit test asserts the read filter; RLS: a kept and a removed row 6 months overdue → 0 flagged, statuses unchanged |

**Nothing removed is counted anywhere.**

**Inconsistency found, not changed:** what-if leaves out **kept** subscriptions, while the hub total and welcome-back count them. That may be deliberate: a kept subscription is one the person chose to keep, so "what if I cancelled it" matters less. It is a question for Niki (Q2 below).

### How a long-overdue kept subscription is counted (Niki asked; not changed)

**Before this PR:** detection never touched a kept row, so its amount and last charge stayed as they were when the person pressed Keep.

**After this PR:** a kept row's amount and last charge follow its charges while detection still finds them.

**When the charges stop:** while at least 3 of the old charges stay inside detection's 6-month window, they still form the pattern, so detection finds nothing new (and, after the review fixes, does not write). After that, detection stops seeing the merchant and the row is simply left as it is. Either way nothing marks it as overdue. `flagUnusedSubscriptions` reads active rows only, so a kept row is never flagged. Concretely, a kept subscription with no charge for six months is still:

- counted in the hub tile's monthly total at its last amount;
- counted in the welcome-back summary;
- not counted in what-if (it never was);
- shown in the list as "Kept", with its last charge date.

**Proposal (Q1):**

- **Never change its status.** The person's decision stands, as Niki asked in item 3.
- **Stop counting it in totals once it is overdue by the same rule the unused check uses** (more than 1.5× its interval since the last charge, e.g. 45 days for a monthly one). That means the hub monthly total and welcome-back.
- **On its row, show a line such as "No charge since {date}".** The text needs Niki's approval.

The alternative is to keep counting it as now. That over-states the monthly cost of something that may have ended, which is the same class of error as "unknowable ≠ 0" in the degradation policy.

## Questions for Niki

- **Q1:** a long-overdue kept subscription: stop counting it in totals and show a "No charge since …" line (text to approve), or keep counting it as now? (The proposal is above.)
- **Q2:** what-if leaves out kept subscriptions; should it include them like the hub total and welcome-back do?
- **Q3:** with the approved title, the page now says „Абонаменти" twice: the page heading and the card heading below it (see `after-2-mobile.png`). Before, the card said „Гробище на абонаменти". Proposal: drop the card heading on this page and keep its one-line description. This is not changed, because the title was an approved text.

Also seen and not changed (it predates this PR): on a 430 px screen the "Potentially unused" badge squeezes the amount of its row into two lines ("35,00 €" over "· Месечно"). It is visible in both before and after.

## Evidence

**Real-database test** (`subscription-remove.rls.test.ts`). It uses the real routes, the real `detectSubscriptions` and `flagUnusedSubscriptions`, and a real person on the local stack:

```
    √ detection finds it, the person keeps it
    √ a run updates the kept one's amount and last charge, never its status
    √ remove a kept one, run the real detection: it stays removed, untouched, not re-created
    √ the list keeps it out of `data` (what every total reads) and in `removed`
    √ the route takes a removed one back to kept (what Undo sends after removing a kept one)
    √ another person cannot remove it
    √ the unused check never flags a kept or a removed one, however overdue
```

"Stays removed, untouched": after the removal there is a new charge, then a detection run. The row is `toEqual` to its state before the run (status, amount, last charge, `updated_at`), and there is still exactly one row.

**Full gate** (`npm run verify` in the worktree, RLS credentials NOT exported):

```
files linted: 848   errors: 0   warnings: 0 (max 0)
Test Suites: 37 skipped, 357 passed, 357 of 394 total
Tests:       268 skipped, 4381 passed, 4649 total
```

**Mutants** (`$TEMP/mutmulti.py`, restored from copies). The command runs the RLS test with the local stack's credentials, plus the service, API, component, what-if and welcome-back suites:

```
### CONTROL
     Test Suites: 8 passed, 8 total
     Tests:       106 passed, 106 total
### K1 kept update writes status active
     ● Removing a subscription survives detection › a run updates the kept one's amount and last charge, never its status
     ● detectSubscriptions — a person's decision stands › a KEPT row gets the new amount, currency, frequency and last charge — and no status
     Tests:       2 failed, 104 passed, 106 total
### K2 kept rows not updated (old freeze)
     ● Removing a subscription survives detection › a run updates the kept one's amount and last charge, never its status
     ● detectSubscriptions — a person's decision stands › a KEPT row gets the new amount, currency, frequency and last charge — and no status
     Tests:       2 failed, 104 passed, 106 total
### K3 predicate widened to dismissed
     ● Removing a subscription survives detection › remove a kept one, run the real detection: it stays removed, untouched, not re-created
     ● Removing a subscription survives detection › the list keeps it out of `data` (what every total reads) and in `removed`
     ● detectSubscriptions — a person's decision stands › a REMOVED (dismissed) row is not updated and not re-inserted
     Tests:       3 failed, 103 passed, 106 total
### K4 removed row re-inserted
     ● … remove a kept one, run the real detection: it stays removed, untouched, not re-created
     ● detectSubscriptions — a person's decision stands › a REMOVED (dismissed) row is not updated and not re-inserted
     (+4 RLS steps that follow it)
     Tests:       6 failed, 100 passed, 106 total
### F1 unused check reads every status
     ● Removing a subscription survives detection › the unused check never flags a kept or a removed one, however overdue
     ● flagUnusedSubscriptions › flags subscription as unused when overdue by >1.5x interval
     Tests:       2 failed, 104 passed, 106 total
### L1 list includes dismissed
     ● Removing a subscription survives detection › the list keeps it out of `data` (what every total reads) and in `removed`
     ● getSubscriptionsForUser › asks for this person's rows and never a removed (dismissed) one
     Tests:       2 failed, 104 passed, 106 total
### L2 removed list reads kept
     ● … the list keeps it out of `data` … and in `removed`
     ● getRemovedSubscriptionsForUser › asks for this person's removed (dismissed) rows only
     Tests:       2 failed, 104 passed, 106 total
### R1 GET drops removed
     ● … the list keeps it out of `data` … and in `removed`
     ● GET /api/subscriptions › returns the removed ones in their own list, never in `data` or `count`
     Tests:       2 failed, 104 passed, 106 total
### P1 PATCH refuses unused
     ● PATCH /api/subscriptions/:id › accepts a restore to unused
     Tests:       1 failed, 105 passed, 106 total
### W1 what-if counts dismissed
     ● GET /api/what-if › MUST-FIND: stored amounts only; subscriptions at the stored rate; the rest counted
     Tests:       1 failed, 105 passed, 106 total
### E1 welcome-back counts dismissed
     ● getReengagementSummary › MUST-FIND: adds stored amounts only, and counts what has none yet
     Tests:       1 failed, 105 passed, 106 total
### U1 failure pretends success
     ● SubscriptionGraveyard › Remove, Undo and Restore (Niki, 2026-12-24) › a failed removal says so, and the list does not pretend it worked
     Tests:       1 failed, 105 passed, 106 total
### U2 removal toast even on failure
     ● SubscriptionGraveyard › Remove, Undo and Restore (Niki, 2026-12-24) › a failed removal says so, and the list does not pretend it worked
     Tests:       1 failed, 105 passed, 106 total
### U3 Undo restores active, not before
     ● SubscriptionGraveyard › Remove, Undo and Restore (Niki, 2026-12-24) › Undo returns the status it had before (kept stays kept)
     Tests:       1 failed, 105 passed, 106 total
### U4 Remove only where Keep is
     ● SubscriptionGraveyard › … Remove sets "dismissed" (not a delete), refreshes, and offers Undo
     ● SubscriptionGraveyard › … Undo returns the status it had before (kept stays kept)
     ● SubscriptionItem › a kept subscription can be removed (no longer a dead end), and is not offered Keep
     ● SubscriptionItem › Remove hands the subscription (with its status) to onRemove
     Tests:       4 failed, 102 passed, 106 total
### U5 removed-list Restore sends dismissed
     ● SubscriptionGraveyard › … the removed ones: a collapsed list with their count, Restore returns "active"
     Tests:       1 failed, 105 passed, 106 total
```

(Lines marked … are shortened here; the full output is in `$TEMP/mut-subs.out`.) The U-series ran before the Undo button moved out of the toast call (a lint fix). They were re-run after the move, on the component suites:

```
### CONTROL
     Tests:       25 passed, 25 total
### U1 failure pretends success
     Tests:       1 failed, 24 passed, 25 total   (a failed removal says so…)
### U2 removal toast even on failure
     Tests:       1 failed, 24 passed, 25 total   (a failed removal says so…)
### U3 Undo restores active, not before
     Tests:       1 failed, 24 passed, 25 total   (Undo returns the status it had before)
### U4 Remove only where Keep is
     Tests:       4 failed, 21 passed, 25 total
### U5 removed-list Restore sends dismissed
     Tests:       1 failed, 24 passed, 25 total   (Restore returns "active")
```

**Screenshots** (local stack, Bulgarian, `scripts/local-only/subscriptions-look.mjs`), in `epic-17/subscriptions-screens/`:

- before: `before-1-desktop`, `before-2-mobile`, `before-3-mobile-kept-open`. The kept row opened shows only "Last charge": no button, a dead end.
- after: `after-1-desktop`, `after-2-mobile`, `after-3-mobile-kept-open` (Remove), `after-4-mobile-removed-toast` (toast with Undo; "Removed (2)"; the note), `after-5-mobile-removed-list` (Spotify and Magazine with Restore).

The before shots come from the #202 checkout. `git diff --stat origin/main HEAD` over the subscription components, routes, page, hook, service and `messages/` is empty, so they show main's subscriptions page.

## Review triage (written before the fixes)

There were four layers: blind hunter (BH), edge case hunter (EC), verification gap (VG) and acceptance auditor (AA). The auditor found every build item and every text met, except item 3's comment (AA2). The rest are defects and gaps.

### Patch

| # | Finding (layers) | Fix |
|---|---|---|
| P1 | Status writes are matched by id only. A removal that lands while the cron runs can be overwritten with 'active'/'unused'. The PATCH accepts any transition, so Undo can overwrite a decision made in another tab. (VG1, BH2, BH7) | Every status write carries a guard. Detection: `.eq('status', existing.status)`, and the kept branch `.eq('status','kept')`. The unused check: `.eq('status','active')`. `updateSubscriptionStatus` gets a transition table: dismissed ← active/unused/kept; kept ← active/unused/dismissed; active/unused ← dismissed only. An update that matches no row is a **409**, and the UI says it failed. |
| P2 | The detection lookup ignores its error. A transient error, or two rows for one merchant (PGRST116), gives `existing = null`, so a fresh 'active' copy is inserted and a removed subscription comes back. Insert and update errors are ignored too. (EC1) | A failed lookup skips that merchant with a warning and never inserts. Insert and update errors are logged. A unique index is deferred (D1). |
| P3 | Undo uses a stale status: the client's copy, maybe from the localStorage cache or from before a Keep that has not been re-fetched yet. Buttons come back on before the refetch. One `updatingId` slot is shared by overlapping updates. Undo can be pressed twice. (BH1, BH3, EC2, EC5, EC11, AA8) | The PATCH answer carries `previous` (the status the server read), and Undo uses that. One list-wide in-flight guard covers Remove, Keep, Undo and Restore, and it is released only after the list has been fetched again. |
| P4 | Toasts share the id `removed-<id>`; Chakra does not dedupe, and `close(id)` closes both. Undo closes its toast before the save has worked. (BH6, BH8, EC2) | One toast id per removal. Undo closes its toast only after the save succeeds. |
| P5 | `showRemoved` stays true after the list empties. Focus falls to `<body>` when the row goes. The open accordion item moves to a neighbour. (BH4, BH13, EC9) | The list closes when it empties. After Remove or Restore, focus moves to the card heading. The accordion's open item is tracked by id. |
| P6 | Once every subscription is removed, the card says "No recurring charges detected yet" above "Removed (3)", which is false. (EC3) | The empty-state line shows only when nothing is removed either. The **hub tile** has the same problem, but fixing it needs a new text → Q4. |
| P7 | The guarantee comment is now partly false (kept rows are updated). `docs/cron-schedule.md` and the PATCH JSDoc describe the old behaviour. `statusDismissed` is dead text. (AA2, AA4, AA5) | Comment rewritten: the guarantee is about STATUS, and the 2026-10-03 evidence was about the earlier freeze. Docs and JSDoc updated. Dead key removed if nothing reads it. |
| P8 | The kept update writes on every run even when nothing changed, which bumps `updated_at`. (BH12) | Write only when a figure changed. That also keeps the old `updated_at` evidence meaningful. |
| P9 | The removed-list read failing turns the whole GET into a 500. That blanks the card and the hub tile, which share the key. (BH14, EC7) | Treated as enrichment under the degradation policy: warn, return `removed: null`; the hook's `?? []` hides the list. Nothing false is shown: no count, no "empty". The 500 test becomes a test of this. |
| P10 | Test gaps: (VG2, VG3, VG4, VG6, VG9, BH10, AA6) | The `t` mock fills `{count}`; the `aria-controls` target exists and holds Restore. The list starts not visible. The hook passes `removed` through (with a mutant), and an old cached shape gives `[]`. Failed Undo and Restore are tested. A thrown fetch is tested. `toast.close` gets the right id. The kept update and lookup chains are pinned by index. |
| P11 | Real-database test: `toLocalISODate` of a UTC-midnight date fails west of UTC. Before the 10th, it inserts a future charge. One step is labelled as Undo evidence but only proves dismissed → kept is accepted. The look script writes DATE values with `toISOString`. (BH11, BH15, VG7) | Compare dates as `yyyy-MM-dd` strings. Base on the 10th of the **previous** month. Rename the step. Local dates in the look script. |
| P12 | Record: "the next detection run sets the right one anyway" is false for kept rows. Item 4 detail: detection keeps writing the last charge only while 3 charges stay inside its window. „Гробище" is still in the live Epic 17 inventory. The screenshots predate the lint move. (AA1, EC4, AA7, VG8, VG5) | Record corrected, and the kept case offered to Niki (Q5). Inventory line updated (the frozen `audit.json` measurement is left). Screenshots re-taken after the fixes. Whether the closed Collapse is still reachable with Tab (BH9) is checked in the browser. |

### Decision needed (Niki)

- **Q4:** the hub tile says "No recurring payments found yet" when every subscription is removed. Its text needs approval. Proposed: "All subscriptions removed" / „Всички абонаменти са премахнати".
- **Q5:** "Restore" in the removed list returns 'active', so an earlier **Keep** is lost (the row can later be flagged unused). Returning the exact earlier status needs one column (`status_before_removal`), i.e. a migration under #116's rules. Proposed: leave it as is. Undo already returns the exact status, and after a Restore, pressing Keep brings it back.
- **Q6:** the approved note "Removing hides it here only" is not literal: a removed subscription also leaves the hub total and welcome-back. Its intent ("it does not cancel it with the provider") is right. Keep it, or reword? Not changed.

### Defer (reported, not in this PR)

- **D1:** no unique index on (user_id, merchant_pattern), so duplicates are possible. This needs a migration. P2 stops the endless inserts. (EC1)
- **D2:** the person has full INSERT/UPDATE/DELETE on this server-derived table through PostgREST (migration 012). The project rule for server-derived tables is service-role writes plus SELECT-only RLS. This predates the PR, and nothing is newly forgeable. Fixing it means a migration and moving the PATCH to the service role. (EC12)
- **D3:** a merchant whose newest charges are in a new currency, with fewer than 3 of them, is skipped, so an active row can be flagged unused while it is still being paid. Predates. (EC8)
- **D4:** the cron's "N detected" log counts removed merchants too. Predates. (EC13)

### Dismissed

- **Undo only in a 6-second toast (WCAG 2.2.1)** (BH5, EC10). There is an equivalent path that needs no time: "Removed (n)" → Restore → Keep gives back any earlier status. Chakra pauses the toast on hover. Q5 covers making it one step.
- **A kept row takes a new frequency from its charges** (EC6). Item 3 asks for exactly that.
- **"The median of [9.99, 9.99, 10.49, 10.49] is 10.24"** (BH11). The code takes the upper middle value (`sorted[floor(n/2)]`), and the test pins that.
- **A test pinning the 16 texts to messages/** (VG10). The CI parity check and the diff cover it. VG checked them code point by code point.

## Fixes after the review (P1–P12)

All of the patch items above are done. Changes beyond the triage text:

- P7: `statusDismissed` stays. `SubscriptionItem`'s status switch still reads it, so the triage's condition ("if nothing reads it") is not met. It never shows, because removed rows do not render through that component.
- Also found while fixing P10: three existing tests looked for the text 'Subscription Graveyard', which can no longer appear, so they could not fail. They now look for 'Subscriptions'.

**Browser checks** (`subscriptions-look.mjs`, local stack, after the fixes):

```
"focusAfterRemove": "Абонаменти",
"closedListHidden": true,
"restoreReachedWhileClosed": false,
"afterRestore": "Премахнати (1)"
```

That settles BH9: the closed list is hidden, and 40 presses of Tab never reach a „Върни" in it. The `after-*` screenshots were re-taken from this code. The `before-*` ones are unchanged.

**Real-database test after the fixes:** local stack, the new file plus `currency-stories.rls.test.ts`, which seeds subscription rows:

```
    √ detection finds it, the person keeps it
    √ a run updates the kept one's amount and last charge, never its status
    √ a run with nothing new does not write the kept row (its updated_at stays)
    √ a Restore to active on a KEPT row is refused (409): only a removed one is restored
    √ remove a kept one, run the real detection: it stays removed, untouched, not re-created
    √ the list keeps it out of `data` (what every total reads) and in `removed`
    √ the route takes a removed one back to kept (what Undo sends after removing a kept one)
    √ another person cannot remove it
    √ the unused check never flags a kept or a removed one, however overdue
Test Suites: 2 passed, 2 total
Tests:       13 passed, 13 total
```

**Mutants after the fixes:** 31 mutants, the RLS test included. `$TEMP/mut-subs2.out`. The K/F/L/R/P/W/E/U series were re-run on the changed code; U3 is replaced by G11.

```
### CONTROL                                           Tests:       132 passed, 132 total
### K1 kept update writes status active               Tests:       4 failed, 128 passed, 132 total
### K2 kept rows not updated (old freeze)             Tests:       2 failed, 130 passed, 132 total
### K3 predicate widened to dismissed                 Tests:       3 failed, 129 passed, 132 total
### K4 removed row re-inserted                        Tests:       6 failed, 126 passed, 132 total
### F1 unused check reads every status                Tests:       2 failed, 130 passed, 132 total
### L1 list includes dismissed                        Tests:       2 failed, 130 passed, 132 total
### L2 removed list reads kept                        Tests:       2 failed, 130 passed, 132 total
### R1 GET drops removed                              Tests:       3 failed, 129 passed, 132 total
### P1 PATCH refuses unused                           Tests:       1 failed, 131 passed, 132 total
### W1 what-if counts dismissed                       Tests:       1 failed, 131 passed, 132 total
### E1 welcome-back counts dismissed                  Tests:       1 failed, 131 passed, 132 total
### G1 active/unused write without status guard       Tests:       2 failed, 130 passed, 132 total
### G2 kept write without status guard                Tests:       1 failed, 131 passed, 132 total
### G3 unused flag write without status guard         Tests:       1 failed, 131 passed, 132 total
### G4 transition table lets active come from kept    Tests:       3 failed, 129 passed, 132 total
### G5 person's write not guarded by the status read  Tests:       1 failed, 131 passed, 132 total
### G6 no-row update reported as success              Tests:       1 failed, 131 passed, 132 total
### G7 failed lookup treated as no row                Tests:       1 failed, 131 passed, 132 total
### G8 kept row written every run                     Tests:       2 failed, 130 passed, 132 total
### G9 removed-list failure fails the GET             Tests:       1 failed, 131 passed, 132 total
### G10 hook drops removed                            Tests:       1 failed, 131 passed, 132 total
### G11 Undo uses the screen's status                 Tests:       1 failed, 131 passed, 132 total
### G12 no one-at-a-time guard                        Tests:       132 passed, 132 total   <- SURVIVED
### G13 Undo closes toast before saving               Tests:       1 failed, 131 passed, 132 total
### G14 none-detected shown when all removed          Tests:       1 failed, 131 passed, 132 total
### G15 conflict answered as not found                Tests:       2 failed, 130 passed, 132 total
### U1 failure pretends success                       Tests:       2 failed, 130 passed, 132 total
### U2 removal toast even on failure                  Tests:       2 failed, 130 passed, 132 total
### U4 Remove only where Keep is                      Tests:       4 failed, 128 passed, 132 total
### U5 removed-list Restore sends dismissed           Tests:       1 failed, 131 passed, 132 total
```

Each red was checked against the test it names. For example:

- G7 → "a failed lookup is not 'no row'".
- G8 → the unit "not written" test and the RLS "updated_at stays" step.
- G11 → "Undo returns the status the SERVER had".
- G15 → the route's 409 test plus the UI failure tests.

**G12 survived.** Its test double-clicked Remove, but after the first click the Remove button is already disabled, so the guard was never reached. The guard exists for the Undo button inside the toast, which has no disabled state. A test was added for exactly that ("Undo pressed twice while saving sends one request"), and G12 was re-run on the component suites:

```
### CONTROL
     Tests:       30 passed, 30 total
### G12 no one-at-a-time guard
     ● … › Undo pressed twice while saving sends one request (the toast button has no disabled state)
     Tests:       1 failed, 29 passed, 30 total
```

The mutants ran before `subscriptionService.ts` was formatted. `npm run verify`'s format check flagged it afterwards. Formatting moved line breaks only, so the anchors and the results still hold.

**Full gate after the fixes** (`npm run verify`, worktree, without RLS credentials):

```
files linted: 849   errors: 0   warnings: 0 (max 0)
All matched files use Prettier code style!
Test Suites: 37 skipped, 358 passed, 358 of 395 total
Tests:       270 skipped, 4406 passed, 4676 total
```
