/**
 * Currencies step 5: the service around change_base_currency(). What the database
 * does is proven on the real one (currency-change.rls.test.ts); this proves what is
 * asked of it, and which failures are a refusal (T4) and which are not.
 */
const mockRpc = jest.fn();
const mockFetchEcbRates = jest.fn();
const mockReadBase = jest.fn();
const mockConvertPending = jest.fn();
jest.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ rpc: mockRpc }) }));
jest.mock('@/lib/services/ecbRates', () => ({
  fetchEcbRates: (...args: unknown[]) => mockFetchEcbRates(...args),
}));
jest.mock('@/lib/services/preferredCurrency', () => ({
  readBaseCurrency: (...args: unknown[]) => mockReadBase(...args),
}));
jest.mock('@/lib/services/transactionConversion', () => ({
  convertPendingTransactions: (...args: unknown[]) => mockConvertPending(...args),
}));

import { changeBaseCurrency, CurrencyChangeRefusedError } from '@/lib/services/currencyChange';

const ok = { data: { changed: true }, error: null };
const run = () => changeBaseCurrency('u1', 'USD', '2026-12-19');
const changed = () => mockRpc.mock.calls.some(([name]) => name === 'change_base_currency');

beforeEach(() => {
  jest.resetAllMocks();
  mockReadBase.mockResolvedValue('EUR');
  mockRpc.mockResolvedValueOnce({ data: ['EUR', 'GBP'], error: null }).mockResolvedValueOnce(ok);
  mockFetchEcbRates.mockImplementation(async (from: string, _day: string, [to]: string[]) =>
    from === 'EUR'
      ? new Map([[to, { rate: 1.07, rateDate: '2026-12-18' }]])
      : new Map([[to, { rate: 1.3, rateDate: '2026-12-17' }]])
  );
});

test("asks for today's rate from each needed currency, and hands them over with their dates", async () => {
  await run();
  expect(mockFetchEcbRates.mock.calls).toEqual([
    ['EUR', '2026-12-19', ['USD']],
    ['GBP', '2026-12-19', ['USD']],
  ]);
  expect(mockRpc).toHaveBeenLastCalledWith('change_base_currency', {
    p_user: 'u1',
    p_to: 'USD',
    p_rates: {
      EUR: { rate: 1.07, date: '2026-12-18' },
      GBP: { rate: 1.3, date: '2026-12-17' },
    },
  });
});

test('pending rows get their entry-day rate before the change asks what it needs', async () => {
  await run();
  expect(mockConvertPending).toHaveBeenCalledWith(expect.anything(), { userId: 'u1' });
  expect(mockConvertPending.mock.invocationCallOrder[0]).toBeLessThan(
    mockRpc.mock.invocationCallOrder[0]!
  );
});

test('MUST-FIND: one missing rate refuses, and the change is never asked for', async () => {
  mockFetchEcbRates.mockImplementation(async (from: string, _day: string, [to]: string[]) =>
    from === 'EUR' ? new Map([[to, { rate: 1.07, rateDate: '2026-12-18' }]]) : null
  );
  await expect(run()).rejects.toBeInstanceOf(CurrencyChangeRefusedError);
  expect(changed()).toBe(false);
});

test("the database's own refusal is a refusal too", async () => {
  mockRpc.mockReset();
  mockRpc.mockResolvedValueOnce({ data: ['EUR'], error: null }).mockResolvedValueOnce({
    data: null,
    error: { message: 'CURRENCY_RATE_REQUIRED: CHF to USD' },
  });
  await expect(run()).rejects.toBeInstanceOf(CurrencyChangeRefusedError);
});

test.each([
  ['asking what is needed', [{ data: null, error: { message: 'down' } }]],
  [
    'changing',
    [
      { data: [], error: null },
      { data: null, error: { message: 'down' } },
    ],
  ],
])('a database failure while %s is an error, not a refusal', async (_name, answers) => {
  mockRpc.mockReset();
  answers.forEach((answer) => mockRpc.mockResolvedValueOnce(answer));
  const error = await run().catch((e) => e);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(CurrencyChangeRefusedError);
});

test('already the base currency: nothing is asked for at all', async () => {
  mockReadBase.mockResolvedValue('USD');
  await run();
  expect(mockRpc).not.toHaveBeenCalled();
  expect(mockFetchEcbRates).not.toHaveBeenCalled();
});
