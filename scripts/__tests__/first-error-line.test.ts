/**
 * @jest-environment node
 *
 * A failed PR preview build turns its step RED with the real error line (Niki,
 * 2026-12-16). The step used to report every failure as "Preview deployment skipped
 * (Vercel secrets may not be configured)" and stay green, while every preview build
 * failed for weeks on an invalid Preview VAPID key: the third green tick that month
 * hiding a failure.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const ROOT = path.resolve(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { firstErrorLine } = require(path.join(ROOT, 'scripts/ci/first-error-line.cjs')) as {
  firstErrorLine: (output: string, status: number | null) => string;
};

/** The real log of #153's preview build (run 49827429860), token already masked. */
const REAL_FAILURE = fs.readFileSync(
  path.join(ROOT, 'scripts/__tests__/fixtures/preview-build-failure.log'),
  'utf8'
);

test('MUST-FIND: the real failure gives its real first error, not the stack or the summary', () => {
  expect(firstErrorLine(REAL_FAILURE, 1)).toBe(
    'Error: Vapid private key must be a URL safe Base 64 (without "=")'
  );
});

test('warnings before the error are not errors', () => {
  // The log starts with an Edge Runtime warning and an import trace.
  const warningsOnly = REAL_FAILURE.split('Error: Vapid')[0]!;
  expect(firstErrorLine(warningsOnly, 1)).toBe('exit 1');
});

test.each([
  ['npm ERR! code ELIFECYCLE', 'npm ERR! code ELIFECYCLE'],
  ['> Build error occurred', '> Build error occurred'],
  [
    'Error: [BUILD_UTILS_SPAWN_1] Command "npm run build" exited with 1',
    'Error: [BUILD_UTILS_SPAWN_1] Command "npm run build" exited with 1',
  ],
  ['  TypeError: x is not a function', 'TypeError: x is not a function'],
])('recognises %j', (line, expected) => {
  expect(firstErrorLine(`ok\n${line}\nmore`, 1)).toBe(expected);
});

describe("the workflow's preview step", () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/test.yml'), 'utf8');
  const start = workflow.indexOf('- name: Deploy Vercel preview and post URL');
  const step = workflow.slice(start, workflow.indexOf('\n      - name:', start + 10));
  // The script only: the comment above it quotes the old message on purpose.
  const script = step.slice(step.indexOf('script: |'));

  test('CONTROL: the step is found', () => {
    expect(start).toBeGreaterThan(0);
    expect(step).toContain('vercel build');
  });

  test('a failure fails the step, with the error line', () => {
    expect(step).toMatch(/catch \(err\) \{\s*core\.setFailed\(err\.message\);\s*\}/);
    expect(step).toContain('firstErrorLine(out, r.status)');
  });

  test('MUST-NOT: a failure is never reported as a skip', () => {
    expect(script.length).toBeGreaterThan(100); // CONTROL: the script was found
    expect(script).not.toMatch(/skipped/i);
    // The one real skip is a run without a Vercel token, and it says why.
    expect(script).toContain("core.notice('Preview not deployed: no Vercel token");
  });
});
