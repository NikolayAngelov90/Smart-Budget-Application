/**
 * Currencies step 4: the one computation behind every period total.
 */
import { periodTotals, storedBaseAmount } from '@/lib/money/periodTotals';

const converted = (type: string, base_amount: number | string, currency = 'EUR') => ({
  type,
  currency,
  conversion_status: 'converted',
  base_currency: 'EUR',
  base_amount,
});

describe('storedBaseAmount', () => {
  test('a converted row in the base currency gives its stored amount', () => {
    expect(storedBaseAmount(converted('expense', 18.48, 'USD'), 'EUR')).toBe(18.48);
  });

  test('a numeric that arrives as text is read exactly', () => {
    expect(storedBaseAmount(converted('expense', '18.48'), 'EUR')).toBe(18.48);
  });

  test.each([
    ['pending', { type: 'expense', conversion_status: 'pending', base_currency: null }],
    ['stored in another base currency', converted('expense', 10)],
    [
      'converted with no amount',
      { type: 'expense', conversion_status: 'converted', base_currency: 'USD' },
    ],
    ['an amount that is not a number', { ...converted('expense', 'abc'), base_currency: 'USD' }],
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
          { type: 'expense', currency: 'USD', conversion_status: 'pending' },
          converted('transfer', 5), // neither income nor expense: in no total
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
