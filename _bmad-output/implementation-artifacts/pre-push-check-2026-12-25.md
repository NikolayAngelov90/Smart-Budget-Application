# A pre-push check that is hard to skip (2026-12-25)

Branch `chore/pre-push-checks`. No migration.

## The request (Niki, 2026-12-25)

"The format check that slipped again: `npm run verify` before every push is already the rule.
Make it hard to skip, for example with a pre-push hook that runs at least format, lint and
types. Say what you chose."

## What I chose, and why

- **A git pre-push hook, tracked in the repo** (`.githooks/pre-push` → `scripts/ci/pre-push.mjs`).
  Git runs it on every `git push`, from the terminal, an IDE or a script; skipping it takes
  `git push --no-verify`, a deliberate act. A rule someone has to remember is skipped exactly when
  it matters (the format check slipped in #106 and again in #202).
- **It runs CI's own three steps**, taken BY NAME from `scripts/ci/verify-steps.json` ("Run type
  check", "Run linter", "Check formatting"), which `verify-steps.test.ts` keeps equal to the CI
  workflow: the hook cannot drift from CI. Measured 2026-12-25 on this machine: format 9 s, lint
  35 s, types 15 s, about a minute in all.
- **Not the tests:** they take several minutes, which is what gets a hook switched off. The full
  `npm run verify` (in a worktree) stays the rule, and the hook says so on every push.
- **No hook manager dependency** (husky etc.): `npm install` / `npm ci` sets
  `core.hooksPath=.githooks` through the `prepare` script (`scripts/ci/install-hooks.mjs`).
- **It refuses when what it checks is not what is pushed:** it checks the working tree, so
  uncommitted changes, or a push of a commit other than the checked-out one, stop it with the
  reason. A branch deletion pushes no code and passes.

## Review triage (2026-12-25, four layers: BH, EC, VG, AA), written before any fix

| # | sev | source | finding | route / action |
|---|---|---|---|---|
| H1 | medium | BH+EC+VG+AA | A tag push is always refused: for an annotated tag git sends the tag object's sha, never HEAD's. No tags exist today. | **patch:** compare the commit a pushed sha points to (`^{commit}`). |
| H2 | low | BH+AA | Pushing several refs at once is refused if any is not HEAD: intended (the check would test the wrong code) but not written down or tested. | **patch:** said in the header and the message; a test. |
| H3 | medium | BH+EC | The git helper returns `''` when git fails, so a failed `git status` reads as a clean tree. | **patch:** a git failure stops the push (fail closed). |
| H4 | medium | BH+EC | `PRE_PUSH_STEPS` (the test seam) silently replaces the real checks if set in a shell; bad JSON crashes; the success line always says 3. | **patch:** honoured only under `NODE_ENV=test`, announced when used, validated; the success line counts the steps that ran. |
| H5 | medium | VG+AA (+BH) | The real step list is only checked against the source text (a regex); `steps()` without the test seam never runs in a test, so a wrong lookup could drop the format check with every test green. | **patch:** `PRE_PUSH_DRY_RUN=1` prints the resolved commands and refuses the push (so it is no bypass); a test runs the real path with it. |
| H6 | medium | BH+EC | `install-hooks` reads the global `core.hooksPath` too and then gives up; other spellings of `.githooks` read as "someone else's"; a failed write still prints "installed"; hooks already in `.git/hooks` stop running without a word. | **patch:** repo-local get/set, spellings normalised, the write checked, existing hooks named. |
| H7 | medium | BH+EC | A worktree without `node_modules` fails as "FAILED: Run type check"; a GUI git client without `node` on PATH fails as "node: not found". | **patch:** both say what to do. |
| H8 | medium | BH+AA | Clones get the hook only on their next `npm install`; a worktree on a branch from before this has no `.githooks/` (no hook there); README does not mention it; the choice was not recorded. | **patch:** README's contributing step and this record (the old-branch worktree is inherent: it gets the hook once it has the commit). |
| H9 | low | BH | `prepare` also writes git config in CI runners. | **patch:** skipped when `CI` is set. |
| H10 | medium | BH | The tests never go through `git push`: the sh wrapper, stdin and the exit code reaching git are untested. | **patch:** one end-to-end test pushing to a local bare remote through the real hook. |
| H11 | low | BH | Tests leave temp folders; their git helper ignores failures; the developer's own git config leaks into them. | **patch:** cleaned up, checked, isolated (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`). |
| H12 | low | BH | A temp path with a space breaks a test command (unquoted). | **patch:** quoted. |
| H13 | low | BH+AA | Any untracked file blocks the push, even one no check reads. Kept on purpose (an untracked `.ts` changes the type check); the message does not name the way out. | **patch:** the message names `git stash -u`. |
| H16 | low | EC | `readFileSync(0)` can throw EOF on an empty or closed stdin on Windows. | **patch:** EOF reads as empty. |
| H17 | low | AA | "About a minute" was not measured on record. | **patch (record):** measured above. |
| H18 | medium | BH+AA | #202's record: D2's reason answers reversal, not the concern raised (a household member who knows the id can compute the tag); D1 names the window but not who it affects. | **patch (record):** both said plainly, and why they are accepted. |
| H19 | low | AA | #202's record still says "Decision needed (unchanged)" further up; the deferred token-refresh item "belongs with D1 (b)", which is now not built. | **patch (record):** marked decided, the item's home said. |

**Dismissed (2):** running the three checks in parallel (H14: about a minute already; sequential
output stays readable and stops at the first failure); git-ignored `.ts` files in the local type
check (H15: the same as `npm run verify` locally; CI is the authority, and this hook only catches
what verify would).

## Fixes after the review

All "patch" items above are done: the script fails closed on a git failure, peels tags, checks
every pushed ref, honours the test seam only under Jest and says so, validates it, counts the
steps that ran, has a dry run that refuses the push, says what to do without `node_modules` or
without `node` on the client's PATH, and names `git stash -u`. The installer works on the repo's
own setting, normalises spellings, checks its write, names hooks that stop running, and skips CI.
README's contributing section has step 5. #202's record says who D1 affects, what D2 accepts, and
that the old "Decision needed" is decided.

## Evidence

- Tests (`scripts/__tests__/pre-push.test.ts`, throwaway repos isolated from the developer's git
  config, one push through `git push` and the real hook to a bare remote):
  `Tests:       21 passed, 21 total`.
- Mutants, restored from copies, each red on the test named for it (control
  `Tests:       21 passed, 21 total`): M1 tag not peeled (2 red: the tag test, and the git-failure
  test whose message no longer appears); M2 a failing git reads as empty (1); M3 the test seam
  honoured outside Jest (1); M4 a dry run lets the push through (1); M5 the real lookup takes the
  first three CI steps (1: the real-steps test); M6 the success line always says 3 (1); M7 no
  dirty-tree stop (2); M8 a failed step does not stop (2, incl. the `git push` test); M9 the
  installer reads the global hooks path (1); M10 spellings not normalised (1); M11 no CI skip (1);
  M12 existing hooks not named (1); M13 the hook ignores the script's answer (2, incl. the
  `git push` test). Before the review: P1-P6 (dirty tree, failed step, other commit, the format
  check dropped from the names, installer, deletion) all red.
- The hook ran on this branch's own first push (before the review fixes):
  `pre-push: 3 checks passed. The tests were NOT run here: ...`.
- `npm run verify` on this branch, run as `TZ=UTC npm run verify` (as CI runs; between local and
  UTC midnight the cache test that #204 fixes fails locally, and this branch predates #204). The
  first run caught a type error in the new test file (Next's types make `NODE_ENV` required in
  `ProcessEnv`), exactly what this hook is for; after the fix:
  ```
  files linted: 858   errors: 0   warnings: 0 (max 0)
  All matched files use Prettier code style!
  Test Suites: 37 skipped, 364 passed, 364 of 401 total
  Tests:       270 skipped, 4589 passed, 4859 total
  verify: OK for the CI test job ONLY - the RLS suite did NOT run (see the banner above)
  ```
