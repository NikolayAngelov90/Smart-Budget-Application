/**
 * @jest-environment node
 *
 * A regular bill: ONE definition for the forecast (rule 2), the budget status and the message after
 * saving an expense (Niki, 2027-01-01). What it is, and that all three use it.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';
import { computeEndOfMonthForecasts, forecastCategory } from '@/lib/ai/forecastEngine';
import { budgetStatusFor } from '@/lib/ai/budgetResolver';
import { evaluateNudge } from '@/lib/ai/nudgeEngine';
import { asStoredName } from '@/lib/categories/categoryName';
import {
  historyMonthKeys,
  isCompleteBill,
  isRegularBill,
  regularBillCategories,
} from '../regularBill';

const month = (...amounts: number[]) => ({
  payments: amounts.map((base, i) => ({ day: 1 + i * 10, base })),
});
const TODAY = new Date(2027, 0, 15);
const row = (category_id: string, date: string, base_amount: number | null) => ({
  category_id,
  date,
  base_amount,
});

describe('isRegularBill', () => {
  it.each([
    ['rent, the same every month', [month(650), month(650), month(650)], true],
    ['paid twice a month', [month(300, 300), month(300, 300), month(300, 300)], true],
    ['exactly 20% from the average (80, 100, 120)', [month(80), month(100), month(120)], true],
    ['more than 20% from it', [month(79), month(100), month(121)], false],
    ['three payments in one month', [month(50), month(20, 20, 10), month(50)], false],
    ['a month with none', [month(50), month(), month(50)], false],
    ['two months of history (a new bill)', [month(650), month(650)], false],
  ])('%s', (_what, history, bill) => {
    expect(isRegularBill(history)).toBe(bill);
  });
});

describe('regularBillCategories', () => {
  it('the 3 calendar months before, across the year; other months do not count', () => {
    expect(historyMonthKeys(TODAY)).toEqual(['2026-10', '2026-11', '2026-12']);
    const rent = ['2026-10-01', '2026-11-01', '2026-12-01'].map((d) => row('rent', d, 650));
    const old = ['2026-08-01', '2026-09-01', '2026-12-01'].map((d) => row('old', d, 650));
    // This month's own payment is not history.
    const fresh = ['2026-11-01', '2026-12-01', '2027-01-01'].map((d) => row('fresh', d, 650));
    expect([...regularBillCategories([...rent, ...old, ...fresh], TODAY)]).toEqual(['rent']);
  });

  it('an amount still waiting for conversion: its history is not known, so not a bill', () => {
    const rows = [
      row('rent', '2026-10-01', 650),
      row('rent', '2026-11-01', 650),
      row('rent', '2026-12-01', 650),
      row('rent', '2026-12-02', null),
    ];
    expect(regularBillCategories(rows, TODAY).size).toBe(0);
  });
});

describe('isCompleteBill', () => {
  const rent = [month(650), month(650), month(650)];
  const twice = [month(300, 300), month(300, 300), month(300, 300)];
  it.each([
    ['rent, paid', rent, [650], true],
    ['rent, not paid yet', rent, [], false],
    // At least 80% of the usual 650, which is 520 (Niki, 2027-01-02).
    ['10 € before the rent', rent, [10], false],
    ['the rent after it', rent, [10, 650], true],
    ['exactly 80%', rent, [520], true],
    ['just below 80%', rent, [519.99], false],
    ['the first of two parts', rent, [325], false],
    ['both parts', rent, [325, 325], true],
    // 80% of 33.33… is not a round number, and floats would miss it.
    ['exactly 80% of an uneven average', [month(33), month(33), month(34.5)], [26.8], true],
    ['twice a month, one made', twice, [300], false],
    ['twice a month, one made, of nearly all the money', twice, [590], false],
    ['twice a month, both made', twice, [300, 300], true],
    [
      'twice in one month of three, one made',
      [month(600), month(300, 300), month(600)],
      [600],
      false,
    ],
    ['not a bill, paid as often', [month(50), month(100), month(150)], [100], false],
    ['no history', [month(), month(), month()], [1], false],
  ])('%s', (_what, history, paid, complete) => {
    expect(isCompleteBill(history, month(...paid).payments)).toBe(complete);
  });
});

describe('the three that must agree', () => {
  const nudge = (spent: number, bill: boolean) =>
    evaluateNudge({
      userId: 'u',
      categoryId: 'rent',
      categoryName: asStoredName('Rent'),
      currentMonthTotal: spent,
      historicalAvg: 650,
      budgetSource: 'explicit',
      affectedGoalName: null,
      currency: 'EUR',
      isRegularBill: bill,
      pendingCount: 0,
    });

  it('a bill at or below its budget: normal, and nothing said after saving it', () => {
    for (const spent of [519.99, 520, 649.99, 650]) {
      expect([spent, budgetStatusFor(spent, 650, true)]).toEqual([spent, 'ok']);
      expect([spent, nudge(spent, true)]).toEqual([spent, null]);
    }
  });

  it('a bill above its budget warns exactly as any other category', () => {
    expect(budgetStatusFor(650.01, 650, true)).toBe('over');
    expect(nudge(650.01, true)).toEqual(nudge(650.01, false));
    expect(nudge(650.01, true)?.severity).toBe('exceeded');
  });

  /*
   * The same bill through all three: 650, 690, 700 before, a budget of 650. Before 2027-01-01 the
   * forecast said 680 and „Риск“ for it while the other two said nothing.
   */
  it.each([
    ['paid within its budget', [640], { forecast: 'on track', budget: 'ok', message: undefined }],
    ['paid exactly at it', [650], { forecast: 'on track', budget: 'ok', message: undefined }],
    ['paid above it', [660], { forecast: 'exceeded', budget: 'over', message: 'exceeded' }],
    // 319.8 + 330.1 + 0.1 is 650.0000000000001 in floats: nothing over, to the cent.
    [
      'exactly at it, in parts',
      [319.8, 330.1, 0.1],
      { forecast: 'on track', budget: 'ok', message: undefined },
    ],
  ])('a complete bill, %s: the forecast, the budget and the message agree', (_, parts, said) => {
    const paid = Math.round(parts.reduce((sum, part) => sum + part, 0) * 100) / 100;
    const at = (id: string, date: string, base_amount: number) =>
      ({ id, category_id: 'rent', type: 'expense', date, base_amount }) as never;
    const before = [650, 690, 700].map((a, i) => at(`h${i}`, `2026-${10 + i}-01`, a));
    const [forecast] = computeEndOfMonthForecasts({
      currentMonthTransactions: parts.map((part, i) => at(`now${i}`, '2027-01-02', part)),
      historicalTransactions: before,
      categories: [{ id: 'rent', name: asStoredName('Rent') } as never],
      today: TODAY,
      budgets: new Map([['rent', 650]]),
    });
    const bill = regularBillCategories(before, TODAY).has('rent');
    expect(bill).toBe(true);
    expect(forecast!.projected_eom).toBe(paid);
    expect({
      forecast: forecast!.is_exceeded ? 'exceeded' : forecast!.is_at_risk ? 'at risk' : 'on track',
      budget: budgetStatusFor(paid, 650, bill),
      message: nudge(paid, bill)?.severity,
    }).toEqual(said);
  });

  // With no budget set, the limit is the usual average (680 here): „Риск“ and "over the usual".
  it.each([
    [680, false, undefined],
    [690, true, 'exceeded'],
  ])('a complete bill with no budget set, paid %s: the two agree', (paid, risk, severity) => {
    const at = (id: string, date: string, base_amount: number) =>
      ({ id, category_id: 'rent', type: 'expense', date, base_amount }) as never;
    const [forecast] = computeEndOfMonthForecasts({
      currentMonthTransactions: [at('now', '2027-01-02', paid)],
      historicalTransactions: [650, 690, 700].map((a, i) => at(`h${i}`, `2026-${10 + i}-01`, a)),
      categories: [{ id: 'rent', name: asStoredName('Rent') } as never],
      today: TODAY,
    });
    expect([forecast!.is_at_risk, forecast!.is_exceeded]).toEqual([risk, false]);
    const message = evaluateNudge({
      userId: 'u',
      categoryId: 'rent',
      categoryName: asStoredName('Rent'),
      currentMonthTotal: paid,
      historicalAvg: 680,
      budgetSource: 'historical_average',
      affectedGoalName: null,
      currency: 'EUR',
      isRegularBill: true,
      pendingCount: 0,
    });
    expect(message?.severity).toBe(severity);
  });

  it('every other category keeps 80% up to and including 100%', () => {
    expect(budgetStatusFor(519.99, 650, false)).toBe('ok');
    expect(budgetStatusFor(520, 650, false)).toBe('warning');
    expect(budgetStatusFor(650, 650, false)).toBe('warning');
    expect(nudge(520, false)?.severity).toBe('approaching');
    expect(nudge(650, false)?.severity).toBe('approaching');
  });

  it('the forecast calls the same history a bill (unpaid on the usual day: still expected)', () => {
    const at = (history: { payments: { day: number; base: number }[] }[]) =>
      forecastCategory({ current: [], history, day: 3, daysInMonth: 31 }).projected;
    // 80, 100, 120 on the 1st: a bill, so its usual 100 is expected although its day has passed.
    expect(at([month(80), month(100), month(120)])).toBeCloseTo(100);
    // 79, 100, 121 is not: nothing usually comes after the 3rd, so nothing is expected.
    expect(at([month(79), month(100), month(121)])).toBe(0);
  });
});

