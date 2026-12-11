---
title: 'Default categories and "Savings" are shown in the reader''s language; nothing stored changes'
type: 'feature'
created: '2026-12-11'
status: 'approved by Niki on 2026-12-11, in development'
baseline_commit: '97c8a69'
context:
  - '{project-root}/docs/bg-glossary-and-style.md'
  - '{project-root}/docs/api-conventions.md'
---

## Decided by Niki on 2026-12-11

All four points are approved as written: the names, the additions for identical names, a renamed
"Savings" keeps receiving contributions, and production's own "Savings" stays untranslated.

**1. The names.** They follow the glossary: one word where possible, no Title Case.

| Stored (stays as it is) | Shown in Bulgarian | Note |
|---|---|---|
| Dining | Храна | There is no default "Groceries", so people put all food here. |
| Transport | Транспорт | |
| Entertainment | Забавления | |
| Utilities | Битови сметки | |
| Shopping | Пазаруване | |
| Healthcare | Здраве | |
| Rent | Наем | |
| Salary | Заплата | |
| Freelance | Свободна практика | |
| Investment | Инвестиции | |
| Gift | Подаръци | It is an income category. |
| Savings | Спестявания | Only where our code made it, and only while it has the name our code gave it. |

**2. Two identical names in a list.** Where somebody chooses or compares categories, our default gets an addition and the person's own name is never touched: „Храна (стандартна)“ next to their own „Храна“. If both are defaults, mine and one that another member shares, the other one becomes „Храна (обща)“. Today these two are already identical, as "Dining" and "Dining".

**3. A renamed "Savings" stays the savings category.** Today a goal contribution looks for a category called "Savings" and makes a NEW one if the person renamed theirs. With a marker, the contribution goes to the renamed one, and no second one is created.

**4. Production's one "Savings" category will NOT be translated.** It is older than our code that makes one, so a person made it. It stays "Savings", in their own words.
**Their contributions keep going to it, exactly as today.** The marker must not make the code
create a marked „Спестявания“ beside it: that would split their savings history in two.

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** everybody gets 11 categories with English names, and people cannot rename them. A Bulgarian user sees "Dining" and "Rent" on every screen, and so do the pushes and the exports.

**Approach (Niki, 2026-12-11):** translate them on display only. Nothing stored changes, and each household member sees their own language. "Savings" gets the same treatment unless the person renamed it.

## Boundaries & Constraints

**Always:**
- A category is recognised by an explicit marker, written by the code that creates it. Never by its name or its colour.
- ONE module decides the shown name, and every place where a category name reaches a person uses it. The compiler enforces it, not a one-time sweep.
- Everything on the server that matches by name keeps matching the STORED name.
- A goal contribution goes to: the person's marked Savings (renamed or not); if there is none, their own expense category called "Savings", which is NOT marked; only if there is neither, a new marked one. Pinned by a test with an unmarked "Savings" that was there before: nothing new is created.
- A missing marker, an unknown marker, or a name our code did not write means: show the stored name.

**Ask First:** any change to the approved names or additions; any marker set on an existing row beyond the counts below.

**Never:**
- Change a stored name, or the database's uniqueness rule (exact stored name, per person and type).
- Mark an existing category because its name or colour looks right.

</frozen-after-approval>

## 1. The marker

New column `categories.system_key text NULL`, with a CHECK that allows only the 12 keys: `dining`, `transport`, `entertainment`, `utilities`, `shopping`, `healthcare`, `rent`, `salary`, `freelance`, `investment`, `gift`, `savings`.

Written by every place that creates such a category:
- `seed_user_categories()` (database; called at the first sign-in);
- `seedDefaultCategories()` (`DEFAULT_CATEGORIES`, called by onboarding);
- `resolveSavingsCategoryId()` (goal contributions);
- `prepare_account_deletion()`, when it gives somebody a COPY of a category they used: the copy keeps the key. Without it, „Храна“ would turn into "Dining" for that person after another member leaves.

