/**
 * @jest-environment node
 *
 * WHERE THE PRODUCTION SECRET KEY MAY RUN IN CI. A standing rule (Niki, since August
 * 2026): the secret / service-role key does not go into checks. It bypasses RLS, so
 * every step that sees it widens where the most powerful credential runs.
 *
 * Its whole footprint is listed here, step by step. A workflow or action that gives it
 * to any other step fails this test, so a new use is a decision someone made in review,
 * not something that slipped in. (2026-12-16: it was nearly added to the drift job to
 * read PostgREST's version.)
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const ROOT = path.resolve(__dirname, '..', '..');
/** The real secret being read. A placeholder value under the same name is not it. */
const SECRET = /secrets\.(SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY)\b/;

/** file -> the steps allowed to see it, each with what it does with it. */
const ALLOWED: Record<string, Record<string, string>> = {
  '.github/workflows/test.yml': {
    'Check required environment variables':
      'scripts/check-env-vars.js: only that it is set; runs on pull requests from this repo too',
    'Run pre-deployment checks': 'scripts/pre-deployment-check.js, deploy job, main only',
    'Build Project Artifacts': 'vercel build --prod, deploy job, main only',
  },
};

function files(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) return files(rel);
    return /\.ya?ml$/.test(e.name) ? [rel] : [];
  });
}

/** Every `- name:` step (or job, when a job-level env names it) that mentions the key. */
export function uses(text: string): string[] {
  const found: string[] = [];
  let step = '(top level)';
  for (const line of text.split(/\r?\n/)) {
    const named = line.match(/^\s*-\s+name:\s*(.+?)\s*$/);
    if (named) step = named[1]!.replace(/^['"]|['"]$/g, '');
    const job = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (job) step = `(job ${job[1]})`;
    if (SECRET.test(line) && !/^\s*#/.test(line)) found.push(step);
  }
  return found;
}

const FILES = files('.github');

test('CONTROL: the scan reads the workflows, and finds the known uses', () => {
  expect(FILES).toContain('.github/workflows/test.yml');
  expect(FILES).toContain('.github/workflows/schema-drift.yml');
  const known = uses(fs.readFileSync(path.join(ROOT, '.github/workflows/test.yml'), 'utf8'));
  expect([...new Set(known)].sort()).toEqual(
    Object.keys(ALLOWED['.github/workflows/test.yml']!).sort()
  );
});

test('the secret key runs nowhere else in CI', () => {
  const extra = FILES.flatMap((file) =>
    uses(fs.readFileSync(path.join(ROOT, file), 'utf8'))
      .filter((step) => !(step in (ALLOWED[file] ?? {})))
      .map((step) => `${file}: ${step}`)
  );
  expect(extra).toEqual([]);
});

test('MUST-FIND: a check that is given the key', () => {
  const planted = [
    'jobs:',
    '  drift:',
    '    steps:',
    "      - name: Production's service versions against the pinned ones",
    '        env:',
    '          PRODUCTION_SECRET_KEY: ${{ secrets.SUPABASE_SECRET_KEY }}',
    '      - name: Compare',
    '        run: echo hi',
  ].join('\n');
  expect(uses(planted)).toEqual(["Production's service versions against the pinned ones"]);
});

test('MUST-NOT-FIND: a placeholder under the same name, as the benchmark build uses', () => {
  const placeholder = [
    '      - name: Build production app for benchmarks',
    '        env:',
    '          SUPABASE_SERVICE_ROLE_KEY: test-service-role-key',
  ].join('\n');
  expect(uses(placeholder)).toEqual([]);
});
