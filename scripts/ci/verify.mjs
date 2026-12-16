#!/usr/bin/env node
/**
 * `npm run verify`: the CI test job's steps, locally, in CI's order.
 *
 * WHY THIS EXISTS. PR #106 failed CI on `Check formatting` because the local
 * checks before the push were a list kept in memory, and it had no
 * format:check. A list someone remembers is a guideline with one reader. This
 * is the mechanism: the steps live in scripts/ci/verify-steps.json, and
 * scripts/__tests__/verify-steps.test.ts fails whenever test.yml's test job has
 * a `run:` step that the JSON neither runs nor skips with a reason.
 *
 * WHAT IT DOES NOT COVER. `uses:` steps (checkout, setup-node, the pinned-npm
 * action, the Codecov upload) are actions, not commands. The pinned npm is
 * checked below instead: the action installs npm globally, which a local check
 * must not do. Other workflows (pinned test order, RLS, drift) are separate jobs
 * with their own commands.
 *
 * Stops at the first failing step, except a step CI marks continue-on-error,
 * which is reported as a warning, as CI treats it.
 *
 * THE RLS SUITE (2026-12-16). Inside `Run tests` its suites are SKIPPED, not passed:
 * they need the local stack's credentials. With RLS_TEST_* set, verify runs it after
 * the CI steps (which themselves run without those credentials, as in CI). Without
 * them it says so in a banner and in its last line, so a skipped suite is never read
 * as a passed one.
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// VERIFY_STEPS lets this script's own test run it on harmless steps.
const config = JSON.parse(
  readFileSync(process.env.VERIFY_STEPS ?? new URL('./verify-steps.json', import.meta.url), 'utf8')
);

const RLS_VARS = [
  'RLS_TEST_SUPABASE_URL',
  'RLS_TEST_SUPABASE_ANON_KEY',
  'RLS_TEST_SUPABASE_SERVICE_KEY',
];
const rlsReady = RLS_VARS.every((name) => process.env[name]);
/** The CI steps run without the RLS credentials, as they do in CI. */
const ciEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !RLS_VARS.includes(k))
);

// The local stand-in for `uses: ./.github/actions/pinned-npm`, which runs
// `npm ci` with exactly the npm package.json pins.
const pinned = process.env.VERIFY_STEPS
  ? 'skip'
  : /^npm@(\d+\.\d+\.\d+)$/.exec(
      JSON.parse(readFileSync('package.json', 'utf8')).packageManager ?? ''
    )?.[1];
const npmVersion = spawnSync('npm', ['--version'], {
  encoding: 'utf8',
  shell: true,
}).stdout?.trim();
if (pinned !== 'skip' && (!pinned || npmVersion !== pinned)) {
  console.error(
    `verify: npm on PATH is ${npmVersion || 'missing'}; package.json pins ${pinned || 'nothing'}. ` +
      'CI installs the pinned npm first (scripts/ci/pinned-npm.sh). Install it, then re-run.'
  );
  process.exit(1);
}
console.log(`verify: npm ${npmVersion} (pinned) - running ${config.workflow} job "${config.job}"`);
for (const s of config.skip) console.log(`verify: SKIP  ${s.name} - ${s.why}`);
const rlsBanner = [
  '',
  'verify: ######################################################################',
  'verify: #  NOT RUN: the RLS suite. Inside "Run tests" its suites are SKIPPED,   #',
  'verify: #  NOT PASSED: RLS_TEST_* is not set (the local stack is not running).  #',
  'verify: #  Before pushing a change to anything the RLS tests cover, run it:     #',
  'verify: #    npx supabase@2.105.0 start --workdir <repo>   (from outside it)    #',
  'verify: #    then: npm run test:rls   (with the RLS_TEST_* it prints)           #',
  'verify: ######################################################################',
];
if (config.rls && !rlsReady) for (const line of rlsBanner) console.log(line);

const results = [];
let failed = false;
for (const step of config.run) {
  console.log(`\nverify: ▶ ${step.name}  (${step.run})`);
  const started = Date.now();
  const { status } = spawnSync(step.run, { stdio: 'inherit', shell: true, env: ciEnv });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (status === 0) {
    results.push(`ok    ${step.name} (${seconds}s)`);
  } else if (step.continueOnError) {
    results.push(`WARN  ${step.name} (${seconds}s) - exit ${status}; continue-on-error, as in CI`);
  } else {
    results.push(`FAIL  ${step.name} (${seconds}s) - exit ${status}`);
    failed = true;
    break;
  }
}

let rlsRan = false;
if (!failed && config.rls && rlsReady) {
  console.log(`\nverify: ▶ ${config.rls.name}  (${config.rls.run})`);
  const started = Date.now();
  const { status } = spawnSync(config.rls.run, { stdio: 'inherit', shell: true });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  rlsRan = true;
  if (status === 0) results.push(`ok    ${config.rls.name} (${seconds}s)`);
  else {
    results.push(`FAIL  ${config.rls.name} (${seconds}s) - exit ${status}`);
    failed = true;
  }
}

const notRun = config.run.slice(results.length).map((s) => `-     ${s.name} (not run)`);
if (config.rls && !rlsRan)
  notRun.push(`NOT RUN  ${config.rls.name} - RLS_TEST_* not set; its suites were SKIPPED`);
console.log(`\nverify summary (${config.workflow}, job "${config.job}"):`);
for (const line of [...results, ...notRun]) console.log(`  ${line}`);
console.log(
  failed
    ? 'verify: FAILED'
    : rlsRan || !config.rls
      ? 'verify: OK - every runnable step of the CI test job passed, and the RLS suite'
      : 'verify: OK for the CI test job ONLY - the RLS suite did NOT run (see the banner above)'
);
process.exit(failed ? 1 : 0);
