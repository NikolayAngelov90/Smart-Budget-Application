# Subscriptions and forecast follow-up (Niki's four answers, 2026-12-25)

Status: review (PR open). One small PR from main, independent of #208. No migration.

## The request (Niki, 2026-12-25)

1. A kept subscription counts again after any newer charge from the same merchant. The amount and
   frequency still change only through detection.
2. A kept subscription is overdue only if the person recorded other expenses after the day its
   charge was due. Check whether "possibly unused" has the same fault; report before changing it.
3. Texts: the tile „{count, plural, one {# за проверка} other {# за проверка}}“; the card
   „Премахнатите абонаменти не можаха да се заредят. Опитайте отново.“; the page
   „Абонаментите не можаха да се заредят. Опитайте отново.“; both errors with the existing Retry.
4. The middle of the three payment days for the two forecast TEXT lines only; whether an unpaid
   bill is still expected keeps 7 days after the LATEST day. With two payments a month, "usually
   paid by now" only after both days and "usually spent later" only before both; none between.

## What was built

- **1:** `moveKeptLastCharge` (subscriptionService): one guarded update of `last_seen_at` only
  (the person's row, that merchant, status kept, an OLDER last charge). Called after an expense
  with a merchant is saved (best-effort, awaited, logged on failure), and by the nightly detection
  run for the person's kept rows (after its own writes) for charges entered other ways.
- **2:** the shared rule (`counting.ts`): `isChargeLate` (the old rule: no charge for more than 1.5
  intervals) and `isOverdue(sub, now, lastExpenseOn)` = late AND the latest expense is after
  `dueOn` (last charge + one interval). `lastExpenseOn` is a required argument of
  `countsInTotals`/`leftTotalsAsOverdue`, so no reader can forget it; the three readers (the
  monthly total via `/api/subscriptions`, welcome back, what-if) get it from `getLatestExpenseOn`.
  A failed read of it: a 500 for the list (core), the same handling as the subscriptions read
  elsewhere.
- **3:** `needsChecking` (possibly unused, or kept and overdue) gives the tile its count when none
  of the listed ones counts; the card shows the page text with Retry when the list fails (it
  showed nothing), and the removed-list text with Retry when only that list failed
  (`removedFailed`: the server's null, not an older cached answer).
- **4:** `usualDays`: the middle of the months' earliest and of their latest payment days; the
  lines compare with those, the "still expected" rule keeps the latest day.

## "Possibly unused": the same fault, NOT changed (Niki asked for a report first)

The nightly check (`flagUnusedSubscriptions`) marks an ACTIVE subscription "possibly unused" when
its charge is late (more than 1.5 intervals), whatever the person recorded. So someone who stops
recording for six weeks gets their active monthly subscriptions flagged, though nothing shows they
stopped paying: the same fault the kept rule had. It now calls `isChargeLate` (the unchanged old
rule) so this PR does not change it. The fix would be the same condition (`isOverdue` with the
latest expense). Decision for Niki.

## Evidence

- RLS suite (local stack): `subscription-remove.rls.test.ts` `Tests:       13 passed, 13 total`,
  including a new step: through the person's OWN session, one newer charge moves a kept row (RLS
  allows the write) and it counts in what-if and welcome back again; an older charge moves nothing.
- Mutants (`mutmulti.py`, copies restored; 12 suites):

```
### CONTROL
     Test Suites: 12 passed, 12 total
     Tests:       253 passed, 253 total
### B1 overdue ignores what was recorded
     ● GET /api/what-if › kept subscriptions are offered too, overdue kept ones are not (the one shared rule)
     ● isOverdue (a kept one): late AND other expenses recorded after it was due (Niki, 2026-12-25) › nothing recorded at all → overdue null
     ● isOverdue (a kept one): late AND other expenses recorded after it was due (Niki, 2026-12-25) › the latest expense before the due day → overdue 2026-
     ● isOverdue (a kept one): late AND other expenses recorded after it was due (Niki, 2026-12-25) › the latest expense ON the due day → overdue 2026-11-2
     ● countsInTotals › a kept one with a late charge still counts when the person recorded nothing since
     ● countsInTotals › "No charge since" exactly when a kept one is out because it is overdue
     ● countsInTotals › needs checking: possibly unused, or kept and overdue
     ● getReengagementSummary › counts by the one shared rule: kept ones too, not overdue ones
     ● the helpers › monthlySubscriptions: weekly, monthly, quarterly and annual as monthly; kept counts
     ● SubscriptionItem — "No charge since" › a kept one with a late charge but nothing recorded since its due day has no such line
     Test Suites: 5 failed, 7 passed, 12 total
     Tests:       10 failed, 243 passed, 253 total
### B2 an expense ON the due day counts
     ● isOverdue (a kept one): late AND other expenses recorded after it was due (Niki, 2026-12-25) › the latest expense ON the due day → overdue 2026-11-2
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
### B3 move: an older charge moves it back
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › moves the last charge of a KEPT row of that merc
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
### B4 move: not only kept ones
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › moves the last charge of a KEPT row of that merc
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
### B5 POST: no move
     ● an expense with a merchant moves a kept subscription of it, with that day
     ● a failed move never fails the transaction (logged; the nightly run moves it too)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       2 failed, 251 passed, 253 total
### B6 nightly: moves when nothing is newer
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › the nightly run leaves a kept one alone when its
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
### B7 list route: no latest expense
     ● GET /api/subscriptions › when only the removed list cannot be read: the list and totals load, `removed` is null
     ● GET /api/subscriptions › sends the day of the latest expense (the one rule needs it); a failed read is a 500
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       2 failed, 251 passed, 253 total
### B8 to-check misses overdue kept ones
     ● countsInTotals › needs checking: possibly unused, or kept and overdue
     ● the topics › subscriptions: "none found" is never said while some are listed or unknown
     Test Suites: 2 failed, 10 passed, 12 total
     Tests:       2 failed, 251 passed, 253 total
### B9 forecast lines back to the latest day
     ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › a bill paid twi
     ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › the text lines
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       2 failed, 251 passed, 253 total
### B10 card: removed-list failure silent
     ● SubscriptionGraveyard › when a list could not be read (Niki, 2026-12-25) › only the removed list: the list still shows; says so for that part, with
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
### B11 welcome back: nothing recorded passed as none
     ● getReengagementSummary › counts by the one shared rule: kept ones too, not overdue ones
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 252 passed, 253 total
```

## Review Findings (2027-01-01; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code.

### Patch

- **F-P1 (high) The page's "could not be loaded" text never shows on the failure it is for.** A first
  load that fails leaves `hasHistory` false and both lists empty, and an earlier early return gives
  nothing before the new branch. The test passed on an impossible fixture (`hasHistory: true`). The
  same return, and the page's „Още не са открити повтарящи се плащания“, also hide a failed removed
  list for someone without enough history. Fix both; the test uses the real hook's failure state.
- **F-P2 (medium) A failed refresh replaces a list that is on the screen** with the failure card. Fix:
  the card only when there is nothing to show; the list stays otherwise.
- **F-P3 (medium) An EDIT that makes a charge newer or gives it the merchant waits for the night.**
  "Any newer charge" counts at once: the edit route makes the same call.
- **F-P4 (medium) The real hook's two new fields are untested** (`removedFailed`, `lastExpenseOn`):
  every component test mocks the hook.
- **F-P5 (medium) The nightly pass's failure paths are untested**: a failed kept read or move must
  not lose the run's outcome.
- **F-P6 (low)** The failure texts are not announced: `role="alert"`.
- **F-P7 (low)** `moveKeptLastCharge` takes the day only (a full timestamp with an offset could move
  it a day).
- **F-P8 (low)** Stale or unclear words: the tile's comment ("shows no figure"), the
  `flagUnusedSubscriptions` docblock; the kept-subscription test's header (a copied docblock, and
  the `@jest-environment` in the second one, where Jest does not read it); "yesterday" as a UTC
  day in tests.
- **F-P9 (low)** The new RLS step cleans up in `finally`, for its own person only.

### Defer (board, with 17-11)

- **A charge that moved a kept one's last charge and is then DELETED (or edited away) is not taken
  back.** The subscription counts until it is late again (at most 1.5 intervals). Moving back needs
  the merchant's remaining charges; 17-11 rewrites who writes this table.

### Dismissed (with the reason)

- Twice-a-month bills: Niki's answer 4 names exactly this ("before both", "after both", none between).
- Retry on the removed-list text: Niki's first answer gave it to both errors; the text itself says
  „Опитайте отново“. Shown whenever that list fails, also under a working list.
- Expenses dated in the future: the create and edit routes refuse them (`DATE_IN_FUTURE`).
- `last_seen_at` null: NOT NULL. An index for the latest-expense read: `idx_transactions_date`
  (user_id, date DESC).
- `middle()` with other than three months: `isBill` requires exactly three.
- The nightly move missing from the run's counts: logged with its own code; `updated` counts
  detection's writes. Adding a fifth number is not worth the noise.
- „{n} за проверка“ only when nothing counts: the state Niki gave the text for.
- An older cached answer has no `lastExpenseOn` for one refresh: then nothing is called overdue, and
  the refresh starts with the page.
- The extra query on saving an expense: it runs while the streak is being written; one indexed
  update.

## The fixes (after the triage above)

F-P1 to F-P9 done as triaged. The edit route now moves a kept one's last charge with the day and the
merchant as saved. RLS suites after them (subscriptions and transaction edits, local stack):
`Tests:       23 passed, 23 total`. Mutants (each runs its own suite; the control runs all five):

```
### CONTROL
     Tests:       165 passed, 165 total
### F1 a failed first load shows nothing again
     ● SubscriptionGraveyard › when a list could not be read (Niki, 2026-12-25) › the list: says so, with Retry (it used to show nothing)
     Tests:       1 failed, 42 passed, 43 total
### F2 a failed removed list is 'nothing' without history
     ● SubscriptionGraveyard › when a list could not be read (Niki, 2026-12-25) › the removed list failed, nothing listed and too little history: says so,
     Tests:       1 failed, 42 passed, 43 total
### F3 a failed refresh hides the list
     ● SubscriptionGraveyard › when a list could not be read (Niki, 2026-12-25) › a failed REFRESH keeps the list that is on the screen
     Tests:       1 failed, 42 passed, 43 total
### F4 page: 'none found' over a failed removed list
     ● the topics › subscriptions: "none found" is never said while some are listed or unknown
     Tests:       1 failed, 27 passed, 28 total
### F5 edit: no move
     ● a kept subscription of the merchant counts again at once after an edit too (Niki, 2026-12-25) › with the day and the merchant as SAVED, whichever of
     ● a kept subscription of the merchant counts again at once after an edit too (Niki, 2026-12-25) › a failed move never fails the edit
     Tests:       2 failed, 13 passed, 15 total
### F6 edit: a failed move fails the edit
     ● a kept subscription of the merchant counts again at once after an edit too (Niki, 2026-12-25) › a failed move never fails the edit
     Tests:       1 failed, 14 passed, 15 total
### F7 nightly: a failed move loses the run
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › nightly, the move fails: logged, and the run sti
     Tests:       1 failed, 69 passed, 70 total
### F8 nightly: a failed read loses the run
     ● detectSubscriptions › a failed insert is counted as failed, not as new
     ● detectSubscriptions — a person’s decision stands › a failed lookup is not "no row": nothing is inserted (a removed one stays removed)
     ● detectSubscriptions — a person’s decision stands › an update that failed is counted as failed
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › nightly, the kept rows cannot be read: logged, a
     Tests:       4 failed, 66 passed, 70 total
### F9 move through the time, not the day
     ● a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25) › takes the DAY of the charge, never its time or o
     Tests:       1 failed, 69 passed, 70 total
### F10 hook: an old answer is a failure
     ● useSubscriptions › the removed list failed only when the server says so (missing: an answer cached by an older build)
     ● useSubscriptions › a first load that fails: no history, nothing listed, and an error (what the card sees)
     Tests:       2 failed, 7 passed, 9 total
### F11 hook: latest expense lost
     ● useSubscriptions › hands the day of the latest expense through; missing in an older answer is null
     Tests:       1 failed, 8 passed, 9 total
```

## Verify, and the texts in a browser (2027-01-01)

`npm run verify` (this worktree, at eb26d74; only the board line, this record and the look script
came after): exit 0, lint `files linted: 871   errors: 0   warnings: 0 (max 0)`, `All matched files use
Prettier code style!`, and

```
Test Suites: 37 skipped, 370 passed, 370 of 407 total
Tests:       274 skipped, 4717 passed, 4991 total
```

`scripts/local-only/subscriptions-texts-look.mjs` (local stack, the list's answer made to fail in the
browser): the three Bulgarian texts are on the screen at 430 px and Retry asks again. Screens:
`AI-First-Development\epic-17\subscriptions-texts-screens\`.
