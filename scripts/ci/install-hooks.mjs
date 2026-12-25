#!/usr/bin/env node
/**
 * `npm install` / `npm ci` (the `prepare` script): point git at the repo's tracked hooks in
 * .githooks/, so the pre-push check (scripts/ci/pre-push.mjs) runs in every clone and worktree
 * without a hook manager dependency. Check it with `git config --local core.hooksPath`.
 *
 * - Never fails an install: without a git checkout (a Vercel build, a tarball), or in CI, it says
 *   so and stops.
 * - Reads and writes the REPO's setting only (a global core.hooksPath is overridden by it).
 * - A repo already pointed at another hooks folder is left alone, and told how to switch.
 * - Hooks already in .git/hooks stop running once core.hooksPath is set: they are named.
 * - The write is checked: it never says "installed" when it is not.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const TARGET = '.githooks';
const git = (...args) => spawnSync('git', args, { encoding: 'utf8' });
const say = (text) => console.log(`install-hooks: ${text}`);

if (process.env.CI) {
  say('CI: no hooks installed.');
  process.exit(0);
}
if (git('rev-parse', '--is-inside-work-tree').stdout?.trim() !== 'true') {
  say('not a git checkout; no hooks installed.');
  process.exit(0);
}

/** ".githooks", "./.githooks", ".githooks/" and the absolute path are all the same folder. */
const top = git('rev-parse', '--show-toplevel').stdout.trim();
const same = (value) => path.resolve(top, value) === path.resolve(top, TARGET);

const current = git('config', '--local', '--get', 'core.hooksPath').stdout?.trim();
if (current && !same(current)) {
  say(
    `core.hooksPath is already "${current}" in this repo; left alone. The pre-push check is ` +
      `NOT installed: run \`git config core.hooksPath ${TARGET}\` to use it.`
  );
  process.exit(0);
}
if (!current) {
  const hooksDir = path.resolve(top, git('rev-parse', '--git-common-dir').stdout.trim(), 'hooks');
  const own = existsSync(hooksDir)
    ? readdirSync(hooksDir).filter((name) => !name.endsWith('.sample'))
    : [];
  if (own.length > 0) {
    say(`these hooks in ${hooksDir} stop running now: ${own.join(', ')}. Move them to ${TARGET}/.`);
  }
  const write = git('config', '--local', 'core.hooksPath', TARGET);
  if (write.status !== 0) {
    say(
      `could not set core.hooksPath (${write.stderr.trim()}); the pre-push check is NOT installed.`
    );
    process.exit(0);
  }
}
say(`git hooks from ${TARGET}/ (pre-push: type check, lint, format).`);
