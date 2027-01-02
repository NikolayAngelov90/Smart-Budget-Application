# The end-of-month forecast: what is wrong, and a proposed method (2026-12-24)

Status (2026-12-24): **C2 DECIDED by Niki and built** (section 10). (2026-12-25: D1 and D2 decided, the late-bill line built: see "Niki's answers to D1 and D2" at the end.) B was approved as the base; the texts F1, F2, F4 and F5 are approved as drafted, F3 is in Niki's wording, and Q1 and Q2 are yes. Variant C lost on production; C2 is C with a week of grace.

## 1. What is wrong today

`src/lib/ai/forecastEngine.ts` projects every category the same way:

    forecast = spent so far / today's day × days in the month

- **A one-off payment gets multiplied.** Rent paid once (650.00), seen on day 23 of a 31-day month: 650 / 23 × 31 = **876.09**, marked „Риск“. Seen on day 2 it would read 650 / 2 × 31 = **10,075**.
- **A bill not paid yet is left out.** A category with nothing spent so far this month is skipped entirely (`if (spentSoFar === 0) continue`), so rent due on the 28th adds nothing to the forecast until it is paid.
- **An explicit budget already exceeded does not read as exceeded.** Spending already past a budget the person set has no state of its own. The row gets „Риск“, a word about the future, for something that has already happened. Under the larger number stands „спрямо вашия бюджет от {amount}“ in the green accent colour (`BudgetForecast.tsx`, `color="accent"`), whether the budget is exceeded or not.

## 2. The proposed method ("B")

For each category, take the expenses converted so far this month ("spent") and look at the **3 calendar months before** this one:

| The category in the 3 months before                                                                                             | Forecast                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Had expenses in **at least 2 of the 3** months                                                                                  | spent + the **average of what was spent in it after today's day of the month** in those 3 months (a month with none counts as 0) |
| Had expenses in 0 or 1 of them (new or occasional), **from day 5 on**, with expenses on **3 or more different days** this month | spent / today's day × days in the month (frequent spending, extrapolated as today)                                               |
| Same, from day 5 on, with expenses on fewer than 3 days                                                                         | spent (no extrapolation)                                                                                                         |
| Same, **before day 5**                                                                                                          | **no forecast yet**                                                                                                              |

What this gives:

- Rent paid on the 1st (every month): nothing is expected after day 1, so the forecast is 650 on day 2 and on day 23. No „Риск“ against a 650 budget.
- Rent paid on the 28th, not paid yet on day 15: 650 is still expected, and the category appears with 0 spent and a forecast of 650.
- Daily groceries: spent plus the usual spending in the rest of the month.
- On the last day of the month nothing more is expected: forecast = spent, for every category.
- A category seen in only one of the 3 months (a one-off purchase) is not expected again.

"After today's day" uses the day of the month, as Niki proposed: a bill on the 28th is expected after the 27th. Where a history month is shorter (February), its days are capped at its length.

### Why "at least 2 of the 3 months" and not "any history"

The first version (call it "NEW") expected the after-day spending of every category with any history. On production at day 5 that made the **median** per-category error worse than today's (83.33 against 40.15). The breakdown showed why: 42 of the 112 category-months at day 5 had **no spending at all that month** but some history. Today's method gets those right by accident (nothing spent, so nothing projected), while NEW expected their usual amounts. 24 of the 42 had history in only 1 of the 3 months, i.e. occasional purchases. Requiring 2 of 3 months (variant B) removes most of them and wins on every mean and total (section 3).

## 3. Backtest: old against new on past months

Scored at days 5, 15 and 25 of every complete month that has 3 months of the person's history before it, on converted amounts. Error = |forecast − what was actually spent by the end of that month|. "Category" rows are each category in each month. "Total" is each person's month, all categories added up.

The scripts: [scripts/local-only/forecast-backtest.mjs](../../scripts/local-only/forecast-backtest.mjs) (synthetic data, and the reference implementation) and [scripts/local-only/forecast-backtest.sql](../../scripts/local-only/forecast-backtest.sql). The SQL is the same rules run READ-ONLY on production. It returns aggregates only: no row, person or category leaves the database. The SQL was checked against the JS on the synthetic rows in the local database. All 13 output columns match at all 3 days (e.g. day 5: 113 / 459.21 / 45.21 / 103.00 / 13.33 / 45.14 / 13.33 / 28 / 1528.18 / 133.93 / 133.67 / 4).

### Production (read-only via `npx supabase@2.105.0 db query --linked`, 2026-12-24; 2 people, 12 person-months)

| Day | Category-months | Category mean error: old / NEW / **B** | Category median error: old / NEW / **B** | Person-months | Total mean error: old / NEW / **B** |
| --- | --------------- | -------------------------------------- | ---------------------------------------- | ------------- | ----------------------------------- |
| 5   | 112             | 289.20 / 119.80 / **112.56**           | **40.15** / 83.33 / 49.38                | 12            | 2104.55 / 694.29 / **613.78**       |
| 15  | 97              | 126.72 / 82.20 / **69.70**             | 45.63 / 28.33 / **18.00**                | 12            | 878.37 / 410.68 / **310.62**        |
| 25  | 83              | 42.99 / 28.01 / **21.27**              | 20.90 / 1.75 / **0.00**                  | 12            | 250.43 / 168.55 / **115.00**        |

### Synthetic (4 people with set patterns: regular bills, late rent, sparse spender, newcomer; 12 months)

| Day | Category-months | Category mean error: old / NEW / **B** | Category median error: old / NEW / **B** | Person-months | Total mean error: old / NEW / **B** |
| --- | --------------- | -------------------------------------- | ---------------------------------------- | ------------- | ----------------------------------- |
| 5   | 113             | 459.21 / 45.21 / **45.14**             | 103.00 / 13.33 / **13.33**               | 28            | 1528.18 / 133.93 / **133.67**       |
| 15  | 113             | 178.36 / 34.66 / **34.59**             | 69.33 / 15.00 / **15.00**                | 28            | 473.40 / 103.32 / **103.06**        |
| 25  | 110             | 96.61 / 42.58 / **42.58**              | 28.44 / 5.67 / **5.67**                  | 28            | 253.16 / 143.90 / **143.90**        |

