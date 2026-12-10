/**
 * @jest-environment node
 *
 * `npm run status` (scripts/status.mjs): what needs attention, before every
 * report. Issue #111 sat unread for six days because nothing made anyone look.
 *
 * The must-find: a GitHub query that fails, or answers with something that is
 * not a list, makes the script FAIL LOUDLY. It never prints an empty list in
 * place of an answer, because an empty list reads as "all clear".
 *
 * A fake `gh` (STATUS_GH) answers each query from a JSON plan, so every path
 * runs without the network.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'status.mjs');

/** A fake gh: looks up "issue" / "run:<workflow>" / "pr" in STATUS_PLAN; "FAIL" exits 1, "GARBLE" prints non-JSON. */
const FAKE_GH = `
const plan = JSON.parse(process.env.STATUS_PLAN);
const a = process.argv.slice(2);
const key = a[0] === 'run' ? 'run:' + a[a.indexOf('--workflow') + 1] : a[0];
const answer = key in plan ? plan[key] : plan['run:*'];
if (answer === 'FAIL') { process.stderr.write('HTTP 502: Bad Gateway\\n'); process.exit(1); }
if (answer === 'GARBLE') { process.stdout.write('<html>oops</html>'); process.exit(0); }
process.stdout.write(JSON.stringify(answer));
`;

const NOW = new Date().toISOString();
const OK_PLAN = {
  issue: [],
  'run:*': [
    { conclusion: 'success', status: 'completed', createdAt: NOW, url: 'u', headSha: 'abcdef1234' },
  ],
  pr: [],
};

