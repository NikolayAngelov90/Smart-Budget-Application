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
import { buildLiveRateMap, convertToPreferred } from '@/lib/services/currencyConversion';
import { resolvePreferredCurrency } from '@/lib/services/preferredCurrency';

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

    // goals are not in the typed Database schema (goalService pattern)
    const genericClient = supabase as unknown as SupabaseClient;

    const [historyResult, categoriesResult, subscriptionsResult, goalsResult] = await Promise.all([
      // Prior 3 calendar months of expenses (excludes the partial current month)
      supabase
        .from('transactions')
        .select('category_id, amount, currency, exchange_rate, date')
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
        .select('id, merchant_pattern, estimated_amount, frequency')
        .eq('user_id', user.id)
        .eq('status', 'active'),
      // 14-3 reviewed shape: future deadlines only, unmet pick client-side
      genericClient
        .from('goals')
        .select('name, target_amount, current_amount, deadline')
        .eq('user_id', user.id)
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

    // Per-category average: bucket by category × YYYY-MM month key (timezone-safe
    // string slice), fixed window — see fixedWindowMonthlyAverage. Same divisor
    // semantics as the nudge helper / forecastEngine. Currency conversion now
    // matches the dashboard exactly (DW-1) - stored rate, then live fallback.
    // DW-1: stored entry-time rate first, live rate as the fallback, matching
    // the dashboard. A foreign row with no stored rate used to be summed raw.
    const preferredCurrency = await resolvePreferredCurrency(supabase, user.id);
    const historyRows = historyResult.data ?? [];
    const liveRates = await buildLiveRateMap(historyRows, preferredCurrency, 'WhatIf');

    const monthMaps = new Map<string, Map<string, number>>();
    for (const tx of historyRows) {
      if (!tx.category_id) continue;
      const monthKey = String(tx.date).slice(0, 7);
      const amount = convertToPreferred(tx, preferredCurrency, liveRates);
      if (!monthMaps.has(tx.category_id)) monthMaps.set(tx.category_id, new Map());
      const byMonth = monthMaps.get(tx.category_id)!;
      byMonth.set(monthKey, (byMonth.get(monthKey) ?? 0) + amount);
    }

    const categories = (categoriesResult.data ?? [])
      .map((c) => {
        const monthlyTotals = Array.from(monthMaps.get(c.id)?.values() ?? []);
        const avg = Math.round(fixedWindowMonthlyAverage(monthlyTotals) * 100) / 100;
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
    if (subscriptionsResult.error) {
      logger.warn('WhatIf', 'subscriptions unavailable:', subscriptionsResult.error);
    } else {
      subscriptions = (subscriptionsResult.data ?? []).map((s) => ({
        id: s.id,
        name: s.merchant_pattern,
        monthly_amount: toMonthlyAmount(s.estimated_amount, s.frequency),
      }));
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
