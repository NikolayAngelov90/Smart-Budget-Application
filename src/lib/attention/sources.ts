/**
 * The four things the home page's attention slot can show from the server (17-6; spec section
 * 4): account notices, welcome back, the comeback challenge, a feature introduction. Each was its
 * own GET route; their cores live here so the routes (still used by their pages) and
 * `/api/attention` (one call for the home page) answer the same way.
 *
 * Degradation (docs/api-conventions.md#Error-Handling): each of these IS its answer, so a read
 * failure throws (the caller returns 500), never an empty value: an empty answer would be cached
 * by the SWR localStorage provider and hide a real notice or challenge.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/utils/logger';
import type { AccountNotice } from '@/lib/accountNotices/noticeMessage';
import { withCategoryKeys } from '@/lib/accountNotices/noticeCategories';
import { getReengagementSummary } from '@/lib/services/reengagementService';
import { getFeatureState } from '@/lib/services/featureStateService';
import { computeDisclosure } from '@/lib/ai/disclosureEngine';
import { isEligibleForChallenge } from '@/lib/ai/comebackEngine';
import { localDayKey } from '@/lib/ai/streakEngine';
import { getStreak } from '@/lib/services/streakService';
import { unlockAchievements } from '@/lib/services/achievementService';
import {
  completeChallengeIfEarned,
  countLogsSince,
  createChallenge,
  getLatestChallenge,
  markStatus,
} from '@/lib/services/comebackService';
import type {
  ComebackChallenge,
  ComebackResponse,
  DisclosureResponse,
  ReengagementResponse,
} from '@/types/database.types';
import type { UserPreferences } from '@/types/user.types';

/** The person's undismissed account notices, oldest first, read through their own session (RLS). */
export async function loadNotices(
  supabase: SupabaseClient,
  userId: string
): Promise<AccountNotice[]> {
  const { data, error } = await supabase
    .from('account_notices')
    .select('id, kind, cause, household_id, params, created_at')
    .eq('recipient_id', userId)
    .is('dismissed_at', null)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`notices read failed: ${error.message}`);
  return withCategoryKeys(supabase, (data ?? []) as AccountNotice[], () => userId);
}

/** The welcome-back summary for a returning lapsed person, or null. */
export async function loadReengagement(
  supabase: SupabaseClient,
  userId: string,
  prefs: Partial<UserPreferences> | null
): Promise<ReengagementResponse> {
  // The service is typed for the generated client; the generic one is the same at run time.
  const summary = await getReengagementSummary(
    supabase as Parameters<typeof getReengagementSummary>[0],
    userId,
    prefs
  );
  return { summary };
}

/** Which features are unlocked and which introduction is waiting (show-all respected). */
export async function loadDisclosure(
  userId: string,
  prefs: Record<string, unknown>
): Promise<DisclosureResponse> {
  return disclosureFrom(await getFeatureState(userId), prefs);
}

/** The answer from a feature state already read (17-6: read alongside the preferences). */
export function disclosureFrom(
  state: Awaited<ReturnType<typeof getFeatureState>>,
  prefs: Record<string, unknown>
): DisclosureResponse {
  const { unlocked, pending } = computeDisclosure(state, prefs.disclosure_show_all === true);
  return {
    transactionsCount: state.transactions_count,
    daysActive: state.days_active,
    unlocked,
    pending,
  };
}

/**
 * The active comeback challenge and its progress, or one created when a 7+ day absence
 * qualifies (create-on-read; the partial unique index makes concurrent reads race-safe). Lazy
 * expiry, and a self-heal of a challenge whose target was reached outside the POST path.
 */
export async function loadComeback(userId: string): Promise<ComebackResponse> {
  const now = new Date();
  const [streak, latest] = await Promise.all([
    // Streak is the eligibility SIGNAL, not this answer's core — a broken
    // streaks read means "can't offer a challenge", never a 500
    getStreak(userId).catch((error) => {
      logger.warn('ComebackAPI', 'streaks unavailable, no challenge offer:', error);
      return null;
    }),
    getLatestChallenge(userId),
  ]);

  let challenge: ComebackChallenge | null = null;
  let expiryFailed = false;

  if (latest?.status === 'active') {
    if (new Date(latest.expires_at).getTime() <= now.getTime()) {
      // Lazy expiry — on failure, DON'T create a replacement this request:
      // the 23505 re-read would hand back this expired-but-active row (15-4)
      await markStatus(userId, latest.id, 'expired').catch((error) => {
        expiryFailed = true;
        logger.warn('ComebackAPI', 'lazy expiry failed (non-fatal):', error);
      });
    } else {
      challenge = latest;
    }
  }

  if (!challenge && !expiryFailed && isEligibleForChallenge(streak, latest, localDayKey(now))) {
    challenge = await createChallenge(userId, streak!.current_streak);
  }

  const loggedCount = challenge ? await countLogsSince(userId, challenge.started_at) : 0;

  // Self-heal: target reached through a path that never evaluated completion
  if (challenge && loggedCount >= challenge.target_count) {
    const completion = await completeChallengeIfEarned(
      userId,
      challenge,
      streak?.current_streak ?? 0
    ).catch((error) => {
      logger.warn('ComebackAPI', 'self-heal completion failed (non-fatal):', error);
      return null;
    });
    if (completion) {
      // Award Phoenix idempotently (no toast here — GET responses are
      // cacheable state; the badge appears in the gallery, and the next
      // POST's latest-completed repair signal covers the toast path)
      await unlockAchievements(userId, ['comeback']).catch((error) => {
        logger.warn('ComebackAPI', 'Phoenix unlock failed (retryable):', error);
      });
      challenge = { ...challenge, status: 'completed' };
    }
  }

  return { challenge, loggedCount };
}
