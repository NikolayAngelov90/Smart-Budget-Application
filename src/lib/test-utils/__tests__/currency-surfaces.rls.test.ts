/**
 * @jest-environment node
 *
 * Currencies, step 4: the dashboard, the CSV and the PDF agree on a month's totals
 * when the rows come from the REAL database: its trigger and the ECB conversion
 * store the amounts, and both API routes read them as the signed-in person.
 * (surfacesAgree.test.ts asserts the same on the drawn PDF, with fixed rows.)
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
import { GET as dashboardRoute } from '@/app/api/dashboard/stats/route';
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

// By hand: income 2500 + 0.1 + 0.2; expenses 12.34 + 18.48 (20 x 0.92421 = 18.4842).
// The 15 USD row has no rate yet: in no total, and counted.
const EXPECTED = { income: 2500.3, expenses: 30.82, balance: 2469.48, pending: 1 };

rlsDescribe('Currencies: the dashboard, the CSV and the PDF agree', () => {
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
    const category = async (type: 'income' | 'expense') =>
      (
        await seedSingle<{ id: string }>(
          svc
            .from('categories')
            .insert({ user_id: userId, name: `surfaces ${type}`, color: '#48bb78', type })
            .select('id')
            .single(),
          'category'
        )
      ).id;
    const ids = { income: await category('income'), expense: await category('expense') };
    // As the person, so the trigger treats them as the app's own writes.
    const save = async (type: 'income' | 'expense', amount: number, currency: string) => {
      const { error } = await caller.from('transactions').insert({
        user_id: userId,
        category_id: ids[type],
        amount,
        type,
        date: '2026-12-12',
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
    await save('expense', 15, 'USD'); // saved after the conversion: still pending
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  it('one month, one set of totals, on all three', async () => {
    const stats = await (
      await dashboardRoute(
        new NextRequest('http://localhost/api/dashboard/stats?month=2026-12&currency=EUR')
      )
    ).json();
    // The request the settings screen makes for a month's report.
    const { data: rows } = (await (
      await transactionsRoute(
        new NextRequest(
          'http://localhost/api/transactions?startDate=2026-12-01&endDate=2026-12-31&all=true'
        )
      )
    ).json()) as { data: TransactionWithCategory[] };

    const report = buildMonthlyReport({
      month: '2026-12',
      baseCurrency: 'EUR',
      transactions: rows,
      nameOf: () => 'category',
    });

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
    }).toEqual({ dashboard: EXPECTED, csv: EXPECTED, pdf: EXPECTED });
  });
});
