/**
 * @jest-environment node
 *
 * The pre-push check (Niki, 2026-12-25: `npm run verify` before every push was the rule and the
 * format check still slipped; make it hard to skip). Record: pre-push-check-2026-12-25.md.
 *
 * scripts/ci/pre-push.mjs runs here in throwaway git repositories, isolated from the developer's
 * own git config, with harmless steps (PRE_PUSH_STEPS, honoured only under NODE_ENV=test). Its
 * REAL steps are checked by running it (PRE_PUSH_DRY_RUN), and one test goes through `git push`
 * and the real .githooks/pre-push to a local bare remote.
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

const temps: string[] = [];
const tempDir = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

/** The developer's git config stays out: an empty global file, no system file. */
const emptyGlobal = () => {
  const file = path.join(tempDir('gitconfig-'), 'config');
  fs.writeFileSync(file, '');
  return file;
};
const gitEnv = (extra: Record<string, string> = {}): NodeJS.ProcessEnv =>
  ({
    ...process.env,
    GIT_CONFIG_GLOBAL: emptyGlobal(),
    GIT_CONFIG_NOSYSTEM: '1',
    CI: '',
    ...extra,
  }) as NodeJS.ProcessEnv;

/** git in `cwd`; a failing git command fails the test where it happens. */
function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv() });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function repo(): string {
  const dir = tempDir('pre-push-');
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'test@example.test');
  git(dir, 'config', 'user.name', 'test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'tag.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'one');
  return dir;
}

/** A step that records its name in `log` (quoted: a temp path may hold a space). */
const records = (log: string, name: string) => ({
  name,
  run: `node -e "require('fs').appendFileSync(process.argv[1], '${name} ')" "${log}"`,
});
const fails = { name: 'broken', run: 'node -e "process.exit(3)"' };

function prePush(
  cwd: string,
  stdin: string,
  steps: unknown[] | string | null,
  extra: Record<string, string> = {}
) {
  const env: NodeJS.ProcessEnv = { ...gitEnv(), NODE_ENV: 'test', ...extra } as NodeJS.ProcessEnv;
  if (steps === null) delete env.PRE_PUSH_STEPS;
  else env.PRE_PUSH_STEPS = typeof steps === 'string' ? steps : JSON.stringify(steps);
  const result = spawnSync(process.execPath, [PRE_PUSH], {
    cwd,
    input: stdin,
    encoding: 'utf8',
    env,
  });
  return { status: result.status, out: result.stdout + result.stderr };
}

