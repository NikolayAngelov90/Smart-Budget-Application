/**
 * @jest-environment node
 *
 * transactionConversion, unit level: every branch, with the shared Supabase mock
 * and ecbRates replaced. The real database path (triggers, CHECKs, the real POST
 * route) is proven on the local stack in currency-save-path.rls.test.ts.
 */
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { fetchEcbRates } from '@/lib/services/ecbRates';
import { logger } from '@/lib/utils/logger';

jest.mock('@/lib/services/ecbRates', () => ({ fetchEcbRates: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
const mockServiceClient = jest.fn();
jest.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => mockServiceClient(),
}));

/* eslint-disable import/first */
import { convertAfterWrite, convertPendingTransactions } from '../transactionConversion';
/* eslint-enable import/first */

const mockRates = fetchEcbRates as jest.Mock;
const rate = (r: number, d = '2026-12-11') => ({ rate: r, rateDate: d });

const pending = (over: Record<string, unknown> = {}) => ({
  id: 't-1',
  user_id: 'u-eur',
  currency: 'USD',
  entry_base_currency: 'EUR',
  household_id: null,
  created_at: '2026-12-12T10:00:00Z',
  conversion_status: 'pending',
  ...over,
});
const profile = (id: string, cur?: string) => ({
  id,
  preferences: cur ? { currency_format: cur } : {},
});

beforeEach(() => jest.clearAllMocks());

describe('convertPendingTransactions', () => {
  it('nothing pending: nothing asked of the ECB', async () => {
    const db = createSupabaseMock({ tables: { transactions: { data: [], error: null } } });
    expect(await convertPendingTransactions(db.client)).toEqual({
      considered: 0,
      converted: 0,
      stillPending: 0,
    });
    expect(mockRates).not.toHaveBeenCalled();
    // Only rows that wait: for their base amount, or for their household amount alone.
    expect(db.callsTo('transactions', 'or')).toEqual([
      ['conversion_status.eq.pending,and(household_id.not.is.null,household_amount.is.null)'],
    ]);
  });

  it('scoped to one person when asked', async () => {
    const db = createSupabaseMock({ tables: { transactions: { data: [], error: null } } });
    await convertPendingTransactions(db.client, { userId: 'u-eur', limit: 5 });
    expect(db.callsTo('transactions', 'eq')).toContainEqual(['user_id', 'u-eur']);
    expect(db.callsTo('transactions', 'limit')).toContainEqual([5]);
  });

  it('converts at the ENTRY DAY rate, into the entry base and the current base, dated by the ECB', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: [
          { data: [pending()], error: null },
          { data: null, error: null },
        ],
        user_profiles: { data: [profile('u-eur', 'EUR')], error: null },
      },
    });
    mockRates.mockResolvedValue(new Map([['EUR', rate(0.92421)]]));

    expect(await convertPendingTransactions(db.client)).toEqual({
      considered: 1,
      converted: 1,
      stillPending: 0,
    });
    expect(mockRates).toHaveBeenCalledWith('USD', '2026-12-12', ['EUR']);
    expect(db.callsTo('transactions', 'update', 1)).toEqual([
      [
        {
          entry_rate: 0.92421,
          entry_rate_date: '2026-12-11',
          base_currency: 'EUR',
          base_rate: 0.92421,
          base_rate_date: '2026-12-11',
          exchange_rate: 0.92421,
        },
      ],
    ]);
    // Only a row that is STILL pending is written (no double conversion).
    expect(db.callsTo('transactions', 'eq', 1)).toContainEqual(['conversion_status', 'pending']);
  });

  it('a household row also gets the household owner’s currency, and a missing setting means EUR', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: [
          {
            data: [
              pending({
                user_id: 'u-usd',
                entry_base_currency: 'USD',
                currency: 'GBP',
                household_id: 'h-1',
              }),
            ],
            error: null,
          },
          { data: null, error: null },
        ],
        households: { data: [{ id: 'h-1', created_by: 'u-owner' }], error: null },
        // The owner has no currency stored: the default (EUR) applies.
        user_profiles: { data: [profile('u-usd', 'USD'), profile('u-owner')], error: null },
      },
    });
    mockRates.mockResolvedValue(
      new Map([
        ['USD', rate(1.27)],
        ['EUR', rate(1.17)],
      ])
    );

    await convertPendingTransactions(db.client);

    expect(mockRates).toHaveBeenCalledWith('GBP', '2026-12-12', ['USD', 'EUR']);
    expect(db.callsTo('transactions', 'update', 1)[0]![0]).toMatchObject({
      base_currency: 'USD',
      base_rate: 1.27,
      household_currency: 'EUR',
      household_rate: 1.17,
      household_rate_date: '2026-12-11',
    });
  });

  describe('a row in its person’s base currency that has no household amount', () => {
    const row = pending({
      user_id: 'u-usd',
      household_id: 'h-1',
      conversion_status: 'converted',
    });
    const profiles = { data: [profile('u-usd', 'USD'), profile('u-owner', 'EUR')], error: null };

    it('gets its household rate and nothing else', async () => {
      const db = createSupabaseMock({
        tables: {
          transactions: [
            { data: [row], error: null },
            { data: null, error: null },
          ],
          households: { data: [{ id: 'h-1', created_by: 'u-owner' }], error: null },
          user_profiles: profiles,
        },
      });
      mockRates.mockResolvedValue(new Map([['EUR', rate(0.92421)]]));
      expect((await convertPendingTransactions(db.client)).converted).toBe(1);
      expect(mockRates).toHaveBeenCalledWith('USD', '2026-12-12', ['EUR']);
      expect(db.callsTo('transactions', 'update', 1)).toEqual([
        [
          {
            household_currency: 'EUR',
            household_rate: 0.92421,
            household_rate_date: '2026-12-11',
          },
        ],
      ]);
      // Only while it is STILL missing.
      expect(db.callsTo('transactions', 'is', 1)).toEqual([['household_amount', null]]);
    });

    it('waits when the household could not be read', async () => {
      const db = createSupabaseMock({
        tables: {
          transactions: { data: [row], error: null },
          households: { data: null, error: { message: 'down' } },
          user_profiles: profiles,
        },
      });
      expect(await convertPendingTransactions(db.client)).toEqual({
        considered: 1,
        converted: 0,
        stillPending: 1,
      });
      expect(mockRates).not.toHaveBeenCalled();
    });
  });

  it('must-find: the ECB unavailable -> nothing written, the rows stay pending', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: [pending(), pending({ id: 't-2' })], error: null },
        user_profiles: { data: [profile('u-eur', 'EUR')], error: null },
      },
    });
    mockRates.mockResolvedValue(null);

    expect(await convertPendingTransactions(db.client)).toEqual({
      considered: 2,
      converted: 0,
      stillPending: 2,
    });
    expect(db.allCallsTo('transactions', 'update')).toEqual([]);
  });

  it('a failed read is logged and converts nothing', async () => {
    const db = createSupabaseMock({
      tables: { transactions: { data: null, error: { message: 'boom' } } },
    });
    expect((await convertPendingTransactions(db.client)).considered).toBe(0);
    expect(logger.warn).toHaveBeenCalledWith(
      'TransactionConversion',
      '[CONVERSION_READ_FAILED] boom'
    );
  });

  it('a failed profile read leaves every row pending', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: [pending()], error: null },
        user_profiles: { data: null, error: { message: 'no profiles' } },
      },
    });
    expect(await convertPendingTransactions(db.client)).toEqual({
      considered: 1,
      converted: 0,
      stillPending: 1,
    });
    expect(mockRates).not.toHaveBeenCalled();
  });

  it('a failed write is logged and counted as still pending', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: [
          { data: [pending()], error: null },
          { data: null, error: { message: 'denied' } },
        ],
        user_profiles: { data: [profile('u-eur', 'EUR')], error: null },
      },
    });
    mockRates.mockResolvedValue(new Map([['EUR', rate(0.9)]]));
    expect(await convertPendingTransactions(db.client)).toEqual({
      considered: 1,
      converted: 0,
      stillPending: 1,
    });
    expect(logger.warn).toHaveBeenCalledWith(
      'TransactionConversion',
      '[CONVERSION_WRITE_FAILED] t-1: denied'
    );
  });
});

