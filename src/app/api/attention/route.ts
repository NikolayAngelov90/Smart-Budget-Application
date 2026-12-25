/**
 * GET /api/attention — the ONE item of the home page's attention slot (17-6; spec section 4),
 * replacing four calls the home page made (notices, feature-disclosure, reengagement,
 * comeback). The fixed order:
 *
 *   1. account notices   2. the first transaction (none yet)   3. welcome back (14+ days away)
 *   4. the active comeback challenge (gamification on)   5. a budget over or near its limit
 *   6. one feature introduction
 *
 * Step 5 is decided on the client, from the budgets the home page loads for its tile; so when
 * none of 1-4 applies, the answer carries the feature introductions for step 6.
 *
 * All sources are read in parallel, as the home page read them before: the comeback challenge is
 * created on read when a return qualifies, whether or not a notice outranks it today, so nothing
 * is lost by waiting (it is still there on a later visit, and on /budgets).
 *
 * Degradation (docs/api-conventions.md#Error-Handling): the slot cannot say what is most
 * important without every source, so any read failure is a 500, never an empty slot cached as if
 * nothing needed attention.
 */

import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/utils/logger';
import {
  loadComeback,
  loadDisclosure,
  loadNotices,
  loadReengagement,
} from '@/lib/attention/sources';
import type { AttentionItem, AttentionResponse } from '@/lib/attention/types';
import type { UserPreferences } from '@/types/user.types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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
    const db = supabase as unknown as SupabaseClient;

    // The notices and the transactions count need nothing else: they start at once, alongside
    // the preferences, which the other three need (17-6, measured: the preferences read used to
    // run alone first).
    const noticesRead = loadNotices(db, user.id);
    // A query builder runs only when something awaits it: Promise.resolve starts it now.
    const countRead = Promise.resolve(
      supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
    );
    // Both are awaited below; until then a rejection must not count as unhandled.
    noticesRead.catch(() => undefined);
    countRead.catch(() => undefined);

    const { data: profile, error: prefsError } = await supabase
      .from('user_profiles')
      .select('preferences')
      .eq('id', user.id)
      .maybeSingle();
    if (prefsError) throw new Error(`preferences read failed: ${prefsError.message}`);
    const prefs = (profile?.preferences ?? {}) as Partial<UserPreferences> &
      Record<string, unknown>;
    // The opt-out's default is ON (useGamification: `?? true`).
    const gamification = prefs.gamification_enabled ?? true;

    const [notices, transactions, reengagement, comeback, disclosure] = await Promise.all([
      noticesRead,
      countRead,
      loadReengagement(db, user.id, prefs),
      gamification ? loadComeback(user.id) : Promise.resolve(null),
      loadDisclosure(user.id, prefs),
    ]);
    if (transactions.error) {
      throw new Error(`transactions count failed: ${transactions.error.message}`);
    }

    const challenge = comeback?.challenge;
    const comebackActive =
      !!challenge &&
      challenge.status === 'active' &&
      new Date(challenge.expires_at).getTime() > Date.now();

    let item: AttentionItem | null = null;
    if (notices.length > 0) item = { kind: 'notices', notices };
    else if ((transactions.count ?? 0) === 0) item = { kind: 'firstTransaction' };
    else if (reengagement.summary) item = { kind: 'welcomeBack', reengagement };
    else if (comebackActive && comeback) item = { kind: 'comeback', comeback };

    const response: AttentionResponse = item ? { item } : { item: null, disclosure };
    return NextResponse.json(response);
  } catch (error) {
    logger.error('Attention', 'GET failed:', error);
    return NextResponse.json({ error: { message: 'Failed to load attention' } }, { status: 500 });
  }
}
