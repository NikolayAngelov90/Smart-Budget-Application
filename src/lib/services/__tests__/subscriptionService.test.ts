/**
 * Subscription Service Tests
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * Tests for:
 * - Task 7.1: Subscription detection algorithm (pattern matching, frequency detection, edge cases)
 * - Task 7.2: flagUnusedSubscriptions logic (gap detection, threshold calculation)
 */

import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { calendarDaysAgo, localDayAgo } from '@/test-utils/calendarDays';
import { logger } from '@/lib/utils/logger';
import {
  moveKeptLastCharge,
  normalizeMerchant,
  classifyFrequency,
  amountsMatch,
  detectSubscriptions,
  flagUnusedSubscriptions,
  getSubscriptionsForUser,
  getRemovedSubscriptionsForUser,
  updateSubscriptionStatus,
  hasEnoughHistory,
  FREQUENCY_RANGES,
} from '../subscriptionService';

// Mock Supabase
jest.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import { createServiceRoleClient } from '@/lib/supabase/server';

const mockCreateServiceRoleClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;

// ============================================================================
// UNIT TESTS: Pure Functions
// ============================================================================

describe('normalizeMerchant', () => {
  it('lowercases and trims input', () => {
    expect(normalizeMerchant('  Netflix  ')).toBe('netflix');
  });

  it('strips common suffixes like Inc, LLC, Ltd', () => {
    expect(normalizeMerchant('Spotify Inc')).toBe('spotify');
    expect(normalizeMerchant('Adobe LLC')).toBe('adobe');
    expect(normalizeMerchant('Some Corp Ltd')).toBe('some');
  });

  it('strips domain suffixes like .com, .net', () => {
    expect(normalizeMerchant('NETFLIX.COM')).toBe('netflix');
    expect(normalizeMerchant('hulu.net')).toBe('hulu');
  });

  it('collapses multiple spaces', () => {
    expect(normalizeMerchant('Apple   Music')).toBe('apple music');
  });

  it('handles empty string', () => {
    expect(normalizeMerchant('')).toBe('');
  });
});

describe('classifyFrequency', () => {
  it('classifies weekly intervals (5-9 days)', () => {
    expect(classifyFrequency([7, 7, 7, 8])).toBe('weekly');
  });

  it('classifies monthly intervals (25-35 days)', () => {
    expect(classifyFrequency([30, 31, 29, 30])).toBe('monthly');
  });

  it('classifies quarterly intervals (80-100 days)', () => {
    expect(classifyFrequency([90, 91, 89])).toBe('quarterly');
  });

  it('classifies annual intervals (340-395 days)', () => {
    expect(classifyFrequency([365, 366])).toBe('annual');
  });

  it('returns null for empty intervals', () => {
    expect(classifyFrequency([])).toBeNull();
  });

  it('returns null for inconsistent intervals', () => {
    // Truly inconsistent — no dominant pattern (each frequency type < 60%)
    expect(classifyFrequency([7, 15, 45, 12, 60])).toBeNull();
  });

  it('returns null for unrecognized intervals', () => {
    expect(classifyFrequency([15, 15, 15])).toBeNull();
  });

  it('tolerates minor variations in monthly intervals', () => {
    expect(classifyFrequency([28, 31, 30, 29])).toBe('monthly');
  });
});

describe('amountsMatch', () => {
  it('returns true for identical amounts', () => {
    expect(amountsMatch(9.99, 9.99)).toBe(true);
  });

  it('returns true for amounts within 10% tolerance', () => {
    expect(amountsMatch(10.0, 10.9)).toBe(true);
    expect(amountsMatch(10.0, 9.1)).toBe(true);
  });

  it('returns false for amounts outside 10% tolerance', () => {
    expect(amountsMatch(10.0, 12.0)).toBe(false);
  });

  it('handles zero amounts', () => {
    expect(amountsMatch(0, 0)).toBe(true);
  });
});

// ============================================================================
// INTEGRATION TESTS: Service Functions
// ============================================================================

