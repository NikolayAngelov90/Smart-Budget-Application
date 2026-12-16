# The schema drift check

`.github/workflows/schema-drift.yml` compares **production's catalog** against the
catalog that `supabase/migrations/*` produces, daily and on every push to `main`.
One SQL file ([`scripts/schema-drift/dump-catalog.sql`](../scripts/schema-drift/dump-catalog.sql))
is run against both databases, so a difference cannot originate in how each side
was read. [`scripts/schema-drift/compare.mjs`](../scripts/schema-drift/compare.mjs)
classifies the result; acknowledged differences live in
[`supabase/schema-drift-allowlist.json`](../supabase/schema-drift-allowlist.json).

The two directions are not equally serious. Production having something the
migrations do not is a **hard fail** — that is the direction both 2026-09-24
vulnerabilities arrived by. The migrations having something production does not
is **pending**, and fails only once the newest migration file is more than seven
days old, because a deploy in flight looks exactly like that.

## The check CONSTRAINS THE ORDER OF WORK: apply privileges first, then merge

This did not exist before the check did, and it will surprise whoever writes the
next privileges migration.

A migration that **removes** a grant must be applied to production **before** the
file is merged. Merge it first and the local stack builds without the grant while
production still has it, so production holds grant entries the migrations do not
— `PRODUCTION_ONLY`, which is a **hard fail on the very first run**, not a
pending item that ages out over a week.

That is the opposite of the familiar direction. A migration that **adds** an
object is safe to merge first: the object is missing from production, which is
`MIGRATIONS_ONLY`, which is pending and has seven days to be applied.

| the migration | merge first? | why |
| --- | --- | --- |
| adds an object (table, column, policy, grant) | yes | absent from production → `MIGRATIONS_ONLY` → pending, 7-day grace |
| **removes** one (`REVOKE`, `DROP POLICY`, `DROP COLUMN`) | **no** | present in production → `PRODUCTION_ONLY` → hard fail immediately |

So for a removal the sequence is: **apply, verify, then merge the file to record
it** — the same order used for the two hand-applied migrations in #68, and the
reason PR #75 (`REVOKE ... FROM anon` across 24 tables) is held open rather than
merged.

The check is doing its job in both cases. It is worth stating because "merge the
migration, then apply it" is the habit, and for removals the habit is now wrong.

## The blind spots, closed (2026-12-16)

The last migrations were verified with hand-run before/after snapshots of exactly
these, so they are now compared every day, in the same dump and the same comparator:

| Kind | What | Why it matters |
|---|---|---|
| `FOWNER` | each function's owner (public, private) | a SECURITY DEFINER function runs as its owner |
| `FGRANT` | EXECUTE per role: anon, authenticated, service_role, schema_reader, PUBLIC | a dropped REVOKE on a definer function opens it to the API |
| `CONSTRAINT` | CHECK, FOREIGN KEY with ON DELETE/UPDATE, UNIQUE, PRIMARY KEY, EXCLUDE | the data rules production enforces |
| `INDEX` | the full definition, a partial index's predicate included | `idx_invitations_active` differed for months, unseen |
| `ROLE` | attributes and memberships of anon, authenticated, service_role, authenticator, schema_reader | a role gaining BYPASSRLS or a membership |
| `DEFACL` | default privileges in public: what a new table gets | Supabase announced it would stop exposing new tables in existing projects from 2026-10-30; production still grants (read 2026-12-16), and this goes red the day that changes |

SECURITY DEFINER and `search_path` were already in `FUNCTION`.

