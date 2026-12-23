/**
 * Recovery Plan Service
 * Story 12.4 / FR4: 30-Day Budget Recovery Plans
 *
 * Orchestrates recovery-plan persistence and progress computation.
 * Follows the service-layer pattern: accepts the Supabase client as a
 * parameter (never creates its own). DB errors throw (never silently empty).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { buildRecoveryPlanTargets } from '@/lib/ai/recoveryPlanner';
import { AVERAGE_WINDOW_MONTHS } from '@/lib/ai/spendingAnalysis';
import {
  convertedRows,
  storedTotalsBy,
  type Converted,
  STORED_AMOUNT_COLUMNS,
  type StoredAmountRow,
} from '@/lib/money/periodTotals';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import { toLocalISODate } from '@/lib/utils/date';
import type {
  Category,
  RecoveryPlan,
  RecoveryPlanProgress,
  RecoveryPlanResponse,
  RecoveryTarget,
  RecoveryTargetProgress,
  Transaction,
} from '@/types/database.types';
import { currentCategories } from '@/lib/categories/currentCategories';
import { logger } from '@/lib/utils/logger';

const PLAN_DAYS = 30;

interface PlanDataset {
  currentMonthTransactions: Converted<Transaction>[];
  historicalTransactions: Converted<Transaction>[];
  categories: Category[];
  /** Categories with an amount still waiting for its rate in the prior months. */
  unknownHistory: Set<string>;
  /** Those of them with spending this month: the ones a plan leaves out. */
  leftOut: string[];
}

/**
 * Fetches the current-month + prior-3-month expense transactions and categories,
 * with every `amount` in the person's base currency, as the targets are.
 *
 * A category with an amount still waiting for its rate in the prior months is left
 * out. Its usual and its leanest month are not known yet, and a target is stored for
 * 30 days: it would keep a month that was only half counted. One waiting THIS month
 * is simply not in the spending: what is known can only be too low, so a category over
 * its average is over it for certain.
 *
 * The plan says how many it left out, and keeps which ones (see settleLeftOut).
 */
async function fetchPlanDataset(
  supabase: SupabaseClient,
  userId: string,
  today: Date
): Promise<PlanDataset> {
  const currentMonthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const currentMonthEnd = toLocalISODate(new Date(today.getFullYear(), today.getMonth() + 1, 0));
  const threeMonthsAgoDate = new Date(
    today.getFullYear(),
    today.getMonth() - AVERAGE_WINDOW_MONTHS,
    1
  );
  const threeMonthsAgo = toLocalISODate(threeMonthsAgoDate);

  const [currentResult, historicalResult, categoriesResult] = await Promise.all([
    supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('date', currentMonthStart)
      .lte('date', currentMonthEnd),
    supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('date', threeMonthsAgo)
      .lt('date', currentMonthStart),
    // Every category the person can SEE (RLS): their own spending in one somebody
    // else shared is theirs to recover. The transactions above are own-only.
    supabase.from('categories').select('*'),
  ]);

  if (currentResult.error) throw currentResult.error;
  if (historicalResult.error) throw historicalResult.error;
  if (categoriesResult.error) throw categoriesResult.error;

  const historical = (historicalResult.data ?? []) as Transaction[];
  const unknownHistory = new Set(
    historical.filter((tx) => tx.base_amount === null).map((tx) => tx.category_id)
  );

  const current = (currentResult.data ?? []) as Transaction[];
  const spentIn = new Set(current.map((tx) => tx.category_id));

  return {
    currentMonthTransactions: convertedRows(current),
    historicalTransactions: convertedRows(historical).filter(
      (tx) => !unknownHistory.has(tx.category_id)
    ),
    categories: (categoriesResult.data ?? []) as Category[],
    unknownHistory,
    leftOut: [...unknownHistory].filter((id) => spentIn.has(id)),
  };
}

/**
 * "Left out until their amounts are converted": once they are, the category gets the
 * target it would have had when the plan was made, if it was over its usual spending,
 * and it stops being counted as left out either way.
 */
async function settleLeftOut(
  supabase: SupabaseClient,
  userId: string,
  plan: RecoveryPlan
): Promise<RecoveryPlan> {
  if (plan.left_out_category_ids.length === 0) return plan;

  // The month the plan was made in, not today's.
  const dataset = await fetchPlanDataset(supabase, userId, new Date(`${plan.start_date}T00:00:00`));
  const stillOut = plan.left_out_category_ids.filter((id) => dataset.unknownHistory.has(id));
  if (stillOut.length === plan.left_out_category_ids.length) return plan;

  const settled = plan.left_out_category_ids.filter((id) => !dataset.unknownHistory.has(id));
  const changes = {
    targets: [
      ...plan.targets,
      ...buildRecoveryPlanTargets(dataset).filter((t) => settled.includes(t.category_id)),
    ],
    left_out_category_ids: stillOut,
  };
  const { data, error } = await supabase
    .from('recovery_plans')
    .update(changes)
    .eq('id', plan.id)
    .eq('user_id', userId)
    // Only the plan that was read: a currency change converts its targets, and must not
    // be overwritten with the ones from before it.
    .eq('updated_at', plan.updated_at)
    .select('*')
    .maybeSingle();
  if (error) {
    // The plan on the screen is still right: it says what it leaves out. The next read
    // tries again.
    logger.warn('RecoveryPlanService', `[PLAN_LEFT_OUT_NOT_SETTLED] ${plan.id}`, error);
    return plan;
  }
  return (data as RecoveryPlan | null) ?? plan;
}

