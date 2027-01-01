# 17-7 The household hub and /household/spending

Status: draft PR (Niki reacts before the polish). From main (287f909). No migration.
Spec: spec-epic-17-one-topic-per-page.md section 3 "Домакинство", section 9 (texts); wireframes
`epic-17\wireframes\4-household-hub-mobile.png` and `-desktop.png`. Order: 17-7 before 17-11 (Niki,
2027-01-01; the board says so).

## What was built

- `/household` is a hub: a summary card (name, your role in a sentence, members, this month's
  shared total) and five HubRows. On a phone the summary is first and the rows have no description;
  on desktop (from 992 px) the rows are on the left with descriptions, the summary on the right.
- `/household/spending` holds CombinedSpendingCard and HouseholdInsightsCard, moved unchanged.
- HubRow got one option, `valuePosition="wrap"`: the value stands at the right when it fits next to
  the title, else on a line under it. At 360 px „Споделяне и прозрачност“ and „Съквартиранти“ do not
  fit on one line, and the existing row cut the title off.
- A figure that could not be read, or is not there, is left out, never 0. Amounts waiting for
  conversion are said under the total, as on the spending page.
- Found while building: when the household could not be read, the page offered a member to create a
  household. It now shows the existing text „Домакинството не можа да се зареди. Моля, опреснете.“

## Every function: old place, new place

| Function                                                                        | Before                                                      | Now                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| The household's name                                                            | /household                                                  | /household (summary)                                         |
| Your role                                                                       | /household: a badge; the text said "member" to an admin too | /household (summary): a sentence that says which             |
| Combined spending per shared category this month, "total only", waiting amounts | /household                                                  | /household/spending                                          |
| Household insights                                                              | /household                                                  | /household/spending                                          |
| Open the four pages                                                             | /household, rows                                            | /household, rows (now with a live value), plus the new fifth |
| The members and their roles                                                     | /household/members                                          | the same; the count also on /household                       |
| Invite by email, copy an invitation's link, revoke it (admin)                   | /household/members                                          | the same                                                     |
| Remove a member (admin)                                                         | /household/members                                          | the same                                                     |
| Your transparency preset, and the link to a single category's visibility        | /household/sharing                                          | the same; the preset's name also on /household               |
| Your private allowance: see, set, edit                                          | /household/money                                            | the same; its amount also on /household                      |
| The contribution split, and your percentage                                     | /household/money                                            | the same                                                     |
| Shared goals: see, create, contribute                                           | /household/goals                                            | the same; their number also on /household                    |
| Create a household; accept an invitation (in no household)                      | /household                                                  | the same                                                     |
| This month's shared total in one figure                                         | nowhere                                                     | /household (summary), new                                    |

(The inventory said "leave" under members; there is no such button, before or now.)

`routeMap.test.ts` holds this as a contract: each block on exactly one page, each page linked from
its hub.

## What one member sees of another's data

`household-hub-visibility.rls.test.ts` (new) reads everything the household pages read, through the
real routes and the real policies, as the owner, an ordinary member and a stranger, and compares
the member's answers in full. The owner's private category, transaction note, single amounts of a
totals-only category, allowance and preset are searched for and not found; a control shows that the
owner's own answers do contain them. **The same file passes on main's code (287f909):**

```
main:        Tests:       3 passed, 3 total
this branch: Tests:       3 passed, 3 total
```

No API route, service or policy changed in this story (`git diff --stat origin/main -- src/app/api
src/lib/services supabase` is empty). `household-look.mjs` also compares, in the browser, what each
of the three people was sent by both builds.

## Measured

`scripts/local-only/household-look.mjs`, production builds of both versions on the local stack, the
same three people. Height of the page's own content in px, main -> this branch:

| /household      | phone (430) | 360 px bg  | 360 px en  | desktop    | API calls |
| --------------- | ----------- | ---------- | ---------- | ---------- | --------- |
| owner           | 819 -> 586  | 923 -> 638 | 839 -> 595 | 813 -> 477 | 4 -> 6    |
| ordinary member | 799 -> 582  | 903 -> 598 | 839 -> 591 | 813 -> 477 | 4 -> 6    |
| no household    | 370 -> 370  | 411 -> 411 | 391 -> 391 | 316 -> 316 | 3 -> 3    |

`/household/spending` (new): 458, 546, 482 and 474 px, 4 API calls.

The two extra calls on /household are the price of live values: the members, the allowance and the
goals are now read there, the insights no longer are. What each person was sent is the same in both
builds (`sameAsBefore: true` for all three).

Screenshots: `epic-17\17-7-screens`, before and after, for the owner, the member and no household.
The first set showed „Споделяне и…“ cut off at 360 px (as on main); the title may now take two
lines, and every screenshot was taken again after that.

## Texts for Niki (not in the approved list, section 9)

- „Общи разходи този месец“ / "Shared spending this month"
- „Общите разходи по категории и анализите“ (the new row's description and the page's subtitle)
- „{n} член/члена“, „{n} цел/цели“, „Джобни: {amount}“ (row values)
- short preset names „Младоженци“, „Съквартиранти“, „Партньори“
- the wireframe's „Стандартно“ is not a preset that exists, so without a preset nothing is shown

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

For the board, once #212 (which adds to the same place on it) is merged: CombinedSpendingCard and HouseholdInsightsCard say "nothing yet" when their read FAILS
(older than this story, moved as is).

## Shared with the quieter-warnings PR (#212)

`messages/bg.json` and `messages/en.json`, in different sections. Not stacked; both orders merge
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
