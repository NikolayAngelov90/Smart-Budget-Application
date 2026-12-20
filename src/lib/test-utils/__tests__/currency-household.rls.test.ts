/**
 * @jest-environment node
 *
 * Currencies, step 6: the household totals are in the OWNER's base currency, on the
 * real database. The owner is on euro and the member on dollars, so adding the entered
 * amounts, or using the member's own currency, gives another answer.
 *
 * Then the owner deletes their account: the household goes to the member, and its
 * currency with it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  rlsDescribe,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';
import { toLocalISODate } from '@/lib/utils/date';

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const email = (who: string) => `rls-hc-${who}-${stamp}@example.test`;
const TODAY = toLocalISODate(new Date());
type Id = { id: string };

rlsDescribe('Currencies: the household totals', () => {
  let svc: SupabaseClient;
  const ids: Record<string, string> = {};

  const must = async <T>(q: PromiseLike<{ data: T; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  };
  const addHousehold = async (owner: string, member: string) => {
    const { id } = await seedSingle<Id>(
      svc.from('households').insert({ name: 'HC', created_by: owner }).select('id').single(),
      'household'
    );
    await must(
      svc
        .from('household_members')
        .insert([
          { household_id: id, user_id: owner, role: 'admin' },
          { household_id: id, user_id: member, role: 'member' },
        ])
        .select('id')
    );
    const category = await seedSingle<Id>(
      svc
        .from('categories')
        .insert({
          user_id: owner,
          household_id: id,
          name: 'Food',
          color: '#48bb78',
          type: 'expense',
        })
        .select('id')
        .single(),
      'category'
    );
    return { id, category: category.id };
  };
  const spend = async (
    db: SupabaseClient,
    where: { id: string; category: string },
    user: string,
    amount: number,
    currency: string,
    rates: object = {}
  ) =>
    (
      await seedSingle<Id>(
        db
          .from('transactions')
          .insert({
            user_id: user,
            category_id: where.category,
            household_id: where.id,
            type: 'expense',
            date: TODAY,
            amount,
            currency,
            ...rates,
          })
          .select('id')
          .single(),
        'transaction'
      )
    ).id;

  beforeAll(async () => {
    svc = createServiceClient();
    for (const who of ['owner', 'member', 'euroOwner', 'euroMember'])
      ids[who] = await createTestUser(email(who), PWD);
    await must(svc.rpc('change_base_currency', { p_user: ids.member, p_to: 'USD', p_rates: {} }));
  });
  afterAll(async () => {
    // First: a member's transaction in somebody else's category would block deleting them.
    await svc.from('transactions').delete().in('user_id', Object.values(ids));
    for (const id of Object.values(ids)) await deleteTestUser(id);
  });

  it('are in the owner’s currency, count what is waiting, and follow a new owner', async () => {
    const member = await signInAsTestUser(email('member'), PWD);
    const household = await addHousehold(ids.owner!, ids.member!);
    const euro = await spend(svc, household, ids.owner!, 100, 'EUR');
    // 20 x 0.92421 = 18.48, as the server stores it.
    await spend(svc, household, ids.member!, 20, 'USD', {
      household_currency: 'EUR',
      household_rate: 0.92421,
      household_rate_date: '2026-12-11',
    });
    await spend(member, household, ids.member!, 15, 'GBP'); // no rate yet

    const seen = async () => {
      const period = { p_start: TODAY, p_end: '2999-01-01' };
      const args = { p_household_id: household.id };
      const [all, month, people] = await Promise.all([
        must(member.rpc('household_category_totals', args)),
        must(member.rpc('household_category_period_totals', { ...args, ...period })),
        must(member.rpc('household_contributions', args)),
      ]);
      const row = (r: Record<string, unknown>) => [r.total, r.currency, r.pending_count];
      return {
        all: all.map(row),
        month: month.map(row),
        people: Object.fromEntries(
          people.map((r: Record<string, unknown>) => [
            r.user_id === ids.owner ? 'owner' : 'member',
            [r.contributed, r.currency, r.pending_count],
          ])
        ),
      };
    };

    expect(await seen()).toEqual({
      all: [[118.48, 'EUR', 1]],
      month: [[118.48, 'EUR', 1]],
      people: { owner: [100, 'EUR', 0], member: [18.48, 'EUR', 1] },
    });

    // The owner leaves. No rate is asked for: the member's 20 USD are 20 USD again, and
    // the 100 EUR wait for a rate.
    await must(svc.rpc('prepare_account_deletion', { p_user: ids.owner }));
    expect(await seen()).toEqual({
      all: [[20, 'USD', 2]],
      month: [[20, 'USD', 2]],
      people: { owner: [0, 'USD', 1], member: [20, 'USD', 1] },
    });

    // The rate arrives, as the server writes it.
    await must(
      svc
        .from('transactions')
        .update({
          household_currency: 'USD',
          household_rate: 1.0704,
          household_rate_date: '2026-12-18',
        })
        .eq('id', euro)
        .select('id')
    );
    expect(await seen()).toEqual({
      all: [[127.04, 'USD', 1]],
      month: [[127.04, 'USD', 1]],
      people: { owner: [107.04, 'USD', 0], member: [20, 'USD', 1] },
    });
  });

  it('CONTROL: a new owner on the same currency changes no transaction', async () => {
    const household = await addHousehold(ids.euroOwner!, ids.euroMember!);
    await spend(svc, household, ids.euroOwner!, 100, 'EUR');
    await spend(svc, household, ids.euroMember!, 20, 'USD', {
      household_currency: 'EUR',
      household_rate: 0.92421,
      household_rate_date: '2026-12-11',
    });
    const rows = () =>
      must(svc.from('transactions').select('*').eq('household_id', household.id).order('id'));
    const before = await rows();
    await must(svc.rpc('prepare_account_deletion', { p_user: ids.euroOwner }));
    const { created_by } = await seedSingle<{ created_by: string }>(
      svc.from('households').select('created_by').eq('id', household.id).single(),
      'household'
    );
    expect(created_by).toBe(ids.euroMember);
    expect(await rows()).toEqual(before); // updated_at included
  });
});
