/**
 * @jest-environment node
 *
 * next.config.ts refuses to build without NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. The
 * client, the server and the middleware read it and nothing else, and it is inlined
 * into the client bundle, so a build without it would ship a site that cannot sign in.
 *
 * The config is loaded as `next build` loads it, in a child process with the
 * environment of a production build; the real build was also run both ways (PR).
 */
export {};

const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

jest.setTimeout(120_000);

const ROOT = path.resolve(__dirname, '..', '..');

function loadConfig(env: Record<string, string>) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('NEXT_PUBLIC_SUPABASE_'))
  );
  const r = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '-e',
      "import('./next.config.ts').then(() => console.log('CONFIG LOADED'))",
    ],
    { cwd: ROOT, encoding: 'utf8', env: { ...clean, NODE_ENV: 'production', ...env } }
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

const URL = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co' };

test('CONTROL: with the URL and the publishable key, the config loads', () => {
  const { code, out } = loadConfig({
    ...URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  });
  expect(out).toContain('CONFIG LOADED');
  expect(code).toBe(0);
});

test('MUST-FIND: without the publishable key, the build is refused', () => {
  const { code, out } = loadConfig(URL);
  expect(out).toContain('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Refusing to build');
  expect(code).not.toBe(0);
});

test('MUST-FIND: the old name does not count', () => {
  const { code, out } = loadConfig({ ...URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_x' });
  expect(out).toContain('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set');
  expect(code).not.toBe(0);
});
