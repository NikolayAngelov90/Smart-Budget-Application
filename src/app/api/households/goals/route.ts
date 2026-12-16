/**
 * API Route: Household shared savings goals
 * Story 13.9
 *
 * GET  /api/households/goals  - shared goals (with per-member breakdown) for the caller's household
 * POST /api/households/goals  - create a shared goal { name, target_amount, deadline? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { nameApiMessage, nameProblemOf, nameSchema } from '@/lib/validation/names';

/** A refused NAME says so, with its code (spec-cyrillic-names); other failures keep the generic message. */
function nameFailure(error: z.ZodError) {
  const problem = nameProblemOf(error);
  return problem ? { error: { message: nameApiMessage('Goal', problem, 100), problem } } : null;
}
import { createClient } from '@/lib/supabase/server';
import { getHouseholdGoals, createHouseholdGoal } from '@/lib/services/householdGoalService';
import { NotHouseholdMemberError } from '@/lib/services/householdService';
import { logger } from '@/lib/utils/logger';
import { invalidJsonResponse, readJsonBody } from '@/lib/http/readJsonBody';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  name: nameSchema('sharedGoal'), // the shared name rule (spec-cyrillic-names)
  target_amount: z.number().positive('Target must be greater than 0'),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return error || !user ? null : user;
}

export async function GET() {
  try {
    const user = await requireUser();
    if (!user) return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    const goals = await getHouseholdGoals(user.id);
    return NextResponse.json({ data: goals });
  } catch (error) {
    logger.error('HouseholdGoals', 'GET failed:', error);
    return NextResponse.json({ error: { message: 'Failed to load goals' } }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    if (!user) return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });

    const read = await readJsonBody(request);

    if (!read.ok) return invalidJsonResponse();

    const body = read.body;
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        nameFailure(parsed.error) ?? {
          error: { message: 'A valid name and target amount are required' },
        },
        { status: 400 }
      );
    }

    const goal = await createHouseholdGoal(user.id, parsed.data);
    return NextResponse.json({ data: goal });
  } catch (error) {
    if (error instanceof NotHouseholdMemberError) {
      return NextResponse.json({ error: { message: error.message } }, { status: 403 });
    }
    logger.error('HouseholdGoals', 'POST failed:', error);
    return NextResponse.json({ error: { message: 'Failed to create goal' } }, { status: 500 });
  }
}
