/**
 * Projections Service Tests
 * Story 11.4: Annualized Spending Projections
 *
 * Task 8.1: Unit tests for projectionsService.ts
 * - hasEnoughDataForProjections: pre-current-month threshold
 * - getAnnualizedProjections: aggregation, monthly avg, annual projection,
 *   trend, is_recurring, sort order
 */

import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { hasEnoughDataForProjections, getAnnualizedProjections } from '../projectionsService';
import { asStoredName } from '@/lib/categories/categoryName';

// ============================================================================
// HELPERS
// ============================================================================

/*
 * MIGRATED to `@/test-utils/supabaseChain`. Every query here reads
 * `transactions`. The two hand-rolled helpers each encoded one terminal -
 * `.order()` and `.lt().limit()` - and getAnnualizedProjections' two parallel
 * period queries were told apart by a COUNTER (`callCount === 1 ? curr : prev`).
 * Both become a two-entry `transactions` queue, current period first, because
 * Promise.all builds both chains synchronously in array order.
 *
 * CONTROL-ARM FILE: projectionsService rethrows both query errors - "never
 * silently returns false", as one test's own name puts it.
 */

// ============================================================================
// hasEnoughDataForProjections
// ============================================================================

describe('hasEnoughDataForProjections', () => {
  it('returns true when expense transaction exists before current month', async () => {
    const db = createSupabaseMock({
      tables: { transactions: { data: [{ date: '2026-01-15' }], error: null } },
    });
    const supabase = db.client as Parameters<typeof hasEnoughDataForProjections>[0];

    const result = await hasEnoughDataForProjections(supabase, 'user-1');

    expect(result).toBe(true);
    expect(db.chainFor('transactions').lt).toHaveBeenCalled();
    expect(db.chainFor('transactions').limit).toHaveBeenCalledWith(1);
  });

  it('returns false when no expense transactions before current month', async () => {
    const db = createSupabaseMock({ tables: { transactions: { data: [], error: null } } });
    const supabase = db.client as Parameters<typeof hasEnoughDataForProjections>[0];

    const result = await hasEnoughDataForProjections(supabase, 'user-1');

    expect(result).toBe(false);
  });

  it('returns false with only current-month expenses (lt filter excludes them)', async () => {
    // The .lt('date', currentMonthStart) filter returns empty — current-month transactions
    // are excluded by the service query, so the result data is empty
    const db = createSupabaseMock({ tables: { transactions: { data: [], error: null } } });
    const supabase = db.client as Parameters<typeof hasEnoughDataForProjections>[0];

    const result = await hasEnoughDataForProjections(supabase, 'user-1');

    expect(result).toBe(false);
    // Verify lt was called to enforce the "before current month" constraint
    expect(db.chainFor('transactions').lt).toHaveBeenCalledWith(
      'date',
      expect.stringMatching(/^\d{4}-\d{2}-01$/)
    );
  });

  it('throws on DB error (never silently returns false)', async () => {
    const dbError = new Error('Connection refused');
    const db = createSupabaseMock({ tables: { transactions: { data: null, error: dbError } } });
    const supabase = db.client as Parameters<typeof hasEnoughDataForProjections>[0];

    await expect(hasEnoughDataForProjections(supabase, 'user-1')).rejects.toThrow(
      'Connection refused'
    );
  });
});

// ============================================================================
// getAnnualizedProjections
// ============================================================================

