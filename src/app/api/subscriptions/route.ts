/**
 * API Route: Subscription Management (List)
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * GET /api/subscriptions - List user's detected subscriptions
 *
 * Security:
 * - Authentication required (Supabase session)
 * - Row Level Security enforced
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  getSubscriptionsForUser,
  hasEnoughHistory,
  getRemovedSubscriptionsForUser,
} from '@/lib/services/subscriptionService';
import { getLatestExpenseOn } from '@/lib/subscriptions/latestExpense';
import { logger } from '@/lib/utils/logger';

/**
 * GET /api/subscriptions
 * Returns detected subscriptions for the authenticated user.
 * Includes a `hasHistory` flag for progressive disclosure.
 */
export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    const [subscriptions, removed, eligible, lastExpenseOn] = await Promise.all([
      getSubscriptionsForUser(supabase, user.id),
      // Enrichment (docs/api-conventions.md#Error-Handling): if only the removed list cannot
      // be read, the list and every total still load; `removed: null` hides the "Removed"
      // list rather than claiming there is none.
      getRemovedSubscriptionsForUser(supabase, user.id).catch((failure: unknown) => {
        logger.warn('SubscriptionsAPI', '[SUBS_REMOVED] removed list not read', failure);
        return null;
      }),
      hasEnoughHistory(user.id),
      // Core: without it no total can tell an overdue kept subscription (a 500, never a guess).
      getLatestExpenseOn(supabase, user.id),
    ]);

    // The removed ones in their own list: `data` (what every total reads) never holds them.
    return NextResponse.json({
      data: subscriptions,
      removed,
      hasHistory: eligible,
      lastExpenseOn,
      count: subscriptions.length,
    });
  } catch (error) {
    logger.error('SubscriptionsAPI', 'Error fetching subscriptions:', error);
    return NextResponse.json(
      {
        error: {
          message: 'Failed to fetch subscriptions',
        },
      },
      { status: 500 }
    );
  }
}
