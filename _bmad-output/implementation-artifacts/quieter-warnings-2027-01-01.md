# Quieter warnings (Niki, 2027-01-01)

Status: review. One PR from main (287f909). No migration, no new API request.

## The request

1. "Possibly unused" gets the same condition as overdue: only if the person recorded other
   expenses after the due day. The shared rule, not a second copy.
2. A category that is a REGULAR BILL by the forecast's rule 2 gives no warning while its spending
   is at or below its budget: normal on /budgets, not in the home attention slot. Above the budget
   it warns as before. Every other category keeps 80% up to and including 100%. One definition,
   shared with the forecast. A new bill without 3 months of history still warns (accepted).
3. The home Прогноза tile: „~{amount} разходи“ with „за целия месец“ on the line below, if the
   figure is the whole month's expected expenses including what is already spent.

## What was built

- **1:** `flagUnusedSubscriptions` takes the late ones (`isChargeLate`) and, only when there are any,
  reads the person's latest expense and asks `isOverdue`, the rule kept ones leave the totals by.
- **2:** `src/lib/budgets/regularBill.ts` holds the one definition; the forecast's rule 2 uses it
  (moved out of forecastEngine.ts, unchanged), and so do `budgetStatusFor` (its third argument is
  required, so no caller can forget) and `evaluateNudge`. `/api/budgets` reads the 3 months before
  in parallel with what it read already; if that read fails, no category is known to be a bill and
  each keeps the ordinary rule (enrichment: logged, never a 500).
- **3:** confirmed by test: the forecast's total is the whole month's expected expenses, including
  what is already spent, never below it, and equal to it on the last day. So the tile says so, as
  asked. Two limits: on days 1 to 4 a category with little history counts only at what is spent so
  far, and spending in a category the person can no longer see (they left a household) is not in it.
  The Анализи hub's forecast row keeps „~{amount} до края на месеца“ (not asked; reported).

## Every place with an 80% threshold

| Place                                                        | Follows the new rule                                                                                                                                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/budgets` status: the /budgets cards                    | yes                                                                                                                                                                                                             |
| the home attention slot ("near its limit")                   | yes (reads that status)                                                                                                                                                                                         |
| the budget line on a category card                           | yes (reads that status)                                                                                                                                                                                         |
| the message after saving an expense (SmartNudge)             | yes (same definition)                                                                                                                                                                                           |
| the push sent with that message                              | yes (sent only when there is a message)                                                                                                                                                                         |
| that message when no budget is set (80% of the usual amount) | yes: a bill says nothing up to its usual amount                                                                                                                                                                 |
| the home Бюджети tile                                        | no threshold: counts only budgets that are over                                                                                                                                                                 |
| the forecast's "at risk"                                     | no 80%, unchanged: compares the expected month with the budget. It can say at risk for a bill ALREADY paid within its budget: history 650, 690, 700, budget 650, paid 650 gives 680 expected. Decided 2027-01-01: it stops (forecast-proposal-2026-12-24.md, section 12) |
| the budget score                                             | no 80%                                                                                                                                                                                                          |

## Evidence

Mutants (`mutmulti.py`, files restored from copies):

```
### Q1 three payments a month are a bill
     ● isRegularBill › three payments in one month: [ [Object], [Object], [Object] ]
     Tests:       1 failed, 15 passed, 16 total
### Q2 two months are enough
     Tests:       16 passed, 16 total
### Q3 a history with waiting amounts is known
     ● regularBillCategories › an amount still waiting for conversion: its history is not known, so not a bill
     Tests:       1 failed, 15 passed, 16 total
### Q4 a bill warns at 80% again
     ● the three that must agree › a bill at or below its budget: normal, and nothing said after saving it
     Tests:       1 failed, 15 passed, 16 total
### Q5 a bill above its budget is fine too
     ● the three that must agree › a bill above its budget warns exactly as any other category
     Tests:       1 failed, 15 passed, 16 total
### Q6 the message still says it for a bill
     ● the three that must agree › a bill at or below its budget: normal, and nothing said after saving it
     Tests:       1 failed, 15 passed, 16 total
### Q7 the message is silent above the budget
     ● the three that must agree › a bill above its budget warns exactly as any other category
     Tests:       1 failed, 15 passed, 16 total
### Q8 /budgets: no category is a bill
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › 650 of 650, a bill
     Tests:       1 failed, 24 passed, 25 total
### Q9 /budgets: a failed history is a 500
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › the history cannot be read: the ordinary rul
     Tests:       1 failed, 24 passed, 25 total
### Q10 /budgets: this month counts as history
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › asks for the 3 months before, own expenses,
     Tests:       1 failed, 24 passed, 25 total
### Q11 POST: never says it is a bill
     ● the message after saving: told whether the category is a regular bill (Niki, 2027-01-01) › one payment a month of 650: [ '-01' ]
     Tests:       1 failed, 15 passed, 16 total
