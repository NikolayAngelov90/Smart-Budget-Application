/**
 * API Route: Values plan
 * Story 14.1: Values-Based Spending Plan
 *
 * GET  /api/values            - list the caller's values (priority order) with category ids
 * POST /api/values { name, categoryIds? } - create a value
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { nameApiMessage, nameProblemOf, nameSchema } from '@/lib/validation/names';

/** A refused NAME says so, with its code (spec-cyrillic-names); other failures keep the generic message. */
function nameFailure(error: z.ZodError) {
  const problem = nameProblemOf(error);
  return problem
    ? errorBody('INVALID_INPUT', nameApiMessage('Value', problem, 50), { problem })
    : null;
}
import { createClient } from '@/lib/supabase/server';
import { getValuesPlan, createValue } from '@/lib/services/valuesService';
import { logger } from '@/lib/utils/logger';
import { errorBody } from '@/lib/errors/errorCodes';
import { invalidJsonResponse, readJsonBody } from '@/lib/http/readJsonBody';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  name: nameSchema('value'), // the shared name rule (spec-cyrillic-names)
  categoryIds: z.array(z.string().uuid()).optional(),
});

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(errorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    const values = await getValuesPlan(user.id);
    return NextResponse.json({ data: values });
  } catch (error) {
    logger.error('Values', 'GET failed:', error);
    return NextResponse.json(errorBody('INTERNAL_ERROR', 'Failed to load values'), { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(errorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    const read = await readJsonBody(request);

    if (!read.ok) return invalidJsonResponse();

    const body = read.body;
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        nameFailure(parsed.error) ??
          errorBody('INVALID_INPUT', 'A value name (1–50 chars) is required'),
        { status: 400 }
      );
    }

    const value = await createValue(user.id, parsed.data);
    return NextResponse.json({ data: value }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      return NextResponse.json(errorBody('VALUE_NAME_TAKEN', error.message), { status: 409 });
    }
    if (error instanceof Error && error.message.includes('characters')) {
      return NextResponse.json(errorBody('INVALID_INPUT', error.message), { status: 400 });
    }
    logger.error('Values', 'POST failed:', error);
    return NextResponse.json(errorBody('INTERNAL_ERROR', 'Failed to create value'), {
      status: 500,
    });
  }
}
