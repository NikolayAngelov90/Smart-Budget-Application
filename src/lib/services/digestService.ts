/**
 * Digest Service
 * Story 11.7: Weekly Financial Digest
 *
 * Core computation logic for generating weekly financial digests.
 * generateDigestForUser — called from cron route (service-role client)
 * getLatestDigest — called from API route (user-scoped client)
 */

import { endOfWeek, subWeeks, format } from 'date-fns';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceRoleClient } from '@/lib/supabase/server';
import {
  periodTotals,
  storedTotalsBy,
  STORED_AMOUNT_COLUMNS,
  type StoredAmountRow,
} from '@/lib/money/periodTotals';
import { logger } from '@/lib/utils/logger';
import type { DigestTopCategory, Json, WeeklyDigest } from '@/types/database.types';
import { formatAmount } from '@/lib/utils/formatAmount';
import { ENGLISH_SERVER_COPY } from '@/i18n/config';
import { categoryName } from '@/lib/categories/categoryName';
import type { Category } from '@/types/database.types';
import { currentCategories } from '@/lib/categories/currentCategories';
import { NO_CATEGORY_COLOR, NO_CATEGORY_ID } from '@/lib/categories/noCategory';

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Build a human-readable actionable highlight string.
 * Accepts the pre-computed changePct (from generateDigestForUser) so the
 * prevTotal=0 edge case is already handled correctly (changePct = 100, not 0).
 * Exported for unit testing.
 */
export function buildHighlight(
  total: number,
  changePct: number,
  topCats: DigestTopCategory[],
  currency: string
): string {
  // Stored English sentences (Phase B, PR 7 moves them to messages).
  const top = topCats[0]?.name ? categoryName(topCats[0], ENGLISH_SERVER_COPY) : undefined;
  if (changePct > 15) {
    return `Your spending increased by ${Math.round(changePct)}% — check your ${top ?? 'top'} category.`;
  }
  if (changePct < -15) {
    return `Great job! Spending dropped ${Math.round(Math.abs(changePct))}% vs last week.`;
  }
  if (topCats[0] && top && total > 0 && topCats[0].total / total > 0.5) {
    return `${top} made up over 50% of your spending this week.`;
  }
  return `You spent ${formatAmount(total, currency, ENGLISH_SERVER_COPY)} this week across ${topCats.length} categories.`;
}

// ============================================================================
// QUERY HELPERS
// ============================================================================

type DigestCategory = Pick<
  Category,
  'name' | 'color' | 'system_key' | 'user_id' | 'household_id' | 'visibility_level'
>;

interface TransactionRow extends StoredAmountRow {
  category_id: string;
  categories: DigestCategory | null;
}

async function fetchWeekSpending(
  supabase: SupabaseClient,
  userId: string,
  weekStart: Date,
  weekEnd: Date
): Promise<TransactionRow[]> {
  const { data, error } = await supabase
    .from('transactions')
    .select(
      `category_id, ${STORED_AMOUNT_COLUMNS}, categories(name, color, system_key, user_id, household_id, visibility_level)`
    )
    .eq('user_id', userId)
    .eq('type', 'expense')
    .gte('date', format(weekStart, 'yyyy-MM-dd'))
    .lte('date', format(weekEnd, 'yyyy-MM-dd'));

  if (error) throw new Error(error.message);
  // Each expense has one category: PostgREST answers an object, the types say a list.
  return data as unknown as TransactionRow[];
}

/**
 * The cron reads with the service role, past the policies, so it asks itself what the
 * categories' SELECT policy asks (023_transparency.sql): the person's own category, or one shared (not
 * private) in the household they are in now. expense-without-category.rls.test.ts compares
 * the two.
 */
async function readableBy(
  supabase: SupabaseClient,
  userId: string
): Promise<(category: DigestCategory) => boolean> {
  const { data, error } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  const households = new Set((data as { household_id: string }[]).map((m) => m.household_id));
  return (category) =>
    category.user_id === userId ||
    (category.household_id !== null &&
      category.visibility_level !== 'private' &&
      households.has(category.household_id));
}