describe('scripts/ci/pre-push.mjs', () => {
  let dir: string;
  let log: string;
  let head: string;
  const line = (sha: string, ref = 'refs/heads/x') => `${ref} ${sha} ${ref} ${ZERO}\n`;

  beforeEach(() => {
    dir = repo();
    log = path.join(tempDir('pre-push log-'), 'log');
    head = git(dir, 'rev-parse', 'HEAD');
  });

  it('runs every step, in order, when the checked-out commit is pushed from a clean tree', () => {
    const { status, out } = prePush(dir, line(head), [records(log, 'one'), records(log, 'two')]);
    expect(status).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toBe('one two ');
    // The count is of the steps that ran, and the injected steps say so.
    expect(out).toMatch(/2 checks passed\. The tests were NOT run here/);
    expect(out).toMatch(/TEST STEPS in use/);
  });

  it('a failing step stops the push, and the steps after it do not run', () => {
    const { status, out } = prePush(dir, line(head), [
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
  ])('%s: stops before any step, and names the way out', (_what, dirty) => {
    dirty(dir);
    const { status, out } = prePush(dir, line(head), [records(log, 'one')]);
    expect(status).toBe(1);
    expect(fs.existsSync(log)).toBe(false);
    expect(out).toMatch(/working tree has changes/);
    expect(out).toMatch(/git stash -u/);
  });

  it('pushing a commit other than the checked-out one stops before any step', () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    git(dir, 'commit', '-q', '-am', 'two');
    const { status, out } = prePush(dir, line(head), [records(log, 'one')]);
    expect(status).toBe(1);
    expect(fs.existsSync(log)).toBe(false);
    expect(out).toMatch(/checks would test the wrong code/);
  });

  it('several refs at once: each must be the checked-out commit', () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    git(dir, 'commit', '-q', '-am', 'two');
    const now = git(dir, 'rev-parse', 'HEAD');
    const mixed = line(now) + line(head, 'refs/heads/y');
    expect(prePush(dir, mixed, [records(log, 'one')]).status).toBe(1);
    const both = line(now) + line(now, 'refs/heads/y');
    expect(prePush(dir, both, [records(log, 'one')]).status).toBe(0);
  });

  it('an annotated tag counts by the commit it points to', () => {
    git(dir, 'tag', '-a', 'v1', '-m', 'v1');
    const tagObject = git(dir, 'rev-parse', 'v1');
    expect(tagObject).not.toBe(head); // git hands the hook the tag object's sha
    expect(prePush(dir, line(tagObject, 'refs/tags/v1'), [records(log, 'one')]).status).toBe(0);
    // A tag on an older commit is not what is checked out.
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    git(dir, 'commit', '-q', '-am', 'two');
    expect(prePush(dir, line(tagObject, 'refs/tags/v1'), [records(log, 'one')]).status).toBe(1);
  });

  it('a git command that fails stops the push (never reads as a clean tree)', () => {
    const { status, out } = prePush(dir, line('f'.repeat(40)), [records(log, 'one')]);
    expect(status).toBe(1);
    expect(out).toMatch(/STOP\. `git rev-parse .*` failed/);
    expect(fs.existsSync(log)).toBe(false);
  });

  it.each([
    ['a branch deletion', `(delete) ${ZERO} refs/heads/x ${'a'.repeat(40)}\n`],
    ['an empty stdin', ''],
  ])('%s pushes no commits: no checks, let through', (_what, stdin) => {
    expect(prePush(dir, stdin, [fails]).status).toBe(0);
  });

  it('bad PRE_PUSH_STEPS is a readable refusal, not a stack trace', () => {
    const { status, out } = prePush(dir, line(head), '{not json');
    expect(status).toBe(1);
    expect(out).toMatch(/PRE_PUSH_STEPS is not JSON/);
    expect(out).not.toMatch(/at .*pre-push\.mjs/);
  });

  it('outside Jest (no NODE_ENV=test), PRE_PUSH_STEPS is ignored: the real checks apply', () => {
    // The real path reaches its own refusal here (no node_modules in the throwaway repo).
    const { status, out } = prePush(dir, line(head), [records(log, 'one')], {
      NODE_ENV: 'production',
    });
    expect(status).toBe(1);
    expect(out).not.toMatch(/TEST STEPS/);
    expect(out).toMatch(/No node_modules here.*npm ci/);
    expect(fs.existsSync(log)).toBe(false);
  });

  it('its REAL steps, resolved by running it: CI’s type check, linter and format check, in order', () => {
    const { status, out } = prePush(dir, line(head), null, { PRE_PUSH_DRY_RUN: '1' });
    expect([...out.matchAll(/would run: (.*)/g)].map((m) => m[1]!.trim())).toEqual([
      'npm run type-check',
      'npm run lint',
      'npm run format:check',
    ]);
    // A dry run checks nothing, so it never lets a push through.
    expect(status).toBe(1);
  });
});

