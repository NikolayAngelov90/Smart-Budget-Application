# Story 17-5: /budgets, Бюджети

Status: review (PR open; texts in B-T1..B-T3 wait for Niki)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, "/budgets";
section 5, budgets and achievements; the 17-5 row; section 7; D1, D2). Niki 2026-12-25: "START
17-5 (/budgets) NOW, then 17-6".

## Scope

- [x] `/budgets`, a top-level page (H1 „Бюджети“), reached from the "Още" sheet and the sidebar
      (the home tile comes with 17-6). In order:
  1. the score (BudgetScoreRing with its breakdown), when gamification is on;
  2. every budget, most urgent first, each with its progress AND its editor (change, remove):
     BudgetHealthCard, moved, with the editor added on this page only;
  3. the comeback challenge, when one is active (its permanent home, spec section 4);
  4. the achievements list (D2), moved from Settings → Персонализация. The on/off switch stays
     in Settings.
- [x] Primary action **„Задай бюджет“**: choose one of your expense categories that has no budget
      yet, and its monthly amount. `/budgets?set=<category id>` opens it on that category.
- [x] D1: the category cards lose the editor. A budgeted card keeps one line, „240 € от 300 €“
      with its bar, as a link to /budgets; your own expense card without a budget gets a
      „Задай бюджет“ link to `/budgets?set=<id>`. (17-10 makes the cards compact; this story only
      moves the editor.)
- [x] Links: the budgets card on the home page ("Управление на бюджети") opens /budgets; the
      achievement push opens /budgets (it opened Settings → Персонализация).
- [x] The route-map contract: BudgetEditor and AchievementsSection on /budgets only;
      BudgetScoreRing, BudgetHealthCard and ComebackChallengeCard on /budgets AND the home page until
      17-6 (D3: 17-6 is the first story that changes what the home page loads, the same rule 17-4
      followed). /budgets reachable from the navigation.

## Decisions taken in the build (for Niki to see)

- **The editor moves in this story, not in 17-10.** D1 says the editor moves and each card keeps a
  one-line progress that links here. Leaving the editor on both pages would break the route-map
  rule (each block on exactly one route) with no reason like D3's.
- **Only budgets that exist are listed.** Eleven default categories each with an empty "set" row
  would make the page long again; setting a new one is the primary action, with a category list.
- **A budget change refreshes the score too** (it counts budget adherence). The category page
  refreshed the budgets and the forecast only, so the score could lag until the next focus.

## Texts

Approved (spec section 9): `budgets.title` „Бюджети“, `budgets.setBudget` "Set a budget" /
„Задай бюджет“ (the English was "Set budget"), `navigation.budgets` „Бюджети“. Reused as they are:
„Категория“, „Изберете категория“, „Месечен бюджет за „{name}““, „Опитай отново“.

Not approved yet (until then the page shows no sentence there):

| Where                                                                | Draft English                                                                    | Draft Bulgarian                                                                           |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| /budgets, no budgets yet                                             | "No budgets yet. Set a monthly amount for a category to see what is left of it." | „Още няма бюджети. Задайте месечна сума за категория, за да виждате колко остава от нея.“ |
| /budgets, the budgets could not be loaded (with Retry)               | "Couldn't load your budgets. Try again."                                         | „Бюджетите не можаха да се заредят. Опитайте отново.“                                     |
| Settings → Персонализация, its summary (the achievements left it)    | "Gamification and features"                                                      | „Геймификация и функции“                                                                  |
| the „Задай бюджет“ list, every expense category already has a budget | "Every expense category has a budget."                                           | „Всяка категория за разходи има бюджет.“                                                  |

## Review Findings (2026-12-25; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code at each site.

### Decision needed (Niki): texts

- **B-T1 (medium) The achievement push and the batch toast still send people to Settings.**
  `push.achievementsBody` "…see it in Settings" / „…Вижте я в настройките.“ and
  `achievements.toastBatch` "…See them all in Settings." / „…Вижте ги всички в Настройки.“ are
  false once the list is on /budgets (the push now opens /budgets). Drafts: push "You earned a new
  badge — see it in Budgets." / „Спечелихте нова значка. Вижте я в „Бюджети“.“ (plural the same
  way); toast "{count} achievements unlocked! See them all in Budgets." / „{count} отключени
  постижения! Вижте ги всички в „Бюджети“.“ **Until approved:** the first sentence alone, which is
  the approved text with the false clause cut („Спечелихте нова значка.“, „{count} отключени
  постижения!“), so no screen claims something the code does not do.