A moved or copied Savings keeps its key only if it is still called "Savings" and the new owner has no marked one. Otherwise it would take over the contributions of somebody who already has a savings category, marked or their own.

**When is a marked category translated?** Only while its stored name is the one our code wrote:
- exactly the English name of its key; or
- for every key except `savings`: the English name and a number. Our own code writes "Dining 2" when a category moves to somebody who already has "Dining". It is shown as „Храна 2“.

Any other name means that a person renamed it, and it is shown as it is.

### Backfill: only rows that provably came from our code

Production, read-only, 2026-12-11, through the Supabase command-line tool:

| | Marked | Left alone | Proof |
|---|---|---|---|
| Defaults | **33** of 33 | 0 | `is_predefined`, AND the exact name, colour and type from the seeding, AND all 11 of a person created at the same instant (one INSERT). True for all 3 people. |
| "Savings" | **0** of 1 | **1** | The creating code recorded no marker. What it does leave is a first transaction with the note "Savings: ...", written right after the category. The rule: created together (within 10 seconds) with such a transaction. This row fails: it is older than the code itself (Story 13.9, 2026-06-07). It HAS the code's colour and name, and it does hold one contribution, because the code reused it. That is exactly the trap: a matching constant is not provenance. |

The migration carries out these rules, not a list of ids, and reports both counts.

## 2. One module decides the shown name

`src/lib/categories/categoryName.ts`:

```ts
categoryName(category, locale, among?)
```

- `category`: its name, its `system_key`, and whether it is the reader's own.
- `among`: the other categories in the same list, where the person chooses or compares. It only decides the additions from point 3.
- The texts are in the message files (`categoryNames`), so the parity and glossary tests cover them.

**The mechanism.** A stored category name gets its own type, `StoredCategoryName`, which is NOT a string for the compiler (at run time it still is). React refuses to render it, and a function that takes text refuses it. So a raw name on a screen, in a push or in a file is a **type error**, in old and new code. This is the same idea as the push texts, where raw text became a type error in #135. Two doors lead out of it:
- `categoryName(...)`, for people;
- `storedName(...)`, for matching. A test pins the list of files that may call it: those in section 4.

Tests for the mechanism: `@ts-expect-error` on a raw name in JSX, in a message value and in a push; and the render check in Bulgarian, with a must-find.

**The server sends the category, not only its name.** Today many answers carry a bare `category_name`. Each gets the key too, so the device can translate in the language the app is in, and a language switch needs no new data.

Where a name reaches a person (found by search on 97c8a69; the type change will find any that the search missed):

| Area | Places |
|---|---|
| Lists and pickers | transaction form, category menu, categories page (and its delete and move dialog), transactions page filter, budget editor, wishlist, values plan |
| Charts and cards | spending by category, month over month, budget health, forecast, annual projections, recovery plan, what-if, weekly digest |
| Insights | `insightText.ts` and `InsightMetadata.tsx` |
| Household | combined spending, household insights |
| Pushes | the spending nudge (`nudgeText.ts`), in the recipient's stored language |
| Exports | CSV and PDF. The PDF also adds up by NAME today, so two categories with one name become one line; it will add up by category. |
| Account notices | "your categories were kept" and "a category was renamed" |

**Stored copies of a name:**
- Insights (80 of 80 in production) and weekly digests keep a name together with the category's id. The server looks the category up when it answers; if it is gone, the stored name is shown.
- Account notices store names without ids. The categories they name belong to the person who reads them, so the server finds the row by its exact stored name (unique per person and type) and takes the marker from it. Nothing new is stored, and the notice functions stay as they are.
- The English sentences inside insights and digests are Phase B PR 7. They will use this module.

## 3. Identical names

| List contains | Shown |
|---|---|
| default Dining + own „Храна“ | „Храна (стандартна)“, „Храна“ |
| own default Dining + another member's shared Dining | „Храна“, „Храна (обща)“ |
| own default + own „Храна“ + another member's shared default | „Храна (стандартна)“, „Храна“, „Храна (обща)“ |
| an income and an expense category with one name | no addition: they are never in one picker |