function aggregateByCategory(
  rows: TransactionRow[],
  currency: string,
  isReadable: (category: DigestCategory) => boolean
): DigestTopCategory[] {
  // The expenses whose category the person cannot read are one row, "No category"
  const readable = (row: TransactionRow) =>
    row.categories && isReadable(row.categories) ? row.categories : null;
  const rowOf = (row: TransactionRow) => (readable(row) ? row.category_id : NO_CATEGORY_ID);
  const categoryOf = new Map(rows.map((row) => [rowOf(row), readable(row)]));
  return [...storedTotalsBy(rows, currency, rowOf)]
    .map(([category_id, { total }]) => {
      const category = categoryOf.get(category_id);
      return {
        category_id,
        name: category?.name ?? null,
        system_key: category?.system_key ?? null,
        color: category?.color ?? NO_CATEGORY_COLOR,
        total,
      };
    })
    .sort((a, b) => b.total - a.total);
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Generate (or upsert) a digest for a user for the given week.
 * Uses service-role client internally — only call from cron routes.
 *
 * 'waiting' when an expense of the two weeks it compares has no stored amount in
 * `currency` yet: nothing is written. A digest is stored once and cannot correct
 * itself, so one with an amount missing would stay wrong. The next daily run tries
 * again.
 */
export async function generateDigestForUser(
  userId: string,
  weekStart: Date,
  currency: string
): Promise<'written' | 'waiting'> {
  const supabase = createServiceRoleClient();

  const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
  const prevWeekStart = subWeeks(weekStart, 1);
  const prevWeekEnd = subWeeks(weekEnd, 1);

  const [isReadable, currentRows, prevRows] = await Promise.all([
    readableBy(supabase, userId),
    fetchWeekSpending(supabase, userId, weekStart, weekEnd),
    fetchWeekSpending(supabase, userId, prevWeekStart, prevWeekEnd),
  ]);

  const { expenses: total, pendingCount } = periodTotals(currentRows, currency);
  const { expenses: prevTotal, pendingCount: prevPending } = periodTotals(prevRows, currency);
  if (pendingCount + prevPending > 0) {
    logger.info(
      'DigestService',
      `Digest for user ${userId} waits: ${pendingCount + prevPending} amount(s) not converted yet`
    );
    return 'waiting';
  }

  const allCategories = aggregateByCategory(currentRows, currency, isReadable);
  const topCategories = allCategories.slice(0, 3);

  // AC-5 from story: when prevTotal=0 and total>0, use 100 as bounded pct
  let spendingChangePct: number;
  if (prevTotal === 0) {
    spendingChangePct = total > 0 ? 100 : 0;
  } else {
    spendingChangePct = ((total - prevTotal) / prevTotal) * 100;
  }

  const actionableHighlight = buildHighlight(total, spendingChangePct, topCategories, currency);

  const payload = {
    user_id: userId,
    week_start: format(weekStart, 'yyyy-MM-dd'),
    week_end: format(weekEnd, 'yyyy-MM-dd'),
    total_spending: total,
    previous_week_spending: prevTotal,
    spending_change_pct: spendingChangePct,
    top_categories: topCategories as unknown as Json,
    actionable_highlight: actionableHighlight,
    currency,
    generated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('weekly_digests')
    .upsert(payload, { onConflict: 'user_id,week_start' });

  if (error) {
    logger.error('DigestService', `Failed to upsert digest for user ${userId}: ${error.message}`);
    throw new Error(error.message);
  }

  logger.info('DigestService', `Digest upserted for user ${userId} week ${payload.week_start}`);
  return 'written';
}

/**
 * Fetch the most recent digest for a user.
 * Returns null if no digest exists yet (progressive disclosure).
 * Accepts a user-scoped Supabase client (called from API route).
 */
export async function getLatestDigest(
  supabase: SupabaseClient,
  userId: string
): Promise<WeeklyDigest | null> {
  const { data, error } = await supabase
    .from('weekly_digests')
    .select('*')
    .eq('user_id', userId)
    .order('week_start', { ascending: false })
    .limit(1)
    .maybeSingle();

  // .maybeSingle() returns { data: null, error: null } for "no rows" (not PGRST116).
  // The PGRST116 guard is belt-and-suspenders in case the client behaviour changes.
  if (error && error.code !== 'PGRST116') {
    throw new Error(error.message);
  }

  if (!data) return null;

  // The digest keeps the names its categories had; show the ones they have now.
  const digest = data as WeeklyDigest;
  const top = digest.top_categories ?? [];
  const current = await currentCategories(
    supabase,
    // "No category" has no id to look up
    top.flatMap((category) => (category.name === null ? [] : [category.category_id]))
  );
  return {
    ...digest,
    top_categories: top.map((category) => {
      const now = current.get(category.category_id);
      return now ? { ...category, name: now.name, system_key: now.system_key } : category;
    }),
  };
}
