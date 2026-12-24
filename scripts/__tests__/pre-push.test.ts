/**
 * @jest-environment node
 *
 * The pre-push check (Niki, 2026-12-25: `npm run verify` before every push was the rule and the
 * format check still slipped; make it hard to skip). scripts/ci/pre-push.mjs is run here in a
 * throwaway git repository with harmless steps (PRE_PUSH_STEPS); its real steps are pinned to
 * CI's by name.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PRE_PUSH = path.join(ROOT, 'scripts', 'ci', 'pre-push.mjs');
const INSTALL = path.join(ROOT, 'scripts', 'ci', 'install-hooks.mjs');
const ZERO = '0'.repeat(40);

const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout.trim();

function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-push-'));
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'test@example.test');
  git(dir, 'config', 'user.name', 'test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'one');
  return dir;
}

/** A step that records its name in `log`, and one that fails. */
const records = (log: string, name: string) => ({
  name,
  run: `node -e "require('fs').appendFileSync(process.argv[1], '${name} ')" ${log}`,
});
const fails = { name: 'broken', run: 'node -e "process.exit(3)"' };

function prePush(cwd: string, stdin: string, steps: unknown[]) {
  const result = spawnSync(process.execPath, [PRE_PUSH], {
    cwd,
    input: stdin,
    encoding: 'utf8',
    env: { ...process.env, PRE_PUSH_STEPS: JSON.stringify(steps) },
  });
  return { status: result.status, out: result.stdout + result.stderr };
}

describe('scripts/ci/pre-push.mjs', () => {
  let dir: string;
  let log: string;
  let head: string;
  const pushing = (sha: string) => `refs/heads/x ${sha} refs/heads/x ${ZERO}\n`;

  beforeEach(() => {
    dir = repo();
    log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pre-push-log-')), 'log');
    head = git(dir, 'rev-parse', 'HEAD');
  });

  it('runs every step, in order, when the checked-out commit is pushed from a clean tree', () => {
    const { status, out } = prePush(dir, pushing(head), [records(log, 'one'), records(log, 'two')]);
    expect(status).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toBe('one two ');
    expect(out).toMatch(/The tests were NOT run here/);
  });

  it('a failing step stops the push, and the steps after it do not run', () => {
    const { status, out } = prePush(dir, pushing(head), [
      records(log, 'one'),
      fails,
      records(log, 'three'),
    ]);
    expect(status).toBe(1);
    expect(fs.readFileSync(log, 'utf8')).toBe('one ');
    expect(out).toMatch(/FAILED: broken\. Nothing was pushed\./);
  });

  it.each([
    ['a changed tracked file', (d: string) => fs.writeFileSync(path.join(d, 'a.txt'), 'two\n')],
    ['a new untracked file', (d: string) => fs.writeFileSync(path.join(d, 'b.ts'), 'x\n')],
  ])('%s: stops before any step (the checks would test the wrong code)', (_what, dirty) => {
    dirty(dir);
    const { status, out } = prePush(dir, pushing(head), [records(log, 'one')]);
    expect(status).toBe(1);
    expect(fs.existsSync(log)).toBe(false);
    expect(out).toMatch(/working tree has changes/);
  });

  it('pushing a commit other than the checked-out one stops before any step', () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    git(dir, 'commit', '-q', '-am', 'two');
    const { status, out } = prePush(dir, pushing(head), [records(log, 'one')]);
    expect(status).toBe(1);
    expect(fs.existsSync(log)).toBe(false);
    expect(out).toMatch(/checks would test the wrong code/);
  });

  it('deleting a remote branch pushes nothing: no checks, let through', () => {
    const { status } = prePush(dir, `(delete) ${ZERO} refs/heads/x ${head}\n`, [fails]);
    expect(status).toBe(0);
  });
});

describe('its real steps are CI’s, by name', () => {
  it('type check, linter, format check: the same commands as the CI test job', () => {
    const source = fs.readFileSync(PRE_PUSH, 'utf8');
    const names = JSON.parse(
      /STEP_NAMES = (\[[^\]]*\])/.exec(source)![1]!.replace(/'/g, '"')
    ) as string[];
    const config = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'scripts', 'ci', 'verify-steps.json'), 'utf8')
    ) as { run: { name: string; run: string }[] };
    expect(names.map((name) => config.run.find((s) => s.name === name)?.run)).toEqual([
      'npm run type-check',
      'npm run lint',
      'npm run format:check',
    ]);
  });

  it('the hook is tracked, executable, and runs the script', () => {
    expect(git(ROOT, 'ls-files', '-s', '.githooks/pre-push')).toMatch(/^100755 /);
    expect(fs.readFileSync(path.join(ROOT, '.githooks', 'pre-push'), 'utf8')).toMatch(
      /exec node scripts\/ci\/pre-push\.mjs "\$@"/
    );
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.prepare).toBe('node scripts/ci/install-hooks.mjs');
  });
});

describe('scripts/ci/install-hooks.mjs (npm install)', () => {
  const install = (cwd: string) =>
    spawnSync(process.execPath, [INSTALL], { cwd, encoding: 'utf8' });

  it('points git at .githooks', () => {
    const dir = repo();
    expect(install(dir).status).toBe(0);
    expect(git(dir, 'config', '--get', 'core.hooksPath')).toBe('.githooks');
  });

  it('leaves another hooks path alone, and says the check is not installed', () => {
    const dir = repo();
    git(dir, 'config', 'core.hooksPath', '.husky');
    const result = install(dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/left alone/);
    expect(git(dir, 'config', '--get', 'core.hooksPath')).toBe('.husky');
  });

  it('outside a git checkout (a Vercel build) it never fails the install', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-git-'));
    const result = install(dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/not a git checkout/);
  });
});
