#!/usr/bin/env node
/**
 * The pre-push check (.githooks/pre-push runs this): CI's type check, linter and format check,
 * before anything leaves the machine. About a minute.
 *
 * WHY. `npm run verify` before every push was already the rule, and the format check still
 * slipped twice (PR #106, PR #202): a rule someone has to remember is skipped exactly when it
 * matters. Niki, 2026-12-25: make it hard to skip. Git runs this on every `git push`; skipping
 * it takes `git push --no-verify`, a deliberate act.
 *
 * WHAT IT RUNS. The three steps are taken BY NAME from scripts/ci/verify-steps.json (the CI test
 * job's steps, kept equal to test.yml by verify-steps.test.ts), so they cannot drift from CI.
 * The tests are not run here (several minutes): `npm run verify` stays the rule for them, and
 * this says so on every push.
 *
 * WHAT IT REFUSES. It checks the working tree, so it stops when the working tree is not what is
 * being pushed: uncommitted changes, or a push of a commit other than the checked-out one.
 * Deleting a remote branch pushes nothing and is let through.
 *
 * Installed by `npm install` / `npm ci` (the `prepare` script, scripts/ci/install-hooks.mjs).
 * PRE_PUSH_STEPS lets this script's own test run it on harmless steps.
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const STEP_NAMES = ['Run type check', 'Run linter', 'Check formatting'];
const ZERO = /^0+$/;

const git = (...args) => spawnSync('git', args, { encoding: 'utf8' }).stdout?.trim() ?? '';

/** The commits being pushed (git hands "<local ref> <local sha> <remote ref> <remote sha>"). */
function pushedCommits(stdin) {
  return stdin
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 4)
    .map(([, localSha]) => localSha)
    .filter((sha) => !ZERO.test(sha));
}

function steps() {
  if (process.env.PRE_PUSH_STEPS) return JSON.parse(process.env.PRE_PUSH_STEPS);
  const config = JSON.parse(readFileSync(new URL('./verify-steps.json', import.meta.url), 'utf8'));
  return STEP_NAMES.map((name) => {
    const step = config.run.find((s) => s.name === name);
    if (!step) throw new Error(`pre-push: verify-steps.json has no step "${name}"`);
    return step;
  });
}

function main() {
  const commits = pushedCommits(readFileSync(0, 'utf8'));
  if (commits.length === 0) {
    console.log('pre-push: nothing pushed (a deletion): no checks.');
    return 0;
  }
  const head = git('rev-parse', 'HEAD');
  const other = commits.find((sha) => sha !== head);
  if (other) {
    console.error(
      `pre-push: STOP. This pushes ${other.slice(0, 7)}, but the checked-out commit is ` +
        `${head.slice(0, 7)}: the checks would test the wrong code. Check out what you push, ` +
        'or skip deliberately with --no-verify.'
    );
    return 1;
  }
  const dirty = git('status', '--porcelain', '--untracked-files=normal');
  if (dirty) {
    console.error(
      'pre-push: STOP. The working tree has changes that are not in the pushed commit; the ' +
        'checks would test those, not what you push. Commit or stash them first:\n' +
        dirty
    );
    return 1;
  }
  for (const step of steps()) {
    console.log(`pre-push: ${step.name}: ${step.run}`);
    const result = spawnSync(step.run, { stdio: 'inherit', shell: true });
    if (result.status !== 0) {
      console.error(`pre-push: FAILED: ${step.name}. Nothing was pushed.`);
      return 1;
    }
  }
  console.log(
    `pre-push: ${STEP_NAMES.length} checks passed. The tests were NOT run here: ` +
      '`npm run verify` (in a worktree) before the push is still the rule.'
  );
  return 0;
}

process.exit(main());
