# Story 17-3: HubTile and HubRow, and the route-map test

Status: review

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (the 17-3 row,
principles 1, 3, 4; section 7 "Nothing lost"; D4; Niki's changes of 2026-12-24).

## Scope

- [x] **HubRow** and **HubRowGroup** (`src/components/layout/HubRow.tsx`): icon, title, an
  optional one-line description, an optional live value at the right; a skeleton line while the
  value loads; the not-yet state (D4: greyed with muted colours, never opacity, saying when it
  will appear with the approved `hub.tile.notYet`); a real link named by what it shows, 64 px
  tall, a focus ring. `descriptionOnPhone={false}` drops the description on a phone.
- [x] **HubTile** (`src/components/layout/HubTile.tsx`): the same data as a tile (96 px+), for
  the Анализи grid on desktop (17-4) and the home tiles (17-6). No page uses it yet.
- [x] Settings and Household use HubRow instead of their hand-built rows. Settings looks the
  same; the household rows have no description on a phone (Niki, 2026-12-24).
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

## Evidence

- Route map and hub components: control 91/91; 8 mutants, each red on its own test (a block
  lost; a block on a second route; a hub row gone; layouts not followed; `@/` imports not
  resolved; not-yet showing the value, in the row and the tile; loading showing the value).
- Household cards: control 2/2; `null` while loading, red in each card.
- Before/after screenshots: `AI-First-Development\epic-17\17-3-screens\` (Settings identical;
  Household without descriptions on a phone). Local audit of both hubs: 0 axe findings.
