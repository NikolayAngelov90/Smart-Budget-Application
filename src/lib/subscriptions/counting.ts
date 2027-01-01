/**
 * What counts as an active subscription: ONE rule for every total that adds subscriptions up
 * (Niki, 2026-12-25). The monthly total on Анализи, the welcome-back summary and the what-if
 * simulator all use `countsInTotals`, so they cannot drift apart again (they did: what-if
 * counted 'active' only, the other two 'active' and 'kept').
 *
 * - Removed ('dismissed') and possibly unused ('unused') are never counted.
 * - Active ones are counted. (When no charge comes, the nightly check makes them 'unused'.)
 * - Kept ones are counted until they are overdue: the charge is late (none for more than 1.5
 *   times the interval) AND the person recorded other expenses after it was due (Niki,
 *   2026-12-25). It keeps its status and says "No charge since {date}"; any newer charge from
 *   the same merchant moves its last charge at once, and it counts again.
 *   (Niki's Q1/Q2 named KEPT ones; an active one is left as it was: review T2.)
 *
 * Plain functions, no server imports: the browser uses them too.
 */

import { addDays, differenceInDays, format } from 'date-fns';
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

/**
 * The last charge is late: none for more than 1.5 times the interval. The nightly "possibly
 * unused" check of ACTIVE ones uses this alone (Niki 2026-12-25 asked for that one to be checked
 * and reported before it changes).
 */
export function isChargeLate(subscription: Charged, now: Date = new Date()): boolean {
  const days = differenceInDays(now, new Date(subscription.last_seen_at));
  return days > FREQUENCY_NOMINAL_DAYS[subscription.frequency] * UNUSED_MULTIPLIER;
}

/** The day the next charge was due: the last charge's day plus one interval (yyyy-MM-dd). */
export function dueOn(subscription: Charged): string {
  // The day of the last charge as written (last_seen_at is that day at UTC midnight); read as a
  // day, never through the local clock, which would move it a day in the west.
  const lastDay = subscription.last_seen_at.slice(0, 10);
  const due = addDays(
    new Date(`${lastDay}T12:00:00`),
    FREQUENCY_NOMINAL_DAYS[subscription.frequency]
  );
  return format(due, 'yyyy-MM-dd');
}

/**
 * A KEPT subscription is overdue only when its charge is late AND the person recorded other
 * expenses after the day it was due (Niki, 2026-12-25): someone who recorded nothing at all has
 * not shown that they stopped paying (the app only knows what is recorded).
 *
 * `lastExpenseOn`: the day of the person's latest expense (yyyy-MM-dd), or null when they have
 * none. Required, so no reader can forget it.
 */
export function isOverdue(subscription: Charged, now: Date, lastExpenseOn: string | null): boolean {
  return (
    isChargeLate(subscription, now) && lastExpenseOn !== null && lastExpenseOn > dueOn(subscription)
  );
}

/** Whether a subscription is added into totals: active, or kept and not overdue. */
export function countsInTotals(
  subscription: Charged & { status: SubscriptionStatus | string },
  now: Date,
  lastExpenseOn: string | null
): boolean {
  if (subscription.status === 'active') return true;
  return subscription.status === 'kept' && !isOverdue(subscription, now, lastExpenseOn);
}

/**
 * A kept one out of the totals because no charge came: its row says "No charge since {date}".
 * (An 'unused' one already says "possibly unused".)
 */
export function leftTotalsAsOverdue(
  subscription: Charged & { status: SubscriptionStatus | string },
  now: Date,
  lastExpenseOn: string | null
): boolean {
  return subscription.status === 'kept' && isOverdue(subscription, now, lastExpenseOn);
}

/**
 * Listed for the person to look at: possibly unused (the nightly check), or kept and overdue. The
 * Абонаменти tile says how many when none of the listed ones counts (Niki, 2026-12-25:
 * „{n} за проверка“).
 */
export function needsChecking(
  subscription: Charged & { status: SubscriptionStatus | string },
  now: Date,
  lastExpenseOn: string | null
): boolean {
  return subscription.status === 'unused' || leftTotalsAsOverdue(subscription, now, lastExpenseOn);
}
