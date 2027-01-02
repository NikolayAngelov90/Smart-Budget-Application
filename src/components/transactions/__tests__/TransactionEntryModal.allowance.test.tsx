/**
 * Tagging an expense to the allowance (13.6), and what happens when the browser's saved copy is a
 * former household's (2027-01-02): the server refuses it, the form reads it again, and the next try
 * sends the current one.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import TransactionEntryModal from '../TransactionEntryModal';

const t = (key: string) => key;
jest.mock('next-intl', () => ({ useTranslations: () => t, useLocale: () => 'en' }));
jest.mock('@/lib/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => ({ isOnline: true }) }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));
jest.mock('@/lib/config/currencies', () => ({
  getEnabledCurrencies: () => [{ code: 'EUR', symbol: '€' }],
}));
jest.mock('@/lib/utils/haptic', () => ({ triggerHaptic: jest.fn() }));
jest.mock('@/components/categories/CategoryMenu', () => ({ CategoryMenu: () => null }));
jest.mock('@chakra-ui/react', () => {
  const actual = jest.requireActual('@chakra-ui/react');
  return { ...actual, useBreakpointValue: () => false };
});

const CATEGORY = { id: 'c1', name: 'Groceries', color: '#C4593A', type: 'expense', usage_count: 9 };
const CATEGORIES = { data: [CATEGORY], recent: [CATEGORY] };

it('a refused tag: the allowance is read again, and the next try sends the current one', async () => {
  let current = 'former';
  const sent: unknown[] = [];
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const answer = (ok: boolean, body: unknown) => ({
      ok,
      status: ok ? 200 : 400,
      headers: { get: () => 'application/json' },
      json: async () => body,
    });
    if (url === '/api/allowance') return answer(true, { data: { allowance: { id: current } } });
    if (init?.method === 'POST') {
      sent.push(JSON.parse(String(init.body)).allowance_id);
      current = 'mine'; // they moved; the form does not know yet
      return answer(false, { error: { message: 'Invalid allowance' } });
    }
    return answer(true, CATEGORIES);
  }) as never;
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ChakraProvider>
        <TransactionEntryModal isOpen onClose={jest.fn()} onSuccess={jest.fn()} />
      </ChakraProvider>
    </SWRConfig>
  );
  fireEvent.click(await screen.findByRole('button', { name: /Groceries/ }));
  const amount = screen.getByLabelText(/amount/i);
  fireEvent.change(amount, { target: { value: '5' } });
  fireEvent.blur(amount);
  fireEvent.click(await screen.findByRole('checkbox'));
  const save = () => screen.getByRole('button', { name: 'add' });
  for (const expected of [['former'], ['former', 'mine']]) {
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await waitFor(() => expect(sent).toEqual(expected));
    await waitFor(() => expect(save()).toBeEnabled());
  }
});
