# Epic 17 (continued): one topic per page

**Status: APPROVED by Niki (2026-12-23): the structure, the wireframes and the 55 texts, with
the changes in section 8.** D1–D4 and section 2's departures were accepted on 2026-12-23.
17-2 is done (#190). Build in the order of section 6, from 17-3; 17-6 waits for the production
baseline.

**Epic 17 — Information Architecture** started in August with 17-1 (the household became a
hub with four sub-pages, the way 16.8 did it for Settings). This spec carries it through the
whole app: Niki's pick of 2026-12-23. Stories 17-2 onwards.

Inputs:

- The audit: `ui-audit-2026-12.md` (accepted by Niki, 2026-12-23).
- The contract: `ui-audit-2026-12-inventory.md`. Every block on every page, what it does,
  where its data comes from. Nothing in it may be lost.
- The screenshots: `AI-First-Development\epic-17\ui-audit-2026-12-screens.zip` (49 images, not in git).
- The wireframes: `epic-17-wireframes.html` (built by `epic-17-wireframes.py`, rendered by
  `epic-17-wireframes-render.cjs`), also as PNGs in `AI-First-Development\epic-17\wireframes\`. The new texts alone: `epic-17\epic-17-new-texts.md` (and `.csv`).

## 1. Principles (cite them in every story)

1. **Summary first, details on demand.** Nothing is removed; every detail is ONE tap away.
   (Nielsen Norman Group, "Progressive Disclosure": show the few most important options, keep
   the rest a step away; more than two levels of disclosure hurts.)
2. **One primary action per screen.** The main thing you come to do is the most prominent
   control; the rest is secondary or in a menu.
3. **Hub and spoke.** Each main section is a hub of tiles; each topic is its own page with a
   back link (SubPageShell). The bottom bar keeps 3 to 5 destinations; desktop keeps the
   sidebar (Material 3 navigation guidance: a navigation bar for 3 to 5 top-level
   destinations, a rail or drawer on large screens).
4. **A tile is never an empty link.** It shows one live value, so the hub answers a glance
   without a tap ("Прогноза: ~1240 € до края на месеца").
5. **Plain language over jargon; calm, not alarming.** One sentence, no exclamation marks,
   numbers formatted by code.
6. **Restraint.** It is easier to add a block people ask for than to remove one.
7. **A topic and its controls live together** (added from the audit, finding A9): what you
   see and what you change about it are on the same page.

## 2. Where this departs from Niki's starting proposal, and why

| Proposal                                                                        | Spec                                                                                                                                                                                                                                                  | Why                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Streak moves into the header                                                    | Streak moves into the **hero's top row**, next to the greeting                                                                                                                                                                                        | The header is on every page; the streak is a home fact. Same space saving, no new header logic on 25 routes                                                                                                              |
| Attention order: notice > first transaction > comeback > budget > feature intro | **notice > first transaction > welcome back > comeback > budget > feature intro**                                                                                                                                                                     | The list had no place for the welcome-back summary (ReengagementSummary). It belongs right after the first-transaction prompt: it only appears after 14+ days away, and a comeback challenge starts from the same return |
| Tiles: Категории, Бюджети, Прогноза, Анализи                                    | Same four                                                                                                                                                                                                                                             | —                                                                                                                                                                                                                        |
| The Бюджети tile (score + budgets near their limit)                             | It needs a page to open: a new **/budgets** (score with its breakdown, every budget with its progress AND its editor, the comeback challenge). The budget editor moves there from the category cards, which keep a one-line progress that links to it | Principle 7: budgets are seen on the home page and edited on /categories today. **Decision for Niki** (D1)                                                                                                               |
| Анализи = the feed plus one tile per analysis                                   | The hub shows **the tiles, grouped in four short sections, and the 3 newest analyses**; the full feed with its filters moves to **/insights/all**, and the subscription list to its own page                                                          | 11 tiles plus a full feed with filters is again a long page. Grouping keeps each section to 1 to 4 tiles                                                                                                                 |
| Each analysis page is the existing component, moved                             | Yes, with one exception: the **values page also holds the values-plan editor** (from Settings → Персонализация)                                                                                                                                       | Principle 7, the pair found in the audit                                                                                                                                                                                 |
| The household hub summary: name, members, this month's shared total             | Same, and the summary's text no longer says "member" to an admin                                                                                                                                                                                      | Audit A8                                                                                                                                                                                                                 |
| Goals, wishlist, what-if: pages or tabs                                         | **Route-based tabs**: /goals, /goals/wishlist, /goals/what-if, one tab bar                                                                                                                                                                            | Three siblings of one topic; tabs keep them one tap apart and each URL still opens its own page                                                                                                                          |

## 3. The routes

Every route: its one primary action, the live value its tile shows, and its empty and
loading states. "Data" names what the page already loads; no tile adds a heavy query.

### Табло (home): at most 5 blocks

| #   | Block                                                                                                             | Primary action / tile value                                                                                                                                                                                                               | Empty                                                             | Loading                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | Hero (BalanceFlowHero): what is left this month, the period switch, one plain sentence; the streak in its top row | the period switch                                                                                                                                                                                                                         | "Добавете първата си транзакция" (the hero already handles 0)     | the hero's skeleton                                                    |
| 2   | **One attention slot** (section 4)                                                                                | the item's own action                                                                                                                                                                                                                     | nothing at all                                                    | nothing (no skeleton: the slot appears or not)                         |
| 3   | Four tiles (HubTile)                                                                                              | **Категории:** the top category this month and its amount ("Храна · 240 €"). **Бюджети:** "1 над бюджета" or "Всички в рамките", plus the score when gamification is on. **Прогноза:** "~1240 € до края на месеца". **Анализи:** "3 нови" | each tile says when it will have a value ("След първите разходи") | each tile's value is a skeleton line; the tile itself is there at once |
| 4   | The last 3 transactions → "Всички"                                                                                | —                                                                                                                                                                                                                                         | "Все още няма транзакции" + add                                   | 3 skeleton rows                                                        |
| —   | + Добави (bottom bar, desktop header)                                                                             | **the primary action of the whole app**                                                                                                                                                                                                   | —                                                                 | —                                                                      |

Everything that leaves the home page and where it goes: AIBudgetCoach → the Анализи hub
("Последни анализи"); CategorySpendingChart → /insights/categories; SpendingTrendsChart →
/insights/trends; MonthOverMonth → /insights/month-over-month; BudgetScoreRing and
BudgetHealthCard → /budgets; the seven "Поглед напред" blocks → one page each (below).

**Data on load** (the baseline: 15 distinct API routes locally): stats, ONE new
`/api/attention` (it decides the slot on the server, replacing four calls: notices,
feature-disclosure, reengagement, comeback), streaks, budgets, score (only when gamification
is on), spending-by-category, budget-forecast, insights (count only), transactions (3),
profile. The transaction form stops loading the allowance until it is opened. **Target: at
most 10 distinct routes on load, and no more requests than the production baseline.**

### Анализи (/insights): a hub

| Section     | Tile → page                                                                                                  | Live value                     | Appears                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------- |
| —           | "Последни анализи": the 3 newest → **/insights/all** (the full feed: filters, search, hidden, page, refresh) | —                              | always; empty: "Анализите се появяват, когато има достатъчно разходи" |
| Този месец  | Категории → /insights/categories (donut, drill-down to transactions)                                         | "Храна · 240 €"                | always                                                                |
|             | Прогноза → /insights/forecast (BudgetForecast)                                                               | "~1240 € до края на месеца"    | spending this month                                                   |
|             | Месец спрямо месец → /insights/month-over-month                                                              | "2 категории се промениха"     | changes exist                                                         |
|             | Топлинна карта → /insights/heatmap                                                                           | "Най-скъп ден: сряда"          | 7+ days of data                                                       |
| Във времето | Тенденции → /insights/trends (SpendingTrendsChart)                                                           | "Разходи: −3% за 3 месеца"     | always                                                                |
|             | Годишна прогноза → /insights/projections                                                                     | "~15 700 € за година"          | 1+ full month                                                         |
|             | Сезонност → /insights/seasonal                                                                               | "Най-скъп месец: януари"       | 6+ months                                                             |
| Планове     | Ценности → /insights/values (ValuesSpendingCard + the plan editor)                                           | "Здраве: 0% от разходите"      | always (empty: "Подредете ценностите си")                             |
|             | План за възстановяване → /insights/recovery                                                                  | "Ден 4 от 30" or "Създай план" | a plan or overspending                                                |
|             | Абонаменти → /insights/subscriptions (SubscriptionGraveyard)                                                 | "1 активен · 15 €/месец"       | a subscription detected                                               |
| Обзор       | Седмичен обзор → /insights/digest                                                                            | "312 € миналата седмица, +16%" | a digest exists                                                       |

**On a phone the eleven topics are HubRows** (title, a short description, the live value at the right): about 1.5 screens with the latest analyses above them (measured on the wireframe). Two-column tiles made the hub itself 2.8 screens in the wireframe, the very problem this epic removes. **On desktop they are a grid of HubTiles.** Same component data, two layouts.

A tile whose topic has no data yet is NOT hidden: it shows when it will appear ("След 7 дни
данни"), greyed, still a link to a page that says the same. Principle 4: never an empty
link, and the person learns the feature exists.

Each page: the existing component, moved, inside SubPageShell (title, back to Анализи). Its
primary action is its own (the recovery page: create the plan; values: edit the plan; the
rest are read-only).

### /budgets: Бюджети (new, D1)

The score (BudgetScoreRing with its breakdown), every budget most urgent first with its
progress and its editor, the comeback challenge when active, and the achievements list (from
Settings → Персонализация, D2). Primary action: **Задай бюджет**. Reached from the Бюджети
tile and the sidebar (until 17-12 also the "Още" sheet).

### Домакинство (/household): hub

A small summary (name, your role, members, this month's shared total), then five HubRows:
**Разходи и анализи** (new /household/spending: CombinedSpendingCard + HouseholdInsightsCard),
Членове и покани, Споделяне и прозрачност, Джобни и вноски, Общи цели. Primary action: none
on the hub; each row says what is inside with one live value ("2 члена", "Джобни: 150 €").
**Разходи и анализи has no value** (the summary above already shows the month's shared total).
**On a phone the rows have no description** (they would not fit on one line); on desktop they
keep it (Niki, 2026-12-23).
The not-in-a-household state is unchanged (create, accept an invitation).

### Цели (/goals): three tabs

| Tab                        | Primary action                                               | Empty                             |
| -------------------------- | ------------------------------------------------------------ | --------------------------------- |
| Цели (/goals)              | Нова цел                                                     | "Все още нямате цели" + Нова цел  |
| Желания (/goals/wishlist)  | **Добави желание** (the form opens on it; closed by default) | "Списъкът с желания е празен"     |
| Какво ако (/goals/what-if) | none: it is a simulator; "Нулирай" stays secondary           | "Нужна е поне един месец история" |

### Транзакции

- **Primary actions: search (always visible) and add** (the + on mobile, a button on desktop).
- Filters: one button opens the panel (as now); active filters as chips.
- **Export CSV moves into an overflow menu** ("Още действия").
- **One continuous list** (Niki, 2026-12-23), not a card per day: a **slim sticky day header**
  (24 px) and one row per transaction (48 px: dot, category, note under it, amount; still a
  44 px target). **The day's total shows only when the day has 2 or more transactions.**
  Target: 25 transactions in at most 2 screens on a phone (3.8 today). Measured on the
  wireframe (430 x 932), the list alone:

  | Month                              | Day headers | List    | Screens of 932 pt | Screens of the visible area (743 pt between the top bar and the navigation) |
  | ---------------------------------- | ----------- | ------- | ----------------- | --------------------------------------------------------------------------- |
  | Sparse: 25 transactions in 25 days | 25          | 1802 px | **1.93**          | 2.43 (20 transactions in 2 screens)                                         |
  | Dense: 25 transactions in 8 days   | 8           | 1394 px | **1.50**          | 1.88                                                                        |

  So the target holds by the 932 pt yardstick of Niki's estimate (a card per day was about 2.8).
  By the stricter yardstick, the visible area, a sparse month shows 20 transactions in 2 screens.

- Swipe to edit or delete, undo, pagination: unchanged.

### Категории

- The title on one line, **„Добави категория“ fully visible at 430 px** (an icon button with
  a name below `sm`, the full button above).
- Compact cards: colour dot, name, type, spent this month, and a one-line budget progress
  (→ /budgets, D1).
- **„Сподели“ moves into each card's menu** (Редактирай, Сподели / Спри споделяне, Изтрий),
  so it appears once per action, not as a big button on every card.

### Settings

Unchanged in structure (the model). Its rows become HubRows. Personalization loses the
values-plan editor (→ /insights/values) and the achievements list (→ /budgets, D2); the
switches stay.

### Navigation

**On a phone** (Niki, 2027-01-01, story 17-12; until then the bar had Анализи and an „Още“ sheet):
Табло, Транзакции, + Добави, Цели, Домакинство. Everything else opens from a page: Анализи and
Бюджети from the home tiles; Категории from /insights/categories („Управление на категории“) and
from Настройки; Настройки from the profile sheet at the top right. Adding a category or a goal is a
button on its own page. Nothing is more than 3 taps from home.

Табло is lit also on /insights, its pages and /budgets, which open from it; on /categories and
/settings nothing is lit. `aria-current` is only on the exact page. On a phone /insights and /budgets
have a way back to Табло, and /categories one to Настройки when opened from there, else to
/insights/categories (an installed app on an iPhone has no browser back button).

**On a desktop** the sidebar: Табло, Транзакции, Анализи, Категории, Бюджети, Цели, Домакинство;
Настройки at the foot. The same place has the same icon in both.

## 4. The attention slot

One block, one item, never several. The server (`/api/attention`) returns the single most
important item in this fixed order:

1. an account notice (AccountNoticesCard: all waiting notices, in one card)
2. the first-transaction prompt (0 transactions)
3. welcome back (ReengagementSummary: 14+ days away)
4. the active comeback challenge
5. a budget over or near its limit (the most urgent one; "Храна: 240 € от 200 €")
6. one feature introduction

**Nothing is lost by waiting.** Each item stays until it is resolved or dismissed, so the
next one shows on a later visit; and each also has a permanent home: notices → Настройки →
Акаунт (a new "Известия за акаунта" list); comeback → /budgets; a budget → /budgets; a feature
introduction → the feature's own page. Welcome back is transient by nature and lives only
here.

## 5. Topics split from their controls

| Topic                    | Seen on                             | Controlled on                          | Spec                                                                                                                             |
| ------------------------ | ----------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Values plan              | the dashboard card                  | Settings → Персонализация              | **together on /insights/values**                                                                                                 |
| Budgets                  | the dashboard card                  | each category card (/categories)       | **together on /budgets** (D1)                                                                                                    |
| Achievements             | toasts, the score on the dashboard  | the list in Settings → Персонализация  | **the list moves to /budgets**, the on/off switch stays in Settings (D2)                                                         |
| Subscriptions            | /insights (the list: keep, dismiss) | the what-if simulator (cancel toggles) | **kept apart on purpose**: the list marks what really happened, the simulator only tries "what if". Each page links to the other |
| Per-category sharing     | /household/sharing (the preset)     | the category itself (/categories)      | **kept as 17-1 decided**: visibility is edited where the category is; the sharing page links there                               |
| Recovery plan, allowance | —                                   | —                                      | already together                                                                                                                 |

## 6. Stories, one PR each

| Story                                                      | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Depends on                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **17-2 Accessibility first**                               | Labels on the five Transactions filters. Category badge text from the **WCAG relative-luminance formula against 4.5:1**, choosing ink or white per colour, tested on all 12 presets and the system colours (and the picker shows its text sample). Names on the progress bars. No disallowed ARIA attributes (the colour dots become `aria-hidden` with the name on the row). **One H1 per page**: the brand in the header is not a heading; /categories gets its H1. Touch targets ≥ 44 px (icon buttons to `md`, text links with padding). **Gate:** axe on every route, 0 critical and 0 serious, and it stays as a CI check (section 7) | nothing: independent of the IA           |
| 17-3 HubTile and HubRow                                    | Two shared components (icon, title, one live value or a description, link; loading and empty states; a real link with a name, ≥ 44 px, focus ring). Settings and Household use HubRow instead of their hand-built rows. **The route-map test** (section 7) lands here, generated from the inventory                                                                                                                                                                                                                                                                                                                                         | 17-2                                     |
| 17-4 The Анализи hub and its pages                         | The 11 pages, each the existing component moved into SubPageShell; /insights/all; values page with the plan editor; the hub with grouped tiles. Old links redirect (section 7)                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 17-3                                     |
| 17-5 /budgets                                              | Score, budgets with editor, comeback, achievements (D1, D2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 17-3                                     |
| 17-6 The slim home                                         | Hero (streak in its row), the attention slot with `/api/attention`, four tiles, last 3 transactions. Re-measured against the production baseline                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 17-4, 17-5                               |
| 17-7 The household hub and /household/spending             |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 17-3                                     |
| 17-12 The phone bottom bar (Niki, 2027-01-01; before 17-8) | Цели and Домакинство in the bar, Анализи and „Още“ out, the sheet removed; every place still reachable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 17-6, 17-7                               |
| 17-8 Goals in three tabs                                   | Wishlist form closed by default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 17-3                                     |
| 17-9 Transactions                                          | Search + add primary, export in a menu, one continuous list with slim sticky day headers (a total only for days with 2 or more)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 17-2                                     |
| 17-10 Categories                                           | The menu with Сподели, compact cards, the add button visible                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 17-5 (the budget line links to /budgets) |

## 7. Rules for every PR

- **Nothing lost, as a mechanism:** `routeMap.test.ts` lists every feature block from the
  inventory, renders each route, and asserts each block is rendered by exactly one route and
  that each route is reachable from its hub. A block that disappears fails it.
  **It earned its place before the first page moved** (Niki, 2026-12-23): building it in 17-3
  found that the inactivity logout had not been rendered anywhere since story 5-1
  (2025-11-24), over a year, while the inventory and everyone still counted it as a feature.
  Niki decided to delete the unused code rather than bring it back; a shared or lost device is
  signed out from Settings → Security (revoke device access, whose click path now has a test).
- **Links into the app keep working** (push, account notices, the feature-disclosure
  catalog, the PWA shortcuts, the quick adds (nothing links to them since 17-12, they still open), chart drill-downs, insight filters, old
  URLs). `deepLinks.test.ts` lists them all from the inventory; each still lands, or
  redirects (`next.config.ts` redirects for moved pages; `/dashboard?action=add-transaction`
  keeps opening the form; pushes that pointed at a dashboard section point at its new page).
- **No home heavier than the baseline.** Each PR that touches the home page re-measures
  requests, API calls and time to interactive on a mobile profile, and reports them against
  the production baseline.
- **The production baseline comes first** (Niki, 2026-12-23): measured read-only on the live
  site once Niki signs the QA account into the Playwright browser (he types the credentials
  in that window himself). It must exist before **17-6** merges, the first story that
  changes what the home page loads (D3); if it does not, 17-6 is held.
  **Measured 2026-12-23** (`epic-17-production-baseline-2026-12-23.json`): the QA account,
  confirmed by exact email first (`scripts/qa-account.mjs`); 6 cold loads per profile, median
  and range:

  | Profile            | Requests   | API calls (15 routes) | Load               | Usable (H1, no skeleton) | Network quiet       |
  | ------------------ | ---------- | --------------------- | ------------------ | ------------------------ | ------------------- |
  | Phone 430 x 932    | 63 (63–63) | 17 (17–17)            | 1106 ms (784–1730) | **1935 ms (1406–3051)**  | 2600 ms (2059–3771) |
  | Desktop 1440 x 900 | 68 (68–68) | 18 (18–18)            | 959 ms (853–1307)  | **1846 ms (1527–2103)**  | 2501 ms (2161–2830) |

  **A light account:** 56 transactions, 11 default categories, 0 custom; a real user with more
  data, budgets, goals and a household loads more blocks and may take longer. No throttling (a
  home connection); 1 direct Supabase request; no writes (only Vercel's analytics beacons).
  17-6 compares its own measurement, the same way, with these numbers.

- **Accessibility:** tiles are links with names; focus order follows the visual order; touch
  targets ≥ 44 px; the iPhone safe areas stay correct (the August Dynamic Island modal bug
  must not return: checked on a real device for the PRs that change layout shells).
- **The axe gate** (from 17-2): a CI job builds the app against the local Supabase stack (as
  the RLS job already starts it), seeds the audit person (`ui-audit-look.mjs`'s seeding), and
  runs axe on every route at both sizes. 0 critical, 0 serious, or the PR fails. jsdom cannot
  compute contrast, so this needs a real browser.
- **Before/after screenshots**, Bulgarian, mobile and desktop, in the shared `epic-17` folder
  (`epic-17\<story>-screens\`); the PR body names them. The non-EUR
  browser check from the currency story keeps passing (its readers move with their blocks).
- **New texts only after Niki approves them**; the glossary test stays green.
- `npm run verify`, the RLS suite where touched, and the masked-failure detector, tally lines
  pasted.

## 8. Decisions (Niki, 2026-12-23)

- **D1** **/budgets is THE place to set budgets.** The budget editor moves there from the
  category cards; each card keeps a one-line progress that links to it.
- **D2** **The achievements list moves next to the score on /budgets.** The on/off switch
  stays in Settings.
- **D3** **17-2 does not wait for the production baseline.** Only the first story that
  changes what the home page loads (17-6) waits for it.
- **D4** **A topic with no data yet is shown greyed, with when it will appear.**
- **Section 2's departures are accepted:** the streak in the hero, "welcome back" in the
  attention order, /budgets, the full insights list on its own page, the values editor on
  the values page.

### Approved 2026-12-23, with these changes

- **The structure, the wireframes and the 55 texts are approved.** Changes:
  1. Transactions: one continuous list with slim day headers, a day total only with 2 or more
     transactions; both months measured (section 3, Транзакции).
  2. The household hub: "Разходи и анализи" shows no value; no descriptions on a phone.
  3. Percentages without a space: „45%“, as already approved, never „45 %“.
  4. Counts use the plural forms ("1 транзакция", never "1 транзакции").
  5. Texts: #12 „{count} дни с данни“; the section "Over time" / „Във времето“ (its row keeps
     "Trends" / „Тенденции“); #30 "Costliest month: {month}" / „Най-скъп месец: {month}“, like
     the heatmap's; #35 "Create a plan" / „Създай план“; #49 "Simulator" / „Симулатор“.
- **Badges: keep the shading** (17-2). No data migration, and no exemption in the gate.
- **The accessibility gate is not required yet.** It must run in under 10 minutes (it took 18
  on #190), then pass 5 PRs in a row with no flaky failure; then Niki makes it required.
  Until then, a red gate still means the PR is not ready.
- **Before/after screenshots go in the shared `epic-17` folder**, and the PR body names them.
- **The inactivity logout is deleted** (its dialog, timer, landing-page message and texts), not
  restored: the route-map contract found it unmounted since story 5-1. Revoke device access in
  Settings is what remains for a shared or lost device.

## 9. New texts (APPROVED by Niki 2026-12-23, with the changes in section 8)

All under the glossary (анализ, общ, желание, салдо, обзор; formal вие; names in „…“ in
sentences). Keys are proposals; numbers and money are formatted by code.

| Key                                  | English                                                                | Bulgarian                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| hub.tile.categories                  | Categories                                                             | Категории                                                                      |
| hub.tile.categoriesValue             | {category} · {amount}                                                  | {category} · {amount}                                                          |
| hub.tile.budgets                     | Budgets                                                                | Бюджети                                                                        |
| hub.tile.budgetsOver                 | {count, plural, one {# over budget} other {# over budget}}             | {count, plural, one {# над бюджета} other {# над бюджета}}                     |
| hub.tile.budgetsOk                   | All within budget                                                      | Всички в рамките на бюджета                                                    |
| hub.tile.forecast                    | Forecast                                                               | Прогноза                                                                       |
| hub.tile.forecastValue               | ~{amount} by the end of the month                                      | ~{amount} до края на месеца                                                    |
| hub.tile.insights                    | Insights                                                               | Анализи                                                                        |
| hub.tile.insightsNew                 | {count, plural, one {# new} other {# new}}                             | {count, plural, one {# нов} other {# нови}}                                    |
| hub.tile.notYet                      | Appears after {condition}                                              | Ще се появи след {condition}                                                   |
| hub.condition.firstSpending          | your first expenses                                                    | първите разходи                                                                |
| hub.condition.days                   | {count} days of data                                                   | {count} дни с данни                                                            |
| hub.condition.months                 | {count, plural, one {a full month} other {# full months}}              | {count, plural, one {един пълен месец} other {# пълни месеца}}                 |
| home.recent.all                      | All                                                                    | Всички                                                                         |
| insightsHub.recent                   | Latest insights                                                        | Последни анализи                                                               |
| insightsHub.all                      | All insights                                                           | Всички анализи                                                                 |
| insightsHub.sectionThisMonth         | This month                                                             | Този месец                                                                     |
| insightsHub.sectionOverTime          | Over time                                                              | Във времето                                                                    |
| insightsHub.sectionPlans             | Plans                                                                  | Планове                                                                        |
| insightsHub.sectionDigest            | Digest                                                                 | Обзор                                                                          |
| insightsHub.tile.monthOverMonth      | Month over month                                                       | Месец спрямо месец                                                             |
| insightsHub.tile.monthOverMonthValue | {count, plural, one {# category changed} other {# categories changed}} | {count, plural, one {# категория се промени} other {# категории се промениха}} |
| insightsHub.tile.heatmap             | Heatmap                                                                | Топлинна карта                                                                 |
| insightsHub.tile.heatmapValue        | Costliest day: {weekday}                                               | Най-скъп ден: {weekday}                                                        |
| insightsHub.tile.trends              | Trends                                                                 | Тенденции                                                                      |
| insightsHub.tile.trendsValue         | Expenses {change} over 3 months                                        | Разходи: {change} за 3 месеца                                                  |
| insightsHub.tile.projections         | Yearly forecast                                                        | Годишна прогноза                                                               |
| insightsHub.tile.projectionsValue    | ~{amount} a year                                                       | ~{amount} за година                                                            |
| insightsHub.tile.seasonal            | Seasons                                                                | Сезонност                                                                      |
| insightsHub.tile.seasonalValue       | Costliest month: {month}                                               | Най-скъп месец: {month}                                                        |
| insightsHub.tile.values              | Values                                                                 | Ценности                                                                       |
| insightsHub.tile.valuesEmpty         | Put your values in order                                               | Подредете ценностите си                                                        |
| insightsHub.tile.recovery            | Recovery plan                                                          | План за възстановяване                                                         |
| insightsHub.tile.recoveryDay         | Day {day} of 30                                                        | Ден {day} от 30                                                                |
| insightsHub.tile.recoveryAvailable   | Create a plan                                                          | Създай план                                                                    |
| insightsHub.tile.subscriptions       | Subscriptions                                                          | Абонаменти                                                                     |
| insightsHub.tile.subscriptionsValue  | {count, plural, one {# active} other {# active}} · {amount}/month      | {count, plural, one {# активен} other {# активни}} · {amount}/месец            |
| insightsHub.tile.digest              | Weekly digest                                                          | Седмичен обзор                                                                 |
| insightsHub.tile.digestValue         | {amount} last week, {change}                                           | {amount} миналата седмица, {change}                                            |
| budgets.title                        | Budgets                                                                | Бюджети                                                                        |
| budgets.setBudget                    | Set a budget                                                           | Задай бюджет                                                                   |
| household.row.spending               | Spending and insights                                                  | Разходи и анализи                                                              |
| household.row.membersValue           | {count, plural, one {# member} other {# members}}                      | {count, plural, one {# член} other {# члена}}                                  |
| household.summary.admin              | You are the admin of this household                                    | Вие сте администратор на това домакинство                                      |
| household.summary.member             | You are a member of this household                                     | Вие сте член на това домакинство                                               |
| goals.tab.goals                      | Goals                                                                  | Цели                                                                           |
| goals.tab.wishlist                   | Wishes                                                                 | Желания                                                                        |
| goals.tab.whatIf                     | Simulator                                                              | Симулатор                                                                      |
| goals.addWish                        | Add a wish                                                             | Добави желание                                                                 |
| transactions.moreActions             | More actions                                                           | Още действия                                                                   |
| transactions.dayTotal                | {count, plural, one {# transaction} other {# transactions}} · {amount} | {count, plural, one {# транзакция} other {# транзакции}} · {amount}            |
| categories.menu                      | Category actions                                                       | Действия за категорията                                                        |
| settings.accountNotices              | Account notices                                                        | Известия за акаунта                                                            |
| nav.budgets                          | Budgets                                                                | Бюджети                                                                        |

Existing texts that move with their blocks keep their wording (nothing re-approved).
`household.row.spendingValue` ("{amount} this month") was dropped with change 2: the row shows
no value. 54 texts remain.
