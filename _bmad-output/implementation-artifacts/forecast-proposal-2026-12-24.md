# The end-of-month forecast: what is wrong, and a proposed method (2026-12-24)

Status: **PROPOSAL, nothing built.** Niki decides the method and the texts (section 7) before any code changes.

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

## 7. Texts for Niki's approval

| #               | Where                                                                                | English                                                                       | Bulgarian                                                         |
| --------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| F1              | Badge on a row whose explicit budget is already exceeded (orange-red, before „Риск“) | Over budget                                                                   | Над бюджета                                                       |
| F2              | Under that row's forecast, instead of „спрямо вашия бюджет от {amount}“              | _(reuses the approved `budgets.overBy`)_ Over budget by {amount}              | _(reuses)_ Над бюджета с {amount}                                 |
| F3              | The card, before day 5, when some categories have no forecast yet                    | Categories without earlier spending get a forecast from the 5th of the month. | Категориите без предишни разходи получават прогноза от 5-о число. |
| F4              | The hub tile before day 5 when nothing has a forecast yet                            | From the 5th                                                                  | От 5-о число                                                      |
| F5 _(optional)_ | Under a row with 0 spent and a forecast                                              | Usually spent later in the month                                              | Обикновено се харчи по-късно през месеца                          |

Two display questions (no new text):

- **Q1:** Show the card's forecast in whole euros with „~“ (e.g. „~650 €“), as Niki approved for the hub, instead of cents („876,09 €“)? A forecast is an estimate, and cents claim a precision it does not have. My default: yes.
- **Q2:** Before day 5, a category without history shows its spent amount and no forecast. In the hub total it counts at its spent amount. My default: count it at spent, so one new category does not blank the total of a person with history.

## 8. What I would build (after approval)

One PR:

- `forecastEngine` gets the method in section 2, `projected_eom: number | null` and a row state (exceeded / at risk / on track / none);
- the card shows the states and texts from section 7;
- the hub tile handles a missing forecast;
- the tests from section 6, with mutants and a control.

No migration. The backtest scripts stay under `scripts/local-only/` for re-running it later. The SQL is read-only, aggregates only.
