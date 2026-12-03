/**
 * @jest-environment node
 *
 * scripts/ci/audit-critical.mjs, the scheduled dependency audit's check.
 *
 * GHSA-ghv9-86vm-4v8m (cross-spawn, critical) arrived on 2026-12-01 and failed
 * nothing, because the CI audit step is continue-on-error. The scheduled job runs
 * this script and hands its signature and details to the scheduled-failure
 * watchdog. The fixtures are npm's real `npm audit --json` shape: the
 * cross-spawn entry is copied from the audit of main's lockfile before the fix.
 *
 * MUST-FIND: a critical advisory fails the run; so does an audit that could not
 * run, or answered with something unreadable. Neither may pass as "no critical".
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const crypto = jest.requireActual('crypto') as typeof import('crypto');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'ci', 'audit-critical.mjs');

/** The cross-spawn entry exactly as `npm audit --json` reported it (main, 2026-12-03). */
const CROSS_SPAWN = {
  name: 'cross-spawn',
  severity: 'critical',
  isDirect: false,
  via: [
    {
      source: 1250823,
      name: 'cross-spawn',
      dependency: 'cross-spawn',
      title: 'cross-spawn: Command injection on Windows when spawning batch files',
      url: 'https://github.com/advisories/GHSA-ghv9-86vm-4v8m',
      severity: 'critical',
      cwe: ['CWE-78'],
      cvss: { score: 0, vectorString: null },
      range: '>=7.0.0 <7.1.0',
    },
  ],
  effects: [],
  range: '7.0.0 - 7.0.6',
  nodes: ['node_modules/cross-spawn'],
  fixAvailable: true,
};
const MODERATE = {
  name: '@jest/core',
  severity: 'moderate',
  isDirect: false,
  via: ['@jest/reporters', 'jest-config'],
  effects: ['jest'],
  range: '>=30.5.0',
  nodes: ['node_modules/@jest/core'],
  fixAvailable: true,
};
const counts = (critical: number, moderate: number) => ({
  info: 0,
  low: 0,
  moderate,
  high: 0,
  critical,
  total: critical + moderate,
});

function run(answer: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  const json = path.join(dir, 'audit.json');
  const out = path.join(dir, 'github-output');
  fs.writeFileSync(json, typeof answer === 'string' ? answer : JSON.stringify(answer));
  fs.writeFileSync(out, '');
  const r = spawnSync(process.execPath, [SCRIPT, '--from-json', json], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: out },
  });
  const outputs = fs.readFileSync(out, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return {
    status: r.status,
    stdout: r.stdout,
    signature: (outputs.match(/^signature=(.*)$/m) || [])[1],
    details: (outputs.match(/details<<WATCHDOG_EOF\n([\s\S]*?)\nWATCHDOG_EOF/) || [])[1],
  };
}

const sig = (...ids: string[]) =>
  crypto.createHash('sha256').update(ids.sort().join(',')).digest('hex').slice(0, 12);

describe('scheduled audit: critical advisories', () => {
  test("MUST-FIND: main's lockfile before the fix (cross-spawn 7.0.6) fails, naming the advisory", () => {
    const r = run({
      auditReportVersion: 2,
      vulnerabilities: { 'cross-spawn': CROSS_SPAWN, '@jest/core': MODERATE },
      metadata: { vulnerabilities: counts(1, 1) },
    });
    expect(r.status).toBe(1);
    expect(r.signature).toBe(sig('GHSA-ghv9-86vm-4v8m'));
    expect(r.details).toContain(
      'GHSA-ghv9-86vm-4v8m  cross-spawn 7.0.0 - 7.0.6: cross-spawn: Command injection on Windows when spawning batch files  https://github.com/advisories/GHSA-ghv9-86vm-4v8m'
    );
    expect(r.details).toContain(
      'npm audit: 2 vulnerabilities (1 critical, 0 high, 1 moderate, 0 low)'
    );
  });

  test('no critical advisory (moderates only) passes', () => {
    const r = run({
      auditReportVersion: 2,
      vulnerabilities: { '@jest/core': MODERATE },
      metadata: { vulnerabilities: counts(0, 1) },
    });
    expect(r.status).toBe(0);
    expect(r.signature).toBe('none');
  });

  test.each([
    [
      'npm reported an error (no lockfile, registry down)',
      { error: { code: 'ENOLOCK', summary: 'This command requires an existing lockfile.' } },
    ],
    ['the answer has no counts', { auditReportVersion: 2, vulnerabilities: {} }],
    ['the answer is not JSON', '<html>502 Bad Gateway</html>'],
    ['the answer is empty', ''],
  ])('MUST-FIND: %s -> it FAILS (an audit that did not run is not a pass)', (_label, answer) => {
    const r = run(answer);
    expect(r.status).toBe(1);
    expect(r.signature).toBe('audit-did-not-run');
    expect(r.stdout).not.toContain('no critical advisory');
  });

  test('the signature names WHICH advisories: order-independent, and a new one changes it', () => {
    const second = {
      ...CROSS_SPAWN,
      name: 'other',
      range: '1.0.0',
      via: [
        {
          ...CROSS_SPAWN.via[0],
          name: 'other',
          url: 'https://github.com/advisories/GHSA-xxxx-yyyy-zzzz',
        },
      ],
    };
    const both = (order: object[]) =>
      run({
        auditReportVersion: 2,
        vulnerabilities: Object.fromEntries(order.map((v) => [(v as { name: string }).name, v])),
        metadata: { vulnerabilities: counts(2, 0) },
      });
    const a = both([CROSS_SPAWN, second]);
    const b = both([second, CROSS_SPAWN]);
    expect(a.signature).toBe(b.signature);
    expect(a.signature).toBe(sig('GHSA-ghv9-86vm-4v8m', 'GHSA-xxxx-yyyy-zzzz'));
    expect(a.signature).not.toBe(sig('GHSA-ghv9-86vm-4v8m'));
  });

  test('the workflow runs this script on a schedule and reports to the watchdog under its own label', () => {
    const wf = fs.readFileSync(
      path.join(ROOT, '.github', 'workflows', 'dependency-audit.yml'),
      'utf8'
    );
    expect(wf).toMatch(/^\s+schedule:\s*$/m);
    expect(wf).toContain('run: node scripts/ci/audit-critical.mjs');
    expect(wf).toContain('uses: ./.github/actions/scheduled-failure-watchdog');
    expect(wf).toContain('label: watchdog/dependency-audit');
    expect(wf).toContain('signature: ${{ steps.audit.outputs.signature }}');
    expect(wf).toMatch(/if: always\(\) && github\.event_name == 'schedule'/);
  });
});