### Q12 flag: a late charge is enough
     ● flagUnusedSubscriptions › a late charge, nothing recorded at all: flagged 0
     ● flagUnusedSubscriptions › a late charge, the latest expense before the due day: flagged 1
     ● flagUnusedSubscriptions › a late charge, the latest expense ON the due day: flagged 2
     Tests:       3 failed, 73 passed, 76 total
### Q13 flag: the latest expense always read
     ● flagUnusedSubscriptions › with no late charge the latest expense is not asked for
     Tests:       1 failed, 75 passed, 76 total
### Q14 tile: back to 'by the end of the month'
     ● HomeTiles › Прогноза: expenses of the whole month, on two lines, never „до края“ next to „Остават“ (Niki, 2027-01-01)
     Tests:       1 failed, 10 passed, 11 total
```

Q2 survived at first: with an average over 3 months, a 2-month history failed the ±20% check
anyway, so the length check was never what decided. The average is now over the months given, and
the same mutant is caught; with a control:

```
### CONTROL (comment only)
     Tests:       67 passed, 67 total
### Q2 two months are enough
     ● isRegularBill › two months of history (a new bill): [ [Object], [Object] ]
     Tests:       1 failed, 66 passed, 67 total
```

After the review fixes (R6 and R12 survived at first: the test fed both reads the same rows, and its
clock was already in the next month in this machine's time zone; both tests corrected):

```
### CONTROL
     Tests:       123 passed, 123 total
### R1 a cut history is believed
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › a history cut at the 1000 rows the API answe
     Tests:       1 failed, 26 passed, 27 total
### R2 flagged ones never looked at again
     ● flagUnusedSubscriptions › flags subscription as unused when overdue by >1.5x interval
     Tests:       1 failed, 79 passed, 80 total
### R3 the flag never comes off
     ● flagUnusedSubscriptions › one already flagged, nothing recorded since its due day
     ● flagUnusedSubscriptions › one already flagged, nothing recorded at all
     ● flagUnusedSubscriptions › one already flagged, a charge that is not late any more
     Tests:       3 failed, 77 passed, 80 total
### R4 a changed row overwritten
     ● flagUnusedSubscriptions › flags subscription as unused when overdue by >1.5x interval
     ● flagUnusedSubscriptions › one already flagged, nothing recorded since its due day
     ● flagUnusedSubscriptions › one already flagged, nothing recorded at all
     ● flagUnusedSubscriptions › one already flagged, a charge that is not late any more
     Tests:       4 failed, 76 passed, 80 total
### R5 an unflagged one counted as flagged
     ● flagUnusedSubscriptions › one already flagged, nothing recorded since its due day
     ● flagUnusedSubscriptions › one already flagged, nothing recorded at all
     ● flagUnusedSubscriptions › one already flagged, a charge that is not late any more
     Tests:       3 failed, 77 passed, 80 total
### R7 POST: never a bill
     ● the message after saving: told whether the category is a regular bill (Niki, 2027-01-01) › one payment a month of 650
     Tests:       1 failed, 15 passed, 16 total
### R6 POST: this month's rows as the history
     ● the message after saving: told whether the category is a regular bill (Niki, 2027-01-01) › one payment a month of 650
     Tests:       1 failed, 15 passed, 16 total
### R8 the tile loses the figure
     ● amounts still waiting for conversion: no value, never a partial figure › forecast: a category with no forecast yet counts at what was spent (Q2)
     Tests:       1 failed, 28 passed, 29 total
### R9 the figure is only what is spent
     ● amounts still waiting for conversion: no value, never a partial figure › forecast
     ● amounts still waiting for conversion: no value, never a partial figure › forecast: a category with no forecast yet counts at what was spent (Q2)
     Tests:       2 failed, 27 passed, 29 total
### R10 the slot looks at the percentage
     ● AttentionSlot › a budget spent to its limit but NORMAL (a regular bill) does not take the slot
     Tests:       1 failed, 13 passed, 14 total
### R11 only a budgeted bill is silent
     ● evaluateNudge › a regular bill (Niki, 2027-01-01) › says nothing up to its baseline (historical_average), and speaks above it
     Tests:       1 failed, 15 passed, 16 total
### R13 every late one judged by the first
     ● flagUnusedSubscriptions › each late one is judged by its own due day
     Tests:       1 failed, 80 passed, 81 total
### R14 an unknown history not logged
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › the history cannot be read: the ordinary rul
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › a history cut at the 1000 rows the API answe
     Tests:       2 failed, 26 passed, 28 total
### R12 the server's day decides the months
     ● GET /api/budgets › a regular bill (the forecast rule 2) is normal up to its budget (Niki, 2027-01-01) › the person's day decides the months, not the
     Tests:       1 failed, 27 passed, 28 total