**Verdict:** B wins on the per-category mean and on the total at all three days, on both data sets. It also wins on the median at days 15 and 25. **The one place it loses:** the per-category median at day 5 on production (49.38 against 40.15). Today's method scores 0 there on every category the person ends up not using that month. It is right there by saying nothing, while across all 112 category-months it is off by 289.20 on average. B's total error at day 5 is less than a third of today's.

**Limits of the evidence:** production has 2 people with data. The production numbers show the direction, not a precise size. The synthetic set was written by me to cover the patterns in section 1, so it confirms the logic more than it measures accuracy.

## 4. Everything that reads the forecast or is_at_risk, and what changes

| Reader                                                                                     | Reads the forecast?                                                                                                                                         | What changes                                                                                                                                                                |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/dashboard/budget-forecast` → `BudgetForecast` card (dashboard, `/insights/forecast`) | Yes: projected, is_at_risk, budget                                                                                                                          | New numbers. Rows for categories expected but not paid yet (0 spent). The new „Над бюджета“ state. "No forecast yet" before day 5 for categories without history.           |
| Hub tile „Прогноза“ (#197, sum of the projected amounts)                                   | Yes                                                                                                                                                         | Same sum, new numbers. Before day 5 with no category forecastable (a new user): the tile's not-yet text (section 7). A category waiting for conversion: no value, as today. |
| AI coach (`AIBudgetCoach`)                                                                 | No: it shows stored insights                                                                                                                                | Nothing                                                                                                                                                                     |
| Nudges (`nudgeEngine`, on saving an expense)                                               | No: spent against the budget thresholds in `budgetResolver`                                                                                                 | Nothing                                                                                                                                                                     |
| Recovery plan (`recoveryPlanner`, `recoveryPlanService`)                                   | No: 3-month averages and its own 30-day plan                                                                                                                | Nothing                                                                                                                                                                     |
| Pushes (weekly digest, re-engagement, …)                                                   | No: no push reads the forecast                                                                                                                              | Nothing                                                                                                                                                                     |
| Budget score (`/api/gamification/score`, `budgetScoreEngine`)                              | No: adherence is spent against the budget. Pace projection was removed in the 2026-07-13 review because it punished lumpy spending, the same fault as here. | Nothing                                                                                                                                                                     |
| Dashboard and categories pages                                                             | Only refresh the forecast's cached data after a change                                                                                                      | Nothing                                                                                                                                                                     |

The route already loads the 3 months before with their dates, so **no new query and no migration** are needed. The change is in the engine, its output type (the forecast can be "none yet", and a row can be exceeded), the card and the hub tile.

## 5. Amounts still waiting for conversion

The rules are unchanged (degradation policy: partial means suppress, never zero-fill):

- A category with an amount this month still waiting for conversion gets **no forecast** (today it gets one from the converted part only, which is too low). The card's existing „not yet converted“ note explains it. The hub total shows no value, as now.
- A category with an amount waiting in the 3 months before has no known history (`knownHistory`, as today), so it follows the rule for categories without history.

## 6. Tests (all in the engine, plus the card and the tile)

1. Rent paid on day 1 in each of the 3 months: forecast 650 on day 2 and on day 23. Not at risk against a 650 budget.
2. Rent due on day 28, paid on the 28th in the 3 months, unpaid on day 15: the category appears with 0 spent and forecast 650.
3. Daily groceries: forecast = spent + the average after-day spending.
4. A new user (no history): day 3 gives no forecast. Day 10 with expenses on 3 or more days: extrapolated. Day 10 with expenses on fewer days: forecast = spent.
5. Day 1: spent + the usual for days 2 to the end of the month.
6. The last day: forecast = spent for every category.
7. Waiting for conversion: this month gives no forecast for that category. In the history, the category is treated as having no history.
8. An explicit budget already exceeded reads „Над бюджета“ with „Над бюджета с {amount}“ (not in the green accent), never „Риск“ or „В рамките“.
9. An occasional category (1 of 3 months) is not expected again.
10. Month lengths: day 30 of a 31-day month against a February in the history; 28 February as the last day.
11. The hub tile: the sum with a not-yet row; nothing forecastable before day 5.

Every new guard gets the usual mutants (with the right red) and an unmutated control.

## 7. Texts (Niki 2026-12-24: F1, F2, F4, F5 approved as drafted; F3 in his wording below)

| #               | Where                                                                                | English                                                                                              | Bulgarian                                                                                |
| --------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| F1              | Badge on a row whose explicit budget is already exceeded (orange-red, before „Риск“) | Over budget                                                                                          | Над бюджета                                                                              |
| F2              | Under that row's forecast, instead of „спрямо вашия бюджет от {amount}“              | _(reuses the approved `budgets.overBy`)_ Over budget by {amount}                                     | _(reuses)_ Над бюджета с {amount}                                                        |
| F3              | The card, before day 5, when some categories have no forecast yet                    | _(Niki's wording)_ Categories with little earlier spending get a forecast from the 5th of the month. | _(Niki's wording)_ Категориите с малко предишни разходи получават прогноза от 5-о число. |
| F4              | The hub tile before day 5 when nothing has a forecast yet                            | From the 5th                                                                                         | От 5-о число                                                                             |
| F5 _(optional)_ | Under a row with 0 spent and a forecast                                              | Usually spent later in the month                                                                     | Обикновено се харчи по-късно през месеца                                                 |

Two display questions (no new text):

- **Q1:** Show the card's forecast in whole euros with „~“ (e.g. „~650 €“), as Niki approved for the hub, instead of cents („876,09 €“)? A forecast is an estimate, and cents claim a precision it does not have. My default: yes. **Niki: yes.**
- **Q2:** Before day 5, a category without history shows its spent amount and no forecast. In the hub total it counts at its spent amount. My default: count it at spent, so one new category does not blank the total of a person with history. **Niki: yes, count it at what is spent so far.**

## 8. What I would build (after approval)

One PR:

- `forecastEngine` gets the method in section 2, `projected_eom: number | null` and a row state (exceeded / at risk / on track / none);
- the card shows the states and texts from section 7;
- the hub tile handles a missing forecast;
- the tests from section 6, with mutants and a control.

No migration. The backtest scripts stay under `scripts/local-only/` for re-running it later. The SQL is read-only, aggregates only.

## 9. Variant C: bills that move by a few days (Niki 2026-12-24)

**The gap in B.** "Spent + what is usually spent after today's day" breaks when a regular bill moves:

- Usually paid on the 28th, paid on the 27th this month: on day 27 it adds the rent again and reads 1300, „Риск“.
- Usually paid on the 1st, not paid yet on day 5: nothing more is expected, so the rent drops out of the forecast.

**Variant C.** A category that behaves like a bill forecasts **max(spent so far, its usual monthly total)**. Everything else is as in B, and on the last day the forecast is what was spent. The thresholds I set, before seeing any production result:

- **A bill:** in each of the 3 months before, **1 or 2 payments**, and **every monthly total within ±20% of their average**. Its usual total is that average.
- **Why 1 or 2 payments:** rent, subscriptions and utilities are paid once a month. 2 allows a split payment or a correction. A third payment makes it spending, not a bill.
- **Why ±20%:** rent and subscriptions are identical every month. Utilities move with the season. ±20% admits that, while groceries, leisure and transport vary far more. Where a bill is paid at less than its usual total, max() overstates it by at most about 20%.
- **Why all 3 months:** a bill skipped in one of the 3 is not regular enough to expect.

The synthetic set gained a fifth person whose bills move with weekends: rent due on the 1st, paid on the next Monday when the 1st falls on a weekend, and 1 to 4 days late in about 3 months of 10. A bill due on the 28th is paid on the Friday before when the 28th falls on a weekend. The person is added last, so the first four keep their random draws. The SQL was checked against the JS on these rows: every column matches. One tie on the ±20% line needed a 1e-9 tolerance in the JS, matching SQL's exact arithmetic.

### C against B (production read-only via `npx supabase@2.105.0 db query --linked`, aggregates only; 2 people, 12 person-months)

| Day | Category-months | Category mean: B / **C** / C2 | Category median: B / C / C2 | Total mean: B / **C** / C2   |
| --- | --------------- | ----------------------------- | --------------------------- | ---------------------------- |
| 5   | 114             | 110.59 / **119.50** / 119.50  | 49.30 / 49.72 / 49.72       | 613.78 / **698.39** / 698.39 |
| 15  | 99              | 68.29 / **78.54** / 68.29     | 17.90 / 21.76 / 17.90       | 310.62 / **395.23** / 310.62 |
| 25  | 85              | 20.77 / **32.72** / 20.77     | 0.00 / 0.00 / 0.00          | 115.00 / **199.61** / 115.00 |

(B's per-category figures differ a little from section 3: a category-month is scored when any variant forecasts something, and C adds 2 of them. B's totals are unchanged.)

### C against B (synthetic, 5 people, 37 person-months)

| Day | Category-months | Category mean: B / **C** / C2 | Category median: B / C / C2 | Total mean: B / **C** / C2   |
| --- | --------------- | ----------------------------- | --------------------------- | ---------------------------- |
| 5   | 149             | 53.02 / **43.28** / 43.28     | 14.67 / 13.00 / 13.00       | 138.71 / **133.34** / 133.34 |
| 15  | 149             | 35.79 / **35.01** / 35.01     | 14.67 / 11.33 / 11.33       | 108.00 / **105.67** / 105.67 |
| 25  | 146             | 36.86 / **19.04** / 19.04     | 3.33 / 2.83 / 2.83          | 126.24 / **63.28** / 63.28   |

**Verdict: C is worse than B on production at every day, on the category mean and the total. Under Niki's rule it is not built.**

**Why (read-only counts on production):**

- Production has only **2 category-months that C calls a bill**: 1 person, 2 categories.
- In both, **nothing was paid that month**. The bill was not paid in the month after either, and not paid early in the month before, so **the bills stopped**.
- Every other category-month is forecast identically by B and C. The whole difference is a stopped bill that C expects once more (507.65 on average), at all three days.
- B was right there by luck: those bills had always been paid by the 5th, so after day 5 B expected nothing.
- **Production has no bill that moved by a few days.** It can show C's cost, not its benefit. The benefit shows only on the synthetic person built for it: day 25 total 63.28 against 126.24.

As before: 2 people show a direction, not a size.

### Suggested: C2, a week of grace

As C, but **an unpaid bill is expected only until 7 days after the latest day of the month it was paid on in the 3 months before**. After that it is taken as skipped or ended, and B applies. A bill with something already spent this month stays max(spent, usual). Seven days covers a weekend plus a public holiday or two.

- Usually paid on the 28th, paid on the 27th: max(650, 650) = 650, not 1300.
- Usually paid on the 1st, unpaid on day 5: still expected (day 5 ≤ 1 + 7).
- A bill that stopped: expected until a week after its usual day, then no longer.

**C2 on production:** equal to B at days 15 and 25. At day 5 it loses like C, because on day 5 a stopped bill that was usually paid by the 5th is still within its week. On day 5 a late bill and a stopped bill look the same; no rule can tell them apart. On the synthetic data C2 equals C, the clear winner, because no synthetic bill stops.

**The trade-off for Niki:**

- **C2:** a late bill stays in the forecast for up to a week after its usual day, and so does a bill that has ended. With F5 (approved), that row reads 0 spent with a forecast and „Обикновено се харчи по-късно през месеца“, so the person can see what is expected.
- **B:** a bill paid a few days late drops out of the forecast, and one paid a day or two early in the window counts twice.

**My suggestion: C2.** The production loss is 1 person's 2 ended bills at day 5. The case it fixes, a bill moved by a weekend, is the one Niki noticed, and production has no example to score yet.

Tests to add for any variant: both cases above (paid on the 27th instead of the 28th; unpaid on day 5 when usually paid on the 1st), a bill that stops, and a bill paid at less than its usual total.

## 10. Decision and build (Niki, 2026-12-24)

**Build C2.** An unpaid regular bill stays expected until 7 days after the latest day it was paid on in the last 3 months, and a bill paid early is never counted twice. The F5 line explains the row. **The small loss at day 5 is accepted:** 2 people are too few to tune on.

**Re-run the backtest once at least 10 people have 6 months of data.** The scripts stay for that: `scripts/local-only/forecast-backtest.mjs` (synthetic, and the reference) and `scripts/local-only/forecast-backtest.sql` (production, read-only, aggregates only). Compare B, C and C2 again, and re-check the thresholds (±20%, 1 or 2 payments, 7 days of grace, day 5, 3 spending days).

What was built (one PR, with this document):

- **`src/lib/ai/forecastEngine.ts`:** rules 1 to 4 as in the file's header. The forecast is `null` when there is none yet (`no_forecast_reason`: `too_early` or `pending_conversion`), and a row carries `is_exceeded` for an explicit budget already exceeded. The ±20% test is done in cents, so a total exactly on the line counts, as in the backtest's SQL. One deviation from the backtest: the engine counts every expense dated this month, including one entered ahead for a later day, as the old engine did. The backtest scored only days up to today.
- **The route:** passes the categories with an amount this month waiting for conversion; those get no forecast.
- **The card:**
  - forecasts in whole units with „~“ (Q1);
  - „Над бюджета“ (F1) with „Над бюджета с {amount}“ (F2) instead of the green budget line;
  - F5 under a row with 0 spent and a forecast;
  - F3 when a category has no forecast yet before the 5th;
  - a row with no forecast shows only what was spent.
- **The hub tile:** a category with no forecast yet counts at what was spent (Q2). Before the 5th, with nothing forecast yet, the tile reads „От 5-о число“ (F4). Amounts waiting for conversion still mean no value.
- **`formatEstimate`** (`src/lib/utils/formatAmount.ts`): one rule for whole-unit estimates, used by the hub and the card.

## 11. Code review of the C2 build (2026-12-24): triage, written before the fixes

Four layers ran on the code diff of commit 12712c0: blind hunter, edge case hunter, verification gap, acceptance auditor. Findings were merged where the claim and the fix were the same. Severity is by consequence for the person reading the forecast.

### Patch

| #   | Severity | Source                 | Finding                                                                                                                                                                                                                                                                                                                                                                                                                          | Fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | -------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | high     | auditor + edge         | A row with **no forecast** (before the 5th, or waiting for conversion) still showed the green „В рамките“ badge and „спрямо вашия бюджет от …“ whenever it had a budget or an average. That claims "on track" with nothing behind it (UI copy rule; section 8's state "none").                                                                                                                                                   | „В рамките“ and the budget line only with a forecast. „Над бюджета“ stays: spending already past the budget is a fact, and a waiting amount can only add to it.                                                                                                                                                                                                                                                                                                                                                           |
| P2  | high     | blind                  | **F5 was false for a late bill.** A bill usually paid on the 1st and unpaid on the 5th read „Обикновено се харчи по-късно през месеца“, but it is usually paid earlier. The card could not tell the cases apart.                                                                                                                                                                                                                 | The engine marks a row `usually_later` only when its expected spending usually comes after today (rule 3: spending after today's day; rule 2: a usual payment day after today). F5 shows only then. A late bill shows 0 spent and its forecast with no line. A text for it would need Niki (D2). *(2026-12-25: decided and built, see the end.)*                                                                                                                                                                                                                          |
| P3  | high     | auditor + blind + edge | **An amount waiting for conversion in the 3 months before silently dropped a bill.** `knownHistory` removes such a category's history, so an unpaid bill falls to rule 4 and vanishes. `waitingInComparison` counts that history row only for a category with spending this month, so the hub showed a total missing the bill with no note. The old method never forecast 0-spent categories, so that filter is now out of date. | A category with a waiting amount this month **or in the 3 months before** gets no forecast (`pending_conversion`). The forecast route counts every waiting history row in `pendingCount`, so the hub total has no value and the card shows the note. This deviates from section 5 bullet 2 ("treated as no history"). The degradation policy (partial: suppress, never zero-fill) governs, and bullet 2 would produce exactly a silent partial. `waitingInComparison` itself is unchanged; the score route still uses it. |
| P4  | medium   | blind                  | A row whose amount this month is waiting showed „Изразходвано 0,00 €“ (or the converted part), a zero-fill. „Над бюджета с …“ would likewise be computed from a partial sum.                                                                                                                                                                                                                                                     | For a row waiting this month: no spent figure and no over-by amount. The badge stays if the converted part alone already exceeds the budget.                                                                                                                                                                                                                                                                                                                                                                              |
| P5  | medium   | blind + edge           | **Expenses entered ahead for a later day were counted twice.** Rule 3 added the usual after-today spending on top of them, and rule 4 counted their days as spending days.                                                                                                                                                                                                                                                       | Rule 3: spent up to today + the larger of what is already entered for later days and the usual after-today amount. Rule 4: the spending days and the daily rate come from days up to today, and the forecast is never below everything entered this month. Rule 2 keeps max(all spent, usual).                                                                                                                                                                                                                            |
| P6  | medium   | verification + blind   | Boundaries not pinned (mutants would survive): `MIN_DAY` (days 4 and 5), a 2-payment bill counting as a bill, rule 2's `spent > 0` clause past the grace week, test 7's history half, the over-by line's colour, `formatEstimate`'s unknown-currency fallback.                                                                                                                                                                   | Tests for each, and mutants run on them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P7  | low      | auditor                | The ±20% test rounded each side to cents on its own, up to 1 cent looser than the SQL it claims to match.                                                                                                                                                                                                                                                                                                                        | The same rule as the JS reference: `abs(total − usual) ≤ 0.2 × usual + 1e-9`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P8  | low      | edge                   | The engine listed expected bills for a month whose input held only income (the old `[]` contract and its test were dropped). The route asks for expenses only, so this is not reachable today.                                                                                                                                                                                                                                   | Restore `[]` when the month has no expense.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P9  | low      | blind                  | The spoken label began with „~“, read as "tilde" or skipped.                                                                                                                                                                                                                                                                                                                                                                     | The label reads „Прогноза: 650 €“ without the „~“. "Прогноза" already says it is an estimate. No new text.                                                                                                                                                                                                                                                                                                                                                                                                                |
| P10 | low      | blind                  | The over-by line (amber `warning.fg`) did not match the red „Над бюджета“ badge.                                                                                                                                                                                                                                                                                                                                                 | The over-by line in `danger.fg`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P11 | low      | blind                  | Test title and engine header quoted 10,075 and 876 without saying those are for a 31-day month (the test runs in June). The header's rule 4 sentence did not parse. Neither the type nor the header said why an average never reads as exceeded.                                                                                                                                                                                 | Fix the wording, and comment that the average is not a limit the person set.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P12 | low      | auditor                | Mutant results were not recorded in this document.                                                                                                                                                                                                                                                                                                                                                                               | Recorded below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Decision needed (for Niki; nothing changed for these) (decided 2026-12-25: see the end)

- **D1, before the first expense of the month.** The route and card hide the forecast until the month has an expense (unchanged: progressive disclosure, „Ще се появи след първите разходи“). So on the 1st with nothing entered yet, the rent due on the 28th is not shown. C2 could show it. My default: keep the gate as it is.
- **D2, a text for a late bill.** A bill past its usual day but within its week of grace shows 0 spent and its forecast with no explanation, since F5 would be false (P2). A line such as „Обикновено вече е платено“ (EN: "Usually paid by now") needs Niki's approval.

### Defer (limits of the method, written down; not regressions)

- **A bill paid early across the month boundary** (rent for the 1st paid on the 31st): one history month has two payments and the next none, so for 3 months the category is not a bill and falls to rule 3, where an early payment can count twice. Niki's two cases were within a month.
- **Under 3 months of history there are no bills** (rule 2 needs all 3 months), so for a newer person a bill paid a day early can still count twice under rule 3. The same applies to a bill skipped in 1 of the 3 months.
- **max(spent, usual) undercounts a one-off in a bill's category** while the bill is unpaid (a 1000 deposit in Rent: forecast 1000, not 1650). This is the price of "never counted twice".
- **The backtest scripts re-implement the rules** rather than importing the engine, and differ on purpose in small ways (entered-ahead rows, before the 5th, waiting amounts). Before the re-run at 10 people × 6 months, port the engine's rules (or import `forecastCategory`) so the scores are for the shipped method.
- **All of this month's expenses waiting for conversion** (pre-existing): the route answers `hasCurrentMonthData: false`, so the card hides and the hub tile says „Ще се появи след първите разходи“ although there is spending. This was the same before C2.

### Dismissed (11)

- Unused imports (lint is clean).
- The document and scripts "missing" (they are in the commit; the review diff left them out on purpose).
- Pending income rows (the route queries expenses only).
- The month filter against today (the route derives the month from the same `today`).
- Exceeded from a partial sum (a waiting amount can only add to it; P4 covers the amount).
- Two namespaces for the tile (`insightsHub.tile.*` is where the 17-4 hub texts live).
- Other readers of `projected_eom` (section 4 lists them; none other).
- An old open tab receiving `null` (transient deploy skew; it reloads with the new bundle).
- Average-based "exceeded" (by design; P11 documents it).
- A risk badge without a figure (the route always sends the base currency; P1 covers the no-forecast case).
- "Over budget" said twice (F1 and F2 are Niki's approved texts).

### After the fixes: the mutants (P12)

Run with `$TEMP/mutmulti.py`, which restores files from copies, on the forecast suites (engine, card, hub topics, route, `formatEstimate`). Unmutated control: `Tests: 131 passed, 131 total`. Every mutant below was red on the test named for it.

- **C2 rules:**
  - F1, rule 1 (the last day);
  - F2, max(spent, usual) changed to spent + usual;
  - F3, no grace limit;
  - F4, the ±20% test dropped;
  - F5, any number of payments is a bill;
  - F6, a skipped month still a bill (red on the new-person test: an empty history is the only case it changes);
  - F8, 1 month enough for rule 3;
  - F10, always extrapolated;
  - F11, a waiting amount this month ignored;
  - F12, an average "exceeded";
  - F13, exceeded at the budget itself;
  - F14, exceeded not sorted first;
  - F15, an unpaid bill left out.
- **The card, tile and route:**
  - F17, no „Над бюджета“;
  - F18, the forecast in cents;
  - F20, F3 for a waiting amount;
  - F21, the tile counting a missing forecast as 0;
  - F22, no F4;
  - F23, this month's waiting categories not passed.
- **The review fixes:**
  - R1, „В рамките“ without a forecast;
  - R3, over-by from a partial sum;
  - R4, the partial spent figure shown;
  - R5, F5 for a late bill;
  - R6, spoken with „~“;
  - R7, over-by in amber;
  - R8, a late bill "usually later";
  - R9, rule 3 always "usually later" (first survived: the test's history was a bill; fixed);
  - R10, entered-ahead counted twice;
  - R11, entered-ahead days as spending days;
  - R12, rule 4 below what is entered (a test was added for it);
  - R13, a waiting history ignored;
  - R14, an unpaid bill with waiting history listed;
  - R15, an income-only month not `[]`;
  - R16, day 5 too early;
  - R17, a 2-payment bill not a bill;
  - R18, a partly paid bill dropping after the week of grace;
  - R19, the ±20% line in floating point;
  - R20, waiting history not counted;
  - R21, waiting-history categories not named.
- **R2 survived and the guard was removed.** `!isExceeded` in the budget-line condition could never change the output: the over-by line already takes that place on an exceeded row with a forecast, and a waiting row has no forecast.

## Niki's answers to D1 and D2 (2026-12-25), and the build

- **D1: keep the card hidden on the 1st until the first expense.** No code change: the gate stays
  (`computeEndOfMonthForecasts` returns `[]` for a month with no expense, pinned by "returns []
  when the month has no expenses at all").
- **D2: the line, slightly reworded:** EN "Usually paid by now" / BG „Обикновено вече е платено
  по това време“. Built on branch `feat/forecast-late-bill`:
  - the engine's estimate gains `usuallyPaidByNow`: rule 2 (a bill), nothing paid in the category
    this month, its latest usual day is BEFORE today (on the day itself neither line: the day is
    not over), and it is still expected (within the week of grace). Everything else: false;
  - the API row carries `usually_paid_by_now` (optional: a response cached by an older build has
    none, and then no line);
  - the card shows the line when nothing is spent and there is a forecast, under the figures,
    like F5. Writing the card's test found that the box holding these lines only rendered when
    one of the other lines did: the new line was never visible. Fixed (the box now includes it).

### Evidence

- Engine and card suites: `Tests:       75 passed, 75 total` (engine: the day before / on / after
  the usual day, the last day of grace, past grace, partly or fully paid, a bill paid twice a
  month, not a bill; through `computeEndOfMonthForecasts`; card: shown, and not when something
  is spent, there is no forecast, or an older cached response has no field).
- Mutants, restored from copies, each red on the test named for it (control
  `Tests:       75 passed, 75 total`): F1 the line on the usual day itself
  `Tests:       1 failed, 74 passed, 75 total`; F2 although something is paid (1); F3 the flag not
  passed to the card (1); F4 the card line although something is spent (1); F5 the line box
  without the new line, the bug above (1); F6 the line without a forecast (1). These were renamed
  L1-L6 in the review (F1-F5 are the texts); verbatim lines below.
- Screenshots, `epic-17/forecast-late-bill-screens/` (`scripts/local-only/forecast-late-bill-look.mjs`,
  local stack, Bulgarian; rent 650 € paid on the 22nd of each of the last three months, not yet
  this month; today the 25th): before (main at 2f9a848) `"Наем В РАМКИТЕ Изразходвано 0,00 €
  Прогноза ~650 €"`; after `"… Прогноза ~650 € Обикновено вече е платено по това време"`.

