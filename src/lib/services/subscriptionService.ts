/**
 * Subscription Detection Service
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * Detects recurring charges from transaction history, flags unused subscriptions,
 * and provides CRUD operations for detected subscriptions.
 *
 * Uses ADR-014 (detected_subscriptions table) and ADR-019 (Vercel Cron).
 */

import { createServiceRoleClient } from '@/lib/supabase/server';
import { differenceInDays, subMonths } from 'date-fns';
import { getLatestExpenseOn } from '@/lib/subscriptions/latestExpense';
import { logger } from '@/lib/utils/logger';
import { toLocalISODate } from '@/lib/utils/date';
import {
  FREQUENCY_NOMINAL_DAYS,
  UNUSED_MULTIPLIER,
  isChargeLate,
  isOverdue,
} from '@/lib/subscriptions/counting';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  DetectedSubscription,
  DetectedSubscriptionInsert,
  SubscriptionFrequency,
  SubscriptionStatus,
  Transaction,
} from '@/types/database.types';

// ============================================================================
// CONSTANTS
// ============================================================================

/** Frequency interval ranges in days for classification */
const FREQUENCY_RANGES: Record<
  SubscriptionFrequency,
  { min: number; max: number; nominal: number }
> = {
  weekly: { min: 5, max: 9, nominal: FREQUENCY_NOMINAL_DAYS.weekly },
  monthly: { min: 25, max: 35, nominal: FREQUENCY_NOMINAL_DAYS.monthly },
  quarterly: { min: 80, max: 100, nominal: FREQUENCY_NOMINAL_DAYS.quarterly },
  annual: { min: 340, max: 395, nominal: FREQUENCY_NOMINAL_DAYS.annual },
};

/** Minimum transactions to consider a pattern a subscription */
const MIN_TRANSACTIONS_FOR_DETECTION = 3;

/** Amount tolerance for matching (±10%) */
const AMOUNT_TOLERANCE = 0.1;

/** Minimum consistency ratio for pattern detection (>60% of intervals must match) */
const MIN_CONSISTENCY_RATIO = 0.6;

// ============================================================================
// MERCHANT NORMALIZATION
// ============================================================================

/**
 * Normalize a merchant name for pattern matching.
 * Strips common suffixes, lowercases, trims whitespace.
 */
