/**
 * Forecast Engine Tests — Story 12.2
 *
 * Pure unit tests. Method C4 (forecastEngine.ts): Niki's cases from 2026-12-24, what counts
 * as a bill, month lengths, and the list (order, filtering, the budget fallback).
 */

import { computeEndOfMonthForecasts, forecastCategory } from '../forecastEngine';
import type { Category, Transaction } from '@/types/database.types';
import type { Converted } from '@/lib/money/periodTotals';
import { asStoredName } from '@/lib/categories/categoryName';
import { storedInOwnCurrency } from '@/test-utils/storedAmounts';

// ============================================================================
// FIXTURES
// ============================================================================

function makeCat(id: string, name: string): Category {
  return {
    id,
    user_id: 'u1',
    name: asStoredName(name),
    color: '#aaa',
    type: 'expense',
    is_predefined: false,
    household_id: null,
    visibility_level: 'shared',
    system_key: null,
    created_at: '2026-01-01T00:00:00Z',
  };
}

function makeTx(
  id: string,
  categoryId: string,
  amount: number,
  date: string,
  type: 'expense' | 'income' = 'expense'
): Converted<Transaction> {
  return {
    id,
    user_id: 'u1',
    category_id: categoryId,
    amount: amount * 7, // as entered, in another currency: only base_amount counts
    date,
    type,
    notes: null,
    currency: 'USD',
    exchange_rate: null,
    household_id: null,
    allowance_id: null,
    goal_contribution_id: null,
    ...storedInOwnCurrency(amount, 'USD'),
    created_at: `${date}T00:00:00Z`,
    updated_at: `${date}T00:00:00Z`,
  };
}

const CAT_DINING = makeCat('cat-d', 'Dining');
const CAT_RENT = makeCat('cat-r', 'Rent');
const CAT_FOOD = makeCat('cat-f', 'Groceries');
const CAT_NEW = makeCat('cat-n', 'New');

