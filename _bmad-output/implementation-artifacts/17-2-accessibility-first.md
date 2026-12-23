# Story 17-2: Accessibility first

Status: review patches applied (bb0121c); three decisions are with Niki

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (the 17-2 row, section 7,
decision D3). PR #190.

## Scope (from the spec and Niki's 2026-12-23 message)

- [x] Labels on the five Transactions filters (and the search)
- [x] Category badge text from the WCAG relative-luminance formula, 4.5:1, all 12 presets tested
- [x] Names on the progress bars (17 of them, with a source guard)
- [x] No disallowed ARIA attributes
- [x] One H1 per page (the brand is not an H1; /categories has its H1)
- [x] Touch targets of 44 px or more
- [x] axe re-run with a gate of 0 critical and 0 serious, kept as a CI check (a11y.yml)
- [ ] The picker shows its text sample: needs a sample text, so it is Niki's to approve (open)

## Evidence (before the review)

- Gate on main db4c898: `the accessibility gate failed: 195 failure(s)`.
  Gate on the branch: `accessibility gate: 28 routes, 0 failure(s)`.
- The audit script lost touch emulation after the first full-page screenshot, so the August audit
  and the first 17-2 runs measured phone routes with a desktop pointer. Fixed: a fresh page per
  route, and the gate fails a phone run without a touch pointer.
- `npm run verify` at 085cc92: `Tests:       261 skipped, 4080 passed, 4341 total`, lint 0/0.
- Masked-failure detector: `"problems":0`. 14 mutants plus a control, each red on the right test.

## Evidence after the review (bb0121c)

