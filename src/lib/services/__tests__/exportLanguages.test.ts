/**
 * The exported files, in each language, through the REAL libraries: every word the
 * PDF draws (jsPDF with the font files the app serves) and the CSV's own text.
 * Phase B, PR 6.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInThisContext } from 'node:vm';
import type { SupportedLocale } from '@/i18n/config';

jest.mock('@/lib/services/analyticsService', () => ({
  trackCSVExported: jest.fn().mockResolvedValue({ success: true }),
  trackPDFExported: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock('@/lib/utils/logger', () => ({ logger: { error: jest.fn() } }));
// The real document; only what it draws is recorded and the download is held back.
const mockDrawn: string[] = [];
const mockSave = jest.fn();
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
      doc.save = (name: string) => mockSave(name, doc);
      return doc;
    },
  };
});

import { exportMonthlyReportToPDF, exportTransactionsToCSV } from '@/lib/services/exportService';
import en from '../../../../messages/en.json';
import bg from '../../../../messages/bg.json';
import { asStoredName } from '@/lib/categories/categoryName';

const translator =
  (locale: SupportedLocale) =>
  (key: string, values: Record<string, string | number> = {}) => {
    const messages: Record<string, string> = { en, bg }[locale].exports;
    if (!(key in messages)) throw new Error(`no message: exports.${key}`);
    return Object.entries(values).reduce(
      (s, [k, v]) => s.split(`{${k}}`).join(String(v)),
      messages[key]!
    );
  };
/** No-break spaces, between a number and its currency, read as spaces here. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

const REPORT = {
  month: '2026-12',
  baseCurrency: 'EUR',
  currencies: ['EUR', 'USD'],
  pendingCount: 0,
  summary: { totalIncome: 2500, totalExpenses: 1300.4, netBalance: 1199.6 },
  categories: [
    { name: 'Храна', amount: 975.3, percentage: 75, color: '#f00' },
    { name: 'Транспорт', amount: 325.1, percentage: 25, color: '#0f0' },
  ],
  topTransactions: [
    { date: '2026-12-01', category: 'Храна', amount: 120.5, notes: 'Пазар за празниците' },
    { date: '2026-12-11', category: 'Транспорт', amount: 60, notes: '' },
  ],
};
const TRANSACTIONS = [
  {
    id: '1',
    amount: 12.5,
    type: 'expense' as const,
    date: '2026-12-01',
    notes: 'Кафе, вода',
    currency: 'USD',
    exchange_rate: 0.9215,
    conversion_status: 'converted',
    base_currency: 'EUR',
    base_rate: 0.9215,
    base_amount: 11.52,
    created_at: '2026-12-01T10:30:00',
    category: { id: 'c', name: asStoredName('Храна'), color: '#f00', type: 'expense' as const },
  },
  {
    id: '2',
    amount: 2500,
    type: 'income' as const,
    date: '2026-12-11',
    notes: null,
    currency: 'EUR',
    exchange_rate: null,
    conversion_status: 'converted',
    base_currency: 'EUR',
    base_rate: 1,
    base_amount: 2500,
    created_at: '2026-12-11T09:00:00',
    category: null, // a category the person no longer sees
  },
];

const serveFonts = (ok = true) => {
  global.fetch = jest.fn(async (url: string) => {
    const file = readFileSync(path.resolve(__dirname, '../../../../public', url.slice(1)));
    return { ok, arrayBuffer: async () => new Uint8Array(file).buffer };
  }) as never;
};
const pdf = async (locale: SupportedLocale) => {
  mockDrawn.length = 0;
  await exportMonthlyReportToPDF(REPORT, locale, translator(locale), translator(locale));
  return mockDrawn.map(plain);
};
const csv = async (
  locale: SupportedLocale,
  transactions: Parameters<typeof exportTransactionsToCSV>[0] = TRANSACTIONS
) => {
  let blob: Blob | undefined;
  URL.createObjectURL = (b) => ((blob = b as Blob), 'blob:x');
  URL.revokeObjectURL = () => undefined;
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await exportTransactionsToCSV(transactions, undefined, 'EUR', locale, translator(locale));
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob!);
  });
  return plain(text).split('\r\n');
};

beforeEach(() => {
  jest.clearAllMocks();
  serveFonts();
});

test('PDF in Bulgarian: every word drawn', async () => {
  expect(await pdf('bg')).toEqual([
    'Smart Budget',
    'Месечен финансов отчет: декември 2026',
    'Обобщение',
    'Показател',
    'Сума',
    'Общо приходи',
    '2500,00 €',
    'Общо разходи',
    '1300,40 €',
    'Салдо',
    '1199,60 €',
    'Валути: EUR, USD. Сумите в други валути са преизчислени в EUR по курса от деня, в който са въведени.',
    'Разходи по категории',
    'Категория',
    'Сума',
    'Дял',
    'Храна',
    '975,30 €',
    '75,0%',
    'Транспорт',
    '325,10 €',
    '25,0%',
    '5-те най-големи разхода',
    'Дата',
    'Категория',
    'Сума',
    'Бележки',
    '1.12.2026 г.',
    'Храна',
    '120,50 €',
    'Пазар за празниците',
    '11.12.2026 г.',
    'Транспорт',
    '60,00 €',
    '-',
  ]);
});

test('PDF in English: every word drawn', async () => {
  expect(await pdf('en')).toEqual([
    'Smart Budget',
    'Monthly Financial Report - December 2026',
    'Financial Summary',
    'Metric',
    'Amount',
    'Total Income',
    '€2,500.00',
    'Total Expenses',
    '€1,300.40',
    'Net Balance',
    '€1,199.60',
    'Currencies: EUR, USD. Amounts in other currencies are converted to EUR at the rate of the day they were entered.',
    'Spending by Category',
    'Category',
    'Amount',
    'Percentage',
    'Храна',
    '€975.30',
    '75.0%',
    'Транспорт',
    '€325.10',
    '25.0%',
    'Top 5 Expenses',
    'Date',
    'Category',
    'Amount',
    'Notes',
    'Dec 1, 2026',
    'Храна',
    '€120.50',
    'Пазар за празниците',
    'Dec 11, 2026',
    'Транспорт',
    '€60.00',
    '-',
  ]);
});

test('CSV in Bulgarian', async () => {
  expect(await csv('bg')).toEqual([
    'Дата,Тип,Категория,Сума,Валута,Обменен курс,Преизчислена сума,Бележки,Записана на',
    '2026-12-01,разход,Храна,"12,50 щ.д.",USD,"0,9215","11,52 €","Кафе, вода",2026-12-01 10:30:00',
    '2026-12-11,приход,Неизвестна категория,"2500,00 €",EUR,,"2500,00 €",,2026-12-11 09:00:00',
  ]);
});

test('CSV in English', async () => {
  expect(await csv('en')).toEqual([
    'Date,Type,Category,Amount,Currency,Exchange Rate,Converted Amount,Notes,Created At',
    '2026-12-01,expense,Храна,$12.50,USD,0.9215,€11.52,"Кафе, вода",2026-12-01 10:30:00',
    '2026-12-11,income,Unknown,"€2,500.00",EUR,,"€2,500.00",,2026-12-11 09:00:00',
  ]);
});

test('without the Cyrillic font there is an error, not an unreadable report', async () => {
  serveFonts(false);
  await expect(pdf('bg')).rejects.toThrow('Failed to generate PDF report');
  expect(mockSave).not.toHaveBeenCalled();
});

test('west of Greenwich the days and the month stay the ones that were saved', async () => {
  // Jest gives a test a copy of process.env, and only the real one moves the clock.
  const env = runInThisContext('process.env') as NodeJS.ProcessEnv;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const offset = new Date(2026, 11, 1).getTimezoneOffset();
  env.TZ = 'America/New_York';
  try {
    expect(new Date('2026-12-01').getDate()).toBe(30); // CONTROL: the clock did move
    expect(await pdf('en')).toEqual(
      expect.arrayContaining(['Monthly Financial Report - December 2026', 'Dec 1, 2026'])
    );
    expect((await csv('en'))[1]).toMatch(/^2026-12-01,/);
  } finally {
    // By name: deleting TZ does NOT move the clock back, and the next test file in
    // this worker would run in New York (it did, 2026-12-11).
    env.TZ = timeZone;
  }
  expect(new Date(2026, 11, 1).getTimezoneOffset()).toBe(offset);
});

test('the categories of a file are named as on the screens, two equal names included', async () => {
  const names = async (locale: SupportedLocale) => {
    const category = { color: '#f00', type: 'expense' as const };
    const rows = [
      { ...category, id: 'c', name: asStoredName('Храна'), isOwn: true },
      {
        ...category,
        id: 'd',
        name: asStoredName('Dining'),
        system_key: 'dining' as const,
        isOwn: true,
      },
      {
        ...category,
        id: 'e',
        name: asStoredName('Dining'),
        system_key: 'dining' as const,
        isOwn: false,
      },
    ].map((c) => ({ ...TRANSACTIONS[0]!, notes: null, category: c }));
    return (await csv(locale, rows)).slice(1).map((line) => line.split(',')[2]);
  };
  expect(await names('bg')).toEqual(['Храна', 'Храна (стандартна)', 'Храна (обща)']);
  expect(await names('en')).toEqual(['Храна', 'Dining', 'Dining (shared)']);
});
