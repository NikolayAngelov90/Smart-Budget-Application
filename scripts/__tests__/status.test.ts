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

function run(plan: Record<string, unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-'));
  const fake = path.join(dir, 'gh.js');
  fs.writeFileSync(fake, FAKE_GH);
  const r = spawnSync(process.execPath, [SCRIPT], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, STATUS_GH: fake, STATUS_PLAN: JSON.stringify(plan) },
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const SCHEDULED = ['account-notice-health.yml', 'schema-drift.yml', 'test-order.yml'];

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
      /ATTENTION account-notice-health\.yml: success.*a scheduled day was missed/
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