export function normalizeMerchant(notes: string): string {
  return notes
    .toLowerCase()
    .trim()
    .replace(/\b(inc|llc|ltd|corp|co|gmbh|s\.?a\.?|plc)\b\.?/gi, '')
    .replace(/\.(com|net|org|io)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// A KEPT SUBSCRIPTION'S NEWER CHARGE (Niki, 2026-12-25)
// ============================================================================

/**
 * A kept subscription counts again after ANY newer charge from the same merchant: its last
 * charge moves to that day at once. Detection needs three charges in six months and was the only
 * thing moving it, so one charge after a long gap left a paid subscription out of the totals for
 * months. Only `last_seen_at` moves here: the amount and the frequency still change only through
 * detection. One guarded update (kept, same merchant, an OLDER last charge), so a replay or an
 * older charge changes nothing. Returns how many rows moved.
 */
export async function moveKeptLastCharge(
  supabase: Pick<SupabaseClient, 'from'>,
  userId: string,
  notes: string | null | undefined,
  date: string
): Promise<number> {
  const merchant = normalizeMerchant(notes ?? '');
  if (!merchant) return 0;
  // The DAY of the charge, as detection stores it; never through a time or an offset.
  const charged = `${date.slice(0, 10)}T00:00:00.000Z`;
  const { data, error } = await supabase
    .from('detected_subscriptions')
    .update({ last_seen_at: charged })
    .eq('user_id', userId)
    .eq('merchant_pattern', merchant)
    .eq('status', 'kept')
    .lt('last_seen_at', charged)
    .select('id');
  if (error) throw new Error(`kept last charge not moved: ${error.message}`);
  return data?.length ?? 0;
}

// ============================================================================
// FREQUENCY DETECTION
// ============================================================================

/**
 * Classify the subscription frequency based on median interval between transactions.
 * Returns null if no consistent frequency pattern is found.
 */
export function classifyFrequency(intervals: number[]): SubscriptionFrequency | null {
  if (intervals.length === 0) return null;

  // Sort and take median (length already checked > 0 above)
  const sorted = [...intervals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] as number;

  for (const [freq, range] of Object.entries(FREQUENCY_RANGES)) {
    if (median >= range.min && median <= range.max) {
      // Check consistency: >60% of intervals should fall in range
      const matchingCount = intervals.filter((i) => i >= range.min && i <= range.max).length;
      const ratio = matchingCount / intervals.length;

      if (ratio >= MIN_CONSISTENCY_RATIO) {
        return freq as SubscriptionFrequency;
      }
    }
  }

  return null;
}

/**
 * Check if two amounts are within the tolerance threshold (±10%).
 */
export function amountsMatch(a: number, b: number): boolean {
  if (a === 0 && b === 0) return true;
  const reference = Math.max(a, b);
  return Math.abs(a - b) / reference <= AMOUNT_TOLERANCE;
}

// ============================================================================
// CORE DETECTION
// ============================================================================

interface MerchantGroup {
  merchant: string;
  transactions: Array<{ amount: number; date: string; currency: string }>;
}

/**
 * Group transactions by normalized merchant name.
 * Only includes expense transactions with notes (merchant info).
 */
function groupByMerchant(transactions: Transaction[]): Map<string, MerchantGroup> {
  const groups = new Map<string, MerchantGroup>();

  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.notes) continue;

    const normalized = normalizeMerchant(tx.notes);
    if (!normalized) continue;

    const existing = groups.get(normalized);
    if (existing) {
      existing.transactions.push({ amount: tx.amount, date: tx.date, currency: tx.currency });
    } else {
      groups.set(normalized, {
        merchant: normalized,
        transactions: [{ amount: tx.amount, date: tx.date, currency: tx.currency }],
      });
    }
  }

  return groups;
}

/**
 * What a detection run really did for one person (the nightly log reports these, not the number
 * of patterns found: most nights a found pattern is a row that already exists).
 * - found: recurring patterns found in the transactions;
 * - inserted / updated: rows actually written (an update that matched no row is not counted);
 * - failed: a lookup or a write that returned an error (the merchant was skipped).
 * The rest were left as they were: a kept one with nothing new, a removed one, or one whose
 * status changed while the run was working.
 */
export interface DetectionOutcome {
  found: number;
  inserted: number;
  updated: number;
  failed: number;
}

/**
 * Detect subscriptions from a user's transaction history.
 * Analyzes 3-6 months of expense transactions for recurring patterns.
 */