/** today as a local date: day `d` of `month` (1-12) in 2026 */
const on = (month: number, d: number) => new Date(2026, month - 1, d);
const date = (month: number, d: number) =>
  `2026-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
let seq = 0;
const tx = (
  cat: Category,
  amount: number,
  month: number,
  d: number,
  type: 'expense' | 'income' = 'expense'
) => makeTx(`t${++seq}`, cat.id, amount, date(month, d), type);

/** The forecast of one category on `today` (null = none yet; undefined = not listed). */
function forecastOf(
  cat: Category,
  today: Date,
  current: Converted<Transaction>[],
  history: Converted<Transaction>[],
  extra: { budgets?: Map<string, number>; pending?: Set<string> } = {}
) {
  const rows = computeEndOfMonthForecasts({
    currentMonthTransactions: current,
    historicalTransactions: history,
    categories: [cat],
    today,
    budgets: extra.budgets,
    pendingCategoryIds: extra.pending,
  });
  return rows.find((r) => r.category_id === cat.id);
}

/** Rent of 650 on `day` in each of March, April and May 2026 (today is in June). */
const rentHistory = (day: number) => [3, 4, 5].map((m) => tx(CAT_RENT, 650, m, day));

describe('the forecast (method C4)', () => {
  describe("Niki's cases", () => {
    it('rent usually on the 1st, not paid by the 5th: listed as expected, "usually paid by now" (Niki, 2026-12-25)', () => {
      const other = [tx(CAT_FOOD, 20, 6, 3)]; // the month has an expense: the card shows
      const row = forecastOf(CAT_RENT, on(6, 5), other, rentHistory(1))!;
      expect(row).toMatchObject({
        spent_so_far: 0,
        projected_eom: 650,
        usually_later: false,
        usually_paid_by_now: true,
      });
      // Before its usual day it is "usually later" instead.
      const early = forecastOf(CAT_RENT, on(6, 5), other, rentHistory(28))!;
      expect(early).toMatchObject({ usually_later: true, usually_paid_by_now: false });
    });

    it('rent paid on day 1: on day 2 and on day 23 the forecast is 650 (the old method: 9750 and 847.83 in June)', () => {
      const paid = [tx(CAT_RENT, 650, 6, 1)];
      expect(forecastOf(CAT_RENT, on(6, 2), paid, rentHistory(1))!.projected_eom).toBe(650);
      expect(forecastOf(CAT_RENT, on(6, 23), paid, rentHistory(1))!.projected_eom).toBe(650);
    });

    it('rent paid on day 1 is on track against a budget of 650 (not „Риск“)', () => {
      const row = forecastOf(CAT_RENT, on(6, 23), [tx(CAT_RENT, 650, 6, 1)], rentHistory(1), {
        budgets: new Map([['cat-r', 650]]),
      })!;
      expect([row.is_at_risk, row.is_exceeded]).toEqual([false, false]);
    });

    it('rent due on day 28 and unpaid on day 15: still expected, the row has 0 spent', () => {
      const other = [tx(CAT_FOOD, 10, 6, 3)]; // the month has some spending
      const row = forecastOf(CAT_RENT, on(6, 15), other, rentHistory(28))!;
      expect([row.spent_so_far, row.projected_eom]).toEqual([0, 650]);
    });

    it('usually paid on the 28th, paid on the 27th: 650 on day 27, not 1300', () => {
      const row = forecastOf(CAT_RENT, on(6, 27), [tx(CAT_RENT, 650, 6, 27)], rentHistory(28))!;
      expect(row.projected_eom).toBe(650);
    });

    it('usually paid on the 1st, not paid yet on day 5: still expected (within the week of grace)', () => {
      const row = forecastOf(CAT_RENT, on(6, 5), [tx(CAT_FOOD, 10, 6, 2)], rentHistory(1))!;
      expect(row.projected_eom).toBe(650);
    });

    it('a bill that stopped: no longer expected a week after its usual day', () => {
      const other = [tx(CAT_FOOD, 10, 6, 2)];
      expect(forecastOf(CAT_RENT, on(6, 8), other, rentHistory(1))!.projected_eom).toBe(650);
      expect(forecastOf(CAT_RENT, on(6, 9), other, rentHistory(1))).toBeUndefined();
    });

    it('a bill paid at less than usual: what was paid, it is complete (Niki, 2027-01-01)', () => {
      const bills = [90, 95, 100].map((a, i) => tx(CAT_RENT, a, 3 + i, 12));
      expect(forecastOf(CAT_RENT, on(6, 15), [tx(CAT_RENT, 80, 6, 12)], bills)!.projected_eom).toBe(
        80
      );
    });

    it('a small payment before the rent: the rent is still expected (Niki, 2027-01-02)', () => {
      const paid = (amount: number) =>
        forecastOf(CAT_RENT, on(6, 15), [tx(CAT_RENT, amount, 6, 1)], rentHistory(1))!
          .projected_eom;
      expect(paid(10)).toBe(650);
      expect(paid(519.99)).toBe(650); // just below 80%
      expect(paid(520)).toBe(520); // exactly 80%: complete
    });

    it('a bill already paid within its budget is not „Риск“: 650, 690, 700 before, 650 of 650 now', () => {
      const bills = [650, 690, 700].map((a, i) => tx(CAT_RENT, a, 3 + i, 1));
      const row = forecastOf(CAT_RENT, on(6, 15), [tx(CAT_RENT, 650, 6, 1)], bills, {
        budgets: new Map([['cat-r', 650]]),
      })!;
      expect(row).toMatchObject({ projected_eom: 650, is_at_risk: false, is_exceeded: false });
      // Not paid yet, the usual 680 is still expected, and that is over the budget.
      const unpaid = forecastOf(CAT_RENT, on(6, 5), [tx(CAT_FOOD, 1, 6, 2)], bills, {
        budgets: new Map([['cat-r', 650]]),
      })!;
      expect(unpaid).toMatchObject({ projected_eom: 680, is_at_risk: true });
    });

    it('daily groceries: spent + the usual spending after today', () => {
      // 10 payments of 30 a month on days 1, 4, ..., 28 in March-May: after day 15 → 16..28 = 5 × 30
      const history = [3, 4, 5].flatMap((m) =>
        Array.from({ length: 10 }, (_, i) => tx(CAT_FOOD, 30, m, 1 + i * 3))
      );
      const current = [1, 4, 7, 10, 13].map((d) => tx(CAT_FOOD, 30, 6, d));
      expect(forecastOf(CAT_FOOD, on(6, 15), current, history)!.projected_eom).toBe(150 + 150);
    });

    it('a new person: no forecast before the 5th, then extrapolated only when frequent', () => {
      const three = [tx(CAT_NEW, 10, 6, 1), tx(CAT_NEW, 10, 6, 2), tx(CAT_NEW, 10, 6, 3)];
      const early = forecastOf(CAT_NEW, on(6, 3), three, [])!;
      expect([early.projected_eom, early.no_forecast_reason]).toEqual([null, 'too_early']);
      expect(forecastOf(CAT_NEW, on(6, 10), three, [])!.projected_eom).toBe(90); // 30 / 10 × 30
      const two = [tx(CAT_NEW, 10, 6, 1), tx(CAT_NEW, 10, 6, 2)];
      expect(forecastOf(CAT_NEW, on(6, 10), two, [])!.projected_eom).toBe(20);
    });

    it('day 1: spent + the usual spending of days 2 to the end', () => {
      const history = [3, 4, 5].flatMap((m) => [
        tx(CAT_FOOD, 20, m, 1),
        tx(CAT_FOOD, 40, m, 20),
        tx(CAT_FOOD, 25, m, 25),
        tx(CAT_FOOD, 15, m, 26),
      ]);
      expect(forecastOf(CAT_FOOD, on(6, 1), [tx(CAT_FOOD, 20, 6, 1)], history)!.projected_eom).toBe(
        20 + 80
      );
    });

    it('the last day: the forecast is what was spent, bill or not', () => {
      const current = [tx(CAT_FOOD, 70, 6, 3)];
      expect(
        forecastOf(
          CAT_FOOD,
          on(6, 30),
          current,
          [3, 4, 5].map((m) => tx(CAT_FOOD, 500, m, 30))
        )!.projected_eom
      ).toBe(70);
      expect(forecastOf(CAT_RENT, on(6, 30), current, rentHistory(1))).toBeUndefined(); // unpaid: 0
    });

    it('an amount waiting for conversion: no forecast for that category, and it is still listed', () => {
      const row = forecastOf(CAT_RENT, on(6, 15), [tx(CAT_FOOD, 10, 6, 3)], rentHistory(28), {
        pending: new Set(['cat-r']),
      })!;
      expect([row.projected_eom, row.no_forecast_reason]).toEqual([null, 'pending_conversion']);
    });

    it('an explicit budget already exceeded reads as exceeded, not at risk or on track', () => {
      const row = forecastOf(CAT_FOOD, on(6, 10), [tx(CAT_FOOD, 700, 6, 4)], [], {
        budgets: new Map([['cat-f', 650]]),
      })!;
      expect([row.is_exceeded, row.is_at_risk]).toEqual([true, false]);
    });

    it('control: spending at the explicit budget is not exceeded', () => {
      const row = forecastOf(CAT_FOOD, on(6, 10), [tx(CAT_FOOD, 650, 6, 4)], [], {
        budgets: new Map([['cat-f', 650]]),
      })!;
      expect(row.is_exceeded).toBe(false);
    });

    it('an average (not a budget the person set) is never "exceeded"', () => {
      const history = [3, 4, 5]
        .map((m) => tx(CAT_FOOD, 100, m, 2))
        .concat([3, 4, 5].map((m) => tx(CAT_FOOD, 1, m, 9)));
      const row = forecastOf(CAT_FOOD, on(6, 10), [tx(CAT_FOOD, 300, 6, 4)], history)!;
      expect(row.budget_source).toBe('historical_average');
      expect([row.is_exceeded, row.is_at_risk]).toEqual([false, true]);
    });
  });

  describe('what counts as a bill', () => {
    const one = (
      payments: { day: number; base: number }[][],
      day: number,
      current: { day: number; base: number }[] = []
    ) =>
      forecastCategory({
        current,
        history: payments.map((p) => ({ payments: p })),
        day,
        daysInMonth: 30,
      }).projected;

    it('a total exactly on the ±20% line counts (33, 44, 33: 44 is 1.2 × 36.67)', () => {
      expect(
        one([[{ day: 14, base: 33 }], [{ day: 16, base: 44 }], [{ day: 16, base: 33 }]], 20)
      ).toBeCloseTo(36.67, 2);
    });

    it('a total past ±20% is not a bill', () => {
      // 30, 45, 30: average 35, 45 is 1.29 × → rule 3, after day 20: nothing
      expect(
        one([[{ day: 14, base: 30 }], [{ day: 16, base: 45 }], [{ day: 16, base: 30 }]], 20)
      ).toBe(0);
    });

    it('three payments in a month is spending, not a bill', () => {
      const month = [
        { day: 2, base: 10 },
        { day: 3, base: 10 },
        { day: 4, base: 10 },
      ];
      // Day 6, inside a bill's week of grace (latest day 4 + 7): a bill would expect its 30;
      // as spending, rule 3 expects what usually comes after day 6, which is nothing.
      expect(one([month, month, month], 6)).toBe(0);
    });

    it('a bill skipped in one of the 3 months is not a bill (rule 3: two thirds of it)', () => {
      expect(one([[{ day: 28, base: 60 }], [], [{ day: 28, base: 60 }]], 20)).toBe(40);
    });

    it('a category seen in only 1 of the 3 months is not expected again', () => {
      expect(one([[], [], [{ day: 28, base: 300 }]], 20)).toBe(0);
    });
  });

  describe('the review of 2026-12-24', () => {
    const one = (
      history: { day: number; base: number }[][],
      day: number,
      current: { day: number; base: number }[] = []
    ) =>
      forecastCategory({
        current,
        history: history.map((p) => ({ payments: p })),
        day,
        daysInMonth: 30,
      });
    const pay = (day: number, base: number) => ({ day, base });

    it('F5 only when the spending usually comes later: rent due on the 28th, unpaid on day 15', () => {
      expect(one([[pay(28, 650)], [pay(28, 650)], [pay(28, 650)]], 15)).toEqual({
        projected: 650,
        usuallyLater: true,
        usuallyPaidByNow: false,
      });
    });

    it('a late bill (usually the 1st, unpaid on day 5) is expected, and "usually paid by now"', () => {
      expect(one([[pay(1, 650)], [pay(1, 650)], [pay(1, 650)]], 5)).toEqual({
        projected: 650,
        usuallyLater: false,
        usuallyPaidByNow: true,
      });
    });

    // Niki, 2026-12-25: „Обикновено вече е платено по това време“ for a late bill within grace.
    describe('"usually paid by now": a bill not paid yet, past its usual day, within grace', () => {
      const rent = [[pay(10, 650)], [pay(10, 650)], [pay(10, 650)]];
      it.each([
        ['the day before its usual day', 9, false],
        ['on its usual day (the day is not over)', 10, false],
        ['the day after', 11, true],
        ['the last day of its week of grace', 17, true],
        ['past its week of grace (no longer expected)', 18, false],
      ])('%s (day %i): %s', (_what, day, paidByNow) => {
        expect(one(rent, day).usuallyPaidByNow).toBe(paidByNow);
      });

      it('not once something is paid in the category this month', () => {
        expect(one(rent, 12, [pay(11, 650)]).usuallyPaidByNow).toBe(false);
        expect(one(rent, 12, [pay(11, 100)]).usuallyPaidByNow).toBe(false);
        // Entered ahead for a later day: it is handled, so it is not "late".
        expect(one(rent, 12, [pay(20, 650)]).usuallyPaidByNow).toBe(false);
      });

      it('a bill paid twice a month: "later" only before both days, "paid by now" only after both, none between (Niki, 2026-12-25)', () => {
        const twice = [
          [pay(5, 300), pay(20, 300)],
          [pay(5, 300), pay(20, 300)],
          [pay(5, 300), pay(20, 300)],
        ];
        expect(one(twice, 3)).toMatchObject({ usuallyLater: true, usuallyPaidByNow: false });
        expect(one(twice, 10)).toMatchObject({ usuallyLater: false, usuallyPaidByNow: false });
        expect(one(twice, 21)).toMatchObject({ usuallyLater: false, usuallyPaidByNow: true });
      });

      it('the text lines use the MIDDLE of the three days: one late month no longer moves them (Niki, 2026-12-25)', () => {
        // Rent paid on the 1st, the 1st and the 28th: the usual day is the 1st, not the 28th.
        const rent = [[pay(1, 650)], [pay(1, 650)], [pay(28, 650)]];
        const day10 = one(rent, 10);
        expect(day10).toMatchObject({ usuallyLater: false, usuallyPaidByNow: true });
        // Still EXPECTED by the latest day + 7 (the forecast amount keeps its rule).
        expect(day10.projected).toBe(650);
        expect(one([[pay(3, 650)], [pay(9, 650)], [pay(6, 650)]], 5).usuallyLater).toBe(true);
        expect(one([[pay(3, 650)], [pay(9, 650)], [pay(6, 650)]], 7).usuallyPaidByNow).toBe(true);
        // On the middle day itself neither line (the day is not over).
        expect(one([[pay(3, 650)], [pay(9, 650)], [pay(6, 650)]], 6)).toMatchObject({
          usuallyLater: false,
          usuallyPaidByNow: false,
        });
      });

      it('never for spending that is not a bill (rule 3)', () => {
        const month = [pay(3, 20), pay(8, 10), pay(20, 40)]; // 3 payments: not a bill
        expect(one([month, month, month], 25).usuallyPaidByNow).toBe(false);
      });
    });

    it('rule 3 with nothing spent yet: "usually later" when something usually comes after today', () => {
      const month = [pay(3, 20), pay(8, 10), pay(20, 40)]; // 3 payments: spending, not a bill
      expect(one([month, month, month], 10).usuallyLater).toBe(true);
      expect(one([month, month, month], 25).usuallyLater).toBe(false);
    });

    it('an amount entered ahead is not counted twice under rule 3', () => {
      // usually 30 on day 20 and 30 on day 26 (4 payments a month: not a bill); this month 30 is
      // already entered for day 20: 10 so far + max(30 entered ahead, 60 usual after day 15)
      const month = [pay(2, 5), pay(10, 5), pay(20, 30), pay(26, 30)];
      expect(one([month, month, month], 15, [pay(2, 5), pay(10, 5), pay(20, 30)]).projected).toBe(
        70
      );
      // and when more is entered ahead than usually comes, that is the figure
      expect(one([month, month, month], 15, [pay(2, 5), pay(10, 5), pay(28, 200)]).projected).toBe(
        210
      );
    });

    it('entered-ahead days are not spending days under rule 4', () => {
      // day 10, no history: two days so far (not frequent) and one entered for day 20
      expect(one([[], [], []], 10, [pay(1, 10), pay(2, 10), pay(20, 10)]).projected).toBe(30);
    });

    it('rule 4 is never below everything entered this month', () => {
      // frequent (3 days so far): 30 / 10 × 30 = 90, but 500 is already entered for day 20
      expect(
        one([[], [], []], 10, [pay(1, 10), pay(2, 10), pay(3, 10), pay(20, 500)]).projected
      ).toBe(530);
    });

    it('rule 4 starts on the 5th: none on day 4, a forecast on day 5', () => {
      const three = [pay(1, 10), pay(2, 10), pay(3, 10)];
      expect(one([[], [], []], 4, three).projected).toBeNull();
      expect(one([[], [], []], 5, three).projected).toBe(180); // 30 / 5 × 30
    });

    it('two payments a month is still a bill: paid early, never counted twice', () => {
      // 325 on days 10 and 25 each month; this month both paid by day 9. Rule 3 would add the
      // usual 650 after day 9 again.
      const month = [pay(10, 325), pay(25, 325)];
      expect(one([month, month, month], 9, [pay(8, 325), pay(9, 325)]).projected).toBe(650);
    });

    it('complete at the HIGHEST count of the 3 months, not the last or the lowest (Niki, 2027-01-01)', () => {
      const once = [pay(5, 100)];
      const twice = [pay(5, 50), pay(20, 50)];
      for (const history of [
        [twice, once, once],
        [once, twice, once],
        [once, once, twice],
      ]) {
        expect(one(history, 21, [pay(5, 90)]).projected).toBe(100); // may still have its second
        expect(one(history, 21, [pay(5, 45), pay(20, 45)]).projected).toBe(90);
      }
      expect(one([once, once, once], 21, [pay(5, 90)]).projected).toBe(90);
      // More payments than ever: still what was spent. One entered ahead is a payment too.
      expect(one([once, once, once], 21, [pay(5, 45), pay(6, 45)]).projected).toBe(90);
      expect(one([twice, twice, twice], 9, [pay(8, 45), pay(20, 45)]).projected).toBe(90);
    });

    it('as many payments as before, but not a bill: rule 3, as it was', () => {
      // 50, 100, 150 on day 20: past ±20%. Paid 40 on day 5: the usual 100 after today is added.
      expect(one([[pay(20, 50)], [pay(20, 100)], [pay(20, 150)]], 10, [pay(5, 40)]).projected).toBe(
        140
      );
    });

    it('a bill partly paid stays at its usual total after the week of grace', () => {
      // 325 on days 1 and 15 each month; this month only the first half, on day 25 (15 + 7 < 25)
      const month = [pay(1, 325), pay(15, 325)];
      expect(one([month, month, month], 25, [pay(1, 325)]).projected).toBe(650);
    });

    it('in cents: an unpaid bill is not "at risk" against its own average (100, 100, 101)', () => {
      const history = [100, 100, 101].map((amount, i) => tx(CAT_RENT, amount, 3 + i, 20));
      // Something else is spent this month, or there is nothing to forecast at all.
      const rows = computeEndOfMonthForecasts({
        currentMonthTransactions: [tx(CAT_FOOD, 5, 6, 1)],
        historicalTransactions: history,
        categories: [CAT_RENT, CAT_FOOD],
        today: on(6, 10),
      });
      const rent = rows.find((r) => r.category_id === CAT_RENT.id);
      expect(rent).toMatchObject({ projected_eom: 100.33, budget_amount: 100.33 });
      expect(rent!.is_at_risk).toBe(false);
    });

    it('an amount waiting in the 3 months before: no forecast, and an unpaid bill is not listed as known', () => {
      const run = (current: Converted<Transaction>[]) =>
        computeEndOfMonthForecasts({
          currentMonthTransactions: current,
          historicalTransactions: rentHistory(1).slice(1), // the route left out the waiting month
          categories: [CAT_RENT, CAT_FOOD],
          today: on(6, 3),
          pendingHistoryCategoryIds: new Set(['cat-r']),
        });
      // paid this month: listed with what was spent, no forecast
      const paid = run([tx(CAT_RENT, 650, 6, 1)]).find((r) => r.category_id === 'cat-r')!;
      expect([
        paid.spent_so_far,
        paid.projected_eom,
        paid.no_forecast_reason,
        paid.spent_waiting,
      ]).toEqual([650, null, 'pending_conversion', false]);
      // unpaid: not listed (nothing to show; the card's waiting note says why)
      expect(run([tx(CAT_FOOD, 10, 6, 2)]).find((r) => r.category_id === 'cat-r')).toBeUndefined();
    });

    it('waiting this month: marked, so the card does not show the partial spent figure', () => {
      const row = forecastOf(CAT_RENT, on(6, 15), [tx(CAT_RENT, 100, 6, 3)], rentHistory(1), {
        pending: new Set(['cat-r']),
      })!;
      expect([row.spent_waiting, row.projected_eom]).toEqual([true, null]);
    });

    it('a month whose input holds only income gives []', () => {
      expect(
        computeEndOfMonthForecasts({
          currentMonthTransactions: [tx(CAT_FOOD, 100, 6, 2, 'income')],
          historicalTransactions: rentHistory(28),
          categories: [CAT_RENT, CAT_FOOD],
          today: on(6, 15),
        })
      ).toEqual([]);
    });
  });

  describe('month lengths', () => {
    it('day 30 of March against a February: its last day (28) is nothing "after day 30"', () => {
      // December: nothing; January 31 is after day 30: 50; February has no day after its 28th
      const history = [tx(CAT_FOOD, 50, 1, 31), tx(CAT_FOOD, 50, 2, 28), tx(CAT_FOOD, 9, 2, 3)];
      expect(forecastOf(CAT_FOOD, on(3, 30), [tx(CAT_FOOD, 5, 3, 2)], history)!.projected_eom).toBe(
        21.67
      ); // 5 + 50 / 3
    });

    it('28 February is the last day: the forecast is what was spent', () => {
      const history = [11, 12]
        .map((m) => makeTx(`y${m}`, 'cat-f', 400, `2025-${m}-27`))
        .concat([tx(CAT_FOOD, 400, 1, 27)]);
      expect(forecastOf(CAT_FOOD, on(2, 28), [tx(CAT_FOOD, 5, 2, 2)], history)!.projected_eom).toBe(
        5
      );
    });
  });

  describe('the list', () => {
    it('returns [] when the month has no expenses at all', () => {
      expect(
        computeEndOfMonthForecasts({
          currentMonthTransactions: [],
          historicalTransactions: rentHistory(28),
          categories: [CAT_RENT],
          today: on(6, 15),
        })
      ).toEqual([]);
    });

    it('leaves out a category with nothing spent and nothing expected', () => {
      expect(forecastOf(CAT_NEW, on(6, 15), [tx(CAT_FOOD, 10, 6, 3)], [])).toBeUndefined();
    });

    it('ignores income, this month and before', () => {
      const row = forecastOf(
        CAT_FOOD,
        on(6, 10),
        [tx(CAT_FOOD, 30, 6, 2), tx(CAT_FOOD, 9999, 6, 3, 'income')],
        [tx(CAT_FOOD, 9999, 5, 20, 'income')]
      )!;
      expect([row.spent_so_far, row.historical_avg]).toEqual([30, 0]);
    });

    it('sorts exceeded first, then at risk, then by forecast (no forecast counts at spent)', () => {
      const rows = computeEndOfMonthForecasts({
        currentMonthTransactions: [
          tx(CAT_FOOD, 700, 6, 2),
          tx(CAT_NEW, 500, 6, 2),
          tx(CAT_RENT, 100, 6, 2),
          tx(CAT_DINING, 900, 6, 2),
        ],
        historicalTransactions: [],
        categories: [CAT_DINING, CAT_RENT, CAT_NEW, CAT_FOOD],
        today: on(6, 3),
        budgets: new Map([
          ['cat-f', 650],
          ['cat-r', 50],
        ]),
      });
      // food: exceeded; rent: no forecast yet (day 3) and spent 100 > 50 → exceeded too, then by
      // spent; dining 900 and new 500: no budget, by spent
      expect(rows.map((r) => r.category_id)).toEqual(['cat-f', 'cat-r', 'cat-d', 'cat-n']);
    });

    it('keeps the fixed 3-month average for the budget fallback', () => {
      const history = [
        tx(CAT_DINING, 400, 5, 10),
        tx(CAT_DINING, 100, 5, 20),
        tx(CAT_DINING, 300, 4, 10),
      ];
      expect(
        forecastOf(CAT_DINING, on(6, 10), [tx(CAT_DINING, 50, 6, 5)], history)!.historical_avg
      ).toBe(266.67);
    });
  });
});

describe('the figure of the home tile (Niki, 2027-01-01: „за целия месец“)', () => {
  const tx = (category_id: string, date: string, base: number) =>
    ({
      id: `${category_id}-${date}-${base}`,
      category_id,
      type: 'expense',
      date,
      amount: base,
      currency: 'EUR',
      base_amount: base,
    }) as never;
  const categories = ['rent', 'food', 'new', 'later'].map(
    (id) => ({ id, name: id, color: '#000', type: 'expense' }) as never
  );
  const historical = ['2026-10', '2026-11', '2026-12'].flatMap((m) => [
    tx('rent', `${m}-01`, 650),
    tx('food', `${m}-05`, 100),
    tx('food', `${m}-12`, 90),
    tx('food', `${m}-25`, 110),
    tx('later', `${m}-28`, 40),
  ]);
  const current = [
    tx('rent', '2027-01-01', 650),
    tx('food', '2027-01-04', 130),
    tx('new', '2027-01-02', 20),
  ];

  // The tile adds up (forecast, or what was spent where there is none yet).
  const figure = (day: number) =>
    computeEndOfMonthForecasts({
      currentMonthTransactions: current,
      historicalTransactions: historical,
      categories,
      today: new Date(2027, 0, day),
    }).reduce((s, c) => s + (c.projected_eom ?? c.spent_so_far), 0);

  it('is the whole month: what is already spent, plus what is still expected', () => {
    // Day 10: rent 650 (paid) + food 130 spent + 200 usual after the 10th + new 20 + later 40.
    expect(figure(10)).toBeCloseTo(650 + 130 + 200 + 20 + 40);
  });

  it('is never below what is already spent, on any day, and equals it on the last', () => {
    const spent = 650 + 130 + 20;
    for (let day = 4; day <= 31; day++) expect(figure(day)).toBeGreaterThanOrEqual(spent);
    expect(figure(31)).toBeCloseTo(spent);
  });
});
