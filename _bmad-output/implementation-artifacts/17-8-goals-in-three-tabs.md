# 17-8 Goals in three tabs

Niki, 2027-01-02. Branch `feat/goals-three-tabs`, a draft until Niki has seen the pictures. No migration, no API change.

## What changed

`/goals`, `/goals/wishlist` and `/goals/what-if` share one frame (`GoalsFrame`): the title „Цели“ and three tabs, which are links. So each has its address, the back button and a saved link work, the keyboard is Tab and Enter, and a screen reader says "current page". „Цели“ is lit in the bar and the sidebar on all three.

## Every function, old place and new place

| Function                                                               | Before (/goals)                         | Now                                                                       |
| ---------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------- |
| Create a goal; `/goals?new=1` opens it                                 | button under the title                  | /goals, button under the tabs; the old link works                         |
| The same when there are no goals                                       | the empty state                         | the same place                                                            |
| Progress, amounts, percent, deadline, milestone                        | the card                                | the card: amounts left, percent right; deadline and milestone on one line |
| Add a contribution                                                     | the card, last row                      | the card, last row                                                        |
| Edit, delete a goal                                                    | the card, beside the name               | the card, last row, right                                                 |
| Add a wish: item, price, category                                      | a form, always open, under the goals    | /goals/wishlist, „Добави желание“ opens it                                |
| The wishes: price, category, value, effect on budget, balance and goal | under the form                          | /goals/wishlist                                                           |
| Bought, remove, bring back                                             | beside the text, which wrapped          | under the text                                                            |
| History of bought and removed                                          | a link over the list, when there is one | beside „Добави желание“, when there is one                                |
| The simulator: sliders, cancel a subscription, result, reset           | last on the page                        | /goals/what-if                                                            |
| The simulator ↔ Абонаменти (spec section 5)                           | not linked                              | a link under the subscriptions, and back from /insights/subscriptions     |

Two things are new beside the move: a failed read of the goals says so (it showed „Задайте първата си цел“), and the add-a-wish form closes after saving.

## Measured

On the local app and database, one person with three goals, two wishes and a year of history, and one with nothing. Height of the whole page in px; the screen itself is 932, 780 and 900 high.

| Screen       | Before, all on one page | Цели | Желания | Симулатор |
| ------------ | ----------------------- | ---- | ------- | --------- |
| 430 bg       | 3216                    | 932  | 932     | 1432      |
| 360 bg       | 3513                    | 904  | 816     | 1470      |
| 360 en       | 3476                    | 904  | 796     | 1450      |
| 1440 bg      | 1789                    | 900  | 900     | 1110      |
| 430, nothing | 1360                    | 932  | 932     | 932       |
| 360, nothing | 1507                    | 780  | 780     | 780       |

A goal card at 430 px: 231 px before (257 with a deadline and a milestone), now 171.

API calls on opening: 5 before (goals, wishlist, what-if, categories and one of the shell). Now 2 on each tab: its own and the one of the shell. The categories are read when the add-a-wish form opens.

## Proof

- `scripts/local-only/goals-look.mjs`, also in the accessibility workflow: 24 screens at normal text and 42 with text at 100 to 200 % (320, 360, 430, 768 and 1440 px; 360 in both languages; the add-a-wish form with them). Nothing broken, cut off or past the screen; each tab asks only for its own data; „Цели“ lit; one current tab; the form closed on arrival; the old link, the keyboard, the back button and a new wish saved with Enter.
- It found a real fault while it was written: after a full page load of `/goals?new=1`, „back“ to that entry changed the address but not the page. Fixed here; two other pages have the same call (`deferred-work.md`, "Found in 17-8").
- `routeMap.test.ts`: every block of the old page is on exactly the tab it should be; each tab can be reached.
- Mutants on the unit tests: 7 of 7 red, each on the test meant for it; the control green. Two of them first ran beside a red control (the contract did not name `GoalsFrame`); after the fix the control is `149 passed, 149 total` and the simulator put back on /goals is `1 failed, 148 passed, 149 total`.

## Not proven

Only Chromium was tried, and the text size was set on the page, not with a phone's own setting. No screen reader was run; the roles and names it reads are checked. A browser without container queries (iOS before 16) keeps the ordinary arrangement at large text.

## Left as it is, to decide

- The deadline is shown as it is stored („Краен срок: 2027-07-01“), before and after.

## Texts

Approved in the spec: „Цели“, „Желания“, „Симулатор“, „Добави желание“. **No other new Bulgarian text.** Removed: „Цели за спестявания“, „Списък с желания“.
