#!/usr/bin/env node
/**
 * `npm install` / `npm ci` (the `prepare` script): point git at the repo's tracked hooks in
 * .githooks/, so the pre-push check (scripts/ci/pre-push.mjs) runs in every clone and worktree
 * without a hook manager dependency.
 *
 * Never fails an install: where there is no git checkout (a Vercel build, a tarball) it says so
 * and stops. A clone that already points `core.hooksPath` somewhere else is left alone and told.
 */

import { spawnSync } from 'node:child_process';

const git = (...args) => spawnSync('git', args, { encoding: 'utf8' });

if (git('rev-parse', '--is-inside-work-tree').stdout?.trim() !== 'true') {
  console.log('install-hooks: not a git checkout; no hooks installed.');
  process.exit(0);
}
const current = git('config', '--get', 'core.hooksPath').stdout?.trim();
if (current && current !== '.githooks') {
  console.log(
    `install-hooks: core.hooksPath is already "${current}"; left alone. ` +
      'The pre-push check is not installed: run `git config core.hooksPath .githooks` to use it.'
  );
  process.exit(0);
}
if (current !== '.githooks') git('config', 'core.hooksPath', '.githooks');
console.log('install-hooks: git hooks from .githooks/ (pre-push: type check, lint, format).');
