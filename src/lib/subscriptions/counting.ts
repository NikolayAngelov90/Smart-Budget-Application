/**
 * What counts as an active subscription: ONE rule for every total that adds subscriptions up
 * (Niki, 2026-12-25). The monthly total on Анализи, the welcome-back summary and the what-if
 * simulator all use `countsInTotals`, so they cannot drift apart again (they did: what-if
 * counted 'active' only, the other two 'active' and 'kept').
 *
 * - Removed ('dismissed') and possibly unused ('unused') are never counted.
 * - Active ones are counted. (When no charge comes, the nightly check makes them 'unused'.)
 * - Kept ones are counted while a charge is still expected: not once they are overdue by the
 *   same rule the nightly unused check uses (no charge for more than 1.5 times the interval),
 *   which never touches a kept one. It keeps its status and says "No charge since {date}"; when
 *   detection sees its charges again, its last charge moves and it counts again by itself.
 *   (Niki's Q1/Q2 named KEPT ones; an active one is left as it was: review T2.)
 *
 * Plain functions, no server imports: the browser uses them too.
 */

import { differenceInDays } from 'date-fns';
import type { SubscriptionFrequency, SubscriptionStatus } from '@/types/database.types';

/** The nominal interval of each frequency, in days. */
export const FREQUENCY_NOMINAL_DAYS: Record<SubscriptionFrequency, number> = {
  weekly: 7,
  monthly: 30,
  quarterly: 90,
  annual: 365,
};

/** Overdue: no charge for more than this many intervals. */
export const UNUSED_MULTIPLIER = 1.5;

/** The statuses a reader fetches; `countsInTotals` then drops the overdue kept ones. */
export const COUNTABLE_STATUSES: readonly SubscriptionStatus[] = ['active', 'kept'];

interface Charged {
  frequency: SubscriptionFrequency;
  last_seen_at: string;
}

/** No charge for more than 1.5 times its interval. The nightly unused check uses this too. */
export function isOverdue(subscription: Charged, now: Date = new Date()): boolean {
  const days = differenceInDays(now, new Date(subscription.last_seen_at));
  return days > FREQUENCY_NOMINAL_DAYS[subscription.frequency] * UNUSED_MULTIPLIER;
}

/** Whether a subscription is added into totals: active, or kept and not overdue. */
export function countsInTotals(
  subscription: Charged & { status: SubscriptionStatus | string },
  now: Date = new Date()
): boolean {
  if (subscription.status === 'active') return true;
  return subscription.status === 'kept' && !isOverdue(subscription, now);
}

/**
 * A kept one out of the totals because no charge came: its row says "No charge since {date}".
 * (An 'unused' one already says "possibly unused".)
 */
export function leftTotalsAsOverdue(
  subscription: Charged & { status: SubscriptionStatus | string },
  now: Date = new Date()
): boolean {
  return subscription.status === 'kept' && isOverdue(subscription, now);
}
