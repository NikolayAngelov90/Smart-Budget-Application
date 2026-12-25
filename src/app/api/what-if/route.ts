/**
 * API Route: What-If simulation context (Story 14.4 / FR16)
 *
 * GET /api/what-if - static context for the client-side simulator:
 * per-category 3-month average monthly spend, active subscriptions normalized
 * to monthly cost, and the nearest unmet future-deadline goal.
 *
 * READ-ONLY by design — the simulator is exploratory (AC #5): this feature has
 * no POST/PATCH anywhere and never writes budgets, transactions, or
 * subscriptions. All projection math runs client-side in whatIfEngine.
 *
 * Degradation: subscriptions/goal fail independently to empty/null (warn logs).
 * A genuinely empty history → hasData:false empty state; a QUERY ERROR on the
 * core inputs → 500 (the UI shows its error alert) — telling a long-time user
 * they have "no spending history" over a transient failure would be a lie.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { fixedWindowMonthlyAverage, AVERAGE_WINDOW_MONTHS } from '@/lib/ai/spendingAnalysis';
import { toLocalISODate, resolveClientToday } from '@/lib/utils/date';
import { logger } from '@/lib/utils/logger';
import type { WhatIfContextResponse, WhatIfSubscription } from '@/types/database.types';
import { periodTotals, storedTotalsBy, STORED_AMOUNT_COLUMNS } from '@/lib/money/periodTotals';
import { newestStoredRates, subscriptionsInBase } from '@/lib/money/storedRates';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';
import { COUNTABLE_STATUSES, countsInTotals } from '@/lib/subscriptions/counting';
import { getLatestExpenseOn } from '@/lib/subscriptions/latestExpense';

export const dynamic = 'force-dynamic';

interface GoalRow {
  name: string;
  target_amount: number;
  current_amount: number;
  deadline: string;
}

/** Recurring charge → monthly amount (frequency enums from migration 012) */
function toMonthlyAmount(amount: number, frequency: string): number {
  switch (frequency) {
    case 'weekly':
      return Math.round(amount * (52 / 12) * 100) / 100;
    case 'quarterly':
      return Math.round((amount / 3) * 100) / 100;
    case 'annual':
      return Math.round((amount / 12) * 100) / 100;
    default: // monthly
      return Math.round(amount * 100) / 100;
  }
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    // The server runs UTC; `transactions.date` holds the client's LOCAL day, so
    // a window derived from the server clock is wrong for anyone east or west of
    // UTC for part of every day. The ZONE is authoritative when sent;  is
    // the clamped fallback for clients that do not send one (HP-7).
    const today = resolveClientToday(
      new URL(request.url).searchParams.get('today'),
      new URL(request.url).searchParams.get('tz')
    );
    const todayKey = toLocalISODate(today);
    const currentMonthStart = toLocalISODate(new Date(today.getFullYear(), today.getMonth(), 1));
    const threeMonthsAgo = toLocalISODate(
      new Date(today.getFullYear(), today.getMonth() - AVERAGE_WINDOW_MONTHS, 1)
    );

    const baseCurrency = await readBaseCurrency(supabase, user.id);

    // goals are not in the typed Database schema (goalService pattern)
    const genericClient = supabase as unknown as SupabaseClient;

    const [historyResult, categoriesResult, subscriptionsResult, goalsResult] = await Promise.all([
      // Prior 3 calendar months of expenses (excludes the partial current month)
      supabase
        .from('transactions')
        .select(`category_id, date, ${STORED_AMOUNT_COLUMNS}`)
        .eq('user_id', user.id)
        .eq('type', 'expense')
        .gte('date', threeMonthsAgo)
        .lt('date', currentMonthStart),
      // RLS-visible (dual-path) — NOT own-only: household members legitimately
      // spend into co-members' shared categories, and that history must keep
      // its slider instead of silently vanishing (14-4 review).
      supabase
        .from('categories')
        .select('id, name, color, system_key, user_id')
        .eq('type', 'expense'),
      supabase
        .from('detected_subscriptions')
        .select('id, merchant_pattern, estimated_amount, currency, frequency, status, last_seen_at')
        .eq('user_id', user.id)
        .in('status', [...COUNTABLE_STATUSES]),
      // 14-3 reviewed shape: future deadlines only, unmet pick client-side
      genericClient
        .from('goals')
        .select('name, target_amount, current_amount, deadline')
        .eq('user_id', user.id)
        // A goal keeps its own currency; savings only count towards one in the same.
        .eq('currency', baseCurrency)
        .not('deadline', 'is', null)
        .gt('deadline', todayKey)
        .order('deadline', { ascending: true })
        // Wide window: already-MET goals can't be filtered in PostgREST (no
        // column-vs-column compare) and would otherwise starve the unmet pick
        .limit(50),
    ]);

    // Expense history + category names are the simulator's core inputs. A query
    // ERROR is a 500 (UI error alert) — returning hasData:false here would show
    // a long-time user the "no spending history yet" empty state (14-4 review).
    if (historyResult.error) throw historyResult.error;
    if (categoriesResult.error) throw categoriesResult.error;

    // Per-category average: the stored base amounts by category × YYYY-MM month key
    // (timezone-safe string slice), fixed window — see fixedWindowMonthlyAverage.
    const history = historyResult.data;
    const perMonth = storedTotalsBy(
      history,
      baseCurrency,
      (tx) => `${tx.category_id} ${tx.date.slice(0, 7)}`
    );
    const monthlyTotals = (categoryId: string) =>
      [...perMonth]
        .filter(([key, { count }]) => count > 0 && key.startsWith(`${categoryId} `))
        .map(([, { total }]) => total);

    const categories = (categoriesResult.data ?? [])
      .map((c) => {
        const avg = Math.round(fixedWindowMonthlyAverage(monthlyTotals(c.id)) * 100) / 100;
        return {
          category_id: c.id,
          name: c.name,
          system_key: c.system_key,
          isOwn: c.user_id === user.id,
          color: c.color,
          avg_monthly: avg,
        };
      })
      .filter((c) => c.avg_monthly > 0)
      .sort((a, b) => b.avg_monthly - a.avg_monthly);

    let subscriptions: WhatIfSubscription[] = [];
    let { pendingCount } = periodTotals(history, baseCurrency);
    try {
      if (subscriptionsResult.error) throw subscriptionsResult.error;
      // Each is charged in its own currency; the simulator adds them up in one.
      // The one rule for what counts: kept ones too, not overdue ones (Niki, 2026-12-25).
      const now = new Date();
      const lastExpenseOn = await getLatestExpenseOn(supabase, user.id);
      const charged = subscriptionsResult.data.filter((s) => countsInTotals(s, now, lastExpenseOn));
      const rates = await newestStoredRates(
        supabase,
        user.id,
        baseCurrency,
        charged.map((s) => s.currency)
      );
      const inBase = subscriptionsInBase(charged, rates);
      pendingCount += inBase.pendingCount;
      subscriptions = inBase.converted.map((s) => ({
        id: s.id,
        name: s.merchant_pattern,
        monthly_amount: toMonthlyAmount(s.estimated_amount, s.frequency),
      }));
    } catch (error) {
      logger.warn('WhatIf', 'subscriptions unavailable:', error);
    }

    let goal: WhatIfContextResponse['goal'] = null;
    if (goalsResult.error) {
      logger.warn('WhatIf', 'goals unavailable:', goalsResult.error);
    } else {
      const nearest =
        ((goalsResult.data ?? []) as GoalRow[]).find((g) => g.target_amount > g.current_amount) ??
        null;
      if (nearest) {
        goal = {
          name: nearest.name,
          target_amount: nearest.target_amount,
          current_amount: nearest.current_amount,
          deadline: nearest.deadline,
        };
      }
    }

    const response: WhatIfContextResponse = {
      // Subscriptions alone are simulatable — a user with no recent categorized
      // spend but active subscriptions still gets the cancel toggles (AC #2)
      hasData: categories.length > 0 || subscriptions.length > 0,
      categories,
      subscriptions,
      goal,
      baseCurrency,
      pendingCount,
    };
    return NextResponse.json(response);
  } catch (error) {
    logger.error('WhatIf', 'GET failed:', error);
    return NextResponse.json(
      { error: { message: 'Failed to load simulation context' } },
      { status: 500 }
    );
  }
}
