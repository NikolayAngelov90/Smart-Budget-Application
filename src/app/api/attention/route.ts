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
 * The reads that need nothing (the notices, the transactions count, the feature state) start at
 * once, alongside the preferences; welcome back and the comeback challenge need the preferences,
 * so they start when those are in. Every source is read whatever outranks it, as the home page
 * read them before: the comeback challenge is created on read when a return qualifies, so it is
 * there on a later visit, and on /budgets at once (its clock runs from creation).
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
  disclosureFrom,
  loadComeback,
  loadNotices,
  loadReengagement,
} from '@/lib/attention/sources';
import { getFeatureState } from '@/lib/services/featureStateService';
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

    // Measured (17-6): the preferences read ran alone first; these three need nothing from it.
    const noticesRead = loadNotices(db, user.id);
    const featureStateRead = getFeatureState(user.id);
    // A query builder runs only when something awaits it: Promise.resolve starts it now.
    const countRead = Promise.resolve(
      supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
    );
    // Both are awaited below; until then a rejection must not count as unhandled.
    noticesRead.catch(() => {
      // swallow-ok: only marks the rejection handled until Promise.all below awaits it and
      // turns it into the 500.
    });
    countRead.catch(() => {
      // swallow-ok: as above; the count's error is read from its result below.
    });
    featureStateRead.catch(() => {
      // swallow-ok: as above; Promise.all below turns a failure into the 500.
    });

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

    const [notices, transactions, reengagement, comeback, featureState] = await Promise.all([
      noticesRead,
      countRead,
      loadReengagement(db, user.id, prefs),
      gamification ? loadComeback(user.id) : Promise.resolve(null),
      featureStateRead,
    ]);
    if (transactions.error) {
      throw new Error(`transactions count failed: ${transactions.error.message}`);
    }
    // No count is not zero: it would show the first-transaction prompt to someone with many.
    if (transactions.count === null || transactions.count === undefined) {
      throw new Error('transactions count unknown');
    }
    const disclosure = disclosureFrom(featureState, prefs);

    const challenge = comeback?.challenge;
    const comebackActive =
      !!challenge &&
      challenge.status === 'active' &&
      new Date(challenge.expires_at).getTime() > Date.now();

    let item: AttentionItem | null = null;
    if (notices.length > 0) item = { kind: 'notices', notices };
    else if (transactions.count === 0) item = { kind: 'firstTransaction' };
    else if (reengagement.summary) item = { kind: 'welcomeBack', reengagement };
    else if (comebackActive && comeback) item = { kind: 'comeback', comeback };

    const response: AttentionResponse = item ? { item } : { item: null, disclosure };
    return NextResponse.json(response);
  } catch (error) {
    logger.error('Attention', 'GET failed:', error);
    return NextResponse.json({ error: { message: 'Failed to load attention' } }, { status: 500 });
  }
}
