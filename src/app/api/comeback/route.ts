/**
 * Comeback Challenge API Route — Story 15.4 (FR31)
 *
 * GET /api/comeback — the user's active challenge (+ derived progress), or
 * creates one when a 7+ day absence qualifies (create-on-read; the partial
 * unique index makes concurrent GETs race-safe). Lazy expiry — no cron.
 * SELF-HEALS a target-reached challenge (15-4 review: savings-contribution
 * auto-logs fill the count outside the POST path, and a transiently-failed
 * completing POST must not strand a full progress bar) — state change only;
 * the one-shot celebration still rides POST envelopes exclusively.
 * Challenge state is this endpoint's CORE: read failures return 500
 * (error-as-empty poisons the SWR cache — 15-3 lesson).
 *
 * PATCH /api/comeback { action: 'dismiss' } (zod-validated) — the ONLY
 * client-driven transition. Completion is server-derived (never trust the
 * client).
 */

import { NextResponse } from 'next/server';
import { invalidJsonResponse, readJsonBody } from '@/lib/http/readJsonBody';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getActiveChallenge, markStatus } from '@/lib/services/comebackService';
import { loadComeback } from '@/lib/attention/sources';
import { logger } from '@/lib/utils/logger';
import type { ComebackResponse } from '@/types/database.types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const patchSchema = z.object({ action: z.literal('dismiss') });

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

    const response: ComebackResponse = await loadComeback(user.id);
    return NextResponse.json(response);
  } catch (error) {
    logger.error('ComebackAPI', 'Error loading comeback challenge:', error);
    return NextResponse.json(
      { error: { message: 'Failed to load comeback challenge' } },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    const read = await readJsonBody(request);
    if (!read.ok) return invalidJsonResponse();
    const parsed = patchSchema.safeParse(read.body);
    if (!parsed.success) {
      return NextResponse.json({ error: { message: 'Invalid action' } }, { status: 400 });
    }

    const active = await getActiveChallenge(user.id);
    if (!active) {
      return NextResponse.json({ error: { message: 'No active challenge' } }, { status: 404 });
    }

    await markStatus(user.id, active.id, 'dismissed');
    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error('ComebackAPI', 'Error dismissing comeback challenge:', error);
    return NextResponse.json(
      { error: { message: 'Failed to dismiss comeback challenge' } },
      { status: 500 }
    );
  }
}