### Review triage (2026-12-25, four layers: BH, EC, VG, AA), written before any fix

VG found no verification gap. Mutants of this change are named L1-L8 below (F1-F5 are the texts).

| # | sev | source | finding | route / action |
|---|---|---|---|---|
| L-T1 | medium | EC+BH+AA | "Its usual day" is the LATEST payment day of the 3 months (as F5 has always used it). One late month (days 1, 1, 28) makes a bill due on the 1st read "usually spent later" until the 28th and never "usually paid by now"; a bill paid on the 1st and 15th with the first part missed reads "usually later" on day 10. | **decision needed (Niki):** proposal: the usual day is the median of the three months' last payment days, for both lines (the week of grace still counts from the latest). It changes F5's approved behaviour too, so not changed without him. |
| L-T2 | low | EC+BH | On the last day of the month rule 1 runs first: an unpaid bill still within its week of grace leaves the card, with its line. | **defer:** C2's rule 1, not this change (written under the method's limits). |
| L-T3 | low | EC+BH | The two lines exclude each other only inside the engine: a malformed payload would show both; the card test that "usually later" is absent could not fail (it passed `usually_later: false`). | **patch:** the card shows at most one, "paid by now" winning; the test passes both true. |
| L-T4 | low | EC+BH | The look script runs on the last day (where rule 1 hides the row) and asserts nothing, so a wrong "after" passes; its header does not say how "before" was taken. | **patch:** refuses the last day, fails an "after" without exactly one line; header completed. |
| L-T5 | low | BH+AA | The record: mutant lines not verbatim; mutant names clash with the texts F1-F5; F3's label is wrong (the engine row, not the card); the header, section 11 P2 and "Decision needed" still read D1/D2 as open. | **patch (record).** |
| L-T6 | low | BH | No mutant for the other returns (rules 1, 3, 4, waiting) turning the flag on. | **patch:** mutants L7, L8. |
| L-T7 | low | BH | No full gate result recorded (types, lint, format, en/bg parity). | **patch:** `npm run verify`. |
| L-T8 | low | BH | An entry dated ahead (rent entered today for a later day) hides the line: right (it is handled), but not pinned. | **patch:** a test. |
| L-T9 | low | BH | The card test title quotes the Bulgarian text while it checks the key. | **patch:** the title says what it checks. |

