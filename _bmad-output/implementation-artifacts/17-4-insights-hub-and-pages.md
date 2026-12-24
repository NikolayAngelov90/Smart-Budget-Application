# Story 17-4: The Анализи hub and its pages

Status: review (draft PR: the drafted texts and three decisions wait for Niki)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, the Анализи
hub; the 17-4 row; section 7; D4). Niki: "move the components, don't rewrite them".

## Scope

- [x] `/insights` is the hub: the 3 newest insights (each to the feed), then eleven topics in
  four sections (Този месец, Във времето, Планове, Обзор), each with one live value or when it
  will appear (D4). On a phone HubRows, the value on its own line under the title; on desktop a
  grid of HubTiles. 1.4 screens on a phone (the spec's target: about 1.5).
- [x] `/insights/all`: the full feed (filters, search, hidden, pages, refresh), as /insights was;
  old `/insights?type=` and `?page=` links redirect there (next.config.ts).
- [x] Eleven topic pages, each the existing component moved into a SubPageShell (back to
  Анализи): categories, forecast, month-over-month, heatmap, trends, projections, seasonal,
  values (with the plan editor, moved from Settings), recovery, subscriptions (moved from the
  feed), digest. A topic with no data says when it will appear instead of an empty page.
- [x] Links: the weekly digest push opens /insights/digest; the feature introductions open
  their pages; the coach's "all insights" opens /insights/all.
- [x] `deepLinks.test.ts` (spec section 7): every link into the app, collected from the code.
- [x] The route-map contract and the audit's routes updated.

## Decisions taken in the build (for Niki to see)

- **The dashboard keeps its blocks until 17-6.** D3 makes 17-6 "the first story that changes
  what the home page loads", and every PR that touches home is re-measured against the
  production baseline. So the topic components are on their pages AND on the dashboard for
  now; the contract lists both routes, marked until 17-6.
- **The hub's live values follow the degradation policy:** a figure with amounts still waiting
  for conversion shows no value (never a partial sum); unknowable is not zero; subscriptions
  are totalled only when they share one currency.
- **Definitions** (the approved texts did not fix them): the trends change is the last 3 months'
  expenses against the 3 before; the heatmap's day is the weekday of this month's costliest day;
  the forecast and the yearly forecast are the sums of the per-category projections; the
  seasonal month is the upcoming month with the highest prediction.
- **The back link of a topic page reads "Анализи"** (its accessible name the same, so it matches
  what it shows); there is no approved "Обратно към Анализи" text.

## Texts that do not exist yet (Niki's approval needed; until then the title alone)

| Where | State | Draft English | Draft Bulgarian |
|---|---|---|---|
| hub: Ценности | a plan exists | "{value}: {percent} of expenses" | „{value}: {percent} от разходите“ |
| page and hub: План за възстановяване | no plan, nothing overspent | "Not needed: no category is over its usual" | „Не е нужен: няма категория над обичайното“ |
| page and hub: Абонаменти | none detected | "No recurring payments found yet" | „Още не са открити повтарящи се плащания“ |
| page and hub: Седмичен обзор | no digest yet | "The first digest comes on Monday" | „Първият обзор идва в понеделник“ |

Also: Settings → Персонализация's summary still says „Функции, ценности и постижения“; the values
editor moved here, and the achievements move in 17-5, so the summary needs a new text with 17-5.

## Found while building it

- **The installed app's "add a transaction" shortcut has never opened the form.** It links to
  `/dashboard?action=add-transaction`, and no code has ever read `action` (since story 8.5); the
  inventory said the opposite. Recorded in deepLinks.test.ts as a known exception with its
  reason; a small fix for Niki to schedule (it touches the home page, so with 17-6 or on its own).

## Evidence (after the review)

- Screenshots: `AI-First-Development\epic-17\17-4-screens\` (28): the hub before/after and
  Personalization before/after, mobile and desktop; all 12 new pages (the feed and the eleven
  topics), mobile and desktop.
- Local audit of the hub and all 12 pages: 0 axe findings; no phone target under 44 px; the hub
  1.4 screens on a phone (the seeded audit person: a year of data).
- What the hub loads (a cold load, local dev server, which doubles requests in Strict Mode):
  `/insights` 31 API calls to 15 routes; `/insights/all` (the old /insights) 7 calls to 4. The hub
  is heavier than the old insights page: it reads the eleven topics' data, the same endpoints
  the dashboard reads today (the home page loses them in 17-6).
- Mutants after the review: the gate ignored, month-over-month counting waiting amounts, money in
  the default currency, recovery saying nothing, the page ignoring the state message, heatmap
  dropped from the hub: each red on its own test; control `Tests:       146 passed, 146 total`.

## Review Findings (2026-12-23; blind hunter, edge case hunter, verification gap, acceptance auditor)

Triage written before any fix. Severity is mine, after reading the code.

### Decision needed (Niki)

- [ ] [Review][Decision] **Locked features on the hub.** Heatmap (30 transactions), yearly forecast
  (14 active days) and subscriptions (50 transactions) are hidden by progressive disclosure
  (15-7) until they unlock. The hub showed them with values, and their pages were blank (the
  components return nothing while locked). Built now: a locked topic is greyed with when it
  unlocks (D4), using a drafted condition "{count} transactions"; the alternative is to keep
  locked topics off the hub entirely, as the dashboard did. HIGH.
- [ ] [Review][Decision] **The drafted texts** (the PR stays a draft until they are approved or
  changed): the transactions condition; values with a plan; recovery with nothing overspent;
  no subscriptions found; no digest yet; the Personalization summary without "ценности".
- [ ] [Review][Decision] **The topic blocks on two routes until 17-6** (the contract's "exactly
  one route" relaxed for 10 blocks, because D3 keeps 17-4 off the home page). MEDIUM.

### Patch

- [x] [Review][Patch] Topic hooks read the feature gate (`isUnlocked`) and give a locked topic a
  not-yet state (all four layers). HIGH.
- [x] [Review][Patch] No blank page: recovery with nothing overspent, no subscriptions, no digest
  get a state message on the hub and the page (drafted texts). HIGH.
- [x] [Review][Patch] Values: a plan shows its top value and share (drafted text).
- [x] [Review][Patch] The policy rule (amounts waiting → no value) also for month-over-month and
  categories' not-yet (all its expenses waiting is not "no expenses"); tests for every hook that
  applies it, not only the forecast (verification, edge).
- [x] [Review][Patch] Money without a known currency is no value, not the default currency (blind).
- [x] [Review][Patch] Trends: the current, unfinished month left out; an earlier window with an
  empty month gives no value (blind, edge).
- [x] [Review][Patch] Heatmap: the costliest WEEKDAY of the month (totals by weekday), which is
  what "Най-скъп ден: сряда" says, not the weekday of one date (blind).
- [x] [Review][Patch] Seasonal: only a month with a prediction above 0 (edge, verification).
- [x] [Review][Patch] Digest: no value when the change is not a number (blind).
- [x] [Review][Patch] The latest insights: a failed fetch says so (insights.failedToLoad), never
  "no insights yet"; 3 skeleton rows for 3 rows (blind, edge, acceptance).
- [x] [Review][Patch] Old feed links with ?search= or ?dismissed= redirect to /insights/all too
  (blind, edge).
- [x] [Review][Patch] routeMap's topic reachability reads only the SECTIONS literal (blind, edge,
  verification).
- [x] [Review][Patch] deepLinks: double quotes too; the drill-down's startDate/endDate; a known
  exception's page must exist (blind, edge, acceptance).
- [x] [Review][Patch] Tests: the hub page renders every section as rows and tiles, the latest
  insights and their link; InsightsPageContent embedded has one H1 and no subscriptions block;
  weekly and 'kept' subscriptions; the AIBudgetCoach test expects /insights/all (verify caught
  it).
- [x] [Review][Patch] The inventory updated for 17-4 (insights, values editor, links, the broken
  shortcut) (acceptance).
- [x] [Review][Patch] Screenshots of the five topic pages not shot; the hub's API calls measured
  (acceptance).
- [x] [Review][Patch] The broken install shortcut on the board (deferred-work.md) (blind).

### Defer

- [x] [Review][Defer] The installed app's "add a transaction" shortcut never opened the form
  (since story 8.5): a small fix on the home page; for Niki to schedule.
- [x] [Review][Defer] Subscriptions and the simulator linking to each other (section 5): with 17-8,
  which gives the simulator its tab.
- [x] [Review][Defer] Insight analytics now count views of the feed (/insights/all) only, not of
  the hub: whether the hub should count as an insights view is an analytics decision.

### Dismissed (with reasons)

- "0 категории се промениха": a known zero, not an unknowable one; the API already keeps only
  changes above 20%.
- The latest-insight rows all open the feed: the feed has no per-insight address to open.
- Recovery "Ден 30 от 30" and the 30: a plan is 30 days by design, and the text was approved so.
- Topic titles in two namespaces, "Seasons" vs „Сезонност“, „Създай план“ next to the formal
  register, two decimals in the forecast: approved texts and the app's currency format.
- The coach's link target changed on the dashboard: a link, not what the home page loads.
- The 17-3 components' value font and two-line tile titles: no value is shown on the Settings or
  Household hubs and no tile is used there yet, so nothing there changes on screen.
- The redirect regex depends on next.config.ts's layout: it tolerates whitespace; a reformat
  that broke it would fail loudly, not pass.
