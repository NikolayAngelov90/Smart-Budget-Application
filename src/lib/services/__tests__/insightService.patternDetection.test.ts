/**
 * insightService — Pattern Detection Integration Smoke Tests
 * Story 12.1: Spending Anomaly & Trend Detection
 *
 * Verifies that detectSpendingAnomalies and detectNewHighSpendCategories
 * are actually invoked from generateInsights when transaction data exists.
 */

// ============================================================================
// MOCKS — pattern detection (must be before imports)
// ============================================================================

const mockDetectAnomalies = jest.fn().mockReturnValue([]);
const mockDetectNewHigh = jest.fn().mockReturnValue([]);

jest.mock('@/lib/ai/patternDetection', () => ({
  detectSpendingAnomalies: (...args: unknown[]) => mockDetectAnomalies(...args),
  detectNewHighSpendCategories: (...args: unknown[]) => mockDetectNewHigh(...args),
}));

jest.mock('@/lib/ai/insightRules', () => ({
  detectSpendingIncrease: jest.fn().mockReturnValue(null),
  recommendBudgetLimit: jest.fn().mockReturnValue(null),
  // hp-10: returns an ARRAY (one insight per outlier); the service spreads it.
  flagUnusualExpense: jest.fn().mockReturnValue([]),
  generatePositiveReinforcement: jest.fn().mockReturnValue(null),
  executeRulesForCategory: jest.fn().mockReturnValue([]),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

// ============================================================================
// SUPABASE MOCK — per-table routing
// ============================================================================

const fakeTx = {
  id: 'tx-1',
  user_id: 'user-abc',
  category_id: 'cat-1',
  amount: 100,
  base_amount: 107.04,
  base_currency: 'USD',
  type: 'expense',
  date: '2026-06-01',
  notes: null,
  currency: 'USD',
  exchange_rate: null,
  created_at: '2026-06-01T00:00:00Z',
  updated_at: '2026-06-01T00:00:00Z',
};

const fakeCat = {
  id: 'cat-1',
  user_id: 'user-abc',
  name: 'Dining',
  color: '#000',
  type: 'expense',
  is_predefined: false,
  created_at: '2026-01-01T00:00:00Z',
};

/*
 * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. Four hand-built chains
 * (transactions, categories, user_profiles, insights) dispatched by a table-name
 * `mockFrom` become one factory client per test. `insights` answers `[]`: the
 * factory reshapes that to null for the watermark's maybeSingle() (no previous
 * run, so no sweep) and returns [] for the awaited re-read - what the
 * hand-rolled thenable chain did.
 */
import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));

const USD = { data: { preferences: { currency_format: 'USD' } }, error: null };
function wireClients(transactions: unknown[] = [fakeTx], profile: unknown = USD) {
  const db = createSupabaseMock({
    tables: {
      transactions: { data: transactions, error: null },
      categories: { data: [fakeCat], error: null },
      // the user's display currency (Story 12.x currency fix)
      user_profiles: profile as never,
      insights: { data: [], error: null },
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  (createServiceRoleClient as jest.Mock).mockReturnValue(db.client);
  return db;
}

// ============================================================================
// TESTS
// ============================================================================

describe('generateInsights — pattern detection wiring (Story 12.1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDetectAnomalies.mockReturnValue([]);
    mockDetectNewHigh.mockReturnValue([]);
    wireClients();
  });

  it('calls detectSpendingAnomalies when generateInsights runs with data', async () => {
    const { generateInsights } = await import('@/lib/services/insightService');
    await generateInsights('user-abc', true);
    expect(mockDetectAnomalies).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-abc' })
    );
  });

  it('calls detectNewHighSpendCategories when generateInsights runs with data', async () => {
    const { generateInsights } = await import('@/lib/services/insightService');
    await generateInsights('user-abc', true);
    expect(mockDetectNewHigh).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-abc' }));
  });

  it('MUST-FIND: the rules get the STORED amounts, and no category that is still waiting', async () => {
    wireClients([
      fakeTx,
      { ...fakeTx, id: 'tx-2', category_id: 'cat-2', base_amount: 5 },
      { ...fakeTx, id: 'tx-3', category_id: 'cat-2', base_amount: null, base_currency: null },
    ]);
    const { generateInsights } = await import('@/lib/services/insightService');
    await generateInsights('user-abc', true);
    expect(mockDetectAnomalies.mock.calls[0]![0]).toMatchObject({
      currency: 'USD',
      transactions: [{ id: 'tx-1', base_amount: 107.04 }],
    });
    expect(mockDetectAnomalies.mock.calls[0]![0].transactions).toHaveLength(1);
  });

  it('MUST-FIND: every insight is stored with the currency its amounts are in', async () => {
    const db = wireClients();
    mockDetectAnomalies.mockReturnValue([
      {
        user_id: 'user-abc',
        type: 'spending_anomaly',
        priority: 4,
        title: 't',
        description: 'd',
        metadata: { category_id: 'cat-1', current_amount: 107.04 },
        is_dismissed: false,
      },
    ]);
    const { generateInsights } = await import('@/lib/services/insightService');
    await generateInsights('user-abc', true);
    expect(db.allCallsTo('insights', 'upsert')[0]![0]).toMatchObject([
      { metadata: { category_id: 'cat-1', current_amount: 107.04, currency: 'USD' } },
    ]);
  });

  it('an unreadable base currency is an error, never insights in euro', async () => {
    wireClients([fakeTx], { data: null, error: { message: 'down' } });
    const { generateInsights } = await import('@/lib/services/insightService');
    await expect(generateInsights('user-abc', true)).rejects.toThrow('base currency');
  });
});