**For Niki (information, no change):** on the usual day itself neither line shows (the day is not over); a late bill with no budget can read „В рамките“ next to the new line (the badge compares the forecast, which includes the bill, with the usual amount); the line has the same quiet colour as F5 and no date (proposal, if wanted: "Usually paid by the 22nd").

**Dismissed (3):** "today" in UTC (the route uses the person's own date, `resolveClientToday`); a saved response carries the day's flags until it is fetched again (as every row of the card, by design of the cache); groceries on fixed days could read as a bill (the "after" check found exactly one such line, on the rent row).

### Fixes after the review

L-T3 the card shows at most one of the two lines ("paid by now" wins), and its test passes both
flags; L-T4 the look script refuses the month's last day, fails an "after" without exactly one
line, and its header says how "before" is taken; L-T5 the header, section 11 P2 and "Decision
needed" point here, mutants renamed L1-L8; L-T6 mutants L7, L8; L-T8 an entry dated ahead is
pinned; L-T9 the card test's title says what it checks. (The screenshots above were taken before
the script's new assertion; their checks then showed the line on exactly one row.)

Mutants after the fixes, verbatim (control `Tests:       75 passed, 75 total`):
```
       Tests:       75 passed, 75 total
  ### L1 "paid by now" on the usual day itself
       ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › on its usual da
       Tests:       1 failed, 74 passed, 75 total
  ### L2 although something is paid (or entered ahead)
       ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › not once someth
       Tests:       1 failed, 74 passed, 75 total
  ### L3 the engine row drops the flag
       ● the forecast (method C2) › Niki's cases › rent usually on the 1st, not paid by the 5th: listed as expected, "usually paid by now" (Niki, 2026-12-25)
       Tests:       1 failed, 74 passed, 75 total
  ### L4 the card line although something is spent
       ● BudgetForecast › forecast C2 states › no "usually paid by now" line when something is spent
       Tests:       1 failed, 74 passed, 75 total
  ### L5 the line box without the new line
       ● BudgetForecast › forecast C2 states › a late bill within its week of grace shows the usuallyPaidByNow line, and only that one (Niki, 2026-12-25)
       Tests:       1 failed, 74 passed, 75 total
  ### L6 the line without a forecast
       ● BudgetForecast › forecast C2 states › no "usually paid by now" line when there is no forecast
       Tests:       1 failed, 74 passed, 75 total
  ### L7 rule 3 (not a bill) turns the flag on
       ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › past its week o
       ● the forecast (method C2) › the review of 2026-12-24 › "usually paid by now": a bill not paid yet, past its usual day, within grace › never for spend
       Tests:       2 failed, 73 passed, 75 total
  ### L8 both lines at once (no exclusion)
       ● BudgetForecast › forecast C2 states › a late bill within its week of grace shows the usuallyPaidByNow line, and only that one (Niki, 2026-12-25)
       Tests:       1 failed, 74 passed, 75 total
```

`npm run verify` (worktree, `TZ=UTC` as CI runs: before #204 the cache test fails locally between
local and UTC midnight):
```
files linted: 857   errors: 0   warnings: 0 (max 0)
All matched files use Prettier code style!
Test Suites: 37 skipped, 363 passed, 363 of 400 total
Tests:       270 skipped, 4581 passed, 4851 total
verify: OK for the CI test job ONLY - the RLS suite did NOT run (see the banner above)
```

## 12. A complete bill (Niki, 2027-01-01)

**The rule.** A regular bill is COMPLETE when this month already has as many payments as the highest count in any of the 3 months before. Its forecast is then what was spent, not max(spent, usual). Paid twice a month with one payment made, it is not complete and keeps max(spent, usual).

**Why.** Before 650, 690, 700; budget 650; paid 650: the forecast said 680 and „Риск“ for a bill already paid within its budget, while /budgets and the message after saving said nothing. Now the figure itself is 650.

**Built:** `isCompleteBill()` in `src/lib/budgets/regularBill.ts`, next to the one definition of a bill; rule 2 of `forecastEngine.ts` uses it. A payment entered ahead for later this month counts as a payment, as its amount already counted as spent.

### Backtest: the current method (C2) against this one (C3)

Both scripts of section 3 have the variant. The SQL was checked against the JS on the synthetic rows (local database): every column matches.

**Production** (read-only, aggregates only, 2027-01-01; 2 people, 13 person-months): **identical at every day.** It has 2 category-months of a bill at each scored day, both of bills that stopped, so no complete bill.

| Day | Category-months | Complete bills | Category mean: C2 / C3 | Category median: C2 / C3 | Total mean: C2 / C3 |
| --- | --------------- | -------------- | ---------------------- | ------------------------ | ------------------- |
| 5   | 126             | 0              | 189.10 / 189.10        | 50.00 / 50.00            | 1420.25 / 1420.25   |
| 15  | 111             | 0              | 153.57 / 153.57        | 21.76 / 21.76            | 1068.93 / 1068.93   |
| 25  | 96              | 0              | 35.53 / 35.53          | 0.00 / 0.00              | 226.82 / 226.82     |

**Synthetic.** One set of random draws is too noisy to compare two methods this close (in the script's own set the total at day 15 is 101.15 / 103.21, at day 25 56.69 / 57.13: worse). So: the mean over 300 sets (`synthetic(1000 + i * 7919)`; `node scripts/local-only/forecast-backtest.mjs --sets 300`, with `--bills` or `--user parts`). A sixth person was added, last, whose bills are paid twice a month, or usually once but in two parts in about 1 month of 5: the case this rule gets wrong, because the first part already counts as complete.

| Mean error, C2 / C3                     | Day 5         | Day 15        | Day 25        |
| --------------------------------------- | ------------- | ------------- | ------------- |
| per category, all six people            | 43.22 / 43.22 | 33.62 / 33.50 | 19.75 / 19.38 |
| total, all six people                   | 117.86 / 117.87 | 92.35 / 92.45 | 54.97 / 54.85 |
| **bills only**, per category            | 3.25 / 3.25   | 2.49 / 2.22   | 2.21 / 1.40   |
| **bills only**, total                   | 5.87 / 5.87   | 4.50 / 4.01   | 3.98 / 2.52   |
| per category, the added person alone    | 42.39 / 42.40 | 32.53 / 33.04 | 18.98 / 18.41 |

**Verdict: not worse.** On synthetic bills clearly better from day 15 on; on whole totals the two are equal within noise (groceries decide them). **Production has no complete bill yet, so it says nothing about this rule, for or against.** The cost is the bill paid in parts: between its parts the forecast shows only the first one.

### The three agree

`regularBill.test.ts` runs the same bill through the forecast, the budget status and the message after saving: within the budget, exactly at it and above it. With a budget that is only the usual average (none set), a bill paid above the average still reads „Риск“, and the message after saving says it is over the usual: also the same.

The settings text: „Известяване, когато разходите в категория наближат или надхвърлят бюджета или обичайното“ / "Notify when spending in a category nears or goes over its budget or your usual amount".

### Review, 2027-01-02: four layers, triage written before the fixes

**For Niki to decide (built as he worded it, not changed):** "complete" looks only at the NUMBER of payments. A small payment in the same category before the bill itself (a 10 € key before a rent of 650), or the first of two parts, also counts, and then the forecast is 10 € with the rent unpaid, where it was 650. A floor on the amount closes it: complete only when what is paid is also at least 80% of the usual total (the same ±20% that makes it a bill). Measured below as C4.

**Fixed here:**

1. "The three agree" was not true to the cent: the forecast added and compared unrounded amounts, the budget and the message work in cents. 120.15 + 0.15 against a budget of 120.30 read "exceeded", and an unpaid bill of 100, 100, 101 read „Риск“ against its own average. The forecast now compares cents. Older than this story, but the claim is this story's.
2. The backtest's 300 sets, "bills only" and "one person" came from code that was not in the script. Now: `--sets 300`, `--bills`, `--user parts`.
3. Tests missing: a bill in two parts through all three, a bill with no budget set, the settings text in Bulgarian.
4. The English settings text ended unfinished: "its budget or the usual" is now "its budget or your usual amount".
5. Comments still said "method C2".

**Said more exactly:** production has no complete bill, so it says nothing about this rule, neither better nor worse. On the synthetic totals of all categories day 15 leans worse by 0.10 (1.8 standard errors) and day 25 is better by 0.12; the bills themselves are never worse.

**Accepted, follows from the rule or older than it:** a bill paid in two parts in ONE of the 3 months keeps „Риск“ when it is then paid in one, until that month leaves the 3; a bill with no budget set, paid above its average, reads „Риск“ (the message after saving says the same); a payment entered ahead counts in the app and not in the backtest; a payment that converts to 0.00 counts as one.

**Rejected:** a test that ties the script to the engine: the script is a one-off measurement, and two reviewers rebuilt its figures.

**The floor, measured (C4; not built at that point, built on 2027-01-02, see below).** Mean error over the same 300 sets, C2 / C3 (built) / C4:

| | Day 5 | Day 15 | Day 25 |
| --- | --- | --- | --- |
| total, all six people | 117.86 / 117.87 / 117.86 | 92.35 / 92.45 / **92.30** | 54.97 / 54.85 / 54.87 |
| bills only, total | 5.87 / 5.87 / 5.87 | 4.50 / 4.01 / **3.55** | 3.98 / **2.52** / 2.79 |
| per category, the person who pays in parts | 42.39 / 42.40 / 42.39 | 32.53 / 33.04 / **32.14** | 18.98 / 18.41 / 18.42 |

Better at day 15, slightly worse at day 25 (a bill really lower than usual by more than 20% keeps its old figure). The sets have no small extra payment, the case it is mainly for.

**After the fixes:** 6 mutants, each red in its own test, and a control: `Tests:       357 passed, 357 total`.

### The 80% floor: Niki's decision, 2027-01-02 (C4, in the app)

"A bill is complete when this month has at least as many payments as the highest count in the 3 months before AND at least 80% of the usual amount is spent."

Built in `isCompleteBill()`: 10 € before a rent of 650 leaves the forecast at 650; exactly 80% (520) is complete; 519.99 is not.

The same backtest, run again with the same rows and sets. The SQL gained the variant and was compared with the script on the synthetic rows: 63 figures, 0 differences.

| Mean error, main (C2) / count only (C3) / with the 80% (C4) | Day 5 | Day 15 | Day 25 |
| --- | --- | --- | --- |
| production, total (read-only, 13 person-months, 2 people) | 1420.25 / 1420.25 / 1420.25 | 1068.93 / 1068.93 / 1068.93 | 226.82 / 226.82 / 226.82 |
| 300 synthetic sets, **bills only**, total | 5.87 / 5.87 / 5.87 | 4.50 / 4.01 / 3.55 | 3.98 / 2.52 / 2.79 |
| 300 synthetic sets, bills only, per category | 3.25 / 3.25 / 3.25 | 2.49 / 2.22 / 1.97 | 2.21 / 1.40 / 1.55 |
| 300 synthetic sets, all categories, total | 117.86 / 117.87 / 117.86 | 92.35 / 92.45 / 92.30 | 54.97 / 54.85 / 54.87 |
| the script's single default set, total | 118.67 / 118.44 / 118.44 | 101.15 / 103.21 / 101.64 | 56.69 / 57.13 / 56.79 |

**Not worse than main for bills: better at day 15 and day 25, equal at day 5.** Against the count alone it is better at day 15 and a little worse at day 25: a bill that really came to less than 80% of the usual is now expected in full until the month ends. Production still has no complete bill (2 bill rows a day, 0 complete, 0 where the methods differ), so it says nothing about this rule.

Mutants: 10, each red in its own test (the 80% removed: 4 tests; "more than" instead of "at least": 3; the count removed: 3), and a control: `Tests:       366 passed, 366 total`.