- **B-T2 (medium) The Settings row for Personalization still says „Функции и постижения“.** Draft in
  the texts table („Геймификация и функции“). **Until approved:** the row shows its title alone.
- **B-T3 (medium) Empty /budgets, the error box and a disabled „Задай бюджет“ say nothing.** The
  four drafts are already in the texts table; one more for a failed category list is the same as
  the budgets one with „категориите“. Until approved, no sentence (spec section 7: new texts only
  after approval).

### Patch

- **B-P1 (high) A failed category list leaves „Задай бюджет“ dead with no Retry** (all four layers).
  The page never reads the categories error. Fix: the Retry box covers either failure and retries
  both; `?set=` waits for the list.
- **B-P2 (high) Stale cached budgets can offer a category that already has a budget**, and the PUT
  is an upsert, so saving overwrites it: the exact case the guard exists for. Fix: no list while
  either request is still revalidating (the first answer of this visit must be in).
- **B-P3 (medium) On a phone the "Още" tab is not lit on /budgets.** `BottomNav` `MORE_PATHS` lacks
  it. Fix, and test the sheet's Бюджети link and the lit tab (no test rendered either).
- **B-P4 (medium) The achievements on the same page stay stale after a first budget unlocks
  „Бюджетьор“.** Fix: after the score's refetch (where the unlock happens), refetch the
  achievements.
- **B-P5 (medium) The inventory, the route-map test's contract, was not updated** (BudgetHealthCard's
  link, BudgetEditor's place, AchievementsSection's route, the achievement push, no /budgets entry).
- **B-P6 (medium) The category-name guard now exempts all of /categories** (per-file allowlist).
  Fix: the budget line takes the category and works out the shown name itself; the exemption goes.
- **B-P7 (medium) Two tests cannot fail:** "nothing until both lists are known" passes with the
  categories half of the guard removed (an empty list also disables the button), and "`?set=`
  once" never re-renders. Fix both, with mutants.
- **B-P8 (low) One budget, two colours:** clay on /categories, red on /budgets and home. One map
  (Quiet Ledger: evergreen, amber, clay).
- **B-P9 (low) Every card's „Задай бюджет“ link has the same name** (WCAG 2.4.4: a card is not a
  context a screen reader gives). Fix: the category's name in „…“, hidden, after the visible text.
- **B-P10 (low) A failed removal hides the server's reason**, unlike a failed save. Moved code, cheap
  to align: `apiErrorFrom` + the error text.
- **B-P11 (low) `parseBudgetAmount` has no unit test of its limits.** Add them.
- **B-P12 (low) `?set=` handling drops every other parameter and the hash.** Delete `set` only.
- **B-P13 (low) Comments in moved components describe their old place** (AchievementsSection "in
  Settings", BudgetScoreRing "single mount point").

### Defer

- none.

### Dismissed (with the reason)

- Removal is one tap with no Undo: unchanged behaviour, moved from the category cards as it was.
- Achievements visible with gamification off: `AchievementsSection` returns null when it is off
  (its own gate, tested in its suite).
- `/budgets` protected without a middleware change: every page is protected by default since #202
  (middleware.ts header); the push URL lands on a page (deepLinks test).
- The editor reuses `transactions.category`/`selectCategory`: approved texts with the same meaning,
  reused on purpose rather than duplicated.
- Two fetchers for `/api/categories`: same key, both throw on errors and read both cached shapes.
- Fetching all categories on each visit: a shared, cached key.
- The Budgets row in "Още" has no "+": there is no add flow to link to besides the page itself.
- Heading levels: the moved blocks are H2s under the page's H1; the score ring has no heading.
- The budgeted line's link name does not say it opens Бюджети: it is a progress line whose name
  is the usage sentence; low, and the destination is the page named in the navigation.
- The record lacked evidence: it is filled in after the fixes, below.

## The fixes (after the triage above)

- B-P1: the category list's error is read; a Retry box covers either failure (budgets stay shown
  when only the categories failed); a `?set=` link waits for the list.
- B-P2: no „Задай бюджет“ list until THIS visit's answers for both lists are in; a later refetch
  does not take the list away from an open form.
