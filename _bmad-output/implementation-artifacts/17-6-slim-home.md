# Story 17-6: The slim home

Status: review (polished, reviewed; one composed label, S-D1, listed for Niki)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, Табло; section
4, the attention slot; section 7; D3). Niki 2026-12-25: "17-6, as a draft PR early: before/after
screenshots, phone and desktop, a light account and one with a lot of data; load numbers against
the production baseline and against today's main, first and repeat visit; the add-a-transaction
shortcut fixed, its deepLinks exception removed; nothing lost: the route-map contract ends with
each block on exactly one route."

Built on 17-5 (#207), whose /budgets the Бюджети tile opens; rebased onto main once #207 merges.

## Scope

- [x] At most five blocks: the hero (the streak in its top row), ONE attention slot, four tiles,
      the last 3 transactions → „Всички“.
- [x] `/api/attention`: the slot's item decided on the server in the fixed order (notices > first
      transaction > welcome back > comeback), replacing four calls (notices, feature-disclosure,
      reengagement, comeback). Step 5 (a budget over or near its limit) comes from the budgets the
      home page loads for its tile; step 6 (a feature introduction) rides the same answer. The
      routes' cores moved to `src/lib/attention/sources.ts`, so the four routes (still used by their
      pages) answer exactly as before.
- [x] Each item is its existing card. The slot writes the server's answer into the card's own SWR
      key before mounting it, so showing a card costs no second request.
- [x] Four tiles: Категории and Прогноза (the Анализи hub's own values), Бюджети („1 над бюджета“
      / „Всички в рамките на бюджета“ + the score; „Задай бюджет“ with no budget), Анализи (new in the
      last 7 days).
- [x] The installed app's "add a transaction" shortcut opens the form; the deepLinks exception is
      gone.
- [x] The transaction form loads the allowance only when opened (spec: "Data on load").
- [x] Everything that left is on its page: the charts and "Поглед напред" (Анализи, 17-4), the
      score, the budgets and the comeback challenge (/budgets, 17-5). The AI coach card is deleted:
      the Анализи hub's "Последни анализи" replaced it (17-4).
- [x] The route-map contract: every block on one route, except the slot's items that also have a
      permanent home (spec section 4): notices also in Settings → Акаунт, the comeback challenge also
      on /budgets.

## Load (local production build, the method of the production baseline)

`scripts/local-only/home-look.mjs`: 5 first visits per profile (fresh context, cookies copied, empty
cache and localStorage, no service worker), each followed by a repeat visit in the same context.
Local main reproduces the production baseline's API counts exactly (17 phone, 18 desktop,
15 routes), so the method compares like with like. Numbers: see "Evidence" below.

## Decisions for Niki

- **D-a The score on the Бюджети tile.** The approved sentence „Бюджетен резултат: 55 от 100, ниво
  Стабилен“ is cut off on a tile. Draft: „Резултат: {score}“ / "Score: {score}".
- **D-b "New" on the Анализи tile** = not dismissed and created in the last 7 days (the app has no
  "read" state). With none, it says „0 нови“. Draft for none: „Няма нови“ / "Nothing new".
- **D-c The Категории tile opens /insights/categories** (the spending breakdown its value comes
  from), not the category list (/categories, still one tap away in "Още" and the sidebar).
- **Information:** the comeback challenge is still created on a home visit when a return qualifies,
  even when a notice outranks it that day (as before), so nothing is lost by waiting.
- **Information:** the notices' permanent home in Settings → Акаунт shows the same card (its own
  heading). The approved „Известия за акаунта“ list title is not used yet; say if you want it as a
  heading above the card.

## Evidence (final, after the polish; the draft's numbers are superseded)

Load, medians of 5 (range for "ready"), local production builds of today's main (75734cd, with
17-5) and of 17-6 (3f3f969), Bulgarian, `scripts/local-only/home-look.mjs`. "API" = calls to
/api/..., "routes" = distinct API routes. Production baseline (2026-12-23, the QA account): phone
17 API calls / 15 routes, desktop 18 / 15; local main gives the same counts.