```

CI's database run failed once on this PR (1 of 274, `currency-notes.rls.test.ts`): its test category
cost exactly 100 once a month, which the new rule rightly calls a bill, so the message it expected at
95 did not come. Its history now varies (60, 100, 140, the same average); what it tests, the waiting
amounts, is unchanged. I had pushed without running the database suites locally.

Cost, both builds (a scratch timing script, interleaved; the page with `scripts/local-only/home-look.mjs`;
measured before the review fixes, which add no read to these routes) (production builds on the local stack, the same person, asked in turn, 60
requests each):

| Route                        | before (287f909)         | after                    |
| ---------------------------- | ------------------------ | ------------------------ |
| `/api/budgets`               | median 82.2 ms, p90 93.8 | median 82.5 ms, p90 93.7 |
| `/api/attention` (untouched) | median 78.4 ms, p90 83.7 | median 78.5 ms, p90 82.7 |

The home page makes 10 API calls before and after, on a phone and on desktop, for a light and a
heavy account. `/api/attention` reads no budget, so this change does not touch it. (The local
database is on the same machine; production's extra query runs in parallel with the two others.)

Screenshots (`epic-17\quieter-warnings-screens`): the home page at 360 px in Bulgarian and English
and at 430 px. The tile wraps onto two lines ("~1525 €" / "разходи") and nothing is cut off.

## Review (four layers) and triage, written before any fix

Blind Hunter (B), Edge Case Hunter (E), Acceptance Auditor (A), Verification Gap (V).

Patch:

- **T1 (B1, E4)** the 3-month history read can be cut at the API's 1000 rows without saying so, and
  a cut history can call the wrong category a bill. A full 1000 rows = history not known: ordinary
  rule, logged.
- **T2 (B2, E3)** rows flagged "possibly unused" by the old rule are never looked at again. The one
  rule now also takes the flag away when it is no longer true (`unused` is only ever set by the
  system; the person's own choices, kept and removed, are not touched).
- **T3 (A1)** this record was wrong: the forecast can say "at risk" for a bill ALREADY paid within its
  budget (it expects the usual amount, 680, against a budget of 650). Row corrected; the forecast's
  rule is unchanged; decision for Niki.
- **T4 (B4, E8, E9)** the record said "every category's expected spending, never less than what is
  spent". On days 1 to 4 a category with little history counts at what is spent so far, and
  spending in a category the person can no longer see (they left a household) is not in the figure.
  Statement corrected; the first is reported to Niki.
- **T5 (B3)** the POST test gives the same rows to this month's and the history's read, so reading the
  wrong one passes. Give each its own rows.
- **T6 (B5, B6, B8, B10, A5)** small: the `estimate` comment and mock hold a "~" the value does not
  have; test titles print the index instead of the expected value; `historyMonthKeys` derives its months from
  HISTORY_MONTHS; the header of counting.ts and docs/component-library.md said the old rule.

- **T7 (V1)** no test holds the tile's figure to the forecast: dropping `estimate`, or making it only
  what is spent, survived. Assert it on the hook, for the normal, waiting and too-early cases.
- **T8 (V2)** no slot test has a budget that is used to 100% and normal; a slot that looked at the
  percentage itself survived.
- **T9 (V3, V6, V8, V10)** missing cases: the message for a bill without a budget; the person's day
  against the server's at a month boundary; two late subscriptions with different due days; the
  warning in the log when the history is not read.
- **T10 (V7, B7)** the guard's comment claimed more than it checks: say what it is (one constant, one
  place to call them from).
- **T11 (V10)** docs/cron-schedule.md and the cron's header still said the old flag rule.
- V4 = T5; V5 = A3 (rejected) and the month-boundary board entry; V9 = T4 and T6.

To the board:

- **E1** an ACTIVE subscription whose charge was recorded, but which detection cannot see as a pattern
  (a long gap, or quarterly), keeps its old last charge and is flagged though it was paid. The old rule
  flagged it too, and earlier; moving the last charge at once was decided for kept ones only.
- **E2, A4** the latest-expense read can fail after detection set the row back to active: active for
  one day, until the next run. Logged.
- **E7** a back-dated bill in another currency: the message after saving is decided before the amount is
  converted, so it can say "approaching" while /budgets says normal a moment later.
- **B (last note)** in the first hours of a month in Bulgaria the message uses the server's month (UTC)
  and /budgets the person's. Its month sum had this before.
- **E10** the forecast tile is its title alone when the read failed or amounts wait for conversion.

Report to Niki (they follow from the request): **E5** one rent paid on the 31st instead of the 1st
breaks "1 or 2 payments in each of 3 months", so the bill warns again for about 3 months; **E6** any
category with 1 or 2 steady purchases a month counts as a bill, so it has no 80% warning even in a
month it speeds up; **A2** the setting's text „Известяване при достигане на 80% от обичайните
разходи“ is not true for bills (nor, before, for budgets): new text needs approval; **A6** the
message is also silent for a bill with NO budget, up to its usual amount.

Rejected:

- **A3** "a bill entered ahead for next month counts in this one": the API refuses a future date.
- **B7** the guard looks for the names, not for every way to write 0.8: it is there against the
  likely slip (a second constant); the behaviour is held by the agreement tests.
- **B9** a bill with an amount still waiting says nothing at or below budget: what is over is not
  known, /budgets says how many wait, and both places agree.