/** Computes progress for an active plan: actual spend per target since plan start. */
async function computeProgress(
  supabase: SupabaseClient,
  userId: string,
  plan: RecoveryPlan,
  today: Date
): Promise<RecoveryPlanProgress> {
  const startDate = new Date(`${plan.start_date}T00:00:00`);
  const msPerDay = 1000 * 60 * 60 * 24;
  const rawElapsed = Math.floor((today.getTime() - startDate.getTime()) / msPerDay);
  const daysElapsed = Math.min(Math.max(rawElapsed, 0), PLAN_DAYS);
  const daysRemaining = Math.max(PLAN_DAYS - daysElapsed, 0);

  // Expense spend per category since plan start, in the currency the targets are in
  const [baseCurrency, { data: txData, error }] = await Promise.all([
    readBaseCurrency(supabase, userId),
    supabase
      .from('transactions')
      .select(`category_id, ${STORED_AMOUNT_COLUMNS}`)
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('date', plan.start_date)
      .lte('date', toLocalISODate(today)),
  ]);

  if (error) throw error;

  const spendByCategory = storedTotalsBy(
    (txData ?? []) as unknown as Array<StoredAmountRow & { category_id: string }>,
    baseCurrency,
    (tx) => tx.category_id
  );

  // The plan keeps the names its categories had; show the ones they have now.
  const current = await currentCategories(
    supabase,
    plan.targets.map((target: RecoveryTarget) => target.category_id)
  );
  const categories: RecoveryTargetProgress[] = plan.targets.map((target: RecoveryTarget) => {
    const category = current.get(target.category_id);
    const currentSpend = spendByCategory.get(target.category_id)?.total ?? 0;
    const proratedTarget = target.monthly_target * (daysElapsed / PLAN_DAYS);
    const onTrack = currentSpend <= proratedTarget;
    const pctOfTarget =
      target.monthly_target > 0 ? Math.round((currentSpend / target.monthly_target) * 100) : 0;
    return {
      ...target,
      ...(category && {
        category_name: category.name,
        category_key: category.system_key,
        isOwn: category.user_id === userId,
      }),
      current_spend: currentSpend,
      on_track: onTrack,
      pct_of_target: pctOfTarget,
    };
  });

  return {
    plan,
    days_elapsed: daysElapsed,
    days_remaining: daysRemaining,
    categories,
    baseCurrency,
    // Only what is waiting in the plan's own categories: the figures shown are theirs.
    pendingCount: plan.targets.reduce(
      (count, target) => count + (spendByCategory.get(target.category_id)?.pending ?? 0),
      0
    ),
    leftOutCount: plan.left_out_category_ids.length,
  };
}

/**
 * Returns the active plan with computed progress (or null), plus whether a
 * fresh plan could be generated from current data.
 */
export async function getActivePlanWithProgress(
  supabase: SupabaseClient,
  userId: string,
  today: Date = new Date()
): Promise<RecoveryPlanResponse> {
  const { data: planRow, error } = await supabase
    .from('recovery_plans')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  // Determine whether overspent categories exist (can a plan be generated?)
  const dataset = await fetchPlanDataset(supabase, userId, today);
  const freshTargets = buildRecoveryPlanTargets(dataset);
  const canGenerate = freshTargets.length > 0;

  if (!planRow) {
    return { plan: null, canGenerate };
  }

  const plan = planRow as RecoveryPlan;

  // AC5: auto-complete a plan once it reaches its end date. The expired plan
  // stops being the active plan, freeing the recovery CTA to reappear if the
  // user is still overspending.
  if (plan.end_date < toLocalISODate(today)) {
    await updatePlanStatus(supabase, userId, plan.id, 'completed');
    return { plan: null, canGenerate };
  }

  const progress = await computeProgress(
    supabase,
    userId,
    await settleLeftOut(supabase, userId, plan),
    today
  );
  return { plan: progress, canGenerate };
}

/**
 * Generates and persists a new active recovery plan. Abandons any existing
 * active plan first (one active plan per user). Throws if nothing to recover.
 */
export async function generatePlan(
  supabase: SupabaseClient,
  userId: string,
  today: Date = new Date()
): Promise<RecoveryPlan> {
  const dataset = await fetchPlanDataset(supabase, userId, today);
  const targets = buildRecoveryPlanTargets(dataset);

  if (targets.length === 0) {
    throw new Error('No overspent categories — no recovery plan needed');
  }

  // Abandon any existing active plan
  const { error: abandonError } = await supabase
    .from('recovery_plans')
    .update({ status: 'abandoned' })
    .eq('user_id', userId)
    .eq('status', 'active');
  if (abandonError) throw abandonError;

  const startDate = toLocalISODate(today);
  const endDate = toLocalISODate(new Date(today.getTime() + PLAN_DAYS * 24 * 60 * 60 * 1000));

  const { data: inserted, error: insertError } = await supabase
    .from('recovery_plans')
    .insert({
      user_id: userId,
      start_date: startDate,
      end_date: endDate,
      status: 'active',
      targets,
      left_out_category_ids: dataset.leftOut,
    })
    .select('*')
    .single();

  if (insertError) throw insertError;
  return inserted as RecoveryPlan;
}

/** Updates a plan's status (abandoned/completed), scoped to the owner. */
export async function updatePlanStatus(
  supabase: SupabaseClient,
  userId: string,
  planId: string,
  status: 'abandoned' | 'completed'
): Promise<void> {
  const { error } = await supabase
    .from('recovery_plans')
    .update({ status })
    .eq('id', planId)
    .eq('user_id', userId);
  if (error) throw error;
}
