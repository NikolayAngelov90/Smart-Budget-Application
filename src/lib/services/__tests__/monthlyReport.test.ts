/**
 * Currencies step 4: the PDF report's categories and top 5 use the stored base
 * amount of each row, and a row not converted yet is in none of them.
 */
import { buildMonthlyReport } from '@/lib/services/monthlyReport';

const food = { id: 'food', color: '#f00', label: 'Food' };
const travel = { id: 'travel', color: '#00f', label: 'Travel' };
type Cat = typeof food;
let seq = 0;
// Each test numbers its own rows from 1: the dates and notes it expects depend on that
// number, so a counter carried over from the other test broke them in a random order (#111).
beforeEach(() => {
  seq = 0;
});
const expense = (category: Cat | null, base_amount: number | null, currency = 'EUR') => ({
  type: 'expense' as const,
  date: `2026-12-${String(++seq).padStart(2, '0')}`,
  notes: seq % 2 ? null : `note ${seq}`,
  category,
  // The entered amount: what a raw sum would (wrongly) add for a pending row.
  amount: base_amount ?? 15,
  currency,
  base_currency: base_amount === null ? null : 'EUR',
  base_amount,
});

const report = (transactions: ReturnType<typeof expense>[]) =>
  buildMonthlyReport({
    month: '2026-12',
    baseCurrency: 'EUR',
    transactions,
    nameOf: (category) => category?.label ?? 'Unknown',
  });

test('categories and the top 5 from stored amounts; a pending row is in neither', () => {
  const data = report([
    expense(food, 10.1),
    expense(food, 20.2),
    expense(travel, 18.48, 'USD'),
    expense(null, 1),
    expense(travel, null, 'USD'), // pending: 15 USD with no stored amount
    expense(food, 5),
    expense(food, 2),
  ]);
  expect(data.categories).toEqual([
    { name: 'Food', total: 37.3, percentage: (37.3 / 56.78) * 100, color: '#f00' },
    { name: 'Travel', total: 18.48, percentage: (18.48 / 56.78) * 100, color: '#00f' },
    { name: 'Unknown', total: 1, percentage: (1 / 56.78) * 100, color: '#85898A' },
  ]);
  expect(data.topTransactions.map((tx) => [tx.category, tx.base_amount])).toEqual([
    ['Food', 20.2],
    ['Travel', 18.48],
    ['Food', 10.1],
    ['Food', 5],
    ['Food', 2],
  ]);
  expect(data.topTransactions[0]!.notes).toBe('note 2');
  expect(data.topTransactions[1]!.notes).toBe('');
  expect(data).toMatchObject({
    month: '2026-12',
    baseCurrency: 'EUR',
    currencies: ['EUR', 'USD'],
    pendingCount: 1,
    summary: { totalIncome: 0, totalExpenses: 56.78, netBalance: -56.78 },
  });
});

test('expenses that total 0.00: a share of 0, not a division by 0', () => {
  // Not dead: 0.01 USD at 0.4 is stored as round(0.004, 2) = 0.00 EUR.
  const data = report([expense(food, 0, 'USD')]);
  expect(data.categories).toEqual([{ name: 'Food', total: 0, percentage: 0, color: '#f00' }]);
  expect(data.summary).toEqual({ totalIncome: 0, totalExpenses: 0, netBalance: 0 });
});
