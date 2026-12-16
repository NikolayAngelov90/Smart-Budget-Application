/**
 * @jest-environment node
 *
 * `npm run verify` and the RLS suite (2026-12-16): a skipped suite is never read as a
 * passed one. Without the local stack's credentials verify says, in a banner and in
 * its last line, that the RLS suite did NOT run; with them, it runs it and counts it.
 * Run on harmless steps through VERIFY_STEPS.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

jest.setTimeout(60_000);

const ROOT = path.resolve(__dirname, '..', '..');
const VERIFY = path.join(ROOT, 'scripts', 'ci', 'verify.mjs');
const RLS = [
  'RLS_TEST_SUPABASE_URL',
  'RLS_TEST_SUPABASE_ANON_KEY',
  'RLS_TEST_SUPABASE_SERVICE_KEY',
];

function verify(rlsCommand: string, withCredentials: boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-'));
  const steps = path.join(dir, 'steps.json');
  // The CI step prints whether it can see the RLS credentials: it must not, as in CI.
  const ciStep = `node -e "console.log('ci step sees RLS creds:', !!process.env.RLS_TEST_SUPABASE_URL)"`;
  fs.writeFileSync(
    steps,
    JSON.stringify({
      workflow: 'x.yml',
      job: 'test',
      run: [{ name: 'A CI step', run: ciStep }],
      skip: [],
      rls: { name: 'RLS suite', run: rlsCommand },
    })
  );
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => !RLS.includes(entry[0]) && entry[1] !== undefined
    )
  );
  if (withCredentials) for (const k of RLS) env[k] = 'http://127.0.0.1:54321';
  const r = spawnSync(process.execPath, [VERIFY], {
    cwd: ROOT,
    encoding: 'utf8',
    // The project types process.env with a required NODE_ENV; a child's env need not have it.
    env: { ...env, VERIFY_STEPS: steps } as unknown as NodeJS.ProcessEnv,
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test('MUST-FIND: without the credentials it says, loudly, that the RLS suite did NOT run', () => {
  const { code, out } = verify(`node -e "console.log('RLS RAN')"`, false);
  expect(out).toContain('NOT RUN: the RLS suite. Inside "Run tests" its suites are SKIPPED');
  expect(out).toContain('NOT RUN  RLS suite - RLS_TEST_* not set');
  expect(out).toContain('verify: OK for the CI test job ONLY - the RLS suite did NOT run');
  expect(out).not.toContain('RLS RAN');
  expect(out).not.toMatch(/passed, and the RLS suite/);
  expect(code).toBe(0);
});

test('with the credentials it runs the RLS suite and counts it', () => {
  const { code, out } = verify(`node -e "console.log('RLS RAN')"`, true);
  expect(out).toContain('RLS RAN');
  expect(out).toContain('ok    RLS suite');
  expect(out).toContain(
    'verify: OK - every runnable step of the CI test job passed, and the RLS suite'
  );
  expect(out).not.toContain('NOT RUN');
  expect(code).toBe(0);
});

test('a failing RLS suite fails verify', () => {
  const { code, out } = verify('node -e "process.exit(3)"', true);
  expect(out).toContain('FAIL  RLS suite');
  expect(out).toContain('verify: FAILED');
  expect(code).toBe(1);
});

test('the CI steps run WITHOUT the RLS credentials, as in CI', () => {
  expect(verify(`node -e "0"`, true).out).toContain('ci step sees RLS creds: false');
});

test('the real steps file names the RLS suite', () => {
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/ci/verify-steps.json'), 'utf8'));
  expect(real.rls.run).toBe('npm run test:rls');
});
