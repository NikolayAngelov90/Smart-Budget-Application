/**
 * @jest-environment node
 *
 * Removing a subscription (Niki, 2026-12-24), on the real database with the real routes and
 * the real detection:
 * - "Remove" sets 'dismissed', never deletes the row; a detection run afterwards leaves it
 *   removed, untouched and not re-created.
 * - A KEPT subscription's amount and last charge follow its charges; its status never changes.
 * - A removed one is in `removed`, never in `data` (what every total reads).
 * - Undo returns the status it had.
 * - An overdue kept one (Niki, 2026-12-25) keeps its status and is out of what-if and the
 *   welcome-back summary; a new charge brings it back in by itself.
 */
import { NextRequest } from 'next/server';
import { subMonths } from 'date-fns';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  pinAppServiceRoleToLocalStack,
  rlsDescribe,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as listRoute } from '@/app/api/subscriptions/route';
import { PATCH as statusRoute } from '@/app/api/subscriptions/[id]/route';
import { GET as whatIfRoute } from '@/app/api/what-if/route';
import { getReengagementSummary } from '@/lib/services/reengagementService';
import {
  moveKeptLastCharge,
  detectSubscriptions,
  flagUnusedSubscriptions,
} from '@/lib/services/subscriptionService';
import { toLocalISODate } from '@/lib/utils/date';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-subs-remove-${Date.now()}@example.test`;
const MERCHANT = 'streamly';
/** The 10th of LAST month (never a future date): charges go back from here, one a month. */
const base = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 10);
const monthsAgo = (n: number) => subMonths(base, n);

rlsDescribe('Removing a subscription survives detection', () => {
  let svc: SupabaseClient;
  let userId = '';
  let categoryId = '';
  let restoreEnv: () => void;

  const charge = async (amount: number, date: Date) => {
    const { error } = await caller.from('transactions').insert({
      user_id: userId,
      category_id: categoryId,
      type: 'expense',
      amount,
      currency: 'EUR',
      date: toLocalISODate(date),
      notes: 'Streamly',
    });
    if (error) throw new Error(error.message);
  };

  const rows = async () => {
    const { data, error } = await svc
      .from('detected_subscriptions')
      .select('id, status, estimated_amount, last_seen_at, updated_at')
      .eq('user_id', userId)
      .eq('merchant_pattern', MERCHANT);
    if (error) throw new Error(error.message);
    return data ?? [];
  };

  const setStatus = async (id: string, status: string) =>
    statusRoute(
      new NextRequest(`http://localhost/api/subscriptions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id }) }
    );

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    svc = createServiceClient();
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    const { data, error } = await caller
      .from('categories')
      .insert({ user_id: userId, name: 'streaming', color: '#48bb78', type: 'expense' })
      .select('id')
      .single();
    if (error || !data) throw new Error(error?.message ?? 'no category');
    categoryId = data.id;
    // Three monthly charges: median 9.99.
    await charge(9.99, monthsAgo(4));
    await charge(9.99, monthsAgo(3));
    await charge(10.49, monthsAgo(2));
  });

  afterAll(async () => {
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  it('detection finds it, the person keeps it', async () => {
    await detectSubscriptions(userId);
    const [row] = await rows();
    expect(row).toMatchObject({ status: 'active', estimated_amount: 9.99 });
    const res = await setStatus(row!.id, 'kept');
    expect(res.status).toBe(200);
    expect((await rows())[0]!.status).toBe('kept');
  });

  it('a run updates the kept one’s amount and last charge, never its status', async () => {
    // A fourth charge at the new price: median 10.49.
    await charge(10.49, monthsAgo(1));
    await detectSubscriptions(userId);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ status: 'kept', estimated_amount: 10.49 });
    // Stored as UTC midnight of the charge's date: compared as yyyy-MM-dd, in any time zone.
    expect(all[0]!.last_seen_at!.slice(0, 10)).toBe(toLocalISODate(monthsAgo(1)));
  });

  it('a run with nothing new does not write the kept row (its updated_at stays)', async () => {
    const [before] = await rows();
    await detectSubscriptions(userId);
    expect((await rows())[0]).toEqual(before);
  });

  it('a Restore to active on a KEPT row is refused (409): only a removed one is restored', async () => {
    const [kept] = await rows();
    const res = await setStatus(kept!.id, 'active');
    expect(res.status).toBe(409);
    expect((await rows())[0]).toEqual(kept);
  });

  it('remove a kept one, run the real detection: it stays removed, untouched, not re-created', async () => {
    const [kept] = await rows();
    const res = await setStatus(kept!.id, 'dismissed');
    expect(res.status).toBe(200);
    // The status the server read: what Undo returns to.
    expect(((await res.json()) as { previous: string }).previous).toBe('kept');
    const [removed] = await rows();
    expect(removed!.status).toBe('dismissed');

    // A new charge, then the run.
    await charge(10.49, base);
    await detectSubscriptions(userId);

    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(removed); // status, amount, last charge, updated_at: all as they were
  });

  it('the list keeps it out of `data` (what every total reads) and in `removed`', async () => {
    const res = await listRoute();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ merchant_pattern: string }>;
      removed: Array<{ merchant_pattern: string; status: string }>;
      count: number;
    };
    expect(body.data.map((s) => s.merchant_pattern)).not.toContain(MERCHANT);
    expect(body.count).toBe(0);
    expect(body.removed).toMatchObject([{ merchant_pattern: MERCHANT, status: 'dismissed' }]);
  });

  it('the route takes a removed one back to kept (what Undo sends after removing a kept one)', async () => {
    const [row] = await rows();
    const res = await setStatus(row!.id, 'kept');
    expect(res.status).toBe(200);
    expect((await rows())[0]!.status).toBe('kept');
  });

  it('another person cannot remove it', async () => {
    const [row] = await rows();
    const otherEmail = `rls-subs-other-${Date.now()}@example.test`;
    const otherId = await createTestUser(otherEmail, PWD);
    const mine = caller;
    try {
      caller = await signInAsTestUser(otherEmail, PWD);
      const res = await setStatus(row!.id, 'dismissed');
      expect(res.status).toBe(404);
      expect((await rows())[0]!.status).toBe('kept');
    } finally {
      caller = mine;
      await deleteTestUser(otherId);
    }
  });

  it('the unused check never flags a kept or a removed one, however overdue', async () => {
    const sixMonths = subMonths(new Date(), 6).toISOString();
    const [kept] = await rows();
    const { error: e1 } = await svc
      .from('detected_subscriptions')
      .update({ last_seen_at: sixMonths })
      .eq('id', kept!.id);
    if (e1) throw new Error(e1.message);
    const { error: e2 } = await svc.from('detected_subscriptions').insert({
      user_id: userId,
      merchant_pattern: 'oldgym',
      estimated_amount: 30,
      currency: 'EUR',
      frequency: 'monthly',
      last_seen_at: sixMonths,
      status: 'dismissed',
    });
    if (e2) throw new Error(e2.message);

    expect(await flagUnusedSubscriptions(userId)).toBe(0);

    const { data } = await svc
      .from('detected_subscriptions')
      .select('merchant_pattern, status')
      .eq('user_id', userId)
      .order('merchant_pattern');
    expect(data).toEqual([
      { merchant_pattern: 'oldgym', status: 'dismissed' },
      { merchant_pattern: MERCHANT, status: 'kept' },
    ]);
  });
  /** What the two server totals count now: what-if, and welcome-back as of 30 days ahead. */
  const counted = async () => {
    const whatIf = (await (
      await whatIfRoute(new NextRequest('http://localhost/api/what-if'))
    ).json()) as { subscriptions: Array<{ name: string }> };
    // Welcome-back only shows after 14 days away: asked as of 30 days from now.
    const later = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const summary = await getReengagementSummary(caller, userId, null, later);
    return {
      whatIf: whatIf.subscriptions.map((sub) => sub.name),
      welcomeBack: summary?.active_subscription_count,
    };
  };

  it('an overdue KEPT one keeps its status and is out of what-if and welcome-back', async () => {
    // From the step above: kept, last charge six months ago (monthly: overdue after 45 days).
    expect((await rows())[0]!.status).toBe('kept');
    expect(await counted()).toEqual({ whatIf: [], welcomeBack: 0 });
    expect((await rows())[0]!.status).toBe('kept');
  });

  // The row was made overdue by hand above, so the old charges are still in detection's
  // six-month window and ONE new charge is enough here. After a real long gap detection needs
  // three charges in that window again (review T7, a question for Niki).
  it('a new charge brings it back in by itself: still kept, counted again', async () => {
    await charge(10.49, new Date());
    // A real run reports the row it really changed (the nightly log's "updated").
    expect(await detectSubscriptions(userId)).toMatchObject({ updated: 1, failed: 0 });
    const [row] = await rows();
    expect(row!.status).toBe('kept');
    expect(row!.last_seen_at!.slice(0, 10)).toBe(toLocalISODate(new Date()));
    expect(await counted()).toEqual({ whatIf: [MERCHANT], welcomeBack: 1 });
  });
  // Niki, 2026-12-25: any newer charge from the same merchant counts a kept one again at once,
  // however few charges detection would need. Through the person's OWN session (the transaction
  // POST's client), so RLS has to allow the write.
  it("ONE newer charge counts a kept one again at once, through the person's own session", async () => {
    const { error } = await svc.from('detected_subscriptions').insert({
      user_id: userId,
      merchant_pattern: 'oldradio',
      estimated_amount: 5,
      currency: 'EUR',
      frequency: 'monthly',
      last_seen_at: subMonths(new Date(), 6).toISOString(),
      status: 'kept',
    });
    if (error) throw new Error(error.message);
    try {
      // Overdue: late, and the person recorded an expense since (the charge of the step above).
      expect((await counted()).whatIf).not.toContain('oldradio');

      const moved = await moveKeptLastCharge(
        caller,
        userId,
        'Oldradio',
        toLocalISODate(new Date())
      );
      expect(moved).toBe(1);
      const after = await counted();
      expect(after.whatIf).toEqual(expect.arrayContaining([MERCHANT, 'oldradio']));
      expect(after.welcomeBack).toBe(2);

      // An older charge than the one it has moves nothing.
      expect(await moveKeptLastCharge(caller, userId, 'Oldradio', '2020-01-01')).toBe(0);
    } finally {
      await svc
        .from('detected_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('merchant_pattern', 'oldradio');
    }
  });

  it('the unused check flags an overdue ACTIVE one, and reports it (the nightly log)', async () => {
    const { error } = await svc.from('detected_subscriptions').insert({
      user_id: userId,
      merchant_pattern: 'oldmagazine',
      estimated_amount: 4.99,
      currency: 'EUR',
      frequency: 'monthly',
      last_seen_at: subMonths(new Date(), 6).toISOString(),
      status: 'active',
    });
    if (error) throw new Error(error.message);

    expect(await flagUnusedSubscriptions(userId)).toBe(1);
    const { data } = await svc
      .from('detected_subscriptions')
      .select('status')
      .eq('user_id', userId)
      .eq('merchant_pattern', 'oldmagazine')
      .single();
    expect(data).toEqual({ status: 'unused' });
    // The kept one is untouched however the check runs.
    expect((await rows())[0]!.status).toBe('kept');
  });
});
