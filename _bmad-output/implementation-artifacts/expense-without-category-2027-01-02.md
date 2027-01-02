# An expense whose category the person can no longer see (part A, 2027-01-02)

Status: reviewed and ready. No migration.

## The fault

A person always reads their own transactions, but they may not read the CATEGORY of one: the
database then answers the transaction with `category: null`. The screens took a category for
granted, so the home page and the transactions of such a person were the error screen, and the
charts silently left the money out.

How it happens, each through the app's real service
(`src/lib/test-utils/__tests__/expense-without-category.rls.test.ts`):

| Way                                                       | Category unreadable                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| a member is removed from the household                    | yes, for what they spent in the others' categories AND in their own shared ones (those go to the household's owner) |
| somebody stops sharing a category another member spent in | yes                                                                                                                 |
| the sharing preset „Съквартиранти“ makes it private       | yes                                                                                                                 |
| the owner makes that ONE category private                 | yes                                                                                                                 |
| the presets „Партньори“ and „Младоженци“                  | no: the name stays readable                                                                                         |
| a co-member deletes their account                         | no: the person gets a copy of the category                                                                          |

Production, read only, 2027-01-02: 0 such expenses, 0 people.

## What the person sees now

„Без категория“, with the amount and the date; it counts in every total. In a list by category
all such expenses are ONE row (id `none`), not one per former category.

## Every place that reads a transaction's category

| Place                                                                       | On main                                                                                                                                 | Now                                                                                                                                                                     |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home, last 3                                                                | the whole page was the error screen                                                                                                     | „Без категория“                                                                                                                                                         |
| Transactions, the list                                                      | the whole page was the error screen                                                                                                     | „Без категория“                                                                                                                                                         |
| Transactions, search                                                        | by note and amount only                                                                                                                 | also by the words „без категория“                                                                                                                                       |
| Transactions, the category filter                                           | no way to choose them                                                                                                                   | „Без категория“, offered only to a person who has such                                                                                                                  |
| Transactions, edit: opening the form                                        | the category field was empty for EVERY transaction (the answer left `category_id` out), so each edit asked for the category again       | the field shows what is stored; here „Без категория“                                                                                                                    |
| Transactions, edit: saving                                                  | after a removal the database refused any change, the amount too                                                                         | saved, and with the edit the expense leaves the former household: what somebody writes after leaving does not reach the people they left. An own category can be chosen |
| Transactions, delete                                                        | worked                                                                                                                                  | unchanged                                                                                                                                                               |
| Transactions, Undo                                                          | for EVERY transaction: tried to create it a second time, failed, and said „Неуспешно възстановяване“ although the row was never deleted | only stops the delete: the row is back. The toast closes when the delete is sent, also under a pointer                                                                  |
| Анализи → Категории, and the tile on home and in the hub                    | left out; the total was too small                                                                                                       | one slice, one row; the total is right                                                                                                                                  |
| Анализи → Прогноза, and the home tile                                       | left out; the forecast was too small                                                                                                    | one row                                                                                                                                                                 |
| Анализи → Месец спрямо месец                                                | left out                                                                                                                                | one row                                                                                                                                                                 |
| Анализи → Годишни прогнози                                                  | left out; the yearly total was too small                                                                                                | one row                                                                                                                                                                 |
| Трендове, the heatmap, the home figures, seasonal, subscriptions            | read no category: right                                                                                                                 | unchanged                                                                                                                                                               |
| Анализи → Ценности                                                          | counts by the plan; no name needed: right                                                                                               | unchanged: the spending is counted. In the plan such a category is the tag „—“, and saving the categories of that value drops it                                        |
| Insights („Всички анализи“)                                                 | about a category the person sees; none for it                                                                                           | unchanged, on purpose: a tip needs a category they can act on. An insight written before keeps its name, and its link opens the filter „Без категория“                  |
| Recovery plan, „Какво ако“, budget score                                    | walk the person's categories; not in them                                                                                               | unchanged, on purpose: they give targets for a category, not totals. A plan made before the removal keeps the name and counts it                                        |
| Budgets                                                                     | a budget on such a category is not shown                                                                                                | unchanged                                                                                                                                                               |
| Седмичен отчет                                                              | the nightly job reads past the policies, so it NAMED the category, a private one too                                                    | „Без категория“, and the sentence does not send the person to look at it. A digest written before keeps its names                                                       |
| CSV and PDF, in Транзакции and Настройки                                    | „Неизвестна категория“                                                                                                                  | „Без категория“                                                                                                                                                         |
| Account data: the deletion reads the list only to know whether there is one | no name used                                                                                                                            | unchanged                                                                                                                                                               |
| Push texts (the spending nudge)                                             | sent when an expense is saved in a category the person can use: cannot meet it                                                          | unchanged                                                                                                                                                               |
| The household's screens                                                     | sums by the category's owner: no name missing                                                                                           | unchanged                                                                                                                                                               |
| Saved on the device (the SWR cache)                                         | the saved list crashed the page offline too                                                                                             | the same answers as above, so the same fix                                                                                                                              |

