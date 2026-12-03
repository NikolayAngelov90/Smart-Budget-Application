#!/usr/bin/env node
/**
 * `npm run status`: what needs attention, in one go. Every report starts with
 * its output.
 *
 * WHY THIS EXISTS. Issue #111, the first real alarm the scheduled-failure
 * watchdog ever raised, opened on 2026-11-27 and sat unread for six days. The
 * reports in that time mentioned drift and stopped there. The watchdog worked;
 * the reader did not look. This script is the looking, so it does not depend on
 * remembering to.
 *
 * It prints:
 *   1. every OPEN issue carrying a `watchdog/*` label (title, count, signature,
 *      link);
 *   2. the last scheduled run of EVERY workflow that has a `schedule:` trigger,
 *      found from .github/workflows (not from a list), with its conclusion and age;
 *   3. every open PR with its check conclusions.
 *
 * IT FAILS LOUDLY, NEVER EMPTY. An empty list is an absence, and absences fail
 * open: a GitHub query that errors, prints unparseable output, or a workflow
 * tree with no scheduled workflow at all, exits non-zero with the reason. "No
 * open watchdog issues" is printed only after a query that succeeded.
 *
 * Test seam: STATUS_GH names a JS file run with node in place of `gh`, so the
 * tests can make every query fail or return chosen data.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const STALE_HOURS = 30; // a daily schedule that has not started for 30 h has missed a day

class StatusError extends Error {}

function gh(args) {
  const [cmd, pre] = process.env.STATUS_GH
    ? [process.execPath, [process.env.STATUS_GH]]
    : ['gh', []];
  let out;
  try {
    out = execFileSync(cmd, [...pre, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    const why = (e.stderr || e.message || '').toString().trim().split('\n')[0];
    throw new StatusError(`the GitHub query FAILED (gh ${args.join(' ')}): ${why}`);
  }
  try {
    return JSON.parse(out);
  } catch {
    throw new StatusError(
      `the GitHub query returned something that is not JSON (gh ${args.join(' ')})`
    );
  }
}

/** Workflow files with a `schedule:` trigger, from the tree itself. */
export function scheduledWorkflows(dir = path.join(ROOT, '.github', 'workflows')) {
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .filter((f) => /^\s+schedule:\s*$/m.test(readFileSync(path.join(dir, f), 'utf8')))
    .sort();
}

const field = (body, name) => (body.match(new RegExp(`^- ${name}: *(.+)$`, 'm')) || [])[1]?.trim();
const hoursSince = (iso, now) => (now - Date.parse(iso)) / 3_600_000;

export function collect(now = Date.now()) {
  const lines = [];
  let attention = 0;

  // 1. Watchdog issues.
  const issues = gh([
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    '200',
    '--json',
    'number,title,labels,body,url',
  ]);
  if (!Array.isArray(issues)) throw new StatusError('the issue list is not a list');
  const watchdog = issues.filter((i) =>
    (i.labels || []).some((l) => l.name.startsWith('watchdog/'))
  );
  lines.push('== Open watchdog issues');
  if (watchdog.length === 0) lines.push('none open (the issue query succeeded)');
  for (const i of watchdog) {
    attention++;
    const label = i.labels.find((l) => l.name.startsWith('watchdog/')).name;
    lines.push(
      `ATTENTION #${i.number} [${label}] ${i.title}`,
      `   consecutive: ${field(i.body, 'consecutive failures') ?? '?'}, first failure: ${field(i.body, 'first failure') ?? '?'}, signature: ${field(i.body, 'signature') ?? '?'}`,
      `   ${i.url}`
    );
  }

  // 2. The last scheduled run of every scheduled workflow.
  const workflows = scheduledWorkflows();
  if (workflows.length === 0)
    throw new StatusError(
      'no workflow with a schedule: trigger was found - the scan is broken, not the schedule'
    );
  lines.push('', '== Last scheduled run of each scheduled workflow');
  for (const wf of workflows) {
    const runs = gh([
      'run',
      'list',
      '--workflow',
      wf,
      '--event',
      'schedule',
      '--limit',
      '1',
      '--json',
      'conclusion,status,createdAt,url,headSha',
    ]);
    if (!Array.isArray(runs)) throw new StatusError(`the run list for ${wf} is not a list`);
    if (runs.length === 0) {
      attention++;
      lines.push(`ATTENTION ${wf}: NO scheduled run has ever been recorded`);
      continue;
    }
    const r = runs[0];
    const age = hoursSince(r.createdAt, now);
    const verdict = r.status !== 'completed' ? r.status : r.conclusion;
    const bad = (r.status === 'completed' && r.conclusion !== 'success') || age > STALE_HOURS;
    if (bad) attention++;
    lines.push(
      `${bad ? 'ATTENTION ' : 'ok        '}${wf}: ${verdict}, ${r.createdAt} (${age.toFixed(0)} h ago${age > STALE_HOURS ? `, more than ${STALE_HOURS} h: a scheduled day was missed` : ''}) at ${String(r.headSha).slice(0, 7)}`,
      `   ${r.url}`
    );
  }

  // 3. Open PRs and their checks.
  const prs = gh([
    'pr',
    'list',
    '--state',
    'open',
    '--limit',
    '100',
    '--json',
    'number,title,isDraft,url,statusCheckRollup',
  ]);
  if (!Array.isArray(prs)) throw new StatusError('the PR list is not a list');
  lines.push('', '== Open pull requests');
  if (prs.length === 0) lines.push('none open (the PR query succeeded)');
  for (const p of prs) {
    const checks = (p.statusCheckRollup || []).map((c) => ({
      name: c.name || c.context,
      result: (c.conclusion || c.state || c.status || 'UNKNOWN').toUpperCase(),
    }));
    const counts = {};
    for (const c of checks) counts[c.result] = (counts[c.result] || 0) + 1;
    const failing = checks.filter((c) =>
      ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED'].includes(c.result)
    );
    const pending = checks.filter((c) =>
      ['PENDING', 'IN_PROGRESS', 'QUEUED', 'EXPECTED'].includes(c.result)
    );
    if (failing.length) attention++;
    lines.push(
      `${failing.length ? 'ATTENTION ' : 'pr        '}#${p.number}${p.isDraft ? ' (draft)' : ''} ${p.title}`,
      `   checks: ${
        checks.length
          ? Object.entries(counts)
              .map(([k, v]) => `${v} ${k}`)
              .join(', ')
          : 'NONE reported'
      }${failing.length ? ` | failing: ${failing.map((c) => c.name).join(', ')}` : ''}${pending.length ? ` | pending: ${pending.map((c) => c.name).join(', ')}` : ''}`,
      `   ${p.url}`
    );
  }

  lines.push(
    '',
    `status: ${attention === 0 ? 'nothing needs attention' : `${attention} item(s) need attention`}`
  );
  return { lines, attention };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  try {
    const { lines } = collect();
    console.log(lines.join('\n'));
  } catch (e) {
    console.error(`status: FAILED - ${e.message}`);
    console.error(
      'status: nothing above may be read as "all clear"; an empty answer was not produced.'
    );
    process.exit(1);
  }
}
