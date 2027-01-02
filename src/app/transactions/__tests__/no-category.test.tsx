/**
 * The transactions page and the home page's last three for a person with an expense whose
 * category they can no longer read (lib/categories/noCategory.ts), in Bulgarian, through the
 * real next-intl. On main both pages fell over: the whole page was the error screen.
 *
 * Undo is here too: it sent the transaction to be created a second time although nothing had
 * been deleted yet, without a category, and told the person that restoring failed. Now it only
 * stops the delete.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import { useSearchParams } from 'next/navigation';
import bg from '../../../../messages/bg.json';
import { RecentTransactions } from '@/components/dashboard/RecentTransactions';
import TransactionEntryModal from '@/components/transactions/TransactionEntryModal';
import { buildDrillDownQuery } from '@/components/dashboard/CategorySpendingChart';
import TransactionsPage from '../page';

jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
jest.mock('next/navigation', () => ({
  useSearchParams: jest.fn(),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/lib/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: jest.fn() }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({
    preferences: { currency_format: 'EUR', date_format: 'DD/MM/YYYY' },
  }),
}));
jest.mock('@/lib/supabase/client', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  return { createClient: () => ({ channel: () => channel, removeChannel: jest.fn() }) };
});
// Desktop: the edit form is a dialog, not a bottom sheet.
// The toasts are real; which one the page closes by itself is noted.
const mockClosed = jest.fn();
jest.mock('@chakra-ui/react', () => {
  const actual = jest.requireActual('@chakra-ui/react');
  return {
    ...actual,
    useBreakpointValue: () => false,
    useToast: () => {
      const toast = actual.useToast(); // the same one on every render
      const { close } = toast;
      if (!close.isNoted)
        toast.close = Object.assign((id: string) => (mockClosed(id), close(id)), {
          isNoted: true,
        });
      return toast;
    },
  };
});

const OWN = { id: 'own', name: 'Кафе', color: '#48BB78', type: 'expense', isOwn: true };
const row = (id: string, amount: number, category: object | null, category_id: string) => ({
  id,
  amount,
  category,
  category_id,
  type: 'expense',
  date: '2026-12-30',
  notes: null,
  currency: 'EUR',
  base_amount: amount,
  base_currency: 'EUR',
  base_rate: 1,
  exchange_rate: null,
  created_at: '2026-12-30T10:00:00Z',
});
const LOST = row('t-lost', 300, null, 'somebody-elses');

let rows: ReturnType<typeof row>[];
let calls: { url: string; method: string; body?: unknown }[];
let search = '';
beforeEach(() => {
  rows = [LOST, row('t-own', 40, OWN, 'own')];
  calls = [];
  search = '';
  (useSearchParams as jest.Mock).mockImplementation(() => new URLSearchParams(search));
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body && JSON.parse(String(init.body)) });
    const answer = (data: unknown[]) => ({ data, count: data.length, limit: 100, offset: 0 });
    const of = () => {
      if (url.startsWith('/api/categories')) return { data: [OWN], recent: [], count: 1 };
      if (!url.startsWith('/api/transactions')) return {};
      if (method === 'DELETE') rows = rows.filter((r) => !url.endsWith(r.id));
      const { category_id } = (calls.at(-1)!.body ?? {}) as { category_id?: string };
      if (method === 'PUT' && category_id === 'own')
        rows = rows.map((r) => (url.endsWith(r.id) ? { ...r, category: OWN, category_id } : r));
      if (method !== 'GET') return { data: {} };
      return answer(url.includes('category=none') ? rows.filter((r) => !r.category) : rows);
    };
    const body = of();
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    };
  }) as unknown as typeof fetch;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.useRealTimers());

const show = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="bg" messages={bg}>
      <ChakraProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>
      </ChakraProvider>
    </NextIntlClientProvider>
  );
const plain = (el: HTMLElement) => (el.textContent ?? '').replace(/\s/g, ' ');
const NAME = 'Без категория';
/** The list's badge: a <p>. The filter's choice with the same words is an <option>. */
const inList = () => screen.queryAllByText(NAME, { selector: 'p' });

test('the home page shows it as „Без категория“, with its amount', async () => {
  const { container } = show(<RecentTransactions />);
  await screen.findByText(NAME);
  expect(plain(container)).toContain('300,00');
  expect(plain(container)).toContain('Кафе');
});

test('the transactions page shows it, and the filter offers it', async () => {
  const { container } = show(<TransactionsPage />);
  await waitFor(() => expect(inList()).toHaveLength(1));
  expect(plain(container)).toContain('300,00');
  const option = await screen.findByRole('option', { name: NAME, hidden: true });
  fireEvent.change(option.closest('select')!, { target: { value: 'none' } });
  await waitFor(() => expect(screen.queryByText('Кафе', { selector: 'p' })).toBeNull());
  expect(inList()).toHaveLength(1);
});

test('the filter does not offer it to a person who has none', async () => {
  rows = rows.slice(1);
  show(<TransactionsPage />);
  await screen.findByText('Кафе', { selector: 'p' });
  await waitFor(() => expect(calls.some((c) => c.url.includes('category=none'))).toBe(true));
  await act(async () => undefined);
  expect(screen.queryByText(NAME)).toBeNull();
});

test('opened from a chart for those expenses, the page says which it shows', async () => {
  search = 'category=none&month=2026-12';
  show(<TransactionsPage />);
  // The badge above the list, and the row
  await waitFor(() => expect(screen.getAllByText(NAME).length).toBeGreaterThanOrEqual(3));
  const list = calls.filter((c) => c.url.includes('offset='));
  expect(list.at(-1)!.url).toContain('category=none');
});

