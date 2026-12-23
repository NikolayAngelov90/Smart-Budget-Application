# Story 17-3: HubTile and HubRow, and the route-map test

Status: review (review patches applied; one decision with Niki)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (the 17-3 row,
principles 1, 3, 4; section 7 "Nothing lost"; D4; Niki's changes of 2026-12-23).

## Scope

- [x] **HubRow** and **HubRowGroup** (`src/components/layout/HubRow.tsx`): icon, title, an
  optional one-line description, an optional live value at the right; a skeleton line while the
  value loads; the not-yet state (D4: greyed with muted colours, never opacity, saying when it
  will appear with the approved `hub.tile.notYet`); a real link named by what it shows, 64 px
  tall, a focus ring. `descriptionOnPhone={false}` drops the description on a phone.
- [x] **HubTile** (`src/components/layout/HubTile.tsx`): the same data as a tile (96 px+), for
  the Анализи grid on desktop (17-4) and the home tiles (17-6). No page uses it yet.
- [x] Settings and Household use HubRow instead of their hand-built rows. Settings looks the
  same; the household rows have no description on a phone (Niki, 2026-12-23).
- [x] **The route-map test** (`src/__tests__/routeMap.test.ts`), from the inventory: every block
  with the routes that show it, and every page reachable from its hub or the navigation.
- [x] One approved text added: `hub.tile.notYet` (en, bg).

## Departures from the spec's words, and why

- The spec says the route-map test "renders each route". It reads the component tree instead
  (each page and its layouts, following the app's own imports): rendering every page in jsdom
  needs every data hook mocked, and the accessibility gate already renders every route in a
  real browser. A block counts as shown by a route when a file in that route's tree renders it.
- `deepLinks.test.ts` is left for 17-4, the first story that moves a page.

## Found while building it

- **The inventory had two errors** (my audit's), corrected in it:
  - the inactivity logout is not in the app: `useInactivityLogout` and `InactivityWarningModal`
    exist but nothing renders them. A product question for Niki: mount it, or delete it;
  - `/analytics` is linked from nowhere in the app (reached by typing the address).
- **The household hub's two cards showed an empty body while loading** (`isLoading ? null`),
  read for a moment as "no data", and invisible to the gate, which waits for skeletons (a first
  shot caught them empty). They now show skeleton lines; tested, with the red shown.

## Evidence (after the review)

- The four suites (route map, HubRow, HubTile, household loading), unmutated:
  `Test Suites: 4 passed, 4 total` / `Tests:       119 passed, 119 total`.
- Before the review: 8 mutants (a block lost; a block on a second route; a hub row gone; layouts
  not followed; `@/` not resolved; not-yet showing the value in the row and the tile; loading
  showing the value) and 2 (each household card `null` while loading), each red on its own test.
- After the review, 10 more, each red on its own test (`Tests:       1 failed, 118 passed, 119 total`
  or similar for each): a block commented out instead of removed; comments not stripped; type
  imports followed; a block the inventory names dropped from the contract; the clamp lost; the
  phone rule ignored; a not-yet row faded; an empty condition counted as not yet; an empty group
  rendering a card; a loading card not busy.
- Before/after screenshots: `AI-First-Development\epic-17\17-3-screens\` (mobile_settings.jpg,
  desktop_settings.jpg: identical; mobile_household.jpg: no descriptions on a phone;
  desktop_household.jpg). Local audit of both hubs: 0 axe findings.

## Review Findings (2026-12-23; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code.

### Decision needed (Niki)

- [ ] [Review][Decision] **The inactivity logout.** It was last rendered on the old root page and
  dropped in story 5-1 (commit 304f259, 2025-11-24), when the dashboard moved off the root; it has
  been missing for over a year, not lost in this epic. The hook and the modal are still in the
  code. A security behaviour, so Niki decides: mount it in the app shell again, or delete it.
  Severity: medium.

### Patch

- [x] [Review][Patch] The contract leaves out inventory blocks: SubPageShell; the settings
  sub-pages' sections (account, appearance, preferences, notifications, personalization's
  gamification switch and "show all", security, about); /categories' tabs and the share action;
  /transactions' filters, search, list, offline banner, delete confirmation; /insights'
  "Обнови анализите" (all four layers). HIGH.
- [x] [Review][Patch] Commented-out JSX counted as shown, and `import type` followed: strip
  comments, skip type imports, anchor imports to a line start, more extensions, spec and story
  files excluded; MUST-FIND controls for a commented-out render (verification, edge, blind). HIGH.
- [x] [Review][Patch] HubRow's description lost its one-line clamp: the `display` prop overrode
  `-webkit-box` (edge, blind, acceptance verified it). And `descriptionOnPhone={false}` had no
  test (verification). MEDIUM.
- [x] [Review][Patch] "Generated from the inventory" was not true: a test now reads the inventory's
  block names and fails on any component block the contract does not list (acceptance, blind).
  MEDIUM.
- [x] [Review][Patch] Reachability was a substring search (comments, one quote style): comments
  stripped, any quote style (edge, blind, acceptance).
- [x] [Review][Patch] The shell check followed imports only: the page tree must render
  `<AppLayout` (edge, blind).
- [x] [Review][Patch] The not-yet "never opacity" check ruled out only 0.55: no element of a
  not-yet row or tile may have an opacity below 1 (verification, blind, acceptance).
- [x] [Review][Patch] AIInsightCard is a card inside two blocks (AIBudgetCoach, InsightsPageContent),
  not a block: removed from the contract, so every block has exactly one route (acceptance).
- [x] [Review][Patch] One data shape: a shared `HubTopic` type; HubTile's `caption` becomes
  `description`; HubTile's value is required (a tile is never an empty link, principle 4). A
  title-only ROW stays allowed: Niki's household spending row has no value and, on a phone, no
  description (acceptance, blind).
- [x] [Review][Patch] An empty `notYet` string is not "not yet"; an empty HubRowGroup renders
  nothing (edge).
- [x] [Review][Patch] Household loading: a test id per card; the tests also check the empty text is
  absent; `aria-busy` on the card while it loads (blind, acceptance).
- [x] [Review][Patch] pages(): page.(tsx|ts|jsx|js), a duplicate route fails, layout or template
  wrappers (edge, blind).
- [x] [Review][Patch] HubTile's tests in their own file (blind).
- [x] [Review][Patch] Dates: Niki's approval came on 2026-12-23 (20:26 in Sofia), not the 24th;
  corrected here and in #192 (blind).
- [x] [Review][Patch] Evidence with the tally lines pasted verbatim (blind).

### Defer

- [x] [Review][Defer] The household cards show their empty text when the fetch FAILS (an error read
  as "no shared categories": unknowable is not 0). Pre-existing; with 17-7, which rebuilds the
  household spending page.

### Dismissed (with reasons)

- "/analytics may need restricting": its data is behind a role check (`isAnalyticsViewer`, the
  service-role client only after it; `src/app/api/analytics/route.ts`). It is only unlinked.
- A shared component reached from AppLayout that also renders a page block: no such case, and it
  would fail loudly (a block missing), never pass silently.
- The text key `hub.tile.notYet` used by rows too: the approved key; renaming it is not worth a
  text re-approval.
- Reading the component tree instead of rendering each route: a departure, now recorded in the
  PR for Niki, with the comment stripping above closing its main hole; rendering every page in
  jsdom would need every data hook mocked.
- sprint-status not moved to review: on purpose, #192 edits the next line and the two would
  conflict; updated after both merge.
