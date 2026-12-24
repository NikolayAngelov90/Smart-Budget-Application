/**
 * API Route: Subscription Status Update
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * PATCH /api/subscriptions/:id - Update subscription status (remove, keep, restore)
 *
 * Security:
 * - Authentication required (Supabase session)
 * - Row Level Security enforced (user can only modify own subscriptions)
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { updateSubscriptionStatus } from '@/lib/services/subscriptionService';
import { logger } from '@/lib/utils/logger';

// 'dismissed' = removed; 'kept'; and a restore: Undo returns the status it had, "Restore" in the
// removed list returns 'active'.
const VALID_STATUSES = ['dismissed', 'kept', 'active', 'unused'] as const;

const updateSubscriptionSchema = z.object({
  status: z.enum(VALID_STATUSES, {
    error: `Status must be one of: ${VALID_STATUSES.join(', ')}`,
  }),
});

/**
 * PATCH /api/subscriptions/:id
 * Remove ('dismissed'), keep, or restore a subscription. 409 when that change is not allowed
 * from its current status or the status changed meanwhile.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    const { id } = await params;

    // Validate request body
    const body = await request.json();
    const parsed = updateSubscriptionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            message: 'Validation failed',
            details: parsed.error.flatten().fieldErrors,
          },
        },
        { status: 400 }
      );
    }

    const result = await updateSubscriptionStatus(supabase, user.id, id, parsed.data.status);

    if (result.outcome === 'not_found') {
      return NextResponse.json({ error: { message: 'Subscription not found' } }, { status: 404 });
    }
    if (result.outcome === 'conflict') {
      // Not this change from its current status (see STATUS_TRANSITIONS), or it changed
      // since it was read: nothing is written, and the screen says the update failed.
      return NextResponse.json(
        { error: { message: 'Status changed meanwhile', current: result.current } },
        { status: 409 }
      );
    }

    // `previous`: the status the server read, which Undo returns to.
    return NextResponse.json({ data: result.data, previous: result.previous });
  } catch (error) {
    logger.error('SubscriptionsAPI', 'Error updating subscription:', error);
    return NextResponse.json(
      {
        error: {
          message: 'Failed to update subscription',
        },
      },
      { status: 500 }
    );
  }
}