| Account | Profile | Visit  | Requests main → 17-6 | API main → 17-6 | Routes  | Profile calls | Ready ms main → 17-6          |
| ------- | ------- | ------ | -------------------- | --------------- | ------- | ------------- | ----------------------------- |
| light   | phone   | first  | 66 → 59              | 17 → 10         | 15 → 10 | 3 → 1         | 686 (628–721) → 505 (465–527) |
| light   | phone   | repeat | 66 → 59              | 17 → 10         | 15 → 10 | 3 → 1         | 316 (314–326) → 222 (211–228) |
| light   | desktop | first  | 72 → 63              | 18 → 10         | 15 → 10 | 3 → 1         | 664 (645–698) → 538 (528–599) |
| light   | desktop | repeat | 72 → 63              | 18 → 10         | 15 → 10 | 3 → 1         | 322 (321–341) → 217 (212–228) |
| heavy   | phone   | first  | 67 → 59              | 17 → 10         | 15 → 10 | 3 → 1         | 698 (694–716) → 523 (504–528) |
| heavy   | phone   | repeat | 67 → 59              | 17 → 10         | 15 → 10 | 3 → 1         | 319 (309–334) → 220 (214–240) |
| heavy   | desktop | first  | 72 → 63              | 18 → 10         | 15 → 10 | 3 → 1         | 676 (648–696) → 523 (497–526) |
| heavy   | desktop | repeat | 72 → 63              | 18 → 10         | 15 → 10 | 3 → 1         | 326 (318–344) → 224 (215–242) |

- The spec's targets hold: 10 distinct routes (at most 10), 10 API calls against the baseline's 17
  and 18. A first visit is ready about 25% sooner, a repeat visit about 30% sooner.
- Screens (`AI-First-Development\\epic-17\\17-6-screens\\`), each at the page's own height:
  before-/after-{light,heavy}-{phone,desktop}.png (Bulgarian) and -phone360-bg/-phone360-en.png.

## Niki's answers of 2026-12-25, and the polish

All three decisions approved: „Резултат: {score}“; „Няма нови“; Категории → /insights/categories.
Approved texts added (push one/other, the batch toast, the three /budgets states, „Към бюджетите“,
the compact line „„{name}“: {spent} от {limit}“), each with English. Personalization keeps
„Функции и постижения“. The batch toast only runs for 4 or more unlocks (`MAX_INDIVIDUAL_TOASTS =
3`), so it never shows a count of 1. Polish: one figure in the hero (labelled „Остават · Този
месец“), the day streak alone on home (the full one, with weeks, on /budgets: StreakBadge is now on
two routes, recorded in the contract), the comparison on phones, the compact budget line, nothing
cut off at 360 px, the wireframe's two columns on desktop, one profile request, the toasts at the
bottom on a phone.

- **Item 8, /api/attention measured** (local stack, 13 calls, temporary timing, removed after): the
  five reads ran in parallel already; server time 15–60 ms in all, none dominating (the notices,
  two queries, usually last at 11–15 ms); the preferences read (5–15 ms) ran alone first. The
  browser saw about 100 ms per call, so most of it is the session check and the framework, outside
  the reads. Changed: the notices and the count start alongside the preferences.
- **Item 10, 650 of 650 amber:** `budgetStatusFor` (`src/lib/ai/budgetResolver.ts:57-58`): ok below
  80%, warning from 80% up to AND INCLUDING 100%, over only above 100%. Not changed. Note: the home
  page's attention slot takes warning budgets too, so a fully spent monthly bill (rent 650 of 650)
  shows there as „Остават 0,00 € този месец“.

## Review Findings (2026-12-25; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code.

### Decision needed (Niki)

- **S-D1 (low) The hero label „Остават · Този месец“** joins two approved texts with a dot („Остават
  · Тази седмица“, „… · Последните 3 месеца“, „… · Тази година“). The approved wireframe shows
  „ОСТАВАТ ТОЗИ МЕСЕЦ“ for the month; the other periods are a combination nobody approved. Listed
  for Niki.
- **S-D2 (info) The comeback challenge's clock runs while a higher item hides it** (created on read,
  as before 17-6). /budgets shows it at once; the home slot only when nothing outranks it.

### Patch

- **S-P1 (high) A saved /api/attention answer from an earlier visit is written into the card's key**
  (a dismissed notice could show again), and a newer answer for the same kind is never written.
  Fix: write only from this visit's answer, and again whenever it changes.
- **S-P2 (high) A count of null from the transactions head count reads as "no transactions"**: the
  first-transaction prompt for someone who has them. Fix: null is a 500.
- **S-P3 (medium) Unconverted amounts:** the Бюджети tile and the slot's budget step read statuses
  computed without them (the degradation policy: partial → suppress). Fix: the tile says how many
  wait (the existing „чакат превръщане“ text), the slot skips the budget step.
