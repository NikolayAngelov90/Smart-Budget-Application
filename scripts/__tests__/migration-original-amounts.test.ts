/**
 * @jest-environment node
 *
 * scripts/ci/migration-original-amounts.mjs: no migration adds up amounts as they were
 * typed, because they may be in different currencies. It runs in the ordinary test job,
 * so a migration PR that breaks it is red.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
const { execFileSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'ci', 'migration-original-amounts.mjs');

/** The script's own functions, in a child process: it is an ES module. */
function call(fn: string, ...args: unknown[]): unknown {
  const code = `import * as m from ${JSON.stringify(`file://${SCRIPT.replace(/\\/g, '/')}`)};
    let input = '';
    process.stdin.on('data', (d) => (input += d));
    process.stdin.on('end', () =>
      process.stdout.write(JSON.stringify(m[${JSON.stringify(fn)}](...JSON.parse(input)))));`;
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      encoding: 'utf8',
      input: JSON.stringify(args),
    })
  );
}
/** One child process for a whole list of statements. */
const counts = (list: string[]) =>
  (call('problems', 'm.sql', list.join('\n')) as string[]).map((p) =>
    Number(/:(\d+):/.exec(p)![1])
  );
const migration = (name: string) =>
  fs.readFileSync(path.join(ROOT, 'supabase/migrations', name), 'utf8');

const MUST_FIND = [
  'SELECT SUM(t.amount) FROM transactions t;',
  'SELECT sum(amount) FROM transactions;',
  'SELECT AVG ( gc.amount ) FROM goal_contributions gc;',
  "SELECT COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) FROM t;",
  'SELECT SUM(COALESCE(t."amount", 0)) FROM transactions t;',
  'SELECT SUM(COALESCE(t.rate, 1) * t.amount) FROM transactions t;',
  'UPDATE goals SET current_amount = current_amount + NEW.amount;',
  'UPDATE goals SET current_amount = current_amount - OLD.amount;',
  'SELECT t.amount + t.base_amount FROM transactions t;',
  'SELECT SUM(t.amount) FROM transactions t; -- original-amount-ok: ok',
  'SELECT SUM(t.amount) FROM transactions t; -- original-amount-ok:',
];
const LOOK_ALIKES = [
  'SELECT SUM(t.base_amount) FROM transactions t;',
  'SELECT SUM(t.household_amount) FILTER (WHERE t.household_currency = v) FROM t;',
  'SELECT SUM(gc.goal_amount), SUM(b.limit_amount) FROM goal_contributions gc;',
  'SELECT round(NEW.amount * NEW.base_rate, 2);',
  'SELECT t.amount, SUM(t.base_amount) FROM transactions t GROUP BY t.amount;',
  '-- SELECT SUM(t.amount): what it used to do',
  "COMMENT ON COLUMN t.x IS 'not SUM(amount)';",
  "SELECT j->'amount', j->>'amount' FROM t;",
  'SELECT SUM(amount_total), SUM(my_amount) FROM t;',
  'SELECT SUM(t.amount) FROM t; -- original-amount-ok: one currency only, checked by a CHECK',
  '-- original-amount-ok: every row here is in euro, see the WHERE',
  "SELECT SUM(t.amount) FROM transactions t WHERE t.currency = 'EUR';",
];

test('MUST-FIND: every shape is found, on its own line', () => {
  expect(counts(MUST_FIND)).toEqual(MUST_FIND.map((_, i) => i + 1));
});

test('look-alikes are not', () => {
  expect(counts(LOOK_ALIKES)).toEqual([]);
});

test('a reason holds for its own line and the next, not further', () => {
  const ok = '-- original-amount-ok: every row here is in euro, see the WHERE';
  expect(counts([ok, '', 'SELECT SUM(amount) FROM t;'])).toEqual([3]);
});

test('MUST-FIND: the household totals as they were, and CONTROL: as they are', () => {
  expect(
    call('problems', 'old', migration('20261211100000_household_totals_count_visible.sql'))
  ).toHaveLength(2);
  expect(
    call('problems', 'new', migration('20261220170000_household_totals_stored_amounts.sql'))
  ).toEqual([]);
});

test('only migrations after the stored amounts arrived are checked', () => {
  expect(
    call('checkedFiles', [
      '034_streaks.sql',
      '20261217100000_currency_base_amounts.sql',
      '20261218090000_new.sql',
      'README.md',
    ])
  ).toEqual(['20261218090000_new.sql']);
});

test("the repo's migrations pass", () => {
  const out = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  expect(out).toMatch(/[1-9]\d* migration\(s\) after \d+ checked, 0 problem\(s\)/);
});
