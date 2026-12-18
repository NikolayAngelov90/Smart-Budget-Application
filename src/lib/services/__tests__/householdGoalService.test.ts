/**
 * householdGoalService tests — Story 13.9
 * Mocked Supabase. Real RLS/RPC behavior covered by household-goals.rls.test.ts.
 *
 * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. The hand-rolled `chain`
 * answered PER TERMINAL - one `goals` chain returned the lookup row from
 * maybeSingle() and the recomputed total from single() - because one object
 * served every from() call. Production makes those as SEPARATE from() calls,
 * so they are per-table queues in call order: goals [lookup, update],
 * goal_contributions [insert, sum].
 */

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/services/savingsTransactionService', () => ({
  logSavingsContribution: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/services/pushService', () => ({ dispatchCategorizedPush: jest.fn() }));
jest.mock('@/lib/services/ecbRates', () => ({ fetchEcbRates: jest.fn() }));

import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { dispatchCategorizedPush } from '@/lib/services/pushService';
import { logSavingsContribution } from '@/lib/services/savingsTransactionService';
import { createSupabaseMock, type QueryResult } from '@/test-utils/supabaseChain';
import {
  getHouseholdGoals,
  createHouseholdGoal,
  contributeToHouseholdGoal,
  GoalNotFoundError,
} from '@/lib/services/householdGoalService';
import { NotHouseholdMemberError } from '@/lib/services/householdService';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockServiceClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;
const mockLogSavings = logSavingsContribution as jest.MockedFunction<typeof logSavingsContribution>;

/** A factory client; an array is a queue consumed in from() order. */
function db(
  tables: Record<string, QueryResult | QueryResult[]>,
  rpcResult: unknown = { data: [], error: null }
) {
  const m = createSupabaseMock({ tables });
  (m.client.rpc as jest.Mock).mockResolvedValue(rpcResult);
  return m;
}

beforeEach(() => jest.clearAllMocks());

