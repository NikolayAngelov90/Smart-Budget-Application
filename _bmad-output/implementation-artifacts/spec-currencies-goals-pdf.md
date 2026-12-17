# Spec: currencies in goals and the PDF report

Status: INVESTIGATION DONE, waiting for Niki's answers. No code until he has answered.
Started 2026-12-17, Niki's pick after the silent-catch story.

---

## 1. How transactions handle currency today

| Thing | What it is |
|---|---|
| `transactions.currency` | The currency the money moved in (ISO code). It defaults to `EUR`. |
| `transactions.exchange_rate` | Fixed **at entry time**. "1 unit of the transaction's currency = rate × the user's preferred currency **at that moment**." It is `NULL` when the transaction is in the preferred currency. |
| A converted amount | **Not stored.** Every reader computes `amount × exchange_rate`. |
| Where the rate comes from | The entry form (`TransactionEntryModal`) fetches today's rate into the current `currency_format` and sends it. The server stores whatever the client sent (`body.exchange_rate`). |
| `currency_format` | The settings page says "preferred currency for all monetary displays". In practice it works as the **base currency**: every route that converts converts INTO it (`currencyConversion.ts`, and `docs/api-conventions.md`: "amounts are converted to the user's preferred currency"). Only EUR and USD are enabled; GBP is "coming soon". |

**A defect nobody has seen yet:** the stored rate does not record **which currency it converts into**. `convertToPreferred` always assumes it converts into the *current* `currency_format`.

Example: a user on EUR logs 100 USD at a rate of 0.92 (→ 92 EUR), then switches to GBP. Every total now counts that row as **92 GBP**, because a rate into EUR is being used as a rate into GBP.

Rows in the old base currency (rate `NULL`) are converted with a live rate at display time, which is at least honest. In production this has not happened yet: 0 users show evidence of a changed setting (section 3).

**Two smaller defects:**
- The server trusts a rate the client sends. Nothing checks it.
- The "Savings" expense a goal contribution creates is logged in the contributor's currency **with no rate**.

---

## 2. Every place that sums money across rows

"Converts" means it uses the stored rate, with a live rate as fallback (`currencyConversion.ts`). Even those inherit the defect in section 1 after a currency change.

| Place | What it sums | Correct? |
|---|---|---|
| `/api/dashboard/stats` | Month income / expense / balance | **converts** |
| `/api/dashboard/spending-by-category` | Spend per category | **converts** |
| `/api/budgets` | Spent against each budget | **converts** |
| `/api/wishlist` | Monthly surplus, category spend | **converts** |
| `/api/what-if` | Category spend for simulations | **converts** |
| CSV export | Per row: currency, rate, converted amount | **converts per row**. A foreign row with no rate shows its raw amount as "converted". |
| **PDF report** (`DataSection` → `exportMonthlyReportToPDF`) | Income, expenses, per category, top 5 | **RAW.** It sums mixed currencies and prints them as the user's currency (12 USD → "12,00 €"). |
| `/api/dashboard/trends` | Income / expense per month | **RAW** |
| `/api/dashboard/month-over-month` | Spend per category, this month vs last | **RAW** |
| `/api/dashboard/budget-forecast` | Projected month-end spend | **RAW** |
| `/api/dashboard/seasonal` | Seasonal averages | **RAW** |
| `/api/gamification/score` (`budgetScoreEngine`) | Adherence: spend against budgets | **RAW**. The budgets page converts, so the score and the budgets page can disagree. |
| `/api/values/spending` | Spend per value | **RAW** |
| `insightService` (AI insights) | Spend comparisons | **RAW** |
| `digestService` (weekly digest) | "You spent X this week" | **RAW** |
| `heatmapService` | Spend per day | **RAW** |
| `projectionsService` | Annualised projections | **RAW** |
| `recoveryPlanService` | Spend per category | **RAW** |
| `allowanceService` | Spent against the allowance. The allowance has its own `currency`. | **RAW** |
| SQL `household_category_period_totals` | Household spend per category, across members | **RAW**: mixes members' currencies |
| SQL `household_contributions` | Each member's share of the household | **RAW** |
| `subscriptionService` | Average charge per merchant | Mixes currencies only if one merchant charged in two |
| **goalService.addContribution** | `current_amount + contribution` | **RAW**: goals and contributions have no currency |
| **householdGoalService** | Shared goal total = `SUM(contributions)` | **RAW** |
| SQL `household_goal_breakdown` | Each member's contribution | **RAW** |
| **#103 trigger** `recompute_shared_goal_totals` | Shared goal total after a delete | **RAW**. Its invariant is `current_amount = SUM(goal_contributions.amount)`. |

**So it isn't 2 places, it's about 20.** Six convert. The rest sum raw numbers.

---

## 3. Production, counts only

Path: the Supabase CLI, `db query --linked`, inside `begin transaction read only; … commit;`. Query: scratchpad `currency-counts.sql`.

| Count | Value |
|---|---|
| Users, by `currency_format` | `{"EUR": 3}` |
| Transactions | 395: `{"EUR": 391, "USD": 4}` |
| Transactions whose currency differs from the owner's current setting | 4. All 4 have a stored rate. |
| Different currency and **no** rate | 0 |
| Rate set, but currency equals the owner's setting | 0 |
| Users with evidence of a changed setting | **0** (see below) |
| Goals / shared goals / contributions | **0 / 0 / 0** |
| Shared goals with contributors in different currencies | 0 |
| Allowances (and ones in another currency) | 1 (0) |

