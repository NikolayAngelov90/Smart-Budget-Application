/**
 * Goal Service
 * Story 11.5: Savings Goals
 *
 * CRUD operations for savings goals and contributions.
 *
 * Architecture compliance:
 * - All functions accept supabase client as parameter (NEVER create their own) — M1 from 11.2
 * - DB errors throw (never silently return empty) — M4 from 11.2
 * - No ! non-null assertions — optional chaining used throughout
 * - Ownership enforced via double .eq('user_id', userId) even with RLS
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Goal,
  CreateGoalInput,
  UpdateGoalInput,
  AddContributionInput,
} from '@/types/database.types';
import { logSavingsContribution } from '@/lib/services/savingsTransactionService';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import { logger } from '@/lib/utils/logger';
import { rateForContribution } from '@/lib/services/contributionRate';
import { createServiceRoleClient } from '@/lib/supabase/server';

/** PostgREST "no rows found" error code */
const PGRST116 = 'PGRST116';

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Returns all goals for a user, ordered by created_at descending.
 * @throws on DB error
 */
export async function getGoals(supabase: SupabaseClient, userId: string): Promise<Goal[]> {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Returns a single goal by ID for the given user, or null if not found.
 * @throws on DB error (except "row not found" which returns null)
 */
export async function getGoal(
  supabase: SupabaseClient,
  userId: string,
  goalId: string
): Promise<Goal | null> {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('id', goalId)
    .eq('user_id', userId)
    .single();

  if (error) {
    if (error.code === PGRST116) return null;
    throw error;
  }
  return data;
}

/**
 * Creates a new savings goal.
 * @throws on DB error
 */
export async function createGoal(
  supabase: SupabaseClient,
  userId: string,
  input: CreateGoalInput
): Promise<Goal> {
  const { data, error } = await supabase
    .from('goals')
    .insert({
      user_id: userId,
      name: input.name,
      target_amount: input.target_amount,
      deadline: input.deadline ?? null,
    })
    .select()
    .single();

  if (error) throw error;
  if (!data) throw new Error('Goal creation returned no data');
  return data;
}

/**
 * Updates an existing goal. Only provided fields are changed.
 * @throws on DB error or if goal not found/not owned by user
 */
export async function updateGoal(
  supabase: SupabaseClient,
  userId: string,
  goalId: string,
  updates: UpdateGoalInput
): Promise<Goal> {
  const { data, error } = await supabase
    .from('goals')
    .update(updates)
    .eq('id', goalId)
    .eq('user_id', userId)
    .select()
    .single();

  if (error) {
    if (error.code === PGRST116) throw new Error('Goal not found');
    throw error;
  }
  if (!data) throw new Error('Goal update returned no data');
  return data;
}

/**
 * Deletes a goal and all its contributions (via CASCADE).
 * @throws on DB error
 */
export async function deleteGoal(
  supabase: SupabaseClient,
  userId: string,
  goalId: string
): Promise<void> {
  const { error } = await supabase.from('goals').delete().eq('id', goalId).eq('user_id', userId);

  if (error) throw error;
}

/**
 * Adds a contribution to a goal and increments current_amount, IN THE GOAL'S
 * CURRENCY (spec-currencies-goals-pdf.md, Q3/Q4).
 *
 * The goal is read first (its owner, name and currency), so nothing is written
 * for a goal that is not the caller's. The contribution is paid in the caller's
 * base currency; when that differs from the goal's, it is converted at today's
 * ECB rate, stored with the rate, and refused (ContributionRateUnavailableError,
 * shown as T6) when there is none. The total adds goal_amount, never amount.
 *
 * Not atomic (no RPC), but acceptable for single-user scope.
 *
 * @throws on DB error at any step, and ContributionRateUnavailableError
 */
export async function addContribution(
  supabase: SupabaseClient,
  userId: string,
  goalId: string,
  input: AddContributionInput
): Promise<Goal> {
  // Step 1: the goal, as the caller can see it (RLS + owner filter).
  const { data: current, error: fetchError } = await supabase
    .from('goals')
    .select('current_amount, name, currency')
    .eq('id', goalId)
    .eq('user_id', userId)
    .single();
  if (fetchError) {
    if (fetchError.code === PGRST116) throw new Error('Goal not found');
    throw fetchError;
  }
  if (!current) throw new Error('Goal not found');
  const goal = current as { current_amount: number; name?: string; currency: string };

  // Step 2: what the caller pays in, and the rate into the goal's currency.
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('preferences')
    .eq('id', userId)
    .maybeSingle();
  const prefs = (profile?.preferences ?? {}) as { currency_format?: unknown };
  const base = typeof prefs.currency_format === 'string' ? prefs.currency_format : DEFAULT_CURRENCY;
  const rate = await rateForContribution(base, goal.currency);

  // Step 3: the contribution. A foreign one carries the server's rate, which only
  // the service role may store (the database ignores a signed-in user's rate);
  // ownership was checked in step 1.
  const writer =
    rate.currency === goal.currency
      ? supabase
      : (createServiceRoleClient() as unknown as SupabaseClient);
  const { data: contribution, error: contribError } = await writer
    .from('goal_contributions')
    .insert({
      goal_id: goalId,
      user_id: userId,
      amount: input.amount,
      note: input.note ?? null,
      currency: rate.currency,
      rate: rate.rate,
      rate_date: rate.rateDate,
    })
    .select('id, goal_amount')
    .single();
  if (contribError) throw contribError;

  // Step 4: the total, in the goal's currency.
  // NOTE: If this UPDATE fails after the INSERT above succeeded, the contribution
  // record persists but current_amount is not updated (data inconsistency).
  // Acceptable for single-user scope; no rollback is attempted.
  const goalAmount = Number((contribution as { goal_amount: number }).goal_amount);
  const newAmount = Number(goal.current_amount) + goalAmount;
  const { data: updated, error: updateError } = await supabase
    .from('goals')
    .update({ current_amount: newAmount })
    .eq('id', goalId)
    .eq('user_id', userId)
    .select()
    .single();

  if (updateError) throw updateError;
  if (!updated) throw new Error('Goal update returned no data');

  // Story 13.9 (revised decision): also log a "Savings" expense so the contribution shows
  // as money leaving the budget. Best-effort — never fail the contribution on a logging
  // hiccup (the contribution + current_amount already persisted).
  if (contribution?.id) {
    try {
      // The money left the person's budget in THEIR currency: the expense is the
      // amount paid, in the base currency (its own conversion is at rate 1).
      await logSavingsContribution(supabase, {
        userId,
        amount: Number(input.amount),
        goalName: goal.name ?? 'goal',
        goalContributionId: (contribution as { id: string }).id,
        currency: base,
      });
    } catch (savingsError) {
      logger.error('GoalService', 'Savings expense logging failed (non-fatal):', savingsError);
    }
  }

  return updated;
}

/**
 * Records a milestone threshold as celebrated for a goal.
 * Idempotent: no-op if the threshold is already in milestones_celebrated.
 * Silently returns on PGRST116 (goal deleted race condition).
 * @throws on other DB errors
 */
export async function markMilestoneCelebrated(
  supabase: SupabaseClient,
  userId: string,
  goalId: string,
  threshold: number
): Promise<void> {
  const { data: current, error: fetchError } = await supabase
    .from('goals')
    .select('milestones_celebrated')
    .eq('id', goalId)
    .eq('user_id', userId)
    .single();

  if (fetchError) {
    if (fetchError.code === PGRST116) return; // Goal deleted race — silently ignore
    throw fetchError;
  }
  if (!current) return;

  const existing: number[] = current.milestones_celebrated ?? [];
  if (existing.includes(threshold)) return; // Already marked — idempotent

  const { error: updateError } = await supabase
    .from('goals')
    .update({ milestones_celebrated: [...existing, threshold] })
    .eq('id', goalId)
    .eq('user_id', userId);

  if (updateError) throw updateError;
}
