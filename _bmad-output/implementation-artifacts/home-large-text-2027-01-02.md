# The home page and the header with enlarged text

Niki, 2027-01-02: usable up to 200 % in both languages. No overlap, nothing cut off, no sideways scrolling. At 100 % exactly as now.

## How

The home page is a size container (`src/lib/utils/largeText.ts`). Its parts move to their own lines when it is narrow in `rem`, which grows with the text. At normal text no phone from 320 px up is that narrow.

| Where | With enlarged text |
| --- | --- |
| header | the name takes two lines; the profile picture stays on the screen |
| greeting and streak | the streak goes under the greeting when its longest word no longer fits beside it |
| period switch | two rows of two |
| the main amount | grows, but never past the card: its size comes from its own width |
| comparison with last month | wraps inside its pill |
| Приходи and Разходи | under each other from about 175 % |
| tiles | one column |
| attention card | the name, then the amounts; the five other cards of the slot wrap too |
| last transactions | the note is shown whole, the amount on its own line |

On a desktop at 200 % the two columns become one.

A browser with no container queries (iOS before 16) keeps today's layout.

## The check

`scripts/local-only/large-text-look.mjs`, on the local app and database: 360 px in both languages at 125, 150 and 200 %, 430 and 1280 px at 200 %, everyday and seven-digit amounts, and every card of the attention slot. It fails on a word broken over two lines, text over text, text cut off or at the edge of its card, and sideways scrolling. It runs in CI with the accessibility gate.

With `LOOK_MAIN` it opens main's app beside this one, same person and same data, and compares the pictures at 100 %: 320, 360, 430, 992 and 1280 px.

## Proof

- This branch: no fault on 36 screens. Main, the same check: `large-text-look: 713 faults`, exit code 1.
- At 100 %, 22 screens beside main's: 10 the same to the last pixel. The other 12 differ in at most 66 pixels, by a shade (at most 26 of 255) in the edges of corners and shadows, which the browser draws a little differently each time. None visibly.
- The size of an amount is tested against widths measured in the browser (`largeText.test.ts`).

**Not proven:** a real phone. iPhones and Androids enlarge text in their own ways; this is the page's text size in Chromium.

## Seen on the way, for Niki

1. Seven other main pages break at 200 % at 360 px, in both languages: Транзакции, Цели, Домакинство, Анализи, Бюджети, Категории, Настройки. On the board; pictures in `epic-17/large-text-screens/other-pages-200`.
2. On a desktop at 200 % „Домакинство“ and „Транзакции“ run past the sidebar.
3. At normal text, as on main: in the "welcome back" card the recommended step runs out of its box at 360 px; and seven-digit amounts in the attention card leave no room for the category's name at 360 px, and run out of the card at 992 px. Left as they are, because 100 % was not to change.
4. The bottom bar's own labels are in #216.
