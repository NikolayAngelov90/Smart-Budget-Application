# 17-12 The phone bottom bar

Niki, 2027-01-01. Status: DRAFT, he reacts before the polish. No migration, no API change.

**Why.** Since 17-6 the home page shows Анализи, Бюджети, Категории and Прогноза itself, so the bar and the „Още“ sheet repeated it, while Цели and Домакинство were hidden in the sheet.

**Now:** Табло, Транзакции, + Добави, Цели, Домакинство. The sheet (`MoreSheet`) is removed.

## Every place the sheet led to

Taps from the home page, walked on a phone screen by `bottom-bar-look.mjs`.

| Place | Before | Taps | Now | Taps |
| --- | --- | --- | --- | --- |
| Цели | Още → Цели | 2 | Цели in the bar | 1 |
| Домакинство | Още → Домакинство | 2 | Домакинство in the bar | 1 |
| Бюджети | Още → Бюджети | 2 | the tile „Бюджети“ | 1 |
| Анализи | Анализи in the bar | 1 | the tile „Анализи“ | 1 |
| Категории | Още → Категории | 2 | the tile „Категории“ → „Управление на категориите“ | 2 |
| Категории, other way | | | the profile picture → Настройки → „Категории“ | 3 |
| Настройки | Още → Настройки, or the profile picture | 2 | the profile picture → Настройки | 2 |
| New category | Още → + | 2 | the tile „Категории“ → „Управление на категориите“ → „Добави категория“ | 3 |
| New goal | Още → + | 2 | Цели → „Създай цел“ | 2 |

Nothing takes more than 3 taps from home. From another page a place behind a tile takes one more (first Табло), where the sheet was on every page: Бюджети, Анализи and Категории from Транзакции are now 2, 2 and 3, and a new category 4.

## Lit, and where you are

| Page | Lit | `aria-current` |
| --- | --- | --- |
| /dashboard, /transactions, /goals, /household | its own tab | its own tab |
| a page under /household | Домакинство | none |
| /insights and its pages, /budgets | Табло | none |
| /categories, /settings and its pages | none | none |

## The way back on a phone

/insights and /budgets → Табло; /categories → Категории (/insights/categories), also when it was opened from Настройки. Not shown from the desktop width up, where the sidebar is.

## Texts

Approved in the request: „Управление на категориите“ (the link), „Категории“ (the row in Настройки). The back links use the page names the app has. **No other new Bulgarian text.** The row „Категории“ is the only one in Настройки with no line under it.

## Files the other two open PRs change too

`messages/bg.json`, `messages/en.json`, `deferred-work.md` and `sprint-status.yaml`, in other lines. Not stacked: all three start from main at 9232c9c.

## Proof

`scripts/local-only/bottom-bar-look.mjs` on the local app and database, main against this branch:

- No fault in the bar on 17 pages at 430 and 360 px: five places, labels on one line and apart, each target at least 48 px.
- At 125, 150 and 200 % text at 360 px, in both languages, nothing is cut off. The label grows from 11 to 13 px and stops there: larger, "Dashboard" and "Transactions" touch. The icons and the + keep growing.
- The same number of API calls on every page: home 10, Анализи 14, Бюджети 7, Цели 5, Домакинство 6 (3 without one), Категории 5, Настройки 1.
- Every walk in the table ends on its page, in the taps given.
- 15 mutants, each red in its own test, and a control: `Tests:       243 passed, 243 total`.
- Links in push messages, feature introductions and the app's shortcuts: `deepLinks.test.ts` passes, and no address changed.

**Not proven:** the distance to the iPhone's home indicator. That line of the code did not change, but this browser has no such inset. Niki's phone will tell.

**Not done yet:** the four-layer review. It comes with the polish, after Niki's reaction.

## Seen on the way, for Niki

1. Someone with no household reads „Домакинство“ twice, as the page's title and again on the card. As a main tab it is the first thing they see. The rest reads well.
2. /categories at 360 px: the cards are wider than the screen and „Сподели“ is cut off. It was so before; 17-10 redoes those cards. The button „Добави категория“ was cut off too, and is whole now.
3. The home page itself does not fit large text (150 % and up): the greeting breaks letter by letter and the amount is cut off. Older than this story.
4. The star of Цели fills its square, so it looks a little larger than the other icons.