describe('through git push and the real hook', () => {
  /** A repo holding the hook and its script, pointed at them, with a bare remote. */
  function withHook() {
    const dir = repo();
    const files = ['.githooks/pre-push', 'scripts/ci/pre-push.mjs', 'scripts/ci/verify-steps.json'];
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
    }
    git(dir, 'add', '.');
    git(dir, 'update-index', '--chmod=+x', '.githooks/pre-push');
    git(dir, 'commit', '-q', '-m', 'hook');
    git(dir, 'config', 'core.hooksPath', '.githooks');
    const remote = tempDir('pre-push-remote-');
    git(remote, 'init', '-q', '--bare');
    return { dir, remote };
  }
  const push = (dir: string, remote: string, steps: unknown[]) =>
    spawnSync('git', ['push', remote, 'HEAD:refs/heads/main'], {
      cwd: dir,
      encoding: 'utf8',
      env: gitEnv({ NODE_ENV: 'test', PRE_PUSH_STEPS: JSON.stringify(steps) }),
    });
  const remoteHas = (remote: string) =>
    spawnSync('git', ['rev-parse', '--verify', '-q', 'refs/heads/main'], {
      cwd: remote,
      env: gitEnv(),
    }).status === 0;

  it('a failing check stops `git push`; the remote gets nothing. Passing checks push.', () => {
    const { dir, remote } = withHook();
    const log = path.join(tempDir('pre-push log-'), 'log');

    const refused = push(dir, remote, [records(log, 'one'), fails]);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/FAILED: broken/);
    expect(remoteHas(remote)).toBe(false);

    const pushed = push(dir, remote, [records(log, 'two')]);
    expect(pushed.status).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toBe('one two ');
    expect(git(remote, 'rev-parse', 'refs/heads/main')).toBe(git(dir, 'rev-parse', 'HEAD'));
  });
});

describe('the hook file and the install', () => {
  it('the hook is tracked, executable, checks for node and runs the script', () => {
    expect(git(ROOT, 'ls-files', '-s', '.githooks/pre-push')).toMatch(/^100755 /);
    const hook = fs.readFileSync(path.join(ROOT, '.githooks', 'pre-push'), 'utf8');
    expect(hook).toMatch(/command -v node/);
    expect(hook).toMatch(/exec node scripts\/ci\/pre-push\.mjs "\$@"/);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.prepare).toBe('node scripts/ci/install-hooks.mjs');
  });
});

describe('scripts/ci/install-hooks.mjs (npm install)', () => {
  const install = (cwd: string, extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, [INSTALL], { cwd, encoding: 'utf8', env: gitEnv(extra) });
  const hooksPath = (dir: string) => git(dir, 'config', '--local', '--get', 'core.hooksPath');

  it('points this repo at .githooks, and running it again changes nothing', () => {
    const dir = repo();
    expect(install(dir).stdout).toMatch(/git hooks from \.githooks/);
    expect(hooksPath(dir)).toBe('.githooks');
    expect(install(dir).status).toBe(0);
    expect(hooksPath(dir)).toBe('.githooks');
  });

  it('a GLOBAL hooks path does not stop it (the repo setting wins)', () => {
    const dir = repo();
    const global = path.join(tempDir('gitconfig-'), 'config');
    fs.writeFileSync(global, '[core]\n\thooksPath = /somewhere/else\n');
    const result = spawnSync(process.execPath, [INSTALL], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...gitEnv(), GIT_CONFIG_GLOBAL: global },
    });
    expect(result.status).toBe(0);
    expect(hooksPath(dir)).toBe('.githooks');
  });

  it('another spelling of .githooks is the same folder', () => {
    const dir = repo();
    git(dir, 'config', 'core.hooksPath', './.githooks/');
    expect(install(dir).stdout).toMatch(/git hooks from \.githooks/);
  });

  it('leaves another hooks folder alone, and says the check is NOT installed', () => {
    const dir = repo();
    git(dir, 'config', 'core.hooksPath', '.husky');
    const result = install(dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/left alone.*NOT installed/);
    expect(hooksPath(dir)).toBe('.husky');
  });

  it('names hooks already in .git/hooks, which stop running', () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n');
    expect(install(dir).stdout).toMatch(/stop running now: pre-commit/);
  });

  it('in CI, or outside a git checkout (a Vercel build), it never fails and installs nothing', () => {
    const dir = repo();
    const ci = install(dir, { CI: 'true' });
    expect(ci.status).toBe(0);
    expect(ci.stdout).toMatch(/CI: no hooks installed/);
    const unset = spawnSync('git', ['config', '--local', '--get', 'core.hooksPath'], {
      cwd: dir,
      env: gitEnv(),
    });
    expect(unset.status).not.toBe(0);
    const none = install(tempDir('no-git-'));
    expect(none.status).toBe(0);
    expect(none.stdout).toMatch(/not a git checkout/);
  });
});
