# One household per person

Niki, 2027-01-02. Two PRs, app first: the app answers the refusal, then the rule goes into the database.

**The gap.** `household_members` was unique on (household, person). The app looks first and writes after, so two requests at the same moment both passed. From then on every read of that person's household failed.

**The rule.** `UNIQUE (user_id)`, migration `20270102120000_one_household_per_person.sql`. It replaces the plain index on the same column. If production holds a person with two memberships, the migration fails and applies nothing. It waits at most 5 seconds for the table, then gives up and can be run again.

**Production, counts only, 2027-01-02:** 3 memberships, 3 people, nobody in more than one; 2 households, none without a member. Counted again right before the PR was opened, and to be counted again before the merge.

## Who writes a membership

| Path | What it does | With the rule |
| --- | --- | --- |
| create a household | inserts the household, then the membership | refused: the new household is rolled back, 409 `ALREADY_IN_HOUSEHOLD` |
| accept an invitation | inserts the membership, then marks the invitation | refused: 409 `ALREADY_IN_HOUSEHOLD`, the invitation stays open |
| remove a member | deletes the row | nothing to refuse |
| delete an account | changes a role, deletes the row with the person | nothing to refuse |
| the sharing preset, the contribution | change their own column | nothing to refuse |

There is no "leave" button in the app: a member leaves when the admin removes them, or by deleting their account. An admin cannot be removed, so only the second way is open to them. That was so before.

## Proof, on the local database

`one-household.rls.test.ts`, through the app's own functions. Each "at once" case runs 5 times.

- With the rule: `Tests:       7 passed, 7 total`.
- Without it: `Tests:       4 failed, 3 passed, 7 total`. The four are the second membership and the three "at once" cases.
- With both PRs merged locally, the person who loses also gets the app's own refusal, not a raw error, in all three "at once" cases: `Tests:       7 passed, 7 total`.

The whole database suite found one test that put a person in two households (`account-deletion`, test 20, case 10). It now stages its second transfer by hand; what it checks is unchanged. The whole suite after that: `Tests:       294 passed, 294 total`.

**The app PR:** 11 mutants, each red in its own test, and a control: `Tests:       109 passed, 109 total`.

## Review, 2027-01-02: four layers over both PRs, triage written before the fixes

**Fix in the app PR:**

1. The log could say "rolled back" right after "rollback failed".
2. The message waited for the household to be read again; on a slow connection it came late or not at all. The message goes first.
3. With two invitations listed, the second could be accepted while the first was under way, and would now be refused. Its button waits.
4. Nothing tested that /join and the banner treat only THIS refusal as "already in a household", nor that a refused invitation stays open.
5. "Nothing in the database stops that" in `invitationService.ts` would become false with this migration.

**Fix in the migration PR:**

6. Two tests said more than they did: after the creator's account deletion the new owner invites someone who joins, and the deleted person registers again and joins a household. Now they do it.
7. Creating and accepting at the same moment was not tested, nor the two invitations' state after the race.
8. No `lock_timeout`, where the other migrations have one. The table's comment still said the service enforces the rule.
9. The board had two older lines about the same gap. This record left out the counts, the writers that only change other columns, and that an owner cannot leave.

**Rejected:**

- The two parts must not be one PR: they are two.
- "Two households at once" does not check WHICH error the loser gets: on this branch it is still the old one, because the app part is not in it. Checked with both branches merged locally (see the proof).
- Another refusal on /join (used, expired) keeps the „Приеми“ button: it was so before, with its own clear text.
- One database function for the household and its first member: a bigger change than asked. Production has 0 households with no member today.
- PostgREST may now see the relation as one-to-one: `user_id` points to `auth.users`, which the API does not expose, so no query of ours can embed it.
- The older unique (household, person) stays: it is harmless, and dropping it is not asked for.
