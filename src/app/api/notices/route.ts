/**
 * GET /api/notices - the signed-in person's undismissed account notices
 * (spec-account-deletion-notifications).
 *
 * Read through the person's OWN session, so RLS ("own notices are readable")
 * decides what comes back. A notice holds a kind, a cause and non-personal
 * params; the client renders the text in the UI language.
 *
 * Degradation (docs/api-conventions.md#Error-Handling): the notices ARE the
 * response, so a query error is a 500, never an empty list. An empty list would
 * be cached by the SWR localStorage provider and hide real notices.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/utils/logger';
import { loadNotices } from '@/lib/attention/sources';

export const dynamic = 'force-dynamic';

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
  }

  // account_notices is not in the generated Database types: the generic client.
  try {
    const notices = await loadNotices(supabase as unknown as SupabaseClient, user.id);
    return NextResponse.json({ data: notices });
  } catch (error) {
    logger.error('Notices', `GET failed: ${(error as Error).message}`);
    return NextResponse.json({ error: { message: 'Failed to load notices' } }, { status: 500 });
  }
}
