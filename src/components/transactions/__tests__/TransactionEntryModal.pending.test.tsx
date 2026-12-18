/**
 * The entry form when the saved row is still waiting for an ECB rate (Niki,
 * 2026-12-17, T5): the transaction is saved, never refused, and the person is
 * told it will be recalculated, not shown a plain "saved" that implies it already
 * counts in their totals. The form never sends a rate: the server owns it.
 *
 * Harness from TransactionEntryModal.amount.test.tsx: edit mode, form submitted
 * directly (see that file for why). Only useToast is replaced, by a recorder.
 */
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import TransactionEntryModal from '../TransactionEntryModal';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}));
jest.mock('@/lib/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => ({ isOnline: true }) }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));
jest.mock('@/lib/config/currencies', () => ({
  getEnabledCurrencies: () => [
    { code: 'EUR', symbol: '€' },
    { code: 'USD', symbol: '$' },
  ],
}));
jest.mock('@/lib/utils/haptic', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/components/categories/CategoryMenu', () => ({
  CategoryMenu: () => <div data-testid="category-menu" />,
}));
const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => {
  const actual = jest.requireActual('@chakra-ui/react');
  return { ...actual, useBreakpointValue: () => false, useToast: () => mockToast };
});

const CATEGORIES = [
  { id: 'c1', name: 'Groceries', color: '#C4593A', type: 'expense', usage_count: 9 },
];
const CATEGORIES_RESPONSE = { data: CATEGORIES, recent: [CATEGORIES[0]] };
const RATES_RESPONSE = { base: 'USD', date: '2026-12-16', rates: { EUR: 0.93 } };
const EXISTING = {
  id: 't1',
  user_id: 'u1',
  category_id: 'c1',
  amount: 10,
  type: 'expense' as const,
  date: '2026-12-17',
  notes: null,
  currency: 'USD',
  exchange_rate: null,
};

let calls: Array<{ url: string; init?: RequestInit }>;
const serve = (conversion: 'pending' | 'converted') => {
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const u = String(url);
    const body = u.startsWith('/api/categories')
      ? CATEGORIES_RESPONSE
      : u.startsWith('/api/exchange-rates')
        ? RATES_RESPONSE
        : { data: { id: 't1', conversion_status: conversion } };
    return Promise.resolve({
      ok: true,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve(body),
    });
  }) as unknown as typeof fetch;
};

beforeEach(() => {
  jest.clearAllMocks();
  calls = [];
});

async function editAndSave() {
  render(
    <ChakraProvider>
      <TransactionEntryModal
        isOpen
        mode="edit"
        transaction={EXISTING as never}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    </ChakraProvider>
  );
  await waitFor(() =>
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('10.00')
  );
  const form = document.querySelector('form');
  if (!form) throw new Error('no form element');
  fireEvent.submit(form);
  await waitFor(() => expect(calls.some((c) => c.init?.method === 'PUT')).toBe(true), {
    timeout: 4000,
  });
  return JSON.parse(String(calls.find((c) => c.init?.method === 'PUT')!.init!.body));
}

describe('TransactionEntryModal: a saved row still waiting for its rate', () => {
  it('says it was saved and will be recalculated (T5), with the currencies', async () => {
    serve('pending');
    await editAndSave();
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'savedPendingConversion {"currency":"USD","base":"EUR"}',
          status: 'info',
        })
      )
    );
    expect(mockToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'updatedSuccess' })
    );
  });

  it('never sends a rate: the server works it out', async () => {
    serve('converted');
    const body = await editAndSave();
    expect(body.currency).toBe('USD');
    expect(body).not.toHaveProperty('exchange_rate');
  });

  it('CONTROL: a converted row gets the plain success message', async () => {
    serve('converted');
    await editAndSave();
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'updatedSuccess', status: 'success' })
      )
    );
  });
});
