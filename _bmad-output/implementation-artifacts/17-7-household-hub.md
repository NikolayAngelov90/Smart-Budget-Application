# 17-7 The household hub and /household/spending

Status: draft PR (Niki reacts before the polish). From main (287f909). No migration.
Spec: spec-epic-17-one-topic-per-page.md section 3 "Домакинство", section 9 (texts); wireframes
`epic-17\wireframes\4-household-hub-mobile.png` and `-desktop.png`. Order: 17-7 before 17-11 (Niki,
2027-01-01; the board says so).

## What was built

- `/household` is a hub: a summary card (name, your role in a sentence, members, this month's
  shared total) and five HubRows. On a phone the summary is first and the rows have no description.
  From 768 px the rows have descriptions; from 992 px they are on the left and the summary is on the
  right (between the two: one column, with descriptions).
- `/household/spending` holds CombinedSpendingCard and HouseholdInsightsCard, moved unchanged.
- HubRow got one option, `valuePosition="wrap"`: the value stands at the right; on a phone, when it
  does not fit next to the title, on a line under it (at 360 px most rows; at 430 px only „Споделяне
  и прозрачност“). A long title or description may take two lines. The existing row cut them off.
- A figure that could not be read, or is not there, is left out, never 0. Amounts waiting for
  conversion are said under the total, as on the spending page.
- Found while building: when the household could not be read, the page offered a member to create a
  household. It now shows the existing text „Домакинството не можа да се зареди. Моля, опреснете.“

## Every function: old place, new place

| Function                                                                        | Before                                                      | Now                                                                           |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| The household's name                                                            | /household                                                  | /household (summary)                                                          |
| Your role                                                                       | /household: a badge; the text said "member" to an admin too | /household (summary): a sentence that says which                              |
| Combined spending per shared category this month, "total only", waiting amounts | /household                                                  | /household/spending                                                           |
| Household insights                                                              | /household                                                  | /household/spending                                                           |
| Open the four pages                                                             | /household, rows                                            | /household, rows (now with a live value), plus the new fifth                  |
| The members and their roles                                                     | /household/members                                          | the same; the count also on /household                                        |
| Invite by email, copy an invitation's link, revoke it (admin)                   | /household/members                                          | the same                                                                      |
| Remove a member (admin)                                                         | /household/members                                          | the same                                                                      |
| Your transparency preset, and the link to a single category's visibility        | /household/sharing                                          | the same; the preset's name also on /household                                |
| Your private allowance: see, set, edit                                          | /household/money                                            | the same; its amount also on /household                                       |
| The contribution split, and your percentage                                     | /household/money                                            | the same                                                                      |
| Shared goals: see, create, contribute                                           | /household/goals                                            | the same; their number also on /household                                     |
| Create a household; accept an invitation (in no household)                      | /household                                                  | the same                                                                      |
| This month's shared total in one figure                                         | nowhere                                                     | /household (summary), new                                                     |
| The page's subtitle „Общи разходи, вноски и цели за вашето домакинство.“        | /household, always                                          | /household, for someone in no household (the wireframe has none for a member) |

(The inventory said "leave" under members; there is no such button, before or now.)

`routeMap.test.ts` holds this as a contract: each block on exactly one page, each page linked from
its hub.

## What one member sees of another's data

`household-hub-visibility.rls.test.ts` (new) makes the nine reads of the household pages through the
real routes and policies and compares each answer WHOLE (ids and times by name). Both directions: the
member against the owner's private things and the admin against the member's (a private category
inside the household, its spending, notes, allowance, preset, personal goal); then someone in no
household, someone invited, and the admin of another household. A control shows that each person
reads every one of their own secrets, by the same words. **The same file passes on the code from
before the story:**

```
before (wt-b, app code of 287f909): Tests:       7 passed, 7 total
this branch:                        Tests:       7 passed, 7 total
```

It can fail. Leaks made on purpose (the first three in the local database, restored after):

