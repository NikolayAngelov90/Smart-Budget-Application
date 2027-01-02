# An expense whose category the person can no longer see (part A, 2027-01-02)

Status: in review. No migration.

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
| the presets „Партньори“ and „Младоженци“                  | no: the name stays readable                                                                                         |
| a co-member deletes their account                         | no: the person gets a copy of the category                                                                          |

Production, read only, 2027-01-02: 0 such expenses, 0 people.

## What the person sees now

„Без категория“, with the amount and the date; it counts in every total. In a list by category
all such expenses are ONE row (id `none`), not one per former category.

## Every place that reads a transaction's category

| Place                                                                       | On main                                                                                                                                 | Now                                                                                                                         |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Home, last 3                                                                | the whole page was the error screen                                                                                                     | „Без категория“                                                                                                             |
| Transactions, the list                                                      | the whole page was the error screen                                                                                                     | „Без категория“                                                                                                             |
| Transactions, search                                                        | by note and amount only                                                                                                                 | also by the words „без категория“                                                                                           |
| Transactions, the category filter                                           | no way to choose them                                                                                                                   | „Без категория“, offered only to a person who has such                                                                      |
| Transactions, edit: opening the form                                        | the category field was empty for EVERY transaction (the answer left `category_id` out), so each edit asked for the category again       | the field shows what is stored; here „Без категория“                                                                        |
| Transactions, edit: saving                                                  | after a removal the database refused any change, the amount too                                                                         | saved; it stays in the former household's history. An own category can be chosen: then it leaves it                         |
| Transactions, delete                                                        | worked                                                                                                                                  | unchanged                                                                                                                   |
| Transactions, Undo                                                          | for EVERY transaction: tried to create it a second time, failed, and said „Неуспешно възстановяване“ although the row was never deleted | stops the delete; the row is back                                                                                           |
| Анализи → Категории, and the tile on home and in the hub                    | left out; the total was too small                                                                                                       | one slice, one row; the total is right                                                                                      |
| Анализи → Прогноза, and the home tile                                       | left out; the forecast was too small                                                                                                    | one row                                                                                                                     |
| Анализи → Месец спрямо месец                                                | left out                                                                                                                                | one row                                                                                                                     |
| Анализи → Годишни прогнози                                                  | left out; the yearly total was too small                                                                                                | one row                                                                                                                     |
| Трендове, the heatmap, the home figures, seasonal, subscriptions            | read no category: right                                                                                                                 | unchanged                                                                                                                   |
| Анализи → Ценности                                                          | counts by the plan; no name needed: right                                                                                               | unchanged                                                                                                                   |
| Insights („Всички анализи“)                                                 | about a category the person sees; none for it                                                                                           | unchanged, on purpose: a tip needs a category they can act on. An insight written before keeps the name it was written with |
| Recovery plan, „Какво ако“, budget score                                    | walk the person's categories; not in them                                                                                               | unchanged, on purpose: they give targets for a category, not totals                                                         |
| Budgets                                                                     | a budget on such a category is not shown                                                                                                | unchanged                                                                                                                   |
| Седмичен отчет                                                              | the nightly job reads past the policies, so it NAMED the category, a private one too                                                    | „Без категория“, and the sentence does not send the person to look at it. A digest written before keeps its names           |
| CSV and PDF, in Транзакции and Настройки                                    | „Неизвестна категория“                                                                                                                  | „Без категория“                                                                                                             |
| Account data: the deletion reads the list only to know whether there is one | no name used                                                                                                                            | unchanged                                                                                                                   |
| Push texts (the spending nudge)                                             | sent when an expense is saved in a category the person can use: cannot meet it                                                          | unchanged                                                                                                                   |
| The household's screens                                                     | sums by the category's owner: no name missing                                                                                           | unchanged                                                                                                                   |
| Saved on the device (the SWR cache)                                         | the saved list crashed the page offline too                                                                                             | the same answers as above, so the same fix                                                                                  |

## The type

- The join `transactions → categories` is typed `| null` now, in one place
  (`database.types.ts`), so every new query that joins it has to handle it.
- The screens share one type, `TransactionCategory | null`
  (`src/lib/categories/noCategory.ts`), instead of five copies without the null.
- `categoryNameGuard.test.ts` also looks for a description of a transaction (an amount, a date
  and a category with a colour) whose category cannot be null.

## Decisions taken here

- **An edit after a removal is written by the server** (service role), only when the policy
  refused it, only on the person's own row, and only when the edit sets no household. The other
  way, clearing `household_id`, would have taken the expense out of the former household's
  history: what the others see would have changed.
- The answer is read back as the person, so it cannot carry the hidden category's name.

## Measured before the review

- New tests on main: the database ones 30 of 30 fail, the screen ones 9 of 9 fail (the crash itself:
  `Cannot use 'in' operator to search for 'category_name' in null`). The case "a co-member deletes
  their account" fails on main only because main has no filter `category=none`, not because of a
  fault there.
- On the branch: `Tests: 320 skipped, 5044 passed, 5364 total`; the database suites (household,
  category, shared, transparency, member, transaction, account, currency, digest; the older ones
  unchanged) `Tests: 1156 passed, 1156 total`.
- `scripts/local-only/no-category-look.mjs`, local app and database: every signed-in page opened,
  the edit form and Undo used; `"faults": []`.
