/**
 * OAuth Callback Route Handler
 * Story 1.3: Authentication Configuration and Middleware
 * Story 2.2: Social Login (Google and GitHub)
 *
 * This route handles OAuth callback redirects from providers (Google, GitHub).
 * After user authorizes with OAuth provider, they're redirected here with a code.
 * We exchange the code for a session and redirect to the dashboard.
 *
 * Flow:
 * 1. User clicks "Continue with Google/GitHub"
 * 2. Provider redirects to this route with ?code=xxx
 * 3. We exchange code for session
 * 4. Redirect to dashboard on success, login on failure
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { logger } from '@/lib/utils/logger';
import { checkName } from '@/lib/validation/names';
import { emailLocaleData, localeFromCookieHeader, storedEmailLocale } from '@/lib/auth/emailLocale';
import { RETURN_PATH_COOKIE, safeRedirectTarget } from '@/lib/auth/routeAccess';

/**
 * GET handler for OAuth callback
 * Exchanges authorization code for user session
 */
export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const origin = requestUrl.origin;

  // If there's a code, exchange it for a session
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      logger.error('AuthCallback', 'OAuth callback error:', error.message);
      // Redirect to login with error message
      return NextResponse.redirect(
        `${origin}/login?error=auth_failed&message=${encodeURIComponent(error.message)}`
      );
    }

    // Check if this is a new user and seed default categories
    if (data?.user) {
      const userId = data.user.id;

      // The language of Supabase's emails (src/lib/auth/emailLocale.ts): a Google
      // account has none in its metadata, so it is set from the language cookie the
      // first time. Best-effort: a failure never blocks the sign-in.
      const cookieLocale = localeFromCookieHeader(request.headers.get('cookie'));
      if (!storedEmailLocale(data.user.user_metadata) && cookieLocale) {
        const { error: localeError } = await supabase.auth.updateUser({
          data: emailLocaleData(cookieLocale),
        });
        if (localeError) {
          logger.warn('AuthCallback', 'Email language not stored:', localeError.message);
        }
      }

      // The language of push notifications: the app's language at this moment, only
      // while none is stored (a new Google account; email sign-up stores its own).
      // Never over one that is there. Best-effort too: the next sign-in tries again.
      if (cookieLocale) {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('preferences')
          .eq('id', userId)
          .maybeSingle();
        const preferences = profile?.preferences as { language?: unknown } | null | undefined;
        if (profile && !preferences?.language) {
          // Not in the typed Database schema, as in settingsService.
          const { error: languageError } = await (supabase as unknown as SupabaseClient).rpc(
            'patch_user_preferences',
            {
              p_patch: { language: cookieLocale },
            }
          );
          if (languageError) {
            logger.warn('AuthCallback', 'Language not stored:', languageError.message);
          }
        }
      }

      // Check if user has any categories (to determine if they're new)
      // FIXED: Added .eq('user_id', userId) to filter by current user
      const { data: existingCategories } = await supabase
        .from('categories')
        .select('id')
        .eq('user_id', userId)
        .limit(1);

      // If no categories exist, seed default categories for this new user
      if (!existingCategories || existingCategories.length === 0) {
        try {
          await supabase.rpc('seed_user_categories', {
            target_user_id: userId,
          });
          logger.info('AuthCallback', `Default categories seeded for new user: ${userId}`);
        } catch (seedError) {
          logger.error('AuthCallback', 'Failed to seed categories:', seedError);
          // Don't block login for seeding failure - categories can be added later
        }
      }

      // Story 11.1: Pre-fill display_name from OAuth metadata if available.
      // The provider's name follows the shared name rule (spec-cyrillic-names):
      // stored normalised, and only if it passes - a name the rule refuses (an
      // emoji, a zero-width joiner) is not pre-filled, the person can set one in
      // settings, and the database would refuse it anyway.
      const oauthDisplayName =
        data.user.user_metadata?.full_name || data.user.user_metadata?.name || null;
      const oauthName = oauthDisplayName ? checkName(oauthDisplayName, 'displayName') : null;

      if (oauthName?.ok) {
        try {
          // supabase-js RETURNS a refused write (e.g. the database CHECK) as
          // { error } rather than throwing it: log both.
          const { error: prefillError } = await supabase
            .from('user_profiles')
            .update({ display_name: oauthName.name })
            .eq('id', userId);
          if (prefillError) {
            logger.error('AuthCallback', 'Failed to pre-fill display name:', prefillError.message);
          }
        } catch (nameError) {
          logger.error('AuthCallback', 'Failed to pre-fill display name:', nameError);
        }
      } else if (oauthName) {
        logger.warn('AuthCallback', `OAuth display name not pre-filled: ${oauthName.problem}`);
      }
    }

    // Success: back where the person was going (a same-site path remembered in a cookie by the
    // sign-in page), else the start page. The middleware then validates the session.
    const target = safeRedirectTarget(readReturnPath(request.headers.get('cookie')), origin, '/');
    const response = NextResponse.redirect(`${origin}${target}`);
    response.headers.append(
      'Set-Cookie',
      `${RETURN_PATH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    );
    return response;
  }

  // No code present, redirect to login
  return NextResponse.redirect(`${origin}/login?error=missing_code`);
}

/** The remembered return path from the Cookie header, decoded once; malformed is none (never a 500). */
function readReturnPath(cookieHeader: string | null): string {
  const value = (cookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${RETURN_PATH_COOKIE}=`))
    ?.slice(RETURN_PATH_COOKIE.length + 1);
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    // swallow-ok: a value that does not decode is no return path; the start page is the answer.
    return '';
  }
}
