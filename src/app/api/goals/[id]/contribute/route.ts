/**
 * Goal Contribution API Route
 * Story 11.5: Savings Goals
 *
 * POST /api/goals/[id]/contribute — add a contribution to a savings goal
 *
 * Security:
 * - Authentication required (Supabase session)
 * - Row Level Security enforced via user-scoped client
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { addContribution } from '@/lib/services/goalService';
import { logger } from '@/lib/utils/logger';
import { errorBody } from '@/lib/errors/errorCodes';
import { isContributionRateRefusal } from '@/lib/services/contributionRate';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/goals/[id]/contribute
 * Body: { amount: number, note?: string | null }
 */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(errorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const amount = Number(body.amount);
    const note = body.note != null ? String(body.note) : null;

    if (isNaN(amount) || amount <= 0) {
      return NextResponse.json(errorBody('AMOUNT_NOT_POSITIVE', 'amount must be greater than 0'), {
        status: 400,
      });
    }

    const updatedGoal = await addContribution(supabase, user.id, id, { amount, note });
    return NextResponse.json(updatedGoal);
  } catch (error) {
    // No ECB rate into the goal's currency today: refused, nothing stored (T6).
    if (isContributionRateRefusal(error)) {
      return NextResponse.json(
        errorBody('CONTRIBUTION_RATE_UNAVAILABLE', 'No exchange rate into the goal currency today'),
        { status: 503 }
      );
    }
    const msg = error instanceof Error ? error.message : '';
    if (msg === 'Goal not found' || msg.includes('Goal not found')) {
      return NextResponse.json(errorBody('GOAL_NOT_FOUND', 'Not found'), { status: 404 });
    }
    logger.error('GoalsAPI', 'Error adding contribution:', error);
    return NextResponse.json(errorBody('INTERNAL_ERROR', 'Failed to manage goals'), {
      status: 500,
    });
  }
}
