/**
 * @jest-environment node
 *
 * One household per person, in the database (Niki, 2027-01-02;
 * 20270102120000_one_household_per_person.sql).
 *
 * The app's own functions run against Postgres (its service-role client pinned to the local
 * stack): joining, creating, removing a member and deleting an account.
 */

import {
  rlsDescribe,
  createServiceClient,
  createTestUser,
  deleteTestUser,
  seedSingle,
  pinAppServiceRoleToLocalStack,
  assertAppPinnedToLocalStack,
} from '@/lib/test-utils/rlsClient';
import { createHousehold } from '@/lib/services/householdService';
import { acceptInvitation, AlreadyInHouseholdError } from '@/lib/services/invitationService';
import { removeMember } from '@/lib/services/householdMemberService';
import { deleteUserAccount } from '@/lib/services/settingsService';

jest.setTimeout(30_000);

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
const svc = () => createServiceClient();

rlsDescribe('One household per person', () => {
  let restoreEnv: () => void = () => {};
  const users: string[] = [];
  let n = 0;

  beforeAll(() => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    assertAppPinnedToLocalStack();
  });
  afterAll(async () => {
    for (const id of users) await deleteTestUser(id);
    restoreEnv();
  });

  const person = async () => {
    const email = `rls-one-${++n}-${stamp}@example.test`;
    const id = await createTestUser(email, PWD);
    users.push(id);
    return { id, email };
  };
  /** A household with its admin, who also invites `guests`: one token each. */
  const household = async (guests: { email: string }[] = []) => {
    const admin = await person();
    const home = await createHousehold(admin.id, `Home ${n}`);
    const tokens: string[] = [];
    for (const { email } of guests) tokens.push(await invite(home.id, admin.id, email));
    return { id: home.id, admin, tokens };
  };
  const invite = async (householdId: string, by: string, email: string) => {
    const invitation = await seedSingle<{ token: string }>(
      svc()
        .from('household_invitations')
        .insert({
          household_id: householdId,
          email,
          invited_by: by,
          expires_at: '2099-01-01T00:00:00Z',
        })
        .select('token')
        .single(),
      'invitation'
    );
    return invitation.token;
  };
  const statusOf = async (token: string) => {
    const { data, error } = await svc()
      .from('household_invitations')
      .select('status')
      .eq('token', token)
      .single();
    if (error) throw new Error(error.message);
    return data.status as string;
  };
  const householdsOf = async (creator: string) => {
    const { data, error } = await svc().from('households').select('id').eq('created_by', creator);
    if (error) throw new Error(error.message);
    return data.map((h) => h.id as string);
  };
  const homesOf = async (userId: string) => {
    const { data, error } = await svc()
      .from('household_members')
      .select('household_id')
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return data.map((m) => m.household_id as string);
  };

  it('the database refuses a second membership, even to the service role', async () => {
    const guest = await person();
    const first = await household([guest]);
    const second = await household();
    await acceptInvitation(guest.id, guest.email, first.tokens[0]!);

    const { error } = await svc()
      .from('household_members')
      .insert({ household_id: second.id, user_id: guest.id, role: 'member' });
    expect([error?.code, error?.message]).toEqual([
      '23505',
      expect.stringContaining('household_members_one_per_person'),
    ]);
    expect(await homesOf(guest.id)).toEqual([first.id]);
  });

  it('a household still has many members', async () => {
    const guests = [await person(), await person()];
    const home = await household(guests);
    await acceptInvitation(guests[0]!.id, guests[0]!.email, home.tokens[0]!);
    await acceptInvitation(guests[1]!.id, guests[1]!.email, home.tokens[1]!);
    const { count } = await svc()
      .from('household_members')
      .select('*', { count: 'exact', head: true })
      .eq('household_id', home.id);
    expect(count).toBe(3);
  });

  // Several rounds: one round can pass by luck, when one request ends before the other starts.
  it('two invitations accepted at once: one joins, the other is "already in a household"', async () => {
    for (let round = 0; round < 5; round++) {
      const guest = await person();
      const homes = [await household([guest]), await household([guest])];
      const results = await Promise.allSettled(
        homes.map((h) => acceptInvitation(guest.id, guest.email, h.tokens[0]!))
      );
      const refused = results.filter((r) => r.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect(refused[0]!.reason).toBeInstanceOf(AlreadyInHouseholdError);
      expect(await homesOf(guest.id)).toHaveLength(1);
      // The refused one is not used up: it can still be accepted after leaving.
      for (const [i, result] of results.entries()) {
        expect(await statusOf(homes[i]!.tokens[0]!)).toBe(
          result.status === 'fulfilled' ? 'accepted' : 'pending'
        );
      }
    }
  });

  it('two households created at once: one stays, and the other leaves nothing behind', async () => {
    for (let round = 0; round < 5; round++) {
      const creator = await person();
      const results = await Promise.allSettled([
        createHousehold(creator.id, 'First'),
        createHousehold(creator.id, 'Second'),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      const mine = await homesOf(creator.id);
      expect(mine).toHaveLength(1);
      expect(await householdsOf(creator.id)).toEqual(mine);
    }
  });

  it('a household created while an invitation is accepted: one of the two', async () => {
    for (let round = 0; round < 5; round++) {
      const guest = await person();
      const home = await household([guest]);
      const [joined, created] = await Promise.allSettled([
        acceptInvitation(guest.id, guest.email, home.tokens[0]!),
        createHousehold(guest.id, 'My own'),
      ]);
      expect([joined.status, created.status].sort()).toEqual(['fulfilled', 'rejected']);
      const own = await householdsOf(guest.id);
      expect(own).toHaveLength(created.status === 'fulfilled' ? 1 : 0);
      expect(await homesOf(guest.id)).toEqual(joined.status === 'fulfilled' ? [home.id] : own);
      expect(await statusOf(home.tokens[0]!)).toBe(
        joined.status === 'fulfilled' ? 'accepted' : 'pending'
      );
    }
  });

  it('removed from one household, the person joins another, or creates one', async () => {
    const joins = await person();
    const creates = await person();
    const home = await household([joins, creates]);
    await acceptInvitation(joins.id, joins.email, home.tokens[0]!);
    await acceptInvitation(creates.id, creates.email, home.tokens[1]!);
    await removeMember(home.admin.id, joins.id);
    await removeMember(home.admin.id, creates.id);
    expect([await homesOf(joins.id), await homesOf(creates.id)]).toEqual([[], []]);

    const next = await household([joins]);
    await acceptInvitation(joins.id, joins.email, next.tokens[0]!);
    expect(await homesOf(joins.id)).toEqual([next.id]);
    const own = await createHousehold(creates.id, 'My own');
    expect(await homesOf(creates.id)).toEqual([own.id]);

    // And back to the first one.
    await removeMember(next.admin.id, joins.id);
    const again = await invite(home.id, home.admin.id, joins.email);
    await acceptInvitation(joins.id, joins.email, again);
    expect(await homesOf(joins.id)).toEqual([home.id]);
  });

  it('the creator deletes their account: the member owns the household, and someone new joins it', async () => {
    const member = await person();
    const home = await household([member]);
    await acceptInvitation(member.id, member.email, home.tokens[0]!);
    expect(await deleteUserAccount(home.admin.id)).toBe(true);
    users.splice(users.indexOf(home.admin.id), 1);

    const { data, error } = await svc()
      .from('household_members')
      .select('household_id, user_id, role')
      .eq('household_id', home.id);
    expect([error, data]).toEqual([
      null,
      [{ household_id: home.id, user_id: member.id, role: 'admin' }],
    ]);

    // The one who left registers again with the same email, and comes back.
    const back = await createTestUser(home.admin.email, PWD);
    users.push(back);
    expect(await homesOf(back)).toEqual([]);
    const token = await invite(home.id, member.id, home.admin.email);
    await acceptInvitation(back, home.admin.email, token);
    expect(await homesOf(back)).toEqual([home.id]);

    // The owner leaves too, and is in none afterwards: registered again, they create their own.
    expect(await deleteUserAccount(member.id)).toBe(true);
    users.splice(users.indexOf(member.id), 1);
    const memberBack = await createTestUser(member.email, PWD);
    users.push(memberBack);
    const own = await createHousehold(memberBack, 'A new start');
    expect(await homesOf(memberBack)).toEqual([own.id]);
    expect(await homesOf(back)).toEqual([home.id]);
  });
});
