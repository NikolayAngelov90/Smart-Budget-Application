/**
 * Re-engagement Service Tests — Story 12.6 / FR8
 */

const mockBuild = jest.fn();
// The day of the person's latest expense (Niki, 2026-12-25: what tells a kept subscription that
// stopped from a person who recorded nothing). Yesterday by default.
const mockLatestExpenseOn = jest.fn();
jest.mock('@/lib/subscriptions/latestExpense', () => ({
  getLatestExpenseOn: (...args: unknown[]) => mockLatestExpenseOn(...args),
}));
jest.mock('@/lib/ai/reengagementAnalysis', () => ({
  buildReengagementSummary: (...args: unknown[]) => mockBuild(...args),
}));

jest.mock('@/lib/utils/date', () => ({
  toLocalISODate: (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
}));

import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { getReengagementSummary } from '../reengagementService';
import { localDayAgo } from '@/test-utils/calendarDays';

const TODAY = new Date('2026-06-15T12:00:00');

const SUMMARY = {
  lapsed_days: 30,
  last_active_date: '2026-05-16',
  typical_monthly_spend: 300,
  active_subscription_count: 0,
  active_subscription_monthly_total: 0,
  goals: [],
  recommended_action: 'Log your latest expenses to refresh your insights.',
};

/**
 * MIGRATED to `@/test-utils/supabaseChain`. The hand-rolled builder answered a
 * fixed list of six methods and resolved EVERY awaited list query to `[]`
 * regardless of table. The factory does the same by default - unconfigured
 * tables resolve empty - so only the table the test actually varies is
 * configured.
 *
 * `transactions` is queried TWICE: the `.maybeSingle()` for last activity, then
 * the six-month history list inside Promise.all. A two-entry queue, consumed in
 * from() order.
 *
 * CONTROL-ARM FILE: reengagementService rethrows every error, so a missing chain
 * method would fail a test rather than be absorbed.
 */
function makeSupabase(opts: { lastTxRow?: object | null }) {
  const { lastTxRow = null } = opts;
  return createSupabaseMock({
    tables: {
      transactions: [
        { data: lastTxRow, error: null },
        { data: [], error: null },
      ],
    },
  });
}

beforeEach(() => {
  mockLatestExpenseOn.mockResolvedValue(localDayAgo(1));
});

describe('getReengagementSummary', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBuild.mockReturnValue(SUMMARY);
  });

  it('returns null for a brand-new user (no transactions)', async () => {
    const supabase = makeSupabase({ lastTxRow: null });
    const result = await getReengagementSummary(supabase.client, 'u1', null, TODAY);
    expect(result).toBeNull();
    expect(mockBuild).not.toHaveBeenCalled();
  });

  it('returns null when the user logged within the last 14 days', async () => {
    const supabase = makeSupabase({ lastTxRow: { created_at: '2026-06-10T00:00:00Z' } }); // 5 days ago
    const result = await getReengagementSummary(supabase.client, 'u1', null, TODAY);
    expect(result).toBeNull();
    expect(mockBuild).not.toHaveBeenCalled();
  });

  it('returns null when already dismissed for the current lapse', async () => {
    const supabase = makeSupabase({ lastTxRow: { created_at: '2026-05-01T00:00:00Z' } }); // 45 days ago
    const prefs = { reengagement_dismissed_at: '2026-06-01T00:00:00Z' }; // after last activity
    const result = await getReengagementSummary(supabase.client, 'u1', prefs, TODAY);
    expect(result).toBeNull();
    expect(mockBuild).not.toHaveBeenCalled();
  });

  it('returns the summary when lapsed >= 14 days and not dismissed', async () => {
    const supabase = makeSupabase({ lastTxRow: { created_at: '2026-05-01T00:00:00Z' } });
    const result = await getReengagementSummary(supabase.client, 'u1', null, TODAY);
    expect(result).toEqual({ ...SUMMARY, baseCurrency: 'EUR', pendingCount: 0 });
    expect(mockBuild).toHaveBeenCalled();
  });

  it('shows again after a new lapse even if dismissed earlier (dismissed < lastActivity)', async () => {
    const supabase = makeSupabase({ lastTxRow: { created_at: '2026-05-20T00:00:00Z' } }); // 26 days ago
    const prefs = { reengagement_dismissed_at: '2026-04-01T00:00:00Z' }; // before last activity
    const result = await getReengagementSummary(supabase.client, 'u1', prefs, TODAY);
    expect(result).toEqual({ ...SUMMARY, baseCurrency: 'EUR', pendingCount: 0 });
  });

  it('MUST-FIND: adds stored amounts only, and counts what has none yet', async () => {
    const expense = { date: '2026-04-02', type: 'expense', currency: 'EUR', amount: 1 };
    const sub = { frequency: 'monthly', status: 'active', last_seen_at: '2026-06-01T00:00:00Z' };
    const db = createSupabaseMock({
      tables: {
        transactions: [
          { data: { created_at: '2026-05-01T00:00:00Z' }, error: null },
          {
            data: [
              { ...expense, base_amount: 50 },
              { ...expense, base_amount: null },
            ],
            error: null,
          },
          { data: { base_rate: 1.0704 }, error: null }, // EUR -> USD, the newest stored one
          { data: null, error: null }, // GBP: none
        ],
        detected_subscriptions: {
          data: [
            { ...sub, estimated_amount: 10, currency: 'EUR' },
            { ...sub, estimated_amount: 7, currency: 'USD' },
            { ...sub, estimated_amount: 5, currency: 'GBP' },
          ],
          error: null,
        },
        user_profiles: { data: { preferences: { currency_format: 'USD' } }, error: null },
      },
    });
    const result = await getReengagementSummary(db.client, 'u1', null, TODAY);
    const { historicalTransactions, subscriptions } = mockBuild.mock.calls[0]![0];
    expect(historicalTransactions).toMatchObject([{ base_amount: 50 }]);
    expect(subscriptions).toMatchObject([
      { estimated_amount: 10.7, currency: 'EUR' },
      { estimated_amount: 7, currency: 'USD' },
    ]);
    // One expense and the GBP subscription; the count of subscriptions has all three.
    expect(result).toMatchObject({
      baseCurrency: 'USD',
      pendingCount: 2,
      active_subscription_count: 3,
    });
    // Active and kept count; a removed ('dismissed') one never does.
    expect(db.allCallsTo('detected_subscriptions', 'eq')).toEqual([['user_id', 'u1']]);
    expect(db.allCallsTo('detected_subscriptions', 'in')).toEqual([['status', ['active', 'kept']]]);
    expect(db.allCallsTo('transactions', 'eq')).toEqual(
      expect.arrayContaining([
        ['currency', 'EUR'],
        ['base_currency', 'USD'],
      ])
    );
  });

  it('counts by the one shared rule: kept ones too, not overdue ones', async () => {
    const row = (id: string, status: string, last_seen_at: string) => ({
      id,
      frequency: 'monthly',
      status,
      last_seen_at,
      estimated_amount: 10,
      currency: 'EUR',
    });
    const makeDb = () =>
      createSupabaseMock({
        tables: {
          transactions: [
            { data: { created_at: '2026-05-01T00:00:00Z' }, error: null },
            { data: [], error: null },
          ],
          detected_subscriptions: {
            data: [
              row('active', 'active', '2026-06-01T00:00:00Z'),
              row('kept', 'kept', '2026-06-01T00:00:00Z'),
              // 2026-04-01 -> 2026-06-15: 75 days, more than 45 for a monthly one.
              row('kept-overdue', 'kept', '2026-04-01T00:00:00Z'),
            ],
            error: null,
          },
          user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
        },
      });
    const db = makeDb();

    const result = await getReengagementSummary(db.client, 'u1', null, TODAY);
    const { subscriptions } = mockBuild.mock.calls[0]![0];
    expect(subscriptions.map((s: { id: string }) => s.id)).toEqual(['active', 'kept']);
    expect(result).toMatchObject({ active_subscription_count: 2 });
    expect(mockLatestExpenseOn).toHaveBeenCalledWith(db.client, 'u1');

    // Someone back after a long absence who recorded nothing since its due day: it has not
    // shown it stopped, so it still counts (Niki, 2026-12-25, instead of a welcome-back exception).
    mockBuild.mockClear();
    mockLatestExpenseOn.mockResolvedValue(null);
    await getReengagementSummary(makeDb().client, 'u1', null, TODAY);
    expect(mockBuild.mock.calls[0]![0].subscriptions.map((s: { id: string }) => s.id)).toEqual([
      'active',
      'kept',
      'kept-overdue',
    ]);
  });
});