describe('detectSubscriptions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /*
   * MIGRATED. The beforeEach this replaces built a `fromResults` lookup that
   * NOTHING EVER WROTE TO - 0 assignments, 2 reads - so the branch reading it
   * could never run, and every test replaced `mockSupabase.from` regardless.
   * Dead mock machinery, removed rather than carried.
   *
   * detected_subscriptions answers `{ data: null }` for every call (a dry queue
   * repeats its last entry): no existing row, so detection takes the insert
   * path - exactly what the old `subChain` returned for every call after the
   * first.
   */
  function detectDb(transactions: unknown[]) {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: transactions, error: null },
        detected_subscriptions: { data: null, error: null },
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    return db;
  }

  it('returns empty array when no transactions exist', async () => {
    // Setup mock to resolve transactions query with empty data
    detectDb([]);

    const result = await detectSubscriptions('user-1');
    expect(result).toEqual({ found: 0, inserted: 0, updated: 0, failed: 0 });
  });

  it('detects monthly subscription pattern', async () => {
    const transactions = [
      {
        id: '1',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-01-15',
        notes: 'Netflix',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '2',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-02-15',
        notes: 'Netflix',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '3',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-03-15',
        notes: 'Netflix',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
    ];

    const db = detectDb(transactions);

    const result = await detectSubscriptions('user-1');

    // One found, one row written: what the nightly log reports.
    expect(result).toEqual({ found: 1, inserted: 1, updated: 0, failed: 0 });
    const inserts = db.allCallsTo('detected_subscriptions', 'insert');
    expect(inserts).toHaveLength(1);
    expect(inserts[0]![0]).toMatchObject({
      merchant_pattern: 'netflix',
      frequency: 'monthly',
      estimated_amount: 9.99,
      status: 'active',
    });
  });

  it('a failed insert is counted as failed, not as new', async () => {
    const charge = (id: string, date: string) => ({
      id,
      user_id: 'user-1',
      category_id: 'cat-1',
      amount: 9.99,
      type: 'expense',
      date,
      notes: 'Netflix',
      currency: 'EUR',
    });
    const db = createSupabaseMock({
      tables: {
        transactions: {
          data: [charge('1', '2026-01-15'), charge('2', '2026-02-15'), charge('3', '2026-03-15')],
          error: null,
        },
        // The lookup finds no row; the insert then fails.
        detected_subscriptions: [
          { data: null, error: null },
          { data: null, error: { message: 'insert refused' } },
        ] as never,
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);

    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 0,
      failed: 1,
    });
  });

  it('MUST-FIND: never one subscription out of two currencies', async () => {
    const charge = (date: string, amount: number, currency: string) => ({
      id: date,
      user_id: 'user-1',
      category_id: 'cat-1',
      type: 'expense',
      notes: 'Netflix',
      date,
      amount,
      currency,
    });
    const usd = ['2026-01-15', '2026-02-15', '2026-03-15'].map((d) => charge(d, 10, 'USD'));
    // Charged in EUR since April: the price is 9, in EUR, once there are enough charges.
    const eur = ['2026-04-15', '2026-05-15'].map((d) => charge(d, 9, 'EUR'));
    detectDb([...usd, ...eur]);
    expect(await detectSubscriptions('user-1')).toEqual({
      found: 0,
      inserted: 0,
      updated: 0,
      failed: 0,
    });

    const db = detectDb([...usd, ...eur, charge('2026-06-15', 9, 'EUR')]);
    expect(await detectSubscriptions('user-1')).toMatchObject({ found: 1, inserted: 1 });
    expect(db.allCallsTo('detected_subscriptions', 'insert')).toMatchObject([
      [{ merchant_pattern: 'netflix', estimated_amount: 9, currency: 'EUR', frequency: 'monthly' }],
    ]);
  });

  it('ignores income transactions', async () => {
    const transactions = [
      {
        id: '1',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 1000,
        type: 'income',
        date: '2026-01-01',
        notes: 'Salary',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '2',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 1000,
        type: 'income',
        date: '2026-02-01',
        notes: 'Salary',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '3',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 1000,
        type: 'income',
        date: '2026-03-01',
        notes: 'Salary',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
    ];

    detectDb(transactions);

    const result = await detectSubscriptions('user-1');
    expect(result).toEqual({ found: 0, inserted: 0, updated: 0, failed: 0 });
  });

  it('requires minimum 3 transactions for detection', async () => {
    const transactions = [
      {
        id: '1',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-01-15',
        notes: 'Netflix',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '2',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-02-15',
        notes: 'Netflix',
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
    ];

    detectDb(transactions);

    const result = await detectSubscriptions('user-1');
    expect(result).toEqual({ found: 0, inserted: 0, updated: 0, failed: 0 });
  });

  it('ignores transactions without notes', async () => {
    const transactions = [
      {
        id: '1',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-01-15',
        notes: null,
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '2',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-02-15',
        notes: null,
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: '3',
        user_id: 'user-1',
        category_id: 'cat-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-03-15',
        notes: null,
        currency: 'EUR',
        exchange_rate: null,
        created_at: '',
        updated_at: '',
      },
    ];

    detectDb(transactions);

    const result = await detectSubscriptions('user-1');
    expect(result).toEqual({ found: 0, inserted: 0, updated: 0, failed: 0 });
  });
});

/*
 * Niki, 2026-12-24: a person's decision about a subscription is never undone by a detection
 * run. Kept: the figures follow the charges, the status never changes. Removed ('dismissed'):
 * not touched at all. These fail if a run writes a status onto a kept or removed row.
 */
describe('detectSubscriptions — a person’s decision stands', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const charge = (id: string, date: string, amount: number) => ({
    id,
    user_id: 'user-1',
    category_id: 'cat-1',
    amount,
    type: 'expense',
    date,
    notes: 'Netflix',
    currency: 'EUR',
    exchange_rate: null,
    created_at: '',
    updated_at: '',
  });
  // A new price: 12.99 for three months.
  const charges = [
    charge('1', '2026-01-15', 12.99),
    charge('2', '2026-02-15', 12.99),
    charge('3', '2026-03-15', 12.99),
  ];

  /** The row as stored: the OLD price (9.99) and an older last charge. */
  const stored = (status: string, figures: Record<string, unknown> = {}) => ({
    id: 'sub-1',
    status,
    estimated_amount: 9.99,
    currency: 'EUR',
    frequency: 'monthly',
    last_seen_at: '2026-02-15T00:00:00+00:00',
    ...figures,
  });

  /** The lookup finds the stored row; an update answers with the rows it changed. */
  function withExisting(
    status: string,
    figures: Record<string, unknown> = {},
    written: unknown[] = [{ id: 'sub-1' }]
  ) {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: charges, error: null },
        detected_subscriptions: [
          { data: stored(status, figures), error: null },
          { data: written, error: null },
        ] as never,
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    return db;
  }

  it('a KEPT row gets the new amount, currency, frequency and last charge — and no status', async () => {
    const db = withExisting('kept');

    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 1,
      failed: 0,
    });

    const updates = db.allCallsTo('detected_subscriptions', 'update');
    expect(updates).toHaveLength(1);
    const payload = updates[0]![0] as Record<string, unknown>;
    expect(payload).toEqual({
      estimated_amount: 12.99,
      currency: 'EUR',
      frequency: 'monthly',
      last_seen_at: new Date('2026-03-15').toISOString(),
    });
    expect(payload).not.toHaveProperty('status');
    // The lookup is this person's row for this merchant; the write is that row, while kept.
    expect(db.callsTo('detected_subscriptions', 'eq', 0)).toEqual([
      ['user_id', 'user-1'],
      ['merchant_pattern', 'netflix'],
    ]);
    expect(db.callsTo('detected_subscriptions', 'eq', 1)).toEqual([
      ['id', 'sub-1'],
      ['status', 'kept'],
    ]);
    // The update asks for the changed row back: without it supabase-js answers data: null and
    // "updated" would always read 0 (the mock answers the same either way, so it is pinned here).
    expect(db.callsTo('detected_subscriptions', 'select', 1)).toEqual([['id']]);
    expect(db.allCallsTo('detected_subscriptions', 'insert')).toHaveLength(0);
  });

  it('a KEPT row whose figures did not change is not written (its updated_at stays)', async () => {
    const db = withExisting('kept', {
      estimated_amount: 12.99,
      last_seen_at: '2026-03-15T00:00:00+00:00',
    });

    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 0,
      failed: 0,
    });

    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
    expect(db.allCallsTo('detected_subscriptions', 'insert')).toHaveLength(0);
  });

  it('a failed lookup is not "no row": nothing is inserted (a removed one stays removed)', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: charges, error: null },
        detected_subscriptions: { data: null, error: { code: 'PGRST116', message: 'two rows' } },
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);

    expect(await detectSubscriptions('user-1')).toMatchObject({ found: 1, failed: 1 });

    expect(db.allCallsTo('detected_subscriptions', 'insert')).toHaveLength(0);
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
  });

  it('a REMOVED (dismissed) row is not updated and not re-inserted', async () => {
    const db = withExisting('dismissed');

    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 0,
      failed: 0,
    });

    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
    expect(db.allCallsTo('detected_subscriptions', 'insert')).toHaveLength(0);
  });

  it.each(['active', 'unused'])(
    'an %s row is refreshed and set active, as before',
    async (status) => {
      const db = withExisting(status);

      expect(await detectSubscriptions('user-1')).toMatchObject({ updated: 1 });

      const updates = db.allCallsTo('detected_subscriptions', 'update');
      expect(updates).toHaveLength(1);
      expect(updates[0]![0]).toMatchObject({ estimated_amount: 12.99, status: 'active' });
      // Guarded by the status it read: a removal landing mid-run is not overwritten.
      expect(db.callsTo('detected_subscriptions', 'eq', 1)).toEqual([
        ['id', 'sub-1'],
        ['status', status],
      ]);
      expect(db.callsTo('detected_subscriptions', 'select', 1)).toEqual([['id']]);
    }
  );

  it('an update that matched no row (the status changed meanwhile) is not counted', async () => {
    withExisting('active', {}, []);
    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 0,
      failed: 0,
    });
  });

  it('an update that failed is counted as failed', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: { data: charges, error: null },
        detected_subscriptions: [
          { data: stored('kept'), error: null },
          { data: null, error: { message: 'write refused' } },
        ] as never,
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    expect(await detectSubscriptions('user-1')).toEqual({
      found: 1,
      inserted: 0,
      updated: 0,
      failed: 1,
    });
  });
});