export async function detectSubscriptions(userId: string): Promise<DetectionOutcome> {
  const supabase = createServiceRoleClient();
  const sixMonthsAgo = toLocalISODate(subMonths(new Date(), 6));

  // Query expense transactions for the last 6 months
  const { data: transactions, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .gte('date', sixMonthsAgo)
    .order('date', { ascending: true });

  if (error) {
    logger.error('SubscriptionService', `Error fetching transactions for user ${userId}:`, error);
    throw error;
  }

  const outcome: DetectionOutcome = { found: 0, inserted: 0, updated: 0, failed: 0 };
  if (!transactions || transactions.length === 0) {
    return outcome;
  }

  const merchantGroups = groupByMerchant(transactions);
  const detected: DetectedSubscriptionInsert[] = [];

  for (const [, group] of merchantGroups) {
    // Need minimum transactions for detection
    if (group.transactions.length < MIN_TRANSACTIONS_FOR_DETECTION) continue;

    // Sort by date ascending
    const byDate = [...group.transactions].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    // A subscription is a price in the currency it is charged in, so this is the one
    // place that compares ENTERED amounts: the stored ones move with the rate. Only of
    // one currency, the latest charge's: 10 USD and 10 EUR are not the same price.
    const { currency } = byDate[byDate.length - 1]!;
    const sorted = byDate.filter((t) => t.currency === currency);
    if (sorted.length < MIN_TRANSACTIONS_FOR_DETECTION) continue;

    // Calculate intervals between consecutive transactions
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const curr = sorted[i]!;
      const prev = sorted[i - 1]!;
      intervals.push(differenceInDays(new Date(curr.date), new Date(prev.date)));
    }

    // Check amount consistency: use median amount
    // original-amount-ok: `sorted` holds charges in one currency only, filtered just above
    const amounts = sorted.map((t) => t.amount);
    const sortedAmounts = [...amounts].sort((a, b) => a - b);
    const medianAmount = sortedAmounts[Math.floor(sortedAmounts.length / 2)] as number;

    // Verify amounts are within tolerance of median
    const consistentAmounts = amounts.filter((a) => amountsMatch(a, medianAmount));
    if (consistentAmounts.length / amounts.length < MIN_CONSISTENCY_RATIO) {
      continue;
    }

    // Classify frequency
    const frequency = classifyFrequency(intervals);
    if (!frequency) continue;

    const lastTransaction = sorted[sorted.length - 1]!;

    detected.push({
      user_id: userId,
      merchant_pattern: group.merchant,
      estimated_amount: medianAmount,
      currency,
      frequency,
      last_seen_at: new Date(lastTransaction.date).toISOString(),
      status: 'active',
    });
  }

  outcome.found = detected.length;
  /** An update counts only when it matched a row; an error is a failure, said in the log. */
  const tally = (error: { message: string } | null, data: unknown[] | null) => {
    if (error) {
      logger.warn('SubscriptionService', `[SUBS_DETECT] update failed: ${error.message}`);
      outcome.failed++;
    } else if (data && data.length > 0) {
      outcome.updated++;
    }
  };

  // Upsert detected subscriptions (update existing, insert new)
  for (const sub of detected) {
    const { data: existing, error: lookupError } = await supabase
      .from('detected_subscriptions')
      .select('id, status, estimated_amount, currency, frequency, last_seen_at')
      .eq('user_id', userId)
      .eq('merchant_pattern', sub.merchant_pattern)
      .maybeSingle();

    // A failed lookup (or two rows for one merchant: PGRST116) is NOT "no row": inserting
    // then would bring back a subscription the person removed. Skip this merchant this run.
    if (lookupError) {
      logger.warn(
        'SubscriptionService',
        `[SUBS_DETECT] lookup failed, merchant skipped: ${lookupError.message}`
      );
      outcome.failed++;
      continue;
    }

    if (existing) {
      // A run never changes a status the PERSON chose ('kept', 'dismissed'): only active and
      // unused rows get a status from here.
      //
      // DEMONSTRATED IN PRODUCTION for the earlier, stricter version (kept rows were not
      // written at all). Measured 2026-10-03: a row this user marked `kept` on 2026-09-26
      // 09:13 UTC still carried that exact updated_at after EIGHT subsequent daily runs, while
      // the two `unused` rows beside it were touched by every one of them.
      //
      // It is the same class of risk as the insights-dismissal bug — a scheduled
      // regeneration overwriting a user's decision. Do not widen the status predicate below
      // without replacing that evidence. Every write here also carries `.eq('status', ...)`:
      // a removal that lands while this run is between its read and its write is not
      // overwritten (the update then matches no row).
      if (existing.status === 'active' || existing.status === 'unused') {
        const { data, error } = await supabase
          .from('detected_subscriptions')
          .update({
            estimated_amount: sub.estimated_amount,
            currency: sub.currency,
            frequency: sub.frequency,
            last_seen_at: sub.last_seen_at,
            status: 'active',
          })
          .eq('id', existing.id)
          .eq('status', existing.status)
          .select('id');
        tally(error, data);
      } else if (existing.status === 'kept') {
        // A kept subscription's figures follow its charges (a new price, a new frequency, the
        // last charge), so totals do not count an old price; its STATUS never changes here
        // (Niki, 2026-12-24): `status` is not in this update. Written only when a figure
        // changed, so a kept row's updated_at still shows when its figures last moved.
        // A removed ('dismissed') one is not touched at all.
        const changed =
          Number(existing.estimated_amount) !== sub.estimated_amount ||
          existing.currency !== sub.currency ||
          existing.frequency !== sub.frequency ||
          new Date(existing.last_seen_at).getTime() !== new Date(sub.last_seen_at).getTime();
        if (changed) {
          const { data, error } = await supabase
            .from('detected_subscriptions')
            .update({
              estimated_amount: sub.estimated_amount,
              currency: sub.currency,
              frequency: sub.frequency,
              last_seen_at: sub.last_seen_at,
            })
            .eq('id', existing.id)
            .eq('status', 'kept')
            .select('id');
          tally(error, data);
        }
      }
    } else {
      const { error } = await supabase.from('detected_subscriptions').insert(sub);
      if (!error) outcome.inserted++;
      else outcome.failed++;
      if (error)
        logger.warn('SubscriptionService', `[SUBS_DETECT] insert failed: ${error.message}`);
    }
  }

  // A kept one's newer charge counts at once, however few charges there are (the nightly pass
  // for charges that did not come through the transaction form: edits, imports). After the
  // detection writes: it only moves what detection left behind.
  // Only the person's kept ones are looked at (a few rows), not every merchant.
  const { data: kept, error: keptError } = await supabase
    .from('detected_subscriptions')
    .select('merchant_pattern, last_seen_at')
    .eq('user_id', userId)
    .eq('status', 'kept');
  if (keptError) {
    logger.warn('SubscriptionService', '[SUBS_KEPT] kept ones not read', keptError);
  }
  for (const sub of kept ?? []) {
    const group = merchantGroups.get(sub.merchant_pattern);
    const latest = group?.transactions.reduce((d, t) => (t.date > d ? t.date : d), '') ?? '';
    if (!latest || latest <= sub.last_seen_at.slice(0, 10)) continue;
    await moveKeptLastCharge(supabase, userId, sub.merchant_pattern, latest).catch(
      (failure: unknown) => {
        logger.warn('SubscriptionService', '[SUBS_KEPT] last charge not moved', failure);
      }
    );
  }

  return outcome;
}

