/**
 * Vercel Cron Job Endpoint - Subscription Detection
 *
 * GET /api/cron/subscription-detect
 *
 * SCHEDULED DAILY (`0 2 * * *`), NOT WEEKLY, AND DELIBERATELY WITHOUT A DAY GATE.
 * It was `0 2 * * 0` and produced nothing, ever. The controlled comparison: on
 * 2026-09-21, same plan, same config file, same deployment, same CRON_SECRET,
 * `weekly-digest` (`0 9 * * *`, daily) fired at 09:00:13 while this job left no
 * trace at 02:00 - with only two crons declared, so the Hobby cap was not the
 * cause. A non-daily cron expression appears not to fire on this plan.
 *
 * No internal gate, unlike generate-insights: this handler is idempotent (it
 * upserts on user_id + merchant_pattern and leaves dismissed rows alone), and
 * flagUnusedSubscriptions in the same handler is strictly BETTER run daily,
 * because "no charge for more than 1.5x the interval, and other expenses recorded
 * after it was due" is a time-based transition. A
 * gate here would only add the failure mode that hid generate-insights' death:
 * 29 days in 30 of "skipped" logs look identical to a job that has stopped
 * firing.
 *
 * See docs/cron-schedule.md for the full evidence.
 *
 * Scheduled to run weekly (Sunday 02:00 UTC, configured in vercel.json)
 * Scans all eligible users' transactions for recurring subscription patterns.
 *
 * Authentication: Requires CRON_SECRET environment variable via Authorization header
 *
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 * AC5: Cron job processes eligible users in batches within Vercel 10-second timeout
 */

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createServiceRoleClient } from '@/lib/supabase/server';
import {
  detectSubscriptions,
  flagUnusedSubscriptions,
  hasEnoughHistory,
} from '@/lib/services/subscriptionService';
import { logger } from '@/lib/utils/logger';
import { deliverAccountNoticePushes } from '@/lib/services/accountNoticeService';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';

/**
 * GET handler for scheduled cron job
 */
