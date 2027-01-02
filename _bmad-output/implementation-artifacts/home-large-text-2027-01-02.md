# The home page and the header with enlarged text

Niki, 2027-01-02: usable up to 200 % in both languages. No overlap, nothing cut off, no sideways scrolling. At 100 % exactly as now.

## How

The home page is a size container (`src/lib/utils/largeText.ts`). Its parts move to their own lines when it is narrower in `rem` than a page of its width can be at normal text, so nothing moves at normal text from 320 px up.

| Where | With enlarged text |
| --- | --- |
| page | the side margin on a phone does not grow |
| header | the name takes two lines; from 480 px the words beside the sync icon are hidden for the eye, not for a screen reader; the profile picture stays on the screen |
| greeting and streak | the streak goes under the greeting when its longest word no longer fits beside it |
| period switch | two rows of two |
| the main amount | grows, but never past the card: its size comes from its own width |
| comparison with last month | wraps inside its pill |
| Приходи and Разходи | under each other from about 175 % |
| tiles | one column |
| attention card | the name, then the amounts; the five other cards of the slot wrap too |
| last transactions | the note is shown whole, the amount on its own line |

On a desktop the two columns become one from about 150 %.

A browser with no container queries (iOS before 16) does not rearrange anything.

## The check

`scripts/local-only/large-text-look.mjs`, on the local app and database: nine widths from 320 to 1280 px, text from 100 to 200 %, everyday and seven-digit amounts, every card of the attention slot, a long name and category, a negative amount, a failed read. It fails on a word broken over two lines, text over text, text cut off or at the edge of its card, sideways scrolling, a missing part, a failed request and text that did not grow. The bottom bar and the sidebar are not looked at. It runs in CI with the accessibility gate. The gate's own look now also waits until Chakra's tabs have their ids: it could read the page a moment too early.

With `LOOK_MAIN` it opens main's app beside this one, same person and same data, and compares the pictures at 100 %.

## Proof

- This branch: no fault on 138 screens. Main, the same check: `large-text-look: 1776 faults`, exit code 1.
- At 100 %, 46 screens beside main's (40 of the home page, 6 of `/insights`, `/insights/categories` and `/budgets`, which share parts with it): none differs visibly. 26 are the same to the last pixel; in the other 20 at most 112 pixels differ by a shade, in the edges of corners and shadows, which the browser draws a little differently each time.
- The sizes and limits are tested against widths measured in the browser (`largeText.test.ts`): 13 mutants red, control `Tests:       32 passed, 32 total`. Four earlier mutants survived; three showed code that nothing needed, now removed, and one changed nothing.
- `TZ=UTC npm run verify`, in a separate worktree: `Tests:       282 skipped, 4943 passed, 5225 total` (the skipped ones need the database; nothing here touches it).

**Not proven:** a real phone. iPhones and Androids enlarge text in their own ways; this is the page's text size in Chromium.

## Seen on the way, for Niki

1. Seven other main pages break at 200 % at 360 px, in both languages: Транзакции, Цели, Домакинство, Анализи, Бюджети, Категории, Настройки. On the board; pictures in `epic-17/large-text-screens/other-pages-200`.
2. On a desktop at 200 % „Домакинство“, „Транзакции“ and „Настройки“ run past the sidebar.
3. At normal text, as on main: in the "welcome back" card the recommended step runs out of its box at 360 px; and seven-digit amounts in the attention card leave no room for the category's name at 360 px, and run out of the card at 992 px. Left as they are, because 100 % was not to change.
4. The bottom bar's own labels are in #216.

## Review, 2027-01-02: four layers, triage written before the fixes

**Fix, layout:**

1. In the attention card a longer category („Забавления“) was cut off at 200 %; only „Храна“ had been looked at.
2. Narrow was the same number of `rem` for every screen, so 393 and 430 px at 125 %, and 360 px at 110 %, kept the crowded layout. It now also asks how wide the page is in px, and so tells enlarged text from a small phone.
3. 1280 px at 150 % kept two columns, both too thin. One column now starts just below what 992 px has at normal text.
4. The streak moved under a long name at normal text too. Only with enlarged text now.
5. From 480 to about 850 px the sync label pushed the profile picture off the header.
6. From 480 px the period names broke inside a word when the switch was tight.
7. The "freeze used" text in the streak could not wrap.
8. The main amount ran 5 to 9 px past its column. Its width is now estimated with its ink, zeros (the widest digit) and Cyrillic currency letters.
9. The subscriptions' total in the "welcome back" card had no fit; long words in notes and names were cut instead of broken.

**Fix, the check.** It could pass without looking. It now requires: a name in the greeting, the amounts, four tiles, three last transactions, the card it asked for, the profile picture; that no request failed; that the text really grew; at 100 %, the normal arrangement also without main beside it. It compares the other pages that share these parts. It collects every fault before it ends, and refuses a main app that is not local.

**Fix, words:** "has its own look", "the whole page is in the picture", „Настройки“ in the sidebar, three pages share `HubRow`, the gate's new wait, a browser without container queries.

**Rejected:**

- Phones enlarge text in their own ways (Safari's "aA", Android's text size). True, and not provable here: stays under "Not proven".
- On a desktop a browser's own text setting moves the page to the phone's layout, which the phone sizes cover. 1280 px at 200 % is the harder case and stays in.
- The main amount grows less than the other text: it may not pass the card.
- The bottom bar's labels overlap on main: #216.

**Found by the stronger check, after the triage:** 320 px at 200 % was a few px too narrow (the page's side margin no longer grows); two long amounts beside the category at 600 px and 150 %; a long name beside the streak on a desktop; a note cut off at 1280 px and 125 %; the streak's text on the round end of its pill.
