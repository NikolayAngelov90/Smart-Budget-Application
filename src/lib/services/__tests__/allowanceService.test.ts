/**
 * allowanceService tests — Story 13.6
 * Mocked Supabase (service boundary). Real owner-only RLS is covered by the harness
 * (allowance.rls.test.ts), not here.
 */

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { createClient } from '@/lib/supabase/server';
import {
  deleteAllowance,
  getAllowance,
  getAllowanceStatus,
  upsertAllowance,
} from '@/lib/services/allowanceService';
import { NotHouseholdMemberError } from '@/lib/services/householdService';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

const ALLOWANCE = {
  id: 'allw-1',
  user_id: 'user-1',
  household_id: 'h-1',
  monthly_amount: 200,
  currency: 'EUR',
  created_at: '2026-06-05T00:00:00Z',
  updated_at: '2026-06-05T00:00:00Z',
};

/**
 * MIGRATED to `@/test-utils/supabaseChain`. `clientWith(byTable)` maps directly
 * onto the factory's `tables` option.
 *
 * ONE DIFFERENCE, checked rather than assumed: the hand-rolled default for an
 * UNLISTED table was `{ data: null }`; the factory's is `{ data: [] }`, reshaped
 * to null only on single/maybeSingle. That would change a LIST query on an
 * unlisted table from null to []. No test in this file does that - the
 * negative-amount test returns before from(), and every other test lists the
 * tables its path touches - so the difference cannot change an outcome here.
 *
 * CONTROL-ARM FILE: allowanceService rethrows (logging first), nothing swallowed.
 */
function clientWith(byTable: Record<string, { data: unknown; error: unknown }>) {
  return createSupabaseMock({ tables: byTable as never });
}

beforeEach(() => jest.clearAllMocks());

const MEMBER = { data: { household_id: 'h-1' }, error: null };
const FORMER = { ...ALLOWANCE, id: 'allw-0', household_id: 'h-0', monthly_amount: 90 };

describe('the allowance rows could not be read or deleted: an error, not "none" and not done', () => {
  it.each([
    ['getAllowance', () => getAllowance('user-1')],
    ['deleteAllowance', () => deleteAllowance('user-1')],
  ])('%s', async (_, act) => {
    mockCreateClient.mockResolvedValue(
      clientWith({
        household_members: MEMBER,
        personal_allowances: { data: null, error: { message: 'down' } },
      }).client as never
    );
    await expect(act()).rejects.toThrow('allowance');
  });
});

describe('getAllowance', () => {
  const given = (household_members: unknown, rows: unknown[]) =>
    mockCreateClient.mockResolvedValue(
      clientWith({
        household_members: household_members as never,
        personal_allowances: { data: rows, error: null },
      }).client as never
    );

  it('returns the row when present', async () => {
    given(MEMBER, [ALLOWANCE]);
    expect(await getAllowance('user-1')).toEqual(ALLOWANCE);
  });

  it('returns null when none exists', async () => {
    given(MEMBER, []);
    expect(await getAllowance('user-1')).toBeNull();
  });

  it('after a move: the one of the household they are in now, whatever the order of the rows', async () => {
    given(MEMBER, [FORMER, ALLOWANCE]);
    expect(await getAllowance('user-1')).toEqual(ALLOWANCE);
    given(MEMBER, [ALLOWANCE, FORMER]);
    expect(await getAllowance('user-1')).toEqual(ALLOWANCE);
  });

  it('after a move, none set here yet: none, never the old amount', async () => {
    given(MEMBER, [FORMER]);
    expect(await getAllowance('user-1')).toBeNull();
  });

  it('in no household: none, although a former one left its row', async () => {
    given({ data: null, error: null }, [FORMER]);
    expect(await getAllowance('user-1')).toBeNull();
  });

  it('a failed membership lookup is an error, not "none set"', async () => {
    given({ data: null, error: { message: 'down' } }, [ALLOWANCE]);
    await expect(getAllowance('user-1')).rejects.toThrow('Failed to load household membership');
  });
});

