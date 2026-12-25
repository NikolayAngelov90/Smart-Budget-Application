/**
 * The limits of a budget amount (moved out of the editor in 17-5, now shared by both of its
 * triggers): either separator, at most 2 decimals, above 0, at most 9 999 999 999.99.
 */
import { parseBudgetAmount } from '@/components/budgets/BudgetEditor';

describe('parseBudgetAmount', () => {
  it.each([
    ['12,50', 12.5],
    ['12.50', 12.5],
    [' 300 ', 300],
    ['1.234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['0,01', 0.01],
    ['9999999999.99', 9_999_999_999.99],
  ])('%p is %p', (typed, amount) => {
    expect(parseBudgetAmount(typed)).toBe(amount);
  });

  it.each([
    ['0', 'not above 0'],
    ['0,00', 'not above 0'],
    ['-5', 'negative'],
    ['0,001', 'three decimals'],
    ['12.345', 'three decimals'],
    ['10000000000', 'over the maximum'],
    ['10000000000.00', 'over the maximum'],
    ['', 'empty'],
    ['12abc', 'not a number'],
  ])('%p is refused (%s)', (typed) => {
    expect(parseBudgetAmount(typed)).toBeNull();
  });
});
