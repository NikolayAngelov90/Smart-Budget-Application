/**
 * @jest-environment node
 *
 * LOCAL MEANS LOCAL: the guard of every script that starts the app or drives a browser
 * here (scripts/local-only/guard.mjs has the story). Tested by running the REAL scripts as
 * processes, against a small server that plays an app built for production.
 *
 * Each case also checks that nothing was asked of that app after the refusal.
 */
import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Each test starts a program; on a busy machine that takes longer than Jest's 5 seconds.
jest.setTimeout(60_000);

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const ROOT = path.resolve(__dirname, '..', '..');

const PRODUCTION = 'https://rlcgqvqpuqkkxtczalpi.supabase.co';
const LOCAL = 'http://127.0.0.1:54321';

type Result = { code: number; out: string };
const run = (args: string[], env: Record<string, string> = {}) =>
  new Promise<Result>((resolve) => {
    execFile(
      process.execPath,
      args,
      { cwd: ROOT, env: { ...process.env, ...env }, timeout: 60_000 },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code ?? 1) : 0, out: stdout + stderr })
    );
  });

/** An app on this machine that says it was built for `backend`. */
async function withApp(backend: unknown, check: (base: string, asked: string[]) => Promise<void>) {
  const asked: string[] = [];
  const server: Server = createServer((req, res) => {
    asked.push(req.url!);
    if (req.url !== '/api/health/backend' || backend === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(backend));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await check(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
const GUARD = 'scripts/local-only/guard.mjs';

describe('an address', () => {
  test.each([LOCAL, 'http://localhost:54321', 'http://[::1]:54321'])('%s is local', async (url) => {
    expect(await run([GUARD, url])).toEqual({ code: 0, out: 'ok: local\n' });
  });

  test.each([
    ['production', PRODUCTION],
    ['a name that contains an allowed one', 'http://127.0.0.1.evil.com'],
    ['another', 'https://localhost.attacker.net'],
    ['an allowed name before the @', 'http://localhost@evil.com'],
    ['an allowed name in the path', `${PRODUCTION}/localhost`],
    ['no address', 'localhost'],
    ['nothing', ''],
  ])('MUST-FIND: %s is refused', async (_what, url) => {
    const { code, out } = await run([GUARD, url]);
    expect(code).toBe(1);
    expect(out).toContain('REFUSED');
  });
});

describe('a running app', () => {
  test('built for this machine: accepted', async () => {
    await withApp({ supabase: LOCAL, redis: false }, async (base) => {
      expect((await run([GUARD, '--app', base])).code).toBe(0);
    });
  });

  test.each([
    ['built for production (the incident)', { supabase: PRODUCTION, redis: false }],
    ['with production’s Redis', { supabase: LOCAL, redis: true }],
    ['that does not say', undefined],
    ['that answers something else', { ok: true }],
  ])('MUST-FIND: %s is refused', async (_what, backend) => {
    await withApp(backend, async (base) => {
      const { code, out } = await run([GUARD, '--app', base]);
      expect(code).toBe(1);
      expect(out).toContain('REFUSED');
    });
  });

  test('nothing listens there: refused', async () => {
    expect((await run([GUARD, '--app', 'http://127.0.0.1:9'])).out).toContain('REFUSED');
  });
});

describe('every script refuses before its first request', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'look-'));
  const mark = path.join(dir, 'ran');
  const steps = path.join(dir, 'steps.mjs');
  fs.writeFileSync(
    steps,
    `import { writeFileSync } from 'node:fs';
     writeFileSync(${JSON.stringify(mark)}, 'x');
     export default async ({ signIn }) => signIn('a@example.test', 'x');`
  );
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const smoke = { QA_EMAIL: 'a@example.test', QA_PASSWORD: 'not-a-password' };

  test.each([
    ['look', (base: string) => run(['scripts/local-only/look.mjs', steps, '--base', base])],
    [
      'smoke, pointed at this machine',
      (base: string) =>
        run(['--import', 'tsx', 'scripts/smoke-routes.ts'], { ...smoke, SMOKE_BASE_URL: base }),
    ],
    [
      'the insights benchmark',
      (base: string) => run(['scripts/performance-benchmark.js'], { BENCHMARK_API_URL: base }),
    ],
  ])('%s', async (_what, script) => {
    await withApp({ supabase: PRODUCTION, redis: false }, async (base, asked) => {
      const { code, out } = await script(base);
      expect(out).toContain("REFUSED: the app's Supabase is not this machine");
      expect(code).toBe(1);
      expect(asked).toEqual(['/api/health/backend']);
      expect(fs.existsSync(mark)).toBe(false);
    });
  });

  test('the insights benchmark never runs against another address', async () => {
    const { code, out } = await run(['scripts/performance-benchmark.js'], {
      BENCHMARK_API_URL: 'https://app.example.com',
    });
    expect([code, out.includes('REFUSED: the app is not this machine')]).toEqual([1, true]);
  });
});

describe('the environment of the local app', () => {
  const load = (code: string) => run(['--input-type=module', '-e', code]);
  const importing = `import { localEnvironment, namesIn } from './scripts/local-only/app.mjs';`;

  test('production’s variables are emptied by name, the stack’s are set', async () => {
    const status = `API_URL="${LOCAL}"\nANON_KEY="anon"\nSERVICE_ROLE_KEY="service"\n`;
    const file = `# NOT_A_NAME=1\nNEXT_PUBLIC_SUPABASE_URL=${PRODUCTION}\nSUPABASE_SECRET_KEY=prod\nexport NEW_SECRET = prod\n`;
    const { out } = await load(
      `${importing} console.log(JSON.stringify(localEnvironment(${JSON.stringify(status)}, [${JSON.stringify(file)}], 3013)));`
    );
    expect(JSON.parse(out)).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'anon',
      SUPABASE_SECRET_KEY: 'service',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3013',
      NEW_SECRET: '',
    });
  });

  test.each([
    ['a stack that is not local', `API_URL="${PRODUCTION}"\n`],
    ['no stack', ''],
  ])('%s: refused', async (_what, status) => {
    const { code, out } = await load(
      `${importing} localEnvironment(${JSON.stringify(status)}, [], 3013);`
    );
    expect([code, out.includes('REFUSED')]).toEqual([1, true]);
  });
});