describe('createHouseholdGoal', () => {
  it('rejects a non-positive target without touching the DB', async () => {
    await expect(createHouseholdGoal('u', { name: 'X', target_amount: 0 })).rejects.toThrow(
      /greater than 0/
    );
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('throws NotHouseholdMemberError when the caller has no household', async () => {
    mockCreateClient.mockResolvedValue(
      db({ household_members: { data: null, error: null } }).client
    );

    await expect(
      createHouseholdGoal('u', { name: 'X', target_amount: 100 })
    ).rejects.toBeInstanceOf(NotHouseholdMemberError);
  });

  it('creates a shared goal for a member', async () => {
    mockCreateClient.mockResolvedValue(
      db({ household_members: { data: { household_id: 'h' }, error: null } }).client
    );
    const GOAL = { id: 'g1', household_id: 'h', name: 'Vacation', target_amount: 1000 };
    mockServiceClient.mockReturnValue(db({ goals: { data: GOAL, error: null } }).client);

    const result = await createHouseholdGoal('u', { name: 'Vacation', target_amount: 1000 });
    expect(result).toEqual(GOAL);
  });

  // spec-cyrillic-names: the service checks with the shared rule, not its own copy.
  it('stores the name normalised by the shared rule', async () => {
    mockCreateClient.mockResolvedValue(
      db({ household_members: { data: { household_id: 'h' }, error: null } }).client
    );
    const admin = db({ goals: { data: { id: 'g1' }, error: null } });
    mockServiceClient.mockReturnValue(admin.client);
    await createHouseholdGoal('u', { name: '  Ваканция   на  морето ', target_amount: 1000 });
    expect(admin.allCallsTo('goals', 'insert')).toEqual([
      [expect.objectContaining({ name: 'Ваканция на морето' })],
    ]);
  });

  it.each([
    ['Хра\u200Bна', 'Goal name contains characters that are not allowed'],
    ['   ', 'Goal name is required'],
    ['ж'.repeat(101), 'Goal name must be 100 characters or fewer'],
  ])('refuses %j before touching the DB', async (name, message) => {
    await expect(createHouseholdGoal('u', { name, target_amount: 100 })).rejects.toThrow(message);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});

describe('contributeToHouseholdGoal', () => {
  it('rejects a non-positive amount', async () => {
    await expect(contributeToHouseholdGoal('u', 'g1', { amount: 0 })).rejects.toThrow(
      /greater than 0/
    );
  });

  it('throws GoalNotFoundError for a missing or non-shared goal', async () => {
    mockServiceClient.mockReturnValue(db({ goals: { data: null, error: null } }).client);

    await expect(contributeToHouseholdGoal('u', 'g1', { amount: 50 })).rejects.toBeInstanceOf(
      GoalNotFoundError
    );
  });

  it('throws NotHouseholdMemberError when caller is not in the goal’s household', async () => {
    mockServiceClient.mockReturnValue(
      db({
        goals: { data: { id: 'g1', name: 'V', household_id: 'h' }, error: null },
        household_members: { data: null, error: null }, // not a member
      }).client
    );

    await expect(contributeToHouseholdGoal('u', 'g1', { amount: 50 })).rejects.toBeInstanceOf(
      NotHouseholdMemberError
    );
  });

  it('records the contribution, logs the Savings expense, and recomputes the total', async () => {
    const admin = db({
      goals: [
        { data: { id: 'g1', name: 'Vacation', household_id: 'h', currency: 'EUR' }, error: null }, // lookup
        { data: { id: 'g1', current_amount: 150 }, error: null }, // recompute update
      ],
      household_members: { data: { id: 'm' }, error: null },
      goal_contributions: [
        { data: { id: 'gc1', goal_amount: 50 }, error: null }, // insert
        { data: [{ goal_amount: 100 }, { goal_amount: 50 }], error: null }, // the SUM read
      ],
    });
    mockCreateClient.mockResolvedValue(
      db({
        user_profiles: { data: { preferences: { currency_format: 'EUR' } }, error: null },
      }).client
    );
    mockServiceClient.mockReturnValue(admin.client);

    const result = await contributeToHouseholdGoal('u', 'g1', { amount: 50 });
    expect(mockLogSavings).toHaveBeenCalledTimes(1);
    expect(mockLogSavings.mock.calls[0]![1]).toMatchObject({
      amount: 50,
      goalContributionId: 'gc1',
      goalName: 'Vacation',
    });
    expect((result as { current_amount: number }).current_amount).toBe(150);
    // recompute updated goals with SUM(100+50)=150 - on THIS goal
    expect(admin.callsTo('goals', 'update', 1)).toEqual([[{ current_amount: 150 }]]);
    expect(admin.callsTo('goals', 'eq', 1)).toContainEqual(['id', 'g1']);
  });
});

describe('contributeToHouseholdGoal in a second currency (currencies step 3)', () => {
  const { fetchEcbRates } = jest.requireMock('@/lib/services/ecbRates') as {
    fetchEcbRates: jest.Mock;
  };

  /** A member on USD; the goal is fixed in its creator's EUR. */
  const setup = () => {
    mockCreateClient.mockResolvedValue(
      db({ user_profiles: { data: { preferences: { currency_format: 'USD' } }, error: null } })
        .client
    );
    const admin = db({
      goals: [
        {
          data: { id: 'g1', name: 'Trip', household_id: 'h', target_amount: 1000, currency: 'EUR' },
          error: null,
        },
        { data: { id: 'g1', current_amount: 143 }, error: null },
      ],
      household_members: { data: { id: 'm' }, error: null },
      goal_contributions: [
        { data: { id: 'gc2', goal_amount: 43 }, error: null },
        { data: [{ goal_amount: 100 }, { goal_amount: 43 }], error: null },
      ],
    });
    mockServiceClient.mockReturnValue(admin.client);
    return admin;
  };

  it('stores what was paid, the rate and the goal amount; the total is SUM(goal_amount)', async () => {
    const admin = setup();
    fetchEcbRates.mockResolvedValue(new Map([['EUR', { rate: 0.86, rateDate: '2026-12-17' }]]));

    await contributeToHouseholdGoal('u', 'g1', { amount: 50 });

    expect(admin.callsTo('goal_contributions', 'insert', 0)[0]![0]).toMatchObject({
      amount: 50,
      currency: 'USD',
      rate: 0.86,
      rate_date: '2026-12-17',
    });
    expect(admin.callsTo('goal_contributions', 'select', 1)).toEqual([['goal_amount']]);
    expect(admin.callsTo('goals', 'update', 1)).toEqual([[{ current_amount: 143 }]]);
    // The Savings expense is the 50 the member paid, in their USD.
    expect(mockLogSavings.mock.calls[0]![1]).toMatchObject({ amount: 50, currency: 'USD' });
  });

  it('must-find: no rate today -> refused before anything is written', async () => {
    const admin = setup();
    fetchEcbRates.mockResolvedValue(null);

    await expect(contributeToHouseholdGoal('u', 'g1', { amount: 50 })).rejects.toThrow(
      'No ECB rate from USD to EUR today'
    );
    expect(admin.allCallsTo('goal_contributions', 'insert')).toEqual([]);
    expect(admin.allCallsTo('goals', 'update')).toEqual([]);
    expect(mockLogSavings).not.toHaveBeenCalled();
  });
});

describe('a shared-goal milestone', () => {
  /** A goal of 1000 whose contributions now add up to `total`, the last one of 100. */
  const contributeUpTo = async (total: number, paid = 100, inGoalCurrency = 100) => {
    mockCreateClient.mockResolvedValue(
      db({ user_profiles: { data: { preferences: {} }, error: null } }).client
    );
    const admin = db({
      goals: [
        {
          data: { id: 'g1', name: 'Море', household_id: 'h', target_amount: 1000, currency: 'EUR' },
          error: null,
        },
        { data: { id: 'g1', current_amount: total }, error: null },
      ],
      household_members: [
        { data: { id: 'm' }, error: null },
        { data: [{ user_id: 'other-1' }, { user_id: 'other-2' }], error: null },
      ],
      goal_contributions: [
        { data: { id: 'gc1', goal_amount: inGoalCurrency }, error: null },
        {
          data: [{ goal_amount: total - inGoalCurrency }, { goal_amount: inGoalCurrency }],
          error: null,
        },
      ],
    });
    mockServiceClient.mockReturnValue(admin.client);
    await contributeToHouseholdGoal('u', 'g1', { amount: paid });
    return admin;
  };

  it('tells every other member which percentage of which goal was reached', async () => {
    const admin = await contributeUpTo(500);
    expect(admin.allCallsTo('household_members', 'neq')).toContainEqual(['user_id', 'u']);
    const push = {
      type: 'milestone',
      message: { event: 'goal_milestone', percent: 50, goal: 'Море' },
      data: { url: '/household' },
    };
    expect((dispatchCategorizedPush as jest.Mock).mock.calls).toEqual([
      ['other-1', 'household', push],
      ['other-2', 'household', push],
    ]);
  });

  it('the crossing is measured in the GOAL’S currency, never the amount paid', async () => {
    // 3 paid, 5 in the goal's currency: the goal went 499 -> 504 and crossed 50%.
    // Measured with the 3 paid it would read 501 -> 504, which crosses nothing.
    await contributeUpTo(504, 3, 5);
    expect(dispatchCategorizedPush).toHaveBeenCalled();
  });

  it('says nothing between milestones', async () => {
    await contributeUpTo(450);
    expect(dispatchCategorizedPush).not.toHaveBeenCalled();
  });
});

describe('getHouseholdGoals', () => {
  it('returns [] when the caller has no household', async () => {
    mockCreateClient.mockResolvedValue(
      db({ household_members: { data: null, error: null } }).client
    );
    expect(await getHouseholdGoals('u')).toEqual([]);
  });

  it('attaches the per-member breakdown to each goal', async () => {
    const GOAL = {
      id: 'g1',
      household_id: 'h',
      name: 'Vacation',
      target_amount: 1000,
      current_amount: 150,
    };
    mockCreateClient.mockResolvedValue(
      db(
        {
          household_members: { data: { household_id: 'h' }, error: null },
          goals: { data: [GOAL], error: null },
        },
        { data: [{ user_id: 'u', email: 'a@x.test', contributed: 100 }], error: null }
      ).client
    );

    const result = await getHouseholdGoals('u');
    expect(result).toHaveLength(1);
    expect(result[0]!.goal).toEqual(GOAL);
    expect(result[0]!.breakdown).toEqual([{ user_id: 'u', email: 'a@x.test', contributed: 100 }]);
  });
});