- **Non-vacuity:** each kind has a floor (about two thirds of the count read on both
  sides; ROLE's is all five) and takes part in the cross-side agreement.
- **Must-finds:** `compare.test.ts` plants a difference of each kind and requires it red,
  as ONE changed object where it is one (G18/G19).
- **No pending for ROLE and DEFACL:** no migration changes them, so a record production
  lacks is production changing, not a migration in flight. It fails at once.
- **`schema_reader` LOGIN** is the one allowed role difference. The allowlist names
  production's whole record, so a second change to the role does not ride along.
- **What `schema_reader` can read:** all of this is in pg_catalog, readable without a
  grant (run as schema_reader on production's Postgres image).

## The service images are production's (2026-12-16)

The CLI pin is not enough: each CLI release brings its own images, and 2.105.0's are
not production's. CI ran Supabase Auth **v2.189.0** against production's **v2.199.0**,
and the older one counts the password minimum in bytes, so 7 Cyrillic letters passed in
CI and failed in production (#147). Measured across CLI releases, none brings
production's Auth without moving PostgREST two majors away (v16) and Postgres to 17.12.

So the CLI stays, and the images are pinned in `supabase/service-versions.json`
(Auth, Postgres, PostgREST, Storage), written into the CLI's override files
(`supabase/.temp/<service>-version`) by the shared action before `supabase start`
(`scripts/ci/service-versions.mjs`):

| Check | Where | Fails when |
|---|---|---|
| `running` | the shared action, after start (RLS and drift jobs) | a running container's tag differs from the file: the CLI ignored its override files |
| `production` | this workflow, every day and on every merge | production's Auth is more than one minor version away, or Postgres another major version |

**PostgREST is pinned but not compared with production automatically.** Its version
is in no public answer (checked with real requests, 2026-12-16: `Proxy-Status:
PostgREST; error=…` without a version, Cloudflare's `Server`, the root wants the secret
key, and production names its connection just "postgrest"). Reading it with the secret
key was rejected: the secret key does not go into checks (Niki, standing rule), and
`scripts/__tests__/secret-key-footprint.test.ts` fails any new step given it. So:
compare it by hand (`npx supabase@2.105.0 services`, the LINKED column) when Supabase
announces an upgrade, or when the Auth or Postgres check fires; they usually move
together.

**When `production` fails because production moved, the fix is one line in
`supabase/service-versions.json`.** The message names it. Take the exact tag from
`npx supabase@2.105.0 services` (the LINKED column).

**Locally:** `supabase link` once wrote these override files, which is why this machine
matched production and CI did not. Run `node scripts/ci/service-versions.mjs write`, then
`supabase stop` and `start`.

## The Postgres version pin is a maintained value, not a frozen one

Both this workflow and [`rls.yml`](../.github/workflows/rls.yml) pin
`supabase/setup-cli` to **2.105.0**, and they must pin the *same* version. This
check's entire claim is that it compares the stack the RLS suite validates
against with the stack serving users; two different local Postgres versions make
that claim false while the comparison still runs and still looks authoritative.

The CLI ships the local Postgres image, so `version: latest` means the local
Postgres **minor** version floats. On 2026-10-01 it moved 17.6 → 17.11 while
production stayed on 17.6. The version assertion sat *before* the comparison and
aborted, so three consecutive daily runs failed **without comparing a single
catalog object**. An assertion placed before the work converts any false positive
on the assertion into total blindness. Hence the split in `compare.mjs`:

| difference | where it is handled | why |
| --- | --- | --- |
| **major** (17 vs 15) | abort, before the comparison | privilege sets, default rendering and system views change between majors, so the comparison would be garbage — and printing garbage is worse than printing nothing |
| **minor** (17.6 vs 17.11) | run the comparison, report the findings, **fail at the end** | minor releases do not change catalog structure, so the comparison is meaningful and must run. It still fails: a green run with a warning in it is a green run, and nobody reads one |

When production's minor moves, the comparator says so in red with both versions
named. Bumping the pin — **here and in `rls.yml` together** — is the deliberate
response. Leaving it behind is also a decision, and it is the one that makes the
RLS suite prove isolation against a database production is not running.

### The pin carries a known unknown: CLI default grants

`rls.yml` pins 2.105.0 because v2.106.0 changed a default — new public-schema
objects are no longer auto-exposed to the Data API or auto-granted to roles. The
green drift baseline, however, was established under `version: latest`, i.e.
*after* that change. Pinning this check to 2.105.0 therefore builds the local
catalog under the **older** grant default for the first time.

If that default adds grants the migrations do not state explicitly, they will
appear as `MIGRATIONS_ONLY` grant entries and the check will go red. **That red
would be a finding, not noise:** it would mean the RLS suite has been proving
isolation against a privilege configuration production does not have — which is
exactly what this check exists to detect. The alternative, pinning this check to
some post-2.106.0 release so the dashboard stays green, would choose the green
over the information.

It cannot be settled offline: it needs a real run with both databases. Resolve it
by reading the output of a `workflow_dispatch` run, not by reasoning about it.

## The Docker Hub pull limit: measured, then fixed

`supabase start` pulls the local stack from Docker Hub. The **anonymous** pull
limit is per IP, and GitHub's runner IPs are shared, so the pull hit
`toomanyrequests` and retried:

| run | date | failed pulls | authenticated | stack came up |
| --- | --- | --- | --- | --- |
| 36862540428 | 2026-10-01 | 9 | no | yes |
| 37003980887 | 2026-10-02 | 14 | no | yes |
| 37118890489 | 2026-10-03 | 9 | no | yes |
| **37129917430** | **2026-10-03** | **0** | **yes** | **yes** |

The count is of `Error response from daemon: toomanyrequests` lines. Docker emits
two log lines per failed pull, so a grep for the bare string `toomanyrequests`
double-counts; an earlier version of this table said 18/19/16 for that reason.
The string also appears in this workflow's own error message, so a naive count of
the whole log is self-polluting — worth knowing before trusting a number from it.

**The fix was verified by effect, in two parts, because the first can hold while
the second fails.** `docker login` writing a config the Supabase CLI's pulls do
not consult would print `AUTHENTICATED` and change nothing. Both were checked:
the step printed `Login Succeeded` and `AUTHENTICATED`, **and** the failed-pull
count went to zero.

Survived three times is not survivable. When it does stop the stack, the failure
will read as an infrastructure flake — which is how it gets re-run instead of
fixed. Two things are in place for that: the `Start Supabase` step captures its
output and emits a `::error::` **naming** the rate limit as the cause when the
step fails on it, and the count is printed even on a green run so the trend is
readable before the day it matters.

**The remedy itself is not in place, and needs a credential this repository does
not have.** Three options were considered:

1. **Authenticate the pull** — moves the limit from per-IP-anonymous to
   per-account. **This is what is in place**, via `DOCKERHUB_USERNAME` /
   `DOCKERHUB_TOKEN` (a read-only access token). The step stays conditional and
   prints `ANONYMOUS` if the secrets are ever absent rather than passing quietly,
   because an unmitigated state that looks identical to a mitigated one is the
   shape of defect this repository keeps finding.
2. **A read-through registry mirror** (`registry-mirrors` in the runner's Docker
   daemon) — credential-free, and rejected on honesty grounds: the obvious
   candidate is tied to Google Container Registry, which has been deprecated,
   and whether it still proxies Docker Hub cannot be established without a CI
   run. A mirror that silently fails falls back to Docker Hub, so trying it would
   be safe but possibly ineffective — and "possibly ineffective" is not a state
   worth recording as a fix.
3. **Caching the images** (`docker save` / `actions/cache`) — the Supabase stack
   is several GB, which would consume most of the repository's 10 GB cache
   budget, and restoring it is not obviously faster than the pull it replaces.

So: counted, fixed, and verified by the count rather than by the absence of
noticed errors — a count is a measurement, an absence of noticed errors is an
impression.

## Counted, not diagnosed: local stack startup timeouts

A flake nobody is counting is a flake that gets re-run forever. These are
occurrences of `supabase start` failing because the local Postgres never became
reachable — **not** the Docker Hub rate limit, which is a different failure with
its own naming.

| # | date | run | workflow | re-run outcome |
| --- | --- | --- | --- | --- |
| 1 | 2026-10-05 | 37291187950 | RLS Integration Tests | passed |

```
failed to connect to postgres: failed to connect to
`host=127.0.0.1 user=postgres database=postgres`:
dial error (timeout: dial tcp 127.0.0.1:54322: i/o timeout)
```

**Re-running was the right call at n=1 and is the wrong one at n=3.** The shared
`local-supabase` action names this signature explicitly when it fires, with a
pointer here, so the third occurrence cannot be re-run by reflex.

## Eight defects, in the tool built to catch defects

In its first two weeks this check has contained:

1. an allowlist matcher that derived its required tokens from a prose field, so
   every entry matched nothing;
2. a test for that allowlist that could not have failed — it put the difference
   on the PENDING side, which exits 0 regardless, so it would have passed with
   the allowlist empty;
3. a layer error: `search_path` and `statement_timeout` reported as environment
   drift when they are role properties, because production was read as
   `schema_reader` and the local stack as superuser — the exact class of mistake
   this check exists to catch, committed inside the check;
4. a printed secret: `app.settings.jwt_secret` went into the CI log in clear;
5. `COSMETIC` counted as `pending`, so an object present on both sides with an
   identical normalised body was reported as absent from production;
6. an age gate reading the wrong commit, because `actions/checkout` is shallow by
   default and `git log -1 -- <file>` then returns the tip commit for every file;
7. the **non-vacuity floors** — this check's own anti-vacuity mechanism — covered
   by two tests that passed through a different code path. Disabling the floors
   entirely left both green: `BELOW FLOOR` is printed whether or not it fails the
   run, and a truncated fixture also drops its version rows, so the version
   assertion supplied the `HARD FAILURE` string and the exit code;
8. **security attributes not compared in the one case that needs them — so this
   check would have missed a recurrence of a drift it had already catalogued.**
   Replacing `secDiffers` with `false` left all 22 tests passing, because the one
   fixture that touched `proconfig` left the raw hash equal, so the cosmetic
   branch was unreachable. A function whose text changed, whose normalised body
   is identical and whose `SECURITY DEFINER` or `search_path` moved would have
   been classified COSMETIC and passed.

   **The instance is not hypothetical and it is in this check's own allowlist.**
   `seed-user-categories-search-path`: production pins `search_path` on
   `seed_user_categories`, the migration does not, and that pin is part of 038's
   hardening — a `SECURITY DEFINER` function without one resolves through
   whatever the calling role's `search_path` says. That entry was found BY HAND.
   The mechanism built to catch its successor could not have: reformat the
   function while dropping the pin and the row is classified cosmetic and the run
   stays green. A catalogued example of a drift class, sitting beside a blind
   spot for the same class.

7 and 8 were found on 2026-10-04 by a mutation sweep run *because a verdict had
been recorded without a measurement*: #64 said "13 guards, mutation-tested both
directions" and gave no result per guard. Re-running it properly is what surfaced
them. Reproduce the sweep with:

```
python scripts/mutation-harness.py scripts/schema-drift \
       scripts/schema-drift/mutations.json
```

**All eight were found by mutation-testing a guard or by reading output. None was
found by review**, including by the review that read the same files looking for
exactly this. A tool that catches defects is not thereby free of them, and the
practice that found these is the one most easily described as overhead.

The rules below generalise past this check entirely, and the first one subsumes
most of the rest.

### PRESENCE ASSERTIONS FAIL SAFE. ABSENCE ASSERTIONS FAIL OPEN.

#### And the rule applies to CLAIMS, not only to checks

**An absence claim carries an obligation to state where you looked.** "Nothing
tests X", "this never runs", "there are no other instances" — each is an absence
assertion in prose, and each fails open exactly like a `want 0` satisfied by a
command that errored. The difference is only that nobody expects a sentence to
need a control.

**The worked example, and it is better than the grep ones.** A chain mock threw
`TypeError: ... maybeSingle is not a function` inside a swallowing `catch`, so
the savings-logging path died unseen. From that I concluded, and wrote into a
report *and into a merged commit message*, that "Story 13.9's savings-expense
logging has never executed in any test."

It was wrong. `src/lib/services/__tests__/savingsTransactionService.test.ts` had
covered that function since the story shipped — both branches, create-the-category
and reuse-an-existing-one. **The paired check was one `ls`.** The rule for greps
had been written three hours earlier and was not applied to a sentence.

What was true is narrower and had to be re-derived: the *seam* is untested —
`addContribution` resolving the contributor's currency and passing it, with the
goal's name, through to the ledger entry. The `TypeError` died on exactly the
step the unit test skips, which is why the failure looked like total absence.

**So: before writing that something does not exist, name the search that
establishes it** — the glob you ran, the directory you listed, the grep and its
pattern. An absence claim with no stated search is an unpaired absence
assertion, and it propagates further than a broken check because prose gets
quoted.

#### A claim about your OWN ACTION is still a claim

"I merged it", "that's landed", "the fix is in" feel like memory rather than
inference, which is exactly why nobody pairs them. They are inference: you
pushed, you intended to merge, and you reported the intention.

**The paired check is reading the DESTINATION, not remembering the push.** For a
merge the destination is `main`, and the check is CONTENT — `git grep` for the
text the change introduced — not a SHA, because a squash-merge makes SHA
comparison worthless.

**The worked example is this pull request.** The PR carrying *"an absence claim
carries an obligation to state where you looked"* was reported as merged while it
was still open. `git grep -i "where you looked" main` returned nothing; the same
grep on this branch returned the line. The push had been remembered and the
destination never read.

It had also been RED for seventeen days without anyone seeing it, which is the
second half: **a pull request you opened and did not look at again is a
scheduled job with no schedule.** "A red PR is seen by its author, by
construction" assumed an author who returns. So before reporting a pull request
as done, read its check conclusions and report them — and before reporting it as
merged, read `main`.

#### The third rung: a TEST NAME is a claim too

Your own action, a prose report — and a test name. A mocked unit test named
*"cascade deletes auth.users record (verified through RLS and FK constraints)"*
verifies neither RLS nor a foreign key; its own body says the cascade "is
handled by database FK constraint". The name is the worst of the three rungs,
because it has the widest blast radius: it is what the next person reads INSTEAD
of writing the real test. The name was doing the work of a test that did not
exist.

So a test is named for what its assertions CHECK, never for what the code under
it is supposed to guarantee. If the guarantee matters and this test cannot check
it, the guarantee needs its own test — or a board item saying it has none.

#### CLOSE, NEVER DELETE: deletion manufactures absences

An audit of the scheduled-failure watchdog ran `gh api issues --state all` and got
`totalCount: 0` — none open, none closed, ever — and could not tell "it has never
worked" from "it has never had cause to". The true world was the good one: 39
scheduled runs since 29 October with 0 failures, and five self-test issues (#93–#96,
#98) proving the mechanism fires. All of it unrecoverable, because those issues had
been DELETED as clean-up; each now returns HTTP 410.

A closed issue and a deleted issue look identical to a count and completely
different to the truth, and an absence fails open — so the audit's honest answer
was "indistinguishable from never having worked". **An artifact whose purpose was
to prove a mechanism works is evidence, and evidence is not clutter.** The motive
for deleting was tidiness, which is exactly why this cannot rest on judgement.

What saved the answer is worth keeping: the `watchdog/random-test-order` LABEL
survived, because nobody thinks to tidy a label, and it could only have been
created by a real scheduled run. **When you need durable evidence that something
ran, prefer the artifact nobody would think to clean up.**

**WHAT MECHANISM CARRIES THIS: none yet, so this class is OPEN.** The self-test
that deleted those issues lived in a scratchpad, not in the repo, so there is no
artifact here whose default behaviour is to close rather than delete. The carrier
would be a repository self-test script for the watchdog that labels and closes its
issues and has no delete path at all. Until it exists, this paragraph is a
guidelines entry — which, by the note at the top of testing-guidelines.md, is the
footnote and not the remedy.

#### The original form, for checks

A check for *"X is there"* **fails** when the check itself breaks. A check for
*"X is **not** there"* **passes** when the check itself breaks. That is not a bug
in any particular check; it is a property of the shape, and it explains nearly
every defect this repository has found:

| the absence assertion | how it failed open |
| --- | --- |
| `grep -c THROWAWAY` over a branch, wanting 0 | the `git show rev:path` was mangled by MSYS path conversion, so three "want 0" checks returned 0 **because the command errored** |
| `jest -t <name>` with an unescaped name | matched nothing, exited 0, printed no tally — a suite reported 15 of 15 passing minutes before it reported 10 of 10 failing |
| the allowlist matcher | derived its tokens from a prose field, so every entry matched nothing and nothing was ever flagged |
| the TGRANT floor, and the test-count floor | a short or empty catalog reads as agreement; a run that matches nothing reports no passed count |
| the CI-wait polling loop | found no incomplete runs because it polled before any existed |
| an extractor using `'\u25cf'` in an ERE | two characters, backslash and u; matched nothing and silently dropped a whole suite from a sweep |

**So: every absence assertion needs a PAIRED PRESENCE ASSERTION in the same
run** — something the same code path, the same file read, the same query must
find, or the zeros mean nothing.

This is a pairing *requirement*, not a tip. When `#97`'s override removal was
verified, `Scheduled-failure watchdog -> 1` was not an extra check alongside the
four zeros: **it is what made the four zeros admissible.** Without it the four
were indistinguishable from a grep that never read the file — which, on the
first attempt, is exactly what they were.

The corollary is about you rather than the code: **when a paired check disagrees
with your expectation, correct the expectation first.** Verifying that same
override produced 1 schedule-gate where 2 was expected, and the code was right —
`pinned-order` gates on `!=` and `random-order` on `==`, so one `==` is correct.
A check disagreeing with you is not evidence the code is wrong.

### The rest

- **A guard is not done until it has been mutation-tested.** A guard with no
  recorded red state is not evidence that anything is checked — four of the six
  above were guards that could not fail.
- **VERIFY THAT THE STATE CHANGED — not that the command was issued, and not
  its exit code alone.** This is the general form of the verify-by-effect rule
  this file already applies to deploys and migrations, promoted because it keeps
  biting somewhere else: a command whose purpose is to change state is not
  evidence that state changed.

  Three SILENT NON-EXECUTIONS in one session, all of them quoting or parsing,
  and in all three the non-execution produced no visible complaint:

  | what was run | what happened |
  | --- | --- |
  | `git revert --no-edit -q` | exit 129 on a flag that does not exist |
  | `subprocess.run(['bash','-c',…])` | `bash` never resolved; every case exited 1 at launch, so four mutations "confirmed" while testing nothing |
  | a heredoc carrying `git stash` | failed to PARSE, so bash ran **none** of the command — and the following `git add -A` then committed a tree believed to be clean |

  Two of the three returned a status nobody read, which is the point: the exit
  code is not the effect. The third was caught by noticing the working tree was
  not clean — that is the effect check, and it should be the habit rather than
  the recovery. After a command meant to change something, look at the thing.

- **TESTABILITY IS A PROPERTY TO DESIGN FOR, NOT A CONSEQUENCE OF GOOD DESIGN.**
  *A mechanism verified only where it is hardest to verify is barely verified.*

  The scheduled-failure watchdog shelled out to `jq`, which is present on
  GitHub's runners and not on the machine it was written on — so it could only
  be exercised by pushing it and waiting for a nightly. Removing that dependency
  (`gh` embeds jq as `--jq`) was not tidying: it made the action runnable
  locally, and running it locally is what found the other two defects in it.

  So when building the next mechanism, ask whether exercising it needs
  conditions you can produce on demand. If it does not, it will be exercised
  rarely — and rarely-exercised is where every finding in this session has
  lived.

- **A TOOL CAN CONTAIN THE DEFECT IT WAS BUILT TO CATCH, and this is now the
  third occurrence.** The drift check itself held six defects, four of them
  guards that could not fail. The mutation harness reported four confirmations
  while testing nothing. And the watchdog, built to stop twenty-one notifications
  accumulating, would have OPENED A SECOND ISSUE: a freshly created issue is not
  returned by a label-filtered list for a few seconds, and acting on that empty
  answer creates a duplicate — the accumulation failure, rebuilt inside the
  mechanism preventing it.

  The remedy is scoped deliberately: retry **only** on the path where an empty
  answer is acted on destructively. Retrying everywhere would mask genuine
  empties, which is a different defect of the same shape.

- **WHEN A FILE MUST CONTAIN SPECIFIC BYTES, VERIFY THE BYTES RATHER THAN THE
  RENDERING.** An edit intended to write a literal `U+25CF` into a workflow
  landed as the six characters backslash-u-2-5-c-f instead, which in an ERE
  matches nothing. The displayed file looked correct. It was caught by auditing
  the file's code points, and the detail worth remembering is that the same
  transcoding corrupted the COMMENT EXPLAINING THE TRAP, two lines above the
  pattern it was warning about.

- **A MUTATION RESULT IS A DELTA FROM A GREEN BASELINE.** Red alone is not
  evidence; it may be the harness reporting its own plumbing. This is part of
  the rule above and not an addendum to it, because the rule as previously
  written — mutate, confirm red, restore — is satisfied exactly by a harness
  that fails identically in every state.

  Found on 2026-10-29 while mutation-testing the pinned-seed gate (#92). The
  harness invoked `subprocess.run(['bash', '-c', ...])` with no shell, `bash`
  did not resolve, **every** case exited 1 at launch, and all four mutations
  reported "as expected" while testing nothing. It was caught only because the
  BASELINES were red too — and the output had been filtered to the lines
  expected, which hid the actual error. So: run the baseline first, print every
  line rather than the ones you expect, and treat a red baseline as an abort
  rather than a result.
- **READING THE OUTPUT *IS* THE CHECK.** A green badge says a process exited 0.
  It does not say what the process compared, how many rows it read, or whether it
  compared anything at all. Defects 1, 2, 5 and 6 all sat behind a green or a red
  that nobody had read the body of — and #6 was found only because the version
  abort forced someone to look at what the comparison actually printed.

  **Corollary: echo before the thing that can fail.** The output has to exist
  before it can be read, and the information most needed on a failure is
  precisely the information that failure hides. The shared `local-supabase`
  action prints its pinned CLI version in its own FIRST step rather than only as
  a composite output, because an output is readable by the caller only once the
  whole composite SUCCEEDS — so a failure two steps later would leave no record
  of which definition the job had read. Diagnostic output belongs before the
  operation it describes, not after it.
- **A CHECK SATISFIED VACUOUSLY BY THE ABSENCE OF THE THING IT CHECKS FOR.**
  Four instances, four costumes, one sentence — and it is phrased this way
  because a reader can apply it to a check they are *writing*, rather than
  recognise it afterwards:

  | the check | what made it vacuous |
  | --- | --- |
  | the non-vacuity floors (defect 7) | `BELOW FLOOR` is printed whether or not it fails the run, and a truncated fixture also dropped its version rows, so another guard supplied the exit code |
  | "stays GREEN for an allowlisted difference" | put the difference on the PENDING side, which exits 0 whatever the allowlist says — it would have passed with the allowlist empty |
  | `git status --porcelain \| wc -l` as an idempotence check | returns 402 whether or not the second pass changed anything |
  | a CI wait loop polling "are any runs still in progress?" | ran before the runs existed, saw only older completed ones, and declared success |

  The last one is worth its own note: it was caught because the printed
  conclusions contradicted the loop — **rule 4 catching a violation of rule 4,
  one day after rule 4 was written down.**

- **A REDUNDANT CHECK IS NOT FREE THE WAY REDUNDANT STORAGE IS.** Two guards
  asserting the same precondition do not give you two chances to catch it: **the
  first one to speak defines the diagnosis, and nobody reads the second.** The CI
  copy of the RLS credentials check ran before the preflight and checked less —
  no variable names, no host check — so its weaker message is the one anybody
  would ever have seen, and the better one was unreachable in practice. When a
  check is duplicated, either delete the copy or make it *call* the original.

- **NEVER STATE A CONCLUSION BESIDE THE DATA THAT WOULD CONTRADICT IT — COMPUTE
  IT FROM THE DATA.** This holds in Python, in shell, in a PR body and in a
  report to a human. Three instances in one day, 2026-10-03/04:

  | what was asserted | what the same output showed |
  | --- | --- |
  | `git status --porcelain \| wc -l` as an idempotence check | returns 402 whether or not the second pass changed anything |
  | "HEAD was prettier-clean, so the reformat is mine" | measured on a copy outside the project with an explicit `--parser`, which resolves different config — it was never clean |
  | `echo "(no '-' lines above = nothing was reformatted)"` | 13 deletion lines, printed immediately above |

  The mutation harness was the same defect in Python: it derived its verdict from
  a regex while printing a tally parsed separately, and printed `NO TEST WENT RED`
  beneath `2 failed, 10 passed`, three times running. Fixing it there fixed one
  *instance*; the class is the rule above.

  **The proof that it matters is the `git revert` incident.** A tree-hash
  comparison caught a revert that had silently not happened — because the
  comparison was *computed*. An echoed "(reverted)" beside it would have hidden
  it, and three CI runs were dispatched against un-reverted code before the
  computed check disagreed.

  One mechanical note from the same incident: **`cmd 2>&1 | tail -1` discards a
  command's error.** `git revert --no-edit -q HEAD` exits 129 with a usage
  message — there is no `-q` — and `tail -1` on the merged stream kept the last
  line of something else, so a hard failure read as a quiet success. Check the
  exit code, not the tail of the output.

A corollary for any tool that reports on other tools: **a summary that *can*
disagree with its own data is a second source of truth about one fact.** And a
*known*-broken instrument is worse than an unknown-broken one: the surprise is
already spent, so the next wrong reading does not startle anybody — that harness
was used twice more after it was first seen misreporting.

## THE CHECK WAS DARK FOR 21 DAYS AND NOTHING SAID SO (2026-10-08 to 2026-10-29)

The record, from `gh run list --workflow=schema-drift.yml`:

| date | event | conclusion |
| --- | --- | --- |
| 2026-10-07 | schedule | success |
| 2026-10-08 | push + schedule | **failure** |
| 2026-10-09 … 2026-10-28 | schedule, one per day | **failure, 20 consecutive days** |
| 2026-10-29 | push | success |

**21 consecutive scheduled failures.** Every one failed on the same thing: the
`table_grant_entries` non-vacuity floor was 300, a migration legitimately
removed 97 grant entries, both catalogs read 293, and the floor refused to
proceed. The check fired correctly by its own rule and wrongly by its purpose,
and then kept doing so every night for three weeks.

**What the backlog turned out to be:** nothing. The first working run reported 0
hard failures, 0 pending, 25 allowlisted modifications all matched, allowlist
hygiene 5 of 5, and `postgres: match`. No drift accumulated during the blackout.

**That is luck, not a result.** For 21 days any genuine production drift would
have been invisible, and the thing that made it invisible was not a subtle
failure — it was a red X on a nightly workflow, 21 times, which nobody was
contracted to see.

### The gap, and it is not the floor

The floor is fixed (two-part non-vacuity: a low absolute floor for total
failure, plus cross-side agreement in magnitude for partial truncation — see
`scripts/schema-drift/compare.mjs`). **The gap that remains is that a scheduled
failure here notifies no one.**

`.github/workflows/test.yml` already argues this case for a different check, in
its own words: *"A red X on an already-deployed workflow is an alarm with nobody
contracted to hear it. On a solo project 'one minute of exposure' silently means
'until someone opens the tab'."* That reasoning applies verbatim to a nightly
drift run, and the response there was made automatic. Here it was not.

**Proposed remedy, not yet built:** on a `schedule` failure, open or update a
single GitHub issue with the run URL and the failing section, and close it when a
scheduled run next succeeds. One issue, reopened rather than duplicated, so three
weeks of failures is one notification that stays visible instead of 21 that are
not. This is the same move as the deploy job's automatic rollback: the alarm has
to reach someone, or the check is decoration with a cron schedule.

**Standing rule from this:** a check that can only be read by opening a tab is
not a check. When adding a scheduled workflow, add its failure path to something
that reaches a person in the same change — otherwise the first thing it measures
is how long a silent failure can last.

## The credential's second user: account-notice health (2026-11-25)

`schema_reader` now has ONE grant beyond the catalog: `EXECUTE` on
`public.account_notice_failure_summary()` (migration `20261125100000`). The
function returns counts per `(stage, kind, sqlstate)` of CONTAINED account-notice
failures, and nothing about any person; the role still reads no row of any table.
RLS test 18 checks this two ways. As the role, it probes four tables. As a sweep,
it confirms the role holds no privilege of any kind on any relation in public,
private, storage or auth, and that the summary is the ONLY SECURITY DEFINER
function it may execute. Production had none before this migration (checked
read-only on 2026-11-26).

`.github/workflows/account-notice-health.yml` logs in with it nightly at 06:43
UTC and fails while any failure is unacknowledged. Following the standing rule
above, its failure path reaches a person in the same change: the scheduled-failure
watchdog, label `watchdog/account-notices`. Both workflows that hold the secret
are kept off `pull_request` by `scripts/__tests__/production-credential-triggers.test.ts`,
which finds them by the secret itself.

The function is created by the migration, so the drift check compares it like
any other. Locally and in CI the migration creates `schema_reader` NOLOGIN when
it is missing, so the grant is the same statement everywhere. In production the
role already exists, and the `CREATE ROLE` branch never runs.
