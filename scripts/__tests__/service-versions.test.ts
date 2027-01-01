/**
 * @jest-environment node
 *
 * scripts/ci/service-versions.mjs: the local and CI Supabase stacks run production's
 * service versions, and say so. Found by #147: CI's Auth (v2.189.0) counted the
 * password minimum in bytes, production's (v2.199.0) in characters.
 *
 * The CLI runs are real: the script is started as CI starts it, against a local HTTP
 * server standing in for production and a planted versions file.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const http = jest.requireActual('http') as typeof import('http');
const { spawn, execFileSync } = jest.requireActual(
  'child_process'
) as typeof import('child_process');

jest.setTimeout(60_000);

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'ci', 'service-versions.mjs');
const REPO_FILE = path.join(ROOT, 'supabase', 'service-versions.json');

/** The script's own functions, called in a child process (it is an ES module). */
function call(fn: string, ...args: unknown[]): unknown {
  const code = `import * as m from ${JSON.stringify(`file://${SCRIPT.replace(/\\/g, '/')}`)};
    process.stdout.write(JSON.stringify(m[${JSON.stringify(fn)}](...${JSON.stringify(args)})));`;
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })
  );
}

const SAME = { gotrue: 'v2.199.0', postgres: '17.6.1.044', rest: 'v14.5', storage: 'v1.109.3' };
const PRODUCTION = {
  auth: 'v2.199.0',
  postgres: 'PostgreSQL 17.6 on aarch64-unknown-linux-gnu, compiled by gcc (GCC) 13.2.0, 64-bit',
};

describe('production against the versions file', () => {
  const problems = (versions: object, production: object = PRODUCTION) =>
    call('compareProduction', versions, production) as string[];

  test('CONTROL: the same versions pass', () => {
    expect(problems(SAME)).toEqual([]);
  });

  test('Auth one minor version behind or ahead passes', () => {
    expect(problems({ ...SAME, gotrue: 'v2.198.0' })).toEqual([]);
    expect(problems({ ...SAME, gotrue: 'v2.200.3' })).toEqual([]);
  });

  test.each([
    ['Auth, two minor versions behind', { gotrue: 'v2.197.0' }, 'Auth: production runs v2.199.0'],
    ["Auth, CI's old default", { gotrue: 'v2.189.0' }, 'Auth: production runs v2.199.0'],
    ['Auth, another major version', { gotrue: 'v3.199.0' }, 'Auth'],
    ['Postgres, another major version', { postgres: '16.4.1.000' }, 'Postgres: production runs'],
  ])('MUST-FIND: %s fails', (_what, planted, says) => {
    const found = problems({ ...SAME, ...planted });
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(says);
  });

  test('a newer minor of Postgres passes: only the major is pinned', () => {
    expect(problems({ ...SAME, postgres: '17.11.0.006' })).toEqual([]);
  });

  test('PostgREST is not compared with production: no public way to read it', () => {
    // It stays pinned; the running check holds CI to the file (below).
    expect(problems({ ...SAME, rest: 'v12.2' })).toEqual([]);
  });

  test('when production moved, the message names the one line to change', () => {
    const [message] = problems(SAME, { ...PRODUCTION, auth: 'v2.205.1' });
    expect(message).toContain(
      'If PRODUCTION moved, the fix is one line in supabase/service-versions.json'
    );
    expect(message).toContain('"gotrue": "v2.205.1"');
  });

  test('a version production did not report fails: nothing was compared', () => {
    expect(problems(SAME, { ...PRODUCTION, auth: undefined })).toEqual([
      "Auth: production's version could not be read, so nothing was compared.",
    ]);
  });
});

describe('the running stack against the versions file', () => {
  const running = (images: string[]) => call('compareRunning', SAME, images) as string[];
  const ALL = [
    'public.ecr.aws/supabase/gotrue:v2.199.0',
    'public.ecr.aws/supabase/postgres:17.6.1.044',
    'public.ecr.aws/supabase/postgrest:v14.5',
    'public.ecr.aws/supabase/storage-api:v1.109.3',
    'public.ecr.aws/supabase/postgres-meta:v0.96.6',
  ];

  test('CONTROL: the pinned images pass', () => {
    expect(running(ALL)).toEqual([]);
  });

  test('MUST-FIND: the CLI ignored its override files and ran its own Auth', () => {
    const found = running(ALL.map((i) => i.replace('gotrue:v2.199.0', 'gotrue:v2.189.0')));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('supabase/gotrue: the running stack has v2.189.0');
  });

  test('MUST-FIND: a service that is not running at all', () => {
    expect(running(ALL.filter((i) => !i.includes('storage-api')))[0]).toContain('NO CONTAINER');
  });

  test('postgres-meta is not mistaken for postgres, nor postgrest', () => {
    const found = running(ALL.filter((i) => !i.includes('/postgres:')));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('supabase/postgres: the running stack has NO CONTAINER');
  });
});

describe('the command CI runs in the drift workflow', () => {
  let server: Server;
  let url: string;
  /** The Auth version the stand-in production reports. */
  let authAnswer = PRODUCTION.auth;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/auth/v1/health') return res.end(JSON.stringify({ version: authAnswer }));
      res.statusCode = 401;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const run = (versions: object) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-'));
      const file = path.join(dir, 'service-versions.json');
      fs.writeFileSync(file, JSON.stringify(versions));
      const child = spawn(process.execPath, [SCRIPT, 'production'], {
        env: {
          ...process.env,
          SERVICE_VERSIONS_FILE: file,
          PRODUCTION_SUPABASE_URL: url,
          PRODUCTION_PUBLISHABLE_KEY: 'publishable',
          PRODUCTION_POSTGRES_VERSION: PRODUCTION.postgres,
        },
      });
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => {
        fs.rmSync(dir, { recursive: true, force: true });
        resolve({ code: code ?? 1, out });
      });
    });

  // Production here runs what the file pins, read from the file: a version bump is then the ONE
  // line the drift check names (this test used to hold a second copy of the versions).
  test('CONTROL: the repo file passes against a production on those versions', async () => {
    const pinned = JSON.parse(fs.readFileSync(REPO_FILE, 'utf8'));
    authAnswer = pinned.gotrue;
    const { code, out } = await run(pinned);
    authAnswer = PRODUCTION.auth;
    expect(out).toContain(`production: Auth ${pinned.gotrue}, PostgreSQL 17.6`);
    expect(out).toContain(`PostgREST:  pinned at ${pinned.rest}; production's is compared by hand`);
    expect(code).toBe(0);
  });

  test('MUST-FIND: a planted older version in the versions file fails it', async () => {
    const { code, out } = await run({ ...SAME, gotrue: 'v2.189.0' });
    expect(code).toBe(1);
    expect(out).toContain(
      '::error::Auth: production runs v2.199.0, the local and CI stacks run v2.189.0'
    );
  });
});

test('the repo file has all four services', () => {
  // Exact tags (the images are pulled by them); which ones is the file's business, and the drift
  // check compares them with production every night.
  expect(call('readVersions', fs.readFileSync(REPO_FILE, 'utf8'))).toEqual({
    gotrue: expect.stringMatching(/^v\d+\.\d+\.\d+$/),
    postgres: expect.stringMatching(/^\d+\.\d+\.\d+\.\d+$/),
    rest: expect.stringMatching(/^v\d+\.\d+(\.\d+)?$/),
    storage: expect.stringMatching(/^v\d+\.\d+\.\d+$/),
  });
});

test('the version check takes no privileged key: the secret key does not go into checks', () => {
  const source = fs.readFileSync(SCRIPT, 'utf8');
  expect(source).not.toMatch(/SECRET|service_role|SERVICE_ROLE/);
  expect(source).toContain('PRODUCTION_PUBLISHABLE_KEY'); // CONTROL: it does read its inputs
});