describe('no way around it', () => {
  const files = (dir: string): string[] =>
    fs
      .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
      .flatMap((e) =>
        e.name === '__tests__' || e.name === '__lint-fixtures__'
          ? []
          : e.isDirectory()
            ? files(`${dir}/${e.name}`)
            : [`${dir}/${e.name}`]
      );
  const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const DRIVES = /chromium\.|newContext\(|\.goto\(|signInWithPassword|localhost:\d{4}/;

  test('every script that drives a browser or a local app uses the guard', () => {
    const drivers = files('scripts').filter(
      (file) => /\.(m?js|ts)$/.test(file) && DRIVES.test(read(file))
    );
    expect(drivers).toEqual(
      expect.arrayContaining(['scripts/benchmark.ts', 'scripts/smoke-routes.ts'])
    );
    const guarded = /(from|import\() ?'\.\/(local-only\/)?guard\.mjs'/;
    expect(drivers.filter((file) => !guarded.test(read(file)))).toEqual([
      'scripts/local-only/guard.mjs', // the guard itself
    ]);
  });

  test('the RLS suite has the same list', () => {
    const list = "['127.0.0.1', 'localhost', '[::1]']";
    expect(read('scripts/local-only/guard.mjs')).toContain(`LOCAL_HOSTS = ${list}`);
    expect(read('src/lib/test-utils/rlsClient.ts')).toContain(`LOCAL_HOSTS = ${list}`);
    expect(read('scripts/rls-preflight.mjs')).toContain("from './local-only/guard.mjs'");
  });
});
