/**
 * Vercel Cron Job Endpoint — Weekly Digest Generation
 *
 * GET /api/cron/weekly-digest
 *
 * Scheduled to run weekly (Monday 08:00 UTC, configured in vercel.json)
 * Generates a financial digest for each eligible user for the previous week.
 *
 * Authentication: Requires CRON_SECRET environment variable via Authorization header
 *
 * Story 11.7: Weekly Financial Digest (ADR-019)
 * AC1: Digest generated per eligible user every Monday for the previous week
 * AC4: Upsert ensures idempotency if cron runs twice
 * AC5: Users with weekly_digest_enabled = false are skipped
 */

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { startOfWeek, subWeeks } from 'date-fns';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
import { generateDigestForUser } from '@/lib/services/digestService';
import { dispatchCategorizedPush, isPushConfigured } from '@/lib/services/pushService';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getAlreadyDelivered,
  markDelivered,
  weekPeriodKey,
} from '@/lib/services/notificationDeliveryService';
import { logger } from '@/lib/utils/logger';
import { deliverAccountNoticePushes } from '@/lib/services/accountNoticeService';

export async function GET(request: NextRequest) {
  const startTime = Date.now();

  try {
    // 1. Verify cron secret using timing-safe comparison
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '') ?? '';
    const cronSecret = process.env.CRON_SECRET ?? '';

    const isAuthorized =
      token.length > 0 &&
      cronSecret.length > 0 &&
      token.length === cronSecret.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(cronSecret));

    if (!isAuthorized) {
      logger.error('WeeklyDigestCron', 'Unauthorized access attempt');
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    logger.info('WeeklyDigestCron', 'Starting weekly digest generation');

    // ABORT BEFORE THE COHORT IF PUSH CANNOT WORK AT ALL.
    // With VAPID absent, sendPushToUser used to return silently, the dispatcher
    // returned 'sent', and EVERY user in the cohort got a delivery marker —
    // permanently suppressing a notification nobody ever received. Checked once
    // here rather than discovered per user, because the per-user version writes
    // the damage before it reports it.
    if (!isPushConfigured()) {
      logger.error(
        'WeeklyDigestCron',
        'VAPID keys are not configured — aborting before any user is processed. ' +
          'Continuing would mark the whole cohort as delivered.'
      );
      return NextResponse.json(
        { success: false, error: 'Push is not configured' },
        { status: 500 }
      );
    }

    // Account notices (spec-account-deletion-notifications): this daily run is
    // where a deferred or failed notice push is retried, for 7 days after the
    // notice was created. Its own job, run BEFORE the digest so none of the
    // digest's early returns (no eligible users, a failed lookup) can skip it.
    // It never throws, and its outcome never changes the digest's.
    // Guarded although it never throws: a regression there must not cost the digest.
    const noticePushes = await deliverAccountNoticePushes().catch((error: unknown) => {
      logger.error('WeeklyDigestCron', 'account notice retry failed (non-fatal):', error);
      return null;
    });

    // 2. Compute the previous week's Monday (week_start)
    const now = new Date();
    const prevWeek = subWeeks(now, 1);
    const weekStart = startOfWeek(prevWeek, { weekStartsOn: 1 });

    // 3. Query all user profiles including preferences
    const supabase = createServiceRoleClient();

    // DW-4: one marker per ISO week. Users already pushed this week are skipped
    // entirely — which also stops the (idempotent) digest upsert from re-running
    // for them on every hourly pass.
    const periodKey = weekPeriodKey();
    let pushesSent = 0;
    let pushesDeferred = 0;
    const { data: users, error: usersError } = await supabase
      .from('user_profiles')
      .select('id, preferences')
      .limit(1000);

    if (usersError) {
      logger.error('WeeklyDigestCron', 'Error querying users:', usersError);
      throw new Error(usersError.message);
    }

    const usersToProcess = users ?? [];

    if (usersToProcess.length === 0) {
      logger.info('WeeklyDigestCron', 'No users found to process');
      return NextResponse.json(
        {
          success: true,
          usersProcessed: 0,
          digestsGenerated: 0,
          noticePushes,
          errors: [],
          elapsedMs: Date.now() - startTime,
        },
        { status: 200 }
      );
    }

    // Amounts still waiting for their rate get it now if it is there: a digest with one
    // missing is not written (digestService). Never throws.
    await convertPendingTransactions(supabase as unknown as SupabaseClient, { limit: 1000 });

    // 4. Process in batches of 20
    let usersProcessed = 0;
    let digestsGenerated = 0;
    let digestsWaiting = 0;
    const errors: Array<{ userId: string; error: string }> = [];

    const batchSize = 20;
    let deliveredThisWeek: Set<string>;
    try {
      deliveredThisWeek = await getAlreadyDelivered(
        supabase as unknown as SupabaseClient,
        'weekly_digest',
        periodKey,
        (users ?? []).map((u: { id: string }) => u.id)
      );
    } catch {
      // Fail closed: without the marker set we cannot tell who was already
      // pushed, and sending would risk duplicating the whole cohort. The next
      // hourly run retries.
      return NextResponse.json(
        { success: false, error: 'Delivery lookup failed' },
        { status: 500 }
      );
    }

    for (let i = 0; i < usersToProcess.length; i += batchSize) {
      const batch = usersToProcess.slice(i, i + batchSize);

      const batchPromises = batch.map(async (user) => {
        try {
          usersProcessed++;

          // AC5: Skip users who have opted out
          const prefs = (user.preferences as Record<string, unknown>) ?? {};
          const digestEnabled = prefs.weekly_digest_enabled !== false;
          if (!digestEnabled) {
            logger.info('WeeklyDigestCron', `Skipping user ${user.id} (digest disabled)`);
            return;
          }

          // Already pushed for this week — nothing left to do for them.
          if (deliveredThisWeek.has(user.id)) return;

          // Pass the user's currency preference so digest amounts match their settings
          const currency =
            // eslint-disable-next-line no-restricted-syntax
            typeof prefs.currency_format === 'string' ? prefs.currency_format : 'EUR';
          const digest = await generateDigestForUser(user.id, weekStart, currency);
          if (digest === 'waiting') {
            // No digest, so no push that announces one. Left unmarked ON PURPOSE: the
            // next daily run finds the amounts converted and sends it then.
            digestsWaiting++;
            return;
          }
          digestsGenerated++;

          // DW-4: the heads-up push now DEFERS instead of being dropped.
          //
          // This job used to run once, Monday 08:00 UTC. A quiet window
          // covering that hour killed the digest push every single week. It now
          // runs hourly on Mondays and records a per-week marker, so the push
          // lands as soon as the user's quiet hours are over.
          //
          // Expiry comes from the period key: once the ISO week rolls over the
          // marker is never consulted again, so nothing arrives describing a
          // week the user has long since moved past.
          const outcome = await dispatchCategorizedPush(user.id, 'digest', {
            type: 'digest',
            message: { event: 'weekly_digest' },
            data: { url: '/insights/digest' },
          });

          if (outcome === 'sent') {
            await markDelivered(
              supabase as unknown as SupabaseClient,
              'weekly_digest',
              periodKey,
              user.id
            );
            pushesSent++;
          } else if (outcome === 'deferred') {
            // Left unmarked ON PURPOSE so the next hourly run retries.
            pushesDeferred++;
          }

          logger.info('WeeklyDigestCron', `Digest generated for user ${user.id}`);
        } catch (error) {
          logger.error('WeeklyDigestCron', `Error for user ${user.id}:`, error);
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
      'WeeklyDigestCron',
      `Completed: ${usersProcessed} users processed, ${digestsGenerated} digests generated, ` +
        `${pushesSent} pushes sent, ${pushesDeferred} deferred (quiet hours - retried next run), ` +
        `${errors.length} errors, ${elapsedMs}ms`
    );

    return NextResponse.json(
      {
        success: true,
        usersProcessed,
        digestsGenerated,
        digestsWaiting,
        noticePushes,
        errors: errors.length > 0 ? errors.slice(0, 10) : [],
        elapsedMs,
      },
      { status: 200 }
    );
  } catch (error) {
    const elapsedMs = Date.now() - startTime;
    logger.error('WeeklyDigestCron', 'Fatal error:', error);

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to run weekly digest generation',
        details: error instanceof Error ? error.message : 'Unknown error',
        elapsedMs,
      },
      { status: 500 }
    );
  }
}

export async function POST() {
  return NextResponse.json(
    { success: false, error: 'Method not allowed. Use GET for cron job execution.' },
    { status: 405 }
  );
}
