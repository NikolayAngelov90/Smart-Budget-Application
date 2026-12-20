/**
 * Currencies step 6: a subscription's price, in the base currency, at the person's own
 * newest stored rate. No other rate, and no guess when there is none.
 */
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { newestStoredRates, subscriptionsInBase } from '@/lib/money/storedRates';

const client = (transactions: unknown) =>
  createSupabaseMock({ tables: { transactions: transactions as never } });

test('one read per other currency, the newest stored conversion into the base', async () => {
  const db = client([
    { data: { base_rate: 0.92421 }, error: null },
    { data: null, error: null },
  ]);
  const rates = await newestStoredRates(db.client, 'u1', 'EUR', ['EUR', 'USD', 'USD', 'GBP']);
  expect([...rates]).toEqual([
    ['EUR', 1],
    ['USD', 0.92421],
  ]);
  expect(db.allCallsTo('transactions', 'eq')).toEqual([
    ['user_id', 'u1'],
    ['currency', 'USD'],
    ['base_currency', 'EUR'],
    ['user_id', 'u1'],
    ['currency', 'GBP'],
    ['base_currency', 'EUR'],
  ]);
  expect(db.allCallsTo('transactions', 'order')[0]).toEqual([
    'base_rate_date',
    { ascending: false },
  ]);
});

test('a failed read is an error, not "no rate"', async () => {
  const db = client({ data: null, error: { message: 'down' } });
  await expect(newestStoredRates(db.client, 'u1', 'EUR', ['USD'])).rejects.toThrow('down');
});

test('MUST-FIND: one without a rate is in no total, and counted', () => {
  expect(
    subscriptionsInBase(
      [
        { id: 'a', estimated_amount: 10, currency: 'USD' },
        { id: 'b', estimated_amount: 5, currency: 'GBP' },
        { id: 'c', estimated_amount: 3, currency: 'EUR' },
      ],
      new Map([
        ['EUR', 1],
        ['USD', 0.92421],
      ])
    )
  ).toEqual({
    converted: [
      { id: 'a', estimated_amount: 9.24, currency: 'USD' },
      { id: 'c', estimated_amount: 3, currency: 'EUR' },
    ],
    pendingCount: 1,
  });
});
