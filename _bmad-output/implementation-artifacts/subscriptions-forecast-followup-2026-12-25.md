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