/**
 * Keep "possibly unused" true by the one shared rule (`isOverdue`, the rule kept ones leave the
 * totals by): no charge for more than 1.5 intervals AND other expenses recorded after the day it
 * was due (Niki, 2027-01-01). Someone who recorded nothing has not shown that they stopped paying.
 * An ACTIVE one the rule holds for is flagged; a flagged one it does not hold for (flagged by the
 * older rule, which looked at the charge alone) is active again. Only the system sets this flag:
 * what the person chose (kept, removed) is never read here. Returns how many were really flagged.
 */
export async function flagUnusedSubscriptions(userId: string): Promise<number> {
  const supabase = createServiceRoleClient();
  const now = new Date();

  const { data: subscriptions, error } = await supabase
    .from('detected_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['active', 'unused']);

  if (error) {
    logger.error('SubscriptionService', `Error fetching subscriptions for user ${userId}:`, error);
    throw error;
  }

  // The latest expense is only asked for when it can change something: an active one whose charge
  // is late, or one already flagged.
  const open = (subscriptions ?? []).filter(
    (sub) => sub.status === 'unused' || isChargeLate(sub, now)
  );
  if (open.length === 0) return 0;
  const lastExpenseOn = await getLatestExpenseOn(supabase, userId);

  let flaggedCount = 0;

  for (const sub of open) {
    const status: SubscriptionStatus = isOverdue(sub, now, lastExpenseOn) ? 'unused' : 'active';
    if (status === sub.status) continue;
    const { data, error: updateError } = await supabase
      .from('detected_subscriptions')
      .update({ status })
      .eq('id', sub.id)
      // Only while it is still as read: a removal or a Keep since then stands.
      .eq('status', sub.status)
      .select('id');
    if (updateError) {
      logger.warn('SubscriptionService', `[SUBS_UNUSED] update failed: ${updateError.message}`);
    } else if (status === 'unused' && data && data.length > 0) {
      flaggedCount++;
    }
  }

  return flaggedCount;
}

// ============================================================================
// CRUD OPERATIONS
// ============================================================================

/**
 * Get all detected subscriptions for a user, sorted by status then amount.
 * Accepts a Supabase client to enforce RLS in user-facing contexts.
 */
export async function getSubscriptionsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<DetectedSubscription[]> {
  const { data, error } = await supabase
    .from('detected_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['active', 'unused', 'kept'])
    .order('status', { ascending: true })
    .order('estimated_amount', { ascending: false });

  if (error) {
    logger.error('SubscriptionService', `Error fetching subscriptions:`, error);
    throw error;
  }

  return data || [];
}

/**
 * The subscriptions the person removed ('dismissed'): shown in the collapsed "Removed" list with
 * "Restore", counted nowhere.
 */
export async function getRemovedSubscriptionsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<DetectedSubscription[]> {
  const { data, error } = await supabase
    .from('detected_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'dismissed')
    .order('estimated_amount', { ascending: false });

  if (error) {
    logger.error('SubscriptionService', 'Error fetching removed subscriptions:', error);
    throw error;
  }
  return data ?? [];
}

/**
 * Which status a person may move a subscription to, from which (Niki, 2026-12-24):
 * - Remove ('dismissed'): from any status.
 * - Keep ('kept'): from active or unused, or Undo of a removal.
 * - 'active' / 'unused': only out of a removal (Undo, or Restore in the removed list).
 *   Everything else about them is the detection run's to decide.
 */
export const STATUS_TRANSITIONS: Record<SubscriptionStatus, SubscriptionStatus[]> = {
  dismissed: ['active', 'unused', 'kept'],
  kept: ['active', 'unused', 'dismissed'],
  active: ['dismissed'],
  unused: ['dismissed'],
};

export type StatusUpdateResult =
  | { outcome: 'updated'; data: DetectedSubscription; previous: SubscriptionStatus }
  | { outcome: 'not_found' }
  | { outcome: 'conflict'; current: SubscriptionStatus };

/**
 * Update a subscription's status: remove ('dismissed'), keep, or restore. The answer carries
 * the status the server read (`previous`), which Undo returns to: never the screen's copy,
 * which may be an old cached one.
 *
 * The write is guarded by the status it was read with, and by the transition table: a change
 * made in between (another tab, the detection run) is a 'conflict', never overwritten.
 * Accepts a Supabase client to enforce RLS in user-facing contexts.
 */
export async function updateSubscriptionStatus(
  supabase: SupabaseClient,
  userId: string,
  subscriptionId: string,
  status: SubscriptionStatus
): Promise<StatusUpdateResult> {
  const { data: existing, error: fetchError } = await supabase
    .from('detected_subscriptions')
    .select('id, status')
    .eq('id', subscriptionId)
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    logger.error('SubscriptionService', `Error fetching subscription:`, fetchError);
    throw fetchError;
  }
  if (!existing) return { outcome: 'not_found' };

  const previous = existing.status as SubscriptionStatus;
  if (!STATUS_TRANSITIONS[status].includes(previous)) {
    return { outcome: 'conflict', current: previous };
  }

  const { data, error } = await supabase
    .from('detected_subscriptions')
    .update({ status })
    .eq('id', subscriptionId)
    .eq('user_id', userId)
    .eq('status', previous)
    .select()
    .maybeSingle();

  if (error) {
    logger.error('SubscriptionService', `Error updating subscription:`, error);
    throw error;
  }
  // Matched no row: the status changed between the read and the write.
  if (!data) return { outcome: 'conflict', current: previous };

  return { outcome: 'updated', data, previous };
}

/**
 * Check if a user has enough transaction history for subscription detection.
 * Returns true if user has transactions spanning 3+ months.
 */
export async function hasEnoughHistory(userId: string): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const threeMonthsAgo = toLocalISODate(subMonths(new Date(), 3));

  const { data, error } = await supabase
    .from('transactions')
    .select('id')
    .eq('user_id', userId)
    .lte('date', threeMonthsAgo)
    .limit(1);

  if (error) {
    logger.error('SubscriptionService', `Error checking history:`, error);
    throw error;
  }

  return (data?.length ?? 0) > 0;
}

// Re-export constants for testing
export { FREQUENCY_RANGES, MIN_TRANSACTIONS_FOR_DETECTION, AMOUNT_TOLERANCE, UNUSED_MULTIPLIER };