test('the edit form: names it, keeps its category on save, and another can be chosen', async () => {
  show(<TransactionsPage />);
  await waitFor(() => expect(inList()).toHaveLength(1));
  fireEvent.click(
    screen.getAllByRole('button', { name: bg.transactions.editTransactionAriaLabel })[0]!
  );
  const dialog = await screen.findByRole('dialog');
  // The field says what is chosen, not "choose a category"
  expect(await within(dialog).findByText(NAME)).toBeTruthy();
  const save = within(dialog).getByRole('button', { name: bg.common.save });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  const put = () => calls.filter((c) => c.method === 'PUT');
  await waitFor(() => expect(put()).toHaveLength(1));
  expect(put()[0]!.body).toMatchObject({ amount: 300, category_id: 'somebody-elses' });
});

test('the edit form: an own category instead', async () => {
  show(<TransactionsPage />);
  await waitFor(() => expect(inList()).toHaveLength(1));
  fireEvent.click(
    screen.getAllByRole('button', { name: bg.transactions.editTransactionAriaLabel })[0]!
  );
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText(NAME);
  fireEvent.click(within(dialog).getAllByText('Кафе')[0]!);
  await waitFor(() => expect(within(dialog).queryByText(NAME)).toBeNull());
  const save = within(dialog).getByRole('button', { name: bg.common.save });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ category_id: 'own' });
  // It was the only one, so the filter no longer offers the choice
  await waitFor(() => expect(screen.queryByText(NAME)).toBeNull());
});

test('the edit form: another type empties the field, the stored one brings it back', async () => {
  show(<TransactionsPage />);
  await waitFor(() => expect(inList()).toHaveLength(1));
  fireEvent.click(
    screen.getAllByRole('button', { name: bg.transactions.editTransactionAriaLabel })[0]!
  );
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText(NAME);
  const press = (name: string) =>
    act(async () => void fireEvent.click(within(dialog).getByRole('button', { name })));
  await press(bg.transactions.expense);
  expect(within(dialog).getByText(NAME)).toBeTruthy();
  await press(bg.transactions.income);
  expect(within(dialog).queryByText(NAME)).toBeNull();
  await press(bg.transactions.expense);
  expect(within(dialog).getByText(NAME)).toBeTruthy();
  const save = within(dialog).getByRole('button', { name: bg.common.save });
  await waitFor(() => expect(save).toBeEnabled());
});

test('a new transaction never says „Без категория“', async () => {
  show(<TransactionEntryModal isOpen onClose={jest.fn()} />);
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findAllByText('Кафе');
  expect(within(dialog).queryByText(NAME)).toBeNull();
});

test('a link with the id of a category that is now hidden: the page says what it shows', async () => {
  search = 'category=somebody-elses&month=2026-12';
  rows = [LOST];
  show(<TransactionsPage />);
  await waitFor(() => expect(screen.getAllByText(NAME).length).toBeGreaterThanOrEqual(3));
  const list = calls.filter((c) => c.url.includes('offset='));
  expect(list.at(-1)!.url).toContain('category=none');
});

test('a link from a chart of expenses lists only expenses', async () => {
  search = buildDrillDownQuery('none', { month: '2026-12' });
  show(<TransactionsPage />);
  await waitFor(() => expect(inList().length).toBeGreaterThan(0));
  const list = calls.filter((c) => c.url.includes('offset='));
  expect(list.at(-1)!.url).toMatch(/category=none&type=expense/);
});

describe('delete and Undo', () => {
  async function deleteRow(nth: number) {
    show(<TransactionsPage />);
    await waitFor(() => expect(inList()).toHaveLength(1));
    fireEvent.click(
      screen.getAllByRole('button', { name: bg.transactions.deleteTransactionAriaLabel })[nth]!
    );
    const ask = await screen.findByRole('alertdialog');
    jest.useFakeTimers();
    await act(async () => {
      fireEvent.click(within(ask).getByRole('button', { name: /^Изтри/ }));
    });
    await screen.findByText(bg.transactions.deletedSuccess);
  }
  const sent = () => calls.filter((c) => c.method !== 'GET').map((c) => c.method);

  test('Undo in time: nothing is sent, and the row is back', async () => {
    await deleteRow(0);
    expect(inList()).toHaveLength(0);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: bg.transactions.undo }));
    });
    await waitFor(() => expect(inList()).toHaveLength(1));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    expect(sent()).toEqual([]);
    expect(screen.queryByText(bg.transactions.failedToRestore)).toBeNull();
  });

  test('no Undo: it is deleted after 5 seconds', async () => {
    await deleteRow(0);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    expect(sent()).toEqual(['DELETE']);
  });

  // A pointer holds a toast open. jsdom cannot show that: no-category-look.mjs does.
  test('the toast is closed when the delete is sent, whatever holds it open', async () => {
    mockClosed.mockClear();
    await deleteRow(0);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4990);
    });
    expect(mockClosed).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(mockClosed).toHaveBeenCalledTimes(1);
    expect(mockClosed).toHaveBeenCalledWith(expect.anything());
    expect(sent()).toEqual(['DELETE']);
  });

  test('a tap on Undo while the toast goes away does nothing, and claims nothing', async () => {
    await deleteRow(0);
    const undo = screen.getByRole('button', { name: bg.transactions.undo });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5001);
      fireEvent.click(undo);
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(sent()).toEqual(['DELETE']);
    expect(screen.queryByText(bg.transactions.transactionRestored)).toBeNull();
  });

  test('the last one is deleted: the filter no longer offers the choice', async () => {
    await deleteRow(0);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    await waitFor(() => expect(screen.queryByText(NAME)).toBeNull());
  });
});