```
###CONTROL
     Tests:       7 passed, 7 total
###V household_category_totals: private categories counted (local database)
     × the admin of ANOTHER household: their own, and nothing when they ask for this one (487 ms)
     Tests:       1 failed, 6 passed, 7 total
###V household_category_period_totals: private categories counted (local database)
     × the member: these facts, whole, and no secret of the owner (766 ms)
     × the owner: these facts, whole, and no secret of the member (879 ms)
     × the admin of ANOTHER household: their own, and nothing when they ask for this one (802 ms)
     Tests:       3 failed, 4 passed, 7 total
###V household_contributions: private categories counted (local database)
     × the member: these facts, whole, and no secret of the owner (722 ms)
     × the owner: these facts, whole, and no secret of the member (848 ms)
     Tests:       2 failed, 5 passed, 7 total
###V any member may list the invitations
     × the member: these facts, whole, and no secret of the owner (766 ms)
     × someone in no household: empty answers, each a real one (not an error) (886 ms)
     × someone invited: the same, and the household by its name only (711 ms)
     Tests:       3 failed, 4 passed, 7 total
###V the members' answer gets a new field
     × the member: these facts, whole, and no secret of the owner (700 ms)
     × the owner: these facts, whole, and no secret of the member (669 ms)
     Tests:       2 failed, 5 passed, 7 total
###CONTROL after
     Tests:       7 passed, 7 total
```

No API route, service or policy changed in this story (`git diff --stat origin/main -- src/app/api
src/lib/services supabase` is empty), so the two runs above read the same server code; what the PAGES
ask for is compared in the browser: `household-look.mjs` keeps every answer of the household,
allowance and invitation routes for the three people, and both builds were sent the same.

## Measured

`scripts/local-only/household-look.mjs`, production builds of both versions on the local stack, the
same three people. Height of the page's own content in px, before -> now:

| /household                       | phone (430) | 360 px bg  | 360 px en  | desktop 1440 | desktop 1024 | API calls |
| -------------------------------- | ----------- | ---------- | ---------- | ------------ | ------------ | --------- |
| owner                            | 819 -> 586  | 923 -> 638 | 839 -> 595 | 813 -> 477   | 833 -> 517   | 4 -> 6    |
| ordinary member                  | 799 -> 582  | 903 -> 598 | 839 -> 591 | 813 -> 477   | 833 -> 497   | 4 -> 6    |
| no household, with an invitation | 501 -> 501  | 541 -> 541 | 521 -> 521 | 392 -> 392   | 412 -> 412   | 3 -> 3    |

`/household/spending` (new): 458, 546, 482, 474 and 474 px, 4 API calls.

The two extra calls on /household are the price of the live values: members, allowance and goals are
now read there, the insights no longer are. The goals' read makes one database call per shared goal.

The script fails on a cut-off text, a page wider than the screen, a value under its title on a
desktop, or a difference in what a person was sent; this run passed. Screenshots
(`epic-17\17-7-screens`): before and after, /household and /household/spending, for the owner, the
member and someone in no household, all taken after the last visible change. The other four pages were opened (what
they were sent is compared) but not photographed: nothing in them changed.

## Texts for Niki (not in the approved list, section 9)

Seen in the approved wireframes, but not in the list:

- „Общи разходи този месец“ / "Shared spending this month"
- „Общите разходи по категории и анализите“ / "Shared spending by category, and the insights" (the new
  row's description and the page's subtitle)
- „Джобни: {amount}“ / "Allowance: {amount}"; „{n} цел/цели“ / "{n} goal/goals"

New:

- the preset as a value: „Младоженци“, „Съквартиранти“, „Партньори“ / "Newlyweds", "Roommates", "Partners"
  (the first word of the existing names), and the existing „По избор“ / "Custom"

The wireframe and the app differ (the existing text was kept):

| Row                     | Wireframe                               | Now                                              |
| ----------------------- | --------------------------------------- | ------------------------------------------------ |
| Членове и покани        | „Кой е в домакинството и кой е поканен“ | „Кой е в това домакинство и кой е поканен“       |
| Споделяне и прозрачност | „Какво виждат другите членове“          | „Какво виждат другите членове от вашите разходи“ |
| Джобни и вноски         | „…как се разпределят вноските“          | „…как се разпределят разходите“                  |
| Общи цели               | „Цели, за които спестявате заедно“      | „Спестявайте заедно за нещо“                     |

And its „Стандартно“ is not a preset that exists: with no preset chosen the row shows no value.

## Evidence

