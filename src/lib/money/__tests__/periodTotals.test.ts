/**
 * Currencies step 4: the one computation behind every period total.
 */
import { periodTotals, storedBaseAmount, storedTotalsBy } from '@/lib/money/periodTotals';

const converted = (type: 'income' | 'expense', base_amount: number, currency = 'EUR') => ({
  type,
  currency,
  base_currency: 'EUR',
  base_amount,
});
const pending = {
  type: 'expense' as const,
  currency: 'USD',
  base_currency: null,
  base_amount: null,
};

describe('storedBaseAmount', () => {
  test('a converted row gives its stored amount', () => {
    expect(storedBaseAmount(converted('expense', 18.48, 'USD'), 'EUR')).toBe(18.48);
  });

  test.each([
    ['pending', pending],
    ['stored in another base currency', converted('expense', 10)],
  ])('%s: none', (_name, row) => {
    expect(storedBaseAmount(row, 'USD')).toBeNull();
  });
});

describe('periodTotals', () => {
  test('sums in whole cents, counts what has no amount yet, lists the currencies', () => {
    expect(
      periodTotals(
        [
          converted('income', 0.1),
          converted('income', 0.2),
          converted('expense', 18.48, 'USD'),
          pending,
        ],
        'EUR'
      )
    ).toEqual({ income: 0.3, expenses: 18.48, pendingCount: 1, currencies: ['EUR', 'USD'] });
  });

  test('CONTROL: float addition of the same amounts is not exact', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
  });

  test('no rows: zeros, nothing pending, no currencies', () => {
    expect(periodTotals([], 'EUR')).toEqual({
      income: 0,
      expenses: 0,
      pendingCount: 0,
      currencies: [],
    });
  });
});

test('storedTotalsBy: per key, in whole cents, what is waiting counted apart', () => {
  const rows = [
    { key: 'a', ...converted('expense', 0.1) },
    { key: 'a', ...converted('expense', 0.2) },
    { key: 'a', ...pending },
    { key: 'b', ...pending },
  ];
  expect([...storedTotalsBy(rows, 'EUR', (row) => row.key)]).toEqual([
    ['a', { amount: 0.3, count: 2, pending: 1 }],
    ['b', { amount: 0, count: 0, pending: 1 }],
  ]);
});
