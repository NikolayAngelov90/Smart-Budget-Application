# 17-12 The phone bottom bar

Niki, 2027-01-01; accepted 2027-01-02, with the six changes below. No migration, no API change.

**Why.** Since 17-6 the home page shows Анализи, Бюджети, Категории and Прогноза itself, so the bar and the „Още“ sheet repeated it, while Цели and Домакинство were hidden in the sheet.

**Now:** Табло, Транзакции, + Добави, Цели, Домакинство. The sheet (`MoreSheet`) is removed.

## Every place the sheet led to

Taps from the home page, walked on a phone screen by `bottom-bar-look.mjs`.

| Place                | Before                                  | Taps | Now                                                                   | Taps |
| -------------------- | --------------------------------------- | ---- | --------------------------------------------------------------------- | ---- |
| Цели                 | Още → Цели                              | 2    | Цели in the bar                                                       | 1    |
| Домакинство          | Още → Домакинство                       | 2    | Домакинство in the bar                                                | 1    |
| Бюджети              | Още → Бюджети                           | 2    | the tile „Бюджети“                                                    | 1    |
| Анализи              | Анализи in the bar                      | 1    | the tile „Анализи“                                                    | 1    |
| Категории            | Още → Категории                         | 2    | the tile „Категории“ → „Управление на категории“                      | 2    |
| Категории, other way |                                         |      | the profile picture → Настройки → „Категории“                         | 3    |
| Настройки            | Още → Настройки, or the profile picture | 2    | the profile picture → Настройки                                       | 2    |
| New category         | Още → +                                 | 2    | the tile „Категории“ → „Управление на категории“ → „Добави категория“ | 3    |
| New goal             | Още → +                                 | 2    | Цели → „Създай цел“                                                   | 2    |

Nothing takes more than 3 taps from home. From another page a place behind a tile takes one more (first Табло), where the sheet was on every page: Бюджети, Анализи and Категории from Транзакции are now 2, 2 and 3, and a new category 4.

## Lit, and where you are

| Page                                          | Lit         | `aria-current` |
| --------------------------------------------- | ----------- | -------------- |
| /dashboard, /transactions, /goals, /household | its own tab | its own tab    |
| a page under /household                       | Домакинство | none           |
| /insights and its pages, /budgets             | Табло       | none           |
| /categories, /settings and its pages          | none        | none           |

## The way back on a phone

/insights and /budgets → Табло. /categories → Настройки when it was opened from there (its row links to `/categories?from=settings`), else Категории (/insights/categories). Not shown from the desktop width up, where the sidebar is.

## Texts

All given by Niki: „Категории“ with „Добавяне и редактиране“ (the row in Настройки), „Управление на категории“ (the link and the page's title), „~{amount} разходи за целия месец“ (the row Прогноза on /insights). The back links use the page names the app has. **No other new Bulgarian text.** English to match: "Add and edit", "Manage categories" (the title had a capital C), "~{amount} in expenses for the whole month".

## The six changes, 2027-01-02

1. The second „Домакинство“ heading is gone from the card of someone with no household; „Категории“ in Настройки has its line.
2. The link and the page's title say the same.
3. The back link on /categories says where the page was opened from.
4. Five places of equal width. At 360 px each is 70 px and „Домакинство“ is 69 (70 when lit): it fits, with no room to spare. The star had no margin in its box as the other icons do; it now has the same one (also in the desktop sidebar, which shows the same icons).
5. The row Прогноза: expenses for the whole month. The old text is gone from both languages.
6. Настройки: titles and descriptions take two lines; nothing is cut off at 360 px in either language.

**With enlarged text** the labels grow from 11 to 12 px and stop (on main they had no limit). A label that needs more than its place widens it, so the + is then a few px off the middle.

## Proof

`scripts/local-only/bottom-bar-look.mjs` on the local app and database, main against this branch:

- No fault in the bar on 21 screens at normal text, 430, 360 and 320 px: five places of equal width, labels on one line, apart and inside their place, each target at least 48 px. At 360 px a place is 70 px and „Домакинство“ 69 (70 when lit): it fits with no room to spare.
- At 125, 150 and 200 % text at 360 px, in both languages, nothing is cut off. The icons keep growing; the labels stop at 12 px (on main they grow to 22 px and overlap).
- The same number of API calls on every screen: home 10, Анализи 14, its categories page 3, Бюджети 7, Цели 5, Домакинство 6 (3 without one), Категории 5, Настройки 1.
- Every walk in the table ends on its page, in the taps given.
- 28 mutants, each red in its own test, and a control: `Tests:       552 passed, 552 total`. `npm run verify`: `Tests:       282 skipped, 4937 passed, 5219 total`.
- Links in push messages, feature introductions and the app's shortcuts: `deepLinks.test.ts` passes, and no address changed.

**Not proven:** the distance to the iPhone's home indicator. That line of the code did not change, but this browser has no such inset. Niki's phone will tell.

## Seen on the way, for Niki

1. /categories at 360 px: the cards are wider than the screen and „Сподели“ is cut off. It was so before; 17-10 redoes those cards. The button „Добави категория“ was cut off too, and is whole now.
2. The home page itself does not fit large text (150 % and up): the greeting breaks letter by letter and the amount is cut off. Older than this story; it has its own PR.

## Review, 2027-01-02: four layers, triage written before the fixes

**Fix:**

1. Nothing in the tests holds four of the six changes: the two-line rows in Настройки, the card without a heading, the same words in the link and the title, the new forecast text. (Three layers.)
2. The way back on /insights and /budgets is checked in the source text only: commented out, it would still pass. Rendered tests.
3. "`/goals?new=1` still opens the form" only looked for the text `get('new')`. A test that opens it.
4. The cap on the label's size is in no test.
5. `?new=1` with `?from=settings`: stripping the first dropped the second too. Only `new` goes now.
6. The tabs had no visible keyboard focus.
7. The look script could pass without looking: no picture of 320 px; /insights left out of the cut-off check without saying why; a page with no "before" count passed; a missing + skipped its check; the back walks could tap the bar's own tab; a failed clean-up was only printed.
8. False or stale words: the header of `HubRow`, of the settings test and of `budgets-look.mjs`; the comment on the label's size; the one on the Suspense fallback; „Управление на категориите“ and the way back in the epic's spec; in this record "17 pages", "13 before" and "the + keeps growing".
9. `household.heading` is used by nothing.

**To tell Niki, not changed:**

- On main the label had no cap, so at 200 % it was 22 px. Here it stops at 12: five equal places have no room for more.
- The household's row „Общи цели“ and „Персонализация“ in Настройки still draw the fuller star.
- At 200 % text the profile picture runs off the right edge. It is the header, in the large-text PR.

**Rejected:**

- /categories opened from „Споделяне“, and /budgets opened from a category: should go back there. Niki: anywhere else, as now.
- The page's end may hide behind a taller bar: it grows to 66 px at 200 %, and 80 px (and the phone's inset) are kept free.
- `aria-current="true"` on a tab that is only lit: 17-12 decided it is for the exact page.
- The tiles may be missing when a request fails: each tile is always there, and is always a link (17-6).
- Three taps to add a category: accepted with the bar, and it is in the table above.
- Settings' row and the link also show on a desktop; the English title case elsewhere; a prop of its own for two lines; the full path of this file in the comment: no harm, or asked for.