/*
 * GUARD against the likely slip: the rule's constants defined twice, a new caller nobody thought
 * about, or a percentage compared with a bare 80. It does not recognise every way to write the
 * rule again; that the three agree is what the tests above hold.
 */
describe('GUARD: one bill rule and one 80%', () => {
  const SRC = join(__dirname, '..', '..', '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return name === '__tests__' ? [] : sources(p);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
    });
  const strip = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const files = sources(SRC).map((p) => ({
    file: relative(SRC, p).split(sep).join('/'),
    code: strip(readFileSync(p, 'utf8')),
  }));
  const using = (pattern: RegExp) => files.filter((f) => pattern.test(f.code)).map((f) => f.file);

  it('MUST-FIND: the sources are read', () => expect(files.length).toBeGreaterThan(300));

  it('the numbers of the bill rule are in regularBill.ts only', () => {
    expect(using(/BILL_(SPREAD|MAX_PAYMENTS)\s*=/)).toEqual(['lib/budgets/regularBill.ts']);
    expect(using(/\bisCompleteBill\(/).sort()).toEqual([
      'lib/ai/forecastEngine.ts',
      'lib/budgets/regularBill.ts',
    ]);
    expect(using(/\bisRegularBill\(|regularBillCategories\(/).sort()).toEqual([
      'app/api/budgets/route.ts',
      'app/api/transactions/route.ts',
      'lib/ai/forecastEngine.ts',
      'lib/budgets/regularBill.ts',
    ]);
  });

  it('the 80% is BUDGET_WARNING_THRESHOLD, used by the status and the message only', () => {
    expect(using(/BUDGET_WARNING_THRESHOLD/).sort()).toEqual([
      'lib/ai/budgetResolver.ts',
      'lib/ai/nudgeEngine.ts',
    ]);
    // No percentage compared with a bare 80 (or a ratio with 0.8) anywhere else.
    expect(using(/(pct\w*|ratio|percent\w*)\s*(<|>|<=|>=)\s*(80|0\.8)\b/i)).toEqual([]);
  });
});
