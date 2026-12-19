/**
 * Currencies step 4: the dashboard, the CSV and the PDF report the SAME totals
 * for the same month, asserted once across the three.
 *
 * Each surface is run as the person gets it: the dashboard through its API route,
 * the CSV as the text of the file, the PDF as the words the real jsPDF draws (with
 * the font files the app serves). Nothing here re-uses the computation under test
 * to produce an expected value: EXPECTED is worked out by hand below.
 *
 * The month holds what made the three disagree before: a converted foreign row
 * whose stored amount is NOT amount x the browser's rate, a pending foreign row,
 * and amounts whose float sum is not their decimal sum (0.1 + 0.2).
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';

jest.mock('@/lib/services/analyticsService', () => ({
  trackCSVExported: jest.fn().mockResolvedValue({ success: true }),
  trackPDFExported: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock('next/server', () => ({
  NextResponse: { json: (data: unknown, init?: { status?: number }) => ({ data, init }) },
}));
jest.mock('@/lib/supabase/server');
// The real document; only what it draws is recorded and the download is held back.
const mockDrawn: string[] = [];
jest.mock('jspdf', () => {
  const Real = jest.requireActual('jspdf').jsPDF;
  return {
    __esModule: true,
    default: function (options: object) {
      const doc = new Real(options);
      const draw = doc.text.bind(doc);
      doc.text = (text: string | string[], ...rest: unknown[]) => {
        mockDrawn.push([text].flat().join(' '));
        return draw(text, ...rest);
      };
      doc.save = () => undefined;
      return doc;
    },
  };
});

import { GET } from '@/app/api/dashboard/stats/route';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import {
  buildTransactionsCsv,
  exportMonthlyReportToPDF,
  type TransactionWithCategory,
} from '@/lib/services/exportService';
import { buildMonthlyReport } from '@/lib/services/monthlyReport';
import en from '../../../../messages/en.json';

const exportsText: Record<string, string> = en.exports;
const t = (key: string, values: Record<string, string | number> = {}) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.split(`{${name}}`).join(String(value)),
    exportsText[key]!
  );
/** T10, reduced to a mark the test can read back; its real text has its own test. */
const tCommon = (key: string, values: Record<string, string | number> = {}) =>
  `${key}=${values.count}`;

const food = { id: 'c-food', name: 'Food' as never, color: '#f00', type: 'expense' as const };
const pay = { id: 'c-pay', name: 'Salary' as never, color: '#0f0', type: 'income' as const };
let seq = 0;
const row = (
  type: 'income' | 'expense',
  amount: number,
  currency: string,
  stored: Pick<TransactionWithCategory, 'base_amount' | 'base_currency' | 'base_rate'> & {
    exchange_rate?: number; // the old column: still on the row, and read by none of the three
  }
): TransactionWithCategory => ({
  id: `t${++seq}`,
  amount,
  type,
  date: `2026-12-${String(seq).padStart(2, '0')}`,
  notes: null,
  currency,
  created_at: `2026-12-${String(seq).padStart(2, '0')}T10:00:00`,
  category: type === 'income' ? pay : food,
  ...stored,
});
const inEur = (amount: number) => ({
  base_currency: 'EUR',
  base_rate: 1,
  base_amount: amount,
});

const MONTH: TransactionWithCategory[] = [
  row('income', 2500, 'EUR', inEur(2500)),
  row('income', 0.1, 'EUR', inEur(0.1)),
  row('income', 0.2, 'EUR', inEur(0.2)),
  row('expense', 12.34, 'EUR', inEur(12.34)),
  // 20 USD stored as 18.48 EUR; the browser's old rate would have said 10.
  row('expense', 20, 'USD', {
    exchange_rate: 0.5,
    base_currency: 'EUR',
    base_rate: 0.924,
    base_amount: 18.48,
  }),
  // No rate yet: in no total, and counted.
  row('expense', 15, 'USD', {
    exchange_rate: 0.93,
    base_currency: null,
    base_rate: null,
    base_amount: null,
  }),
];

// By hand: income 2500 + 0.1 + 0.2 = 2500.30; expenses 12.34 + 18.48 = 30.82.
const EXPECTED = { income: 2500.3, expenses: 30.82, balance: 2469.48, pending: 1 };

const money = (text: string) => Number(text.replace(/[^0-9.-]/g, ''));

async function dashboard() {
  const db = createSupabaseMock({
    user: { id: 'u1' },
    tables: {
      transactions: [
        { data: MONTH, error: null },
        { data: [], error: null },
      ],
      user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  const response = (await GET({
    url: 'http://localhost/api/dashboard/stats?month=2026-12&currency=EUR',
  } as never)) as unknown as {
    data: {
      income: { current: number };
      expenses: { current: number };
      balance: number;
      pendingCount: number;
    };
  };
  const { data } = response;
  return {
    income: data.income.current,
    expenses: data.expenses.current,
    balance: data.balance,
    pending: data.pendingCount,
  };
}

async function csv() {
  const text = await buildTransactionsCsv(MONTH, undefined, 'EUR', 'en', t);
  const rows = Papa.parse<Record<string, string>>(text, { header: true }).data;
  const sum = (type: string) =>
    Math.round(
      rows
        .filter((r) => r.Type === type && r['Converted Amount'])
        .reduce((total, r) => total + money(r['Converted Amount']!) * 100, 0)
    ) / 100;
  const income = sum('income');
  const expenses = sum('expense');
  return {
    income,
    expenses,
    balance: Math.round((income - expenses) * 100) / 100,
    pending: rows.filter((r) => !r['Converted Amount']).length,
  };
}

async function pdf() {
  global.fetch = jest.fn(async (url: string) => {
    const file = readFileSync(path.resolve(__dirname, '../../../../public', url.slice(1)));
    return { ok: true, arrayBuffer: async () => new Uint8Array(file).buffer };
  }) as never;
  mockDrawn.length = 0;
  const report = buildMonthlyReport({
    month: '2026-12',
    baseCurrency: 'EUR',
    transactions: MONTH,
    nameOf: (category) => (category ? String(category.name) : 'Unknown'),
  });
  await exportMonthlyReportToPDF(report, 'en', t, tCommon);
  // The value drawn right after a label is that label's figure.
  const after = (label: string) => money(mockDrawn[mockDrawn.indexOf(label) + 1]!);
  const pendingNote = mockDrawn.find((text) => text.startsWith('notYetConverted='));
  return {
    income: after('Total Income'),
    expenses: after('Total Expenses'),
    balance: after('Net Balance'),
    pending: pendingNote ? Number(pendingNote.split('=')[1]) : 0,
  };
}

test('the dashboard, the CSV and the PDF report the same totals for the month', async () => {
  expect({ dashboard: await dashboard(), csv: await csv(), pdf: await pdf() }).toEqual({
    dashboard: EXPECTED,
    csv: EXPECTED,
    pdf: EXPECTED,
  });
});
