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
 *      found from .github/workflows (not from a list), with its conclusion and
 *      age, and the scheduled runs that NEVER HAPPENED (see below);
 *   3. every open PR with its check conclusions.
 *
 * IT FAILS LOUDLY, NEVER EMPTY. An empty list is an absence, and absences fail
 * open: a GitHub query that errors, prints unparseable output, or a workflow
 * tree with no scheduled workflow at all, exits non-zero with the reason. "No
 * open watchdog issues" is printed only after a query that succeeded.
 *
 * A MISSED SCHEDULED RUN IS AN ABSENCE, AND ABSENCES FAIL OPEN. The watchdog
 * only sees runs that happen; a run GitHub never started leaves no trace for it.
 * This is the only place one can show. Each workflow's cron is read from its
 * file, and every time it should have fired after the last scheduled run, and
 * longer ago than the grace, counts as missed. GitHub starts scheduled runs late (9 to
 * 15 h late every day here, 5 to 9 December 2026), so the grace keeps an ordinary
 * delay from being an alarm. It is GRACE_SHARE of the workflow's own interval, read
 * from its cron: about 19 h for a daily job, 48 minutes for an hourly one. A fixed
 * 6 h flagged all four daily jobs every afternoon, and a fixed 20 h would hide
 * nineteen missed runs of an hourly job.
 * The first version used a fixed 30 h since the last run: it printed "ok" for
 * schema-drift at 29 h, five hours after its run was due (Niki, 2026-12-04).
 *
 * Test seams: STATUS_GH names a JS file run with node in place of `gh`, so the
 * tests can make every query fail or return chosen data; STATUS_NOW (ISO) fixes
 * the clock; STATUS_WORKFLOWS_DIR points at a fixture workflow tree.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GRACE_SHARE = 0.8; // of the cron's interval: a run later than this is missed
const MAX_SCAN_DAYS = 14; // past this, "at least N" is enough to know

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

const WORKFLOWS_DIR = process.env.STATUS_WORKFLOWS_DIR || path.join(ROOT, '.github', 'workflows');

/** Workflow files with a `schedule:` trigger, from the tree itself. */
export function scheduledWorkflows(dir = WORKFLOWS_DIR) {
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .filter((f) => /^\s+schedule:\s*$/m.test(readFileSync(path.join(dir, f), 'utf8')))
    .sort();
}

/** One cron field (minute, hour, day of month, month, day of week) -> the values it allows. */
function cronField(text, min, max, wf) {
  const values = new Set();
  for (const part of text.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) throw new StatusError(`${wf}: cannot read the cron field "${text}"`);
    const step = m[2] ? Number(m[2]) : 1;
    let [lo, hi] = m[1] === '*' ? [min, max] : m[1].split('-').map(Number);
    if (hi === undefined) hi = m[2] ? max : lo;
    if (lo < min || hi > max || lo > hi || step < 1)
      throw new StatusError(`${wf}: the cron field "${text}" is out of range`);
    for (let v = lo; v <= hi; v += step) values.add(v === 7 && max === 7 ? 0 : v);
  }
  return values;
}

/** The cron expressions of a workflow file, parsed (GitHub runs them in UTC). */
export function cronsOf(file, wf) {
  const exprs = [...readFileSync(file, 'utf8').matchAll(/^\s*-\s*cron:\s*['"]([^'"]+)['"]/gm)].map(
    (m) => m[1].trim()
  );
  if (exprs.length === 0)
    throw new StatusError(`${wf}: has a schedule: trigger but no cron line could be read`);
  return exprs.map((expr) => {
    const f = expr.split(/\s+/);
    if (f.length !== 5) throw new StatusError(`${wf}: "${expr}" is not a 5-field cron`);
    return {
      expr,
      minute: cronField(f[0], 0, 59, wf),
      hour: cronField(f[1], 0, 23, wf),
      dom: cronField(f[2], 1, 31, wf),
      month: cronField(f[3], 1, 12, wf),
      dow: cronField(f[4], 0, 7, wf),
      domAny: f[2] === '*',
      dowAny: f[4] === '*',
    };
  });
}

function fires(c, d) {
  if (!c.minute.has(d.getUTCMinutes()) || !c.hour.has(d.getUTCHours())) return false;
  if (!c.month.has(d.getUTCMonth() + 1)) return false;
  const dom = c.dom.has(d.getUTCDate());
  const dow = c.dow.has(d.getUTCDay());
  // cron: when both day fields are restricted, either one matching is enough
  return c.domAny && c.dowAny ? true : c.domAny ? dow : c.dowAny ? dom : dom || dow;
}

/** Every time one of the crons fires in (fromMs, toMs], oldest first. */
export function firesBetween(crons, fromMs, toMs) {
  const out = [];
  const start = Math.max(fromMs, toMs - MAX_SCAN_DAYS * 86_400_000);
  for (let t = Math.floor(start / 60_000) * 60_000 + 60_000; t <= toMs; t += 60_000) {
    const d = new Date(t);
    if (crons.some((c) => fires(c, d))) out.push(t);
  }
  return out;
}

/**
 * The shortest time between two runs, in ms, from the crons themselves. Measured over
 * a window that ends at `toMs`; a schedule that fires less than twice in it (monthly)
 * is treated as firing once per window.
 */
export function intervalOf(crons, toMs) {
  const times = firesBetween(crons, toMs - MAX_SCAN_DAYS * 86_400_000, toMs);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  return gaps.length ? Math.min(...gaps) : MAX_SCAN_DAYS * 86_400_000;
}

const field = (body, name) => (body.match(new RegExp(`^- ${name}: *(.+)$`, 'm')) || [])[1]?.trim();
const hoursSince = (iso, now) => (now - Date.parse(iso)) / 3_600_000;

export function collect(
  now = process.env.STATUS_NOW ? Date.parse(process.env.STATUS_NOW) : Date.now()
) {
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
    const crons = cronsOf(path.join(WORKFLOWS_DIR, wf), wf);
    if (runs.length === 0) {
      attention++;
      lines.push(`ATTENTION ${wf}: NO scheduled run has ever been recorded`);
      continue;
    }
    const r = runs[0];
    const age = hoursSince(r.createdAt, now);
    const verdict = r.status !== 'completed' ? r.status : r.conclusion;
    // Scheduled times after the last run that are past the grace: never started.
    const grace = GRACE_SHARE * intervalOf(crons, now);
    const missed = firesBetween(crons, Date.parse(r.createdAt), now - grace);
    const capped = Date.parse(r.createdAt) < now - MAX_SCAN_DAYS * 86_400_000;
    const bad = (r.status === 'completed' && r.conclusion !== 'success') || missed.length > 0;
    if (bad) attention++;
    const missedText = missed.length
      ? `, missed ${capped ? 'at least ' : ''}${missed.length} scheduled run(s), the first due ${new Date(missed[0]).toISOString().slice(0, 16)}Z`
      : '';
    lines.push(
      `${bad ? 'ATTENTION ' : 'ok        '}${wf}: ${verdict}, ${r.createdAt} (${age.toFixed(0)} h ago${missedText}) at ${String(r.headSha).slice(0, 7)}`,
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