A single row, such as a transaction in a list, shows the plain name with the category's colour. The additions are for choosing and comparing.

**Sorting** follows the shown name, in the reader's alphabet. Today the server sorts by the stored name, which would put „Храна“ under D.

**The edit form** shows the shown name. If it is not changed, no name is sent, so changing only the colour of „Спестявания“ does not rename it.

## 4. What matches by name on the server

All of these keep using the stored name.

| Where | What it does | After this story |
|---|---|---|
| `householdService.ts`, `BILL_KEYWORDS` | the Roommates preset shares "bills": a name CONTAINING rent, utilities, gas, power... | unchanged for names people typed. `rent` and `utilities` are also recognised by key, with the same result. |
| `savingsTransactionService.ts` | finds "Savings" by name, or creates it | first by marker, then by name as today. A reused category of the person is NOT marked. |
| `categories/route.ts`, `categories/[id]/route.ts` | is the name taken? | unchanged (exact stored name) |
| `transactions/route.ts`, search | promised to find transactions by category name, but only looked in notes and amounts | finds the stored name AND the shown one. Otherwise a Bulgarian user who types „храна“ finds nothing. |
| `categories/route.ts`, `CategoryMenu.tsx` | sort by name | by the shown name |
| `DataSection.tsx` (PDF) | adds up by name | by category |
| SQL: `private.move_member_shared_objects`, `prepare_account_deletion` | "Name 2" when the name is taken; reuse a category of the same name | unchanged |
| `insights/route.ts`, search | searches the stored English title | unchanged here; PR 7 |

**Two findings here, not part of this story:**
- The Roommates keywords match parts of words: "Pa**rent**ing" counts as rent and becomes visible to the household. That is a privacy bug.
- They know no Bulgarian words, so „Наем“ or „Ток“ that a person typed is not shared. Both belong in PR 7 (Niki, 2026-12-11): whole words on the stored name, with a test that "Parenting" is not shared and "Rent" is, and a count of the production categories that matched wrongly. Bulgarian needs whole words too: „ток“ is also inside „стоки“.

## 5. Release

Two PRs:
1. **The marker.** The migration (column, CHECK, backfill, and three database functions: the seeding, the move and the copy) and the two creating places in the app. Nothing visible changes. `migration-order: apply-first`: a new column that the old app never reads. It also recreates `seed_user_categories` with its search path pinned, which closes the entry about it in the drift allowlist.
2. **The display.** The module, the type, and every place above. No migration. Before its merge, a read-only check that no default was created without a marker in the minutes between PR 1's migration and its deploy.

## I/O & Edge-Case Matrix

| Scenario | Stored | Shown (bg) | Shown (en) |
|---|---|---|---|
| default | Dining, `dining` | Храна | Dining |
| moved to an owner who has one | Dining 2, `dining`, default | Храна 2 | Dining 2 |
| own category called "Dining" | Dining, no key | Dining | Dining |
| Savings made by our code | Savings, `savings` | Спестявания | Savings |
| the same, renamed to "Pension" | Pension, `savings` | Pension | Pension |
| the same, renamed to "Savings 2" | Savings 2, `savings`, not a default | Savings 2 | Savings 2 |
| a person's own "Savings" | Savings, no key | Savings | Savings |
| two members, two languages, one shared category | Dining, `dining` | Храна | Dining |
| insight about a deleted category | snapshot "Dining" | Dining | Dining |
| unknown key (an older app, a newer database) | X, `new_key` | X | X |

## Verification

- Database tests: each creating place writes the key; the backfill marks and leaves exactly the right rows, with a made-up look-alike "Savings" (right name, right colour, older than its first contribution) that must stay unmarked; copies and moves keep the key.
- The table above, row by row, against the module.
- The compile-time guard, with its must-find.
- Mutants: match by name; match by colour; translate a renamed Savings; drop the addition; sort by the stored name.
- Browser, in Bulgarian and English, on the LOCAL database with two household members: every place in section 2.
