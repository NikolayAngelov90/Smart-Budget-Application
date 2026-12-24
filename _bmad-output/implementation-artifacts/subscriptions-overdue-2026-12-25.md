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
  now calls the same function), `countsInTotals` (active or kept, and not overdue),
  `leftTotalsAsOverdue` (the "No charge since" line), `COUNTABLE_STATUSES` (what readers fetch).
- **The three readers** use it: the Анализи tile (`monthlySubscriptions`, which is also the
  page's state), welcome-back (`reengagementService`), what-if (`/api/what-if`, now
  `.in('status', ['active','kept'])` then the rule; it used `.eq('status','active')`).
- **GUARD** in `counting.test.ts`: every non-test file that reads subscriptions (the table or the
  hook), except the ones about statuses (service, its routes, the list's screen, the types, the
  rule), must call `countsInTotals` and carry no status list of its own. It asserts it found
  exactly the three readers, so it cannot pass on an empty list.
- **The list:** the row of an active or kept one that is overdue says „Няма плащане от {date}“
  under its amount (the badge stays „Запазен“); the card heading is gone (focus after a Remove
  goes to the subtitle, the card's first line); the new note; "none detected yet" only when the
  removed list was read and is empty.
- **The hook** says whether the removed list was read (`removedKnown`).
- **The nightly log** (`/api/cron/subscription-detect`): `detectSubscriptions` returns
  `{ found, inserted, updated, failed }`; an update counts only when it matched a row
  (`.select('id')`), a failed insert or update is `failed`. `flagUnusedSubscriptions` counts only
  rows it really changed (it counted every attempt, and ignored errors). The log line is now
  `User …: 5 found, 1 new, 2 updated, 1 failed, 1 flagged unused`; the JSON keys
  `subscriptionsFound/Inserted/Updated/Failed/Flagged` replace `subscriptionsDetected` (read by
  nothing else: searched the repo, workflows and scripts).
- **Board:** story `17-11-subscriptions-table-integrity` (sprint-status, after 17-6 by Niki's
  order) with its three parts in deferred-work.md. Production measured first, read-only, counts
  only: 5 rows, 5 distinct pairs, 0 duplicates. Also corrected: 17-3 (#194) and 17-4 (#197) were
  still `backlog` in sprint-status although merged.

## Behaviour to know

- **An active one that is overdue** is also out of the totals, until the nightly check flags it
  unused (at most a day). The same rule for both, so a total never counts a subscription the
  next night's run will call possibly unused. Its row also says "No charge since".
- **The tile with only possibly unused or overdue ones listed** shows no figure and no sentence:
  "none found" would be false, and no text for "listed, nothing counted" is approved.
- **Clock change:** `differenceInDays` counts local calendar days, as the nightly check always
  did; around the limit, the browser and the server can disagree for a few hours. The tests step
  back calendar days so they do not depend on it.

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

## Review triage

(written before any fix; see below)