Mutants (`mutmulti.py`, files restored from copies). Two batches; the control ran in the first, and again
after the two-line title:

```
### CONTROL
     Tests:       171 passed, 171 total
### H1 a failed read offers to create a household
     ● everyone else › could not be read: says so, and does not offer a member to create a household
     Tests:       1 failed, 170 passed, 171 total
### H2 the insights card lost from the spending page
     ● the spending and the insights, for an admin
     ● the spending and the insights, for an member
     ● each sub-route renders its own group › /household/spending — the combined spending and the insights (17-7)
     ● nothing lost: every block of the inventory, where it is shown › HouseholdInsightsCard is shown exactly where the contract says
     Tests:       4 failed, 167 passed, 171 total
### H3 the spending row gone
     ● every page can be reached from its hub or the navigation › /household/spending
     ● the hub for a member › five rows in the agreed order, each to its page
     ● the hub for a member › live values; none on the spending row (the summary has the total)
     Tests:       3 failed, 168 passed, 171 total
### H4 admin told they are a member
     ● the summary › the name, the role in a sentence, the members and the month’s shared total
     Tests:       1 failed, 170 passed, 171 total
### H5 unknown members shown as 0
     ● the summary › a figure that could not be read is left out, and the row still opens its page
     Tests:       1 failed, 170 passed, 171 total
```

```
### CONTROL
     Tests:       171 passed, 171 total
### H6 no shared category shown as 0
     ● the summary › a figure that could not be read is left out, and the row still opens its page
     ● the summary › no shared category: no total (there is nothing to add up), not 0
     Tests:       2 failed, 169 passed, 171 total
### H7 waiting amounts not said
     ● the summary › amounts waiting for conversion: said under the total (T10)
     Tests:       1 failed, 170 passed, 171 total
### H8 cents of an allowance dropped
     ● the hub for a member › an allowance with cents keeps them
     Tests:       1 failed, 170 passed, 171 total
### H9 descriptions on a phone
     ● the hub for a member › no description on a phone (Niki, 2026-12-23): jsdom shows the phone value
     Tests:       1 failed, 170 passed, 171 total
### H10 the value cannot wrap
     ● HubRow › valuePosition='wrap': beside the title, or under it when both do not fit (360 px, 17-7)
     Tests:       1 failed, 170 passed, 171 total
### H12 a long title cut to one line
     ● HubRow › valuePosition='wrap': beside the title, or under it when both do not fit (360 px, 17-7)
     Tests:       1 failed, 170 passed, 171 total
### H11 0 goals said
     ● the hub for a member › nothing to say, nothing said: no preset, no allowance, no goal
     Tests:       1 failed, 170 passed, 171 total
```

After the review (K1 to K14, with a control):

```
### CONTROL
     Tests:       64 passed, 64 total
### K1 a failed refresh takes the form away
     ● everyone else › known to be in no household, and a refresh fails: the form stays, with what was typed
     Tests:       1 failed, 63 passed, 64 total
### K2 the hook forgets what it knew
     ● in no household: known, and still known when a refresh fails
     Tests:       1 failed, 63 passed, 64 total
### K3 loading before the error
     ● everyone else › could not be read, and is being tried again: says so, and does not offer a member to create a household
     Tests:       1 failed, 63 passed, 64 total
### K4 a row blinks while retrying
     ● the summary › a failed read being retried: still left out, no blinking skeleton
     Tests:       1 failed, 63 passed, 64 total
### K5 the summary blinks while retrying
     ● the summary › a failed read being retried: still left out, no blinking skeleton
     Tests:       1 failed, 63 passed, 64 total
### K6 an empty list stays
     ● the summary › a figure that could not be read is left out, and the row still opens its page
     Tests:       1 failed, 63 passed, 64 total
### K7 a failed read says 0 members
     ● the summary › a figure that could not be read is left out, and the row still opens its page
     Tests:       1 failed, 63 passed, 64 total
### K8 the page without wrap
     ● the hub for a member › every row may take two lines on a phone, so nothing is cut off at 360 px
     Tests:       1 failed, 63 passed, 64 total
### K9 every row wraps
     ● HubRow › by default a row stays on one line: the title is clamped, the value does not wrap
     Tests:       1 failed, 63 passed, 64 total
### K10 presets swapped
     ● an ordinary member, and more than one
     ● the hub for a member › the sharing row says the preset you chose: newlyweds
     Tests:       2 failed, 62 passed, 64 total
### K11 Bulgarian roles swapped
     ● the admin, with one of each
     Tests:       1 failed, 63 passed, 64 total
### K12 the allowance always in euro
     ● the hub for a member › an allowance with cents keeps them, in its own currency
     Tests:       1 failed, 63 passed, 64 total
### K13 no skeleton in the allowance row
     ● the hub for a member › while the values load: a skeleton in their rows, and none where no read is made
     Tests:       1 failed, 63 passed, 64 total
### K14 the subtitle for everyone
     ● the hub for a member › the page title, then the summary, then the rows; no subtitle
     Tests:       1 failed, 63 passed, 64 total
```