describe('flagUnusedSubscriptions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /** detected_subscriptions: the active-subscription read, then any update(s). */
  function flagDb(
    results: Array<{ data: unknown; error: unknown }>,
    // The latest expense: yesterday by default (they kept recording, so a late charge tells).
    latest: { data: unknown; error: unknown } = { data: { date: localDayAgo(1) }, error: null }
  ) {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: results as never, transactions: latest as never },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    return db;
  }

  it('returns 0 when no active subscriptions exist', async () => {
    flagDb([{ data: [], error: null }]);

    const count = await flagUnusedSubscriptions('user-1');
    expect(count).toBe(0);
  });

  it('flags subscription as unused when overdue by >1.5x interval', async () => {
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60); // 60 days > 30 * 1.5 = 45 threshold

    const activeSubs = [
      {
        id: 'sub-1',
        user_id: 'user-1',
        merchant_pattern: 'netflix',
        estimated_amount: 9.99,
        frequency: 'monthly' as const,
        last_seen_at: sixtyDaysAgo.toISOString(),
        status: 'active' as const,
        created_at: '',
        updated_at: '',
      },
    ];

    // The active-subscription read, then the update (answering with the row it changed).
    const db = flagDb([
      { data: activeSubs, error: null },
      { data: [{ id: 'sub-1' }], error: null },
    ]);

    const count = await flagUnusedSubscriptions('user-1');
    expect(count).toBe(1);
    // Reads active and flagged rows only, so a kept or removed one is never changed (Niki,
    // 2026-12-24: a run never changes a kept or dismissed status).
    expect(db.callsTo('detected_subscriptions', 'eq', 0)).toEqual([['user_id', 'user-1']]);
    expect(db.callsTo('detected_subscriptions', 'in', 0)).toEqual([
      ['status', ['active', 'unused']],
    ]);
    expect(db.callsTo('detected_subscriptions', 'update', 1)).toEqual([[{ status: 'unused' }]]);
    // Only while still active: a removal or a Keep since the read stands.
    expect(db.callsTo('detected_subscriptions', 'eq', 1)).toEqual([
      ['id', 'sub-1'],
      ['status', 'active'],
    ]);
    // Asks for the changed row back, so only a real change is counted.
    expect(db.callsTo('detected_subscriptions', 'select', 1)).toEqual([['id']]);
  });

  it('does not flag subscription that is still within expected window', async () => {
    const tenDaysAgo = new Date();
    tenDaysAgo.setDate(tenDaysAgo.getDate() - 10); // 10 days < 30 * 1.5 = 45 threshold

    const activeSubs = [
      {
        id: 'sub-1',
        user_id: 'user-1',
        merchant_pattern: 'netflix',
        estimated_amount: 9.99,
        frequency: 'monthly' as const,
        last_seen_at: tenDaysAgo.toISOString(),
        status: 'active' as const,
        created_at: '',
        updated_at: '',
      },
    ];

    const db = flagDb([{ data: activeSubs, error: null }]);

    const count = await flagUnusedSubscriptions('user-1');
    expect(count).toBe(0);
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
  });

  it.each([
    ['matched no row (a Keep or a removal since the read)', { data: [], error: null }],
    ['failed', { data: null, error: { message: 'write refused' } }],
  ])('an update that %s is not counted as flagged', async (_what, answer) => {
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
    const db = flagDb([
      {
        data: [
          {
            id: 'sub-1',
            frequency: 'monthly',
            last_seen_at: sixtyDaysAgo.toISOString(),
            status: 'active',
          },
        ],
        error: null,
      },
      answer,
    ]);

    expect(await flagUnusedSubscriptions('user-1')).toBe(0);
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(1);
  });

  // The rule kept ones leave the totals by (Niki, 2027-01-01): a late charge alone says nothing
  // about someone who recorded nothing.
  const late = {
    id: 'sub-1',
    frequency: 'monthly',
    last_seen_at: calendarDaysAgo(60), // due 30 days ago
    status: 'active',
  };
  it.each([
    ['nothing recorded at all', null, 0],
    ['the latest expense before the due day', { date: localDayAgo(40) }, 0],
    ['the latest expense ON the due day', { date: localDayAgo(30) }, 0],
    ['an expense recorded after the due day', { date: localDayAgo(29) }, 1],
  ])('a late charge, %s', async (_what, latest, flagged) => {
    const db = flagDb(
      [
        { data: [late], error: null },
        { data: [{ id: 'sub-1' }], error: null },
      ],
      { data: latest, error: null }
    );
    expect(await flagUnusedSubscriptions('user-1')).toBe(flagged);
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(flagged);
  });

  it('the latest expense cannot be read: nothing is flagged, and the run hears of it', async () => {
    const db = flagDb([{ data: [late], error: null }], { data: null, error: { message: 'x' } });
    await expect(flagUnusedSubscriptions('user-1')).rejects.toThrow('latest expense');
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
  });

  it('each late one is judged by its own due day', async () => {
    const db = flagDb(
      [
        {
          data: [
            { ...late, id: 'due-20-days-ago', last_seen_at: calendarDaysAgo(50) },
            { ...late, id: 'due-60-days-ago', last_seen_at: calendarDaysAgo(90) },
          ],
          error: null,
        },
        { data: [{ id: 'x' }], error: null },
      ],
      { data: { date: localDayAgo(40) }, error: null }
    );
    expect(await flagUnusedSubscriptions('user-1')).toBe(1);
    expect(db.callsTo('detected_subscriptions', 'eq', 1)[0]).toEqual(['id', 'due-60-days-ago']);
  });

  // The same rule takes the flag away (the older rule looked at the charge alone).
  it.each([
    ['nothing recorded since its due day', late.last_seen_at, { date: localDayAgo(40) }, 1],
    ['nothing recorded at all', late.last_seen_at, null, 1],
    ['a charge that is not late any more', calendarDaysAgo(10), { date: localDayAgo(1) }, 1],
    [
      'expenses recorded after its due day: the flag stays',
      late.last_seen_at,
      { date: localDayAgo(1) },
      0,
    ],
  ])('one already flagged, %s', async (_what, last_seen_at, latest, changes) => {
    const db = flagDb(
      [
        { data: [{ ...late, last_seen_at, status: 'unused' }], error: null },
        { data: [{ id: 'sub-1' }], error: null },
      ],
      { data: latest, error: null }
    );
    // Nobody is newly flagged, so none is counted.
    expect(await flagUnusedSubscriptions('user-1')).toBe(0);
    expect(db.allCallsTo('detected_subscriptions', 'update')).toEqual(
      Array(changes).fill([{ status: 'active' }])
    );
    if (changes) {
      // Only while still flagged: a Keep or a removal since the read stands.
      expect(db.callsTo('detected_subscriptions', 'eq', 1)).toEqual([
        ['id', 'sub-1'],
        ['status', 'unused'],
      ]);
    }
  });

  it('with no late charge the latest expense is not asked for', async () => {
    const db = flagDb([{ data: [{ ...late, last_seen_at: calendarDaysAgo(10) }], error: null }]);
    expect(await flagUnusedSubscriptions('user-1')).toBe(0);
    expect(db.client.from).not.toHaveBeenCalledWith('transactions');
  });
});

