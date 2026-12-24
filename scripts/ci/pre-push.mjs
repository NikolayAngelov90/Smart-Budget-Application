#!/usr/bin/env node
/**
 * The pre-push check (.githooks/pre-push runs this): CI's type check, linter and format check,
 * before anything leaves the machine. About a minute (measured 2026-12-25: 15 s, 35 s, 9 s).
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
 * being pushed: uncommitted changes or untracked files, or a push of any commit other than the
 * checked-out one (also when several refs are pushed at once: each must be HEAD). A tag counts by
 * the commit it points to. Deleting a remote branch pushes no code and is let through. A git
 * command that fails stops the push (it never reads as "clean").
 *
 * Installed by `npm install` / `npm ci` (the `prepare` script, scripts/ci/install-hooks.mjs).
 *
 * Test seams: PRE_PUSH_STEPS replaces the steps ONLY under NODE_ENV=test (Jest), and says so;
 * PRE_PUSH_DRY_RUN=1 prints the resolved commands and refuses the push, so neither is a bypass.
 */

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const STEP_NAMES = ['Run type check', 'Run linter', 'Check formatting'];
const ZERO = /^0+$/;

class Stop extends Error {}

/** A git command's output; a failing git command stops the push instead of reading as empty. */
function git(...args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Stop(
      `pre-push: STOP. \`git ${args.join(' ')}\` failed: ` +
        `${(result.stderr || result.error?.message || '').trim()}`
    );
  }
  return result.stdout.trim();
}

/** What git hands the hook on stdin; an empty or closed stdin is "nothing". */
function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch (error) {
    if (error.code === 'EOF' || error.code === 'EAGAIN') return '';
    throw error;
  }
}

/** The local shas being pushed ("<local ref> <local sha> <remote ref> <remote sha>" lines). */
function pushedShas(stdin) {
  return stdin
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 4)
    .map(([, localSha]) => localSha)
    .filter((sha) => !ZERO.test(sha));
}

function steps() {
  const injected = process.env.PRE_PUSH_STEPS;
  if (injected !== undefined && process.env.NODE_ENV === 'test') {
    let parsed;
    try {
      parsed = JSON.parse(injected);
    } catch {
      throw new Stop('pre-push: STOP. PRE_PUSH_STEPS is not JSON.');
    }
    if (!Array.isArray(parsed) || !parsed.every((s) => s && typeof s.run === 'string')) {
      throw new Stop('pre-push: STOP. PRE_PUSH_STEPS is not a list of { name, run }.');
    }
    console.log('pre-push: TEST STEPS in use (PRE_PUSH_STEPS), not the real checks.');
    return { list: parsed, injected: true };
  }
  const config = JSON.parse(readFileSync(new URL('./verify-steps.json', import.meta.url), 'utf8'));
  const list = STEP_NAMES.map((name) => {
    const step = config.run.find((s) => s.name === name);
    if (!step) throw new Stop(`pre-push: STOP. verify-steps.json has no step "${name}".`);
    return step;
  });
  return { list, injected: false };
}

function main() {
  const shas = pushedShas(readStdin());
  if (shas.length === 0) {
    console.log('pre-push: no commits pushed (a branch deletion): no checks.');
    return 0;
  }
  const head = git('rev-parse', 'HEAD');
  // A tag is pushed as the tag object's sha: compare the commit it points to.
  const other = shas.map((sha) => git('rev-parse', `${sha}^{commit}`)).find((c) => c !== head);
  if (other) {
    console.error(
      `pre-push: STOP. This pushes ${other.slice(0, 7)}, but the checked-out commit is ` +
        `${head.slice(0, 7)}: the checks would test the wrong code. Push one branch at a time ` +
        'from a checkout of it, or skip deliberately with --no-verify.'
    );
    return 1;
  }
  const dirty = git('status', '--porcelain', '--untracked-files=normal');
  if (dirty) {
    console.error(
      'pre-push: STOP. The working tree has changes that are not in the pushed commit; the ' +
        'checks would test those, not what you push. Commit them, or put them away with ' +
        '`git stash -u`, then push again:\n' +
        dirty
    );
    return 1;
  }
  const { list, injected } = steps();
  if (process.env.PRE_PUSH_DRY_RUN === '1') {
    for (const step of list) console.log(`pre-push: would run: ${step.run}`);
    console.error('pre-push: dry run: nothing was checked, so nothing is pushed.');
    return 1;
  }
  if (!injected && !existsSync('node_modules/.bin')) {
    console.error(
      'pre-push: STOP. No node_modules here (a new worktree or clone?): run `npm ci`, then push.'
    );
    return 1;
  }
  for (const step of list) {
    console.log(`pre-push: ${step.name}: ${step.run}`);
    const result = spawnSync(step.run, { stdio: 'inherit', shell: true });
    if (result.status !== 0) {
      console.error(`pre-push: FAILED: ${step.name}. Nothing was pushed.`);
      return 1;
    }
  }
  console.log(
    `pre-push: ${list.length} checks passed. The tests were NOT run here: ` +
      '`npm run verify` (in a worktree) before the push is still the rule.'
  );
  return 0;
}

try {
  process.exit(main());
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(error.message);
  process.exit(1);
}