## The type

- The join `transactions → categories` is typed `| null` now, in one place
  (`database.types.ts`), so every new query that joins it has to handle it.
- The screens share one type, `TransactionCategory | null`
  (`src/lib/categories/noCategory.ts`), instead of five copies without the null.
- `categoryNameGuard.test.ts` also looks for a description of a transaction (an amount, a date
  and a category with a colour) whose category cannot be null.

## Decisions taken here

- **An edit after a removal takes the expense out of the former household** (changed by the review,
  row 1). The policy refuses a write that keeps a household the person is not in, so the same write
  is sent again with `household_id` empty, as the person. Until they edit it, the expense stays in
  the household's history as it was. The other way, a write past the policies, would have shown the
  people they left every later amount and note. **For Niki to confirm.**
- No service role anywhere in this change.

## Measured before the review

- New tests on main, as they stood then (counted again below): the database ones 30 of 30 fail, the
  screen ones 9 of 9 fail (the crash itself:
  `Cannot use 'in' operator to search for 'category_name' in null`). The case "a co-member deletes
  their account" fails on main only because main has no filter `category=none`, not because of a
  fault there.
- On the branch: `Tests: 320 skipped, 5044 passed, 5364 total`; the database suites (household,
  category, shared, transparency, member, transaction, account, currency, digest; the older ones
  unchanged) `Tests: 1156 passed, 1156 total`.
- `scripts/local-only/no-category-look.mjs`, local app and database: every signed-in page opened,
  the edit form and Undo used; `"faults": []`.

## Review, four layers on 4c46da3: triage, written before the fixes

BH = Blind Hunter, EC = Edge Case Hunter, AA = Acceptance Auditor, VG = Verification Gap.

| #   | Finding                                                                                                                                                                                                       | Verdict                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | BH1, AA1: an edit after a removal was written by the service role with the former household's id kept, so a new amount or note of somebody who left reaches the people they left                              | **Patch, changes a decision.** The edit takes the row out of the former household instead. The person's own write may do that, so no service role is needed |
| 2   | BH2: 42501 does not only mean "the policy"                                                                                                                                                                    | Falls away with 1: the second write is refused by the same rules                                                                                            |
| 3   | BH3, EC2, EC3, AA2: a late Undo (the toast stays open under a pointer) creates the row again: impossible for a hidden category; for others it loses the allowance and may show a private row to the household | **Patch.** The toast closes when the delete is sent; Undo never creates a row                                                                               |
| 4   | EC4, BH7: „Без категория“ has no type, so a link from an expense chart also lists income                                                                                                                      | **Patch.** The link carries the type                                                                                                                        |
| 5   | EC5, AA7: an old insight's link filters by the hidden category's id, and the page does not say so                                                                                                             | **Patch.** The page moves to the filter „Без категория“                                                                                                     |
| 6   | EC7: in the edit form a tap on the type loses the kept category for good                                                                                                                                      | **Patch.** The same type keeps it; back to the first type restores it                                                                                       |
| 7   | EC6: rows saved on the device by the build before this one have no `category_id`                                                                                                                              | **Patch.** The form takes the id from the category                                                                                                          |
| 8   | BH8, EC8, AA10: the filter's choice is stale after a delete                                                                                                                                                   | **Patch**                                                                                                                                                   |
| 9   | BH5, BH10: a test named for more than it proves; seed errors not checked                                                                                                                                      | **Patch**                                                                                                                                                   |
| 10  | AA9: an owner can also make ONE category private; not listed, not tested                                                                                                                                      | **Patch**: a fourth way in the test                                                                                                                         |
| 11  | AA8, BH12: two casts hide the null; the type rests on a description of the key that the schema does not have                                                                                                  | **Patch**: the casts go; a type test fails if the null is lost                                                                                              |
| 12  | AA6: a comment in the score route says it mirrors the forecast exactly                                                                                                                                        | **Patch** (the comment)                                                                                                                                     |
| 13  | AA3, EC1: deleting a category fails with a plain error when a former member's, or somebody else's, expenses hold it                                                                                           | **Defer**, older than this change; board, and the plan for leaving a household                                                                              |
| 14  | AA4: the list now answers `category_id`, also of a hidden category                                                                                                                                            | **Rejected**: the person's own row, which they could always read; the form needs it. The comment in `noCategory.ts` claimed more and is corrected           |
| 15  | AA5: insights, recovery plan, „Какво ако“ and the score leave it out; with ONLY such expenses „Какво ако“ says there is no history yet                                                                        | **Niki's to confirm**: they advise on a category the person can act on                                                                                      |
| 16  | BH4: a digest written before the removal keeps the name until the next one                                                                                                                                    | **Rejected**, as recorded above: it is the person's own digest, and a hidden category cannot be told from a deleted one without the service role            |
| 17  | BH9, EC9: Undo while offline says "restored" though the list cannot be read again                                                                                                                             | **Rejected**: it is true, nothing was deleted; the next read shows the row                                                                                  |
| 18  | BH11: the forecast takes all such expenses as one category                                                                                                                                                    | **Accepted** as a limit: an estimate over one mixed row                                                                                                     |
| 19  | Mutants: "the forecast drops it" survived the unit tests                                                                                                                                                      | **Patch**: a test. "A null category crashes again" survived too, but that edit changes nothing (the next condition covers it)                               |