describe('getSubscriptionsForUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /*
   * The hand-rolled createDoubleOrderChainMock existed only because this query
   * ends `.order().order()`; the factory is thenable after any number of calls.
   */
  const subsClient = (data: unknown[]) =>
    createSupabaseMock({ tables: { detected_subscriptions: { data, error: null } } }).client;

  it('returns subscriptions filtered by active/unused/kept status', async () => {
    const subs = [
      { id: 'sub-1', status: 'active', merchant_pattern: 'netflix', estimated_amount: 9.99 },
      { id: 'sub-2', status: 'unused', merchant_pattern: 'hulu', estimated_amount: 7.99 },
    ];

    const result = await getSubscriptionsForUser(subsClient(subs), 'user-1');
    expect(result).toHaveLength(2);
  });

  it('returns empty array when no subscriptions exist', async () => {
    const result = await getSubscriptionsForUser(subsClient([]), 'user-1');
    expect(result).toEqual([]);
  });

  // The list every total reads: the person's own rows, and never a removed one.
  it('asks for this person’s rows and never a removed (dismissed) one', async () => {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: [], error: null } },
    });

    await getSubscriptionsForUser(db.client, 'user-1');

    expect(db.callsTo('detected_subscriptions', 'eq')).toContainEqual(['user_id', 'user-1']);
    expect(db.callsTo('detected_subscriptions', 'in')).toEqual([
      ['status', ['active', 'unused', 'kept']],
    ]);
  });
});

