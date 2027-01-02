# 17-10 Categories

Niki, 2027-01-02. Branch `feat/categories-compact`, a draft until Niki has seen the pictures. No migration, no API change.

## What changed

Compact cards, everything one can do with a category in one menu („⋮“), the title on one line and the add button beside it. Nothing is wider than the screen. The page title, the two back links and their texts are as #216 left them.

## Every function, old place and new place

| Function                                                                         | Before                                     | Now                                                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
| Add a category; `/categories?new=1` opens it                                     | a button under the title on a narrow phone | beside the title: „+“ on a phone, „Добави категория“ from 480 px up |
| Filter: all, expenses, income                                                    | tabs                                       | the same tabs                                                       |
| Name, colour                                                                     | a coloured badge in capitals               | a coloured dot and the name as it is written                        |
| Type, „Обща“                                                                     | two badges                                 | one line under the name                                             |
| Spent this month                                                                 | its own line                               | on one line with „Задай бюджет“                                     |
| Set a budget                                                                     | a link to /budgets                         | the same link                                                       |
| Budget: spent of the limit, over by, bar                                         | up to three lines and a bar, a link        | one line and a thin bar, the same link to /budgets                  |
| Edit, delete (with moving the transactions)                                      | icons on the card                          | the card's menu: „Редактирай“, „Изтрий“                             |
| Share, stop sharing (your own, the ready ones too, in a household)               | a button on the card, cut off on a phone   | the card's menu: „Сподели“, „Спри споделяне“                        |
| Amounts not converted yet; loading, error and empty states; back links by origin | on the page                                | the same places                                                     |

## Measured

On the local app and database: one person in a household with 12 categories, two of them with budgets, and one with nothing. Height of the whole page in px; the screen itself is 932, 780 and 900 high.

| Screen       | Height before | Now  | Wider than the screen before | Now |
| ------------ | ------------- | ---- | ---------------------------- | --- |
| 430 bg       | 2443          | 1665 | 113 px                       | 0   |
| 360 bg       | 2493          | 1681 | 183 px                       | 0   |
| 360 en       | 2461          | 1681 | 166 px                       | 0   |
| 1440 bg      | 903           | 900  | 0                            | 0   |
| 430, nothing | 932           | 932  | 0                            | 0   |
| 360, nothing | 780           | 780  | 0                            | 0   |

API calls on opening: 5 before and 5 now, the same ones (categories, budgets, the spending, the household, the profile with the currency). None is for something the page does not show.

## Proof

- `scripts/local-only/categories-look.mjs`, also in the accessibility workflow: text at 100 to 200 % (320, 360, 430, 768 and 1440 px; 320 and 360 in both languages), with the menu open each time. Nothing broken, cut off or past the screen, but for the one known limit below. The menu's edit, share, stop sharing and delete done with the keyboard alone; the old link and the back button.
- Unit tests of the menu: who may do what. Mutants: 7 of 7 red. Control: `141 passed, 141 total`.
- `/categories?new=1` had the fault found in 17-8 (after a full load, „back“ changed the address but not the page). Fixed the same way.

## Known limit

At 320 px and 200 % text a single word of 13 letters or more („Образователни“) is wider than the card and breaks. At 360 px, the width Niki asked for, it fits.

## Not proven

Only Chromium was tried, and the text size was set on the page, not with a phone's own setting. No screen reader was run; the roles and names it reads are checked. A browser without container queries (iOS before 16) keeps the ordinary arrangement at large text.

## Texts

„Сподели“ is the spec's. **New, read only by a screen reader: „Действия за категорията“**, approved in the spec, followed by the name in „…“. Removed, unused now: „Редактирай категория“, „Изтрий категория“ on the icons.
