/**
 * /api/values/spending route tests — Story 14.2
 */

/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    })),
  },
}));

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
}));

jest.mock('@/lib/services/valuesService', () => ({
  getValuesPlan: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createClient } from '@/lib/supabase/server';
import { getValuesPlan } from '@/lib/services/valuesService';
import { GET } from '../spending/route';
import { createSupabaseMock } from '@/test-utils/supabaseChain';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockGetPlan = getValuesPlan as jest.MockedFunction<typeof getValuesPlan>;

// MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`: the factory supplies auth for
// `user` (null -> unauthenticated) and answers per table.
const USD = { data: { preferences: { currency_format: 'USD' } }, error: null };
function client(
  user: object | null,
  txResult: { data: unknown; error: unknown },
  profile: { data: unknown; error: unknown } = USD
) {
  const db = createSupabaseMock({
    user: user as { id: string } | null,
    tables: { transactions: txResult, user_profiles: profile },
  });
  mockCreateClient.mockResolvedValue(db.client as never);
  return db;
}

beforeEach(() => jest.clearAllMocks());

describe('GET /api/values/spending', () => {
  it('returns 401 when unauthenticated', async () => {
    client(null, { data: [], error: null });
    expect((await GET()).status).toBe(401);
    expect(mockGetPlan).not.toHaveBeenCalled();
  });

  it('short-circuits to hasPlan=false when there is no values plan (no aggregation)', async () => {
    const db = client({ id: 'user-1' }, { data: [], error: null });
    mockGetPlan.mockResolvedValue([]);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: { hasPlan: false },
      baseCurrency: 'USD',
      pendingCount: 0,
    });
    expect(db.allCallsTo('transactions', 'select')).toEqual([]); // never queried
  });

  it('adds the STORED amounts of this month per value, against the last month', async () => {
    // `transactions.date` is a DATE column → 'YYYY-MM-DD' strings.
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const current = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-15`;
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previous = `${prevMonth.getFullYear()}-${pad(prevMonth.getMonth() + 1)}-15`;
    // The entered amount (1) is never what is added.
    const row = (category_id: string, date: string, base_amount: number | null) => ({
      category_id,
      date,
      type: 'expense',
      currency: 'EUR',
      amount: 1,
      base_amount,
      base_currency: base_amount === null ? null : 'USD',
    });
    const db = client(
      { id: 'user-1' },
      {
        data: [
          row('cA', current, 100),
          row('cA', current, 30),
          row('cA', previous, 80),
          row('cOther', current, 50), // unassigned
          row('cA', current, null), // not converted yet: counted, not added
          row('cA', previous, null),
        ],
        error: null,
      }
    );
    mockGetPlan.mockResolvedValue([
      { id: 'v1', name: 'Health', priority: 0, category_ids: ['cA'] },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const { data: view, baseCurrency, pendingCount } = await res.json();

    expect({ baseCurrency, pendingCount }).toEqual({ baseCurrency: 'USD', pendingCount: 2 });
    expect(view.hasPlan).toBe(true);
    expect(view.totalSpend).toBe(180); // 100 + 30 + 50 (current only)
    expect(view.values[0]).toMatchObject({ id: 'v1', amount: 130, percentage: 72 }); // 130/180
    // current 130 vs previous 80 = +62.5% → up
    expect(view.values[0]).toMatchObject({ trendDirection: 'up', trendPct: 63 });
    expect(view.unassigned).toEqual({ amount: 50, percentage: 28 });
    expect(db.allCallsTo('transactions', 'select')).toEqual([
      ['category_id, date, type, currency, base_amount, base_currency'],
    ]);
  });

  it.each(['the transactions', 'the currency'])(
    'returns 500 when %s cannot be read',
    async (what) => {
      const down = { data: null, error: { message: 'db down' } };
      const none = { data: [], error: null };
      if (what === 'the transactions') client({ id: 'user-1' }, down);
      else client({ id: 'user-1' }, none, down);
      mockGetPlan.mockResolvedValue([
        { id: 'v1', name: 'Health', priority: 0, category_ids: ['cA'] },
      ]);
      expect((await GET()).status).toBe(500);
    }
  );
});