describe('getRemovedSubscriptionsForUser', () => {
  it('asks for this person’s removed (dismissed) rows only', async () => {
    const removed = [{ id: 'sub-9', status: 'dismissed', merchant_pattern: 'gym' }];
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: removed, error: null } },
    });

    expect(await getRemovedSubscriptionsForUser(db.client, 'user-1')).toEqual(removed);
    expect(db.callsTo('detected_subscriptions', 'eq')).toEqual([
      ['user_id', 'user-1'],
      ['status', 'dismissed'],
    ]);
  });

  it('throws when the read fails (the route answers 500, never an empty list)', async () => {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: null, error: { message: 'down' } } },
    });

    await expect(getRemovedSubscriptionsForUser(db.client, 'user-1')).rejects.toEqual({
      message: 'down',
    });
  });
});

describe('updateSubscriptionStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  /** detected_subscriptions: the read, then the guarded update. */
  const statusDb = (results: Array<{ data: unknown; error: unknown }>) =>
    createSupabaseMock({ tables: { detected_subscriptions: results as never } });

  it('not_found when the row is not this person’s', async () => {
    const db = statusDb([{ data: null, error: null }]);
    const result = await updateSubscriptionStatus(db.client, 'user-1', 'nonexistent', 'dismissed');
    expect(result).toEqual({ outcome: 'not_found' });
    expect(db.callsTo('detected_subscriptions', 'eq', 0)).toEqual([
      ['id', 'nonexistent'],
      ['user_id', 'user-1'],
    ]);
  });

  it('removes a kept one: guarded by the status it read, and answers that status', async () => {
    const updated = { id: 'sub-1', user_id: 'user-1', status: 'dismissed' };
    const db = statusDb([
      { data: { id: 'sub-1', status: 'kept' }, error: null },
      { data: updated, error: null },
    ]);

    const result = await updateSubscriptionStatus(db.client, 'user-1', 'sub-1', 'dismissed');

    expect(result).toEqual({ outcome: 'updated', data: updated, previous: 'kept' });
    expect(db.callsTo('detected_subscriptions', 'update', 1)).toEqual([[{ status: 'dismissed' }]]);
    expect(db.callsTo('detected_subscriptions', 'eq', 1)).toEqual([
      ['id', 'sub-1'],
      ['user_id', 'user-1'],
      ['status', 'kept'],
    ]);
  });

  it('conflict when the status changed between the read and the write (no row matched)', async () => {
    const db = statusDb([
      { data: { id: 'sub-1', status: 'dismissed' }, error: null },
      { data: null, error: null },
    ]);
    expect(await updateSubscriptionStatus(db.client, 'user-1', 'sub-1', 'kept')).toEqual({
      outcome: 'conflict',
      current: 'dismissed',
    });
  });

  // The transition table (Niki, 2026-12-24): 'active'/'unused' only out of a removal.
  it.each([
    ['active', 'kept'],
    ['unused', 'active'],
    ['active', 'unused'],
    ['dismissed', 'dismissed'],
    ['kept', 'kept'],
  ] as const)('refuses %s from %s, writing nothing', async (target, current) => {
    const db = statusDb([{ data: { id: 'sub-1', status: current }, error: null }]);
    expect(await updateSubscriptionStatus(db.client, 'user-1', 'sub-1', target)).toEqual({
      outcome: 'conflict',
      current,
    });
    expect(db.allCallsTo('detected_subscriptions', 'update')).toHaveLength(0);
  });

  it.each([
    ['dismissed', 'active'],
    ['dismissed', 'unused'],
    ['dismissed', 'kept'],
    ['kept', 'active'],
    ['kept', 'unused'],
    ['kept', 'dismissed'],
    ['active', 'dismissed'],
    ['unused', 'dismissed'],
  ] as const)('allows %s from %s', async (target, current) => {
    const db = statusDb([
      { data: { id: 'sub-1', status: current }, error: null },
      { data: { id: 'sub-1', status: target }, error: null },
    ]);
    const result = await updateSubscriptionStatus(db.client, 'user-1', 'sub-1', target);
    expect(result).toMatchObject({ outcome: 'updated', previous: current });
  });
});

