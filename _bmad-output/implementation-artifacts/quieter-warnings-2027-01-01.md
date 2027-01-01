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
- **3:** confirmed by test: the forecast's total is every category's expected month-end spending,
  never less than what is spent, and equal to it on the last day. So the tile says so, as asked.
  The Анализи hub's forecast row keeps „~{amount} до края на месеца“ (not asked; reported).

## Every place with an 80% threshold

| Place | Follows the new rule |
|---|---|
| `/api/budgets` status: the /budgets cards | yes |
| the home attention slot ("near its limit") | yes (reads that status) |
| the budget line on a category card | yes (reads that status) |
| the message after saving an expense (SmartNudge) | yes (same definition) |
| the push sent with that message | yes (sent only when there is a message) |
| that message when no budget is set (80% of the usual amount) | yes: a bill says nothing up to its usual amount |
| the home Бюджети tile | no threshold: counts only budgets that are over |
| the forecast's "at risk" | no 80%: compares the expected month with the budget. A bill usually a little above its budget can still read "at risk" there before it is paid; it is then expected to go over |
| the budget score | no 80% |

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

Cost, both builds (production builds on the local stack, the same person, asked in turn, 60
requests each):

| Route | before (287f909) | after |
|---|---|---|
| `/api/budgets` | median 82.2 ms, p90 93.8 | median 82.5 ms, p90 93.7 |
| `/api/attention` (untouched) | median 78.4 ms, p90 83.7 | median 78.5 ms, p90 82.7 |

The home page makes 10 API calls before and after, on a phone and on desktop, for a light and a
heavy account. `/api/attention` reads no budget, so this change does not touch it. (The local
database is on the same machine; production's extra query runs in parallel with the two others.)

Screenshots (`epic-17\quieter-warnings-screens`): the home page at 360 px in Bulgarian and English
and at 430 px. The tile wraps onto two lines ("~1525 €" / "разходи") and nothing is cut off.
