/**
 * @jest-environment node
 *
 * The day of the person's latest expense, for the one counting rule (Niki, 2026-12-25).
 */
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { getLatestExpenseOn } from '../latestExpense';

test("the person's own latest EXPENSE, newest first, one row", async () => {
  const db = createSupabaseMock({
    tables: { transactions: { data: { date: '2026-12-20' }, error: null } },
  });
  expect(await getLatestExpenseOn(db.client as never, 'u1')).toBe('2026-12-20');
  expect(db.callsTo('transactions', 'eq')).toEqual([
    ['user_id', 'u1'],
    ['type', 'expense'],
  ]);
  expect(db.callsTo('transactions', 'order')).toEqual([['date', { ascending: false }]]);
  expect(db.callsTo('transactions', 'limit')).toEqual([[1]]);
});

test('none recorded: null (then nothing is called overdue)', async () => {
  const db = createSupabaseMock({ tables: { transactions: { data: null, error: null } } });
  expect(await getLatestExpenseOn(db.client as never, 'u1')).toBeNull();
});

test('a failed read throws, never null (unknowable is not "nothing recorded")', async () => {
  const db = createSupabaseMock({
    tables: { transactions: { data: null, error: { message: 'x' } } },
  });
  await expect(getLatestExpenseOn(db.client as never, 'u1')).rejects.toThrow();
});