function run(plan: Record<string, unknown>, extraEnv: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-'));
  const fake = path.join(dir, 'gh.js');
  fs.writeFileSync(fake, FAKE_GH);
  const r = spawnSync(process.execPath, [SCRIPT], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, STATUS_GH: fake, STATUS_PLAN: JSON.stringify(plan), ...extraEnv },
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const SCHEDULED = [
  'account-notice-health.yml',
  'dependency-audit.yml',
  'schema-drift.yml',
  'test-order.yml',
];

describe('npm run status', () => {
  test('CONTROL: it finds every scheduled workflow from the tree itself', () => {
    const r = run(OK_PLAN);
    expect(r.status).toBe(0);
    for (const wf of SCHEDULED)
      expect(r.out).toMatch(new RegExp(`ok +${wf.replace('.', '\\.')}: success`));
    expect(r.out).toContain('none open (the issue query succeeded)');
    expect(r.out).toContain('status: nothing needs attention');
  });

  test.each([
    ['the issue query fails', { ...OK_PLAN, issue: 'FAIL' }],
    ['a run query fails', { ...OK_PLAN, 'run:schema-drift.yml': 'FAIL' }],
    ['the PR query fails', { ...OK_PLAN, pr: 'FAIL' }],
    ['a query answers with something that is not JSON', { ...OK_PLAN, issue: 'GARBLE' }],
    ['a query answers with JSON that is not a list', { ...OK_PLAN, pr: { message: 'Not Found' } }],
  ])('MUST-FIND: %s -> it fails loudly, and prints no empty list as an answer', (_label, plan) => {
    const r = run(plan);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/status: FAILED - /);
    expect(r.out).not.toContain('none open');
    expect(r.out).not.toContain('nothing needs attention');
  });

  test('an open watchdog issue is shown with its count, first failure, signature and link', () => {
    const r = run({
      ...OK_PLAN,
      issue: [
        {
          number: 111,
          title: 'Nightly random test order failing (since 2026-12-01)',
          url: 'https://example/111',
          labels: [{ name: 'watchdog/random-test-order' }],
          body: '- first failure: 2026-12-01\n- consecutive failures: 2\n- signature: f32ddef007d1\n',
        },
        { number: 5, title: 'an ordinary issue', url: 'x', labels: [{ name: 'bug' }], body: '' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.out).toContain('ATTENTION #111 [watchdog/random-test-order]');
    expect(r.out).toContain('consecutive: 2, first failure: 2026-12-01, signature: f32ddef007d1');
    expect(r.out).toContain('https://example/111');
    expect(r.out).not.toContain('an ordinary issue');
  });

  test('a failed, missing or stale scheduled run needs attention', () => {
    const old = new Date(Date.now() - 50 * 3_600_000).toISOString();
    const r = run({
      ...OK_PLAN,
      'run:test-order.yml': [
        { conclusion: 'failure', status: 'completed', createdAt: NOW, url: 'u', headSha: 'a' },
      ],
      'run:schema-drift.yml': [],
      'run:account-notice-health.yml': [
        { conclusion: 'success', status: 'completed', createdAt: old, url: 'u', headSha: 'a' },
      ],
    });
    expect(r.out).toMatch(/ATTENTION test-order\.yml: failure/);
    expect(r.out).toMatch(/ATTENTION schema-drift\.yml: NO scheduled run has ever been recorded/);
    expect(r.out).toMatch(
      /ATTENTION account-notice-health\.yml: success.*missed \d+ scheduled run\(s\)/
    );
    expect(r.out).toContain('status: 3 item(s) need attention');
  });

  test('an open PR shows its check conclusions, and a failing check needs attention', () => {
    const r = run({
      ...OK_PLAN,
      pr: [
        {
          number: 112,
          title: 'feat(names)',
          isDraft: true,
          url: 'https://example/112',
          statusCheckRollup: [
            { name: 'Run Tests (22.x)', conclusion: 'SUCCESS' },
            { name: 'RLS Integration Tests', conclusion: 'FAILURE' },
            { context: 'codecov/patch', state: 'SUCCESS' },
          ],
        },
      ],
    });
    expect(r.out).toContain('ATTENTION #112 (draft) feat(names)');
    expect(r.out).toContain('checks: 2 SUCCESS, 1 FAILURE | failing: RLS Integration Tests');
  });
});

// =============================================================================
// A SCHEDULED RUN THAT NEVER HAPPENED. The watchdog only sees runs that happen,
// so this is the only place a missing one can show. Fixture workflow files and a
// fixed clock (STATUS_NOW), so every boundary is exact.
// =============================================================================
describe('npm run status: missed scheduled runs, derived from each cron', () => {
  function withWorkflows(files: Record<string, string>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-wf-'));
    for (const [name, cron] of Object.entries(files)) {
      fs.writeFileSync(
        path.join(dir, name),
        `name: ${name}
on:
  schedule:
    - cron: '${cron}'
  workflow_dispatch:
`
      );
    }
    return dir;
  }
  const lastRun = (createdAt: string) => [
    { conclusion: 'success', status: 'completed', createdAt, url: 'u', headSha: 'abcdef1' },
  ];
  function check(cron: string, createdAt: string, now: string) {
    const dir = withWorkflows({ 'job.yml': cron });
    try {
      return run(
        { issue: [], 'run:job.yml': lastRun(createdAt), pr: [] },
        { STATUS_WORKFLOWS_DIR: dir, STATUS_NOW: now }
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // The grace is 0.8 of the cron's own interval: 19 h 12 min for a daily job. GitHub
  // started the daily jobs 9 to 15 h late on every one of 5 to 9 December 2026.
  const YESTERDAY = '2026-12-03T06:23:30Z';

  test('MUST-FIND: a daily run 21 h late needs attention', () => {
    const r = check('0 6 * * *', YESTERDAY, '2026-12-05T03:00:00Z');
    expect(r.status).toBe(0);
    expect(r.out).toContain(
      'ATTENTION job.yml: success, 2026-12-03T06:23:30Z (45 h ago, missed 1 scheduled run(s), the first due 2026-12-04T06:00Z)'
    );
    expect(r.out).toContain('status: 1 item(s) need attention');
  });

  test('a daily run 15 h late is ordinary here', () => {
    const r = check('0 6 * * *', YESTERDAY, '2026-12-04T21:00:00Z');
    expect(r.out).toMatch(/^ok +job\.yml: success/m);
    expect(r.out).toContain('status: nothing needs attention');
  });

  test('the boundary is exact: 19 h 12 min late is missed, a minute less is not', () => {
    expect(check('0 6 * * *', YESTERDAY, '2026-12-05T01:12:00Z').out).toMatch(/ATTENTION job\.yml/);
    expect(check('0 6 * * *', YESTERDAY, '2026-12-05T01:11:00Z').out).toMatch(/^ok +job\.yml/m);
  });

  test('MUST-FIND: a run that was itself 15 h late does not hide the next missed one', () => {
    // Due the 4th, ran at 21:00. The one due on the 5th never came.
    const r = check('0 6 * * *', '2026-12-04T21:00:00Z', '2026-12-06T03:00:00Z');
    expect(r.out).toContain('missed 1 scheduled run(s), the first due 2026-12-05T06:00Z');
  });

  test('MUST-FIND: an hourly job does not inherit the daily grace', () => {
    // Due 11:00, now 11:50: 50 minutes late, over its 48.
    expect(check('0 * * * *', '2026-12-04T10:02:00Z', '2026-12-04T11:50:00Z').out).toMatch(
      /ATTENTION job\.yml: .*missed 1 scheduled run/
    );
    expect(check('0 * * * *', '2026-12-04T10:02:00Z', '2026-12-04T11:40:00Z').out).toMatch(
      /^ok +job\.yml/m
    );
  });

  test('two missed days count as two', () => {
    const r = check('0 6 * * *', '2026-12-02T06:05:00Z', '2026-12-05T03:00:00Z');
    expect(r.out).toContain('missed 2 scheduled run(s), the first due 2026-12-03T06:00Z');
  });

  test('a weekly cron: five days late is not missed yet, six days late is', () => {
    // Mondays 05:23; the last run was Monday 2026-11-30, the next was due 2026-12-07.
    const last = '2026-11-30T05:40:00Z';
    expect(check('23 5 * * 1', last, '2026-12-12T05:23:00Z').out).toMatch(/^ok +job\.yml/m);
    expect(check('23 5 * * 1', last, '2026-12-13T05:23:00Z').out).toMatch(/ATTENTION job\.yml/);
  });

  test('a monthly cron: fires at most once in the window, and is missed after 11 days', () => {
    const last = '2026-11-01T06:05:00Z';
    expect(check('0 6 1 * *', last, '2026-12-12T06:00:00Z').out).toMatch(/^ok +job\.yml/m);
    expect(check('0 6 1 * *', last, '2026-12-13T06:00:00Z').out).toMatch(/ATTENTION job\.yml/);
  });

  test('a step cron, every 30 minutes: the grace is 24 minutes', () => {
    const r = check('*/30 * * * *', '2026-12-04T06:00:00Z', '2026-12-04T07:25:00Z');
    expect(r.out).toContain('missed 2 scheduled run(s), the first due 2026-12-04T06:30Z');
  });

  test('MUST-FIND: a cron it cannot read fails loudly, never "ok"', () => {
    const r = check('0 25 * * *', '2026-12-04T06:00:00Z', '2026-12-04T13:00:00Z');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/status: FAILED - job\.yml: the cron field "25" is out of range/);
    expect(r.out).not.toContain('nothing needs attention');
  });
});