- **S-P4 (medium) /budgets says the BUDGETS failed when only the categories did.** Fix: the
  categories' own approved text („Неуспешно зареждане на категориите“); and `role="alert"`, which is
  announced when it appears (a `status` that mounts with its text is not).
- **S-P5 (medium) The profile fetcher caches null for a non-JSON answer** (a sign-in redirect), so
  the preferences fall back to euro without an error: the old USD-shown-as-EUR bug's shape. Fix:
  throw. And `refreshProfile()` asks once, not once per mounted reader.
- **S-P6 (medium) Tiles with a failed read show a title and nothing.** Fix: the approved failure
  texts („Бюджетите не можаха да се заредят…“; „Неуспешно зареждане на анализите…“).
- **S-P7 (medium) The "new insights" window:** a date compared to a timestamp (the server's
  midnight, not the person's) and 8 days, not 7. Fix: the person's local midnight 6 days ago, as an
  instant; the route accepts only that form.
- **S-P8 (medium) The inventory (the route-map contract) was not updated:** no slot, no tiles, the
  coach still listed. Fix.
- **S-P9 (medium) Settings → Акаунт has the notices without the approved title.** Fix: „Известия за
  акаунта“ above them, when there are any.
- **S-P10 (medium) Stacked toasts on a phone get an 88 px gap each** (`containerStyle` is per
  toast). Fix: the space above the navigation goes on the bottom toast area once, from the bar's
  height.
- **S-P11 (low) The feature-state read still waits for the preferences.** Fix: start it at once.
- **S-P12 (low) After a transaction the score and the comeback keys are refreshed with gamification
  off.** Fix: the same gate as pull to refresh.
- **S-P13 (low) Large sums could overflow the compact line at 360 px.** Fix: the line may wrap the
  amounts under the name only when they do not fit.
- **S-P14 (low) The route comment says all reads run in parallel**; it no longer does. Fix.
- **S-P15 (tests) Unpinned:** the `since` filter in the route; `parts` from the real topic hook; a
  near-limit (warning) budget in the slot; the slot's re-write on a new answer; the hero rendering
  its top-right slot, and the page passing `variant="days"` (a fixture with weeks > 1); the parallel
  start in /api/attention; `limit=3`; the allowance read only with the form open; `refreshProfile()`
  refetching. Each gets a test, and each guard a mutant.

### Defer

- **The last-transactions empty state** is the old „Последните ви транзакции ще се показват тук.“,
  not the spec's „Все още няма транзакции“ + add (pre-existing; the slot's first-transaction prompt
  covers a person with none). For 17-9 (Transactions).

### Dismissed (with the reason)

- Dismissing the slot's item leaves the slot empty until a later visit: the spec (section 4) says
  the next one shows on a later visit.
- A card's own focus refetch makes a second request on focus: only on focus, not on load (the
  measured case), and it keeps the card's actions current.
- Screen readers hear the weeks with the home streak: the complete summary is deliberate; the
  request was about what the eye reads as one count.
- The toasts' announcement: Chakra's own `role="status"` wrapper, unchanged by this PR.
- „Всички“ ambiguous: it sits under the „Последни транзакции“ heading; the approved text.
- Unapproved texts claimed for hub.tile.\* and home.recent.all: approved in spec section 9.
- `ui-audit-look.mjs` exports unused: `home-look.mjs` (in the PR, excluded from the reviewed diff)
  uses them.
- The budgets look's „Към бюджетите“ check depends on its seed: it seeds an over budget on purpose.

## The fixes (after the triage above)

S-P1 to S-P12, S-P14 and S-P15 done as triaged. Changed from the triage: **S-P3**: with amounts
waiting, the slot shows nothing (not "skips the budget step"): a feature introduction could be
the wrong item. **S-P13 not changed, on second thought**: wrapping would put the amounts under any
long name, breaking the one-line rule Niki set; the name is shortened first, and five-digit
amounts („12 345,67 € от 10 000,00 €“) need about 230 px of the ~270 px a 360 px card has. And a
note on the toasts' announcement: the review's S3 test run showed Chakra's toast areas are
permanent `aria-live="polite"` regions (`#chakra-toast-manager-*`), so a toast IS announced.

Mutants after the fixes (`mutmulti.py`, copies restored; 12 suites):

