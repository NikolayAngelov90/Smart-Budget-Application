/**
 * @jest-environment node
 *
 * scripts/ci/migration-pr-check.mjs: MERGING A MIGRATION PR APPLIES IT TO
 * PRODUCTION (#39), so the PR says so in one comment, declares its release order,
 * and an `app-first` (restricting) migration ships alone: the two-PR rule
 * (Niki, 2026-12-03).
 *
 * #112 is the case it would have caught. It bundled a restricting migration with
 * the app code it needed, and the integration applied it at the merge, about
 * five minutes before that app was live.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'ci', 'migration-pr-check.mjs');
const MIG = 'supabase/migrations/20261127190000_clean_names.sql';

function run(files: string[], body: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migpr-'));
  const f = path.join(dir, 'files.txt');
  const b = path.join(dir, 'body.txt');
  const c = path.join(dir, 'comment.md');
  fs.writeFileSync(f, files.join('\n'));
  fs.writeFileSync(b, body);
  const r = spawnSync(process.execPath, [SCRIPT, '--files', f, '--body', b, '--comment-out', c], {
    encoding: 'utf8',
  });
  const comment = fs.existsSync(c) ? fs.readFileSync(c, 'utf8') : null;
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: r.stdout + r.stderr, comment };
}

/** A part of #112's real changed-file list (54 files): its migration, and the app code it bundled. */
const PR_112 = [
  MIG,
  'src/lib/validation/names.ts',
  'src/app/api/categories/route.ts',
  'src/app/api/user/profile/route.ts',
  'src/components/categories/CategoryModal.tsx',
  'messages/bg.json',
  'src/lib/test-utils/__tests__/names.rls.test.ts',
  '_bmad-output/implementation-artifacts/spec-cyrillic-names.md',
  'docs/api-conventions.md',
];

describe('migration-PR check', () => {
  test('a PR without a migration passes, with no comment', () => {
    const r = run(['src/app/page.tsx', 'docs/x.md'], '');
    expect(r.status).toBe(0);
    expect(r.comment).toBeNull();
    expect(r.out).toContain('ok: this PR touches no migration.');
  });

  test('MUST-FIND: #112, declared app-first, FAILS - it bundles app code with a restricting migration', () => {
    const r = run(PR_112, 'Some text.\n\nmigration-order: app-first\n');
    expect(r.status).toBe(1);
    expect(r.comment).toContain(
      `This PR contains migration \`${MIG}\`. MERGING IT APPLIES IT TO PRODUCTION.`
    );
    expect(r.comment).toContain('`src/lib/validation/names.ts`');
    expect(r.comment).toContain('`messages/bg.json`');
    // Its own docs and database tests are NOT counted as app code.
    expect(r.comment).not.toContain('`docs/api-conventions.md`');
    expect(r.comment).not.toContain('`src/lib/test-utils/__tests__/names.rls.test.ts`');
  });

  test('MUST-FIND: an app-first PR with one source file fails', () => {
    const r = run([MIG, 'src/lib/services/goalService.ts'], 'migration-order: app-first');
    expect(r.status).toBe(1);
    expect(r.comment).toContain('These files are app code: `src/lib/services/goalService.ts`');
  });

  test('MUST-FIND: a migration PR with no declaration fails, and still gets the warning comment', () => {
    const r = run([MIG, 'src/app/page.tsx'], 'A PR body that forgot the line.');
    expect(r.status).toBe(1);
    expect(r.comment).toContain('MERGING IT APPLIES IT TO PRODUCTION');
    expect(r.comment).toContain('does not declare the order');
  });

  test('an apply-first PR WITH app code passes, and the comment says this ordering is what the pipeline gives', () => {
    const r = run(
      [MIG, 'src/lib/services/goalService.ts', 'messages/en.json'],
      '- `migration-order: apply-first`'
    );
    expect(r.status).toBe(0);
    expect(r.comment).toContain('**Declared order: `apply-first`**');
    expect(r.comment).toContain('This is the ordering the pipeline gives');
    expect(r.comment).toContain('about **40 seconds** after the merge');
    expect(r.comment).toContain('about **5 minutes** after it');
    expect(r.comment).toContain('✅ The migration-PR check passes.');
  });

  test('an app-first PR with ONLY the migration, its docs, its database tests and the drift allowlist passes', () => {
    const r = run(
      [
        MIG,
        'docs/deployment-checklist.md',
        'docs/assets/release-order.png', // a doc that is not Markdown
        '_bmad-output/implementation-artifacts/spec-x.md',
        'src/lib/test-utils/__tests__/names.rls.test.ts',
        'supabase/schema-drift-allowlist.json',
      ],
      'migration-order: app-first'
    );
    expect(r.status).toBe(0);
    expect(r.comment).toContain('**Declared order: `app-first`**');
    expect(r.comment).toContain('must already be **merged and deployed**');
  });

  test.each([
    [
      'two orders declared',
      'migration-order: apply-first\nmigration-order: app-first',
      'more than one order',
    ],
    ['an unknown order', 'migration-order: whenever', 'Unknown order `whenever`'],
  ])('%s fails', (_label, body, message) => {
    const r = run([MIG], body);
    expect(r.status).toBe(1);
    expect(r.comment).toContain(message);
  });

  test('MUST-FIND: an empty changed-file list fails (the diff was not read), never passes as "no migration"', () => {
    const r = run([], 'migration-order: apply-first');
    expect(r.status).toBe(1);
    expect(r.out).toContain('the list of changed files is empty');
  });

  test('the workflow feeds the check every PR, re-runs on a body edit, and keeps ONE comment', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'migration-pr.yml'), 'utf8');
    expect(wf).toMatch(/types: \[opened, edited, synchronize, reopened, ready_for_review\]/);
    expect(wf).not.toMatch(/paths:/); // every PR, so removing a migration also updates the comment
    expect(wf).toContain('git diff --name-only "$BASE...$HEAD" > changed-files.txt');
    expect(wf).toContain(
      'node scripts/ci/migration-pr-check.mjs --files changed-files.txt --body pr-body.txt'
    );
    expect(wf).toContain('contains("<!-- migration-pr-check -->")');
    expect(wf).toMatch(/Post or update the PR comment\n\s+if: always\(\)/);
  });
});
