# Subscriptions follow-up: overdue kept ones, one rule for every total (2026-12-25)

Branch `fix/subscriptions-overdue`, from main at 2f9a848 (#203 merged). No migration.

## The request (Niki, 2026-12-25, answers to #203's questions)

- **Q1:** a kept subscription overdue by the unused rule keeps its status, leaves the totals and
  says so: EN "No charge since {date}" / BG „Няма плащане от {date}“. A new charge brings it back
  into the totals by itself.
- **Q2:** what-if includes kept subscriptions, except overdue ones. The three readers (monthly
  total, welcome back, what-if) use ONE shared rule, so they cannot drift apart again.
- **Q3:** drop the card heading, keep the subtitle.
- **Q4:** "All subscriptions removed" / „Всички абонаменти са премахнати“.
- **Q5:** Restore keeps returning 'active' (no change).
- **Q6:** the note becomes EN "Removed subscriptions aren't counted in your totals. The
  subscription itself isn't cancelled." / BG „Премахнатите абонаменти не се броят в сумите.
  Самият абонамент не се прекратява.“
- In the same PR: the nightly log reports what was really written.
- The older problems (#203's D1-D3) go on the board as one story after 17-6.

## Found on the way: #203 shipped a page that hides its own Restore

`InsightsSubPage` shows the topic's state message (`emptyText`) INSTEAD of the topic's component,
and the subscriptions topic set "No recurring payments found yet" whenever nothing was active or
kept. So on the live page:

- a person who removed every subscription saw only that sentence: no list, no "Removed (n)", no
  way to Restore (the component test of #203 rendered the list alone, and the topic-pages test
  stubs both halves, so neither could see it);
- a person whose only subscriptions were possibly unused saw no list at all (since 17-4).

Measured on main before the change (`before-b1-mobile-all-removed.png`, look script below):
`"bPageText": "… Анализи Абонаменти Още не са открити повтарящи се плащания …"`, `"bRemovedButton": []`.
Fixed here: the topic says "none found" only when nothing was ever found (nothing listed, nothing
removed, and the removed list was read); "all removed" is the tile's VALUE, so the page keeps the
list. Pinned by `src/app/insights/__tests__/subscriptions-page.test.tsx`, the real page with the
real topic and list.

## What was built

- **One rule**, `src/lib/subscriptions/counting.ts` (no server imports; the browser uses it):
  `isOverdue` (no charge for more than 1.5 × the nominal interval: the nightly unused rule, which
  now calls the same function), `countsInTotals` (active; or kept and not overdue: review T2),
  `leftTotalsAsOverdue` (the "No charge since" line), `COUNTABLE_STATUSES` (what readers fetch).
- **The three readers** use it: the Анализи tile (`monthlySubscriptions`, which is also the
  page's state), welcome-back (`reengagementService`), what-if (`/api/what-if`, now
  `.in('status', ['active','kept'])` then the rule; it used `.eq('status','active')`).
- **GUARD** in `counting.test.ts`: every non-test file that reads subscriptions (the table or the
  hook), except the ones about statuses (service, its routes, the list's screen, the types, the
  rule), must call `countsInTotals` and carry no status list of its own. It asserts it found
  exactly the three readers, so it cannot pass on an empty list.
- **The list:** the row of a kept one that is overdue says „Няма плащане от {date}“
  under its amount (the badge stays „Запазен“); the card heading is gone (focus after a Remove
  goes to the subtitle, the card's first line); the new note; "none detected yet" only when the
  removed list was read and is empty.
- **The hook** says whether the removed list was read (`removedKnown`).
- **The nightly log** (`/api/cron/subscription-detect`): `detectSubscriptions` returns
  `{ found, inserted, updated, failed }`; an update counts only when it matched a row
  (`.select('id')`); `failed` is a lookup or a write that returned an error (the merchant was
  skipped); the cron adds `unchanged` (found minus the rest: left as they were). `flagUnusedSubscriptions` counts only
  rows it really changed (it counted every attempt, and ignored errors). The log lines are now
  `User …: 5 found, 1 new, 2 updated, 1 unchanged, 1 failed` (written before the unused check,
  so it stands if that check fails) and `User …: 1 flagged unused`; the JSON keys
  `subscriptionsFound/Inserted/Updated/Unchanged/Failed/Flagged` replace `subscriptionsDetected` (read by
  nothing else: searched the repo, workflows and scripts).
- **Board:** story `17-11-subscriptions-table-integrity` (sprint-status, after 17-6 by Niki's
  order) with its three parts in deferred-work.md. Production measured first, read-only, counts
  only: 5 rows, 5 distinct pairs, 0 duplicates. Also corrected: 17-3 (#194) and 17-4 (#197) were
  still `backlog` in sprint-status although merged.

## Behaviour to know (corrected after the review)

- **Active ones count as before.** Niki's Q1/Q2 named kept ones, so only a kept one leaves the
  totals when overdue; an active one counts until the nightly check makes it 'unused' (the first
  version also dropped overdue active ones: review T2).
- **"Counts again by itself" needs detection to see the charges again:** three charges of one
  currency inside its six-month window. After a long gap, one new charge is not enough, and a
  kept one stays out of the totals for about two more months while it is being paid (T7, a
  question for Niki, with a proposal).
- **Charges are entered by hand.** "No charge since" means none was recorded. A person back
  after more than 45 days away has recorded none, so welcome-back (meant for them) counts fewer
  kept ones (T8, for Niki).
- **A subscription that moved to another currency** and is still paid can now leave the totals
  and say "No charge since" (17-11's currency part makes detection recognise it; until then this
  shows: T19).
- **Textless states:** the tile when only possibly unused or overdue ones are listed (no figure,
  no sentence); the card when nothing is listed and the removed list could not be read; the page
  when the list fails to load (blank; before, a false "none found"). Nothing false is shown; the
  texts are a question for Niki (T9).
- **Clock change:** `differenceInDays` counts local calendar days, as the nightly check always
  did; around the limit the browser and the server can disagree for a few hours. The tests that
  sit near a limit use one helper, `calendarDaysAgo` (`src/test-utils/calendarDays.ts`); the
  service's flag tests (10 and 60 days) and the look script (80 days) are far from any limit.

## Evidence

- Affected suites (10), unmutated: `Tests: 179 passed, 179 total` (control of the mutant run).
- Real database (local stack), `subscription-remove.rls.test.ts`: `Tests: 11 passed, 11 total`
  (two new steps: an overdue kept one keeps its status and is out of what-if and welcome-back;
  a new charge and a real detection run bring it back, still kept).
- Mutants, restored from copies (`$TEMP/mutmulti.py`), all red on the right tests:
  C1 overdue on the limit (3 red), C2 overdue still counted (7 red), W1 what-if active-only
  (3 red, incl. the guard), W2 what-if without the filter (guard + kept test), R1 welcome-back
  without the filter (guard + its test), R2 welcome-back with its own status list (guard),
  H1 the shipped page bug (4 red, incl. both page tests), H2 no "all removed" (1), H3 "none found"
  with the removed list unknown (1), D1 an unmatched update counted (1), D2b a failed insert
  counted as new (1; D2 as first written broke the if/else, the wrong red, re-run as D2b),
  F1 flagged counted without a write (1), L1 the old log word (1), I1 the line on an unused row
  (1), I2 no line (1), G1 empty text with the list unknown (1), G2 no focus target (1),
  K1 removed list always known (2). RLS mutant (what-if and welcome-back without the filter):
  `Tests: 1 failed, 10 passed, 11 total`, control `Tests: 11 passed, 11 total`.
- Screenshots, `epic-17/subscriptions-overdue-screens/` (`scripts/local-only/subscriptions-overdue-look.mjs`,
  local stack, Bulgarian, before = main at 2f9a848):
  - before: tile `"Абонаменти 3 активни · 57,98 €/месец"` (counts the gym kept one with no charge
    for 80 days), headings `["Абонаменти","Абонаменти"]`; all removed: page and tile
    `"Още не са открити повтарящи се плащания"`, no removed list;
  - after: tile `"Абонаменти 2 активни · 22,98 €/месец"`, headings `["Абонаменти"]`,
    `"Няма плащане от 6.10.2026 г."`; all removed: `"Премахнати (2)"`, the new note, tile
    `"Абонаменти Всички абонаменти са премахнати"`.

## Review triage (2026-12-25, four layers: blind hunter BH, edge case hunter EC, verification gap VG, acceptance auditor AA), written before any fix

| # | sev | source | finding | route / action |
|---|---|---|---|---|
| T1 | medium | BH+EC+AA | With `hasHistory` false (old transactions deleted after detection) the topic still says "none found yet", so the page replaces the list and its Restore; the list itself also returns null on `!hasHistory` even with rows. The same class as the bug this PR fixes. | **patch:** "none found" only when nothing is listed and nothing removed (and the removed list was read, or there is no history); the list renders whenever it has rows or removed ones. |
| T2 | high | BH+AA | Overdue **active** ones also leave all three totals and say "No charge since": Q1/Q2 approved that for **kept** ones only. The "at most a day" justification fails for a person the cron skips (`hasEnoughHistory` false) or a failed run. | **patch:** the overdue exclusion applies to kept ones only; an active one counts as before until the nightly check flags it. Niki's words name kept, so the fix is unambiguous. |
| T3 | medium | EC+AA | The cron adds a person's detection counts only after the unused check: if that check throws, rows detection really wrote are missing from the log. | **patch:** add detection's counts before the unused check runs. |
| T4 | medium | VG | The new counts depend on `.select('id')` on the update chains, but the chain mock answers the same with or without it: removing it would make "updated" and "flagged" always 0 in production with every test green. | **patch:** unit tests assert `select('id')` on each update chain; the RLS suite asserts `updated: 1` from a real run and a real flag of an overdue active row (returns 1). |
| T5 | low | VG | Where focus goes after Restore and Undo is not tested (only after Remove). | **patch:** assert it. |
| T6 | medium | BH+EC | The guard misses other forms of an own rule (`'dismissed'`/`'unused'` literals, `.neq('status'`, `status !==`), `.js/.mjs` files, and a reader that fetches `/api/subscriptions` itself. | **patch:** widen what counts as a reader and as an own rule. Known limit, written in the guard: a function handed rows already fetched is not seen (the auditor checked: none adds them up today). |
| T7 | medium | AA | "A new charge brings it back by itself" holds only once detection sees the pattern again: three charges of one currency in its six-month window. After a long gap one new charge is not enough, so a kept one can stay out of the totals for about two more months while being paid. The RLS step made the row overdue artificially (the old charges stayed in the window). | **decision needed (Niki):** proposal: for a KEPT row, any newer charge of the same merchant in its currency moves its last charge, without waiting for a pattern (the subscription is already known). Record and test wording corrected now. |
| T8 | medium | BH | Charges are entered by hand: a person back after more than 45 days away has recorded none, so their kept monthly ones read as overdue and welcome-back (meant for exactly them) counts fewer; "No charge since" says no charge where the app only knows none was recorded. | **decision needed (Niki):** his rule is applied as approved (one rule for all three); he is told the consequence. |
| T9 | low | BH+EC | States with no text: the tile when only possibly unused or overdue ones are listed; the card when nothing is listed and the removed list could not be read; the page when the list fails to load (blank; before this PR it said a false "none found"). | **decision needed (Niki):** texts. Nothing false is shown meanwhile. |
| T10 | low | BH+AA | "The tests step back calendar days" is true of `counting.test.ts` only; the 45-day limit case in `SubscriptionItem.test.tsx` depends on the date (across a clock change a `>=` mutant would survive). | **patch:** one calendar-day helper in those tests; record corrected. |
| T11 | low | BH | Mutant reds are summarised; the guard mutants' red lines are not pasted. | **patch (record):** pasted verbatim. |
| T12 | low | BH | "before 17-7" is credited to Niki (he said "after 17-6"); the entry sits after 17-10 in sprint-status. | **patch:** labelled as our reading; entry moved right after 17-6. |
| T13 | low | BH | The new deferred-work entries lack `source_spec:`/`status:` lines; "D1-D3" clashes with other labels. | **patch.** |
| T14 | low | BH | The look script's cleanup stops at the first failed delete and hides the original error. | **patch.** |
| T15 | low | BH | The look script switches people without clearing the browser's saved figures. | **patch:** clear storage between people. |
| T16 | low | BH | The log does not say how many were left as they were; the record says `failed` is failed writes, but it also counts failed lookups. | **patch:** "unchanged" in the log; record corrected. |
| T17 | low | BH | No item test for an overdue active row or a removed row. | **patch** (with T2: an overdue active row has no line). |
| T18 | low | AA | `after-b2-mobile-insights.png` stops above the subscriptions tile; the claim rests on the text capture only. | **patch:** the tile scrolled into view before the shot. |
| T19 | low | BH | The rule makes 17-11's currency problem visible now (a moved subscription still paid leaves the totals and says "No charge since"); only the board says so. | **patch (record + report).** |

**Dismissed (5):** the "unused import" `UNUSED_MULTIPLIER` (re-exported at the end of the service; lint `errors: 0`); focus on a paragraph without a ring (the same pattern #203's review accepted for the heading, the removal itself is announced by the toast); the list's own "none detected" branch is unreachable on this page (harmless, the page's text covers it); the RLS steps run in order (the suite is a deliberate sequence); no `npm run verify` tally yet (run before the push, below).

## Fixes after the review (all routes "patch" above)

- **T1** "none found" only when nothing is listed and nothing removed (and the removed list was
  read, or there is no history); the list renders whenever it has rows or removed ones. Tests: the
  real page with no history and a removed one; the topic with no history and rows.
- **T2** the overdue rule for kept ones only (`countsInTotals`: active, or kept and not overdue;
  `leftTotalsAsOverdue`: kept only). Tests: an overdue active one counts (rule, what-if) and has
  no line (item).
- **T3/T16** the cron counts and logs detection before the unused check, with `unchanged`; a test
  where the check throws after detection wrote.
- **T4** `select('id')` pinned on all three update chains (unit), and against the real database:
  a real run returns `updated: 1`, a real flag of an overdue active row returns 1.
- **T5** focus after Restore and after Undo asserted. The Undo assertion first could not fail
  (`fireEvent.click` does not move focus, so focus was still on the subtitle from the Remove):
  the test now focuses the button first, as a real click does; then mutant F2 went red on both.
- **T6** the guard reads `.js/.jsx/.mjs` too, counts a fetch of `/api/subscriptions` as reading,
  and any status literal, a status comparison, a literal `.in` list or `.neq/.not` on status as an
  own rule; its known limit is written in it.
- **T10** `calendarDaysAgo` in the tests near a limit; **T11** the guard mutants below verbatim;
  **T12/T13** 17-11 listed right after 17-6, "after 17-6" quoted, entries with `source_spec:` and
  `status:` (sprint-status validates: `"valid": true, "problems": []`); **T14/T15/T18** the look
  script deletes every person and keeps the original error, clears storage between people, and
  scrolls the tile into the shot (before and after re-taken: the same values as above).

### Evidence after the fixes

- Affected suites, unmutated: `Test Suites: 10 passed, 10 total` / `Tests:       183 passed, 183 total`.
- Real database: `Test Suites: 1 passed, 1 total` / `Tests:       12 passed, 12 total`.
- Mutants (restored from copies), each red on the tests named for it:
  C2 overdue kept counted `Tests:       6 failed, 177 passed, 183 total`; C3 overdue active
  dropped `2 failed`; I3 the line on an active one `2 failed`; H4 no history hides removed ones
  `2 failed`; G3 the list hidden with rows `1 failed` (the page test); L2 detection counted after
  the check `1 failed`; S1 kept update without `select('id')` `1 failed`; S2 flag without it
  `1 failed`; F2 no focus after Restore/Undo `Tests:       2 failed, 17 passed, 19 total` (after
  the T5 test fix); W1 `3 failed`; R1 `2 failed`; H1 the shipped page bug `5 failed`; K1 `2 failed`;
  I2 `1 failed`. Real database: C2 `Tests:       1 failed, 11 passed, 12 total` (the overdue-kept
  step), S1 `1 failed` (the new-charge step), S2 `1 failed` (the flag step).
- The guard's mutants, verbatim. Before the fixes (control `Tests:       179 passed, 179 total`):
  ```
  ### W1 what-if back to active only, own rule
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       3 failed, 176 passed, 179 total
  ### W2 what-if fetches kept but skips the overdue filter
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       2 failed, 177 passed, 179 total
  ### R1 welcome-back skips the overdue filter
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       2 failed, 177 passed, 179 total
  ### R2 welcome-back with its own status list
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       1 failed, 178 passed, 179 total
  ```
  After the fixes (control `Tests:       183 passed, 183 total`):
  ```
  ### GU1 welcome-back adds an own status rule (T6)
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       1 failed, 182 passed, 183 total
  ### GU2 a new reader fetches /api/subscriptions itself (T6)
       ● GUARD: every total uses the one rule › finds the three totals (so this guard cannot pass on an empty list)
       ● GUARD: every total uses the one rule › each one calls countsInTotals and has no status list of its own
       Tests:       2 failed, 181 passed, 183 total
  ```

### Also found on the way: a test that failed every night

`npm run verify` failed at 00:40 Sofia time (22:40 UTC) in a file this PR does not touch:
`Tests:       3 failed, 273 skipped, 4603 passed, 4879 total`, all three in
`src/lib/swr/__tests__/localStorageProvider.test.ts` ("dated cache keys are pruned"). The test
built "today" with `toISOString()` (UTC) while the provider uses the local date, so between local
midnight and UTC midnight it expected yesterday's key. CI runs in UTC and never saw it. Fixed: the
test uses `toLocalISODate`; it passes inside that window (`Tests:       10 passed, 10 total`) and
under `TZ=UTC` (`Tests:       10 passed, 10 total`).


### npm run verify (worktree, without the RLS credentials), before the push

```
files linted: 861   errors: 0   warnings: 0 (max 0)
All matched files use Prettier code style!
Test Suites: 37 skipped, 365 passed, 365 of 402 total
Tests:       273 skipped, 4606 passed, 4879 total
verify: OK for the CI test job ONLY - the RLS suite did NOT run (see the banner above)
```
The RLS suite of this change ran on the local stack: `Tests:       12 passed, 12 total` (above).