```
### CONTROL
     Test Suites: 12 passed, 12 total
     Tests:       147 passed, 147 total
### S1 slot: a saved answer decides (fresh guard off)
     ● AttentionSlot › a saved answer from an earlier visit is not shown or written: only this visit's answer
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S2 slot: written once per key (no re-write)
     ● AttentionSlot › a newer answer for the same item is written into the card again
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S3 slot: waiting amounts ignored
     Test Suites: 12 passed, 12 total
     Tests:       147 passed, 147 total
### S4 slot: near-limit budgets dropped
     ● AttentionSlot › 5. a budget NEAR its limit (warning) also comes before a feature introduction
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S5 route: null count read as zero
     ● GET /api/attention › 500 when the count comes back empty (no count is not zero: never the first-transaction prompt)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S6 route: feature state waits for the preferences
     ● GET /api/attention › the notices, the count and the feature state start before the preferences answer
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S7 tile: waiting amounts ignored
     ● HomeTiles › Бюджети: amounts waiting for conversion: how many wait, never a guessed status
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S8 tile: failed budgets read silent
     ● HomeTiles › a failed read says so, never an empty tile (principle 4)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S9 /budgets: always 'budgets failed'
     ● /budgets › a failed category list keeps the budgets shown and offers Retry for it
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S10 profile: non-JSON cached as null
     ● an answer that is not JSON is an error, never a cached empty profile (euro by default)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S11 profile: every reader refetches
     ● MUST-FIND: refreshProfile() refetches once, and every reader shows the new answer
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S12 insights tile: 8-day window
     ● HomeTiles › Анализи: the count of the last 7 days; „Няма нови“ for none
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S13 home: full streak (weeks)
     ● the slim home (17-6) › holds the five blocks, the streak in the hero top row, and nothing that left
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S14 hero: top-right slot not rendered
     ● BalanceFlowHero period selector › renders what the page puts in its top row, beside the greeting (17-6: the streak)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S15 recent: back to 5
     ● RecentTransactions › asks for the last 3 transactions (17-6: the slim home shows 3, then „Всички“)
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S16 form: allowance read while closed
     ● the transaction form passes whether it is open
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S17 after a transaction: gate off
     ● after a transaction (17-6) › gamification false: the slot and the tiles refresh; the score and comeback only when on
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S18 theme: no lift for bottom toasts
     ● useAchievementToast — gamification gate › the theme lifts the bottom toast area above the navigation bar, on a phone only
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S19 topic: parts without the pending gate
     ● amounts still waiting for conversion: no value, never a partial figure › categories
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       1 failed, 146 passed, 147 total
### S20 route: since accepts a bare date
     ● Insights API Integration Tests (AC-10.9.5) › GET /api/insights — fetch with filters › since="2026-12-18" (not an instant) is ignored, never guessed
     ● Insights API Integration Tests (AC-10.9.5) › GET /api/insights — fetch with filters › since="2026-12-18T00:00:00Z' or 1=1" (not an instant) is ignor
     Test Suites: 1 failed, 11 passed, 12 total
     Tests:       2 failed, 145 passed, 147 total
```

S3 survived the first run: its test checked "nothing shows" 50 ms after the request, too early to
mean anything. Rewritten with a control (the same answer, amounts converted, shows the
introduction); then:

```
### S3 slot: waiting amounts ignored (again)
     ● AttentionSlot › amounts still waiting for conversion: no budget item and no introduction (not known)
     Tests:       1 failed, 12 passed, 13 total
```

The screenshots and load numbers above were taken at 3f3f969, before these fixes; none of them
changes the home page's layout or what it requests on load.

## Verify

`npm run verify` (worktree, at the review's fixes): lint `files linted: 875   errors: 0   warnings: 0
(max 0)`, `All matched files use Prettier code style!`, and

```
Test Suites: 1 failed, 37 skipped, 370 passed, 371 of 408 total
Tests:       2 failed, 273 skipped, 4729 passed, 5004 total
```

The one failing suite was `pushText.icu.test.ts`: its stored copy held #207's interim push text.
Updated to Niki's approved wording (the diff is exactly „Вижте я/ги в „Бюджети““ and its English,
one and two badges); the suite then: `Tests:       4 passed, 4 total`.

## The accessibility gate (2027-01-01)

CI's first run failed with two lines, `GATE /dashboard (more) [desktop] did not open` and the same
for mobile: the audit still opened "Покажи още", which this story removed; no page had a finding. The
opened home state is now the transaction form, through the installed app's own shortcut
(`/dashboard?action=add-transaction`), so the shortcut is also proved in a real browser. Local run as
CI does it (a production build, `AUDIT_GATE=1`): `accessibility gate: 42 routes, 0 failure(s)`.
