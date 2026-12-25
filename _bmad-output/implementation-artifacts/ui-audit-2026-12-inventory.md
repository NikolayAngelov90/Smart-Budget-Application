# UI audit, December 2026: the feature inventory

**The contract for the "one topic per page" epic.** Every block on every page, with what it
shows, what it lets you do, where its data comes from, and when it appears. The redesign
may move any of these, and it may lose none: the route-map test (`src/__tests__/routeMap.test.ts`,
from 17-3) is generated from this list, and a block missing from it fails.

Read from `main` at db4c898 (2026-12-23). "Data" names the API route the block's hook calls.
"Appears" is the block's own condition; a block with none is always rendered.

## Navigation (on every signed-in page)

| Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|
| BottomNav (mobile) | 4 tabs + centre button | Табло, Транзакции, Анализи, Още; **+ Добави** opens the transaction form | — | below `lg` |
| MoreSheet (from "Още") | Категории, Цели, Домакинство, Настройки | open each; inline **+** for a new category (`/categories?new=1`) and a new goal (`/goals?new=1`) | — | on "Още" |
| Sidebar (desktop) | Табло, Транзакции, Анализи, Категории, Цели, Домакинство; Настройки at the foot | open each; collapse/expand | — | from `lg` |
| Header | the brand, the account menu | open AccountSheet (→ Настройки, sign out) | profile | always |
| SubPageShell | a title and a back link | back to the hub | — | settings and household sub-pages |
| ~~Inactivity logout~~ | **deleted (2026-12-23, Niki's decision):** found by the route-map contract in 17-3, not rendered anywhere since story 5-1 (2025-11-24); its dialog, timer, landing-page message and texts were removed rather than brought back. A shared or lost device is signed out from Settings → Security (revoke device access) | — | — | — |
| PWAInstallPrompt | install the app | install / dismiss | — | an installable browser, not yet installed |

## /dashboard (433 lines, 22 blocks)

In render order. The last seven sit behind **Покажи още**.

| # | Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|---|
| 1 | BalanceFlowHero | the balance, income vs expenses as a flow bar, savings rate | switch the period (week/month/quarter/year) | `/api/dashboard/stats` | always |
| 2 | StreakBadge | daily/weekly logging streak | — | `/api/streaks` | gamification on, a streak exists |
| 3 | ReengagementSummary | welcome back: typical month, subscriptions, goals, one next step | dismiss | `/api/reengagement` | back after 14+ days |
| 4 | FeatureIntroCard | one introduction to a feature just unlocked | open it / dismiss | `/api/feature-disclosure` | a threshold first crossed |
| 5 | AccountNoticesCard | what an account deletion or a removal changed for you | dismiss each | `/api/notices` | a notice is waiting |
| 6 | FirstTransactionPrompt | a call to add the first transaction | open the transaction form | dashboard stats | 0 transactions |
| 7 | ComebackChallengeCard (**17-5: also on /budgets, its permanent home; leaves home in 17-6**) | the active comeback challenge and its progress | dismiss | `/api/comeback` | a challenge is active, gamification on |
| 8 | BudgetScoreRing (**17-5: also on /budgets; leaves home in 17-6**) | score 0–100 and level; breakdown of 3 factors | open the breakdown | `/api/gamification/score` | gamification on, a score exists |
| 9 | BudgetHealthCard (**17-5: also on /budgets, with each budget's editor; leaves home in 17-6**) | budgets most urgent first (over/near/ok), T10 | link to manage budgets (**/budgets since 17-5**; was /categories) | `/api/budgets` | at least one budget |
| 10 | AIBudgetCoach | the top AI insights | open, dismiss; → all insights | `/api/insights` | always (empty: "keep tracking") |
| 11 | CategorySpendingChart | donut of spending by category, total, T10 | tap a slice → transactions filtered | `/api/dashboard/spending-by-category` | always |
| 12 | SpendingTrendsChart | income vs expenses, 6 months, table for screen readers | — | `/api/dashboard/trends` | always |
| 13 | RecentTransactions | the last 5 transactions | → all transactions | `/api/transactions?limit=5` | always |
| 14 | MonthOverMonth | categories that moved >20% vs last month | — | `/api/dashboard/month-over-month` | changes exist |
| 15 | ValuesSpendingCard | this month's spending by your values | — | `/api/values/spending` | behind "show more"; a values plan exists |
| 16 | SpendingHeatmap | a calendar of daily spending | previous/next month | `/api/heatmap` | behind "show more"; 7+ days of data |
| 17 | AnnualizedProjections | yearly projection per category, trend | — | `/api/dashboard/annualized-projections` | behind "show more"; 1+ full month |
| 18 | BudgetForecast | month-end projection per category, at risk / on track, T10 | — | `/api/dashboard/budget-forecast` | behind "show more"; spending this month |
| 19 | RecoveryPlan | the active 30-day plan with progress, or a call to make one; T10, T11 | create / end the plan | `/api/recovery-plan` | behind "show more"; overspent or a plan active |
| 20 | SeasonalAwareness | the next 6 months, seasonal highs | — | `/api/dashboard/seasonal` | behind "show more"; 6+ months of data |
| 21 | WeeklyDigestCard | last week's summary, top categories | — | `/api/user/digest` | behind "show more"; a digest exists |
| 22 | TransactionEntryModal (+ SmartNudge inside) | the add/edit form; a nudge after saving | add a transaction | `/api/transactions` | from the + button (`?action=add-transaction` does NOT open it: see the links table) |

Also on the page: pull to refresh (mobile), a refresh spinner. (The `?action=add-transaction` PWA shortcut lands here but opens nothing: found 2026-12-23.)

## /transactions (1231 lines)

| Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|
| Title + **Експорт CSV** | — | export the (filtered) list to CSV | the list | always |
| Offline banner | changes will sync | — | online status | offline |
| Filters panel | start/end date, category, type, currency, search | filter; clear all | URL params | toggled by **Филтри** |
| FilterBreadcrumbs | the active drill-down (category, month) | clear it | URL params | arrived from a chart |
| Transaction list | grouped by day (Днес, Вчера, dates), amount, converted amount | edit, delete (swipe on mobile, buttons on desktop), undo a delete | `/api/transactions` | always |
| Empty states | none yet / none match | add one / clear filters | — | as named |
| Delete confirmation, large-export modal | — | confirm / wait | — | on demand |
| TransactionEntryModal | the form | add/edit | `/api/transactions` | on demand |

## /categories (832 lines)

| Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|
| Title + **Добави категория** | — | open CategoryModal (`?new=1` too) | — | always |
| Tabs: Всички / Разходи / Приходи | category cards: colour, name, shared badge, spent this month, T10 | — | `/api/categories`, `/api/dashboard/spending-by-category` | always |
| Card actions | — | edit, delete (with reassign), share with / stop sharing with the household | `/api/categories/[id]` | own categories |
| ~~BudgetEditor (in each expense card)~~ (**17-5, D1: moved to /budgets**) | progress against the monthly limit, or "set budget" | set, change, remove a budget | `/api/budgets` | expense categories |
| CategoryBudgetLine (**17-5**) | one line: spent of the limit and its bar, or „Задай бюджет“ | a link to /budgets (`?set=<id>` without a budget) | `/api/budgets` | your own expense categories, once budgets are known |
| CategoryModal | name, type, colour, household sharing | create, edit | `/api/categories` | on demand |

## /budgets (17-5, new: D1, D2)

| Block | What it shows | Actions | Data | Appears when |
|---|---|---|---|---|
| SetBudgetButton | „Задай бюджет“, the primary action | choose an expense category without a budget, its monthly amount; `?set=<id>` opens it on that category | `/api/categories`, `/api/budgets` | always (disabled until both lists are known) |
| BudgetScoreRing | as on home | open the breakdown | `/api/gamification/score` | gamification on, a score exists |
| BudgetHealthCard, with BudgetEditor per budget | every budget most urgent first | change the amount, remove | `/api/budgets` | at least one budget |
| ComebackChallengeCard | as on home | dismiss | `/api/comeback` | a challenge is active, gamification on |
| AchievementsSection | every achievement, locked or with its date | — | `/api/achievements` | gamification on |

## /goals (124 lines)

| Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|
| Title + **Нова цел** | — | open GoalForm (`?new=1` too) | — | always |
| GoalCard (each) | progress, currency, deadline, milestone | contribute, edit, delete | `/api/goals` | per goal; empty state otherwise |
| WishlistSection | items with budget impact, history | add, mark bought, remove, restore | `/api/wishlist` | always |
| WhatIfSimulator | per-category reduction sliders, cancel-subscription toggles, goal-earlier badge | simulate (nothing saved) | `/api/what-if` | spending history exists |

## /insights (22 lines): since 17-4 the Анализи hub; this feed is /insights/all

| Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|
| Обнови анализите | — | regenerate the insights now | `/api/insights` | always |
| SubscriptionGraveyard („Абонаменти“ since 2026-12-24, was „Гробище на абонаменти“), nested in InsightsPageContent (**17-4: its own page, /insights/subscriptions**) | recurring payments found in the history, amount, frequency, state | expand, keep, remove (any status) with Undo, restore from a collapsed removed list | `/api/subscriptions` | a subscription detected |
| InsightsPageContent (AIInsightCard each) | the AI insight feed, newest first | filter by type, show hidden, search, page, dismiss, restore, expand a detail | `/api/insights` | always |

## /household (171 lines) and its four sub-pages

| Route | Block | Shows | Lets you do | Data | Appears |
|---|---|---|---|---|---|
| /household | HouseholdSummaryCard | the household's name, your role | — | `/api/households` | a member |
| /household | HouseholdInsightsCard | household insights (month vs month) | — | `/api/households/insights` | a member |
| /household | CombinedSpendingCard | shared spending per category this month, owner's currency, T10 | — | `/api/households/category-totals` | a member |
| /household | 4 link rows | Членове, Споделяне, Джобни и вноски, Общи цели | open each | — | a member |
| /household | HouseholdCreateCard (+ PendingInviteBanner) | create a household; pending invitations | create, accept, decline | `/api/households` | not a member |
| /household/members | HouseholdInvites, HouseholdMembers | invites, members | invite, revoke, remove a member, leave | `/api/households/*` | — |
| /household/sharing | TransparencyPresetCard | the transparency preset | change it (admin) | `/api/households/preset` | — |
| /household/money | AllowanceCard, ContributionSplitCard | your private allowance; contribution split | set the allowance, set your percentage | `/api/allowance`, `/api/households/contributions` | — |
| /household/goals | SharedGoalsCard | shared goals and who contributed | create, contribute | `/api/households/goals` | — |

## /settings (hub) and eight sub-pages

The model for the epic: a hub of rows, each to one sub-page inside SubPageShell.

| Route | Shows / lets you do |
|---|---|
| /settings | 8 rows + DangerZoneSection (delete the account, with ConfirmDeleteModal) |
| /settings/account | profile picture (upload), display name (edit), email (read-only), member since |
| /settings/appearance | theme: light, dark, system |
| /settings/preferences | base currency (with the conversion confirmation and the ECB rates line), date format, language |
| /settings/notifications | push on/off; per kind (nudges, milestones, digest, household, welcome back); quiet hours; test push; iOS and blocked help |
| /settings/personalization | gamification on/off; ~~ValuesPlanSection~~ (**17-4: moved to /insights/values**, next to what it shapes); ~~AchievementsSection~~ (**17-5, D2: moved to /budgets**, next to the score); feature disclosure (show all) |
| /settings/data | CSV and PDF export |
| /settings/security | active devices (sign one out), the privacy notice |
| /settings/about | version and links |

## Signed out and others

| Route | Shows / lets you do |
|---|---|
| / | landing / redirect; OnboardingModal for a new account |
| /login, /signup, /forgot-password, /reset-password, /verify-email | the auth flow |
| /join | accept a household invitation from its link |
| /analytics | the product analytics dashboard (insight engagement, exports, PWA installs, weekly active users); **not linked from anywhere in the app** (found 2026-12-23, 17-3): reached by typing the address |

## Links into the app (must keep landing correctly)

| From | Link |
|---|---|
| Push: spending nudge, welcome back, account notice | `/dashboard` |
| Push: weekly digest | `/insights/digest` (17-4; was `/insights`) |
| Push: achievement | `/budgets` (17-5; was `/settings/personalization`) |
| Push: removed from a household | `/settings` |
| Push: invitation, shared-goal milestone | `/household` |
| Push: test | `/settings/notifications` |
| Feature disclosure catalog | `/insights/heatmap`, `/insights/projections`, `/insights/subscriptions` (17-4; were `/dashboard`, `/insights`) |
| PWA shortcuts (manifest) | `/dashboard?action=add-transaction` (**does NOT open the form: nothing has read `action` since story 8.5; found 2026-12-23**), `/dashboard` |
| MoreSheet quick add | `/categories?new=1`, `/goals?new=1` |
| Chart drill-down | `/transactions?category=…&month=…` / `startDate`/`endDate` |
| Insights filters | `/insights/all?type=…&page=…` (17-4); old `/insights?type=` / `page=` / `search=` / `dismissed=` redirect there |
| Emails (Supabase Auth) | `{{ .ConfirmationURL }}` → the auth routes |
