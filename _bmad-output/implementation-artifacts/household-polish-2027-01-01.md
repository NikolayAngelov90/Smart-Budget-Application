# Household: four faults and the polish of 17-7 (2027-01-01)

Niki's request after merging #213, PR 1. No migration. Status: in review.

## Faults

| | Was | Now |
| --- | --- | --- |
| a | The allowance was found by person only: after a move the old amount read as the current one, and with a second row the read failed for good. Delete removed the rows of every household. | Read, save, delete and tagging an expense use the household the person is in now. No household: none. No old row is changed or deleted. |
| b | A household sub-page sent a member away when the first household read failed. | It says „Домакинството не можа да се зареди…“ with the way back. Sent back only on a finished answer that they are in no household. |
| c | A failed membership lookup was an empty 200 in category-totals and members. | 500. The same fault in insights and contributions, fixed with them: one shared lookup, `currentHouseholdId()`, which throws. |
| d | The spending and the insights cards said "nothing yet" when their read failed. | They say it could not be loaded. A failed refresh keeps what is shown. |

Every place that finds an allowance, checked: `allowanceService` (read, save, delete, status), `POST /api/transactions` (tagging:
it took any allowance of the person's, by id), `PUT /api/transactions/[id]` (reads only whether the expense is tagged), the
transaction form, the hub row and the allowance card (all through the same read), the currency change (converts every row of the
person, each as itself: right). The hub row and the card also compare the saved copy's household with the current one, so the old
amount does not flash from the browser's store after a move.

An expense tagged to a former household's allowance keeps its tag; it counts there, not in the new one.

## Texts

- `spendingSummary`: „Общи разходи по категории и анализи за домакинството“ / "Shared spending by category and insights for the household" (decision 4).
- `goalsSummary`: „Цели, за които спестявате заедно“ / "Goals you save toward together" (decision 5).
- Failed reads use texts the app already had: `household.loadError`, `insights.failedToLoad`, and for the spending
  `dashboard.failedToLoadDescription` („Не може да се извлече финансовата информация. Моля, опитайте да презаредите страницата.“).
  **No new Bulgarian text.**

## Polish

- Icons: three bars for „Разходи и анализи“ (new `ChartIcon`), the people of Домакинство (`HouseholdIcon`) for „Членове и покани“.
- Narrower than 430 px every value stands under its title, starting where the title does; from 430 px as it was.

## Proof

- On the source of main (9232c9c), with these tests: 26 unit tests and the move on the real database fail, at least one per fault and per polish item.
- `household-hub-visibility.rls.test.ts` passes unchanged.