describe('getAnnualizedProjections', () => {
  function buildSupabaseMock(currentTxns: object[], prevTxns: object[]) {
    return createSupabaseMock({
      tables: {
        transactions: [
          { data: currentTxns, error: null },
          { data: prevTxns, error: null },
        ],
      },
    }).client as Parameters<typeof getAnnualizedProjections>[0];
  }

  it('aggregates spending across multiple categories', async () => {
    const currentTxns = [
      {
        base_amount: 50,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff0000' },
      },
      {
        base_amount: 30,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-20',
        categories: { id: 'cat-1', name: 'Food', color: '#ff0000' },
      },
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-2',
        date: '2026-01-15',
        categories: { id: 'cat-2', name: 'Transport', color: '#00ff00' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    expect(result.hasEnoughData).toBe(true);
    expect(result.projections).toHaveLength(2);

    const food = result.projections.find((p) => p.category_name === asStoredName('Food'));
    const transport = result.projections.find((p) => p.category_name === asStoredName('Transport'));

    expect(food).toBeDefined();
    expect(food?.transaction_count).toBe(2);
    expect(transport).toBeDefined();
    expect(transport?.transaction_count).toBe(1);
  });

  it('computes monthly avg as total / months_analyzed', async () => {
    // Two distinct months of data
    const currentTxns = [
      {
        base_amount: 120,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-12-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
      {
        base_amount: 60,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-15',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    expect(result.months_analyzed).toBe(2);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const food = result.projections[0]!;
    // total = 180, months = 2, monthly_avg = 90
    expect(food.monthly_avg).toBe(90);
    expect(food.annual_projection).toBe(1080);
  });

  it('rounds monthly avg and annual projection to 2dp', async () => {
    // 100 / 3 months = 33.333... → rounds to 33.33
    const currentTxns = [
      {
        base_amount: 33,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-11-01',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
      {
        base_amount: 33,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-12-01',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
      {
        base_amount: 34,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-01',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const food = result.projections[0]!;
    expect(food.monthly_avg).toBe(Math.round((100 / 3) * 100) / 100);
    expect(food.annual_projection).toBe(Math.round(food.monthly_avg * 12 * 100) / 100);
  });

  it("sets trend to 'new' when no prior period data for category", async () => {
    const currentTxns = [
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend).toBe('new');
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend_percentage).toBeNull();
  });

  it("sets trend to 'up' when current monthly avg > prior by ≥5%", async () => {
    const currentTxns = [
      {
        base_amount: 110,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const prevTxns = [
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-10-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, prevTxns);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend).toBe('up');
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend_percentage).toBe(10);
  });

  it("sets trend to 'down' when current monthly avg < prior by ≥5%", async () => {
    const currentTxns = [
      {
        base_amount: 90,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const prevTxns = [
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-10-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, prevTxns);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend).toBe('down');
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend_percentage).toBe(-10);
  });

  it("sets trend to 'stable' when change < 5%", async () => {
    const currentTxns = [
      {
        base_amount: 102,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const prevTxns = [
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-10-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, prevTxns);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.trend).toBe('stable');
  });

  it('sets is_recurring false for all categories (detected_subscriptions has no category_id column)', async () => {
    const currentTxns = [
      {
        base_amount: 15,
        base_currency: 'EUR',
        category_id: 'cat-streaming',
        date: '2026-01-01',
        categories: { id: 'cat-streaming', name: 'Streaming', color: '#blue' },
      },
      {
        base_amount: 50,
        base_currency: 'EUR',
        category_id: 'cat-food',
        date: '2026-01-05',
        categories: { id: 'cat-food', name: 'Food', color: '#green' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    const streaming = result.projections.find((p) => p.category_id === 'cat-streaming');
    const food = result.projections.find((p) => p.category_id === 'cat-food');

    expect(streaming?.is_recurring).toBe(false);
    expect(food?.is_recurring).toBe(false);
  });

  it('sorts projections by annual_projection descending', async () => {
    const currentTxns = [
      {
        base_amount: 10,
        base_currency: 'EUR',
        category_id: 'cat-small',
        date: '2026-01-01',
        categories: { id: 'cat-small', name: 'Small', color: '#aaa' },
      },
      {
        base_amount: 500,
        base_currency: 'EUR',
        category_id: 'cat-big',
        date: '2026-01-02',
        categories: { id: 'cat-big', name: 'Big', color: '#bbb' },
      },
      {
        base_amount: 100,
        base_currency: 'EUR',
        category_id: 'cat-mid',
        date: '2026-01-03',
        categories: { id: 'cat-mid', name: 'Mid', color: '#ccc' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[0]!.category_id).toBe('cat-big');
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[1]!.category_id).toBe('cat-mid');
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(result.projections[2]!.category_id).toBe('cat-small');
  });

  it('throws on DB error for current period query', async () => {
    const dbError = new Error('Query failed');
    // ONE result for both queries, as the hand-rolled version returned the same
    // chain twice; a dry queue keeps returning its last entry.
    const supabase = createSupabaseMock({
      tables: { transactions: { data: null, error: dbError } },
    }).client as Parameters<typeof getAnnualizedProjections>[0];

    await expect(getAnnualizedProjections(supabase, 'user-1', 'EUR')).rejects.toThrow(
      'Query failed'
    );
  });

  it('throws on DB error for prev period query', async () => {
    const dbError = new Error('Prev query failed');
    const supabase = createSupabaseMock({
      tables: {
        transactions: [
          { data: [], error: null },
          { data: null, error: dbError },
        ],
      },
    }).client as Parameters<typeof getAnnualizedProjections>[0];

    await expect(getAnnualizedProjections(supabase, 'user-1', 'EUR')).rejects.toThrow(
      'Prev query failed'
    );
  });

  it('returns hasEnoughData true with correct months_analyzed', async () => {
    const currentTxns = [
      {
        base_amount: 50,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2025-12-05',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
      {
        base_amount: 60,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-01-10',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
      {
        base_amount: 70,
        base_currency: 'EUR',
        category_id: 'cat-1',
        date: '2026-02-15',
        categories: { id: 'cat-1', name: 'Food', color: '#ff' },
      },
    ];
    const supabase = buildSupabaseMock(currentTxns, []);
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');

    expect(result.hasEnoughData).toBe(true);
    expect(result.months_analyzed).toBe(3);
  });

  it('MUST-FIND: what is not converted yet is counted, and its month not divided by', async () => {
    const food = { id: 'c', name: 'Food', color: '#f00' };
    const row = { category_id: 'c', categories: food, base_currency: 'EUR' };
    const waiting = { ...row, base_amount: null, base_currency: null };
    const supabase = buildSupabaseMock(
      [
        { ...row, date: '2026-01-10', base_amount: 100 },
        { ...waiting, date: '2026-02-10' },
      ],
      [{ ...waiting, date: '2025-12-10' }]
    );
    const result = await getAnnualizedProjections(supabase, 'user-1', 'EUR');
    expect(result).toMatchObject({ months_analyzed: 1, baseCurrency: 'EUR', pendingCount: 2 });
    expect(result.projections).toMatchObject([
      { monthly_avg: 100, annual_projection: 1200, transaction_count: 1, trend: 'new' },
    ]);
  });

  it('the expenses whose category the person cannot read have one projection without a name', async () => {
    const supabase = buildSupabaseMock(
      [
        {
          category_id: 'gone',
          categories: null,
          date: '2026-01-10',
          base_amount: 1,
          base_currency: 'EUR',
        },
      ],
      []
    );
    const { projections } = await getAnnualizedProjections(supabase, 'user-1', 'EUR');
    expect(projections).toMatchObject([
      { category_id: 'none', category_name: null, annual_projection: 12 },
    ]);
  });
});