describe('deleteAllowance', () => {
  it('deletes the one of the current household, and no other', async () => {
    const db = clientWith({
      household_members: MEMBER,
      personal_allowances: { data: null, error: null },
    });
    mockCreateClient.mockResolvedValue(db.client as never);
    await deleteAllowance('user-1');
    expect(db.allCallsTo('personal_allowances', 'delete')).toHaveLength(1);
    expect(db.allCallsTo('personal_allowances', 'eq')).toEqual([
      ['user_id', 'user-1'],
      ['household_id', 'h-1'],
    ]);
  });

  it('in no household: deletes nothing', async () => {
    const db = clientWith({ household_members: { data: null, error: null } });
    mockCreateClient.mockResolvedValue(db.client as never);
    await deleteAllowance('user-1');
    expect(db.allCallsTo('personal_allowances', 'delete')).toHaveLength(0);
  });
});

describe('upsertAllowance', () => {
  it('rejects a negative amount without touching the DB', async () => {
    const db = clientWith({});
    mockCreateClient.mockResolvedValue(db.client as never);
    await expect(upsertAllowance('user-1', { monthly_amount: -5 })).rejects.toThrow(/non-negative/);
    expect(db.from).not.toHaveBeenCalled();
  });

  it('throws NotHouseholdMemberError when the caller has no household', async () => {
    mockCreateClient.mockResolvedValue(
      clientWith({ household_members: { data: null, error: null } }).client as never
    );
    await expect(upsertAllowance('user-1', { monthly_amount: 100 })).rejects.toBeInstanceOf(
      NotHouseholdMemberError
    );
  });

  it('upserts and returns the allowance for a member', async () => {
    mockCreateClient.mockResolvedValue(
      clientWith({
        household_members: { data: { household_id: 'h-1' }, error: null },
        personal_allowances: { data: ALLOWANCE, error: null },
      }).client as never
    );
    const result = await upsertAllowance('user-1', { monthly_amount: 200, currency: 'EUR' });
    expect(result).toEqual(ALLOWANCE);
  });

  it('falls back to the default currency for an unsupported code', async () => {
    const db = clientWith({
      household_members: { data: { household_id: 'h-1' }, error: null },
      personal_allowances: { data: ALLOWANCE, error: null },
    });
    mockCreateClient.mockResolvedValue(db.client as never);
    await upsertAllowance('user-1', { monthly_amount: 200, currency: 'ZZZ' });
    // The factory records the upsert directly; no digging through from()'s
    // mock results for whichever chain happened to receive it.
    const upserted = db.callsTo('personal_allowances', 'upsert')[0]![0] as { currency: string };
    expect(upserted.currency).toBe('EUR');
  });
});

describe('getAllowanceStatus', () => {
  it('returns zeroed status when there is no allowance', async () => {
    mockCreateClient.mockResolvedValue(
      clientWith({ personal_allowances: { data: null, error: null } }).client as never
    );
    expect(await getAllowanceStatus('user-1')).toEqual({
      allowance: null,
      spent: 0,
      remaining: null,
      pendingCount: 0,
    });
  });

  it('sums the current-month allowance spend and computes remaining', async () => {
    // First createClient call → getAllowance; second → the spend query.
    mockCreateClient
      .mockResolvedValueOnce(
        clientWith({
          household_members: MEMBER,
          personal_allowances: { data: [ALLOWANCE], error: null },
        }).client as never
      )
      .mockResolvedValueOnce(
        clientWith({
          transactions: {
            data: [
              // Stored amounts, not the entered ones (30 USD is 27.5 EUR here).
              {
                type: 'expense',
                currency: 'USD',
                amount: 30,
                base_amount: 27.5,
                base_currency: 'EUR',
              },
              {
                type: 'expense',
                currency: 'EUR',
                amount: 20.5,
                base_amount: 20.5,
                base_currency: 'EUR',
              },
              {
                type: 'expense',
                currency: 'USD',
                amount: 9,
                base_amount: null,
                base_currency: null,
              },
            ],
            error: null,
          },
        }).client as never
      );
    const status = await getAllowanceStatus('user-1');
    expect(status.allowance).toEqual(ALLOWANCE);
    expect(status.spent).toBe(48);
    expect(status.remaining).toBe(152);
    expect(status.pendingCount).toBe(1);
  });
});