- Gate on the branch: `accessibility gate: 29 routes, 0 failure(s)`. 58 measurements (27 pages
  and 2 opened states at both sizes); every phone measurement with a touch pointer; none still
  loading; both opened states opened; 0 axe findings of any impact. Home load: 43 requests and
  26 API calls on mobile, 47 and 30 on desktop (the audit's baseline: 46/29 and 47/30).
- `npm run verify`: `Tests:       261 skipped, 4095 passed, 4356 total`,
  `files linted: 816   errors: 0   warnings: 0 (max 0)`.
- Masked-failure detector: `"problems":0`, none unexplained.
- Review mutants: 14 plus a control (58/58), each red on its own test (redirect, error status,
  loading, not opened, missing route, public H1, public pages left out, modal state dropped,
  empty names, unclosed tag, strings, case-sensitive swatch, preview role, digest region).
- Non-EUR browser check (`currency-look.mjs`): 19 areas `ok`, exit 0 (1 EUR = 1.0678 USD, ECB
  2026-12-23).

## Review Findings (2026-12-23; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code; the reviewers' own
severities were set aside.

### Decision needed (Niki)

- [ ] [Review][Decision] **Badge colours that reach 4.5:1 with neither ink nor white.** (acceptance)
  The spec said "choosing ink or white per colour". Two colours in use reach 4.5:1 with neither:
  the system red `#e53e3e` (best 4.16, 3 categories in production) and the old grey preset
  `#718096` (best 4.27). The branch shades their badge background darker until white text
  reaches 4.5:1, keeping the hue; the dot keeps the stored colour. It also changes the grey
  preset to `#4A5568`. Options: (1) keep the shading as built; (2) no shading: those badges stay
  below 4.5:1 and the gate must exempt them; (3) change the stored colours themselves (a data
  migration). Severity: medium.
- [ ] [Review][Decision] **The gate is not a required check yet.** (acceptance) Branch protection
  requires only `Run Tests (22.x)` and `RLS Integration Tests`. The spec says "or the PR fails".
  Adding `Accessibility gate` is a repository setting, Niki's to make, after its first green run on
  this PR. Severity: high for the "can't regress" goal; there is nothing to patch in code.
- [ ] [Review][Decision] **Where the before/after screenshots live.** (acceptance) Section 7 says
  "in each PR body". They are composites in `AI-First-Development\epic-17\17-2-screens\`, named in
  the PR body, because screenshots stay out of git. Is the folder acceptable from now on?
  Severity: low.

### Patch

- [x] [Review][Patch] Gate: a measurement that landed elsewhere (redirect, error page) or answered
  >= 400 fails; `/join` needs an invite and redirects signed-out visitors, so it moves to the
  signed-in list (all four layers) [scripts/local-only/ui-audit-look.mjs gate(), shootOn]
- [x] [Review][Patch] Gate: blocks still loading after 45 s fail instead of a log line
  (blind, edge, acceptance) [ui-audit-look.mjs shootOn]
- [x] [Review][Patch] Gate: "/dashboard (more)" fails when the show-more button was not found and
  clicked (edge, verification) [ui-audit-look.mjs shootOn]
- [x] [Review][Patch] Gate: the run is complete: every expected route at every expected size is
  present (blind) [ui-audit-look.mjs gate()]
- [x] [Review][Patch] The route lists are checked against the page.tsx files on disk, so a new page
  cannot go unaudited (verification) [scripts/__tests__/a11y-gate.test.ts]
- [x] [Review][Patch] Public pages: shot at both sizes and held to one H1 (all seven have exactly
  one today) (blind, acceptance) [ui-audit-look.mjs]
- [x] [Review][Patch] Opened states: the category modal is shot opened (`/categories?new=1`, its own
  deep link), so the swatches, `aria-pressed` and the preview are in the gate (all four)
- [x] [Review][Patch] Measurement blind spots: `[role=slider]`, `[role=radio]`, `[role=menuitem]`,
  `[role=option]` measured; a visually hidden 1 x 1 input is measured by its label instead of
  skipped (acceptance, edge) [ui-audit-look.mjs measure()]
- [x] [Review][Patch] Touch sizes for what the theme missed: CloseButton, Checkbox and Radio
  labels, Menu items, the input's left/right elements (edge, blind) [src/theme/index.ts]
- [x] [Review][Patch] Coarse pointer at tablet widths: heatmap days and the slider thumb sized by
  the pointer, not the breakpoint (edge) [HeatmapGrid.tsx, WhatIfSimulator.tsx]
- [x] [Review][Patch] Colour swatches wrap instead of overflowing below about 400 px (edge)
  [CategoryModal.tsx]
- [x] [Review][Patch] Swatch selection compares hex case-insensitively (edge, verification)
  [CategoryModal.tsx]
- [x] [Review][Patch] Seeding and cleanup: seed inside the try, each person removed on its own,
  a cleanup error never hides the audit's own error; the AUDIT_ONLY + AUDIT_GATE refusal moves
  before the seed (blind, edge) [ui-audit-look.mjs]
- [x] [Review][Patch] `axe-core` becomes a direct devDependency at the locked 4.14.0 (blind, edge,
  verification, acceptance) [package.json]
- [x] [Review][Patch] progress-names guard: `aria-hidden={false}` and empty labels do not count;
  an unbalanced tag (a brace in a string) fails loudly; no aliased Progress import (blind, edge)
- [x] [Review][Patch] Component tests for what only the browser saw: filter labels tied to their
  inputs, swatch `aria-pressed` and the preview image, the digest card as a named region
  (blind, verification)
- [x] [Review][Patch] Seed the real system colours on two seeded categories (`#e53e3e`, `#718096`)
  so the shading path is in the browser gate too (acceptance) [ui-audit-look.mjs seed]
- [x] [Review][Patch] a11y.yml: `permissions: contents: read`, a concurrency group, the header
  lists all four failure conditions (blind, acceptance) [.github/workflows/a11y.yml]
- [x] [Review][Patch] Tab-order metric sorted as browsers do (positive tabindex first) (blind)
  [ui-audit-look.mjs measure()]
- [x] [Review][Patch] Baseline: direct-Supabase count from the stack's API_URL, pages closed
  (blind) [ui-audit-look.mjs]
- [x] [Review][Patch] Stale comment above DEFAULT_COLOR (blind) [CategoryModal.tsx]
- [x] [Review][Patch] The non-EUR browser check from the currency story is run on this branch
  (acceptance)

### Found while applying the patches (2026-12-23)

- [x] CI's first gate run (085cc92) failed on one real thing: `/signup [mobile] touch target 43x44:
  Влезте`. Linux fonts render the word a pixel narrower than Windows. The auth links get a 44 px
  minimum width too.
- [x] Measuring a hidden input by its label (a patch above) found the switches: 34 x 44, the label
  holds only the track. The theme gives a switch 44 px of width on touch screens.
- [x] Shooting the category modal opened (a patch above) found "Разход" at 4.12:1: Chakra's solid
  buttons put white on the 500 shade, which fails for red, green, orange, blue, teal and pink.
  The theme's solid variant uses the 600 shade, which clears 4.5:1 for each; cyan, yellow and
  dark mode stay as Chakra draws them. This changes every solid coloured button (16 red, 8 green,
  8 orange, 1 purple in the code): a little darker.
- [x] My own cleanup patch broke the cleanup: deleting the creator before the partner's transactions
  hit `transactions_category_id_fkey` (the partner's transactions in the creator's shared
  category). Caught on the first run by the cleanup's new honesty; all transactions go first
  again, and the verdict is printed even when the cleanup fails. The interrupted run of the same
  day left two seeded people in the local database; removed by hand (local only).

### Defer

- [x] [Review][Defer] Keyboard drill-down from the charts never existed (pre-existing); keyboard and
  screen-reader users have the data tables. Belongs to the analysis-page stories (17-4).
- [x] [Review][Defer] Heatmap days are about 40 px on a 375 px phone: seven 44 px columns do not fit
  the card (303 px). Inherent to a month grid in that width; revisit with the analysis pages.
- [x] [Review][Defer] Focus order is measured (`tabJumpsUp`) but not gated; a baseline is needed
  before it can fail anything. With 17-3 (shared components, focus ring).

### Dismissed (with reasons)

- "recharts' keyboard layer is opt-in": false for the installed 3.5.0, where `accessibilityLayer`
  defaults to true (`node_modules/recharts/es6/chart/CartesianChart.js:17`, `PolarChart.js:25`).
- Score ring Label-in-Name (2.5.3): the name "Бюджетен резултат: 72 от 100, ниво Добре" contains the
  visible "72" and "Добре" in that order; axe passes it; the text is the approved one.
- Chart names still say "select": an existing approved text; listed for Niki with the other texts.
- Upload bar name repeats the percentage: it uses the existing `uploadingProgress` text; a static
  name needs a new text.
- ContributionSplitCard bar named by e-mail: the row shows that e-mail as its visible label.
- The colour preview's name says no colour: existing approved text; a better one needs a new text.
- Touch sizes only under `(pointer: coarse)`, not `any-pointer`: deliberate, desktop density
  stays; a touch laptop's primary pointer is the trackpad.
- Inline links made 44 px tall although WCAG exempts inline links: Niki's rule is 44 px; the links
  are on their own line on those pages.
- The repeated inline link style: six auth pages, one object each; a theme variant can come with
  17-3's shared components.
- `role="heading"` not counted as a heading: the app uses no ARIA headings.
- "No recorded red run": main's run is the red (195 failures), and 14 mutants each went red.
- The CI job runs `next dev`, not a build: on purpose, a built app keeps the addresses it was built
  with (guard.mjs); the dev server compiles with the local stack's.
- Time to interactive not re-measured: that is the production baseline, and D3 says only 17-6
  waits for it; requests and API calls were compared and are unchanged.
- Desktop targets not judged: the 44 px rule is for touch; desktop keeps its density.
- `supabase stop` with the global binary: the shared local-supabase action installs it, as rls.yml
  relies on.
- Fork PRs have no Docker Hub secrets: the shared action falls back to an anonymous pull and says
  so, as in rls.yml.
- Mobile cookies copied once while desktop rotates the token: covered by the landed-elsewhere
  patch, which would fail such a run.
- Legacy grey `#718096` shows no swatch as selected when editing: true and accurate, the stored
  colour is not one of the presets any more; it belongs to the shading decision above.
