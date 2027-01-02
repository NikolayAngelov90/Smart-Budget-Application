# One household per person

Niki, 2027-01-02. Two PRs, app first: the app answers the refusal, then the rule goes into the database.

**The gap.** `household_members` was unique on (household, person). The app looks first and writes after, so two requests at the same moment both passed. From then on every read of that person's household failed.

**The rule.** `UNIQUE (user_id)`, migration `20270102120000_one_household_per_person.sql`. It replaces the plain index on the same column. If production holds a person with two memberships, the migration fails and applies nothing.

## Who writes a membership

| Path | What it does | With the rule |
| --- | --- | --- |
| create a household | inserts the household, then the membership | refused: the new household is rolled back, 409 `ALREADY_IN_HOUSEHOLD` |
| accept an invitation | inserts the membership, then marks the invitation | refused: 409 `ALREADY_IN_HOUSEHOLD`, the invitation stays open |
| remove a member | deletes the row | nothing to refuse |
| delete an account | changes a role, deletes the row with the person | nothing to refuse |

There is no "leave" button in the app: a person leaves when the admin removes them, or by deleting their account.

## Proof, on the local database

`one-household.rls.test.ts`, through the app's own functions. Without the rule 3 of its 6 tests fail (the second membership, two invitations at once, two households created at once); with it: `Tests:       6 passed, 6 total`. Each "at once" case runs 5 times.

The whole database suite found one test that put a person in two households (`account-deletion`, test 20, case 10). It now stages its second transfer by hand; what it checks is unchanged.