describe('hasEnoughHistory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function historyDb(data: unknown[]) {
    const db = createSupabaseMock({ tables: { transactions: { data, error: null } } });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    return db;
  }

  it('returns true when user has transactions older than 3 months', async () => {
    historyDb([{ id: 'tx-1' }]);

    const result = await hasEnoughHistory('user-1');
    expect(result).toBe(true);
  });

  it('returns false when user has no old transactions', async () => {
    historyDb([]);

    const result = await hasEnoughHistory('user-1');
    expect(result).toBe(false);
  });
});

describe('FREQUENCY_RANGES', () => {
  it('covers all expected frequency types', () => {
    expect(FREQUENCY_RANGES).toHaveProperty('weekly');
    expect(FREQUENCY_RANGES).toHaveProperty('monthly');
    expect(FREQUENCY_RANGES).toHaveProperty('quarterly');
    expect(FREQUENCY_RANGES).toHaveProperty('annual');
  });

  it('has non-overlapping ranges', () => {
    const ranges = Object.values(FREQUENCY_RANGES);
    for (let i = 0; i < ranges.length - 1; i++) {
      expect(ranges[i]!.max).toBeLessThan(ranges[i + 1]!.min);
    }
  });
});

// ============================================================================
// HELPERS
// ============================================================================