- B-P3: `/budgets` in `MORE_PATHS`; the More tab carries `data-active`; a test checks that every
  page the sheet opens keeps the tab lit, and that the sheet links to /budgets.
- B-P4: the achievements are refetched after the score's refetch.
- B-P5: the inventory: a /budgets section, the moved blocks marked, the push's new address.
- B-P6: `CategoryBudgetLine` takes the category and works the shown name out itself; the guard's
  per-file exemption for /categories is gone.
- B-P7: both tests now fail on their mutants (below).
- B-P8: one colour map, `src/lib/budgets/statusColor.ts` (evergreen, amber, clay), on every page.
- B-P9: each „Задай бюджет“ link is named with its category in „…“ (hidden).
- B-P10: a failed removal shows the server's reason, as a failed save does.
- B-P11: `parseBudgetAmount` unit tests (16 cases).
- B-P12: `?set=` is removed alone; other parameters and the hash stay.
- B-P13: the comments say where the components now live.
- B-T1/B-T2 interim: the push and the batch toast say the first sentence alone; the Personalization
  row shows its title alone (its old summary key removed).

## Evidence

- Mutants after the fixes (`mutmulti.py`, copies restored; suites: budgets page, BottomNav,
  categories page, parseBudgetAmount):

```
### CONTROL (no change)
     Test Suites: 4 passed, 4 total
     Tests:       49 passed, 49 total
### M1 categories half of the both-lists guard removed
     ● /budgets › `?set=<id>` opens „Задай бюджет“ on that category, once, and drops the parameter
     ● /budgets › a link that arrives before the categories opens once they are here (unknown is not empty)
     ● /budgets › `?set=` opens once: a later change of the list does not open it again
     Tests:       3 failed, 46 passed, 49 total
### M2 stale-copy guard removed (budgetsFresh)
     ● /budgets › offers nothing while the budgets shown are a saved copy still being checked
     Tests:       1 failed, 48 passed, 49 total
### M3 ?set= once-only guard removed
     ● /budgets › `?set=` opens once: a later change of the list does not open it again
     Tests:       1 failed, 48 passed, 49 total
### M4 achievements refetched alongside the score, not after it
     ● /budgets › a first budget refetches the achievements after the score (where „Бюджетьор“ unlocks)
     Tests:       1 failed, 48 passed, 49 total
### M5 /budgets missing from MORE_PATHS
     ● BottomNav › every page the More sheet opens keeps the More tab lit (the list and the sheet agree)
     Tests:       1 failed, 48 passed, 49 total
### M6 categories failure ignored
     ● /budgets › a failed category list keeps the budgets shown and offers Retry for it
     Tests:       1 failed, 48 passed, 49 total
### M7 budget line shown before budgets are known
     ● Categories page — Story 16-3 spend caption › shows no budget line until the budgets are known (no "set" over an unseen budget)
     Tests:       1 failed, 48 passed, 49 total
### M8 set link without the category name
     ● Categories page — Story 16-3 spend caption › D1: your own expense card without a budget links to setting one on /budgets
     Tests:       1 failed, 48 passed, 49 total
```

- The local look (`scripts/local-only/budgets-look.mjs`, local stack, a seeded person deleted
  after): screenshots in `AI-First-Development\epic-17\17-5-screens\` (before: /categories,
  Personalization, the "Още" sheet; after: /budgets, „Задай бюджет“ open, /categories,
  Personalization, the "Още" sheet; phone and desktop). Checks, before → after: budget editors on
  /categories 3 → 0; achievements in Personalization 1 → 0; the home card's link `/categories` →
  `/budgets`; Бюджети in the "Още" sheet 0 → 1; on /budgets three budgets each with „Редактирай“
  and the achievements.

- `npm run verify` (worktree, at 2a5ef3b): lint `files linted: 868   errors: 0   warnings: 0 (max 0)`,
  `All matched files use Prettier code style!`, and

```
Test Suites: 1 failed, 37 skipped, 367 passed, 368 of 405 total
Tests:       2 failed, 273 skipped, 4675 passed, 4950 total
```

The one failing suite was `pushText.icu.test.ts`: its inline snapshot still held the push's
"…see it in Settings" clause that B-T1's interim cuts. Snapshot updated (the diff is exactly that
clause, EN and BG, one and two badges); the suite then: `Tests:       4 passed, 4 total`.