describe('convertAfterWrite', () => {
  it('returns the saved row’s state after converting the person’s pending rows', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: [
          { data: [], error: null }, // nothing else pending
          { data: { conversion_status: 'pending' }, error: null },
        ],
      },
    });
    mockServiceClient.mockReturnValue(db.client);
    await expect(convertAfterWrite('u-eur', 't-9')).resolves.toBe('pending');
    expect(db.callsTo('transactions', 'eq', 0)).toContainEqual(['user_id', 'u-eur']);
    expect(db.callsTo('transactions', 'eq', 1)).toContainEqual(['id', 't-9']);
  });

  it('an unreadable state is null (unknown), and logged', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: [
          { data: [], error: null },
          { data: null, error: { message: 'gone' } },
        ],
      },
    });
    mockServiceClient.mockReturnValue(db.client);
    await expect(convertAfterWrite('u-eur', 't-9')).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledWith(
      'TransactionConversion',
      '[CONVERSION_READ_FAILED] t-9: gone'
    );
  });

  it('never throws: a broken service client is logged and the state is unknown', async () => {
    mockServiceClient.mockImplementation(() => {
      throw new Error('no service key');
    });
    await expect(convertAfterWrite('u-eur', 't-9')).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledWith(
      'TransactionConversion',
      '[CONVERSION_AFTER_WRITE_FAILED] t-9',
      expect.objectContaining({ message: 'no service key' })
    );
  });
});