describe('a kept subscription counts again after any newer charge from the same merchant (Niki, 2026-12-25)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('moves the last charge of a KEPT row of that merchant, only if older; nothing else', async () => {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: [{ id: 's1' }], error: null } },
    });
    const moved = await moveKeptLastCharge(
      db.client as never,
      'user-1',
      'Netflix Inc.',
      '2026-12-20'
    );
    expect(moved).toBe(1);
    expect(db.callsTo('detected_subscriptions', 'update')).toEqual([
      [{ last_seen_at: '2026-12-20T00:00:00.000Z' }],
    ]);
    const eq = db.callsTo('detected_subscriptions', 'eq');
    expect(eq).toContainEqual(['user_id', 'user-1']);
    expect(eq).toContainEqual(['merchant_pattern', 'netflix']);
    expect(eq).toContainEqual(['status', 'kept']);
    expect(db.callsTo('detected_subscriptions', 'lt')).toEqual([
      ['last_seen_at', '2026-12-20T00:00:00.000Z'],
    ]);
  });

  it('a charge with no merchant (no notes) moves nothing and asks nothing', async () => {
    const db = createSupabaseMock({ tables: {} });
    expect(await moveKeptLastCharge(db.client as never, 'user-1', '', '2026-12-20')).toBe(0);
    expect(await moveKeptLastCharge(db.client as never, 'user-1', null, '2026-12-20')).toBe(0);
    expect(db.client.from).not.toHaveBeenCalled();
  });

  it('a failed write throws (the caller decides: a transaction never fails for it)', async () => {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: null, error: { message: 'x' } } },
    });
    await expect(
      moveKeptLastCharge(db.client as never, 'user-1', 'Netflix', '2026-12-20')
    ).rejects.toThrow('kept last charge not moved');
  });

  it('the nightly run moves a kept one whose merchant has a newer charge, even one charge only', async () => {
    const db = createSupabaseMock({
      tables: {
        // One charge only: too few for detection, enough to move a kept one.
        transactions: {
          data: [
            {
              id: 't1',
              user_id: 'user-1',
              amount: 9.99,
              type: 'expense',
              date: '2026-12-20',
              notes: 'Netflix',
              currency: 'EUR',
            },
          ],
          error: null,
        },
        detected_subscriptions: [
          // The kept rows read (after the detection writes), then the move.
          {
            data: [{ merchant_pattern: 'netflix', last_seen_at: '2026-09-01T00:00:00.000Z' }],
            error: null,
          },
          { data: [{ id: 's1' }], error: null },
        ],
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    await detectSubscriptions('user-1');
    expect(db.allCallsTo('detected_subscriptions', 'update')).toEqual([
      [{ last_seen_at: '2026-12-20T00:00:00.000Z' }],
    ]);
  });

  it('the nightly run leaves a kept one alone when its merchant has nothing newer', async () => {
    const db = createSupabaseMock({
      tables: {
        transactions: {
          data: [
            {
              id: 't1',
              user_id: 'user-1',
              amount: 9.99,
              type: 'expense',
              date: '2026-08-20',
              notes: 'Netflix',
              currency: 'EUR',
            },
          ],
          error: null,
        },
        detected_subscriptions: {
          data: [{ merchant_pattern: 'netflix', last_seen_at: '2026-09-01T00:00:00.000Z' }],
          error: null,
        },
      },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    await detectSubscriptions('user-1');
    expect(db.allCallsTo('detected_subscriptions', 'update')).toEqual([]);
  });

  const oneCharge = {
    data: [
      {
        id: 't1',
        user_id: 'user-1',
        amount: 9.99,
        type: 'expense',
        date: '2026-12-20',
        notes: 'Netflix',
        currency: 'EUR',
      },
    ],
    error: null,
  };

  it.each([
    ['the kept rows cannot be read', [{ data: null, error: { message: 'x' } }]],
    [
      'the move fails',
      [
        {
          data: [{ merchant_pattern: 'netflix', last_seen_at: '2026-09-01T00:00:00.000Z' }],
          error: null,
        },
        { data: null, error: { message: 'x' } },
      ],
    ],
  ])('nightly, %s: logged, and the run still reports its outcome', async (_what, answers) => {
    const db = createSupabaseMock({
      tables: { transactions: oneCharge, detected_subscriptions: answers as never },
    });
    mockCreateServiceRoleClient.mockReturnValue(db.client as never);
    await expect(detectSubscriptions('user-1')).resolves.toEqual({
      found: 0,
      inserted: 0,
      updated: 0,
      failed: 0,
    });
    expect(logger.warn).toHaveBeenCalledWith(
      'SubscriptionService',
      expect.stringContaining('[SUBS_KEPT]'),
      expect.anything()
    );
  });

  it('takes the DAY of the charge, never its time or offset', async () => {
    const db = createSupabaseMock({
      tables: { detected_subscriptions: { data: [], error: null } },
    });
    await moveKeptLastCharge(db.client as never, 'user-1', 'Netflix', '2026-12-20T00:30:00+02:00');
    expect(db.callsTo('detected_subscriptions', 'update')).toEqual([
      [{ last_seen_at: '2026-12-20T00:00:00.000Z' }],
    ]);
  });
});
