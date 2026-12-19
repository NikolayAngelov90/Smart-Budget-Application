/**
 * @jest-environment node
 *
 * Currencies, step 4: the dashboard, the CSV and the PDF agree on a month's totals
 * when the rows come from the REAL database: its trigger and the ECB conversion
 * store the amounts, and both API routes read them as the signed-in person.
 * (surfacesAgree.test.ts asserts the same on the drawn PDF, with fixed rows.)
 *
 * Step 6 adds each area here as it moves to stored amounts: trends first.
 *
 * Frankfurter is replaced by its REAL response (fixture, saved 2026-12-17):
 * 1 USD = 0.92421 EUR, published 2026-12-11.
 */
import { readFileSync } from 'fs';
import path from 'path';
import Papa from 'papaparse';
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  pinAppServiceRoleToLocalStack,
  rlsDescribe,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as spendingByCategoryRoute } from '@/app/api/dashboard/spending-by-category/route';
import { GET as dashboardRoute } from '@/app/api/dashboard/stats/route';
import { GET as monthOverMonthRoute } from '@/app/api/dashboard/month-over-month/route';
import { GET as trendsRoute } from '@/app/api/dashboard/trends/route';
import { GET as transactionsRoute } from '@/app/api/transactions/route';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
import { buildTransactionsCsv, type TransactionWithCategory } from '@/lib/services/exportService';
import { buildMonthlyReport } from '@/lib/services/monthlyReport';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-surfaces-${Date.now()}@example.test`;
const USD_EUR = readFileSync(
  path.join(__dirname, '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'),
  'utf8'
);
const realFetch = global.fetch;
// Trends have no month parameter: their window ends today.
const TODAY = new Date().toISOString().slice(0, 10);
const MONTH = TODAY.slice(0, 7);

// By hand: income 2500 + 0.1 + 0.2; expenses 12.34 + 18.48 (20 x 0.92421 = 18.4842).
// The 15 USD row has no rate yet: in no total, and counted.
const EXPECTED = { income: 2500.3, expenses: 30.82, balance: 2469.48, pending: 1 };

rlsDescribe('Currencies: every surface agrees', () => {
  let svc: SupabaseClient;
  let userId = '';
  let restoreEnv: () => void;

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes('api.frankfurter.dev')
        ? Promise.resolve(new Response(USD_EUR, { status: 200 }))
        : realFetch(input, init);
    }) as typeof fetch;
    svc = createServiceClient();
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    const category = async (type: 'income' | 'expense', name: string = type) =>
      (
        await seedSingle<{ id: string }>(
          svc
            .from('categories')
            .insert({ user_id: userId, name: `surfaces ${name}`, color: '#48bb78', type })
            .select('id')
            .single(),
          'category'
        )
      ).id;
    const ids = {
      income: await category('income'),
      expense: await category('expense'),
      // Its own category: month over month compares none with an amount still waiting.
      waiting: await category('expense', 'waiting'),
    };
    // As the person, so the trigger treats them as the app's own writes.
    const save = async (
      type: 'income' | 'expense',
      amount: number,
      currency: string,
      categoryId = ids[type]
    ) => {
      const { error } = await caller.from('transactions').insert({
        user_id: userId,
        category_id: categoryId,
        amount,
        type,
        date: TODAY,
        currency,
      });
      if (error) throw new Error(error.message);
    };
    await save('income', 2500, 'EUR');
    await save('income', 0.1, 'EUR');
    await save('income', 0.2, 'EUR');
    await save('expense', 12.34, 'EUR');
    await save('expense', 20, 'USD');
    const { converted } = await convertPendingTransactions(svc, { userId });
    if (converted !== 1) throw new Error(`expected 1 converted row, got ${converted}`);
    await save('expense', 15, 'USD', ids.waiting); // saved after the conversion: still pending
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  it('spending by category agrees', async () => {
    const { baseCurrency, total, pendingCount, categories } = await (
      await spendingByCategoryRoute(
        new NextRequest('http://localhost/api/dashboard/spending-by-category')
      )
    ).json();
    expect({
      baseCurrency,
      expenses: [total, ...categories.map((c: { amount: number }) => c.amount)],
      pending: pendingCount,
    }).toEqual({
      baseCurrency: 'EUR',
      expenses: [EXPECTED.expenses, EXPECTED.expenses],
      pending: EXPECTED.pending,
    });
  });

  it('one month, one set of totals, on every surface', async () => {
    const stats = await (
      await dashboardRoute(new NextRequest(`http://localhost/api/dashboard/stats?month=${MONTH}`))
    ).json();
    // The request the settings screen makes for a month's report.
    const { data: rows } = (await (
      await transactionsRoute(
        new NextRequest(
          `http://localhost/api/transactions?startDate=${MONTH}-01&endDate=${TODAY}&all=true`
        )
      )
    ).json()) as { data: TransactionWithCategory[] };

    const report = buildMonthlyReport({
      month: MONTH,
      baseCurrency: 'EUR',
      transactions: rows,
      nameOf: () => 'category',
    });

    const trends = await (
      await trendsRoute(new NextRequest('http://localhost/api/dashboard/trends?months=3'))
    ).json();
    const thisMonth = trends.months.at(-1);

    const csv = Papa.parse<Record<string, string>>(
      await buildTransactionsCsv(rows, undefined, 'EUR', 'en', (key) => key),
      { header: true }
    ).data;
    const cents = (type: string) =>
      csv
        .filter((line) => line.type === type)
        .reduce((sum, line) => sum + Number(line.convertedAmount!.replace(/\D/g, '')), 0);

    expect({
      dashboard: {
        income: stats.income.current,
        expenses: stats.expenses.current,
        balance: stats.balance,
        pending: stats.pendingCount,
      },
      trends: {
        income: thisMonth.income,
        expenses: thisMonth.expenses,
        balance: thisMonth.net,
        pending: trends.pendingCount,
      },
      csv: {
        income: cents('income') / 100,
        expenses: cents('expense') / 100,
        balance: (cents('income') - cents('expense')) / 100,
        pending: csv.filter((line) => !line.convertedAmount).length,
      },
      pdf: {
        income: report.summary.totalIncome,
        expenses: report.summary.totalExpenses,
        balance: report.summary.netBalance,
        pending: report.pendingCount,
      },
    }).toEqual({ dashboard: EXPECTED, trends: EXPECTED, csv: EXPECTED, pdf: EXPECTED });
  });

  it('month over month agrees, and compares no category that is still waiting', async () => {
    const { baseCurrency, pendingCount, changes } = await (
      await monthOverMonthRoute(new NextRequest('http://localhost/api/dashboard/month-over-month'))
    ).json();
    expect({
      baseCurrency,
      expenses: changes.map((c: { currentAmount: number }) => c.currentAmount),
      pending: pendingCount,
    }).toEqual({
      baseCurrency: 'EUR',
      expenses: [EXPECTED.expenses],
      pending: EXPECTED.pending,
    });
  });
});
