/**
 * Insight Generation API Endpoint
 *
 * POST /api/insights/generate
 *
 * Triggers generation of AI-powered budget insights for the authenticated user.
 * Supports optional forceRegenerate parameter to bypass cache.
 *
 * Story 6.5: Insight Generation Scheduling and Manual Refresh
 * AC8: Rate Limiting - Max 1 manual refresh per 5 minutes
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { generateInsights } from '@/lib/services/insightService';
import { checkRateLimit } from '@/lib/services/rateLimitService';
import { logger } from '@/lib/utils/logger';
import { flatErrorBody } from '@/lib/errors/errorCodes';

/**
 * POST handler for insight generation
 *
 * @example
 * POST /api/insights/generate?forceRegenerate=true
 *
 * Response:
 * {
 *   "success": true,
 *   "count": 5,
 *   "message": "Generated 5 insights successfully"
 * }
 */
export async function POST(request: NextRequest) {
  try {
    // Authenticate user
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized', { success: false }), {
        status: 401,
      });
    }

    // Parse query parameters
    const searchParams = request.nextUrl.searchParams;
    const forceRegenerate = searchParams.get('forceRegenerate') === 'true';

    // Rate limiting check (only for manual refreshes with forceRegenerate=true)
    if (forceRegenerate) {
      // Check if user has exceeded rate limit
      const rateLimitCheck = await checkRateLimit(user.id);

      if (rateLimitCheck.exceeded) {
        logger.info(
          'Insights',
          `User ${user.id} exceeded rate limit. ${rateLimitCheck.remainingSeconds}s remaining`
        );

        return NextResponse.json(
          flatErrorBody('RATE_LIMITED', 'Rate limit exceeded', {
            success: false,
            remainingSeconds: rateLimitCheck.remainingSeconds,
          }),
          { status: 429 }
        );
      }

      // Note: checkRateLimit() already consumes a token via ratelimiter.limit()
      // when using Upstash. No separate recordRateLimitAction() call needed.
    }

    // Generate insights
    const startTime = Date.now();
    const insights = await generateInsights(user.id, forceRegenerate);
    const elapsedTime = Date.now() - startTime;

    // Return success response
    return NextResponse.json(
      {
        success: true,
        count: insights.length,
        message: `Generated ${insights.length} insight${insights.length !== 1 ? 's' : ''} successfully`,
        elapsedMs: elapsedTime,
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error('Insights', 'Error generating insights:', error);

    return NextResponse.json(
      flatErrorBody('INTERNAL_ERROR', 'Failed to generate insights', {
        success: false,
        details: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500 }
    );
  }
}

/**
 * GET handler - returns error (only POST is supported)
 */
export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: 'Method not allowed. Use POST to generate insights.',
    },
    { status: 405 }
  );
}