export async function GET(request: NextRequest) {
  const startTime = Date.now();

  try {
    // 1. Verify cron secret token using timing-safe comparison
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '') ?? '';
    const cronSecret = process.env.CRON_SECRET ?? '';

    const isAuthorized =
      token.length > 0 &&
      cronSecret.length > 0 &&
      token.length === cronSecret.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(cronSecret));

    if (!isAuthorized) {
      logger.error('SubscriptionCron', 'Unauthorized access attempt');
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    logger.info('SubscriptionCron', 'Starting weekly subscription detection scan');

    // Account notices (spec-account-deletion-notifications): the SECOND daily
    // retry slot for a deferred or failed notice push, seven hours from the
    // digest's (09:00 UTC). One fixed hour can sit inside someone's quiet hours
    // every day; two slots this far apart cannot both. Run before this job's own
    // work so its early returns cannot skip it; never fails it.
    const noticePushes = await deliverAccountNoticePushes().catch((error: unknown) => {
      logger.error('SubscriptionCron', 'account notice retry failed (non-fatal):', error);
      return null;
    });

    // Currencies (spec-currencies-goals-pdf.md 10.1): the daily sweep of
    // transactions still waiting for an ECB rate. This job is the existing daily
    // slot (Vercel Hobby allows two crons; both are used). Like the notices, it
    // runs before this job's own work, so its early returns cannot skip it, and
    // it never fails it: a row it cannot convert stays pending.
    const conversions = await convertPendingTransactions(createServiceRoleClient(), {
      limit: 1000,
    }).catch((error: unknown) => {
      logger.error('SubscriptionCron', 'pending conversion failed (non-fatal):', error);
      return null;
    });

    // 2. Query all user IDs from user_profiles
    const supabase = createServiceRoleClient();
    const { data: users, error: usersError } = await supabase
      .from('user_profiles')
      .select('id')
      .limit(1000);

    if (usersError) {
      logger.error('SubscriptionCron', 'Error querying users:', usersError);
      throw usersError;
    }

    const usersToProcess = users || [];

    if (usersToProcess.length === 0) {
      logger.info('SubscriptionCron', 'No users found to process');
      return NextResponse.json(
        {
          success: true,
          usersProcessed: 0,
          totalUsers: 0,
          subscriptionsFound: 0,
          subscriptionsInserted: 0,
          subscriptionsUpdated: 0,
          subscriptionsUnchanged: 0,
          subscriptionsFailed: 0,
          subscriptionsFlagged: 0,
          noticePushes,
          conversions,
          errors: [],
          errorCount: 0,
          elapsedMs: Date.now() - startTime,
        },
        { status: 200 }
      );
    }

    // 3. Process users in batches
    let usersProcessed = 0;
    // What was really written (Niki, 2026-12-25): "found" alone read as if every pattern found
    // were a new subscription, while most nights they are rows that already exist.
    const totals = { found: 0, inserted: 0, updated: 0, unchanged: 0, failed: 0 };
    let totalFlagged = 0;
    const errors: Array<{ userId: string; error: string }> = [];

    const batchSize = 20;
    for (let i = 0; i < usersToProcess.length; i += batchSize) {
      const batch = usersToProcess.slice(i, i + batchSize);

      const batchPromises = batch.map(async (user) => {
        try {
          // Check if user has 3+ months of data
          const eligible = await hasEnoughHistory(user.id);
          if (!eligible) return;

          const outcome = await detectSubscriptions(user.id);
          // Counted (and logged) before the unused check: if that throws, what detection
          // already wrote is still reported.
          const unchanged = outcome.found - outcome.inserted - outcome.updated - outcome.failed;
          totals.found += outcome.found;
          totals.inserted += outcome.inserted;
          totals.updated += outcome.updated;
          totals.unchanged += unchanged;
          totals.failed += outcome.failed;
          logger.info(
            'SubscriptionCron',
            `User ${user.id}: ${outcome.found} found, ${outcome.inserted} new, ${outcome.updated} updated, ${unchanged} unchanged, ${outcome.failed} failed`
          );

          const flagged = await flagUnusedSubscriptions(user.id);
          usersProcessed++;
          totalFlagged += flagged;
          logger.info('SubscriptionCron', `User ${user.id}: ${flagged} flagged unused`);
        } catch (error) {
          logger.error('SubscriptionCron', `Error for user ${user.id}:`, error);
          errors.push({
            userId: user.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      });

      await Promise.all(batchPromises);
    }

    const elapsedMs = Date.now() - startTime;
    logger.info(
      'SubscriptionCron',
      `Completed: ${usersProcessed}/${usersToProcess.length} users, ${totals.found} found, ${totals.inserted} new, ${totals.updated} updated, ${totals.unchanged} unchanged, ${totals.failed} failed, ${totalFlagged} flagged unused, ${errors.length} errors, ${elapsedMs}ms`
    );

    // 4. Return metrics
    return NextResponse.json(
      {
        success: true,
        usersProcessed,
        totalUsers: usersToProcess.length,
        subscriptionsFound: totals.found,
        subscriptionsInserted: totals.inserted,
        subscriptionsUpdated: totals.updated,
        subscriptionsUnchanged: totals.unchanged,
        subscriptionsFailed: totals.failed,
        subscriptionsFlagged: totalFlagged,
        noticePushes,
        conversions,
        errors: errors.length > 0 ? errors.slice(0, 10) : [],
        errorCount: errors.length,
        elapsedMs,
      },
      { status: 200 }
    );
  } catch (error) {
    const elapsedMs = Date.now() - startTime;
    logger.error('SubscriptionCron', 'Fatal error:', error);

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to run subscription detection',
        details: error instanceof Error ? error.message : 'Unknown error',
        elapsedMs,
      },
      { status: 500 }
    );
  }
}

/**
 * POST handler - returns error (only GET is supported for cron jobs)
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: 'Method not allowed. Use GET for cron job execution.',
    },
    { status: 405 }
  );
}