**How the data can tell a changed setting:** a `NULL` rate means "same as my currency then". So a foreign row with no rate, or a rate on a row in the current currency, proves a change. No user shows either.

**What this means:**
- **No goal data has to be converted.** Goals start in their new shape, so a migration has nothing to backfill.
- **The transaction defects have touched 4 rows**, and those 4 are converted correctly today.

---

## 4. Questions for Niki

### Q1. Is your currency setting a DISPLAY choice or your BASE currency?
- **Recommendation: base currency.** Every total is in it, and a transaction in another currency is converted into it at the rate of the day it was entered. That is what the converting routes already assume.
- **Cost:** changing the setting becomes a real action (Q2), not a cosmetic switch. The settings text changes too, so it needs a new Bulgarian string for your approval.
- **The alternative,** display only (convert everything at today's rate when shown), makes every past total move with the exchange rate. A month you closed at 1 000 € would read differently next week.

### Q2. What happens to existing totals when you change your currency?
- **Recommendation:** each transaction records which currency its rate converts into (a new column, `base_currency`). Totals then never silently reuse an old rate.
  - When you change from EUR to USD, rows already in USD count as they are.
  - Old EUR-based amounts convert into USD at the rate of the day of the change, **stored once** (a "re-base"). Totals stay stable afterwards.
- **Cost:** one migration (the 395 rows are backfilled with their owner's current currency, which the evidence says is correct for all of them). Also a re-base step when the setting changes, and the shared conversion helper learns about `base_currency`.
- **Cheaper alternative:** block the change once you have transactions. Simple, but it locks a person in.
- **Cheapest:** live rate at display for old rows. Honest, but past totals drift.

### Q3. Does a goal have ONE currency, fixed when it is created? For a shared goal, whose?
- **Recommendation: yes.** The goal's currency is set at creation, defaulting to the creator's base currency, and never changes. For a **shared goal it is the creator's** currency. Every member sees the target and the progress in it, and their own contributions also in their own currency.
- **Cost:** a `currency` column on `goals`, and the goal form shows (and lets you pick) the currency.
- **Alternative:** a household currency, a new household setting. More to build, and it raises the same "what if it changes" question one level up.

### Q4. Is a contribution converted at the moment it is made, or at display?
- **Recommendation: at the moment it is made, at that day's rate, stored.** Each contribution keeps the amount the person paid, in their currency, plus the rate and the amount **in the goal's currency**. The goal's total is the sum of the goal-currency amounts.
  - A shared goal then reaches 100% exactly once, whatever happens to rates later.
  - The #103 trigger keeps its invariant in the new unit: `current_amount = SUM(amount_in_goal_currency)`.
- **Cost:** three columns on `goal_contributions` and a rate lookup when currencies differ. If no rate is available, the contribution is **refused** with a clear message rather than guessed; it is core input, per the degradation policy. That needs one new message in both languages.
- **Alternative:** recalculate at display. Then progress moves with the market, and "reached 100%" can un-reach itself.

### Q5. What happens to your goals when you change your currency setting?
- **Recommendation: nothing.** A goal keeps its own currency, so its target and progress stay true. It is shown in the goal's currency, optionally with "≈ in your currency" at today's rate.
- **Cost:** none beyond Q3. The "≈" line is optional, and it is new text.

### Q6. The PDF: everything in your base currency, with the currencies listed?
- **Recommendation: yes.** Use the same conversion as the dashboard and the CSV: the stored rate, with a live rate for old rows that have none. Add a line listing the currencies involved and how many rows were converted. The totals then match the dashboard for the same month.
- **Cost:** small. The PDF is built in the browser from `/api/transactions`, whose rows already carry `currency` and `exchange_rate`. One new line of text in both languages.
- **Alternative:** a separate total per currency (no conversion). Exact, but you can't add the lines up, and it's unlike every other screen.

### Q7. Scope: the ~14 other places that sum raw amounts
They aren't goals or the PDF, but they are the same defect: trends, month-over-month, forecast, seasonal, budget score, values, insights, digest, heatmap, projections, recovery plan, allowances, and the two household SQL totals.
- **Recommendation:** fix them in this story, one PR per area, all through the one shared helper. The two household SQL functions need the conversion in SQL. Then add a guard, as we did for silent catches: no route sums `amount` from transactions without the helper.
- **Cost:** about 6 PRs. In production today only 4 USD rows are affected, so the visible harm is small. It grows with every user who enters another currency.
- **Alternative:** goals and the PDF only now, and the rest as a board item.

---

## 5. Mechanics (Claude decides, listed so Niki can object)

- **Server-side rate:** the server derives the rate itself when a transaction or contribution is saved, and ignores any rate the client sends. Today it trusts the client.
- **Migrations:** they follow #116's rules and declare `migration-order`. Goals and contributions have 0 rows, and `base_currency` backfills from the evidence (0 changed settings), so the migration can be `apply-first`. The app PR follows.
- **The #103 trigger:** it is rewritten to sum the goal-currency column. Its RLS test is extended so the invariant is proven in the new unit, with a contribution in a second currency.
- **Testing:** every change is tested through the real route with a row in a second currency, with mutants and controls as before.
