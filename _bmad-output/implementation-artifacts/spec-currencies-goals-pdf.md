# Spec: currencies in goals and the PDF report

Status: APPROVED 2026-12-17 (Q1–Q7, household option A, texts T1–T9 with the „преизчисляване“ fix, and pending conversion instead of refusal). Building in the order of section 9. One open question: the rate source (section 10.3).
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

---

## 6. Niki's answers (2026-12-17)

1. **The currency setting IS the base currency.** Other currencies convert at the rate of the day of entry. When someone changes their currency, older amounts are converted **once**, at that day's rate, and stored.
2. **Goals:** one currency, fixed at creation. A shared goal takes its creator's. Each contribution is converted into the goal currency at that day's rate and stored. If no rate is available, the contribution is refused with a clear message. A goal keeps its currency when the person changes theirs.
3. **The PDF** reports everything in the base currency and lists the currencies used, so it matches the dashboard and the CSV.
4. **Scope:** all the raw sums are fixed in this story, one PR per area, through ONE shared conversion path, plus a guard.
5. **Approved mechanics:** the server works out the rate itself, never trusting one from the browser. Migrations follow #116, and the #103 trigger is tested on a contribution in a second currency.

## 7. Design

### 7.1 Never lose the original
A transaction keeps two kinds of fact.

| Columns | What they are | Changes? |
|---|---|---|
| `amount`, `currency` | What actually happened | **Never.** Only an edit by the person changes them. |
| `entry_rate`, `entry_base_currency`, `entry_rate_date` | The rate fixed at entry, **and the currency it converts into**, and the date the rate source reported | **Never.** This is today's `exchange_rate`, with its target recorded. |
| `base_amount`, `base_currency`, `base_rate`, `base_rate_date` | The stored conversion into the person's **current** base currency | Recomputed only by a currency change |

- **Invariant:** `base_amount = round(amount × base_rate, 2)`, in `base_currency`. A row in the base currency has `base_rate = 1` and `base_amount = amount`.
- **The EUR→GBP defect becomes impossible.** Every sum uses `base_amount`, which is always in the base currency, and no code ever applies a rate without knowing its target.
- **A currency change** is one server-only database function, run in **one transaction**:
  - It converts every row of that person from its ORIGINAL `amount`/`currency` into the new base, at that day's rate. Never converting the old base amount means there is never a conversion of a conversion.
  - A row in the new base gets rate 1 and its exact original.
  - A row whose `entry_base_currency` equals the new base gets its **entry rate back**. So EUR → USD → EUR restores every EUR-based total exactly.
  - The same transaction converts the person's base-currency money settings: budget limits (`category_budgets`), wishlist prices, and their allowance amount. Without that, a 500 € budget would silently become a 500 $ budget. **This extends answer 1; Niki may object.** Goals do not convert (answer 2).
  - Every change is logged in a new `currency_changes` table: who, when, from, to, and the rate used per currency.
  - If any needed rate is unavailable, the whole change is refused and nothing moves (text T3).
- **The required test:** change EUR → USD → EUR. Every `amount`/`currency`/`entry_*` value is byte-identical before and after. EUR rows return to their exact original base amounts. The log holds both changes with their rates.

### 7.2 Where the rate comes from
- **On save, the server looks the rate up itself** (`exchangeRateService`, cached). The `exchange_rate` field the browser sends is ignored, and then removed.
- **Only a real fetched or cached rate, with its date, may be stored.** The service also has hard-coded fallback rates. Storing one of those as "that day's rate" would be false, so it counts as **no rate**.
- **A foreign-currency transaction with no rate available is refused** (text T5). That is the same rule as for contributions. A same-currency transaction needs no rate and is never affected.
  - This changes today's behaviour: the form currently says "You can still save the transaction." That text becomes false and is replaced (T5). **Niki, say so if you'd rather keep saving and convert later** (cost: a "not yet converted" state plus a retry job).
- **"The day of entry"** means the day the transaction is saved, not its date field. A purchase dated last month and entered today uses today's rate, as it does now.
  - Editing the amount keeps the stored rate.
  - Editing the currency fetches a new rate at the edit.

### 7.3 Do stored base amounts make every sum simple? Yes, and here is the cost
**Agreed.** Every sum becomes `SUM(base_amount)`, in TypeScript and in SQL alike. It's one column and no per-row conversion, and no live-rate lookups on read, so the dashboard is a little faster. The household SQL totals become a plain `SUM`, with one exception: members with different base currencies (section 7.5).