Verification Gap, which also ran mutants in copies of its own:

| #   | Finding                                                                                                           | Verdict                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 20  | VG1, VG2: Undo when the delete fails; Undo too late                                                               | Fall away with 3: Undo never creates a row, and the toast closes                            |
| 21  | VG3: an amount waiting for its rate inside „Без категория“ is not tested (forecast, month over month)             | **Patch**: tests                                                                            |
| 22  | VG4: nothing fails when the null is taken out of the type                                                         | **Patch**, with 11                                                                          |
| 23  | VG5: "30 of 30" counts an older version of the file; one test passes on main and is named for more than it proves | **Patch**: the test renamed, the count taken again                                          |
| 24  | VG6: „Ценности“: in the plan such a category is the tag „—“, and saving that value's categories drops it          | **Record corrected**, unchanged: the plan is about categories, the spending is counted      |
| 25  | VG7: a recovery plan made before the removal keeps the name and counts the category                               | **Record corrected**, as for insights and digests                                           |
| 26  | VG8: the recount after an edit is not tested                                                                      | **Patch**, with 8                                                                           |
| 27  | VG9: three places where "not known yet" and "no category" differ have no test                                     | **Patch**: tests                                                                            |
| 28  | VG10: 42501 for another reason                                                                                    | Falls away with 1; a test for it                                                            |
| 29  | VG11: the search is tested in English only                                                                        | **Patch**: a unit test in Bulgarian                                                         |
| 30  | VG12: much of it is tested only against the database                                                              | **Patch**: unit tests for the forecast, month over month, the list's columns and the digest |

## Measured after the review

- New tests on main, counted again: the database file `Tests:       40 failed, 1 passed, 41 total`,
  the screen file `Tests:       14 failed, 1 passed, 15 total`. The two that pass check what must
  not change (another person's edit of the row changes nothing; one of the two "never offered"
  tests). A co-member's deletion still fails there only for the missing filter.
- On the branch: unit suite `Tests:       1 failed, 330 skipped, 5063 passed, 5394 total`; the one
  failure was the name guard, which still listed the transactions page as a writer, and Undo
  writes nothing any more. The entry is gone: `Tests:       30 passed, 30 total`.
- The suites named after household, category, shared, transparency, member, transaction, account,
  currency, digest, insight, goals and values, with the local database:
  `Tests:       1750 passed, 1750 total`. The older visibility tests are unchanged.
- Mutants: 12 on the screens and 10 on the routes, every one red on the test meant for it, after two
  survivors got their test (the toast held open; the digest naming a hidden category). Controls
  green: 20 of 20 and 50 of 50. The type without its null makes the type check fail.
- `no-category-look.mjs` on the production build: `"faults": []`, now with the pointer held on the
  toast: it goes when the delete is sent, and the delete goes through.
