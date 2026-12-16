/**
 * @jest-environment node
 *
 * scripts/ci/migration-grants.mjs: a migration that creates a public table decides,
 * in the same file, what anon, authenticated and service_role may do with it.
 * It runs in the ordinary test job, so a migration PR that breaks it is red.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
const { execFileSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'ci', 'migration-grants.mjs');

/**
 * The script's own functions, called in a child process (it is an ES module). The
 * arguments go through stdin: a whole migration is too long for a command line.
 */
function call(fn: string, ...args: unknown[]): unknown {
  const code = `import * as m from ${JSON.stringify(`file://${SCRIPT.replace(/\\/g, '/')}`)};
    let input = '';
    process.stdin.on('data', (d) => (input += d));
    process.stdin.on('end', () => {
      const r = m[${JSON.stringify(fn)}](...JSON.parse(input));
      process.stdout.write(JSON.stringify(r instanceof Set ? [...r].sort() : r));
    });`;
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      encoding: 'utf8',
      input: JSON.stringify(args),
    })
  );
}
const problems = (sql: string) => call('problems', 'm.sql', sql) as string[];

const TABLE = `CREATE TABLE public.notes (id uuid PRIMARY KEY, body text);
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;`;
const DECIDED = `${TABLE}
REVOKE ALL ON public.notes FROM anon;
GRANT SELECT, INSERT ON public.notes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notes TO service_role;`;

test('CONTROL: a table whose migration decides every role passes', () => {
  expect(problems(DECIDED)).toEqual([]);
});

test('CONTROL: the real account_notices migration passes (the one that already did it)', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261125100000_account_notices.sql'),
    'utf8'
  );
  expect(call('createdTables', sql)).toEqual(['account_notices']);
  expect(problems(sql)).toEqual([]);
});

test('MUST-FIND: a new table with no GRANT at all', () => {
  const [found] = problems(TABLE);
  expect(found).toContain('public.notes: no GRANT or REVOKE for anon, authenticated, service_role');
});

test('MUST-FIND: one role left to the defaults is named', () => {
  const sql = DECIDED.replace('REVOKE ALL ON public.notes FROM anon;', '');
  expect(problems(sql)).toEqual([
    expect.stringContaining('public.notes: no GRANT or REVOKE for anon.'),
  ]);
});

test('MUST-FIND: a commented-out GRANT does not count', () => {
  const sql = DECIDED.replace(
    'GRANT SELECT, INSERT ON public.notes TO authenticated;',
    '-- GRANT SELECT, INSERT ON public.notes TO authenticated;\n/* GRANT ALL ON public.notes TO authenticated; */'
  );
  expect(problems(sql)).toEqual([expect.stringContaining('for authenticated.')]);
});

test('MUST-FIND: a grant on ANOTHER table, or on a function of the same name, does not count', () => {
  const sql = `${TABLE}
GRANT ALL ON public.notes_archive TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.notes() TO anon, authenticated, service_role;`;
  expect(problems(sql)).toEqual([
    expect.stringContaining('no GRANT or REVOKE for anon, authenticated, service_role'),
  ]);
});

test.each([
  [
    'unqualified name',
    'CREATE TABLE notes (id uuid);',
    'GRANT ALL ON notes TO anon, authenticated, service_role;',
  ],
  [
    'IF NOT EXISTS, quoted',
    'CREATE TABLE IF NOT EXISTS "public"."notes" (id uuid);',
    'GRANT ALL ON TABLE "public"."notes" TO anon, authenticated, service_role;',
  ],
  [
    'a list of tables',
    'CREATE TABLE public.notes (id uuid);',
    'GRANT SELECT ON public.tags, public.notes TO anon, authenticated, service_role;',
  ],
  [
    'every table in public',
    'CREATE TABLE public.notes (id uuid);',
    'GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;',
  ],
])('the forms a grant takes: %s', (_what, create, grant) => {
  expect(problems(`${create}\n${grant}`)).toEqual([]);
  expect(problems(create)).toHaveLength(1); // CONTROL: without the grant it fails
});

test('a table in another schema is not the API: private.* is not checked', () => {
  expect(problems('CREATE TABLE private.pending (id uuid);')).toEqual([]);
});

test('only migrations after the rule are checked; the applied ones are frozen', () => {
  expect(
    call('checkedFiles', [
      '034_streaks.sql',
      '20261216100000_align_drifted_constraints.sql',
      '20261217090000_new_table.sql',
      'README.md',
    ])
  ).toEqual(['20261217090000_new_table.sql']);
});

test("the repo's migrations pass", () => {
  const out = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  expect(out).toMatch(/0 problem\(s\)/);
});