**Cost:**
- 7 columns on `transactions` (numbers, no new table rows). The backfill for 395 rows: 391 EUR rows get `base_amount = amount`; the **4 USD rows** get `amount × exchange_rate`, with `entry_base_currency = EUR`. Those 4 will be checked by hand in the migration report.
- Every write path that creates or edits a transaction sets the columns: the transaction POST/PUT, the savings expense from a goal contribution, and anything else found by searching for `.from('transactions').insert|update`. A database CHECK enforces the invariant, so a path that forgets fails loudly.
- The currency-change function (7.1).
- `currencyConversion.ts` shrinks to the save-time conversion. The read-time live-rate fallback goes away, because every row is converted at save or at backfill.

### 7.4 Goals
- **`goals`:** add `currency` (NOT NULL, set at creation; a shared goal takes its creator's base currency).
- **`goal_contributions`:** add `currency` (what the person paid in), `rate`, `rate_date` and `goal_amount` (the amount in the goal's currency). `amount` stays the original.
- **Totals:** a personal goal's `current_amount` and a shared goal's total both become sums of `goal_amount`.
- **The #103 trigger** becomes `current_amount = SUM(goal_amount)`. Its RLS test adds a contribution in a second currency and proves the invariant still holds after a cascade delete.
- **The savings expense a contribution creates** is an ordinary transaction in the contributor's currency, stored through the same save path, so it gets its own base amount.
- **Production has 0 goals and 0 contributions**, so the migration is apply-first and needs no backfill.

### 7.5 Household totals, in whose currency? (the question for Niki)
Members can have different base currencies, so one member's `base_amount` and another's are different units.

| Option | What it means | Cost |
|---|---|---|
| **A. The household owner's base currency (recommended, Niki's lean)** | A transaction saved into a household also stores a `household_amount`, converted into the owner's base currency at the day of entry. Household totals sum `household_amount`. | 3 more columns, set when `household_id` is set at save time (the save path already writes it once). It is recomputed once, in one transaction, when **the owner changes currency** or **ownership moves to someone with another currency**. The account-deletion transfer from #103 calls the same function. |
| B. A household currency setting | The owner picks a household currency, independent of their own. | The same columns as A, plus a setting, a screen and new text. It also raises "what if it changes", which A answers the same way. |
| C. One base currency per household | Joining requires the household's currency. | Simple, but restrictive. Someone who moves country must leave or convert. |
| D. A separate total per currency | No conversion at all. | You can't add the lines up, and that's unlike every other screen. |

**Recommendation: A.** It mirrors "a shared goal takes its creator's", and it converts at the day of entry. Today all 3 users are on EUR, so nothing breaks while Niki decides. **Niki: A, B, C or D?**

**The totals, 2026-12-20 (migration 20261220170000, apply-first).** The three SQL totals add `household_amount`, name their currency, and count what has no household amount in it yet.
- **When ownership moves: a DELIBERATE DEVIATION from the table above, accepted by Niki on 2026-12-20.** The table says everything is converted at that day's rate in one transaction. It is not. The reason: **an account deletion must never depend on the ECB being reachable.** The household amounts are derived again at once from the rates already stored: the new owner's own rows, and every row in their currency. The rest wait for their entry day's rate and are counted (T10).
- Shared budgets: no screen makes one and production has none, so there is nothing to move there.
- Production, read-only, the same day: 188 household transactions, 1 of them foreign (12.00 USD, stored as 10.30 EUR), none without a household amount.

**The screens, 2026-12-20.** The household's total, contributions and insights show the owner's currency, which the server names, and T10.
- **The household amount now waits on its own.** A member on euro who spent euro in a dollar household was never "pending", because their base amount was there at once. So nothing ever converted the household amount. The converter now takes such a row too, and gives it only its household rate.
- A household insight is not written for a category with an amount still waiting in either month, and the overall one not at all.
- `ContributionProgressCard` is removed: no screen had shown it since the household page was split.

### 7.6 The guard: which mechanism, and what covers SQL
- **A branded type can't do it alone.** In TypeScript a branded `number & { __brand }` still adds with `+` and `reduce` like any number, so `sum + tx.amount` would compile either way. Only an opaque object type would block it, and that would rewrite every money line in the app.
- **TypeScript side, a lint rule, `no-original-amount-arithmetic`:** in product code, any `+`, `+=`, `-`, `-=` or `reduce` accumulation that reads a property named `amount` is an error, outside the save-time conversion module. Sums use `base_amount`, `goal_amount` or `household_amount`. A justified exception carries `// original-amount-ok: <reason>`, the same pattern as swallow-ok, with a reason required. It gets must-finds (`s + t.amount`, `s += row.amount`, `reduce((a, t) => a + t.amount, 0)`, a subtraction) and look-alikes (`a + t.base_amount`, `t.amount.toFixed`, display of a single row), and a self-test in every product directory. It lands at 0 after the last area PR.
- **SQL side, a migration check, like #152's GRANT check:** a script fails any migration after the schema migration that applies `SUM`/`AVG`/`+` to a transactions or contributions `amount` column, unless the line carries `-- original-amount-ok: <reason>`. Must-finds: `SUM(t.amount)`, `SUM(gc.amount)`. Look-alike: `SUM(t.base_amount)`. The existing SQL functions summing raw amounts (two household totals, `household_goal_breakdown`, the #103 trigger) are rewritten in this story. The check then keeps new ones out.
- **Why not one mechanism for both:** no TypeScript type reaches SQL. The two checks share one definition of what may be summed (the three stored-amount columns), written in both files and tested by each one's must-finds.

**Landed at 0, 2026-12-20.**
- The rule also finds `rows.map((t) => t.amount)`, a list of original amounts for somebody else to add up.
- **On the code before the renames it reported 25 lines.** 24 of them added converted amounts under the old name `amount`, and now read `base_amount` or `total`. The calculations take only rows whose type says they are converted, so one that is not does not compile.
- **One exception, and it is a true one:** finding a subscription compares original amounts, after keeping the charges in one currency only.
- The tests of the calculations now enter 7 times the stored amount, so reading the wrong one fails. Before, the two were equal, and nothing would have noticed.

## 8. New texts, for Niki's approval

| Key | English | Bulgarian (proposed) |
|---|---|---|
| T1 `settings.currencyFormat` (label) | Base currency | Основна валута |
| T2 `settings.currencyDescription` | Every total is shown in this currency. Amounts in other currencies are converted at the rate of the day they were entered. | Всички суми се показват в тази валута. Сумите в други валути се преизчисляват по курса от деня, в който са въведени. |
| T3 the confirmation when changing it | Change your base currency to {currency}? Amounts you have already entered will be converted once, at today's rate. The original amounts are kept as you entered them, and goals keep their own currency. | Да смените ли основната си валута на {currency}? Вече въведените суми ще бъдат преизчислени еднократно по днешния курс. Оригиналните суми се запазват така, както сте ги въвели, а целите запазват своята валута. |
| T4 change refused (no rate) | Today's exchange rates are not available, so your currency was not changed. Please try again later. | Днешните обменни курсове не са налични, затова валутата ви не беше сменена. Опитайте отново по-късно. |
| T5 transaction refused (replaces "You can still save the transaction.") | Today's exchange rate for {currency} is not available, so the transaction was not saved. Please try again later. | Днешният обменен курс за {currency} не е наличен, затова транзакцията не беше запазена. Опитайте отново по-късно. |
| T6 contribution refused | Today's exchange rate from {from} to {to} is not available, so the contribution was not saved. Please try again later. | Днешният обменен курс от {from} към {to} не е наличен, затова вноската не беше запазена. Опитайте отново по-късно. |
| T7 PDF currencies line | Currencies: {currencies}. Amounts in other currencies are converted to {base} at the rate of the day they were entered. | Валути: {currencies}. Сумите в други валути са преизчислени в {base} по курса от деня, в който са въведени. |
| T8 goal form, currency field | Goal currency | Валута на целта |
| T9 goal form, help text | Set when the goal is created and does not change. | Задава се при създаването на целта и не се променя. |

Notes:
- T5 replaces `transactions.exchangeRateError`, whose "You can still save" stops being true (7.2).
- Placeholders such as `{currency}` take codes (EUR, USD). No personal names, so the „…“ rule doesn't apply.

## 9. Order, once Niki approves sections 7.5 and 8

1. **The schema migration** (apply-first): the transactions columns and backfill (with the 4 USD rows checked by hand in the report), the goal and contribution columns (0 rows), `currency_changes`, the invariant CHECKs, and the #103 trigger on `goal_amount` with its second-currency test.
2. **The save path:** the server-side rate, every transaction write sets the base columns, T5.
3. **Goals:** currency at creation, contributions converted and stored, T6, T8, T9.
4. **The PDF:** sums `base_amount`, lists the currencies (T7).
5. **The currency change:** the function, the settings flow (T1–T4), and the EUR → USD → EUR test.
6. **The other areas, one PR each,** all summing `base_amount`:
   - dashboard trends, month-over-month, forecast and seasonal;
   - budget score, values and recovery plan;
   - insights, digest, heatmap and projections;
   - allowances;
   - the household SQL totals (per 7.5).
7. **The guard at 0:** the lint rule and the SQL migration check.

Each migration declares `migration-order`. App-first changes ship as two PRs, per #116.

---

## 10. Niki's second round (2026-12-17)

1. **Household totals: option A.** The household owner's currency. It is recomputed once when the owner changes currency or when ownership moves; the deletion transfer calls the same function. *(Changed 2026-12-20 for ownership moves: see the deliberate deviation in 7.5.)*
2. **A foreign-currency transaction with no rate is SAVED, never refused.** A recorded expense must never be lost, and the app works offline. This replaces T5's refusal (10.1).
   - Contributions stay refused with T6.
   - The currency change stays refused with T4; nothing is lost.
3. **Texts T1–T9 approved, with one fix everywhere:** „превръщат / превърнати“ becomes „преизчисляват / преизчислени“, matching the CSV's „Преизчислена сума“. The glossary gains: conversion = „преизчислявам“. Section 8 is updated.
4. **The extension is accepted** (a currency change also converts budget limits, wishlist prices and the allowance). Goals don't convert.

### 10.1 The "not yet converted" state
- **The state is explicit:** `conversion_status` is `'converted'` or `'pending'`.
  - A pending row keeps its `amount` and `currency` and its `entry_base_currency` (the person's base when saved). Its `base_*` and `entry_rate` columns stay NULL.
  - A CHECK enforces it: converted means every base column is set and the invariant holds; pending means none is set.
  - No fallback rate is ever stored. The service's hard-coded rates count as "no rate".
- **Sums never pretend.** They sum converted rows only. Wherever a total is shown, it carries a count of pending rows, and the screen shows T10 when that count is above 0.
- **When the conversion happens: existing triggers only, no new job** (we're on Vercel Hobby, and both cron slots are used):
  1. **The person's next transaction write** (POST/PUT) first converts their own pending rows, which is cheap: usually 0 rows, at most a handful.
  2. **The existing daily `/api/cron/subscription-detect` job** (02:00) sweeps every pending row at the start of its run.

  Reads never write. A GET that converted rows would put writes on the read path and race the SWR cache.
- **Which day's rate:** the entry day's, if the source can give it (10.3). The rate actually used and **the date the source reports for it** are stored (`entry_rate_date`, `base_rate_date`). If only today's rate is available, that is what the date says, so the record never claims an entry-day rate it didn't get.

### 10.2 Two new texts, for Niki's approval

| Key | English | Bulgarian (proposed) |
|---|---|---|
| T5 (replaces the refusal; shown after saving) | Saved. Today's exchange rate for {currency} is not available yet, so this amount will be recalculated into {base} as soon as it is. | Запазено. Обменният курс за {currency} все още не е наличен, затова сумата ще бъде преизчислена в {base}, щом курсът стане наличен. |
| T10 the pending note, next to any total | {count, plural, one {# amount not yet converted} other {# amounts not yet converted}} | {count, plural, one {# сума все още не е преизчислена} other {# суми все още не са преизчислени}} |
| T11 a recovery plan's left-out categories (approved by Niki 2026-12-23) | {count, plural, one {# category left out until its amounts are converted} other {# categories left out until their amounts are converted}} | {count, plural, one {# категория остава извън плана, докато сумите в нея не бъдат преизчислени} other {# категории остават извън плана, докато сумите в тях не бъдат преизчислени}} |

### 10.3 The rate source: it cannot give historical rates (question for Niki)
- **Today the app uses `api.exchangerate-api.com/v4/latest`.** It returns **only the latest rates**. Fetched 2026-12-17, it answered `"date":"2026-12-17"` with a `WARNING_UPGRADE_TO_V6`. Its documentation says historical rates are "only available to users on our Pro, Business or Volume plans". **So with the current source, a pending row can only get the rate of the day it is converted**, and its `entry_rate_date` will say so.
- **Frankfurter** (`api.frankfurter.dev`, rates from the European Central Bank, no key, free) **does give historical rates.** Checked 2026-12-17:
  - asked for USD→EUR on Friday 2026-12-11, it answered `{"date":"2026-12-11","rates":{"EUR":0.92421,"GBP":0.77177}}`;
  - asked for Saturday 2026-12-12, it answered with **the same rate and `"date":"2026-12-11"`**. A weekend or holiday gets the last published reference rate, and the response says which day it is.
- **Recommendation:** switch the stored conversions to Frankfurter, at save (today's date) and for pending rows (the entry date). One source, and every stored rate is the official reference rate for that day.
  - **Cost:** a small change in `exchangeRateService`: one URL plus a date parameter.
  - The settings page's "rates updated" line would show the ECB date.
  - Frankfurter has no API key, so it has no account and no limit we can see. If it fails, rows go pending and convert later, so nothing is lost.
- **Alternative:** keep the current source and accept "the rate of the day it was converted" for pending rows, recorded as such.
- **Niki: switch to Frankfurter, or keep the current source?** The schema migration and the pending state don't depend on the answer. Only the save path does.

### 10.4 Changes to section 9's order
- Step 2 (the save path) includes the pending state, T5, T10, the two conversion triggers and the rate source chosen in 10.3.
- Every later step that shows a total also shows the pending count (T10).

## 11. Mechanics decided while building step 1 (#168)

- **The database owns the conversion columns.** A trigger fills them on every write: a row in the base currency converts at exactly 1, any other row is `pending`.
  - A signed-in user's write can never store a rate; whatever the browser sends is reset.
  - Only `service_role` (the server's conversion path) stores a foreign rate.
  - CHECKs keep the arithmetic true even if a trigger is bypassed.
  - **This replaces 7.3's "every write path sets the columns":** no write path can forget. The app's job shrinks to converting pending rows with a real rate.
- **The window between step 1 and step 2:** a foreign-currency transaction saved by the deployed app becomes `pending` (its browser rate isn't trusted). It still carries `exchange_rate`, so today's screens are unaffected. Step 2 converts it.
- **Goals:** `GOAL_CURRENCY_FIXED` and `CONTRIBUTION_RATE_REQUIRED` are raised by the database, so even a path the app hasn't been changed for can't add a foreign contribution raw. Step 3 turns `CONTRIBUTION_RATE_REQUIRED` into T6 for the person.

## 12. Step 2 (the save path): Niki's answers and what building it decided

**Niki, 2026-12-17:**
- Rates come from Frankfurter (ECB reference rates).
- T5 and T10 are approved as drafted.
- Every currency offered must be in the ECB's list.
- The server is the only caller of the rate source.

**Mechanics:**
- **`src/lib/services/ecbRates.ts` is the only code that calls Frankfurter** (v2, `providers=ecb`). It throws if run in a browser, and returns `null`, never a fallback, on any failure or unexpected answer.
  - The stored date is the one the ECB published. Checked: a Saturday request gets Friday's rate with `"date":"2026-12-11"`.
  - A guard test checks that the address appears only in `ecbRates.ts`, and that no `'use client'` module reaches it, following real imports; `import type` is erased at build, so it doesn't count.
- **The entry form's preview** now also comes from the ECB, through `fetchEcbLatest` (display only). The old exchangerate-api source is gone; no `EXCHANGE_RATE_API_URL` existed in Vercel.
- **Conversion** (`transactionConversion.ts`) converts pending rows at the **entry day's** rate (`created_at`, UTC), with all needed targets in one request per currency and day. It writes through the service role, and sets the old `exchange_rate` to the server's rate for screens not yet moved to `base_amount`.
  - **Trigger 1:** after every transaction POST/PUT, the person's own pending rows, the new one included.
  - **Trigger 2:** the existing daily `subscription-detect` job, for everyone (limit 1000).
- **The browser never sends a rate.**
  - POST ignores `exchange_rate`.
  - PUT drops the old rate only when the currency really changes; the form sends the currency on every edit.
  - The response carries `conversion_status`, and the form shows T5 when it is `pending`.
- **One currency list:** `getEnabledCurrencies()` = enabled AND in `ECB_REFERENCE_CURRENCIES`. Every picker and every server validation uses it or `isSelectableCurrency`.
  - The second list in `constants.ts` is removed. It had the allowance picker offering GBP.
  - A third list was found by the new scan in `/api/exchange-rates`, and is fixed.
  - `currencies-ecb.test.ts` compares the list to the real Frankfurter response, and fails if any product file keeps its own list.
- **A defect in the #163 logger bridge, found and fixed here:** it counted a mocked logger's calls from a number taken before the test file's own `beforeEach`. A suite that runs `jest.clearAllMocks()` then hid any swallow following a logging test.
  - The fix: compare the calls array itself.
  - The control fixture now clears its mocks, so the old counting fails the control (`CONTROL FAILED: stale, …`).
  - One swallow it had hidden (`pushService.test.ts`, "internal errors are swallowed…") is now marked and asserted.

## 13. Step 3: goals

- **A goal's currency is set by the database** (#168's trigger): the creator's base currency, fixed. The form shows it read-only (T8, T9): the person's base for a new goal, the goal's own when editing. **No picker.** The approved design was "fixed at creation, the creator's", so there is nothing to choose.
- **Contributions** (`contributionRate.ts`):
  - **Paid in the contributor's base currency**, and converted at today's ECB rate (the UTC day, as for transactions) into the goal's currency.
  - **Stored with `currency`, `rate`, `rate_date` and `goal_amount`.** A contribution in another currency is written through the service role, because the database stores no rate from a signed-in user; the goal's ownership or membership is checked first.
  - **With no rate it is refused before anything is written:** 503 `CONTRIBUTION_RATE_UNAVAILABLE`, shown as T6 with both currencies by the personal form and the shared-goals card. The database's own `CONTRIBUTION_RATE_REQUIRED`, which a race could reach, maps to the same answer.
- **Totals in the goal's currency:**
  - The personal total adds `goal_amount`.
  - The shared total recomputes `SUM(goal_amount)`.
  - The shared milestone push measures the crossing in `goal_amount` too, and a test separates it from the amount paid.
  - The "Savings" expense is the amount paid, in the contributor's own currency.
- **A pre-existing order problem fixed in passing:** the personal contribution used to insert **before** reading the goal. It now reads the goal (owner and currency) first.
- **Not changed:** a PUT that changes only the currency is still rejected as "no field". The form always sends every field, so a person never meets it.

## 14. Step 4: the PDF, with the dashboard and the CSV

- **One computation** (`src/lib/money/periodTotals.ts`): sums the stored `base_amount` in whole cents. A row counts only when its `base_currency` is the one asked for; every other row is left out and counted. Nothing else is checked: the database's CHECK allows only "pending, every base column null" or "converted, none null".
- **The dashboard** (`/api/dashboard/stats`) uses it and converts nothing any more. It returns `baseCurrency` and `pendingCount`, and the main card shows T10 when the count is above 0.
- **The CSV:** "Exchange Rate" and "Converted Amount" are the stored rate and amount. **Converted Amount is now filled for rows in the base currency too**, so that column adds up to the dashboard's figures. It is empty for a row not converted yet.
- **The PDF** (`monthlyReport.ts`, taken out of the settings screen): totals, categories and the top 5 use stored amounts. T7 is always printed, T10 when a row is not converted yet.
- **One assertion across the three, twice:**
  - `surfacesAgree.test.ts`: the dashboard route, the CSV's text and the words the real jsPDF draws.
  - `currency-surfaces.rls.test.ts`: the same totals from the real database, with its trigger, the ECB conversion and both API routes.
- **The database-owned columns are typed in `Row` only**, not in `Insert`/`Update`: the app reads them and never writes them as a signed-in user.
- **Known limits:**
  - ~~Changing the base currency empties these totals until step 5~~, and ~~the first load asks in EUR~~: both closed by section 15, which ships in the same PR.
  - **The spending-by-category chart still uses the old conversion** (step 6), so in a month with foreign amounts it can differ from the main card: by rounding, and by a whole amount while that amount is not converted yet (the chart still converts it at a live rate).
  - **More than 1000 transactions in one period:** the exports read every page, the dashboard reads only the first 1000 (on the board).

## 15. Step 5: changing the base currency

**Niki, 2026-12-19:** #172 waits for step 5, so that nobody can change their currency in between and see a dashboard of 0.

- **One PR for steps 4 and 5** (#172), not two merged back to back: one merge and one deploy leave no moment with step 4 live and step 5 missing. Two merges would have left step 4 alone in production for as long as the second deploy takes.
- **The migration is `apply-first`** (20261219150000): a new table, new functions, and a trigger that stores the same values as before for everything the deployed app writes. The unchanged suites of steps 1 to 3 pass on it.
- **`change_base_currency()`**, one function and one transaction, callable by the server only:
  - Transactions are computed from the original amount. A row entered while the new currency was the base gets its entry rate back.
  - Household amounts in the households the person owns, other members' rows included.
  - Budget limits, wishlist prices and the allowance. **These overwrite the number the person typed, so the log keeps it** ("entered"). The next change converts from it, and coming back restores it exactly. A number typed after the change counts as the new original.
  - A price that would round to 0.00 becomes 0.01, because the tables refuse 0.
  - Goals don't convert.
  - The log, `currency_changes`, holds who, when, from, to, the rates with the ECB's dates, and each setting before and after.
- **Refused (T4) when any needed rate is missing:** by the app, and by the database itself. Nothing is written. Someone with nothing to convert needs no rate, so onboarding never depends on the ECB.
- **A save during a change:** the trigger reads the currency setting with a lock, so a save either finishes first and is converted, or waits and is stored in the new currency. An edit and a change take their locks in the same order, so neither is a deadlock victim.
- **`updateUserProfile` refuses `currency_format`:** the change is the only way the app moves the setting.
- **The base currency comes from the profile on the server** for the dashboard, and from the rows for the CSV, so a page that doesn't know the currency yet can't ask for the wrong one.
- **Also moved to stored amounts, because they compare with a converted number:** the spending nudge, the budget forecast, the budget score and the allowance card (with T10). Otherwise a limit in dollars would have been compared with spending in euros.
- **The required test** runs through the real route on the real database, with different rates on the two days that aren't each other's inverse: after EUR → USD → EUR every stored value equals what it was.
- **Found by looking at it in a real browser, and fixed here:** the header and the preferences hook shared one cache entry in two shapes. When the header wrote last, the preferences fell back to the defaults, so a person on USD saw a euro sign on almost every screen. Old, and invisible while everyone was on EUR. `profile-cache-shape.test.tsx` runs both hooks with the real SWR.
- **Known limits, until step 6 moves these screens:** trends, month over month, heatmap, projections, seasonal, values, recovery plans, insights and the household totals still add the entered amounts. After a change they show the old numbers with the new currency's sign, as they did before this story. Seen in the browser with 2500 EUR of income: the main card said $2,676.00 and the trends table below it $2,500.00.
- **Not covered:** household amounts of a member whose base differs from the owner's. If the owner changes currency and comes back, such a row returns at that day's rate, not its entry day's. No screen reads household amounts yet; the household step can recover the entry-day rate from the ECB's history.
- **Follow-up, after this is deployed:** a database guard that refuses any other write to the currency setting. It restricts what the app may write, so by #116's rule it is app-first: a separate PR with only the migration.

## 15.1 Step 6: the other areas, one PR each

**Every area's PR includes a check in a real browser, as a person whose base currency is not EUR** (Niki, 2026-12-19). Tests alone are not enough, and this is the evidence:
- Steps 4 and 5 passed 3966 unit tests, 233 database tests and 49 mutants. The first look in a browser, as a person on USD, showed **a euro sign on almost every screen**.
- The cause was two hooks keeping one cache entry in two shapes. Each hook's own tests passed, and no test ran both.
- Everyone in production is on EUR, so nobody could have noticed it.

**The check is a script, not a habit:** `npm run dev:local`, then `npm run look -- scripts/local-only/currency-look.mjs`.
- It makes a person with euro and dollar transactions, changes their currency to USD through the settings screen, and reads each area.
- It compares the number and the sign with amounts worked out from the rate the database logged, and fails when an area differs.
- Each area's PR adds its area to the script's list, and shows the script failing on the old code.

| Area | State |
|---|---|
| Spending by category, and the categories screen that reads the same answer | Done. Converted with the old per-row rate before, so a waiting amount was in the donut (at a live rate) and not in the main card. |
| Trends | Done. On the old code the script read "2500,00 / 120,00 щ.д." where the main card said "2676,00 / 127,04 щ.д.": 100 euro and 20 dollars had been added together. |
| Month over month | Done. A category with an amount not converted yet is **not compared** (and counted, T10): a month that is only waiting would read as 0, and the other as +100%. |
| Forecast, budget score, nudge, allowance card | Done. They say what their figures miss (the allowance card already did). **A category with an amount waiting in its last three months has no "usual spending" yet**, so it is neither "at risk" nor over its usual, and it costs the score nothing. Before, half a month's history made the usual too low: 3.33 EUR where 500 USD were waiting. |
| Heatmap, projections, seasonal, values | Done, in one PR: they read the same rows the same way. A month that only holds waiting amounts is not divided by in the projections. |
| Recovery plans | Done. Their stored targets convert with the currency change (section 18). |
| Insights | Done. **An insight keeps the currency its amounts are in**, so one made before a currency change still reads "500 €" and never "500 $"; after a change they are made again. A category with a waiting amount gets no insight until it is converted. |
| Weekly digest | Done. Not written while an amount of its two weeks is waiting: it is stored once and can't correct itself. The daily run tries again, and no push announces it before. Not in the browser check: it is only made by a scheduled job that needs the push keys. The database test covers it. |
| Subscriptions, the welcome-back summary | Done. A subscription stays in the currency it is charged in, and is never found from charges in two currencies. The total converts at the person's own newest stored rate, so there is no second rate source. |
| Budgets, wishlist, what-if | Done. `currencyConversion.ts` is gone. |
| Household totals | Done (option A, section 7.5) |
| The guard at 0 | Done: the lint rule and the SQL migration check (section 7.6) |

**Budgets, wishlist and what-if are done too** (2026-12-20; their row in the table follows with the next area). `currencyConversion.ts` and its live rates are gone: nothing converts while reading any more. The wishlist and what-if only use a savings goal in the base currency. A goal keeps its own, and a price in dollars can't be set against a target in euro; without such a goal there is no goal line.

**Trends:** stored amounts through `periodTotals`, month by month. The server names the currency in its answer, and the chart uses that, not the setting. T10 is shown under the lines, and in the empty state too. Each area also joins the one-assertion test on the real database (`currency-surfaces.rls.test.ts`).

**Recovery plans:** the spending since the plan began and the targets are both stored amounts now, and the plan's answer names its currency.
- Targets that are already stored are converted by the currency change itself (section 18, Niki 2026-12-20), so that migration goes first.
- **A category with a waiting amount in its last three months gets no target.** A target is kept for 30 days, and a month that was only half counted would make it too low.
- T10 counts only what is waiting in the plan's own categories.

## 16. The ECB path in production (2026-12-19)

- **The displayed rates: CONFIRMED.** Settings showed "18.12.2026" on Saturday 2026-12-19.
  - `GET /api/exchange-rates` ran at 14:12:31 UTC on `dpl_14MmzrHxStMTqGjc7R3sSYZWG9mz`, the deployment of 8caefb2 (#171), with no warning or error in the hour around it.
  - Since #171 the line shows the date inside the ECB's answer, and the built-in rates no longer exist. The source itself published 2026-12-18 as its latest date, checked the same day.
  - **The control the first check lacked:** a request time would have read 19.12. Yesterday's cached answer would have read 17.12 on the new page, its ECB date.
  - Not known: whether that request asked the ECB or used the server's cache of at most one hour. The cache only ever holds ECB answers.
- **A stored conversion: CONFIRMED on 2026-12-23.** Niki saved 1.00 USD at 08:15:40 UTC. Read-only:
  - **The row:** `pending` at the save, converted 2 seconds later. Rate 0.93545 into EUR, rate date 2026-12-22, base amount 0.94 EUR. Its household amount is the same, because the owner is on EUR.
  - **The ECB's own data service:** EUR/USD on 2026-12-22 is 1.069, and 1 / 1.069 = 0.935454. Frankfurter's ECB provider gives 0.93545, dated 2026-12-22, for both the 22nd and the 23rd: the ECB had not published the 23rd's rate before 16:00 CET.
  - **Supabase's logs:** the POST at 08:15:40.765, then `PATCH transactions?id=eq.c6c5f411…&conversion_status=eq.pending` at 08:15:42.402. That filter is the server's conversion; a signed-in user cannot store a rate.

## 17. The guard: only the change function may change the currency setting (2026-12-19)

- **Migration 20261219170000, `app-first`**, after #172 was merged and deployed. #172 applied as ledger 59; the five functions in production are identical to the repo, drift 0, the 397 transactions unchanged, 3 people on EUR.
- **A trigger on `user_profiles` refuses any change of the currency setting** that `change_base_currency()` did not make: from a signed-in session, from the preferences function, with the server's key, and from a direct connection. The function marks its own one statement, for that person's row only.
- **Three ways in, not one:**
  - Writing the setting.
  - Removing it. No setting means EUR, so for someone on USD that is a change.
  - Deleting the profile row, which a signed-in person could do. No profile also means EUR. The app never does it, so the right is taken away; deleting the account still removes the profile.
- **The stored ECB conversion in production is still not confirmed.** No USD transaction has been saved, so there is nothing to confirm from.

## 18. A currency change also converts an active recovery plan (2026-12-20)

- **Niki, 2026-12-20:** yes, like budget limits, so the person keeps the plan and its progress. Converted once, at that day's rate, in the same transaction; what the plan was made with stays in the log; EUR → USD → EUR restores it exactly.
- **Migration 20261220160000, `apply-first`**, in a PR of its own: the deployed app calls the same two functions with the same arguments.
- **Only an active plan.** One that ended is history, and no screen shows its targets.
- **The plan's list of targets is logged whole**, so every amount and their order come back as they were.
- **A plan alone is something to convert**, so it needs a rate, and without one the change is refused (T4).
- **A plan says which categories it leaves out (Niki, 2026-12-20).** A category with an amount waiting in its last three months gets no target, and a plan that hid that would claim more than it knows. So the plan shows "N categories left out until their amounts are converted" (T11), and keeps that word: it remembers them (migration 20261220180000), and once their amounts are converted, each gets the target it would have had when the plan was made, if it was over its usual spending. That write only happens over the plan that was read, so a currency change in between is never overwritten.
- **The recovery-plan area comes after this.** Until then, the plan's targets are converted and the spending next to them still adds entered amounts.
