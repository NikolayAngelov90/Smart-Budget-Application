/**
 * Currencies step 5, as the person meets it: choosing another base currency asks
 * first (T3), shows it as changed only when it is, and says why when it is not
 * (T4). The real section and the real hook, in the real Bulgarian texts; only the
 * network, the toast and SWR's cache are replaced.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import bg from '../../../../../messages/bg.json';

const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));
const mockMutate = jest.fn().mockResolvedValue(undefined);
jest.mock('swr', () => ({
  __esModule: true,
  default: () => ({ data: null }),
  useSWRConfig: () => ({ mutate: mockMutate, cache: new Map() }),
}));
jest.mock('@/hooks/useUserProfile', () => ({
  PROFILE_KEY: '/api/user/profile',
  refreshProfile: jest.fn(),
}));
jest.mock('@/components/settings/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));
jest.mock('next-intl', () => {
  const messages = jest.requireActual('../../../../../messages/bg.json');
  return {
    useLocale: () => 'bg',
    useTranslations:
      (namespace: string) =>
      (key: string, values: Record<string, string> = {}) =>
        Object.entries(values).reduce(
          (text, [name, value]) => text.replace(`{${name}}`, value),
          messages[namespace][key] as string
        ),
  };
});

import { PreferencesSection } from '@/components/settings/sections/PreferencesSection';

const profile = (currency: string) => ({
  id: 'u1',
  display_name: 'Test',
  preferences: { currency_format: currency, date_format: 'DD/MM/YYYY' },
});
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  headers: new Map([['content-type', 'application/json']]),
  json: async () => body,
  text: async () => JSON.stringify(body),
});
let putAnswer: () => Promise<unknown>;
const puts = () =>
  (global.fetch as jest.Mock).mock.calls.filter(([, init]) => init?.method === 'PUT');

const T3 = bg.settings.currencyChangeConfirm.replace('{currency}', 'USD');
// The dialog's title repeats the label, hence the element.
const picker = () =>
  screen.getByLabelText('Основна валута', { selector: 'select' }) as HTMLSelectElement;
const choose = async (currency: string) => {
  render(<PreferencesSection />, { wrapper: ChakraProvider });
  await waitFor(() => expect(picker()).toBeInTheDocument());
  fireEvent.change(picker(), { target: { value: currency } });
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  putAnswer = async () => answer(200, { data: profile('USD') });
  global.fetch = jest.fn((_url: string, init?: RequestInit) =>
    init?.method === 'PUT' ? putAnswer() : Promise.resolve(answer(200, { data: profile('EUR') }))
  ) as never;
});

test('MUST-FIND: choosing a currency asks first (T3), and changes nothing by itself', async () => {
  await choose('USD');
  expect(await screen.findByText(T3)).toBeInTheDocument();
  expect(puts()).toHaveLength(0);
  expect(picker().value).toBe('EUR');

  fireEvent.click(screen.getByText(bg.common.cancel));
  await waitFor(() => expect(screen.queryByText(T3)).not.toBeInTheDocument());
  expect(puts()).toHaveLength(0);
  expect(picker().value).toBe('EUR');
});

test('confirmed: sent once, shown as changed, and every cached answer is dropped', async () => {
  await choose('USD');
  fireEvent.click(await screen.findByText(bg.common.confirm));
  await waitFor(() => expect(picker().value).toBe('USD'));
  expect(puts()).toHaveLength(1);
  expect(JSON.parse(puts()[0]![1].body)).toEqual({ preferences: { currency_format: 'USD' } });
  const dropAll = mockMutate.mock.calls.find(([key]) => typeof key === 'function');
  expect(dropAll![0]('/api/any/cached/key')).toBe(true);
  expect(dropAll!.slice(1)).toEqual([undefined, { revalidate: true }]);
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
});

test('MUST-FIND: refused with no rates: T4, and the control still shows the old currency', async () => {
  putAnswer = async () =>
    answer(503, { error: { message: 'no rate', code: 'CURRENCY_RATES_UNAVAILABLE' } });
  await choose('USD');
  fireEvent.click(await screen.findByText(bg.common.confirm));
  await waitFor(() =>
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: bg.settings.currencyChangeRefused, status: 'error' })
    )
  );
  expect(picker().value).toBe('EUR');
  expect(mockMutate.mock.calls.some(([key]) => typeof key === 'function')).toBe(false);
});

test('any other failure does not claim the rates were missing', async () => {
  putAnswer = async () => answer(500, { error: { message: 'boom' } });
  await choose('USD');
  fireEvent.click(await screen.findByText(bg.common.confirm));
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
  expect(mockToast.mock.calls[0]![0].title).toBe(bg.settings.preferencesUpdateFailed);
});
