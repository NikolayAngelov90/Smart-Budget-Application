# Story 17-5: /budgets, Бюджети

Status: in progress

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, "/budgets";
section 5, budgets and achievements; the 17-5 row; section 7; D1, D2). Niki 2026-12-25: "START
17-5 (/budgets) NOW, then 17-6".

## Scope

- [ ] `/budgets`, a top-level page (H1 „Бюджети“), reached from the "Още" sheet and the sidebar
      (the home tile comes with 17-6). In order:
  1. the score (BudgetScoreRing with its breakdown), when gamification is on;
  2. every budget, most urgent first, each with its progress AND its editor (change, remove):
     BudgetHealthCard, moved, with the editor added on this page only;
  3. the comeback challenge, when one is active (its permanent home, spec section 4);
  4. the achievements list (D2), moved from Settings → Персонализация. The on/off switch stays
     in Settings.
- [ ] Primary action **„Задай бюджет“**: choose one of your expense categories that has no budget
      yet, and its monthly amount. `/budgets?set=<category id>` opens it on that category.
- [ ] D1: the category cards lose the editor. A budgeted card keeps one line, „240 € от 300 €“
      with its bar, as a link to /budgets; your own expense card without a budget gets a
      „Задай бюджет“ link to `/budgets?set=<id>`. (17-10 makes the cards compact; this story only
      moves the editor.)
- [ ] Links: the budgets card on the home page ("Управление на бюджети") opens /budgets; the
      achievement push opens /budgets (it opened Settings → Персонализация).
- [ ] The route-map contract: BudgetEditor and AchievementsSection on /budgets only;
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
