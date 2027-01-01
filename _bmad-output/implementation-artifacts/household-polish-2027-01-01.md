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

- `spendingSummary`: „Общи разходи по категории и анализи за домакинството“ / "Shared spending by category and insights for the household".
- `goalsSummary`: „Цели, за които спестявате заедно“ / "Goals you save toward together".
- Failed reads use texts the app already had: `household.loadError`, `insights.failedToLoad`, and for the spending
  `dashboard.failedToLoadDescription` („Не може да се извлече финансовата информация. Моля, опитайте да презаредите страницата.“).
  **No new Bulgarian text.**

## Polish

- Icons: three bars for „Разходи и анализи“ (new `ChartIcon`), the people of Домакинство (`HouseholdIcon`) for „Членове и покани“.
- Narrower than 430 px every value stands under its title, starting where the title does; from 430 px as it was.

## Proof

- On the source of main (9232c9c), with these tests: 26 unit tests and the move on the real database fail, at least one per fault and per polish item.
- `household-hub-visibility.rls.test.ts` passes unchanged.

## Review, 2027-01-02: four layers, triage written before the fixes

Blind Hunter, Edge Case Hunter, Verification Gap, Acceptance Auditor. **Fixed here:**

1. The allowance card did not read `error`: a failed read said "none set" with a Set up button, and saving from it would write over an amount the person could not see. A saved copy of a former household fell into the same "none". Now: no answer yet for this household = waiting, or "could not be loaded"; never "none".
2. Three more cards said nothing, or "none", on a failed read: shared goals, members, contributions. Same fault as d, and c made it easier to reach (their routes now answer 500). Fixed with texts the app has. This closes the board entry written this morning.
3. Fault b, second half, did not hold inside an open app: SWR's first render gives the saved "no household" with nothing under way, so the page went back before asking. Found by running the real hook. The page now asks first, and a test uses the real hook.
4. The transaction form could send a former household's allowance from the saved copy; the server now refuses it, and every retry was refused too. After a refusal the form reads the allowance again, so the next try is right.
5. Tests missing: the failed read of the allowance rows (get, delete), the insights twin of "keeps what is shown", the two halves of the redirect condition, the text's alignment under the title, the Bulgarian texts, the sub-page's message in Bulgarian, the body of the 500.
6. Accepting an invitation took a failed membership lookup as "in no household" and could write a second membership (the board entry of this morning said the database stops it: it does not). It is an error now.
7. Wording: the comment on 430 px was not true (one value still wraps there), "decision 4/5" named a list this file does not have, and the look at the pages was not written down.

**On the board:** other saved copies of a former household (members, goals, totals, insights) stand under the new one's name until their refresh; nothing in the database stops two memberships for one person at the same moment.

**Rejected:** delete by someone in no household answers success and deletes nothing (true: they have none, and nothing in the app calls it); `client: unknown` (a missing await throws on the first call, and every caller has a test); "could not be loaded" in place of a known "nothing yet" after a failed refresh (both are true, and it is the newer fact).

**To tell Niki:** he named 360 and 430 px. The values go under the title on every phone narrower than 430 px, so also at 375-414.

**After the fixes:** 20 mutants, each red in its own test, with an unmutated control: `Tests:       117 passed, 117 total`. Database tests (allowance, hub visibility, totals, insights, contributions, the household's currency screen, member removal): `Tests:       32 passed, 32 total`.

**The pages, looked at** (`scripts/local-only/household-look.mjs`, local app and database, main against this branch): no fault; the owner, a member and someone in no household see the same people and amounts as before; every page makes the same number of API calls; at 360 px every value starts under its title, at 430 px the hub is as it was. 51 pictures in `epic-17/household-polish-screens`, outside the repo.
