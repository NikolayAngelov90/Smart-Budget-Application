/**
 * Currencies step 4: the settings screen's two exports hand over the STORED base
 * amounts, in the person's base currency.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';

const mockPdf = jest.fn().mockResolvedValue(undefined);
const mockCsv = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/services/exportService', () => ({
  exportMonthlyReportToPDF: (...args: unknown[]) => mockPdf(...args),
  exportTransactionsToCSV: (...args: unknown[]) => mockCsv(...args),
}));
jest.mock('@/lib/hooks/useSettingsProfile', () => ({
  useSettingsProfile: () => ({ status: 'ready', reload: jest.fn(), currencyFormat: 'USD' }),
}));
jest.mock('@/components/settings/SettingsSectionGate', () => ({
  SettingsSectionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/shared/SyncStatusIndicator', () => ({ SyncStatusIndicator: () => null }));
jest.mock('@/i18n/useAppLocale', () => ({ useAppLocale: () => 'en' }));
jest.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
  useLocale: () => 'en',
}));

import { DataSection } from '../DataSection';

const ROWS = [
  {
    id: '1',
    amount: 100,
    type: 'expense',
    date: '2026-12-01',
    notes: null,
    currency: 'EUR',
    exchange_rate: 2,
    conversion_status: 'converted',
    base_currency: 'USD',
    base_rate: 1.08,
    base_amount: 108,
    created_at: '2026-12-01T10:00:00Z',
    category: { id: 'c', name: 'Food', color: '#f00', type: 'expense' },
  },
  {
    id: '2',
    amount: 7,
    type: 'expense',
    date: '2026-12-02',
    notes: null,
    currency: 'EUR',
    conversion_status: 'pending',
    base_currency: null,
    base_amount: null,
    created_at: '2026-12-02T10:00:00Z',
    category: null,
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ data: ROWS }) });
});

const renderSection = () => render(<DataSection />, { wrapper: ChakraProvider });

test('the PDF gets the stored amounts, the currencies and the pending count', async () => {
  renderSection();
  fireEvent.click(screen.getByText('settings.exportMonthlyReport'));
  await waitFor(() => expect(mockPdf).toHaveBeenCalledTimes(1));

  const [report, locale, t, tCommon] = mockPdf.mock.calls[0]!;
  expect(report).toMatchObject({
    baseCurrency: 'USD',
    currencies: ['EUR'],
    pendingCount: 1,
    summary: { totalIncome: 0, totalExpenses: 108, netBalance: -108 },
    categories: [{ name: 'Food', amount: 108, percentage: 100 }],
    topTransactions: [{ category: 'Food', amount: 108 }],
  });
  expect(locale).toBe('en');
  // Each translator in its own namespace: T7 is in exports, T10 in common.
  expect([t('x'), tCommon('x')]).toEqual(['exports.x', 'common.x']);
});

test('the CSV is asked for in the base currency', async () => {
  renderSection();
  fireEvent.click(screen.getByText('settings.exportAllTransactions'));
  await waitFor(() => expect(mockCsv).toHaveBeenCalledTimes(1));
  expect(mockCsv.mock.calls[0]!.slice(0, 4)).toEqual([ROWS, undefined, 'USD', 'en']);
});