On the board: CombinedSpendingCard and HouseholdInsightsCard say "nothing yet" when their read FAILS
(older than this story, moved as is).

## Shared with the quieter-warnings PR (#212)

`messages/bg.json`, `messages/en.json` and the board (`deferred-work.md`), in different sections. Not stacked; both orders merge
cleanly (checked with `git merge-tree`).

## Review (four layers) and triage, written before any fix

Blind Hunter (B), Edge Case Hunter (E), Acceptance Auditor (A), Verification Gap (V).

Patch:

- **T1 (V1-V5, V11, A1, B3)** the visibility test proved less than this record said: two reads missing
  (the invitations, which only application code protects), five answers not compared in full, the
  "private" category was outside the household, 6 of 8 secrets never shown to be findable, only one
  direction (owner to member), and the stranger's test passed on a 500. Rewrite: whole answers,
  both directions, invitations, an admin of ANOTHER household, controls for every secret.
- **T2 (E1)** a known "in no household" plus a failed refresh replaced the create form (and what was typed
  in it) with the error. Error only when nothing was ever read. New fault of this story.
- **T3 (E2, B4)** SWR says "loading" again on each retry: the error, and each figure and row value, blink
  between skeleton and nothing. Error wins over loading.
- **T4 (B1, A3, E5)** on a small desktop a row's description pushes the value onto a line under it. Wrap on
  a phone only; look at 1024 px as well.
- **T5 (B2, B6, V7-V10)** page tests that cannot fail or miss a case: "never 0" per row; all descriptions;
  the page passes `wrap` and the default rows do not; the summary first; row skeletons; every preset;
  the Bulgarian texts through the real library; the allowance's own currency.
- **T6 (B8)** an empty `dl` with its margin when neither figure is known.
- **T7 (A2, A4, V6)** the browser comparison leaves out the invitations, opens nobody's invitation and only
  reports. Compare them, give NOBODY an invitation, fail on a difference, a cut text or a wide page.
- **T8 (A5, A6, A9-A12, B7, V12)** this record, the inventory and the board: „{n} член/члена“ is approved;
  „По избор“ as a row value and the four descriptions that differ from the wireframe were not
  listed; "leave", "decline" and "(admin)" in the inventory describe nothing that exists; the data of
  the summary and the rows; the subtitle's row in the function table; 768 to 991 px described.

To the board (older than this story, or its own decision):

- **E3** a former household's allowance is shown as the current one, and after setting one in the new
  household the read fails for good (`getAllowance` filters by person only). The hub is a new place for it.
- **E4** "this month" is the server's month and the saved answer carries no date: last month's total can
  stand there for a moment on the 1st. Was so on the combined spending card.
- **E6** after joining another household, the former one's figures show until each read returns.
- **E7** the sub-pages send a member away when the first household read fails.
- **E8** a failed membership lookup is answered as an empty 200 (category totals, members).
- **A8** the goals' count comes from a read that makes one call per goal.
- the two moved cards say "nothing yet" when their read fails.

For Niki: **A6** the wording of four descriptions, **A7** whether the sharing row should say something when
no preset is chosen.

Rejected:

- **B5** the preset on the hub after a change: the preset card refreshes the household after saving.
- **V6, first half** "passes on main too proves nothing": true that the routes are the same files; it is kept
  as the record of what the answers were before, and the browser comparison covers the pages.
